package mx.boletera.mobile.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.job
import kotlinx.coroutines.withContext
import mx.boletera.mobile.BuildConfig
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * Cliente HTTP de Recintos. `ApiClient` espera 12 s por respuesta, y aquí hay respuestas que tardan más de verdad:
 *  - el mapa de un recinto grande pesa ~7 MB (secciones y butacas, dos veces),
 *  - guardar un mapa devuelve ese mismo mapa,
 *  - leer un plano con IA tarda de 15 a 40 s, y la IA al editar hasta 25 s.
 * Por eso este cliente espera hasta 100 s, avisa cuánto lleva descargado (para una barra honesta) y se cancela con la corrutina.
 *
 * Reglas iguales a las de `ApiClient`: el token sale de `SessionStore`; un 401 con renovación disponible renueva UNA vez (`ApiClient.renovarSesion`)
 * y repite; los errores se leen con `ApiClient.parseError` (mensaje del servidor en español, nunca el texto técnico de un 5xx).
 * Las rutas de IA no reintentan: un 503 ahí es «la IA no contestó», no saturación, y cada intento gasta la puerta de IA.
 */
class RecintosHttp(private val api: ApiClient, private val session: SessionStore) {

    private val jsonType = "application/json; charset=utf-8".toMediaType()

    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(100, TimeUnit.SECONDS)
        .writeTimeout(100, TimeUnit.SECONDS)
        .addInterceptor(HostDeTienda.Interceptor())
        .build()

    private val base: String get() = BuildConfig.API_BASE_URL.trimEnd('/')

    /** `(leidos, total)`; `total` es -1 cuando el servidor comprime y no dice el tamaño (la barra queda sin porcentaje). */
    fun interface Progreso {
        fun avance(leidos: Long, total: Long)
    }

    /**
     * @param leerCuerpo false = la respuesta se descarta (devuelve ""): guardar un mapa devuelve el mapa completo y no hace falta.
     * @param reintentar503 true solo para lecturas (saturación real).
     */
    suspend fun solicitar(
        metodo: String,
        ruta: String,
        json: JSONObject? = null,
        progreso: Progreso? = null,
        leerCuerpo: Boolean = true,
        reintentar503: Boolean = false,
    ): String = withContext(Dispatchers.IO) {
        val url = if (ruta.startsWith("http")) ruta else "$base/${ruta.trimStart('/')}"
        val cuerpo = json?.toString()
        var yaRenovo = false
        var ultimo503: ApiException? = null
        val intentos = if (reintentar503) 4 else 1
        var intento = 0
        while (intento < intentos) {
            intento += 1
            currentCoroutineContext().ensureActive()
            val tokenUsado = session.accessToken()
            val b = Request.Builder().url(url).header("Accept", "application/json")
            tokenUsado?.let { b.header("Authorization", "Bearer $it") }
            val media = cuerpo?.toRequestBody(jsonType)
            when (metodo) {
                "GET" -> b.get()
                "POST" -> b.post(media ?: "".toRequestBody(jsonType))
                "PUT" -> b.put(media ?: "".toRequestBody(jsonType))
                "PATCH" -> b.patch(media ?: "".toRequestBody(jsonType))
                "DELETE" -> if (media != null) b.delete(media) else b.delete()
                else -> error("Método no soportado: $metodo")
            }
            val llamada = http.newCall(b.build())
            val job = currentCoroutineContext().job
            val registro = job.invokeOnCompletion { if (it != null) llamada.cancel() }
            try {
                llamada.execute().use { res ->
                    val total = res.body?.contentLength() ?: -1L
                    val texto = if (res.isSuccessful && !leerCuerpo) {
                        drenar(res.body, total, progreso)
                        ""
                    } else {
                        leer(res.body, total, progreso)
                    }
                    if (res.isSuccessful) return@withContext texto
                    if (res.code == 503 && reintentar503) {
                        val espera = res.header("Retry-After")?.toIntOrNull()?.coerceAtLeast(1) ?: 2
                        ultimo503 = ApiClient.parseError(503, texto, espera)
                        Thread.sleep(espera * 1000L)
                        return@use
                    }
                    val error = ApiClient.parseError(res.code, texto, res.header("Retry-After")?.toIntOrNull())
                    if (error.code == 401 && tokenUsado != null && !yaRenovo && session.refreshToken() != null) {
                        yaRenovo = true
                        // La renovación va fuera de este `use`: aquí solo se marca que hay que repetir.
                        throw RenovarYRepetir(tokenUsado, error)
                    }
                    throw if (error.code == 401 && tokenUsado != null && yaRenovo) error.trasRenovar() else error
                }
            } catch (r: RenovarYRepetir) {
                if (api.renovarSesion(r.tokenUsado) != null) {
                    intento -= 1
                    continue
                }
                throw r.error
            } catch (e: IOException) {
                // Una llamada cancelada porque se cerró la pantalla sube como cancelación, no como «sin señal».
                currentCoroutineContext().ensureActive()
                throw e
            } finally {
                registro.dispose()
            }
        }
        throw ultimo503 ?: ApiException(503, "El servidor está saturado. Intenta de nuevo en unos segundos.", retryAfterSeconds = 2)
    }

    private class RenovarYRepetir(val tokenUsado: String, val error: ApiException) : Exception()

    private suspend fun leer(body: okhttp3.ResponseBody?, total: Long, progreso: Progreso?): String {
        if (body == null) return ""
        if (progreso == null) return body.string()
        val salida = java.io.ByteArrayOutputStream(if (total in 1..60_000_000) total.toInt() else 8192)
        body.byteStream().use { entrada ->
            val buf = ByteArray(16 * 1024)
            var leidos = 0L
            while (true) {
                currentCoroutineContext().ensureActive()
                val n = entrada.read(buf)
                if (n < 0) break
                salida.write(buf, 0, n)
                leidos += n
                progreso.avance(leidos, total)
            }
        }
        return salida.toString(Charsets.UTF_8.name())
    }

    private suspend fun drenar(body: okhttp3.ResponseBody?, total: Long, progreso: Progreso?) {
        if (body == null) return
        body.byteStream().use { entrada ->
            val buf = ByteArray(16 * 1024)
            var leidos = 0L
            while (true) {
                currentCoroutineContext().ensureActive()
                val n = entrada.read(buf)
                if (n < 0) break
                leidos += n
                progreso?.avance(leidos, total)
            }
        }
    }
}
