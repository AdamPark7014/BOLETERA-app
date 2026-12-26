package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.Calendar
import java.util.TimeZone

// ───────────────────────── M-ADMIN-2 · Quién ve qué ─────────────────────────
//
// Cada pestaña y cada hoja nueva del Admin se enseña solo a los roles que el API acepta: lo que daría 403 ni se dibuja.
// Las listas salen de los controladores (`metrics`, `payments`, `admin/orders`, `events/manage`); el API vuelve a revisarlas.

private fun rolEs(rol: String?, vararg roles: String): Boolean = rol?.trim()?.uppercase() in roles

/** Las rutas de `metrics`: ventas, analítica, ocupación, cupones, liquidaciones. Soporte no entra a esas rutas. */
fun puedeVerReportes(rol: String?): Boolean =
    "admin.reportes" in modulosDe(rol)

/** `metrics/settlements`: lo que se liquida. Mercadotecnia y gerente de recinto no ven dinero de liquidaciones. */
fun puedeVerLiquidaciones(rol: String?): Boolean = "admin.liquidaciones" in modulosDe(rol)

/** `payments/reconciliation`: cuadre de lo cobrado contra lo esperado (solo quien administra). */
fun puedeVerConciliacion(rol: String?): Boolean = "admin.conciliacion" in modulosDe(rol)

/** `payments/refunds`: la cola de reembolsos. */
fun puedeVerReembolsos(rol: String?): Boolean = "admin.reembolsos" in modulosDe(rol)

/**
 * `admin/orders` y `admin/orders/:id`: la lista de órdenes y su detalle. Finanzas entra desde el 20-12 para reembolsar; su
 * detalle llega sin el código de cada boleto ni la respuesta cruda de la pasarela. El gerente de recinto no las ve (Adam, 25-12).
 */
fun puedeVerOrdenes(rol: String?): Boolean = "admin.ordenes" in modulosDe(rol)

/** El directorio de compradores se arma con las órdenes (nombres, correos y teléfonos): Finanzas ve las órdenes, no el directorio. */
fun puedeVerCompradores(rol: String?): Boolean = "admin.compradores" in modulosDe(rol)

/** `events/manage/calendar`: el calendario de la organización. */
fun puedeVerCalendario(rol: String?): Boolean = "admin.calendario" in modulosDe(rol)

/** `promoter/events`: la lista de eventos que usa la pestaña Eventos. El gerente de recinto los mira, no los cambia (Adam, 25-12). */
fun puedeVerEventosAdmin(rol: String?): Boolean = "admin.eventos" in modulosDe(rol)

/** Solo la plataforma ve otras organizaciones: los demás roles el API los deja en la suya. */
fun puedeElegirOrganizacion(rol: String?): Boolean = rolEs(rol, "SUPER_ADMIN")

/** Las secciones de la pestaña Ventas: cada una se enseña solo si el API deja a este rol entrar a su ruta. */
enum class SeccionDeOrdenes(val etiqueta: String) {
    ORDENES("Todas"),
    REEMBOLSOS("Reembolsos"),
    COMPRADORES("Clientes"),
}

/** Sin rol conocido (una sesión vieja) queda lo de antes: solo la lista de órdenes, y el API decide. */
fun seccionesDeOrdenes(rol: String?): List<SeccionDeOrdenes> {
    if (rol.isNullOrBlank()) return listOf(SeccionDeOrdenes.ORDENES)
    return buildList {
        if (puedeVerOrdenes(rol)) add(SeccionDeOrdenes.ORDENES)
        if (puedeVerReembolsos(rol)) add(SeccionDeOrdenes.REEMBOLSOS)
        if (puedeVerCompradores(rol)) add(SeccionDeOrdenes.COMPRADORES)
    }
}

/**
 * Una pantalla de la barra del Admin. El número es el que se guarda; la posición en la barra depende del rol. ORDENES se llama
 * «Ventas» y PERFIL se llama «Más» (la cuenta, los ajustes y los módulos que no caben abajo).
 */
object PestanaAdmin {
    const val HOY = 0
    const val EVENTOS = 1
    const val ORDENES = 2
    const val REPORTES = 3
    const val PERFIL = 4

    /** No es una pantalla del Admin: tocarla abre el modo Taquilla. */
    const val VENDER = 5
}

/** ¿El Admin de este rol lleva «Vender» en la barra? El mismo permiso que abre el modo Taquilla. */
fun puedeVenderDesdeAdmin(rol: String?): Boolean = "taquilla.vender" in modulosDe(rol)

/**
 * Las pestañas que se enseñan a este rol, en orden, cinco como mucho. «Más» siempre. Con «Vender» en la barra, Reportes se abre
 * desde Más. Sin rol conocido (una sesión vieja) queda lo de antes —Hoy, Eventos, Ventas y Más— y es el API quien decide.
 */
fun pestanasDeAdmin(rol: String?): List<Int> {
    if (rol.isNullOrBlank()) return listOf(PestanaAdmin.HOY, PestanaAdmin.EVENTOS, PestanaAdmin.ORDENES, PestanaAdmin.PERFIL)
    return buildList {
        if ("admin.hoy" in modulosDe(rol)) add(PestanaAdmin.HOY)
        if (puedeVerEventosAdmin(rol)) add(PestanaAdmin.EVENTOS)
        if (puedeVenderDesdeAdmin(rol)) add(PestanaAdmin.VENDER)
        if (seccionesDeOrdenes(rol).isNotEmpty()) add(PestanaAdmin.ORDENES)
        if (puedeVerReportes(rol) && !puedeVenderDesdeAdmin(rol)) add(PestanaAdmin.REPORTES)
        add(PestanaAdmin.PERFIL)
    }
}

// ───────────────────────── Periodo ─────────────────────────

/** Los tres periodos que se eligen arriba de Reportes. */
enum class PeriodoReporte(val etiqueta: String, val dias: Int, val frase: String) {
    HOY("Hoy", 1, "hoy"),
    SIETE("7 días", 7, "los últimos 7 días"),
    TREINTA("30 días", 30, "los últimos 30 días"),
}

/** El rango en ISO UTC (`from`, `to`): desde las 00:00 de México del primer día hasta ahora. */
fun rangoDelPeriodo(periodo: PeriodoReporte, ahora: Long): Pair<String, String> =
    FormatoEquipo.isoUtc(FormatoEquipo.inicioDelDiaMxMs(ahora, periodo.dias - 1)) to FormatoEquipo.isoUtc(ahora)

/** Los días «yyyy-MM-dd» del periodo, del más viejo al de hoy (México): la base de la gráfica sin huecos. */
fun diasDelPeriodo(periodo: PeriodoReporte, ahora: Long): List<String> {
    val zona = TimeZone.getTimeZone("America/Mexico_City")
    val c = Calendar.getInstance(zona)
    c.timeInMillis = FormatoEquipo.inicioDelDiaMxMs(ahora, periodo.dias - 1)
    val dias = mutableListOf<String>()
    while (c.timeInMillis <= ahora && dias.size < 400) {
        dias += FormatoEquipo.fechaIsoDelDiaMx(c.timeInMillis)
        c.add(Calendar.DAY_OF_YEAR, 1)
    }
    return dias
}

private val MESES_CORTOS = listOf("ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic")

/** «2026-12-07» a «7 dic»; lo que no es una fecha se devuelve igual. */
fun etiquetaDeDia(iso: String): String {
    val partes = iso.take(10).split("-")
    val mes = partes.getOrNull(1)?.toIntOrNull()
    val dia = partes.getOrNull(2)?.toIntOrNull()
    if (partes.size != 3 || mes == null || dia == null || mes !in 1..12) return iso
    return "$dia ${MESES_CORTOS[mes - 1]}"
}

/** Los filtros comunes de las rutas de `metrics`: rango, organización (solo la plataforma) y evento. */
fun consultaDeReporte(desde: String?, hasta: String?, organizacionId: String? = null, eventoId: String? = null): String {
    val partes = mutableListOf<String>()
    fun poner(k: String, v: String?) {
        if (!v.isNullOrBlank()) partes += "$k=${URLEncoder.encode(v, "UTF-8")}"
    }
    poner("from", desde)
    poner("to", hasta)
    poner("organizationId", organizacionId)
    poner("eventId", eventoId)
    return if (partes.isEmpty()) "" else "?" + partes.joinToString("&")
}

// ───────────────────────── Ventas de la organización ─────────────────────────

/** Más de este cambio (en %) contra una base mínima ya no dice nada: «▲ 836 %» sobre $60 es ruido; se dice lo que había antes. */
const val CAMBIO_SIN_SENTIDO_PCT = 500.0

/**
 * Cómo se dice el cambio contra el periodo anterior. Normal: «▲ 12 %». Con una base mínima (más de 500 %) el porcentaje no
 * informa: «Antes: $60» (o «Sin ventas antes» si no hubo nada). null si no hay con qué comparar.
 */
fun textoDeCambio(variacionPct: Double?, anterior: Double, unidad: String = "count"): String? {
    val v = variacionPct ?: return null
    if (kotlin.math.abs(v) <= CAMBIO_SIN_SENTIDO_PCT) return FormatoEquipo.variacion(v)
    if (anterior <= 0.0) return "Sin ventas antes"
    return "Antes: " + if (unidad == "mxn") FormatoEquipo.pesos(anterior) else FormatoEquipo.entero(anterior.toInt())
}

data class KpiReporte(
    val clave: String,
    val etiqueta: String,
    val valor: Double,
    val anterior: Double,
    /** Cambio contra el periodo anterior del mismo largo; null si antes no hubo nada con qué comparar. */
    val variacionPct: Double?,
    /** `mxn`, `count` o `percent`. */
    val unidad: String,
)

/** Una fila de un reparto (por canal, por zona, por método): cuánto y qué parte del total. */
data class FilaDeReparto(
    val clave: String,
    val etiqueta: String,
    val valor: Double,
    /** 0 a 100. */
    val porcentaje: Double,
    val ordenes: Int = 0,
    val boletos: Int = 0,
)

data class PuntoDeSerie(val cubeta: String, val valor: Double, val boletos: Int = 0)

data class ReporteDeVentas(
    val moneda: String,
    val desde: String?,
    val hasta: String?,
    val kpis: List<KpiReporte>,
    val porCanal: List<FilaDeReparto>,
    val porDia: List<PuntoDeSerie>,
    val proyeccionIngresos: Double?,
    val proyeccionBoletos: Int?,
) {
    fun kpi(clave: String): KpiReporte? = kpis.firstOrNull { it.clave == clave }

    val hayVentas: Boolean
        get() = (kpi("grossRevenue")?.valor ?: 0.0) > 0.0 || (kpi("ordersCompleted")?.valor ?: 0.0) > 0.0
}

private val ETIQUETAS_DE_KPI = mapOf(
    "grossRevenue" to "Ventas brutas",
    "netRevenue" to "Ventas netas",
    "ticketsSold" to "Boletos vendidos",
    "averageTicketPrice" to "Promedio por orden",
    "conversionRate" to "Conversión",
    "ordersCompleted" to "Órdenes",
)

private fun JSONObject.doubleOrNull(k: String): Double? = if (!has(k) || isNull(k)) null else optDouble(k).takeIf { !it.isNaN() }

private fun repartoDe(arr: JSONArray?, valorDe: (JSONObject) -> Double, total: Double? = null): List<FilaDeReparto> {
    arr ?: return emptyList()
    val filas = (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }
    val suma = total ?: filas.sumOf { valorDe(it).coerceAtLeast(0.0) }
    return filas.map { r ->
        val v = valorDe(r)
        FilaDeReparto(
            clave = r.optString("key"),
            etiqueta = r.optString("label").ifBlank { r.optString("key") },
            valor = v,
            porcentaje = if (r.has("percentOfTotal") && !r.isNull("percentOfTotal")) r.optDouble("percentOfTotal", 0.0)
            else if (suma > 0.0) v / suma * 100.0 else 0.0,
            ordenes = r.optInt("orders"),
            boletos = r.optInt("tickets"),
        )
    }.sortedByDescending { it.valor }
}

/** `GET metrics/executive`: cifras del periodo contra el anterior, reparto por canal, ventas por día y proyección. */
fun parseReporteDeVentas(raw: String): ReporteDeVentas {
    val o = JSONObject(raw)
    val k = o.optJSONObject("kpis")
    val kpis = ETIQUETAS_DE_KPI.keys.mapNotNull { clave ->
        val j = k?.optJSONObject(clave) ?: return@mapNotNull null
        KpiReporte(
            clave = clave,
            etiqueta = ETIQUETAS_DE_KPI.getValue(clave),
            valor = j.optDouble("value", 0.0),
            anterior = j.optDouble("previousValue", 0.0),
            variacionPct = j.doubleOrNull("deltaPercent"),
            unidad = j.optString("unit", "count"),
        )
    }
    val series = o.optJSONArray("series")
    var puntos: JSONArray? = null
    if (series != null) {
        for (i in 0 until series.length()) {
            val s = series.optJSONObject(i) ?: continue
            if (s.optString("key") == "revenue" || puntos == null) puntos = s.optJSONArray("points")
        }
    }
    val porDia = (0 until (puntos?.length() ?: 0)).mapNotNull { puntos?.optJSONObject(it) }
        .map { PuntoDeSerie(it.optString("bucket"), it.optDouble("value", 0.0)) }
    val proyeccion = o.optJSONObject("projection")
    val rango = o.optJSONObject("dateRange")
    return ReporteDeVentas(
        moneda = o.optString("currency", "MXN"),
        desde = rango?.optStringOrNull("from"),
        hasta = rango?.optStringOrNull("to"),
        kpis = kpis,
        porCanal = repartoDe(o.optJSONObject("revenueByChannel")?.optJSONArray("rows"), { it.optDouble("value", 0.0) })
            .map { it.copy(etiqueta = etiquetaCanal(it.clave).ifBlank { it.etiqueta }) },
        porDia = porDia,
        proyeccionIngresos = proyeccion?.doubleOrNull("projectedGrossRevenue"),
        proyeccionBoletos = proyeccion?.doubleOrNull("projectedTicketsSold")?.toInt(),
    )
}

/** Pone en cero los días sin ventas: la API solo manda los días con movimiento y la gráfica necesita todos. */
fun rellenarDias(puntos: List<PuntoDeSerie>, dias: List<String>): List<PuntoDeSerie> {
    if (dias.isEmpty()) return puntos
    val porDia = puntos.groupBy { it.cubeta.take(10) }
    return dias.map { d ->
        val delDia = porDia[d].orEmpty()
        PuntoDeSerie(d, delDia.sumOf { it.valor }, delDia.sumOf { it.boletos })
    }
}

// ───────────────────────── Analítica de un evento ─────────────────────────

data class EmbudoDeVenta(val visitas: Int, val apartados: Int, val ordenes: Int, val pagadas: Int)

data class AnaliticaDeEvento(
    val titulo: String,
    val porDia: List<PuntoDeSerie>,
    val embudo: EmbudoDeVenta,
    val porCanal: List<FilaDeReparto>,
    val porMetodo: List<FilaDeReparto>,
    val porZona: List<FilaDeReparto>,
    val metaBoletos: Int?,
    val metaIngresos: Double?,
    val boletos: Int,
    val ingresos: Double,
    val avanceBoletos: Double,
    val avanceIngresos: Double,
) {
    val hayVentas: Boolean get() = ingresos > 0.0 || embudo.pagadas > 0
}

/** `GET metrics/events/:id/analytics`. */
fun parseAnaliticaDeEvento(raw: String): AnaliticaDeEvento {
    val o = JSONObject(raw)
    val dia = o.optJSONObject("series")?.optJSONArray("day")
    val porDia = (0 until (dia?.length() ?: 0)).mapNotNull { dia?.optJSONObject(it) }
        .map { PuntoDeSerie(it.optString("bucket"), it.optDouble("revenue", 0.0), it.optInt("tickets")) }
    val f = o.optJSONObject("funnel")
    val g = o.optJSONObject("goal")
    fun filas(nombre: String) = repartoDe(o.optJSONArray(nombre), { it.optDouble("revenue", 0.0) })
    return AnaliticaDeEvento(
        titulo = o.optString("title"),
        porDia = porDia,
        embudo = EmbudoDeVenta(f?.optInt("visits") ?: 0, f?.optInt("holds") ?: 0, f?.optInt("orders") ?: 0, f?.optInt("paid") ?: 0),
        porCanal = filas("byChannel"),
        porMetodo = filas("byPaymentMethod"),
        porZona = filas("byZone"),
        metaBoletos = g?.optInt("ticketsTarget")?.takeIf { g.has("ticketsTarget") && !g.isNull("ticketsTarget") && it > 0 },
        metaIngresos = g?.doubleOrNull("revenueTarget")?.takeIf { it > 0.0 },
        boletos = g?.optInt("ticketsSold") ?: 0,
        ingresos = g?.optDouble("revenue", 0.0) ?: 0.0,
        avanceBoletos = g?.optDouble("ticketsProgress", 0.0) ?: 0.0,
        avanceIngresos = g?.optDouble("revenueProgress", 0.0) ?: 0.0,
    )
}

// ───────────────────────── Ocupación por zona (inventario) ─────────────────────────

data class OcupacionDeZona(
    val eventoId: String,
    val zona: String,
    val total: Int,
    val vendidos: Int,
    val apartados: Int,
    val disponibles: Int,
) {
    /** 0 a 100: lo vendido sobre el cupo; un cupo en cero no dice nada. */
    val ocupacionPct: Double get() = if (total > 0) vendidos * 100.0 / total else 0.0
}

/** `GET metrics/inventory`: las zonas, con su cupo, lo vendido y lo apartado. */
fun parseOcupacionDeZonas(raw: String, eventoId: String? = null): List<OcupacionDeZona> {
    val arr = JSONObject(raw).optJSONArray("byZone") ?: return emptyList()
    return (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }
        .filter { eventoId == null || it.optString("eventId") == eventoId }
        .map {
            OcupacionDeZona(
                eventoId = it.optString("eventId"),
                zona = it.optString("tierName").ifBlank { it.optString("zone") },
                total = it.optInt("totalQuantity"),
                vendidos = it.optInt("soldQuantity"),
                apartados = it.optInt("holdQuantity"),
                disponibles = it.optInt("remainingQuantity"),
            )
        }
}

// ───────────────────────── Cupones ─────────────────────────

data class CuponDeReporte(
    val codigo: String,
    val nombre: String,
    val usos: Int,
    val limite: Int?,
    val ordenes: Int,
    val ingresos: Double,
    val descuento: Double,
)

/** `GET metrics/campaigns`: lo que dejó cada cupón en el periodo (órdenes, ingreso y descuento dado). */
fun parseCuponesDeReporte(raw: String): List<CuponDeReporte> {
    val arr = JSONObject(raw).optJSONArray("promotions") ?: return emptyList()
    return (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.map {
        CuponDeReporte(
            codigo = it.optString("code"),
            nombre = it.optString("name"),
            usos = it.optInt("usageCount"),
            limite = if (it.has("usageLimit") && !it.isNull("usageLimit")) it.optInt("usageLimit").takeIf { n -> n > 0 } else null,
            ordenes = it.optInt("ordersAttributed"),
            ingresos = it.optDouble("revenueAttributed", 0.0),
            descuento = it.optDouble("discountGiven", 0.0),
        )
    }.sortedByDescending { it.ingresos }
}

// ───────────────────────── Organizaciones (solo plataforma) ─────────────────────────

data class OrganizacionElegible(val id: String, val nombre: String, val eventos: Int)

/** `GET platform/super/overview`: las organizaciones que la plataforma puede mirar. */
fun parseOrganizaciones(raw: String): List<OrganizacionElegible> {
    val arr = JSONObject(raw).optJSONArray("organizations") ?: return emptyList()
    return (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }
        .mapNotNull {
            val id = it.optString("id").takeIf { s -> s.isNotBlank() } ?: return@mapNotNull null
            OrganizacionElegible(id, it.optString("name").ifBlank { id }, it.optInt("events"))
        }
        .sortedBy { it.nombre.lowercase() }
}

// ───────────────────────── CSV para compartir ─────────────────────────

/**
 * Una celda de CSV: comillas si lleva coma, comilla o salto de línea; y un apóstrofo delante si empieza con `=`, `+`, `-`
 * o `@` (Excel lo leería como fórmula: un título de evento con «=…» no debe ejecutarse al abrir el archivo).
 */
fun celdaCsv(valor: String): String {
    val seguro = if (valor.isNotEmpty() && valor[0] in "=+-@\t\r" && valor.toDoubleOrNull() == null) "'$valor" else valor
    return if (seguro.any { it == ',' || it == '"' || it == '\n' || it == '\r' }) "\"" + seguro.replace("\"", "\"\"") + "\"" else seguro
}

fun filaCsv(vararg celdas: Any?): String = celdas.joinToString(",") { c ->
    when (c) {
        null -> ""
        is Double -> if (c == Math.rint(c) && Math.abs(c) < 1e12) c.toLong().toString() else "%.2f".format(java.util.Locale.US, c)
        else -> celdaCsv(c.toString())
    }
}

/** El reporte de ventas en CSV: cifras, ventas por día, por canal, ocupación por evento y cupones. Para Excel y para mandar por WhatsApp. */
fun csvDeReporteDeVentas(
    periodo: PeriodoReporte,
    organizacion: String?,
    reporte: ReporteDeVentas,
    dias: List<PuntoDeSerie>,
    eventos: List<RitmoEvento>,
    cupones: List<CuponDeReporte>,
): String {
    val l = mutableListOf<String>()
    l += filaCsv("seccion", "clave", "etiqueta", "valor", "anterior", "variacion_pct")
    l += filaCsv("periodo", periodo.name.lowercase(), periodo.etiqueta, null, null, null)
    if (!organizacion.isNullOrBlank()) l += filaCsv("organizacion", "", organizacion, null, null, null)
    for (k in reporte.kpis) l += filaCsv("cifra", k.clave, k.etiqueta, k.valor, k.anterior, k.variacionPct)
    for (d in dias) l += filaCsv("dia", d.cubeta, etiquetaDeDia(d.cubeta), d.valor, null, null)
    for (c in reporte.porCanal) l += filaCsv("canal", c.clave, c.etiqueta, c.valor, null, "%.1f".format(java.util.Locale.US, c.porcentaje))
    for (e in eventos) l += filaCsv("evento", e.id, e.titulo, e.ingreso, e.vendidos, "%.1f".format(java.util.Locale.US, e.ocupacionPct))
    for (c in cupones) l += filaCsv("cupon", c.codigo, c.nombre, c.ingresos, c.ordenes, c.descuento)
    return l.joinToString("\n") + "\n"
}

/** El CSV de la analítica de un evento hecho en el teléfono (el del servidor es el de `analytics.csv`; este sirve sin señal). */
fun csvDeAnaliticaLocal(a: AnaliticaDeEvento): String {
    val l = mutableListOf<String>()
    l += filaCsv("seccion", "clave", "etiqueta", "ordenes", "boletos", "ingresos")
    l += filaCsv("embudo", "visitas", "Visitas a la ficha", null, null, a.embudo.visitas)
    l += filaCsv("embudo", "apartados", "Apartados", null, null, a.embudo.apartados)
    l += filaCsv("embudo", "ordenes", "Órdenes", null, null, a.embudo.ordenes)
    l += filaCsv("embudo", "pagadas", "Pagadas", null, null, a.embudo.pagadas)
    for (c in a.porCanal) l += filaCsv("canal", c.clave, c.etiqueta, c.ordenes, c.boletos, c.valor)
    for (c in a.porMetodo) l += filaCsv("pago", c.clave, c.etiqueta, c.ordenes, c.boletos, c.valor)
    for (c in a.porZona) l += filaCsv("zona", c.clave, c.etiqueta, c.ordenes, c.boletos, c.valor)
    for (d in a.porDia) l += filaCsv("dia", d.cubeta, etiquetaDeDia(d.cubeta), null, d.boletos, d.valor)
    return l.joinToString("\n") + "\n"
}
