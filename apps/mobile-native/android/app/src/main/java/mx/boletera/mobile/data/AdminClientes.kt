package mx.boletera.mobile.data

import org.json.JSONObject
import java.util.Calendar
import java.util.TimeZone

// ───────────────────────── M-ADMIN-2 · Compradores ─────────────────────────
//
// El panel web arma su CRM en el navegador con `admin/orders` (no existe un `GET /crm`): aquí se hace igual. Se leen las
// órdenes más recientes, se agrupan por correo y se enseña quién compró, cuánto y qué boletos tiene. «Reenviar boletos» es el
// de la orden (`POST admin/orders/:id/resend-email`).

/** Quien compró: una o varias órdenes con el mismo correo (o el mismo nombre si el correo es de relleno). */
data class Comprador(
    val clave: String,
    val nombre: String?,
    val correo: String?,
    val ordenes: List<OrdenAdmin>,
) {
    val titulo: String get() = nombre?.takeIf { it.isNotBlank() } ?: correo ?: "Sin nombre"

    /** Lo que gastó: las órdenes que sí cobraron (completadas o con reembolso parcial). */
    val gastado: Double get() = ordenes.filter { cobro(it.estado) }.sumOf { it.total }

    /**
     * Cuántas de las órdenes que suman en [gastado] tienen un reembolso parcial: su total es lo cobrado, no lo que se quedó, y la
     * lista de órdenes no trae cuánto se devolvió. La pantalla lo dice en lugar de dar la cifra como neta.
     */
    val ordenesConReembolsoParcial: Int get() = ordenes.count { it.estado == "PARTIALLY_REFUNDED" }

    /** Boletos en órdenes que cobraron. */
    val boletos: Int get() = ordenes.filter { cobro(it.estado) }.sumOf { it.boletos }

    val ultimaCompra: String? get() = ordenes.maxByOrNull { FormatoEquipo.parseInstante(it.creada) ?: 0L }?.creada

    /** ¿Tiene a dónde reenviarle los boletos? Un correo de relleno de taquilla no cuenta. */
    val sePuedeEscribir: Boolean get() = !correo.isNullOrBlank() && ordenes.any { !it.sinCorreoReal }

    /** Las órdenes de la más nueva a la más vieja. */
    val ordenesRecientes: List<OrdenAdmin> get() = ordenes.sortedByDescending { FormatoEquipo.parseInstante(it.creada) ?: 0L }

    private fun cobro(estado: String) = estado == "COMPLETED" || estado == "PARTIALLY_REFUNDED"
}

enum class OrdenDeCompradores(val etiqueta: String) {
    RECIENTES("Más recientes"),
    GASTO("Mayor gasto"),
}

data class DirectorioDeCompradores(val compradores: List<Comprador>, val sinIdentificar: Int)

/**
 * Junta las órdenes por comprador. La clave es el correo en minúsculas; con correo de relleno (venta de taquilla) se usa el
 * nombre; sin ninguno de los dos la orden no se puede atribuir a nadie y solo se cuenta en `sinIdentificar`.
 */
fun agruparCompradores(ordenes: List<OrdenAdmin>, orden: OrdenDeCompradores = OrdenDeCompradores.RECIENTES): DirectorioDeCompradores {
    val grupos = LinkedHashMap<String, MutableList<OrdenAdmin>>()
    var sin = 0
    for (o in ordenes) {
        val correo = o.correo?.trim()?.lowercase()?.takeIf { it.isNotBlank() && !o.sinCorreoReal }
        val nombre = o.comprador?.trim()?.lowercase()?.takeIf { it.isNotBlank() }
        val clave = correo?.let { "c:$it" } ?: nombre?.let { "n:$it" }
        if (clave == null) {
            sin++
            continue
        }
        grupos.getOrPut(clave) { mutableListOf() } += o
    }
    val lista = grupos.map { (clave, os) ->
        val conNombre = os.firstOrNull { !it.comprador.isNullOrBlank() }?.comprador?.trim()
        val conCorreo = os.firstOrNull { !it.sinCorreoReal && !it.correo.isNullOrBlank() }?.correo?.trim()
        Comprador(clave, conNombre, conCorreo, os)
    }
    val ordenada = when (orden) {
        OrdenDeCompradores.RECIENTES -> lista.sortedByDescending { c -> c.ordenes.maxOfOrNull { FormatoEquipo.parseInstante(it.creada) ?: 0L } ?: 0L }
        OrdenDeCompradores.GASTO -> lista.sortedByDescending { it.gastado }
    }
    return DirectorioDeCompradores(ordenada, sin)
}

/** El comprador contiene el texto en nombre, correo o folio de alguna de sus órdenes (sin acentos ni mayúsculas). */
fun coincideConBusqueda(c: Comprador, texto: String): Boolean {
    val q = sinAcentosComprador(texto.trim())
    if (q.isBlank()) return true
    return sinAcentosComprador(c.titulo).contains(q) || sinAcentosComprador(c.correo.orEmpty()).contains(q) || c.ordenes.any { sinAcentosComprador(it.folio).contains(q) }
}

private fun sinAcentosComprador(s: String): String =
    java.text.Normalizer.normalize(s.lowercase(), java.text.Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "")

/** El CSV de los compradores para Excel o para mandar por correo: una fila por comprador. */
fun csvDeCompradores(compradores: List<Comprador>): String {
    val f = mutableListOf(filaCsv("nombre", "correo", "ordenes", "boletos", "gastado", "ultima_compra"))
    for (c in compradores) f += filaCsv(c.nombre ?: "", c.correo ?: "", c.ordenes.size, c.boletos, c.gastado, c.ultimaCompra ?: "")
    return f.joinToString("\n") + "\n"
}

// ───────────────────────── M-ADMIN-2 · Calendario de eventos ─────────────────────────

data class EventoDeCalendario(
    val id: String,
    val titulo: String,
    val empieza: String?,
    val hora: String,
    val recinto: String?,
    val aforo: Int,
    val estado: String,
    /** `single` o `series` (un evento con muchas fechas). */
    val tipo: String,
)

/** Un mes de eventos: el API los agrupa por día («yyyy-MM-dd» en la hora del evento). */
data class CalendarioDelMes(val anio: Int, val mes: Int, val porDia: Map<String, List<EventoDeCalendario>>) {
    val total: Int get() = porDia.values.sumOf { it.size }

    /** Los eventos del mes en orden de fecha y hora. */
    val agenda: List<Pair<String, List<EventoDeCalendario>>>
        get() = porDia.entries.sortedBy { it.key }.map { it.key to it.value.sortedBy { e -> e.hora } }
}

/** `GET events/manage/calendar/:mes/:año`. */
fun parseCalendario(raw: String): CalendarioDelMes {
    val o = JSONObject(raw)
    val cal = o.optJSONObject("calendar")
    val dias = LinkedHashMap<String, List<EventoDeCalendario>>()
    // `JSONObject` no guarda orden: se ordenan los días para que el mapa salga siempre igual.
    cal?.keys()?.asSequence()?.toList()?.sorted()?.forEach { dia ->
        val arr = cal.optJSONArray(dia) ?: return@forEach
        val eventos = (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.map {
            EventoDeCalendario(
                id = it.optString("id"),
                titulo = it.optString("title"),
                empieza = it.optStringOrNull("startsAt"),
                hora = it.optString("startTime"),
                recinto = it.optStringOrNull("venue"),
                aforo = it.optInt("capacity"),
                estado = it.optString("status"),
                tipo = it.optString("kind", "single"),
            )
        }
        if (eventos.isNotEmpty()) dias[dia] = eventos
    }
    return CalendarioDelMes(o.optInt("year"), o.optInt("month"), dias)
}

private val MESES = listOf(
    "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
)

fun nombreDeMes(mes: Int): String = MESES.getOrElse(mes - 1) { "" }

/** «diciembre 2026». */
fun tituloDeMes(anio: Int, mes: Int): String = "${nombreDeMes(mes)} $anio"

/** El mes de antes o el de después: `delta` = -1 o +1. Pasa de diciembre a enero cambiando el año. */
fun mesVecino(anio: Int, mes: Int, delta: Int): Pair<Int, Int> {
    val indice = anio * 12 + (mes - 1) + delta
    return Math.floorDiv(indice, 12) to Math.floorMod(indice, 12) + 1
}

/** El año y el mes de hoy en México. */
fun mesActualMx(ahora: Long): Pair<Int, Int> {
    val c = Calendar.getInstance(TimeZone.getTimeZone("America/Mexico_City"))
    c.timeInMillis = ahora
    return c.get(Calendar.YEAR) to c.get(Calendar.MONTH) + 1
}

/**
 * Las casillas de un mes en filas de siete empezando en lunes: `null` son los huecos antes del día 1 y después del último;
 * el resto es «yyyy-MM-dd». Siempre un múltiplo de siete.
 */
fun casillasDelMes(anio: Int, mes: Int): List<String?> {
    val c = Calendar.getInstance(TimeZone.getTimeZone("UTC"))
    c.clear()
    c.set(anio, mes - 1, 1)
    val huecos = (c.get(Calendar.DAY_OF_WEEK) + 5) % 7 // lunes = 0, domingo = 6
    val diasDelMes = c.getActualMaximum(Calendar.DAY_OF_MONTH)
    val lista = MutableList<String?>(huecos) { null }
    for (d in 1..diasDelMes) lista += "%04d-%02d-%02d".format(java.util.Locale.US, anio, mes, d)
    while (lista.size % 7 != 0) lista += null
    return lista
}
