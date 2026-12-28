package mx.boletera.mobile.data

import kotlin.math.roundToInt
import org.json.JSONArray
import org.json.JSONObject

/*
 * Lo que pasa con un evento ahora mismo: quién ya entró, qué lugares están apartados o son cortesía y cómo va su reventa. Solo se mira.
 * Las mismas rutas y reglas que `AdminPagosOperacion.swift` de iPhone.
 */

// ───────────────────────── Acceso en vivo ─────────────────────────

/** Una puerta o zona: cuántos entraron por ahí y qué parte del total (0 a 100). */
data class PuntoDeAcceso(val nombre: String, val entradas: Int, val porcentaje: Int)

data class AccesoEnVivo(val entraron: Int, val vendidos: Int, val sinEntrar: Int, val puntos: List<PuntoDeAcceso>) {
    /** 0 a 1: lo que ya entró sobre lo vendido. */
    val avance: Float get() = if (vendidos <= 0) 0f else (entraron.toFloat() / vendidos).coerceIn(0f, 1f)

    val resumen: String
        get() = when {
            vendidos == 0 -> "Todavía no hay boletos vendidos."
            entraron == 0 -> "Aún no entra nadie."
            else -> "Ha entrado el ${(avance * 100).roundToInt()} % de lo vendido."
        }
}

/** `metrics/access` de las últimas 48 horas: cubre la función de hoy y la de ayer sin traer meses de escaneos. */
fun rutaDeAcceso(eventoId: String, ahora: Long): String =
    "metrics/access" + consultaDeReporte(FormatoEquipo.isoUtc(ahora - 48L * 3_600_000L), FormatoEquipo.isoUtc(ahora), null, eventoId)

fun parseAccesoEnVivo(raw: String): AccesoEnVivo {
    val o = JSONObject(raw)
    val vendidos = o.optInt("ticketsSold")
    val entraron = o.optInt("ticketsCheckedIn")
    val filas = o.optJSONObject("trafficByAccessPoint")?.optJSONArray("rows") ?: JSONArray()
    val puntos = (0 until filas.length()).mapNotNull { filas.optJSONObject(it) }.mapNotNull { f ->
        val nombre = f.textoDe("label") ?: f.textoDe("key") ?: return@mapNotNull null
        PuntoDeAcceso(nombre, f.optInt("value"), f.numeroDe("percentOfTotal")?.roundToInt() ?: 0)
    }
    return AccesoEnVivo(
        entraron = entraron,
        vendidos = vendidos,
        sinEntrar = if (o.has("ticketsNoShow")) o.optInt("ticketsNoShow") else maxOf(0, vendidos - entraron),
        puntos = puntos.sortedByDescending { it.entradas },
    )
}

// ───────────────────────── Apartados y cortesías ─────────────────────────

data class CortesiaEntregada(val aNombreDe: String, val boletos: Int)

data class LugaresDelEvento(
    val capacidad: Int,
    val vendidos: Int,
    val apartados: Int,
    val bloqueados: Int,
    val disponibles: Int,
    /** Zonas con algo apartado y cuántos. */
    val zonas: List<Pair<String, Int>>,
    /** `null` si el rol no puede leer órdenes o esa lectura falló: el resto se enseña igual. */
    val cortesias: List<CortesiaEntregada>?,
)

fun parseLugaresDelEvento(raw: String, eventoId: String, cortesias: List<CortesiaEntregada>?): LugaresDelEvento {
    val r = JSONObject(raw).optJSONObject("summary") ?: JSONObject()
    return LugaresDelEvento(
        capacidad = r.optInt("totalCapacity"),
        vendidos = r.optInt("sold"),
        apartados = if (r.has("held")) r.optInt("held") else r.optInt("activeHolds"),
        bloqueados = r.optInt("blocked"),
        disponibles = r.optInt("available"),
        zonas = parseOcupacionDeZonas(raw, eventoId).filter { it.apartados > 0 }.map { it.zona to it.apartados },
        cortesias = cortesias,
    )
}

fun boletosEnPalabras(n: Int): String = if (n == 1) "1 boleto" else "${FormatoEquipo.entero(n)} boletos"

// ───────────────────────── Reventa del evento ─────────────────────────

/** A partir de este sobreprecio (%) un anuncio merece revisión: el mismo umbral de la web y de iPhone. */
const val UMBRAL_DE_SOBREPRECIO = 20.0

data class AnuncioDeReventa(
    val id: String,
    val zona: String,
    /** «Fila C · asiento 12»; `null` si la zona no tiene asientos numerados. */
    val lugar: String?,
    val pedido: Double,
    val original: Double?,
    val ofertas: Int,
) {
    val sobreprecio: Double? get() = original?.takeIf { it > 0 }?.let { (pedido - it) / it * 100 }
    val enAlerta: Boolean get() = (sobreprecio ?: 0.0) > UMBRAL_DE_SOBREPRECIO
}

data class ReventaDelEvento(
    val activos: Int,
    val vendidos: Int,
    val volumen: Double,
    val sobreprecioMedio: Double?,
    val sobreprecioMaximo: Double?,
    val anuncios: List<AnuncioDeReventa>,
) {
    val enAlerta: Int get() = anuncios.count { it.enAlerta }
}

/** «+25 %», «-10 %», «Igual al original» o «Sin dato». */
fun textoDeSobreprecio(valor: Double?): String {
    if (valor == null || !valor.isFinite()) return "Sin dato"
    val r = valor.roundToInt()
    return if (r == 0) "Igual al original" else (if (r > 0) "+" else "") + "$r %"
}

fun parseReventaDelEvento(estadisticas: String, anuncios: String): ReventaDelEvento {
    val e = JSONObject(estadisticas)
    val marca = e.optJSONObject("markup") ?: JSONObject()
    val texto = anuncios.trimStart()
    val lista = if (texto.startsWith("[")) JSONArray(texto) else JSONObject(texto).let { it.optJSONArray("listings") ?: it.optJSONArray("items") ?: JSONArray() }
    val filas = (0 until lista.length()).mapNotNull { lista.optJSONObject(it) }.mapNotNull { a ->
        val id = a.textoDe("id") ?: return@mapNotNull null
        val boleto = a.optJSONObject("ticket") ?: JSONObject()
        val oferta = boleto.optJSONObject("offer") ?: JSONObject()
        val lugar = listOfNotNull(boleto.textoDe("row")?.let { "Fila $it" }, boleto.textoDe("seatNumber")?.let { "asiento $it" })
        AnuncioDeReventa(
            id = id,
            zona = oferta.textoDe("name") ?: oferta.textoDe("zone") ?: boleto.textoDe("section") ?: "Zona",
            lugar = lugar.joinToString(" · ").ifEmpty { null },
            pedido = a.numeroDe("askingPrice") ?: 0.0,
            original = a.optJSONObject("priceComparison")?.numeroDe("originalPrice") ?: oferta.numeroDe("basePrice"),
            ofertas = a.optInt("pendingOffers"),
        )
    }
    return ReventaDelEvento(
        activos = e.optInt("activeListings"),
        vendidos = e.optInt("soldListings"),
        volumen = e.numeroDe("totalVolume") ?: 0.0,
        sobreprecioMedio = marca.numeroDe("avg"),
        sobreprecioMaximo = marca.numeroDe("max"),
        // Lo más caro contra su precio original va arriba: es lo que hay que revisar.
        anuncios = filas.sortedByDescending { it.sobreprecio ?: Double.NEGATIVE_INFINITY },
    )
}

private fun JSONObject.textoDe(k: String): String? = if (isNull(k)) null else optString(k).trim().ifEmpty { null }

/** El API manda los importes como número o como texto (Decimal de Prisma). */
private fun JSONObject.numeroDe(k: String): Double? = if (isNull(k)) null else optString(k).toDoubleOrNull()?.takeIf { it.isFinite() }
