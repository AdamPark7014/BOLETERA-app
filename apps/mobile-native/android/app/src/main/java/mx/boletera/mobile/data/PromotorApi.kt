package mx.boletera.mobile.data

import java.net.URLEncoder

/*
 * Llamadas de la interfaz de promotor. Forma de respuesta leída de
 * `apps/api/src/modules/promoter-portal`:
 *  - GET promoter/events                → arreglo de eventos que le dieron (promoter-portal.service.ts `listEvents`)
 *  - GET promoter/events/:id/summary    → ventas, zonas, aforo, entradas y ventas por día (`summary`)
 *  - GET promoter/events/:id/sales.csv  → CSV con BOM, solo importe de boletos, sin cargos ni comisión (`salesCsv`)
 * El promotor nunca recibe el bloque `internal`: el API no lo arma para su rol.
 */
class PromotorApi(private val api: ApiClient) {

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    suspend fun eventos(): List<EventoLista> = parseEventos(api.get("promoter/events"))

    suspend fun resumen(eventId: String): ResumenEvento =
        parseResumen(api.get("promoter/events/${enc(eventId)}/summary"))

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
