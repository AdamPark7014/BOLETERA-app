package mx.boletera.mobile.data

import org.json.JSONObject
import java.net.URLEncoder

/** Taquilla de un recinto: lo que necesita quien quiere comprar en persona. */
data class PuntoVenta(
    val nombre: String,
    val slug: String,
    val direccion: String,
    val ciudad: String,
    val horario: String,
    val telefono: String?,
    val proximos: Int,
    val siguientes: List<String>,
)

data class CiudadPuntos(val ciudad: String, val puntos: List<PuntoVenta>)

internal fun JSONObject.optIntOrNull(key: String): Int? =
    if (has(key) && !isNull(key)) optInt(key) else null

/** `GET discovery/points-of-sale` → ciudades con sus taquillas, en el orden del API. */
internal fun parsePuntosVenta(raw: String): List<CiudadPuntos> {
    val cities = JSONObject(raw).optJSONArray("cities") ?: return emptyList()
    return (0 until cities.length()).mapNotNull { i ->
        val c = cities.getJSONObject(i)
        val arr = c.optJSONArray("points") ?: return@mapNotNull null
        val puntos = (0 until arr.length()).mapNotNull { j ->
            val p = arr.getJSONObject(j)
            val horario = p.optStringOrNull("boxOfficeHours")?.trim().orEmpty()
            if (horario.isEmpty()) return@mapNotNull null
            val next = p.optJSONArray("nextEvents")
            PuntoVenta(
                nombre = p.optString("name"),
                slug = p.optString("slug"),
                direccion = listOfNotNull(
                    p.optStringOrNull("address"),
                    p.optStringOrNull("postalCode")?.let { "C.P. $it" },
                ).joinToString(" · "),
                ciudad = p.optString("city"),
                horario = horario,
                telefono = p.optStringOrNull("phone"),
                proximos = p.optInt("upcomingCount", 0),
                siguientes = if (next == null) emptyList()
                else (0 until next.length()).map { k -> next.getJSONObject(k).optString("title") },
            )
        }
        if (puntos.isEmpty()) null else CiudadPuntos(c.optString("city"), puntos)
    }
}

private fun enc(text: String): String = URLEncoder.encode(text, "UTF-8").replace("+", "%20")

/** Abre WhatsApp con la duda ya encabezada por el evento (mismo texto que la web). */
fun whatsappUrl(digits: String, title: String, cuando: String?): String {
    val detalle = if (cuando.isNullOrBlank()) "" else " ($cuando)"
    return "https://wa.me/$digits?text=" + enc("Hola, tengo una duda sobre «$title»$detalle.")
}

/** Ficha pública del evento, sin parámetros, para compartir. */
fun eventShareUrl(webBase: String, slug: String): String = "${webBase.trimEnd('/')}/events/$slug"

fun mapsUrl(vararg partes: String?): String =
    "https://www.google.com/maps/search/?api=1&query=" +
        enc(partes.filterNotNull().filter { it.isNotBlank() }.joinToString(", "))
