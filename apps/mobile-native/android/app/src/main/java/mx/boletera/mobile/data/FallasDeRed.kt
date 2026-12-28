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

/** Lo que se dice cuando algo que NO es la API (el candado del entorno de prueba, un proxy) contesta en su lugar. */
const val MENSAJE_SIN_CONEXION_CON_BT = "No pudimos conectar con Black Ticket. Intenta en un momento."

/** `errorCode` de la [ApiException] que sustituye a un 401 que no viene de la API. */
const val CODIGO_ENTORNO_BLOQUEADO = "ENTORNO_BLOQUEADO"

/**
 * ¿Este 401 NO viene de la API? El candado del entorno de prueba (el «portero» de Traefik) contesta 401 con
 * `{"message":"Entorno de prueba: inicia sesión en /_acceso"}` antes de que la petición llegue a la API; un proxy o una página
 * de acceso contesta con HTML. La API de verdad siempre contesta 401 en JSON de Nest (`statusCode`, `error`) con SU mensaje.
 * Un 401 así no es «correo o contraseña incorrectos» ni «tu sesión venció»: ni la credencial ni el token tuvieron la culpa, y
 * jamás debe cerrar la sesión ni gastar el token de renovación.
 */
fun esBloqueoDeEntorno(codigoHttp: Int, cuerpo: String?): Boolean {
    if (codigoHttp != 401) return false
    val t = cuerpo?.trim().orEmpty()
    if (t.isEmpty()) return false
    if (t.contains("/_acceso", ignoreCase = true)) return true
    val json = runCatching { org.json.JSONObject(t) }.getOrNull() ?: return true // 401 que no es JSON: no lo mandó la API
    if (json.has("statusCode") || json.has("error")) return false // forma de error de la API (Nest)
    return json.optString("message").trim().startsWith("Entorno de prueba", ignoreCase = true)
}

/** La falla que se levanta en lugar del 401 de un candado: 503 (no es sesión) con el texto de «no pudimos conectar». */
fun fallaDeEntornoBloqueado(cuerpo: String?): ApiException =
    ApiException(code = 503, message = MENSAJE_SIN_CONEXION_CON_BT, errorCode = CODIGO_ENTORNO_BLOQUEADO, body = cuerpo?.takeIf { it.isNotBlank() })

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
    return m.lowercase().trimEnd('.') in TEXTOS_EN_INGLES || pareceInglesTecnico(m)
}

private val PALABRAS_EN_INGLES = setOf(
    "the", "is", "are", "was", "were", "not", "found", "invalid", "failed", "failure", "unable", "cannot", "could", "must", "should",
    "has", "have", "with", "for", "you", "your", "this", "that", "missing", "required", "denied", "already", "exists", "expired",
    "tenant", "user", "token", "request", "server", "unexpected", "allowed", "access", "please", "try", "again", "wrong", "bad",
    "limit", "exceeded", "timeout", "unavailable", "forbidden", "unauthorized", "disabled", "inactive", "nor", "does", "did",
)

private val PALABRAS_EN_ESPANOL = setOf(
    "el", "la", "los", "las", "de", "del", "en", "que", "tu", "tus", "un", "una", "y", "o", "se", "con", "por", "para", "al", "es",
    "está", "están", "ya", "más", "esta", "este", "eso", "lo", "su", "sus", "no", "pudimos", "inténtalo", "revisa", "elige", "intenta",
)

/**
 * ¿Parece una frase del servidor en inglés («Tenant not found.», «Invalid or expired holds»)? Se cuentan palabras de cada idioma: gana
 * el que tenga más, y una frase sin ninguna palabra reconocible no se toca. Una frase en español nunca cae aquí.
 */
fun pareceInglesTecnico(mensaje: String): Boolean {
    val palabras = mensaje.lowercase().split(Regex("[^\\p{L}]+")).filter { it.isNotEmpty() }
    val ingles = palabras.count { it in PALABRAS_EN_INGLES }
    val espanol = palabras.count { it in PALABRAS_EN_ESPANOL }
    return ingles > 0 && ingles > espanol
}

/**
 * La línea de detalle de un aviso de error (debajo de «No pudimos cargar…»): el texto del servidor con su punto si está en español;
 * si es técnico o está en inglés, una frase con qué hacer. Nunca «Tenant not found.» frente a la persona.
 */
fun detalleDeError(error: String?, porOmision: String = "Inténtalo de nuevo en un momento."): String =
    if (esTextoTecnico(error)) porOmision else conPunto(error.orEmpty())

const val FUNCION_QUE_FALTA = "Esta función todavía no está disponible. Llega con la próxima actualización."

private val RUTA_QUE_FALTA = Regex("^Cannot (GET|POST|PUT|PATCH|DELETE) /")

/** «Cannot POST /api/v1/…»: la app trae algo que el servidor instalado todavía no tiene. */
fun esRutaQueFalta(codigo: Int, mensaje: String?): Boolean = codigo == 404 && RUTA_QUE_FALTA.containsMatchIn(mensaje.orEmpty())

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
fun textoDeFalla(e: Throwable?, queSeIntentaba: String): String = when {
    e is ApiException && e.errorCode == CODIGO_ENTORNO_BLOQUEADO -> MENSAJE_SIN_CONEXION_CON_BT
    else -> textoPorCausa(e, queSeIntentaba)
}

private fun textoPorCausa(e: Throwable?, queSeIntentaba: String): String = when (causaDeFalla(e)) {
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
