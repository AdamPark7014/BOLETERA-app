package mx.boletera.mobile.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import mx.boletera.mobile.BuildConfig
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Cartera del comprador: descarga, guarda cifrada y sirve sin conexión.
 * **Lo guardado siempre gana sobre la red.**
 */
class WalletRepository(context: Context) {

    private val appContext = context.applicationContext

    private val prefs: SharedPreferences by lazy {
        val masterKey = MasterKey.Builder(appContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            appContext,
            "boletera_wallet",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    private val http = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(6, TimeUnit.SECONDS)
        .addInterceptor(HostDeTienda.Interceptor())
        .build()

    fun ordenesGuardadas(): List<String> =
        prefs.getStringSet(KEY_ORDENES, emptySet())?.sorted() ?: emptyList()

    fun leerLocal(publicId: String): Wallet? =
        prefs.getString(claveCartera(publicId), null)?.let {
            runCatching { Wallet.fromJson(it) }.getOrNull()
        }

    fun guardar(wallet: Wallet) {
        prefs.edit()
            .putString(claveCartera(wallet.publicId), wallet.toJson())
            .putStringSet(KEY_ORDENES, ordenesGuardadas().toMutableSet().apply { add(wallet.publicId) })
            .apply()
    }

    fun olvidar(publicId: String) {
        prefs.edit()
            .remove(claveCartera(publicId))
            .putStringSet(KEY_ORDENES, ordenesGuardadas().toMutableSet().apply { remove(publicId) })
            .apply()
    }

    /** Eliminar la cuenta: se va la cartera guardada completa (cada boleto lleva la clave de su QR). */
    fun borrarTodo() {
        prefs.edit().clear().apply()
    }

    fun guardarMine(carteras: List<Wallet>) {
        prefs.edit()
            .putString(KEY_MINE_CACHE, JSONArray().apply {
                carteras.forEach { put(JSONObject(it.toJson())) }
            }.toString())
            .apply()
    }

    fun leerMineLocal(): List<Wallet> {
        val raw = prefs.getString(KEY_MINE_CACHE, null) ?: return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            (0 until arr.length()).map { Wallet.fromJson(arr.getJSONObject(it).toString()) }
        }.getOrDefault(emptyList())
    }

    /**
     * Cambia el token de acceso vencido por uno nuevo y devuelve el nuevo (o null). Lo pone la app (`ApiClient.renovarSesion`):
     * este repositorio usa su propio cliente HTTP y por sí solo no sabe renovar.
     */
    var renovador: (suspend (tokenUsado: String?) -> String?)? = null

    /** Con un 401 y un token en mano, renueva la sesión una vez y repite con el token nuevo. */
    private suspend fun <T> conRenovacion(token: String?, bloque: suspend (String?) -> T): T =
        try {
            bloque(token)
        } catch (e: WalletException) {
            val nuevo = if (e.codigo == 401 && !token.isNullOrBlank()) renovador?.invoke(token) else null
            if (nuevo != null) bloque(nuevo) else throw e
        }

    suspend fun descargar(publicId: String, accessToken: String?): Wallet =
        conRenovacion(accessToken) { descargarCon(publicId, it) }

    private suspend fun descargarCon(publicId: String, accessToken: String?): Wallet =
        withContext(Dispatchers.IO) {
            val url = "${BuildConfig.API_BASE_URL.trimEnd('/')}/orders/$publicId/wallet"
            val req = Request.Builder().url(url).get().apply {
                if (!accessToken.isNullOrBlank()) header("Authorization", "Bearer $accessToken")
            }.build()
            http.newCall(req).execute().use { res ->
                val cuerpo = res.body?.string().orEmpty()
                if (esBloqueoDeEntorno(res.code, cuerpo)) throw WalletException(MENSAJE_SIN_CONEXION_CON_BT, 503)
                if (!res.isSuccessful) throw WalletException(mensajeDeError(res.code, cuerpo), res.code)
                parseOrderWallet(JSONObject(cuerpo))
            }
        }

    /**
     * Cartera del usuario autenticado: `GET /orders/mine/wallet`.
     * Agrupa por evento; `publicId` sintético `mine:<eventId>` para la lista local.
     */
    suspend fun descargarMine(accessToken: String): List<Wallet> =
        conRenovacion(accessToken) { descargarMineCon(it ?: accessToken) }

    /**
     * El API pide confirmar el correo (`emailVerificationRequired` de la cartera): la cartera trae solo lo comprado con la
     * cuenta y lo aceptado por transferencia. Se conserva el último valor leído.
     */
    @Volatile
    var faltaConfirmarCorreo: Boolean = false
        private set

    private suspend fun descargarMineCon(accessToken: String): List<Wallet> =
        withContext(Dispatchers.IO) {
            val url = "${BuildConfig.API_BASE_URL.trimEnd('/')}/orders/mine/wallet"
            val req = Request.Builder().url(url).get()
                .header("Authorization", "Bearer $accessToken")
                .build()
            http.newCall(req).execute().use { res ->
                val cuerpo = res.body?.string().orEmpty()
                if (esBloqueoDeEntorno(res.code, cuerpo)) throw WalletException(MENSAJE_SIN_CONEXION_CON_BT, 503)
                if (!res.isSuccessful) {
                    // En «mis boletos» un 401 es la sesión, no «este boleto no es de esta cuenta».
                    val texto = if (res.code == 401) "Tu sesión venció. Vuelve a entrar." else mensajeDeError(res.code, cuerpo)
                    throw WalletException(texto, res.code)
                }
                val o = JSONObject(cuerpo)
                faltaConfirmarCorreo = o.optBoolean("emailVerificationRequired", false)
                val rotation = o.optInt("rotationSeconds", 15)
                val events = o.getJSONArray("events")
                (0 until events.length()).map { i ->
                    val g = events.getJSONObject(i)
                    val e = g.getJSONObject("event")
                    val arr = g.getJSONArray("tickets")
                    val eventId = e.getString("id")
                    Wallet(
                        publicId = "mine:$eventId",
                        rotationSeconds = rotation,
                        event = parseWalletEvent(e),
                        tickets = (0 until arr.length()).map { j ->
                            Wallet.parseTicket(arr.getJSONObject(j))
                        },
                    )
                }
            }
        }

    suspend fun cargarMine(accessToken: String?): ResultadoLista {
        val local = leerMineLocal()
        if (accessToken.isNullOrBlank()) {
            return ResultadoLista(local, sincronizada = false, aviso = if (local.isEmpty()) null
            else "Sin sesión · se muestran tus copias guardadas")
        }
        return try {
            val fresca = descargarMine(accessToken)
            guardarMine(fresca)
            ResultadoLista(fresca, sincronizada = true, aviso = null)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            // Sin señal y error del servidor NO son lo mismo (COMP-A4-02): cada causa dice lo suyo.
            val causa = causaDeFalla(e)
            if (local.isNotEmpty()) {
                ResultadoLista(local, sincronizada = false, aviso = avisoDeCopias(causa), causa = causa)
            } else {
                throw if (e is WalletException) e else WalletException(
                    "No se pudieron obtener tus boletos y no hay copia guardada.",
                    codigo = (e as? ApiException)?.code ?: 0,
                )
            }
        }
    }

    suspend fun cargar(publicId: String, accessToken: String?): Resultado {
        val local = leerLocal(publicId)
        return try {
            val fresca = descargar(publicId, accessToken)
            guardar(fresca)
            Resultado(fresca, sincronizada = true, aviso = null)
        } catch (e: Exception) {
            if (local != null) {
                Resultado(local, sincronizada = false, aviso = "Sin conexión · mostrando tu copia guardada")
            } else {
                throw if (e is WalletException) e else WalletException(
                    "No se pudo obtener el boleto y no hay copia guardada en este ${Aparato.nombre}.",
                )
            }
        }
    }

    data class Resultado(val wallet: Wallet, val sincronizada: Boolean, val aviso: String?)
    data class ResultadoLista(val carteras: List<Wallet>, val sincronizada: Boolean, val aviso: String?, val causa: CausaDeFalla? = null)

    private fun parseOrderWallet(o: JSONObject): Wallet {
        val e = o.getJSONObject("event")
        val arr = o.getJSONArray("tickets")
        val publicId = o.getString("publicId")
        return Wallet(
            publicId = publicId,
            rotationSeconds = o.optInt("rotationSeconds", 15),
            event = parseWalletEvent(e),
            tickets = (0 until arr.length()).map { i ->
                Wallet.parseTicket(arr.getJSONObject(i), orderPublicId = publicId)
            },
        )
    }

    private fun claveCartera(publicId: String) = "cartera:$publicId"

    private companion object {
        const val KEY_ORDENES = "ordenes"
        const val KEY_MINE_CACHE = "mine_cache"
    }
}

class WalletException(message: String, val codigo: Int = 0) : Exception(message)

/** La frase de una respuesta que no trajo boletos. */
internal fun mensajeDeError(codigo: Int, cuerpo: String): String = when (codigo) {
    401, 403 -> runCatching { JSONObject(cuerpo) }.getOrNull()
        // Sin correo confirmado el API lo dice; no es «de otra cuenta».
        ?.takeIf { it.optString("code") == "EMAIL_NOT_VERIFIED" }
        ?.optString("message")?.takeIf { it.isNotBlank() }
        ?: "Este boleto no es de esta cuenta. Revisa el código de la orden."
    404 -> "No encontramos esa orden. Comprueba el código."
    400 -> runCatching { JSONObject(cuerpo).optString("message") }
        .getOrNull()?.takeIf { it.isNotBlank() }
        ?: "La orden todavía no está pagada."
    in 500..599 -> "El servidor no responde. Tu copia guardada sigue sirviendo."
    else -> "No se pudo obtener el boleto (error $codigo)."
}

/** Una sola frase para cuando se muestran las copias guardadas, según por qué no se pudo actualizar. */
fun avisoDeCopias(causa: CausaDeFalla): String = when (causa) {
    CausaDeFalla.SIN_SENAL -> "Sin señal · tus boletos siguen funcionando"
    CausaDeFalla.SESION -> "Tu sesión venció · se muestran tus copias guardadas"
    CausaDeFalla.SERVIDOR, CausaDeFalla.OTRA -> "No pudimos actualizar tus boletos · los guardados siguen funcionando"
}
