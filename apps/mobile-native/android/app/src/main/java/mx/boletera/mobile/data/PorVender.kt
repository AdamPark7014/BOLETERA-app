package mx.boletera.mobile.data

/** Lo que falta por vender en una familia de zonas; `importe` = disponibles por precio de lista. */
data class ZonaPorVender(val zona: String, val disponibles: Int, val vendidos: Int, val aforo: Int, val importe: Double)

/**
 * «Lo que queda por vender»: «Por zona» dice cómo se vendió; esto dice qué falta y cuánto dinero es. Sale del resumen del evento, sin
 * otra llamada. La misma cuenta que la web (`EventNumbers.tsx`, `Inventory`) y que `PromotorPorVender` de iPhone.
 */
data class PorVender(val disponibles: Int, val apartados: Int, val importe: Double, val zonas: List<ZonaPorVender>) {
    /** «203 boletos a precio de lista · 4 apartados ahora». */
    val detalle: String
        get() = "${FormatoEquipo.boletos(disponibles)} a precio de lista" + when (apartados) {
            0 -> ""
            1 -> " · 1 apartado ahora"
            else -> " · ${FormatoEquipo.entero(apartados)} apartados ahora"
        }
}

fun porVender(zonas: List<ZonaResumen>): PorVender {
    val filas = zonas.groupBy { familiaDeZona(it.nombre) }.map { (familia, g) ->
        ZonaPorVender(familia, g.sumOf { it.disponibles }, g.sumOf { it.vendidos }, g.sumOf { it.capacidad }, g.sumOf { it.disponibles * it.precio })
    }
    return PorVender(
        disponibles = zonas.sumOf { it.disponibles },
        apartados = zonas.sumOf { it.retenidos },
        importe = filas.sumOf { it.importe },
        zonas = filas.sortedWith(compareByDescending<ZonaPorVender> { it.importe }.thenBy { it.zona }),
    )
}
