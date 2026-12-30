package mx.boletera.mobile.data

import org.json.JSONObject
import java.net.URLEncoder

/** La página pública de un recinto: `GET discovery/venues/{slug}`. */
data class RecintoPublico(
    /** Para seguirlo (`me/follows/VENUE/:id`). */
    val id: String?,
    val slug: String,
    val nombre: String,
    val descripcion: String?,
    val direccion: String?,
    val ciudad: String?,
    val estado: String?,
    val telefono: String?,
    val sitio: String?,
    val imagen: String?,
    /** Horario de taquilla; null = solo venta en línea. */
    val horarioTaquilla: String?,
    val lugares: Int?,
    val lat: Double?,
    val lng: Double?,
    /** Próximos eventos, uno por evento aunque tenga varias fechas. */
    val eventos: List<CatalogEvent>,
    /** El evento con cuyo mapa se ve el recinto en 3D; null si el recinto no tiene plano a la vista. */
    val eventoDel3D: String?,
    /** Sin función con plano: el plano en uso del recinto (`discovery/plans/{layoutId}`). */
    val planoSinEvento: String? = null,
) {
    val tiene3D: Boolean get() = eventoDel3D != null || planoSinEvento != null

    /** «Puebla · 5,800 lugares», saltando lo que falte. */
    val linea: String
        get() = listOfNotNull(
            ciudad,
            lugares?.takeIf { it > 0 }?.let { "${String.format(java.util.Locale.US, "%,d", it)} lugares" },
        ).joinToString(" · ")

    /** Lo que se busca en el mapa del teléfono. */
    val lugarEnMapa: String get() = listOfNotNull(nombre, direccion, ciudad).joinToString(", ")
}

/** El slug va codificado por si trae caracteres raros. */
fun rutaDeRecinto(slug: String): String = "discovery/venues/" + URLEncoder.encode(slug.trim(), "UTF-8").replace("+", "%20")

/** El plano en uso de un recinto, sin pasar por un evento; 404 si ya no está en uso o está vacío. */
fun rutaDePlano(layoutId: String): String = "discovery/plans/" + URLEncoder.encode(layoutId.trim(), "UTF-8").replace("+", "%20")

/** null si el API no conoce el recinto (contesta `null` cuando no hay organización). */
internal fun parseRecintoPublico(crudo: String): RecintoPublico? {
    val o = runCatching { JSONObject(crudo) }.getOrNull() ?: return null
    val nombre = o.optStringOrNull("name") ?: return null
    val slug = o.optStringOrNull("slug") ?: return null
    val eventos = o.optJSONArray("events")
    val planos = o.optJSONArray("plans")?.let { p -> (0 until p.length()).mapNotNull { i -> p.optJSONObject(i) } }.orEmpty()
    val eventoDel3D = planos.firstNotNullOfOrNull { it.optStringOrNull("eventSlug") }
    return RecintoPublico(
        id = o.optStringOrNull("id"),
        slug = slug,
        nombre = nombre,
        descripcion = o.optStringOrNull("description"),
        direccion = o.optStringOrNull("address"),
        ciudad = o.optStringOrNull("city"),
        estado = o.optStringOrNull("state"),
        telefono = o.optStringOrNull("phone"),
        sitio = enlaceSeguro(o.optStringOrNull("website")),
        imagen = o.optStringOrNull("image"),
        horarioTaquilla = o.optStringOrNull("boxOfficeHours"),
        lugares = o.optInt("totalCapacity", 0).takeIf { it > 0 },
        lat = o.optDoubleOrNull("latitude"),
        lng = o.optDoubleOrNull("longitude"),
        eventos = if (eventos == null) emptyList()
        else unoPorEvento((0 until eventos.length()).mapNotNull { i -> eventos.optJSONObject(i)?.let { parseCatalogEvent(it) } }),
        eventoDel3D = eventoDel3D,
        planoSinEvento = if (eventoDel3D != null) null else planos.firstNotNullOfOrNull { it.optStringOrNull("layoutId") },
    )
}
