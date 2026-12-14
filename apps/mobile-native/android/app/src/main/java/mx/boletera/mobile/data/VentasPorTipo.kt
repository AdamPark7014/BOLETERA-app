package mx.boletera.mobile.data

import org.json.JSONObject

/*
 * Ventas por tipo de comprador (adulto, niño, INAPAM…) de un evento, para el promotor.
 * `GET promoter/events/:eventId/buyer-types` (promoter-portal.controller.ts; roles PROMOTER, ADMIN y SUPER_ADMIN):
 *   { eventId, totalTickets, totalRevenue,
 *     types: [{ type, tickets, revenue, share (porcentaje con un decimal), zones: [{ zone, tickets, revenue }] }] }
 * La cuenta la hace el API (General primero, luego por boletos); aquí solo se lee y se decide si vale la pena enseñarla.
 */

data class ZonaDeTipo(val zona: String, val boletos: Int, val ingreso: Double)

data class TipoVendido(
    val tipo: String,
    val boletos: Int,
    val ingreso: Double,
    /** Porcentaje de los boletos del evento (0 a 100), tal como lo calcula el API. */
    val porcentaje: Double,
    val zonas: List<ZonaDeTipo>,
)

data class VentasPorTipo(
    val boletosTotales: Int,
    val ingresoTotal: Double,
    val tipos: List<TipoVendido>,
) {
    /**
     * Solo se enseña con dos tipos o más y con ventas: con un solo tipo (todo «General») o sin ventas
     * no hay nada que comparar. Es la misma regla de la web del promotor.
     */
    val seMuestra: Boolean
        get() = tipos.size >= 2 && boletosTotales > 0
}

internal fun parseVentasPorTipo(raw: String): VentasPorTipo {
    val o = JSONObject(raw)
    val arr = o.optJSONArray("types")
    val tipos = if (arr == null) emptyList() else (0 until arr.length()).mapNotNull { i ->
        val t = arr.optJSONObject(i) ?: return@mapNotNull null
        val zArr = t.optJSONArray("zones")
        TipoVendido(
            tipo = t.optStringOrNull("type") ?: "General",
            boletos = t.optInt("tickets"),
            ingreso = t.optDouble("revenue", 0.0),
            porcentaje = t.optDouble("share", 0.0).let { if (it.isNaN()) 0.0 else it },
            zonas = if (zArr == null) emptyList() else (0 until zArr.length()).mapNotNull { j ->
                val z = zArr.optJSONObject(j) ?: return@mapNotNull null
                ZonaDeTipo(
                    zona = z.optStringOrNull("zone") ?: "Sin zona",
                    boletos = z.optInt("tickets"),
                    ingreso = z.optDouble("revenue", 0.0),
                )
            },
        )
    }
    return VentasPorTipo(
        boletosTotales = o.optInt("totalTickets"),
        ingresoTotal = o.optDouble("totalRevenue", 0.0),
        tipos = tipos,
    )
}

/** Largo de la barra de un tipo (0 a 1) a partir de su porcentaje. */
fun avanceDeTipo(porcentaje: Double): Float = (porcentaje / 100.0).coerceIn(0.0, 1.0).toFloat()
