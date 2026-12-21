package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

/** Quién se presenta en un evento (`artists[]` de la ficha), en el orden del cartel. */
data class ArtistRef(
    val name: String,
    val slug: String,
    val image: String?,
    val genre: String?,
    /** "HEADLINER" o "SUPPORT". */
    val role: String?,
)

/** Página del artista: `GET discovery/artists/{slug}`. */
data class ArtistProfile(
    /** Para seguirlo (`me/follows/ARTIST/:id`); null si el API no lo manda. */
    val id: String? = null,
    val name: String,
    val slug: String,
    val bio: String?,
    val image: String?,
    val genre: String?,
    val website: String?,
    val instagram: String?,
    val spotify: String?,
    /** Sus fechas públicas próximas, con el mismo formato de la cartelera. */
    val events: List<CatalogEvent>,
    /** true si hay más fechas de las que caben en la página. */
    val truncated: Boolean,
)

internal fun parseArtistRefs(arr: JSONArray?): List<ArtistRef> {
    if (arr == null) return emptyList()
    return (0 until arr.length()).mapNotNull { i ->
        val o = arr.optJSONObject(i) ?: return@mapNotNull null
        val name = o.optStringOrNull("name") ?: return@mapNotNull null
        val slug = o.optStringOrNull("slug") ?: return@mapNotNull null
        ArtistRef(
            name = name,
            slug = slug,
            image = o.optStringOrNull("image"),
            genre = o.optStringOrNull("genre"),
            role = o.optStringOrNull("role"),
        )
    }
}

internal fun parseArtistProfile(raw: String): ArtistProfile {
    val o = JSONObject(raw)
    val events = o.optJSONArray("events")
    return ArtistProfile(
        id = o.optStringOrNull("id"),
        name = o.getString("name"),
        slug = o.getString("slug"),
        bio = o.optStringOrNull("bio"),
        image = o.optStringOrNull("image"),
        genre = o.optStringOrNull("genre"),
        website = o.optStringOrNull("website"),
        instagram = o.optStringOrNull("instagram"),
        spotify = o.optStringOrNull("spotify"),
        events = if (events == null) emptyList()
        else (0 until events.length()).mapNotNull { i ->
            events.optJSONObject(i)?.let { parseCatalogEvent(it) }
        },
        truncated = o.optBoolean("truncated", false),
    )
}

/** «Con: Artista A, Artista B» como texto plano (lectores de pantalla y pruebas); null si no hay. */
fun conArtistas(artistas: List<ArtistRef>): String? =
    artistas.takeIf { it.isNotEmpty() }?.joinToString(", ", prefix = "Con: ") { it.name }

/** Ruta del API para un artista; el slug va codificado por si trae caracteres raros. */
fun artistPath(slug: String): String =
    "discovery/artists/" + URLEncoder.encode(slug.trim(), "UTF-8").replace("+", "%20")

/**
 * Solo http(s) se abre desde la página del artista: un dato mal capturado
 * (`javascript:`, `file:`, `intent:`) no debe llegar a un Intent.
 */
fun enlaceSeguro(url: String?): String? {
    val limpio = url?.trim().orEmpty()
    if (limpio.isEmpty()) return null
    val minus = limpio.lowercase()
    return if (minus.startsWith("https://") || minus.startsWith("http://")) limpio else null
}
