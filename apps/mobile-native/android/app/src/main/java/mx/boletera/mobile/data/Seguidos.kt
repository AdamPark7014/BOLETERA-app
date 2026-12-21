package mx.boletera.mobile.data

import org.json.JSONObject
import java.net.URLEncoder

/*
 * Seguir artistas y recintos, y «Avísame cuando abra la venta» (paridad con la tienda web, 20-12-2026).
 *
 *   GET    me/follows                     → { items: [{ kind, targetId, followedAt, target: { id, name, slug, image|city } }] }
 *   GET    me/follows/events              → { items: [{ id, slug, title, startsAt, venue, city, because }] }
 *   GET    me/follows/:kind/:id           → { following, followers }
 *   POST   me/follows/:kind/:id           → { following: true, followers }
 *   DELETE me/follows/:kind/:id           → { following: false }
 *   GET    me/sale-alerts                 → { items: [{ eventId, notifiedAt, saleOpen, event: { id, slug, title, image, startsAt, salesStartAt } }] }
 *   POST / DELETE me/sale-alerts/:eventId
 *
 * Es la parte pura (rutas y lectura de respuestas): la pantalla solo la usa. La regla de negocio vive en el API.
 */

/** Lo que se puede seguir desde la app; `clave` es el `kind` que espera el API. */
enum class TipoSeguido(val clave: String) {
    ARTISTA("ARTIST"),
    RECINTO("VENUE"),
}

private fun codificar(texto: String): String = URLEncoder.encode(texto.trim(), "UTF-8").replace("+", "%20")

/** `me/follows/ARTIST/:id`, con el id codificado por si trae caracteres raros. */
fun rutaDeSeguir(tipo: TipoSeguido, id: String): String = "me/follows/${tipo.clave}/${codificar(id)}"

/** `me/sale-alerts/:eventId`. */
fun rutaDeAvisoDeVenta(eventId: String): String = "me/sale-alerts/${codificar(eventId)}"

/** Cómo está el botón «Seguir» de un artista o recinto. `seguidores` es null si el API no lo dijo. */
data class EstadoSeguir(val siguiendo: Boolean, val seguidores: Int?)

/** Respuesta de `GET`, `POST` o `DELETE me/follows/:kind/:id`. Un texto roto no tira la pantalla: queda «sin seguir». */
fun parseEstadoSeguir(raw: String): EstadoSeguir {
    val o = runCatching { JSONObject(raw) }.getOrNull() ?: return EstadoSeguir(false, null)
    return EstadoSeguir(
        siguiendo = o.optBoolean("following", false),
        seguidores = if (o.has("followers") && !o.isNull("followers")) o.optInt("followers") else null,
    )
}

/** «1 seguidor», «2,310 seguidores»; null si no hay cifra o es cero (no se enseña un «0 seguidores»). */
fun textoDeSeguidores(n: Int?): String? = when {
    n == null || n <= 0 -> null
    n == 1 -> "1 seguidor"
    else -> String.format(java.util.Locale.US, "%,d seguidores", n)
}

/** A quién sigue la persona (`GET me/follows`). */
data class Seguido(
    val tipo: TipoSeguido,
    val id: String,
    val nombre: String,
    val slug: String?,
    /** Foto del artista. */
    val imagen: String?,
    /** Ciudad del recinto. */
    val ciudad: String?,
)

fun parseSeguidos(raw: String): List<Seguido> {
    val items = runCatching { JSONObject(raw).optJSONArray("items") }.getOrNull() ?: return emptyList()
    return (0 until items.length()).mapNotNull { i ->
        val it = items.optJSONObject(i) ?: return@mapNotNull null
        val tipo = TipoSeguido.entries.firstOrNull { t -> t.clave == it.optString("kind") } ?: return@mapNotNull null
        val t = it.optJSONObject("target") ?: return@mapNotNull null
        val id = it.optStringOrNull("targetId") ?: t.optStringOrNull("id") ?: return@mapNotNull null
        Seguido(tipo, id, t.optStringOrNull("name") ?: return@mapNotNull null, t.optStringOrNull("slug"), t.optStringOrNull("image"), t.optStringOrNull("city"))
    }
}

/** Una fecha próxima de alguien a quien se sigue (`GET me/follows/events`). `porque` es «Porque sigues a …». */
data class FechaDeSeguido(
    val id: String,
    val slug: String,
    val titulo: String,
    val inicio: String?,
    val recinto: String?,
    val ciudad: String?,
    val porque: String?,
    /** `timezone` (IANA) del evento; null = Ciudad de México. */
    val timezone: String? = null,
)

fun parseFechasDeSeguidos(raw: String): List<FechaDeSeguido> {
    val items = runCatching { JSONObject(raw).optJSONArray("items") }.getOrNull() ?: return emptyList()
    return (0 until items.length()).mapNotNull { i ->
        val o = items.optJSONObject(i) ?: return@mapNotNull null
        val id = o.optStringOrNull("id") ?: return@mapNotNull null
        FechaDeSeguido(
            id = id,
            slug = o.optStringOrNull("slug") ?: id,
            titulo = o.optStringOrNull("title") ?: return@mapNotNull null,
            inicio = o.optStringOrNull("startsAt"),
            recinto = o.optStringOrNull("venue"),
            ciudad = o.optStringOrNull("city"),
            porque = o.optStringOrNull("because"),
            timezone = o.optStringOrNull("timezone"),
        )
    }
}

/** Un «Avísame cuando abra la venta» de la persona (`GET me/sale-alerts`). */
data class AvisoDeVentaPropio(
    val eventId: String,
    val slug: String,
    val titulo: String,
    val imagen: String?,
    val inicio: String?,
    /** Cuándo abre la venta; null si el evento no la tiene programada. */
    val abreVenta: String?,
    /** La venta ya abrió: es momento de comprar. */
    val ventaAbierta: Boolean,
    /** Ya se le avisó. */
    val avisado: Boolean,
)

fun parseAvisosDeVentaPropios(raw: String): List<AvisoDeVentaPropio> {
    val items = runCatching { JSONObject(raw).optJSONArray("items") }.getOrNull() ?: return emptyList()
    return (0 until items.length()).mapNotNull { i ->
        val it = items.optJSONObject(i) ?: return@mapNotNull null
        val e = it.optJSONObject("event") ?: return@mapNotNull null
        val id = it.optStringOrNull("eventId") ?: e.optStringOrNull("id") ?: return@mapNotNull null
        AvisoDeVentaPropio(
            eventId = id,
            slug = e.optStringOrNull("slug") ?: id,
            titulo = e.optStringOrNull("title") ?: return@mapNotNull null,
            imagen = e.optStringOrNull("image"),
            inicio = e.optStringOrNull("startsAt"),
            abreVenta = e.optStringOrNull("salesStartAt"),
            ventaAbierta = it.optBoolean("saleOpen", false),
            avisado = !it.isNull("notifiedAt") && it.optStringOrNull("notifiedAt") != null,
        )
    }
}
