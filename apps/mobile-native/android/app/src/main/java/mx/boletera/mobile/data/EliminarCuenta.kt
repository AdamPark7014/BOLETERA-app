package mx.boletera.mobile.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import org.json.JSONObject
import java.io.IOException

/*
 * Eliminar mi cuenta: `DELETE /auth/me` (apps/api/src/modules/auth/account-deletion.service.ts).
 *
 * El API anonimiza la cuenta (no borra órdenes ni boletos, que son contabilidad). Para que no baste con tener
 * el token, pide reconfirmar quién es: la contraseña; si la cuenta NO tiene contraseña (la que se crea solo con
 * nombre, correo y código), el código de 6 dígitos que llega a su correo (`POST auth/code/request` y luego
 * `{ code }`); o —si la cuenta entra con Google— un ID token de Google de menos de 5 minutos con un nonce nuevo.
 *
 * Reglas que esta app respeta:
 *  - 403 NO cierra la sesión: es la contraseña o el token de Google equivocados. Se marca en el campo. (El API
 *    usa 403 a propósito: un 401 significa «sesión vencida» y la app saldría a Entrar.)
 *  - 409 FUTURE_TICKETS trae los boletos que se perderían: se enseñan y, si la persona acepta, se manda OTRA vez
 *    con `?confirmar=true`. Con Google, la segunda llamada necesita un token y un nonce NUEVOS (los de la
 *    primera ya se gastaron aunque la baja no se hiciera); con código, un código NUEVO (es de un solo uso y el API
 *    lo gasta antes de revisar los boletos).
 *  - Un código malo es 400 (no 401 ni 403): se marca en el campo del código y no cierra la sesión.
 *  - 409 SOLE_ADMIN, ACTIVE_RESALE, PENDING_PAYOUT y TRY_AGAIN: se muestra su mensaje.
 *  - Con 200 sí se borra todo lo que hay en el teléfono (ver `LimpiezaLocal`).
 */

enum class MetodoReauth { CONTRASENA, GOOGLE, CODIGO }

/** Con qué se demuestra que la cuenta es de quien la pide borrar. Nada de esto se imprime. */
sealed interface Reautenticacion {
    data class Contrasena(val contrasena: String) : Reautenticacion {
        override fun toString() = "Contrasena(•••)"
    }

    data class Google(val idToken: String, val nonce: String) : Reautenticacion {
        override fun toString() = "Google(•••)"
    }

    /** Los 6 dígitos que llegaron al correo de la cuenta (cuenta sin contraseña). */
    data class Codigo(val codigo: String) : Reautenticacion {
        override fun toString() = "Codigo(•••)"
    }
}

/** Cuerpo JSON de `DELETE /auth/me`. */
internal fun cuerpoDeBaja(r: Reautenticacion): JSONObject = when (r) {
    is Reautenticacion.Contrasena -> JSONObject().put("password", r.contrasena)
    is Reautenticacion.Google -> JSONObject()
        .put("provider", "google")
        .put("idToken", r.idToken)
        .put("nonce", r.nonce)
    is Reautenticacion.Codigo -> JSONObject().put("code", r.codigo.filter { it.isDigit() })
}

/** `confirmar=true` acepta perder los boletos de eventos que aún no pasan. */
internal fun rutaDeBaja(confirmar: Boolean): String = if (confirmar) "auth/me?confirmar=true" else "auth/me"

/** Un boleto de un evento futuro que se perdería. */
data class BoletoPorPerder(
    val id: String,
    val evento: String,
    val iniciaIso: String?,
    /** «Sección A · Fila 3 · Asiento 12», o null si es entrada general. */
    val lugar: String?,
)

enum class MotivoBaja {
    CONTRASENA_INCORRECTA,
    CODIGO_INCORRECTO,
    IDENTIDAD_INCORRECTA,
    FALTA_CREDENCIAL,
    ADMIN_UNICO,
    REVENTA_ACTIVA,
    DEPOSITO_PENDIENTE,
    REINTENTAR,
    SIN_METODO,
    SUPER_ADMIN,
    SESION_VENCIDA,
    SIN_PERMISO,
    SIN_SENAL,
    DEMASIADOS_INTENTOS,
    GOOGLE_NO_DISPONIBLE,
    SERVIDOR,
    OTRO,
}

sealed interface ResultadoBaja {
    data class Eliminada(val boletosPerdidos: Int) : ResultadoBaja

    /** 409 FUTURE_TICKETS: `total` es el número real; `boletos` trae hasta 50. */
    data class ConfirmarBoletos(val total: Int, val boletos: List<BoletoPorPerder>) : ResultadoBaja

    data class Rechazada(
        val motivo: MotivoBaja,
        val mensaje: String,
        /** Con `FALTA_CREDENCIAL`: lo que el API acepta para esta cuenta. */
        val metodos: List<MetodoReauth> = emptyList(),
        /** Con Google: el nonce o el token ya no sirven; pedir otros y probar una vez más. */
        val reintentable: Boolean = false,
        /** El API pidió un método que esta app no tiene (Apple): solo soporte puede ayudar. */
        val soloSoporte: Boolean = false,
    ) : ResultadoBaja
}

const val MENSAJE_BAJA_GOOGLE_NO_DISPONIBLE =
    "Confirmar con Google no está disponible por ahora. Confirma con un código que te mandamos a tu correo."

const val MENSAJE_BAJA_SIN_SENAL = "Sin señal. No se eliminó tu cuenta; revisa tu conexión e inténtalo de nuevo."

private fun textoDelServidor(e: ApiException): String? =
    runCatching { JSONObject(e.body.orEmpty()).optString("message") }.getOrNull()?.takeIf { it.isNotBlank() }

private fun lugarDe(t: JSONObject): String? {
    val partes = listOfNotNull(
        t.optStringOrNull("section")?.let { "Sección $it" },
        t.optStringOrNull("row")?.let { "Fila $it" },
        t.optStringOrNull("seatNumber")?.let { "Asiento $it" },
    )
    return partes.takeIf { it.isNotEmpty() }?.joinToString(" · ")
}

/** El cuerpo del 409 FUTURE_TICKETS: `{ total, tickets:[{ id, eventTitle, startsAt, section, row, seatNumber }] }`. */
internal fun parseBoletosFuturos(raw: String?): ResultadoBaja.ConfirmarBoletos {
    val o = runCatching { JSONObject(raw.orEmpty()) }.getOrNull() ?: JSONObject()
    val arr = o.optJSONArray("tickets")
    val boletos = (0 until (arr?.length() ?: 0)).mapNotNull { i ->
        val t = arr?.optJSONObject(i) ?: return@mapNotNull null
        val id = t.optStringOrNull("id") ?: return@mapNotNull null
        BoletoPorPerder(
            id = id,
            evento = t.optStringOrNull("eventTitle") ?: "Evento",
            iniciaIso = t.optStringOrNull("startsAt"),
            lugar = lugarDe(t),
        )
    }
    // `total` es el número real aunque la lista llegue recortada a 50.
    return ResultadoBaja.ConfirmarBoletos(maxOf(o.optInt("total", boletos.size), boletos.size), boletos)
}

private fun metodosDe(raw: String?): List<String> {
    val arr = runCatching { JSONObject(raw.orEmpty()).optJSONArray("methods") }.getOrNull() ?: return emptyList()
    return (0 until arr.length()).map { arr.optString(it).lowercase() }
}

/**
 * Traduce un error de `DELETE /auth/me` a lo que la pantalla sabe hacer. `usada` es la reconfirmación que se
 * mandó: un 403 REAUTH_FAILED con contraseña se marca en el campo de contraseña; con Google, no.
 */
internal fun interpretarBaja(e: Throwable, usada: Reautenticacion? = null): ResultadoBaja {
    if (e !is ApiException) {
        return if (e is IOException) {
            ResultadoBaja.Rechazada(MotivoBaja.SIN_SENAL, MENSAJE_BAJA_SIN_SENAL)
        } else {
            ResultadoBaja.Rechazada(MotivoBaja.OTRO, "No se pudo eliminar tu cuenta. No se borró nada. Inténtalo de nuevo.")
        }
    }
    val codigo = e.errorCode?.uppercase()
    val delServidor = textoDelServidor(e)

    fun rechazo(motivo: MotivoBaja, local: String, extra: (ResultadoBaja.Rechazada) -> ResultadoBaja.Rechazada = { it }) =
        extra(ResultadoBaja.Rechazada(motivo, delServidor ?: local))

    return when {
        codigo == "FUTURE_TICKETS" -> parseBoletosFuturos(e.body)
        codigo == "SOLE_ADMIN" -> rechazo(
            MotivoBaja.ADMIN_UNICO,
            "Eres el único administrador de tu organización. Nombra a otro administrador antes de eliminar tu cuenta.",
        )
        codigo == "ACTIVE_RESALE" -> rechazo(
            MotivoBaja.REVENTA_ACTIVA,
            "Tienes boletos publicados en reventa. Cancela las publicaciones antes de eliminar tu cuenta.",
        )
        codigo == "PENDING_PAYOUT" -> rechazo(
            MotivoBaja.DEPOSITO_PENDIENTE,
            "Tienes un depósito pendiente (venta en reventa o reembolso). Espera a que se pague y vuelve a intentarlo.",
        )
        codigo == "TRY_AGAIN" -> rechazo(
            MotivoBaja.REINTENTAR,
            "Tu cuenta cambió mientras se eliminaba. Inténtalo de nuevo.",
        )
        codigo == "SUPER_ADMIN_PROTECTED" -> rechazo(
            MotivoBaja.SUPER_ADMIN,
            "Una cuenta de súper administrador no se puede eliminar desde la app.",
        ) { it.copy(soloSoporte = true) }
        codigo == "NO_REAUTH_METHOD" -> rechazo(
            MotivoBaja.SIN_METODO,
            "No podemos confirmar tu identidad desde la app. Escribe a soporte para eliminar tu cuenta.",
        ) { it.copy(soloSoporte = true) }
        // El servidor no atiende a Google: la persona confirma con el código que llega a su correo (el API lo acepta para
        // toda cuenta sin contraseña), no se queda sin salida.
        codigo == "SOCIAL_LOGIN_NOT_CONFIGURED" -> ResultadoBaja.Rechazada(
            MotivoBaja.GOOGLE_NO_DISPONIBLE,
            MENSAJE_BAJA_GOOGLE_NO_DISPONIBLE,
            metodos = listOf(MetodoReauth.CODIGO),
        )
        codigo == "REAUTH_REQUIRED" -> {
            val pedidos = metodosDe(e.body)
            val metodos = pedidos.mapNotNull {
                when (it) {
                    "password" -> MetodoReauth.CONTRASENA
                    "code" -> MetodoReauth.CODIGO
                    "google" -> MetodoReauth.GOOGLE
                    else -> null
                }
            }
            when {
                metodos.isEmpty() && pedidos.isNotEmpty() -> ResultadoBaja.Rechazada(
                    MotivoBaja.SIN_METODO,
                    "Tu cuenta entra con ${if ("apple" in pedidos) "Apple" else "otro servicio"}, que esta app no puede usar. " +
                        "Escribe a soporte para eliminar tu cuenta.",
                    soloSoporte = true,
                )
                else -> ResultadoBaja.Rechazada(
                    MotivoBaja.FALTA_CREDENCIAL,
                    when {
                        MetodoReauth.CONTRASENA in metodos -> "Escribe tu contraseña para eliminar tu cuenta."
                        MetodoReauth.CODIGO in metodos -> "Pide el código que llega a tu correo para eliminar tu cuenta."
                        else -> "Tu cuenta entra con Google. Confírmala con Google para eliminarla."
                    },
                    metodos = metodos,
                )
            }
        }
        // 401: el token de SESIÓN ya no vale. Es lo único que sí manda a Entrar.
        e.code == 401 -> ResultadoBaja.Rechazada(MotivoBaja.SESION_VENCIDA, "Tu sesión venció. Vuelve a entrar.")
        // 403 con un código de Google (nonce, token reusado…): el API ya lo trae como 403, no 401.
        ErroresSociales.esReintentable(codigo) -> ResultadoBaja.Rechazada(
            MotivoBaja.IDENTIDAD_INCORRECTA,
            "No pudimos confirmar tu cuenta de Google. Inténtalo de nuevo.",
            reintentable = true,
        )
        codigo == "REAUTH_FAILED" -> when (usada) {
            is Reautenticacion.Codigo -> ResultadoBaja.Rechazada(
                MotivoBaja.CODIGO_INCORRECTO,
                delServidor ?: "No pudimos validar el código. Pide uno nuevo.",
            )
            is Reautenticacion.Contrasena -> ResultadoBaja.Rechazada(MotivoBaja.CONTRASENA_INCORRECTA, "La contraseña no es correcta.")
            else -> ResultadoBaja.Rechazada(
                MotivoBaja.IDENTIDAD_INCORRECTA,
                delServidor ?: "No pudimos confirmar tu identidad. Inténtalo de nuevo.",
            )
        }
        codigo == "INVALID_ID_TOKEN" || codigo == "EMAIL_NOT_VERIFIED" || codigo == "EMAIL_REQUIRED" ->
            ResultadoBaja.Rechazada(MotivoBaja.IDENTIDAD_INCORRECTA, ErroresSociales.deApi(e).mensaje)
        // El código malo, vencido o gastado es un 400 con texto propio («El código no coincide. Te quedan 4 intentos.»).
        e.code == 400 && usada is Reautenticacion.Codigo -> ResultadoBaja.Rechazada(
            MotivoBaja.CODIGO_INCORRECTO,
            delServidor ?: "El código no es correcto o ya venció. Pide uno nuevo.",
        )
        e.code == 403 -> ResultadoBaja.Rechazada(MotivoBaja.SIN_PERMISO, delServidor ?: "No tienes permiso para esto.")
        e.code == 429 -> ResultadoBaja.Rechazada(
            MotivoBaja.DEMASIADOS_INTENTOS,
            "Demasiados intentos. Espera un minuto e inténtalo de nuevo.",
        )
        e.code == 0 -> ResultadoBaja.Rechazada(MotivoBaja.SIN_SENAL, MENSAJE_BAJA_SIN_SENAL)
        e.code in 500..599 -> ResultadoBaja.Rechazada(
            MotivoBaja.SERVIDOR,
            "El servidor no responde. No se eliminó tu cuenta; inténtalo en un momento.",
        )
        else -> ResultadoBaja.Rechazada(MotivoBaja.OTRO, e.message)
    }
}

// ───────────────────────── Llamada al API ─────────────────────────

fun interface ServicioBaja {
    suspend fun eliminar(reauth: Reautenticacion, confirmar: Boolean): ResultadoBaja
}

class BajaApi(private val api: ApiClient) : ServicioBaja {
    override suspend fun eliminar(reauth: Reautenticacion, confirmar: Boolean): ResultadoBaja = try {
        val raw = api.delete(
            rutaDeBaja(confirmar),
            cuerpoDeBaja(reauth),
            // Con Google, un 503 es «Google no está configurado»; con contraseña es saturación y sí se reintenta.
            reintentar503 = reauth !is Reautenticacion.Google,
        )
        // Un 200 ya es «eliminada»: si la respuesta viniera rara no se cambia ese hecho.
        val perdidos = runCatching { JSONObject(raw).optInt("forfeitedTickets", 0) }.getOrDefault(0)
        ResultadoBaja.Eliminada(perdidos)
    } catch (e: CancellationException) {
        throw e
    } catch (e: ApiException) {
        interpretarBaja(e, reauth)
    } catch (e: IOException) {
        interpretarBaja(e, reauth)
    }
}

// ───────────────────────── El flujo, paso a paso ─────────────────────────

enum class PasoBaja { PEDIR_CREDENCIAL, CONFIRMAR_BOLETOS, ELIMINADA }

data class EstadoBaja(
    val paso: PasoBaja = PasoBaja.PEDIR_CREDENCIAL,
    val metodo: MetodoReauth = MetodoReauth.CONTRASENA,
    val contrasena: String = "",
    val enviando: Boolean = false,
    /** Error que se marca EN el campo de contraseña. */
    val errorContrasena: String? = null,
    /** Cualquier otro mensaje (arriba de los botones). */
    val mensaje: String? = null,
    /** Lo que el API acepta no está en esta app: solo queda escribir a soporte. */
    val soloSoporte: Boolean = false,
    val sesionVencida: Boolean = false,
    val boletos: List<BoletoPorPerder> = emptyList(),
    val totalBoletos: Int = 0,
    /** Los 6 dígitos que la persona escribe (solo con `CODIGO`). */
    val codigo: String = "",
    /** El código ya salió al correo y se puede escribir. Se apaga cuando el API lo gasta: hay que pedir otro. */
    val codigoEnviado: Boolean = false,
    val pidiendoCodigo: Boolean = false,
    /** Error que se marca EN el campo del código. */
    val errorCodigo: String? = null,
    /** El correo de la cuenta, ya enmascarado, al que llega el código. */
    val correoDelCodigo: String? = null,
    /** Esta app puede pedir el código al correo (con o sin el correo a la mano): se ofrece «Confirmar con un código al correo». */
    val codigoOfrecido: Boolean = false,
    /** Esta sesión no sabe el correo de la cuenta: la persona lo escribe para recibir el código en lugar de ir a soporte. */
    val faltaCorreo: Boolean = false,
    /** El correo que la persona escribió (solo con [faltaCorreo]). */
    val correo: String = "",
    /** Error que se marca EN el campo del correo. */
    val errorCorreo: String? = null,
)

/** Pide el código al correo de la cuenta (`POST auth/code/request {email}`); lanza lo mismo que el cliente HTTP. */
fun interface ServicioCodigo {
    suspend fun pedir(correo: String)
}

/**
 * Lo que pasa en la hoja de «Eliminar mi cuenta», sin pantallas ni red: se prueba en la JVM.
 * Un envío a la vez (el doble toque no manda dos bajas) y un reintento con Google si el nonce se gastó.
 * `correo` y `servicioCodigo` habilitan «código por correo» (cuenta sin contraseña); sin ellos no se ofrece.
 */
class FlujoBaja(
    private val servicio: ServicioBaja,
    private val metodoInicial: MetodoReauth,
    googleDisponible: Boolean,
    private val correo: String? = null,
    private val servicioCodigo: ServicioCodigo? = null,
    /** El servidor dijo que no atiende a Google: su botón deja de salir en toda la app. */
    private val alGoogleNoDisponible: () -> Unit = {},
) {
    /** El código se puede pedir con el correo de la sesión o, si no se sabe, con el que la persona escriba. */
    private val codigoDisponible = servicioCodigo != null
    private val correoConocido = !correo.isNullOrBlank()

    /** Cambia si llega una respuesta nueva de `app/config` con la hoja ya abierta (`actualizarGoogleDisponible`). */
    private var googleDisponible: Boolean = googleDisponible

    /** Una cuenta que entró con Google en una versión sin Google, o con código sin poder pedirlo, no se queda sin salida. */
    private fun inicialPara(metodo: MetodoReauth): MetodoReauth = when {
        metodo == MetodoReauth.GOOGLE && !googleDisponible && codigoDisponible -> MetodoReauth.CODIGO
        metodo == MetodoReauth.CODIGO && !codigoDisponible -> MetodoReauth.CONTRASENA
        else -> metodo
    }

    private fun estadoDeInicio(metodo: MetodoReauth): EstadoBaja {
        val sinGoogle = metodo == MetodoReauth.GOOGLE && !googleDisponible
        return EstadoBaja(
            metodo = metodo,
            soloSoporte = sinGoogle,
            mensaje = if (sinGoogle) MENSAJE_SIN_GOOGLE else null,
            correoDelCodigo = correo?.takeIf { it.isNotBlank() }?.let(::correoEnmascarado),
            codigoOfrecido = codigoDisponible,
            faltaCorreo = codigoDisponible && !correoConocido,
        )
    }

    private val interno = MutableStateFlow(estadoDeInicio(inicialPara(metodoInicial)))
    val estado: StateFlow<EstadoBaja> = interno.asStateFlow()

    /**
     * Llegó una respuesta nueva de `app/config` con la hoja abierta. Mientras la persona no haya escrito ni pedido nada, se
     * vuelve a armar el arranque (por ejemplo, de «código» de vuelta a «Confirmar con Google» si ya se supo que sí funciona).
     */
    fun actualizarGoogleDisponible(valor: Boolean) {
        if (valor == googleDisponible) return
        googleDisponible = valor
        interno.update {
            val intacta = it.paso == PasoBaja.PEDIR_CREDENCIAL && !it.enviando && !it.codigoEnviado && !it.pidiendoCodigo &&
                it.contrasena.isEmpty() && it.codigo.isEmpty() && it.correo.isEmpty()
            if (intacta) estadoDeInicio(inicialPara(metodoInicial)) else it
        }
    }

    fun escribirContrasena(texto: String) {
        interno.update { it.copy(contrasena = texto, errorContrasena = null, mensaje = null) }
    }

    /** El correo que la persona escribe cuando esta sesión no lo sabe. Con el correo ya conocido no se toca. */
    fun escribirCorreo(texto: String) {
        if (correoConocido) return
        interno.update { it.copy(correo = texto.filterNot { c -> c.isWhitespace() }, errorCorreo = null, mensaje = null) }
    }

    /** «Usar otro correo»: el código salió a un correo equivocado; se vuelve al campo del correo. */
    fun usarOtroCorreo() {
        if (correoConocido) return
        interno.update {
            if (it.pidiendoCodigo || it.enviando || it.paso == PasoBaja.ELIMINADA) it
            else it.copy(codigoEnviado = false, codigo = "", errorCodigo = null, mensaje = null, correoDelCodigo = null)
        }
    }

    /** Solo dígitos y hasta 6: lo que se pega de un correo con espacios o guiones también sirve. */
    fun escribirCodigo(texto: String) {
        val digitos = texto.filter { it.isDigit() }.take(6)
        interno.update { it.copy(codigo = digitos, errorCodigo = null, mensaje = null) }
    }

    /**
     * La persona escoge con qué confirmar (una cuenta que tiene contraseña Y Google pide la contraseña aunque haya
     * entrado con Google). Con Google no disponible en esta versión no se puede escoger Google; sin correo, tampoco código.
     */
    fun cambiarMetodo(nuevo: MetodoReauth) {
        if (nuevo == MetodoReauth.GOOGLE && !googleDisponible) return
        if (nuevo == MetodoReauth.CODIGO && !codigoDisponible) return
        interno.update {
            if (it.enviando || it.paso == PasoBaja.ELIMINADA) it
            else it.copy(
                metodo = nuevo, mensaje = null, errorContrasena = null, errorCodigo = null, soloSoporte = false,
                contrasena = "", codigo = "", codigoEnviado = false,
            )
        }
    }

    /** Vuelve al principio (la persona cerró la hoja o dijo «No, conservar mi cuenta»). */
    fun reiniciar() {
        val actual = interno.value
        if (actual.enviando) return
        interno.value = estadoDeInicio(actual.metodo)
    }

    /**
     * «Mandarme el código»: lo manda al correo de la cuenta. También sirve de «Mandarme otro código» cuando el
     * anterior venció o se gastó (el API gasta el código antes de revisar los boletos).
     */
    suspend fun pedirCodigo() {
        val envio = servicioCodigo
        val e0 = interno.value
        if (envio == null || e0.pidiendoCodigo || e0.enviando || e0.paso == PasoBaja.ELIMINADA) return
        val destino = if (correoConocido) correo!!.trim() else e0.correo.trim()
        if (!correoConocido && !correoPlausible(destino)) {
            interno.update { it.copy(errorCorreo = MENSAJE_CORREO_INCOMPLETO) }
            return
        }
        interno.update { it.copy(pidiendoCodigo = true, errorCodigo = null, errorCorreo = null, mensaje = null) }
        try {
            envio.pedir(destino)
            interno.update { it.copy(codigoEnviado = true, codigo = "", correoDelCodigo = correoEnmascarado(destino)) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            interno.update { it.copy(mensaje = textoAlPedirCodigo(e)) }
        } catch (e: IOException) {
            interno.update { it.copy(mensaje = MENSAJE_BAJA_SIN_SENAL) }
        } finally {
            interno.update { it.copy(pidiendoCodigo = false) }
        }
    }

    private fun textoAlPedirCodigo(e: ApiException): String = when {
        e.code == 0 -> MENSAJE_BAJA_SIN_SENAL
        e.code == 429 -> "Espera un momento antes de pedir otro código."
        e.code in 500..599 -> "No pudimos mandar el código. Inténtalo en un momento."
        else -> e.message
    }

    /**
     * El botón de la hoja. Con contraseña usa la escrita; con código, el escrito; con Google pide un token y un nonce
     * nuevos con `obtenerGoogle` (cada vez: los de una llamada anterior ya se gastaron).
     */
    suspend fun confirmar(obtenerGoogle: suspend () -> ResultadoGoogle) {
        val inicio = interno.value
        if (inicio.enviando || inicio.paso == PasoBaja.ELIMINADA || inicio.soloSoporte) return
        if (inicio.metodo == MetodoReauth.CONTRASENA && inicio.contrasena.isEmpty()) {
            interno.update { it.copy(errorContrasena = "Escribe tu contraseña.") }
            return
        }
        if (inicio.metodo == MetodoReauth.CODIGO) {
            if (!inicio.codigoEnviado) {
                interno.update { it.copy(errorCodigo = "Primero pide el código a tu correo.") }
                return
            }
            if (inicio.codigo.length != 6) {
                interno.update { it.copy(errorCodigo = "Escribe los 6 dígitos del código.") }
                return
            }
        }
        interno.update { it.copy(enviando = true, mensaje = null, errorContrasena = null, errorCodigo = null) }
        try {
            val confirmar = inicio.paso == PasoBaja.CONFIRMAR_BOLETOS
            var intento = 0
            while (true) {
                intento += 1
                val reauth: Reautenticacion = when (interno.value.metodo) {
                    MetodoReauth.CONTRASENA -> Reautenticacion.Contrasena(interno.value.contrasena)
                    MetodoReauth.CODIGO -> Reautenticacion.Codigo(interno.value.codigo)
                    MetodoReauth.GOOGLE -> when (val g = obtenerGoogle()) {
                        is ResultadoGoogle.Listo -> Reautenticacion.Google(g.idToken, g.nonce)
                        // Cerró el selector: no hay error que mostrar.
                        ResultadoGoogle.Cancelado -> return
                        is ResultadoGoogle.Falla -> {
                            if (g.noAtendido) {
                                // El servidor no atiende a Google (ya al pedir el nonce): se sigue con el código al correo.
                                googleDisponible = false
                                alGoogleNoDisponible()
                                cambiarDeMetodo(RECHAZO_GOOGLE_NO_ATENDIDO)
                            } else {
                                interno.update { it.copy(mensaje = g.mensaje) }
                            }
                            return
                        }
                    }
                }
                val r = servicio.eliminar(reauth, confirmar)
                if (r is ResultadoBaja.Rechazada && r.reintentable && reauth is Reautenticacion.Google && intento < 2) continue
                aplicar(r)
                return
            }
        } finally {
            interno.update { it.copy(enviando = false) }
        }
    }

    private fun aplicar(r: ResultadoBaja) {
        when (r) {
            is ResultadoBaja.Eliminada -> interno.update { it.copy(paso = PasoBaja.ELIMINADA) }
            is ResultadoBaja.ConfirmarBoletos -> interno.update {
                // El código ya se gastó: para confirmar la pérdida de los boletos hace falta uno nuevo.
                val gastado = it.metodo == MetodoReauth.CODIGO
                it.copy(
                    paso = PasoBaja.CONFIRMAR_BOLETOS, boletos = r.boletos, totalBoletos = r.total,
                    codigo = if (gastado) "" else it.codigo, codigoEnviado = if (gastado) false else it.codigoEnviado,
                )
            }
            is ResultadoBaja.Rechazada -> when (r.motivo) {
                MotivoBaja.CONTRASENA_INCORRECTA -> interno.update {
                    // Si ya estaba en la lista de boletos, vuelve al campo para que se vea dónde falló.
                    it.copy(paso = PasoBaja.PEDIR_CREDENCIAL, errorContrasena = r.mensaje)
                }
                // El paso no cambia: si ya vio la lista de boletos, sigue en ella con su campo de código.
                MotivoBaja.CODIGO_INCORRECTO -> interno.update {
                    // Con un correo escrito a mano, lo más probable es que no sea el de la cuenta: se dice.
                    it.copy(errorCodigo = if (it.faltaCorreo) conPunto(r.mensaje) + " $PISTA_CORREO_DE_LA_CUENTA" else r.mensaje)
                }
                MotivoBaja.SESION_VENCIDA -> interno.update { it.copy(sesionVencida = true, mensaje = r.mensaje) }
                MotivoBaja.FALTA_CREDENCIAL -> cambiarDeMetodo(r)
                MotivoBaja.GOOGLE_NO_DISPONIBLE -> {
                    // El servidor no atiende a Google: su botón se esconde y se sigue con el código al correo.
                    googleDisponible = false
                    alGoogleNoDisponible()
                    cambiarDeMetodo(r)
                }
                else -> interno.update { it.copy(mensaje = r.mensaje, soloSoporte = r.soloSoporte) }
            }
        }
    }

    /** El API pidió otra forma de confirmar que la que se usó (la cuenta tiene o no contraseña). */
    private fun cambiarDeMetodo(r: ResultadoBaja.Rechazada) {
        val nuevo = when {
            MetodoReauth.CONTRASENA in r.metodos -> MetodoReauth.CONTRASENA
            MetodoReauth.CODIGO in r.metodos && codigoDisponible -> MetodoReauth.CODIGO
            MetodoReauth.GOOGLE in r.metodos && googleDisponible -> MetodoReauth.GOOGLE
            else -> null
        }
        interno.update {
            if (nuevo == null) {
                // Pidió el código pero esta sesión no sabe el correo: no es un tema de Google.
                val soloCodigo = MetodoReauth.CODIGO in r.metodos && MetodoReauth.GOOGLE !in r.metodos
                it.copy(mensaje = if (soloCodigo) MENSAJE_SIN_CORREO else MENSAJE_SIN_GOOGLE, soloSoporte = true)
            } else {
                it.copy(
                    metodo = nuevo,
                    // Con código la hoja ya explica qué hacer: sin cuadro rojo (salvo cuando Google dejó de servir: se dice por qué).
                    mensaje = if (nuevo == MetodoReauth.CODIGO && r.motivo != MotivoBaja.GOOGLE_NO_DISPONIBLE) null else r.mensaje,
                    contrasena = "", codigo = "", codigoEnviado = false, errorCodigo = null,
                    paso = PasoBaja.PEDIR_CREDENCIAL,
                )
            }
        }
    }

    companion object {
        private val RECHAZO_GOOGLE_NO_ATENDIDO = ResultadoBaja.Rechazada(
            MotivoBaja.GOOGLE_NO_DISPONIBLE,
            MENSAJE_BAJA_GOOGLE_NO_DISPONIBLE,
            metodos = listOf(MetodoReauth.CODIGO),
        )

        const val MENSAJE_CORREO_INCOMPLETO = "Escribe el correo completo, como nombre@correo.com."

        const val PISTA_CORREO_DE_LA_CUENTA = "Revisa que sea el correo con el que creaste tu cuenta."

        const val MENSAJE_SIN_CORREO =
            "No encontramos el correo de tu cuenta. Escribe a soporte para eliminarla."

        const val MENSAJE_SIN_GOOGLE =
            "Tu cuenta entra con Google, y confirmar con Google no está disponible en esta versión. " +
                "Escribe a soporte para eliminar tu cuenta."
    }
}
