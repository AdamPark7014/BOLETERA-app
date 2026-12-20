package mx.boletera.mobile.data

import java.io.IOException

/**
 * Por qué falló algo que pedía al servidor (capataz r4: COMP-A4-01, 02 y 03). Cuatro causas, cada una con su mensaje:
 *  - SIN_SENAL: no hay conexión; lo guardado en el teléfono sigue sirviendo.
 *  - SESION: el servidor ya no reconoce la sesión.
 *  - SERVIDOR: respondió con error 5xx; NO es falta de señal y no se debe decir que lo es.
 *  - OTRA: el servidor rechazó la petición con su propio motivo.
 */
enum class CausaDeFalla { SIN_SENAL, SESION, SERVIDOR, OTRA }

fun causaPorCodigo(codigo: Int): CausaDeFalla = when {
    codigo == 0 -> CausaDeFalla.SIN_SENAL
    codigo == 401 -> CausaDeFalla.SESION
    codigo >= 500 -> CausaDeFalla.SERVIDOR
    else -> CausaDeFalla.OTRA
}

fun causaDeFalla(e: Throwable?): CausaDeFalla = when (e) {
    is ApiException -> causaPorCodigo(e.code)
    is WalletException -> causaPorCodigo(e.codigo)
    is IOException -> CausaDeFalla.SIN_SENAL
    else -> CausaDeFalla.OTRA
}

/** Respuestas por omisión del servidor (NestJS y proxies): están en inglés y nunca deben llegar a la pantalla. */
private val TEXTOS_EN_INGLES = setOf(
    "internal server error", "unauthorized", "forbidden", "not found", "bad request", "conflict", "too many requests",
    "service unavailable", "bad gateway", "gateway timeout", "unprocessable entity", "request timeout", "payload too large",
    "method not allowed", "not acceptable",
)

/** ¿Es un texto técnico que el servidor manda por omisión (inglés o una lista de validaciones)? */
fun esTextoTecnico(mensaje: String?): Boolean {
    val m = mensaje?.trim().orEmpty()
    if (m.isEmpty()) return true
    if (m.startsWith("[") || m.startsWith("{")) return true
    return m.lowercase().trimEnd('.') in TEXTOS_EN_INGLES
}

/** El texto en español para un código HTTP cuando el servidor no mandó uno propio (o mandó uno técnico). */
fun mensajePorCodigo(codigo: Int): String = when (codigo) {
    0 -> "Sin conexión. Revisa tu señal e inténtalo de nuevo."
    400 -> "Revisa los datos e inténtalo de nuevo."
    401 -> "Tu sesión venció. Vuelve a entrar."
    403 -> "No tienes permiso para esto."
    404 -> "No encontramos eso."
    409 -> "Eso ya no está disponible."
    428 -> "Confirma que eres una persona para continuar."
    429 -> "Demasiados intentos. Espera un momento."
    503 -> "Hay mucha demanda. Espera un momento e inténtalo de nuevo."
    in 500..599 -> "El servidor no responde. Inténtalo en un momento."
    else -> "No se pudo completar (error $codigo)."
}

/**
 * Lo que se le dice a la persona cuando [e] impidió [queSeIntentaba] («cargar tus boletos»): una frase en español, con
 * punto final, que distingue sin señal de error del servidor. Nunca el cuerpo crudo de la respuesta.
 */
fun textoDeFalla(e: Throwable?, queSeIntentaba: String): String = when (causaDeFalla(e)) {
    CausaDeFalla.SIN_SENAL -> "Sin señal. Revisa tu conexión e inténtalo de nuevo."
    CausaDeFalla.SESION -> "Tu sesión venció. Vuelve a entrar."
    CausaDeFalla.SERVIDOR -> "No pudimos $queSeIntentaba: el servidor no responde. Inténtalo en un momento."
    CausaDeFalla.OTRA -> (e as? ApiException)?.message?.takeIf { !esTextoTecnico(it) }?.let(::conPunto)
        ?: "No pudimos $queSeIntentaba. Inténtalo de nuevo."
}

/**
 * Quita del cuerpo la frase que ya dice el título: «Sin señal» arriba y «Sin señal. Revisa tu conexión…» abajo era el mismo
 * aviso dos veces (A6-COMP-09). Si no queda nada, se deja el texto entero.
 */
fun detalleSinRepetirTitulo(titulo: String, detalle: String): String {
    val t = detalle.trim()
    val prefijo = "$titulo. "
    return if (t.startsWith(prefijo, ignoreCase = true)) t.substring(prefijo.length).trim().ifBlank { t } else t
}

/** Termina la frase con punto si no trae signo de cierre (evita «…momento Tus boletos…» al juntar dos frases). */
fun conPunto(texto: String): String {
    val t = texto.trim()
    return if (t.isEmpty() || t.last() in ".!?…»)") t else "$t."
}
