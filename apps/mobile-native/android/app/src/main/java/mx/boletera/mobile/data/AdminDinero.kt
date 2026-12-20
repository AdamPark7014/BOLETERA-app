package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

// ───────────────────────── M-ADMIN-2 · Reembolsos ─────────────────────────
//
// La cola sale de `GET payments/refunds` (la misma que usa el panel web) y se cierra con
// `POST payments/refunds/:id/complete`. Pedir un reembolso es `POST admin/orders/:id/refund`.
// El API NO revisa que el importe quepa en lo que falta por devolver: la app lo valida antes de mandar nada.

/** Los motivos del panel web (`REFUND_REASON_OPTIONS`), en el mismo orden. */
val MOTIVOS_DE_REEMBOLSO: List<Pair<String, String>> = listOf(
    "CUSTOMER_REQUEST" to "Solicitud del cliente",
    "EVENT_CANCELLED" to "Evento cancelado",
    "PAYMENT_ERROR" to "Error de cobro",
    "TICKET_NOT_RECEIVED" to "No recibió los boletos",
    "DUPLICATE" to "Cobro duplicado",
    "CUSTOMER_CHANGED_MIND" to "Cambio de opinión",
    "FRAUD" to "Fraude",
)

fun etiquetaDeMotivoDeReembolso(clave: String?): String =
    MOTIVOS_DE_REEMBOLSO.firstOrNull { it.first == clave }?.second ?: (clave?.takeIf { it.isNotBlank() } ?: "Sin motivo")

fun etiquetaDeEstadoDeReembolso(estado: String?): String = when (estado) {
    "PENDING" -> "Pendiente de cerrar"
    "COMPLETED" -> "Completado"
    "FAILED" -> "Fallido"
    "DISPUTED" -> "En disputa"
    else -> estado?.takeIf { it.isNotBlank() } ?: "Sin estado"
}

/** Un reembolso sigue abierto cuando nadie ha cerrado el segundo paso en el portal de pagos (o el banco lo disputó). */
fun reembolsoAbierto(estado: String?): Boolean = estado == "PENDING" || estado == "DISPUTED"

/** Solo un reembolso pendiente se puede marcar como completado (el API libera el inventario al cerrarlo). */
fun puedeCompletarReembolso(rol: String?, estado: String?): Boolean = puedeVerReembolsos(rol) && estado == "PENDING"

data class ReembolsoAdmin(
    val id: String,
    val importe: Double,
    val moneda: String,
    val motivo: String?,
    val estado: String,
    val notas: String?,
    val solicitado: String?,
    val procesado: String?,
    val horasPendiente: Double?,
    val ordenId: String,
    val folio: String,
    val estadoDeOrden: String,
    val comprador: String?,
    val correo: String?,
    val totalDeOrden: Double,
    val cobrado: Double?,
    val pasarela: String?,
    val referenciaDePasarela: String?,
    val evento: String,
) {
    val abierto: Boolean get() = reembolsoAbierto(estado)

    val titulo: String get() = comprador?.takeIf { it.isNotBlank() } ?: correo ?: folio

    /** Lo que falta por devolver de esta orden contra lo cobrado, sin contar este reembolso. Solo informativo. */
    val parcial: Boolean get() = importe + 0.004 < (cobrado ?: totalDeOrden)

    /** El API guarda siempre «solicitud del cliente» en `reason`: el motivo que de verdad se eligió queda en las notas. */
    val etiquetaDeMotivo: String get() = motivoDeNotas(notas) ?: etiquetaDeMotivoDeReembolso(motivo)
}

/** «Motivo: Fraude. Nota…» (lo que escribe la app en las notas) a «Fraude»; null si las notas no traen un motivo conocido. */
fun motivoDeNotas(notas: String?): String? {
    val texto = notas?.trim().orEmpty()
    if (!texto.startsWith("Motivo: ")) return null
    val resto = texto.removePrefix("Motivo: ")
    return MOTIVOS_DE_REEMBOLSO.map { it.second }.firstOrNull { resto.startsWith("$it.") }
}

/** `POST payments/refunds/:id/complete` contesta `alreadyCompleted: true` si otra persona ya lo había cerrado. */
fun yaEstabaCompletado(raw: String): Boolean = try {
    JSONObject(raw).optBoolean("alreadyCompleted", false)
} catch (_: Exception) {
    false
}

data class PaginaDeReembolsos(val reembolsos: List<ReembolsoAdmin>, val siguiente: String?, val hayMas: Boolean)

/** `GET payments/refunds`. */
fun parsePaginaDeReembolsos(raw: String): PaginaDeReembolsos {
    val o = JSONObject(raw)
    val arr = o.optJSONArray("data") ?: JSONArray()
    val lista = (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.map { r ->
        val orden = r.optJSONObject("order") ?: JSONObject()
        ReembolsoAdmin(
            id = r.optString("id"),
            importe = r.optString("amount").toDoubleOrNull() ?: 0.0,
            moneda = r.optString("currency", "MXN").ifBlank { "MXN" },
            motivo = r.optStringOrNull("reason"),
            estado = r.optString("status"),
            notas = r.optStringOrNull("notes"),
            solicitado = r.optStringOrNull("requestedAt"),
            procesado = r.optStringOrNull("processedAt"),
            horasPendiente = if (r.has("pendingForHours") && !r.isNull("pendingForHours")) r.optDouble("pendingForHours") else null,
            ordenId = orden.optString("id"),
            folio = orden.optString("publicId"),
            estadoDeOrden = orden.optString("status"),
            comprador = orden.optStringOrNull("buyerName"),
            correo = orden.optStringOrNull("buyerEmail"),
            totalDeOrden = orden.optString("expectedAmount").toDoubleOrNull() ?: 0.0,
            cobrado = orden.optString("chargedAmount").toDoubleOrNull(),
            pasarela = orden.optStringOrNull("gateway"),
            referenciaDePasarela = orden.optStringOrNull("gatewayReference"),
            evento = orden.optJSONObject("event")?.optString("title").orEmpty(),
        )
    }
    val sig = o.optStringOrNull("nextCursor")
    return PaginaDeReembolsos(lista, sig, o.optBoolean("hasMore", sig != null))
}

/** «Pendiente desde hace 3 h» / «hace 2 días»; null si no hay dato. */
fun textoDeEspera(horas: Double?): String? {
    if (horas == null || horas < 0) return null
    return when {
        horas < 1 -> "hace menos de 1 hora"
        horas < 48 -> "hace ${horas.toInt()} ${if (horas.toInt() == 1) "hora" else "horas"}"
        else -> "hace ${(horas / 24).toInt()} días"
    }
}

// ───────────────────────── El importe de un reembolso ─────────────────────────

/** Lo que dijo la persona en el campo de importe. */
sealed interface MontoDeReembolso {
    /** Campo vacío o igual a lo que falta: se devuelve todo lo que falta. */
    data class Total(val monto: Double) : MontoDeReembolso

    data class Parcial(val monto: Double) : MontoDeReembolso

    data class Invalido(val motivo: String) : MontoDeReembolso
}

/**
 * «1,234.50», «$1234», «1234,5» a número; null si no es un importe. Una coma sola con 1 o 2 cifras detrás es decimal
 * («1234,5»); con 3 es separador de miles («1,234»).
 */
fun leerMonto(texto: String): Double? {
    var t = texto.trim().removePrefix("$").trim().replace(" ", "")
    if (t.isEmpty()) return null
    if (t.contains(',') && t.contains('.')) {
        t = t.replace(",", "")
    } else if (t.contains(',')) {
        val partes = t.split(",")
        t = if (partes.size == 2 && partes[1].length in 1..2) partes[0] + "." + partes[1] else t.replace(",", "")
    }
    if (!Regex("""\d+(\.\d+)?""").matches(t)) return null
    return t.toDoubleOrNull()
}

private fun aCentavos(v: Double): Double = Math.round(v * 100.0) / 100.0

/** Lo que falta por devolver: lo cobrado menos lo ya devuelto y lo que está en camino; nunca negativo. */
fun restanteParaReembolsar(cobrado: Double, devuelto: Double, enCamino: Double = 0.0): Double =
    aCentavos((cobrado - devuelto - enCamino).coerceAtLeast(0.0))

/**
 * Valida el importe contra lo que falta. Vacío es «todo lo que falta». Más de dos decimales, cero, negativo o más que
 * lo que falta no se manda: el servidor no lo revisa y una orden quedaría con más dinero devuelto que cobrado.
 */
fun interpretarMontoDeReembolso(texto: String, restante: Double): MontoDeReembolso {
    if (restante <= 0.004) return MontoDeReembolso.Invalido("Esta orden ya no tiene nada por devolver.")
    if (texto.isBlank()) return MontoDeReembolso.Total(aCentavos(restante))
    val v = leerMonto(texto) ?: return MontoDeReembolso.Invalido("Escribe un importe, por ejemplo 250 o 250.50.")
    if (Math.abs(v * 100.0 - Math.round(v * 100.0)) > 1e-6) return MontoDeReembolso.Invalido("Usa máximo dos decimales.")
    val monto = aCentavos(v)
    return when {
        monto <= 0.0 -> MontoDeReembolso.Invalido("El importe debe ser mayor a cero.")
        monto > restante + 0.004 -> MontoDeReembolso.Invalido("No puede pasar de lo que falta por devolver (${FormatoEquipo.pesos(restante, 2)}).")
        monto >= restante - 0.004 -> MontoDeReembolso.Total(aCentavos(restante))
        else -> MontoDeReembolso.Parcial(monto)
    }
}

/** La confirmación fuerte: hay que escribir el importe que se va a devolver. «1,440», «$1440.00» y «1440» valen lo mismo. */
fun confirmaElMonto(texto: String, monto: Double): Boolean {
    val v = leerMonto(texto) ?: return false
    return Math.abs(v - monto) < 0.005
}

/**
 * El cuerpo de `POST admin/orders/:id/refund`. Un reembolso total de una orden sin devoluciones previas no manda importe (el API
 * usa lo cobrado); uno parcial, o un «todo» de lo que falta después de otra devolución, sí.
 * El motivo va como `reason` y también en las notas: el API guarda siempre «solicitud del cliente» en `reason`, así que las
 * notas son lo que de verdad queda escrito para quien revise después.
 */
fun cuerpoDeReembolso(monto: MontoDeReembolso, motivo: String, nota: String, cobrado: Double? = null): JSONObject {
    val o = JSONObject().put("reason", motivo)
    when (monto) {
        is MontoDeReembolso.Parcial -> o.put("amount", monto.monto)
        // «Todo» sin importe lo resuelve el API como TODO lo cobrado: si ya hay algo devuelto o en camino eso devolvería de más,
        // así que entonces se manda el importe que falta.
        is MontoDeReembolso.Total -> if (cobrado != null && monto.monto < cobrado - 0.004) o.put("amount", monto.monto)
        is MontoDeReembolso.Invalido -> Unit
    }
    val texto = buildString {
        append("Motivo: ").append(etiquetaDeMotivoDeReembolso(motivo)).append(".")
        if (nota.isNotBlank()) append(' ').append(nota.trim())
        append(" (App del equipo)")
    }
    o.put("notes", texto.take(500))
    return o
}

/** Lo que contestó el API al pedir el reembolso: si ya quedó cerrado o falta el portal de pagos. */
data class ResultadoDeReembolso(
    val id: String?,
    val estado: String,
    val importe: Double,
    val errorDePasarela: String?,
) {
    val cerrado: Boolean get() = estado == "COMPLETED"
}

fun parseResultadoDeReembolso(raw: String): ResultadoDeReembolso {
    val o = JSONObject(raw)
    val r = o.optJSONObject("refund")
    val b = o.optJSONObject("banorte")
    return ResultadoDeReembolso(
        id = r?.optStringOrNull("id"),
        estado = r?.optString("status").orEmpty(),
        importe = r?.optString("amount")?.toDoubleOrNull() ?: 0.0,
        errorDePasarela = b?.takeIf { it.has("success") && !it.optBoolean("success", true) }?.optStringOrNull("error"),
    )
}

/** Lo que se le dice a la persona después de pedir el reembolso. */
fun avisoDeReembolsoPedido(r: ResultadoDeReembolso): String = when {
    r.cerrado -> "Reembolso de ${FormatoEquipo.pesos(r.importe, 2)} registrado y cerrado."
    else -> "Reembolso de ${FormatoEquipo.pesos(r.importe, 2)} registrado. Falta devolver el dinero en el portal de pagos y marcarlo como completado en Reembolsos."
}

// ───────────────────────── M-ADMIN-2 · Liquidaciones (solo lectura) ─────────────────────────

data class ResumenDeLiquidaciones(
    val ventasBrutas: Double,
    val reembolsos: Double,
    val comision: Double,
    val netoAPagar: Double,
    val pagosPendientes: Double,
    val pagosCompletados: Double,
)

data class LiquidacionDeEvento(
    val eventoId: String,
    val titulo: String,
    val vendido: Double,
    val comisiones: Double,
    val reembolsos: Double,
    val neto: Double,
)

data class PagoDeLiquidacion(
    val id: String,
    val estado: String,
    val desde: String?,
    val hasta: String?,
    val bruto: Double,
    val comision: Double,
    val neto: Double,
    val referencia: String?,
    val procesado: String?,
)

data class Liquidaciones(
    val resumen: ResumenDeLiquidaciones,
    val porEvento: List<LiquidacionDeEvento>,
    val pagos: List<PagoDeLiquidacion>,
) {
    val vacia: Boolean get() = resumen.ventasBrutas <= 0.0 && porEvento.isEmpty() && pagos.isEmpty()
}

fun etiquetaDeEstadoDePago(estado: String?): String = when (estado) {
    "PENDING" -> "Pendiente"
    "PROCESSING" -> "En proceso"
    "COMPLETED" -> "Pagada"
    "FAILED" -> "Fallida"
    "CANCELLED" -> "Cancelada"
    else -> estado?.takeIf { it.isNotBlank() } ?: "Sin estado"
}

/** `GET metrics/settlements`: resumen del periodo, lo que deja cada evento y las liquidaciones del rango. */
fun parseLiquidaciones(raw: String): Liquidaciones {
    val o = JSONObject(raw)
    val s = o.optJSONObject("summary")
    val porEvento = o.optJSONArray("byEvent")
    val pagos = o.optJSONArray("payouts")
    return Liquidaciones(
        resumen = ResumenDeLiquidaciones(
            ventasBrutas = s?.optDouble("grossRevenue", 0.0) ?: 0.0,
            reembolsos = s?.optDouble("refunds", 0.0) ?: 0.0,
            comision = s?.optDouble("commission", 0.0) ?: 0.0,
            netoAPagar = s?.optDouble("netPayable", 0.0) ?: 0.0,
            pagosPendientes = s?.optDouble("pendingPayouts", 0.0) ?: 0.0,
            pagosCompletados = s?.optDouble("completedPayouts", 0.0) ?: 0.0,
        ),
        porEvento = (0 until (porEvento?.length() ?: 0)).mapNotNull { porEvento?.optJSONObject(it) }.map {
            val m = it.optJSONObject("meta")
            LiquidacionDeEvento(
                eventoId = it.optString("key"),
                titulo = it.optString("label"),
                vendido = m?.optDouble("sold", 0.0) ?: it.optDouble("value", 0.0),
                comisiones = m?.optDouble("commissions", 0.0) ?: 0.0,
                reembolsos = m?.optDouble("refunds", 0.0) ?: 0.0,
                neto = m?.optDouble("net", 0.0) ?: it.optDouble("value", 0.0),
            )
        }.sortedByDescending { it.vendido },
        pagos = (0 until (pagos?.length() ?: 0)).mapNotNull { pagos?.optJSONObject(it) }.map {
            PagoDeLiquidacion(
                id = it.optString("id"),
                estado = it.optString("status"),
                desde = it.optStringOrNull("periodStart"),
                hasta = it.optStringOrNull("periodEnd"),
                bruto = it.optDouble("grossRevenue", 0.0),
                comision = it.optDouble("commission", 0.0),
                neto = it.optDouble("netAmount", 0.0),
                referencia = it.optStringOrNull("referenceId"),
                procesado = it.optStringOrNull("processedAt"),
            )
        },
    )
}

fun csvDeLiquidaciones(l: Liquidaciones, periodo: PeriodoReporte, organizacion: String?): String {
    val r = l.resumen
    val f = mutableListOf(filaCsv("seccion", "clave", "etiqueta", "vendido", "comisiones", "reembolsos", "neto"))
    f += filaCsv("periodo", periodo.name.lowercase(), periodo.etiqueta, null, null, null, null)
    if (!organizacion.isNullOrBlank()) f += filaCsv("organizacion", "", organizacion, null, null, null, null)
    f += filaCsv("resumen", "total", "Total del periodo", r.ventasBrutas, r.comision, r.reembolsos, r.netoAPagar)
    f += filaCsv("resumen", "pendientes", "Pagos pendientes", null, null, null, r.pagosPendientes)
    f += filaCsv("resumen", "pagados", "Pagos completados", null, null, null, r.pagosCompletados)
    for (e in l.porEvento) f += filaCsv("evento", e.eventoId, e.titulo, e.vendido, e.comisiones, e.reembolsos, e.neto)
    for (p in l.pagos) f += filaCsv("liquidacion", p.id, "${etiquetaDeEstadoDePago(p.estado)} ${p.desde.orEmpty().take(10)} a ${p.hasta.orEmpty().take(10)}", p.bruto, p.comision, null, p.neto)
    return f.joinToString("\n") + "\n"
}

// ───────────────────────── M-ADMIN-2 · Conciliación (solo lectura) ─────────────────────────

/** El cuadre de una moneda: lo esperado por las órdenes contra lo que la pasarela dice haber cobrado. */
data class CuadreDeMoneda(
    val moneda: String,
    val ordenes: Int,
    val esperado: Double,
    val liquidado: Double,
    val reembolsado: Double,
    val reembolsosPendientes: Double,
    val diferencia: Double,
    val neto: Double,
    val sinPago: Int,
    val descuadradas: Int,
    val cuadra: Boolean,
)

data class Descuadre(
    val ordenId: String,
    val folio: String,
    val estado: String,
    val motivo: String,
    val esperado: Double?,
    val liquidado: Double?,
    val diferencia: Double?,
    val moneda: String,
)

/** Una de las comprobaciones de `admin/reconciliation`: «Órdenes completadas sin pago», etc. `estado`: ok, warn o error. */
data class RevisionDeConciliacion(val id: String, val etiqueta: String, val descripcion: String, val estado: String, val cantidad: Int)

data class Conciliacion(
    val monedas: List<CuadreDeMoneda>,
    val descuadres: List<Descuadre>,
    val ordenesRevisadas: Int,
    val incompleta: Boolean,
    val nota: String?,
    val revisiones: List<RevisionDeConciliacion> = emptyList(),
) {
    val cuadra: Boolean get() = monedas.all { it.cuadra } && descuadres.isEmpty()
}

private fun JSONObject.dinero(k: String): Double = optString(k).toDoubleOrNull() ?: 0.0

private fun JSONObject.dineroOrNull(k: String): Double? = if (!has(k) || isNull(k)) null else optString(k).toDoubleOrNull()

/** `GET payments/reconciliation`. */
fun parseConciliacion(raw: String): Conciliacion {
    val o = JSONObject(raw)
    val m = o.optJSONArray("byCurrency")
    val d = o.optJSONArray("mismatches")
    return Conciliacion(
        monedas = (0 until (m?.length() ?: 0)).mapNotNull { m?.optJSONObject(it) }.map {
            CuadreDeMoneda(
                moneda = it.optString("currency", "MXN"),
                ordenes = it.optInt("orders"),
                esperado = it.dinero("expected"),
                liquidado = it.dinero("settled"),
                reembolsado = it.dinero("refunded"),
                reembolsosPendientes = it.dinero("pendingRefunds"),
                diferencia = it.dinero("difference"),
                neto = it.dinero("net"),
                sinPago = it.optInt("ordersWithoutPayment"),
                descuadradas = it.optInt("mismatchedOrders"),
                cuadra = it.optBoolean("balanced", false),
            )
        },
        descuadres = (0 until (d?.length() ?: 0)).mapNotNull { d?.optJSONObject(it) }.map {
            Descuadre(
                ordenId = it.optString("orderId"),
                folio = it.optString("publicId"),
                estado = it.optString("status"),
                motivo = it.optString("reason"),
                esperado = it.dineroOrNull("expected"),
                liquidado = it.dineroOrNull("settled"),
                diferencia = it.dineroOrNull("difference"),
                moneda = it.optString("expectedCurrency", "MXN"),
            )
        },
        ordenesRevisadas = o.optInt("ordersScanned"),
        incompleta = o.optBoolean("truncated", false) || o.optBoolean("mismatchesTruncated", false),
        nota = o.optStringOrNull("note"),
    )
}

/** `GET admin/reconciliation`: las comprobaciones automáticas (órdenes sin pago, boletos sin orden…). */
fun parseRevisionesDeConciliacion(raw: String): List<RevisionDeConciliacion> {
    val arr = JSONObject(raw).optJSONArray("checks") ?: return emptyList()
    return (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.map {
        RevisionDeConciliacion(
            id = it.optString("id"),
            etiqueta = it.optString("label"),
            descripcion = it.optString("description"),
            estado = it.optString("status"),
            cantidad = it.optInt("count"),
        )
    }
}

fun csvDeConciliacion(c: Conciliacion, periodo: PeriodoReporte, organizacion: String?): String {
    val f = mutableListOf(filaCsv("seccion", "clave", "etiqueta", "ordenes", "esperado", "liquidado", "reembolsado", "diferencia"))
    f += filaCsv("periodo", periodo.name.lowercase(), periodo.etiqueta, null, null, null, null, null)
    if (!organizacion.isNullOrBlank()) f += filaCsv("organizacion", "", organizacion, null, null, null, null, null)
    for (m in c.monedas) f += filaCsv("moneda", m.moneda, if (m.cuadra) "Cuadra" else "No cuadra", m.ordenes, m.esperado, m.liquidado, m.reembolsado, m.diferencia)
    for (d in c.descuadres) f += filaCsv("descuadre", d.folio, d.motivo, null, d.esperado, d.liquidado, null, d.diferencia)
    for (r in c.revisiones) f += filaCsv("revision", r.id, "${r.etiqueta}: ${r.estado}", r.cantidad, null, null, null, null)
    return f.joinToString("\n") + "\n"
}

/** Para nombrar los archivos que se comparten: «reportes-30-dias-2026-12-20.csv». */
fun nombreDeArchivoDeReporte(prefijo: String, periodo: PeriodoReporte, ahora: Long): String =
    "$prefijo-${periodo.etiqueta.lowercase(Locale.ROOT).replace(" ", "-").replace("í", "i")}-${FormatoEquipo.fechaIsoDelDiaMx(ahora)}.csv"
