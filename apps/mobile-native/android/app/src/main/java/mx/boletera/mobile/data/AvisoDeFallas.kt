package mx.boletera.mobile.data

import android.content.Context
import mx.boletera.mobile.BuildConfig
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * Avisa al servidor que la app falló: `POST vigia/fallas`, pública y siempre 204.
 *
 * Viaja solo la clase del error, el archivo, la línea, la pantalla y la versión. NUNCA el mensaje del error (puede traer un correo o
 * un folio), la sesión ni nada de la persona o su tarjeta. Sin señal, el aviso se pierde: avisar no frena ni truena la pantalla.
 */
object AvisoDeFallas {
    /** `cierre`: la app se cerró sola · `gpu`: el 3D no pudo abrir. */
    enum class Tipo(val clave: String) { CIERRE("cierre"), GPU("gpu") }

    private const val MAXIMO_POR_ARRANQUE = 5
    private const val ARCHIVO = "fallas"
    private const val CLAVE_CIERRE = "cierre"
    private const val PAQUETE = "mx.boletera"

    /** La pantalla abierta, como patrón («/comprador/event/{slug}»): sin ids ni folios. */
    @Volatile
    var pantalla: String = "/"

    private val enviadas = AtomicInteger(0)

    @Volatile
    private var instalado = false

    private val http by lazy {
        OkHttpClient.Builder().connectTimeout(8, TimeUnit.SECONDS).callTimeout(12, TimeUnit.SECONDS).build()
    }

    /** Una vez por arranque: manda el cierre de la vez pasada, si lo hubo, y queda atento al siguiente. */
    @Synchronized
    fun instalar(contexto: Context) {
        if (instalado) return
        instalado = true
        val app = contexto.applicationContext
        val anterior = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { hilo, error ->
            // Se guarda y ya: con la app cayéndose no hay tiempo para la red. Sale al abrirla otra vez.
            runCatching {
                app.getSharedPreferences(ARCHIVO, Context.MODE_PRIVATE).edit().putString(CLAVE_CIERRE, cuerpo(Tipo.CIERRE, error, pantalla).toString()).commit()
            }
            anterior?.uncaughtException(hilo, error)
        }
        Thread {
            runCatching {
                val guardado = app.getSharedPreferences(ARCHIVO, Context.MODE_PRIVATE)
                val cierre = guardado.getString(CLAVE_CIERRE, null)
                if (cierre != null) {
                    guardado.edit().remove(CLAVE_CIERRE).commit()
                    enviar(cierre)
                }
            }
        }.start()
    }

    /** Una falla que la app sí atrapó. [codigo] es un código propio («sin-webgl»), nunca un mensaje. */
    fun avisar(tipo: Tipo, codigo: String, archivo: String) {
        enviar(cuerpo(tipo, nombreDe(codigo), archivo, null, pantalla).toString())
    }

    internal fun cuerpo(tipo: Tipo, error: Throwable, ruta: String): JSONObject {
        val causa = causaDe(error)
        val lugar = causa.stackTrace.firstOrNull { it.className.startsWith(PAQUETE) } ?: causa.stackTrace.firstOrNull()
        return cuerpo(tipo, causa.javaClass.name, lugar?.fileName, lugar?.lineNumber, ruta)
    }

    internal fun cuerpo(tipo: Tipo, nombre: String, archivo: String?, linea: Int?, ruta: String): JSONObject = JSONObject().apply {
        put("origen", "app-android")
        put("tipo", tipo.clave)
        put("nombre", nombre)
        if (archivo != null) put("archivo", archivo)
        if (linea != null && linea > 0) put("linea", linea)
        put("ruta", ruta)
        put("version", "${BuildConfig.VERSION_NAME}+${BuildConfig.VERSION_CODE}")
    }

    /** El servidor solo acepta letras, números, punto, «_» y «$». */
    internal fun nombreDe(codigo: String): String = codigo.replace(Regex("[^A-Za-z0-9_.$]"), "_")

    /** Lo que de verdad falló, no la envoltura; con tope por si una causa se apunta a sí misma. */
    private fun causaDe(error: Throwable): Throwable {
        var actual = error
        repeat(8) { actual = actual.cause ?: return actual }
        return actual
    }

    private fun enviar(json: String) {
        if (enviadas.incrementAndGet() > MAXIMO_POR_ARRANQUE) return
        runCatching {
            val pedido = Request.Builder()
                .url(BuildConfig.API_BASE_URL.trimEnd('/') + "/vigia/fallas")
                .post(json.toRequestBody("application/json; charset=utf-8".toMediaType()))
                .build()
            http.newCall(pedido).enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) = Unit
                override fun onResponse(call: Call, response: Response) = response.close()
            })
        }
    }
}
