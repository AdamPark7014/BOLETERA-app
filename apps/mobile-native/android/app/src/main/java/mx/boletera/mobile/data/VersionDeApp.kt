package mx.boletera.mobile.data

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
