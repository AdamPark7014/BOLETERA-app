package mx.boletera.mobile.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import mx.boletera.mobile.BuildConfig
import okhttp3.ConnectionPool
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/** Error HTTP de la API con mensaje en español cuando el servidor lo manda. */
class ApiException(
    val code: Int,
    override val message: String,
    val reason: String? = null,
    val errorCode: String? = null,
    val retryAfterSeconds: Int? = null,
    val body: String? = null,
    val challengeToken: String? = null,
    val challenge: IssuedPowChallenge? = null,
    /**
     * true = este 401 llegó DESPUÉS de renovar la sesión con éxito: el token es bueno y es esa ruta la que no deja pasar a esta
     * cuenta. No es «sesión vencida» y no debe sacar a nadie de la app por una sola pantalla (los 403 del equipo, pero con 401).
     */
    val sesionRenovada: Boolean = false,
) : Exception(message) {
    /** Una copia marcada como «llegó tras renovar la sesión». */
    fun trasRenovar(): ApiException =
        ApiException(code, message, reason, errorCode, retryAfterSeconds, body, challengeToken, challenge, sesionRenovada = true)
}

/** 401 de una sesión que de verdad ya no vale (ni renovando): la persona vuelve a Entrar. */
val ApiException.esSesionVencida: Boolean get() = code == 401 && !sesionRenovada

/** 403, o un 401 que llegó tras renovar bien la sesión: esta cuenta no puede usar esa ruta, pero sigue dentro. */
val ApiException.esSinPermiso: Boolean get() = code == 403 || (code == 401 && sesionRenovada)

/**
 * Cliente HTTP del comprador. Sin Retrofit: pocas rutas, org.json basta.
 * El JWT va en Authorization. La sesión de invitado firmada viaja en `x-session-id` (apartar, soltar y crear la orden) y además
 * en el cuerpo (`sessionId`) al apartar y soltar.
 *
 * Ante 503 con saturación espera `Retry-After` (por omisión 2 s) y reintenta.
 */
class ApiClient(
    private val session: SessionStore,
    /** Las pruebas apuntan a un servidor local. */
    private val urlBase: String = BuildConfig.API_BASE_URL,
) {

    private val jsonType = "application/json; charset=utf-8".toMediaType()

    private val http = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(12, TimeUnit.SECONDS)
        .writeTimeout(12, TimeUnit.SECONDS)
        // `X-Tenant-Host`: de qué organización es la cartelera cuando el API vive en su propio host (ver HostDeTienda).
        .addInterceptor(HostDeTienda.Interceptor())
        .build()

    /**
     * Para lo que no se puede repetir a ciegas (crear, cobrar, escanear). El servidor cierra a los 5 s una conexión sin uso y OkHttp no
     * lo revisa hasta los 10: sin reintento, la primera petición tras una pausa fallaba como «Sin señal». Con 4 s de vida nunca se
     * reutiliza una conexión que el servidor ya cerró.
     */
    private val httpSinReintento = http.newBuilder()
        .retryOnConnectionFailure(false)
        .connectionPool(ConnectionPool(2, 4, TimeUnit.SECONDS))
        .build()

    private val base: String
        get() = urlBase.trimEnd('/')

    suspend fun get(path: String, auth: Boolean = true, sessionId: String? = null, plazoCorto: Boolean = false): String =
        request("GET", path, body = null, auth = auth, sessionId = sessionId, plazoCorto = plazoCorto)

    /**
     * `reintentar503 = false` es para rutas donde un 503 NO es saturación sino «no está configurado»
     * (Entrar con Google): se responde de inmediato en vez de esperar cuatro reintentos de 2 s.
     */
    suspend fun post(
        path: String,
        json: JSONObject? = null,
        auth: Boolean = true,
        idempotencyKey: String? = null,
        reintentar503: Boolean = true,
        /** Para la IA (leer un cartel, armar un borrador, dibujar un póster): tarda más de los 12 s de siempre; hasta 90 s. */
        tiempoLargo: Boolean = false,
        /** Dinero: que OkHttp no reenvíe el POST solo tras una falla de conexión (el servidor puede haberlo recibido). */
        sinReintentoDeRed: Boolean = false,
        /** Sesión de invitado FIRMADA con la que se apartaron los lugares (`x-session-id`): el servidor solo cobra un apartado de quien compra. */
        sessionId: String? = null,
        /** Caja: la llamada entera no pasa de [PLAZO_CORTO_MS]; al cumplirse es como estar sin red. */
        plazoCorto: Boolean = false,
    ): String = request("POST", path, json?.toString(), auth, idempotencyKey, reintentar503, tiempoLargo, sinReintentoDeRed, sessionId, plazoCorto)

    suspend fun put(
        path: String,
        json: JSONObject? = null,
        auth: Boolean = true,
    ): String = request("PUT", path, json?.toString(), auth)

    suspend fun patch(
        path: String,
        json: JSONObject? = null,
        auth: Boolean = true,
    ): String = request("PATCH", path, json?.toString(), auth)

    suspend fun delete(
        path: String,
        json: JSONObject? = null,
        auth: Boolean = true,
        reintentar503: Boolean = true,
        sessionId: String? = null,
    ): String = request("DELETE", path, json?.toString(), auth, reintentar503 = reintentar503, sessionId = sessionId)

    /** Descarga binaria (PDF de boletos). También reintenta 503. */
    suspend fun getBytes(path: String, auth: Boolean = true): ByteArray =
        withContext(Dispatchers.IO) {
            val url = if (path.startsWith("http")) path else "$base/${path.trimStart('/')}"
            var lastError: ApiException? = null
            var yaRenovo = false
            for (attempt in 1..4) {
                val builder = Request.Builder().url(url).get()
                    .header("Accept", "application/pdf, application/octet-stream, */*")
                val tokenUsado = if (auth) session.accessToken() else null
                var renovar: ApiException? = null
                if (auth) {
                    tokenUsado?.let { builder.header("Authorization", "Bearer $it") }
                }
                http.newCall(builder.build()).execute().use { res ->
                    if (res.code == 503) {
                        val wait = res.header("Retry-After")?.toIntOrNull()?.coerceAtLeast(1) ?: 2
                        lastError = parseError(503, res.body?.string().orEmpty(), wait)
                        Thread.sleep(wait * 1000L)
                        return@use
                    }
                    val bytes = res.body?.bytes() ?: ByteArray(0)
                    if (!res.isSuccessful) {
                        val error = parseError(res.code, bytes.toString(Charsets.UTF_8))
                        if (error.code == 401 && tokenUsado != null && !yaRenovo && session.refreshToken() != null) {
                            renovar = error
                            return@use
                        }
                        throw if (error.code == 401 && tokenUsado != null && yaRenovo) error.trasRenovar() else error
                    }
                    return@withContext bytes
                }
                if (renovar != null) {
                    yaRenovo = true
                    if (renovarSesion(tokenUsado) != null) continue
                    throw renovar!!
                }
            }
            throw lastError ?: ApiException(
                503,
                "El servidor está saturado. Intenta de nuevo en unos segundos.",
                retryAfterSeconds = 2,
            )
        }

    private suspend fun request(
        method: String,
        path: String,
        body: String?,
        auth: Boolean,
        idempotencyKey: String? = null,
        reintentar503: Boolean = true,
        tiempoLargo: Boolean = false,
        sinReintentoDeRed: Boolean = false,
        sessionId: String? = null,
        plazoCorto: Boolean = false,
    ): String = withContext(Dispatchers.IO) {
        val limiteNs = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(PLAZO_CORTO_MS)
        val url = if (path.startsWith("http")) path else "$base/${path.trimStart('/')}"
        // Comparte el pool de conexiones del cliente de siempre; solo cambian los plazos de lectura y escritura.
        val clienteBase = if (sinReintentoDeRed) httpSinReintento else http
        val cliente = if (tiempoLargo) clienteBase.newBuilder().readTimeout(90, TimeUnit.SECONDS).writeTimeout(60, TimeUnit.SECONDS).build() else clienteBase
        var last503: ApiException? = null
        var yaRenovo = false
        for (attempt in 1..4) {
            val builder = Request.Builder().url(url)
            val tokenUsado = if (auth) session.accessToken() else null
            var renovar: ApiException? = null
            val media = body?.toRequestBody(jsonType)
            when (method) {
                "GET" -> builder.get()
                "POST" -> builder.post(media ?: "".toRequestBody(jsonType))
                "PUT" -> builder.put(media ?: "".toRequestBody(jsonType))
                "PATCH" -> builder.patch(media ?: "".toRequestBody(jsonType))
                "DELETE" -> if (media != null) builder.delete(media) else builder.delete()
                else -> error("Método no soportado: $method")
            }
            builder.header("Accept", "application/json")
            if (auth) {
                session.accessToken()?.let { builder.header("Authorization", "Bearer $it") }
            }
            idempotencyKey?.takeIf { it.isNotBlank() }?.let {
                builder.header("Idempotency-Key", it)
            }
            sessionId?.takeIf { it.isNotBlank() }?.let { builder.header("x-session-id", it) }
            val llamada = cliente.newCall(builder.build())
            if (plazoCorto) llamada.timeout().timeout(maxOf(1L, limiteNs - System.nanoTime()), TimeUnit.NANOSECONDS)
            llamada.execute().use { res ->
                // Un portal de red (wifi de hotel o de estadio) redirige a su propia página: la petición nunca llegó a nuestro
                // servidor. Se avisa como falla sin conexión (code 0) para que nada lo tome por una respuesta del API.
                val hostPedido = url.toHttpUrlOrNull()?.host
                if (hostPedido != null && res.request.url.host != hostPedido) {
                    throw ApiException(0, "La red pide iniciar sesión (portal de wifi): la petición no llegó al servidor.", errorCode = "PORTAL_DE_RED")
                }
                val raw = res.body?.string().orEmpty()
                if (res.code == 503 && reintentar503) {
                    val wait = res.header("Retry-After")?.toIntOrNull()?.coerceAtLeast(1) ?: 2
                    last503 = parseError(503, raw, wait)
                    // Con plazo corto no se espera más allá de él: se dice que no se pudo.
                    if (plazoCorto && System.nanoTime() + TimeUnit.SECONDS.toNanos(wait.toLong()) >= limiteNs) throw last503!!
                    Thread.sleep(wait * 1000L)
                    return@use
                }
                if (!res.isSuccessful) {
                    val wait = res.header("Retry-After")?.toIntOrNull()
                    val error = parseError(res.code, raw, wait)
                    // 401 con sesión y token de renovación: se intenta renovar UNA vez y se repite (fuera del `use`).
                    // Un 401 del candado del entorno de prueba ya viene convertido (no es 401): ahí no se renueva ni se sale.
                    if (error.code == 401 && tokenUsado != null && !yaRenovo && session.refreshToken() != null) {
                        renovar = error
                        return@use
                    }
                    throw if (error.code == 401 && tokenUsado != null && yaRenovo) error.trasRenovar() else error
                }
                return@withContext raw
            }
            if (renovar != null) {
                yaRenovo = true
                if (renovarSesion(tokenUsado) != null) continue
                throw renovar!!
            }
        }
        throw last503 ?: ApiException(
            503,
            "El servidor está saturado. Intenta de nuevo en unos segundos.",
            retryAfterSeconds = 2,
        )
    }

    /**
     * Cambia el token de renovación por una sesión nueva (`POST auth/refresh`, de un solo uso). Devuelve el token de acceso nuevo,
     * o null si ya no hay con qué renovar o el servidor lo rechazó (entonces la persona vuelve a Entrar). Varias llamadas que
     * reciben 401 a la vez hacen UNA sola renovación: las demás ven el token nuevo y repiten. Sin señal, la falla de red sube tal
     * cual: no es «sesión vencida» y no debe sacar a nadie.
     */
    suspend fun renovarSesion(tokenUsado: String?): String? = renovacion.withLock {
        val actual = session.accessToken()
        if (actual != null && actual != tokenUsado) return@withLock actual
        val refresh = session.refreshToken() ?: return@withLock null
        try {
            val raw = request("POST", "auth/refresh", JSONObject().put("refreshToken", refresh).toString(), auth = false, reintentar503 = false)
            if (session.guardarSesionRenovada(raw)) session.accessToken() else null
        } catch (e: ApiException) {
            // Rechazado (401/400) = ese token ya no sirve: se olvida para no insistir. Un 5xx no lo quema (se puede reintentar).
            if (e.code == 401 || e.code == 400) {
                session.limpiarRenovacion()
                null
            } else {
                throw e
            }
        }
    }

    companion object {
        /** Lo que puede tardar, en total, una llamada de la caja. */
        const val PLAZO_CORTO_MS = 15_000L

        /** Una renovación a la vez en todo el proceso (el token es de un solo uso). */
        private val renovacion = Mutex()

        fun parseError(code: Int, raw: String, retryAfterSeconds: Int? = null): ApiException {
            if (esBloqueoDeEntorno(code, raw)) return fallaDeEntornoBloqueado(raw)
            val o = runCatching { JSONObject(raw) }.getOrNull()
            // Un 5xx NUNCA enseña el cuerpo del servidor («Internal server error»): siempre el texto en español de la app
            // (COMP-A4-03). En los demás códigos se usa el mensaje propio del servidor salvo que sea uno técnico.
            val propio = o?.optString("message")?.takeIf { !esTextoTecnico(it) }
            val message = when {
                code in 500..599 -> mensajePorCodigo(code)
                esRutaQueFalta(code, o?.optString("message")) -> FUNCION_QUE_FALTA
                else -> propio ?: mensajePorCodigo(code)
            }
            val errorCode = o?.optString("error")?.takeIf { it.isNotBlank() }
                ?: o?.optString("errorCode")?.takeIf { it.isNotBlank() }
                ?: o?.optString("code")?.takeIf { it.isNotBlank() }
            val reason = o?.optString("reason")?.takeIf { it.isNotBlank() } ?: errorCode
            val challengeToken = o?.optString("challengeToken")?.takeIf { it.isNotBlank() }
            val challenge = parseChallengeFromBody(raw)
            return ApiException(
                code = code,
                message = message,
                reason = reason,
                errorCode = errorCode,
                retryAfterSeconds = retryAfterSeconds,
                body = raw.takeIf { it.isNotBlank() },
                challengeToken = challengeToken,
                challenge = challenge,
            )
        }
    }
}
