package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

/*
 * Llamadas de la interfaz de admin. Cada forma de respuesta se leyó del servicio real:
 *  - GET  metrics/executive            → metrics.service.ts `executive()` (kpis, series)
 *  - GET  metrics/events/sales-pace    → metrics.service.ts `salesPace()` (events[])
 *  - GET  promoter/events              → promoter-portal.service.ts `listEvents()`
 *  - GET  promoter/events/:id/summary  → promoter-portal.service.ts `summary()`
 *  - POST taquilla/willcall/lookup     → taquilla-pos.service.ts `willcallLookup()`
 */

/** Ventas de hoy (de las 00:00 de México a ahora) contra el día anterior completo. */
data class HoyAdmin(
    val ventasHoy: Double,
    val ventasAyer: Double,
    /** Cambio contra ayer en %; null cuando ayer no hubo ventas. */
    val variacionVentas: Double?,
    val boletosHoy: Int,
    val boletosAyer: Int,
    val variacionBoletos: Double?,
    val ordenesHoy: Int,
    /** 24 cifras, una por hora del día de México (0 a 23). */
    val ventasPorHora: List<Double>,
    /** Hora de México en que se armó la respuesta: la gráfica llega hasta aquí. */
    val horaActual: Int,
) {
    val hayVentasEnLaGrafica: Boolean
        get() = ventasPorHora.any { it > 0.0 }
}

enum class Riesgo(val etiqueta: String) {
    AL_CORRIENTE("Va bien"),
    VIGILAR("Vigilar"),
    EN_RIESGO("Va abajo de su meta"),
    CRITICO("Muy abajo de su meta"),
}

/** Una fila de `events/sales-pace`: qué tan avanzada va la venta de un evento. */
data class RitmoEvento(
    val id: String,
    val titulo: String,
    val estado: String,
    val empieza: String?,
    val diasParaEvento: Int,
    val capacidad: Int,
    val vendidos: Int,
    /** 0 a 100, ya calculado por el API. */
    val ocupacionPct: Double,
    val ingreso: Double,
    /** Fracción del aforo vendida (0 a 1). */
    val ritmoReal: Double,
    /** Fracción del aforo que ya debería estar vendida por la fecha (0 a 1). */
    val ritmoEsperado: Double,
    val riesgo: Riesgo,
) {
    val enAlerta: Boolean
        get() = riesgo == Riesgo.EN_RIESGO || riesgo == Riesgo.CRITICO

    val avance: Float
        get() = (ocupacionPct / 100.0).toFloat().coerceIn(0f, 1f)

    val terminado: Boolean
        get() = estado == "COMPLETED" || estado == "CANCELLED"
}

data class TicketOrden(val codigo: String, val estado: String, val lugar: String)

/** Una orden de `willcall/lookup` (solo órdenes completadas, hasta 20). */
data class OrdenBuscada(
    val id: String,
    val folio: String,
    val comprador: String?,
    val correo: String?,
    val total: Double,
    val evento: String,
    val empieza: String?,
    val canal: String?,
    /** Cuándo se entregaron los boletos en taquilla; null si no se han entregado ahí. */
    val entregadaEn: String?,
    val boletos: List<TicketOrden>,
) {
    /** Lo que se enseña como título de la fila: nombre, o el correo si no hay nombre. */
    val titulo: String
        get() = comprador?.takeIf { it.isNotBlank() } ?: correo ?: folio
}

/** Estado del boleto en palabras de la operación. */
fun etiquetaEstadoBoleto(estado: String): String = when (estado) {
    "SOLD" -> "Válido"
    "USED" -> "Ya entró"
    "TRANSFERRED" -> "Transferido"
    "RESOLD" -> "Revendido"
    "REFUNDED" -> "Reembolsado"
    "EXPIRED" -> "Vencido"
    "HELD" -> "Apartado"
    "BLOCKED" -> "Bloqueado"
    else -> "Sin estado"
}

fun etiquetaCanal(canal: String?): String = when (canal) {
    "WEB" -> "Web"
    "TAQUILLA" -> "Taquilla"
    "MOBILE" -> "App"
    "PROMOTER" -> "Promotor"
    "COURTESY" -> "Cortesía"
    "ADMIN" -> "Administración"
    "PHONE" -> "Teléfono"
    "CORPORATE" -> "Corporativo"
    "INVITATION" -> "Invitación"
    "AFFILIATE" -> "Afiliado"
    "VIP" -> "VIP"
    "RESALE" -> "Reventa"
    "API" -> "Integración"
    else -> canal.orEmpty()
}

private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

class AdminApi(private val api: ApiClient) {

    /** Ventas y boletos de hoy contra ayer (`metrics/executive`). */
    suspend fun hoy(ahora: Long = System.currentTimeMillis()): HoyAdmin {
        val desde = FormatoEquipo.inicioDelDiaMx(ahora)
        val hasta = FormatoEquipo.isoUtc(ahora)
        val raw = api.get("metrics/executive?from=${enc(desde)}&to=${enc(hasta)}")
        return parseHoyAdmin(raw, ahora)
    }

    /** Avance y riesgo de los eventos que aún no empiezan (`metrics/events/sales-pace`). */
    suspend fun ritmo(ahora: Long = System.currentTimeMillis()): List<RitmoEvento> {
        val desde = FormatoEquipo.inicioDelDiaMx(ahora)
        return parseRitmo(api.get("metrics/events/sales-pace?from=${enc(desde)}"))
    }

    suspend fun eventos(): List<EventoLista> = parseEventos(api.get("promoter/events"))

    suspend fun resumen(eventId: String): ResumenEvento =
        parseResumen(api.get("promoter/events/${enc(eventId)}/summary"))

    /** Busca por correo, folio o nombre del comprador. El API acota por organización. */
    suspend fun buscarOrdenes(q: String): List<OrdenBuscada> {
        val body = JSONObject().put("q", q.trim())
        return parseOrdenes(api.post("taquilla/willcall/lookup", body))
    }
}

private fun JSONObject.variacion(nombre: String): Double? {
    val k = optJSONObject(nombre) ?: return null
    if (!k.has("deltaPercent") || k.isNull("deltaPercent")) return null
    return k.optDouble("deltaPercent").takeUnless { it.isNaN() }
}

private fun JSONObject.valorDe(nombre: String, campo: String): Double =
    optJSONObject(nombre)?.optDouble(campo, 0.0) ?: 0.0

/** `metrics/executive`: `kpis.{grossRevenue,ticketsSold,ordersCompleted}` y la serie `revenue` por hora. */
internal fun parseHoyAdmin(raw: String, ahora: Long = System.currentTimeMillis()): HoyAdmin {
    val o = JSONObject(raw)
    val kpis = o.getJSONObject("kpis")

    val porHora = DoubleArray(24)
    val series = o.optJSONArray("series") ?: JSONArray()
    for (i in 0 until series.length()) {
        val s = series.getJSONObject(i)
        if (s.optString("key") != "revenue") continue
        val puntos = s.optJSONArray("points") ?: continue
        for (j in 0 until puntos.length()) {
            val p = puntos.getJSONObject(j)
            // «2026-12-12T14:00:00.000Z»: la hora ya viene en hora de México.
            val bucket = p.optString("bucket")
            val hora = if (bucket.length >= 13) bucket.substring(11, 13).toIntOrNull() else null
            if (hora != null && hora in 0..23) porHora[hora] += p.optDouble("value", 0.0)
        }
    }

    val referencia = FormatoEquipo.parseInstante(o.optStringOrNull("generatedAt")) ?: ahora
    return HoyAdmin(
        ventasHoy = kpis.valorDe("grossRevenue", "value"),
        ventasAyer = kpis.valorDe("grossRevenue", "previousValue"),
        variacionVentas = kpis.variacion("grossRevenue"),
        boletosHoy = kpis.valorDe("ticketsSold", "value").toInt(),
        boletosAyer = kpis.valorDe("ticketsSold", "previousValue").toInt(),
        variacionBoletos = kpis.variacion("ticketsSold"),
        ordenesHoy = kpis.valorDe("ordersCompleted", "value").toInt(),
        ventasPorHora = porHora.toList(),
        horaActual = FormatoEquipo.horaDelDiaMx(referencia),
    )
}

private fun riesgoDe(s: String): Riesgo = when (s) {
    "watch" -> Riesgo.VIGILAR
    "at_risk" -> Riesgo.EN_RIESGO
    "critical" -> Riesgo.CRITICO
    else -> Riesgo.AL_CORRIENTE
}

/** `metrics/events/sales-pace` → `events[]` (hasta 50, por fecha). */
internal fun parseRitmo(raw: String): List<RitmoEvento> {
    val arr = JSONObject(raw).optJSONArray("events") ?: return emptyList()
    return (0 until arr.length()).map { i ->
        val e = arr.getJSONObject(i)
        RitmoEvento(
            id = e.getString("eventId"),
            titulo = e.optString("title"),
            estado = e.optString("status"),
            empieza = e.optStringOrNull("startsAt"),
            diasParaEvento = e.optInt("daysUntilEvent"),
            capacidad = e.optInt("totalCapacity"),
            vendidos = e.optInt("ticketsSold"),
            ocupacionPct = e.optDouble("occupancyPercent", 0.0),
            ingreso = e.optDouble("grossRevenue", 0.0),
            ritmoReal = e.optDouble("actualPace", 0.0),
            ritmoEsperado = e.optDouble("expectedPace", 0.0),
            riesgo = riesgoDe(e.optString("riskLevel")),
        )
    }
}

/**
 * Los eventos que hay que avisar en la alerta de «Hoy»: los que van abajo de su meta,
 * el más grave primero (crítico antes que en riesgo, y luego el que más se atrasó).
 */
internal fun eventosEnAlerta(lista: List<RitmoEvento>): List<RitmoEvento> =
    lista.filter { it.enAlerta && !it.terminado }
        .sortedWith(
            compareByDescending<RitmoEvento> { it.riesgo == Riesgo.CRITICO }
                .thenBy { it.ritmoReal - it.ritmoEsperado },
        )

/** `taquilla/willcall/lookup` → arreglo de órdenes (sin envoltura). */
internal fun parseOrdenes(raw: String): List<OrdenBuscada> {
    val arr = JSONArray(raw)
    return (0 until arr.length()).map { i ->
        val o = arr.getJSONObject(i)
        val boletos = o.optJSONArray("tickets") ?: JSONArray()
        OrdenBuscada(
            id = o.optString("orderId"),
            folio = o.optString("publicId"),
            comprador = o.optStringOrNull("buyerName"),
            correo = o.optStringOrNull("buyerEmail"),
            total = o.optDouble("total", 0.0),
            evento = o.optString("eventTitle"),
            empieza = o.optStringOrNull("eventStartsAt"),
            canal = o.optStringOrNull("channel"),
            entregadaEn = o.optStringOrNull("pickedUpAt"),
            boletos = (0 until boletos.length()).map { j ->
                val t = boletos.getJSONObject(j)
                TicketOrden(
                    codigo = t.optString("code"),
                    estado = t.optString("status"),
                    lugar = t.optString("seatInfo").ifBlank { "GA" },
                )
            },
        )
    }
}
