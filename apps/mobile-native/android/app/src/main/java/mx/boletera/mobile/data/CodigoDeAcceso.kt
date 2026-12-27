package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

/*
 * Entrar sin contraseña: código de 6 dígitos al correo (Adam, 20-12-2026; API en `email-code-login.service.ts`).
 *
 * Rutas (sin sesión):
 *  - POST auth/code/request {email}            → { ok, message, expiresInSeconds }  (la misma respuesta exista o no la cuenta)
 *  - POST auth/code/verify  {email, code}      → { accessToken, user }               (igual que auth/login)
 *  - POST auth/register     {email, fullName}  → { ok, message, expiresInSeconds, next: "verify-code" }
 *
 * Lo que el servidor impone y esta pantalla respeta (para no prometer lo que no pasa):
 *  - El código vence a los 10 min y se usa una sola vez.
 *  - 5 intentos por código; con el sexto se pierde y hay que pedir otro.
 *  - Un código nuevo cada 45 s como mucho y 5 por hora por correo. Si se pide antes, el servidor contesta igual de bien pero
 *    NO manda nada: por eso el botón «Reenviar» espera los 45 s y la app deja de ofrecerlo al quinto envío de la hora.
 *  - Sin Redis responde 503 «No podemos mandar códigos…»: se dice y se ofrece la contraseña.
 */
object ReglasCodigo {
    const val LONGITUD = 6
    const val VIGENCIA_S = 10 * 60
    const val ESPERA_REENVIO_S = 45
    const val MAX_ENVIOS_POR_HORA = 5
    const val MAX_INTENTOS = 5
    private const val HORA_MS = 60 * 60 * 1000L

    /** Lo que se escribe o se pega: solo dígitos y a lo más 6 («123 456» y «123-456» también valen). */
    fun soloDigitos(texto: String): String = texto.filter { it.isDigit() }.take(LONGITUD)

    fun completo(texto: String): Boolean = soloDigitos(texto).length == LONGITUD

    /** Un código de 6 dígitos dentro de un texto pegado (correo, mensaje); null si no hay uno claro. */
    fun codigoEn(texto: String?): String? {
        val t = texto.orEmpty()
        // Primero seis dígitos seguidos; si no, tres y tres con espacio o guion.
        Regex("(?<!\\d)(\\d{6})(?!\\d)").find(t)?.let { return it.groupValues[1] }
        Regex("(?<!\\d)(\\d{3})[ -](\\d{3})(?!\\d)").find(t)?.let { return it.groupValues[1] + it.groupValues[2] }
        return null
    }

    /** Segundos que faltan para poder pedir otro código (0 = ya se puede). */
    fun segundosParaReenviar(enviadoEnMs: Long, ahoraMs: Long): Int {
        val faltan = ESPERA_REENVIO_S - (ahoraMs - enviadoEnMs) / 1000.0
        return if (faltan <= 0.0) 0 else kotlin.math.ceil(faltan).toInt().coerceAtMost(ESPERA_REENVIO_S)
    }

    /** Segundos de vida que le quedan al código (0 = ya venció). */
    fun segundosDeVigencia(venceEnMs: Long, ahoraMs: Long): Int {
        val faltan = (venceEnMs - ahoraMs) / 1000.0
        return if (faltan <= 0.0) 0 else kotlin.math.ceil(faltan).toInt()
    }

    fun vencio(venceEnMs: Long, ahoraMs: Long): Boolean = ahoraMs >= venceEnMs

    /** Envíos hechos en la última hora (el servidor cuenta 5 por hora y por correo). */
    fun enviosDeLaUltimaHora(envios: List<Long>, ahoraMs: Long): Int = envios.count { ahoraMs - it in 0 until HORA_MS }

    /** ¿Cabe otro envío sin chocar con el tope de la hora? */
    fun quedanEnvios(envios: List<Long>, ahoraMs: Long): Boolean = enviosDeLaUltimaHora(envios, ahoraMs) < MAX_ENVIOS_POR_HORA

    /** Cuántos minutos faltan para que el envío más viejo de la hora salga de la cuenta (para «Espera N min»). */
    fun minutosParaOtroEnvio(envios: List<Long>, ahoraMs: Long): Int {
        val vigentes = envios.filter { ahoraMs - it in 0 until HORA_MS }
        val masViejo = vigentes.minOrNull() ?: return 0
        return kotlin.math.ceil((HORA_MS - (ahoraMs - masViejo)) / 60_000.0).toInt().coerceAtLeast(1)
    }

    /** «0:45», «0:07»: la cuenta regresiva del botón de reenviar. */
    fun cuenta(segundos: Int): String {
        val s = segundos.coerceAtLeast(0)
        return "${s / 60}:${(s % 60).toString().padStart(2, '0')}"
    }

    /** «10 min» o «9 min»: cuánto le queda al código, en minutos enteros hacia arriba. */
    fun minutosDeVigencia(segundos: Int): Int = kotlin.math.ceil(segundos.coerceAtLeast(0) / 60.0).toInt()
}

/** Por qué no entró el código o no salió el correo, con la frase que se le dice a la persona. */
sealed interface ErrorCodigo {
    val mensaje: String

    /** Faltan dígitos: no se manda al servidor. */
    data object Incompleto : ErrorCodigo {
        override val mensaje = "Escribe los 6 dígitos del código."
    }

    /** No coincide. `quedan` = intentos que le sobran a ESTE código (null si el servidor no lo dijo). */
    data class Incorrecto(val quedan: Int?) : ErrorCodigo {
        override val mensaje: String = when (quedan) {
            null -> "El código no coincide."
            1 -> "El código no coincide. Te queda 1 intento."
            else -> "El código no coincide. Te quedan $quedan intentos."
        }
    }

    /** Pasaron los 10 minutos o ya se usó: hay que pedir otro. */
    data object Vencido : ErrorCodigo {
        override val mensaje = "El código venció o ya se usó. Pide uno nuevo."
    }

    /** Agotó los 5 intentos: ese código ya no sirve. */
    data object SinIntentos : ErrorCodigo {
        override val mensaje = "Demasiados intentos. Pide un código nuevo."
    }

    /** El límite por IP o por hora del servidor (429). */
    data object Limite : ErrorCodigo {
        override val mensaje = "Demasiados intentos desde este ${Aparato.nombre}. Espera un minuto e inténtalo otra vez."
    }

    /** El servidor no puede mandar códigos ahora (503 sin Redis o sin correo). */
    data class SinServicio(override val mensaje: String) : ErrorCodigo

    data object SinSenal : ErrorCodigo {
        override val mensaje = "Sin señal. Revisa tu conexión e inténtalo de nuevo."
    }

    data class Otro(override val mensaje: String) : ErrorCodigo

    /** Este código ya no se puede reintentar: hay que pedir uno nuevo. */
    val pideCodigoNuevo: Boolean get() = this is Vencido || this is SinIntentos
}

/**
 * Lo que se avisa cuando «¿Olvidaste tu contraseña?» no salió: sin red o límite de intentos, que pasan igual exista o no la
 * cuenta. Cualquier otra falla devuelve null y la pantalla da la respuesta neutra, para no revelar qué correos existen.
 */
fun avisoDeOlvide(e: Throwable): String? = when {
    e is ApiException && e.code == 429 -> ErrorCodigo.Limite.mensaje
    e is ApiException && e.errorCode == CODIGO_ENTORNO_BLOQUEADO -> MENSAJE_SIN_CONEXION_CON_BT
    e is java.io.IOException || (e is ApiException && e.code == 0) -> ErrorCodigo.SinSenal.mensaje
    else -> null
}

/** Traduce lo que contestó el servidor (o la falta de red) a un [ErrorCodigo]. Función pura, probada en la JVM. */
fun errorDeCodigo(e: Throwable?): ErrorCodigo {
    if (e !is ApiException) {
        return if (e is java.io.IOException || e == null) ErrorCodigo.SinSenal else ErrorCodigo.Otro("No pudimos completar esto. Inténtalo de nuevo.")
    }
    val texto = e.message
    val bajo = texto.lowercase()
    return when {
        e.errorCode == CODIGO_ENTORNO_BLOQUEADO -> ErrorCodigo.Otro(MENSAJE_SIN_CONEXION_CON_BT)
        e.code == 429 -> ErrorCodigo.Limite
        e.code == 503 -> ErrorCodigo.SinServicio(
            if (bajo.contains("código") || bajo.contains("codigo")) texto
            else "No podemos mandar códigos en este momento. Intenta en un minuto o entra con tu contraseña.",
        )
        e.code >= 500 -> ErrorCodigo.Otro("El servidor no responde. Inténtalo en un momento.")
        e.code == 400 && bajo.contains("demasiados intentos") -> ErrorCodigo.SinIntentos
        e.code == 400 && (bajo.contains("venció") || bajo.contains("vencio") || bajo.contains("ya se usó")) -> ErrorCodigo.Vencido
        e.code == 400 && bajo.contains("no coincide") -> ErrorCodigo.Incorrecto(quedanDe(texto))
        e.code == 400 && bajo.contains("6 dígitos") -> ErrorCodigo.Incompleto
        else -> ErrorCodigo.Otro(texto.takeIf { !esTextoTecnico(it) } ?: mensajePorCodigo(e.code))
    }
}

/** «Te quedan 3 intentos.» → 3; «Te queda 1 intento.» → 1; otra cosa → null. */
internal fun quedanDe(texto: String): Int? {
    val t = texto.lowercase()
    if (t.contains("queda 1 intento")) return 1
    return Regex("quedan (\\d+) intentos").find(t)?.groupValues?.get(1)?.toIntOrNull()
}

/** Lo que responde `auth/code/request` y `auth/register` sin contraseña: cuánto vive el código. */
fun parseVigenciaDeCodigo(raw: String?): Int {
    val s = runCatching { JSONObject(raw.orEmpty()).optInt("expiresInSeconds", ReglasCodigo.VIGENCIA_S) }.getOrDefault(ReglasCodigo.VIGENCIA_S)
    return if (s in 30..3600) s else ReglasCodigo.VIGENCIA_S
}

/**
 * El código que se mandó y todavía no se usó. Se guarda cifrado con la sesión para que, si la persona sale a abrir su correo y
 * Android cierra la app, al volver siga en «escribe el código» y no en Entrar desde cero.
 */
data class CodigoPendiente(
    val correo: String,
    /** Hora (ms) del último envío: de ahí cuentan los 45 s del botón de reenviar. */
    val enviadoEnMs: Long,
    val venceEnMs: Long,
    /** Horas de los envíos de la última hora: el servidor no manda más de 5. */
    val envios: List<Long> = listOf(enviadoEnMs),
    /** Viene de «Crear cuenta»: el título dice «Confirma tu correo» y no «Revisa tu correo». */
    val deAlta: Boolean = false,
) {
    fun toJson(): String = JSONObject()
        .put("correo", correo)
        .put("enviadoEnMs", enviadoEnMs)
        .put("venceEnMs", venceEnMs)
        .put("envios", JSONArray(envios))
        .put("deAlta", deAlta)
        .toString()

    /** El mismo pendiente con un envío más (un «Reenviar» que sí salió). */
    fun conEnvio(ahoraMs: Long, vigenciaS: Int = ReglasCodigo.VIGENCIA_S): CodigoPendiente = copy(
        enviadoEnMs = ahoraMs,
        venceEnMs = ahoraMs + vigenciaS * 1000L,
        envios = (envios.filter { ahoraMs - it in 0 until 3_600_000L } + ahoraMs),
    )

    companion object {
        fun nuevo(correo: String, ahoraMs: Long, vigenciaS: Int, deAlta: Boolean) = CodigoPendiente(
            correo = correo.trim().lowercase(),
            enviadoEnMs = ahoraMs,
            venceEnMs = ahoraMs + vigenciaS * 1000L,
            envios = listOf(ahoraMs),
            deAlta = deAlta,
        )

        /** Lee lo guardado; null si no hay, está dañado o ya venció (no tiene caso volver a un código muerto). */
        fun leer(raw: String?, ahoraMs: Long): CodigoPendiente? {
            if (raw.isNullOrBlank()) return null
            val p = runCatching {
                val o = JSONObject(raw)
                val arr = o.optJSONArray("envios")
                val envios = if (arr == null) emptyList() else (0 until arr.length()).map { arr.getLong(it) }
                CodigoPendiente(
                    correo = o.getString("correo"),
                    enviadoEnMs = o.getLong("enviadoEnMs"),
                    venceEnMs = o.getLong("venceEnMs"),
                    envios = envios.ifEmpty { listOf(o.getLong("enviadoEnMs")) },
                    deAlta = o.optBoolean("deAlta", false),
                )
            }.getOrNull() ?: return null
            return p.takeIf { !ReglasCodigo.vencio(it.venceEnMs, ahoraMs) }
        }
    }
}

/** Reglas del alta con dos campos (nombre completo y correo). El celular se pide al primer pago, no aquí. */
object ReglasAlta {
    fun errorNombre(nombre: String): String? = when {
        nombre.isBlank() -> "Escribe tu nombre completo."
        nombre.trim().length > 160 -> "Ese nombre es muy largo."
        nombre.trim().split(Regex("\\s+")).size < 2 -> "Escribe tu nombre y tu apellido."
        else -> null
    }

    /** Nombre en un solo renglón, sin espacios de más: lo que se manda como `fullName`. */
    fun nombreLimpio(nombre: String): String = nombre.trim().replace(Regex("\\s+"), " ")

    fun errorCorreo(correo: String): String? = when {
        correo.isBlank() -> "Escribe tu correo."
        !Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$").matches(correo.trim()) -> "Revisa el correo: falta el @ o el dominio."
        else -> null
    }

    /** Qué campos del alta tienen falta, en orden (nombre, correo). */
    fun camposConFalta(nombre: String, correo: String): List<Boolean> = listOf(errorNombre(nombre) != null, errorCorreo(correo) != null)

    const val ERROR_TERMINOS = "Acepta los términos para crear tu cuenta."
}

/** Lo que la pantalla del código necesita saber del ViewModel. */
data class CodigoUi(
    /** El código que se mandó y está vivo: si no es null se enseña «Revisa tu correo». */
    val pendiente: CodigoPendiente? = null,
    val verificando: Boolean = false,
    val reenviando: Boolean = false,
    val error: ErrorCodigo? = null,
    /** «Te mandamos otro código.» tras un reenvío bueno. */
    val aviso: String? = null,
)

/** Texto del tope por hora: «Ya mandamos 5 códigos. Espera 12 min…». */
fun textoDeTopeDeEnvios(minutos: Int): String =
    "Ya te mandamos ${ReglasCodigo.MAX_ENVIOS_POR_HORA} códigos en esta hora. Espera $minutos min o entra con tu contraseña."
