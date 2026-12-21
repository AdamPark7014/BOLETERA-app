package mx.boletera.mobile.data

import android.content.Context
import android.net.Uri
import org.json.JSONObject

/*
 * Versión mínima de la app (API 6ca7af58, `GET app/config?platform=android&version=`). Con claves del QR y contratos que
 * cambian, una app vieja no debe seguir operando: UPDATE_REQUIRED cierra el paso con «Actualiza Black Ticket» y manda a la
 * tienda; UPDATE_AVAILABLE solo avisa, sin estorbar. Sin señal o con una respuesta rara NO se bloquea nada: lo guardado en el
 * teléfono (los boletos y su QR) debe seguir sirviendo.
 */
sealed interface EstadoDeVersion {
    /** Al día, sin respuesta o sin señal: la app sigue como siempre. */
    data object Ok : EstadoDeVersion

    /** Hay una versión nueva; se avisa sin estorbar y la persona decide. */
    data class Disponible(val mensaje: String, val urlTienda: String, val version: String?) : EstadoDeVersion

    /** Esta versión ya no puede operar: pantalla de actualizar, sin salida. */
    data class Obligatoria(val mensaje: String, val urlTienda: String) : EstadoDeVersion
}

/** Dirección de la ficha en Google Play: la que manda el API o, si no hay, la del paquete (sin el sufijo `.debug`). */
fun urlDeTienda(storeUrl: String?, paquete: String): String =
    storeUrl?.trim()?.takeIf { it.startsWith("https://") || it.startsWith("http://") || it.startsWith("market://") }
        ?: "https://play.google.com/store/apps/details?id=${paquete.removeSuffix(".debug")}"

fun parseEstadoDeVersion(raw: String, paquete: String): EstadoDeVersion {
    val o = runCatching { JSONObject(raw) }.getOrNull() ?: return EstadoDeVersion.Ok
    val android = o.optJSONObject("platforms")?.optJSONObject("android")
    val tienda = urlDeTienda(android?.optString("storeUrl"), paquete)
    val ultima = android?.optString("latestVersion")?.takeIf { it.isNotBlank() && it != "null" }
    val mensaje = o.optString("message").takeIf { it.isNotBlank() && it != "null" }
    return when (o.optString("status")) {
        "UPDATE_REQUIRED" -> EstadoDeVersion.Obligatoria(mensaje ?: "Hay una versión nueva de Black Ticket. Actualiza la app para seguir.", tienda)
        "UPDATE_AVAILABLE" -> EstadoDeVersion.Disponible(mensaje ?: "Hay una versión nueva de Black Ticket.", tienda, ultima)
        else -> EstadoDeVersion.Ok
    }
}

/*
 * Lo que el servidor dice de los botones de «Continuar con…» (`social` de `GET app/config`: solo booleanos, nunca los
 * identificadores). En Android solo existe Google. Regla (20-12-2026): `false` = el botón se esconde; `true` = sale; y SIN el
 * dato (un servidor anterior que no manda `social`, una respuesta rara o sin respuesta de red) = sale: ese servidor puede
 * tener Google bien configurado. Si al intentar el servidor contesta 503 `SOCIAL_LOGIN_NOT_CONFIGURED`, entonces sí se
 * esconde y se dice «Entra con tu correo». La compilación además tiene que traer su ID de cliente web.
 */
data class ConfigSocial(
    /** `null` = el servidor no lo dijo. */
    val google: Boolean?,
    val apple: Boolean?,
) {
    companion object {
        /** Un servidor que no manda `social`: no dice nada de ninguno. */
        val SIN_DATO = ConfigSocial(google = null, apple = null)
    }
}

/**
 * Lee `social` de la respuesta de `app/config`. `null` solo si lo recibido ni siquiera es un objeto JSON (no hay respuesta que
 * valga: se queda lo último que se supo). Un objeto sin `social`, o con valores que no son booleanos, deja ese dato en `null`.
 */
fun parseConfigSocial(raw: String): ConfigSocial? {
    val o = runCatching { JSONObject(raw) }.getOrNull() ?: return null
    val social = o.optJSONObject("social") ?: return ConfigSocial.SIN_DATO
    return ConfigSocial(google = social.opt("google") as? Boolean, apple = social.opt("apple") as? Boolean)
}

/** `GET app/config` de esta versión de la app: pública (sin sesión), sirve en la pantalla de Entrar. Lanza lo mismo que el cliente HTTP. */
suspend fun ApiClient.pedirConfigDeApp(version: String): String =
    get("app/config?platform=android&version=${Uri.encode(version)}", auth = false)

/**
 * ¿Sale «Continuar con Google»? Pide el ID de cliente web de la compilación; se esconde si el servidor dijo `false` o si en
 * esta sesión contestó 503 al intentar entrar. Sin dato del servidor, sale.
 */
fun googleVisible(clienteWeb: String, servidor: ConfigSocial?, ocultoEnSesion: Boolean = false): Boolean =
    clienteWeb.isNotBlank() && servidor?.google != false && !ocultoEnSesion

/**
 * Google escondido en esta sesión de la app porque el servidor contestó 503 `SOCIAL_LOGIN_NOT_CONFIGURED` al intentar. Se
 * comparte entre Entrar y la baja de cuenta y NO se guarda: el servidor puede configurarse después.
 */
object SocialEnSesion {
    @Volatile
    var googleOculto: Boolean = false
}

/** Dónde se recuerda lo último que dijo el servidor (SharedPreferences en la app; un mapa en las pruebas). */
interface AlmacenSocial {
    /** `null` = el servidor no lo había dicho. */
    fun leer(clave: String): Boolean?

    /** `null` borra el dato. */
    fun guardar(clave: String, valor: Boolean?)
}

/** El almacén de la app: las mismas preferencias del comprador (`boletera_comprador`). */
fun almacenSocialDe(contexto: Context): AlmacenSocial {
    val prefs = contexto.applicationContext.getSharedPreferences("boletera_comprador", Context.MODE_PRIVATE)
    return object : AlmacenSocial {
        override fun leer(clave: String): Boolean? = if (prefs.contains(clave)) prefs.getBoolean(clave, false) else null
        override fun guardar(clave: String, valor: Boolean?) {
            prefs.edit().apply { if (valor == null) remove(clave) else putBoolean(clave, valor) }.apply()
        }
    }
}

/**
 * Lo último que dijo el servidor de `social`, recordado en el teléfono: Entrar sale ya armado al abrir la app y no brinca
 * cuando llega la respuesta. Antes de la primera respuesta, sin dato (los botones salen). Un 503 al intentar entrar NO se
 * recuerda: vale solo en esa sesión, porque el servidor puede configurarse después.
 */
class RecuerdoSocial(private val almacen: AlmacenSocial) {
    fun leer(): ConfigSocial = ConfigSocial(google = almacen.leer(CLAVE_GOOGLE), apple = almacen.leer(CLAVE_APPLE))

    /** La respuesta del servidor. Un dato que no trae se olvida (vuelve a «sin dato»: el botón sale). */
    fun guardar(c: ConfigSocial) {
        almacen.guardar(CLAVE_GOOGLE, c.google)
        almacen.guardar(CLAVE_APPLE, c.apple)
    }

    companion object {
        const val CLAVE_GOOGLE = "social_servidor_google"
        const val CLAVE_APPLE = "social_servidor_apple"
    }
}
