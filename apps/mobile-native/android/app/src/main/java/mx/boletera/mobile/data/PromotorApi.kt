package mx.boletera.mobile.data

import java.net.URLEncoder

/*
 * Llamadas de la interfaz de promotor. Forma de respuesta leída de
 * `apps/api/src/modules/promoter-portal`:
 *  - GET promoter/events                → arreglo de eventos que le dieron (promoter-portal.service.ts `listEvents`)
 *  - GET promoter/events/:id/summary    → ventas, zonas, aforo, entradas y ventas por día (`summary`)
 *  - GET promoter/events/:id/buyer-types → ventas por tipo de comprador y por zona (`buyerTypeSales`)
 *  - GET promoter/events/:id/sales.csv  → CSV con BOM, solo importe de boletos, sin cargos ni comisión (`salesCsv`)
 * El promotor nunca recibe el bloque `internal`: el API no lo arma para su rol.
 */
class PromotorApi(private val api: ApiClient) {

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    suspend fun eventos(): List<EventoLista> = parseEventos(api.get("promoter/events"))

    suspend fun resumen(eventId: String): ResumenEvento =
        parseResumen(api.get("promoter/events/${enc(eventId)}/summary"))

    suspend fun tiposDeComprador(eventId: String): VentasPorTipo =
        parseVentasPorTipo(api.get("promoter/events/${enc(eventId)}/buyer-types"))

    /** El CSV tal cual (con su BOM para que Excel lea bien los acentos). */
    suspend fun ventasCsv(eventId: String): ByteArray =
        api.getBytes("promoter/events/${enc(eventId)}/sales.csv")
}

/** Nombre del archivo de «Ventas en Excel»: solo letras, números y guiones, con la fecha de hoy. */
fun nombreArchivoVentas(slug: String?, ahora: Long): String {
    val limpio = (slug ?: "evento")
        .lowercase()
        .replace(Regex("[^a-z0-9]+"), "-")
        .trim('-')
        .take(48)
        .ifBlank { "evento" }
    // El día de México, no el de UTC: a las 7 p. m. allá ya es «mañana» en UTC.
    val fecha = FormatoEquipo.fechaIsoDelDiaMx(ahora)
    return "ventas-$limpio-$fecha.csv"
}

/**
 * El ritmo de venta de un evento para el promotor, calculado de las ventas por día que ya manda el API
 * (no hay otra llamada). Hoy y ayer son boletos por orden del día de México; hoy es parcial y por eso NO
 * se compara en porcentaje contra un ayer completo: se enseñan los dos números y el promedio.
 */
data class RitmoPromotor(
    val boletosHoy: Int,
    val boletosAyer: Int,
    /** Boletos por día en los 7 días anteriores a hoy (los días sin venta cuentan cero). */
    val promedioSemana: Double,
    /** Días que tardaría en vender lo que falta si sigue el promedio; null si no hay promedio o no falta nada. */
    val diasParaAgotar: Int?,
)

fun ritmoPromotor(r: ResumenEvento, ahora: Long): RitmoPromotor {
    val hoy = FormatoEquipo.fechaIsoDelDiaMx(ahora)
    val ayer = FormatoEquipo.fechaIsoDelDiaMx(FormatoEquipo.mismaHoraHaceMx(ahora, 1))
    val semana = (1..7).map { FormatoEquipo.fechaIsoDelDiaMx(FormatoEquipo.mismaHoraHaceMx(ahora, it)) }.toSet()
    val porDia = r.dias.associateBy { it.dia.take(10) }
    val promedio = semana.sumOf { porDia[it]?.boletos ?: 0 } / 7.0
    val faltan = r.totales.disponibles
    val dias = if (promedio > 0.0 && faltan > 0) Math.ceil(faltan / promedio).toInt() else null
    return RitmoPromotor(porDia[hoy]?.boletos ?: 0, porDia[ayer]?.boletos ?: 0, promedio, dias)
}

/** Las zonas del promotor: lo que más dinero deja primero; a igualdad, las más vendidas. */
fun zonasOrdenadas(zonas: List<ZonaResumen>): List<ZonaResumen> =
    zonas.sortedWith(compareByDescending<ZonaResumen> { it.ingreso }.thenByDescending { it.vendidos }.thenBy { it.nombre })

/**
 * Los rótulos de las cifras del Perfil del promotor dicen de qué están hechas (paridad con iOS b8a8d79, PR5-01): el Perfil
 * suma TODOS sus eventos y Ventas enseña el evento elegido; sin el rótulo, «29 vendidos» y «12 de 60» parecían no cuadrar.
 */
object RotulosPerfilPromotor {
    /** «Boletos en tus 3 eventos» / «Boletos en tu evento»; sin eventos todavía, el rótulo general. */
    fun boletos(eventos: Int): String = when {
        eventos <= 0 -> "Boletos vendidos"
        eventos == 1 -> "Boletos en tu evento"
        else -> "Boletos en tus ${FormatoEquipo.entero(eventos)} eventos"
    }

    /** «Del aforo de todos tus eventos» / «Del aforo de tu evento»; sin eventos todavía, el rótulo general. */
    fun aforo(eventos: Int): String = when {
        eventos <= 0 -> "Del aforo vendido"
        eventos == 1 -> "Del aforo de tu evento"
        else -> "Del aforo de todos tus eventos"
    }
}
