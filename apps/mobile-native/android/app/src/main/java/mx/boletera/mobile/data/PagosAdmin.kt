package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder

/*
 * «Pagos»: lo que se le debe a los organizadores y a quien revendió un boleto. La app no mueve dinero: deja asentado qué se pagó y con
 * qué referencia cuando el depósito ya salió del banco. Gemelo de `AdminPagosOperacion.swift` de iPhone.
 *  - GET  admin/payouts · POST admin/payouts/:id/process · POST admin/payouts/:id/complete
 *  - GET  admin/resale/seller-payouts?status= · POST admin/resale/seller-payouts/:id/paid
 */

private fun rolEn(rol: String?, vararg roles: String): Boolean = rol?.trim()?.uppercase() in roles

/** Administración y Finanzas ven los pagos. */
fun puedeVerPagos(rol: String?): Boolean = rolEn(rol, "ADMIN", "SUPER_ADMIN", "FINANCE")

/** Poner en proceso o marcar pagada la cuenta de un organizador: solo administración (a Finanzas el API le contesta 403). */
fun puedeLiquidar(rol: String?): Boolean = rolEn(rol, "ADMIN", "SUPER_ADMIN")

data class PagoAOrganizador(
    val id: String,
    val vendido: Double,
    val comision: Double,
    val neto: Double,
    /** `null`: la organización vende en varias monedas y el servidor no sabe cuál es; el importe va sin símbolo. */
    val moneda: String?,
    val estado: String,
    val referencia: String?,
    val desde: String?,
    val hasta: String?,
) {
    val pendiente: Boolean get() = estado == "PENDING"
    val enProceso: Boolean get() = estado == "PROCESSING"
    val abierto: Boolean get() = pendiente || enProceso
    val pagado: Boolean get() = estado == "COMPLETED"
}

data class PagoAVendedor(
    val id: String,
    val folio: String,
    val neto: Double,
    val cargo: Double,
    val moneda: String,
    val pagado: Boolean,
    /** Ya viene enmascarada del servidor («••••1234»). */
    val clabe: String?,
    val referencia: String?,
    val pagadoEl: String?,
    val vendidoEl: String?,
    val evento: String,
)

private fun JSONObject.textoDePago(k: String): String? = if (isNull(k)) null else optString(k).trim().takeIf { it.isNotEmpty() }

private fun JSONObject.monto(k: String): Double = textoDePago(k)?.toDoubleOrNull()?.takeIf { it.isFinite() } ?: 0.0

private fun filasDe(raw: String, llave: String): List<JSONObject> {
    val a = if (raw.trimStart().startsWith("[")) JSONArray(raw) else JSONObject(raw).optJSONArray(llave) ?: return emptyList()
    return (0 until a.length()).mapNotNull { a.optJSONObject(it) }.filter { it.textoDePago("id") != null }
}

fun parsePagosAOrganizadores(raw: String): List<PagoAOrganizador> = filasDe(raw, "payouts").map { o ->
    PagoAOrganizador(
        id = o.textoDePago("id").orEmpty(),
        vendido = o.monto("grossRevenue"),
        comision = o.monto("commission"),
        neto = o.monto("netAmount"),
        moneda = if (o.optBoolean("currencyAmbiguous", false)) null else o.textoDePago("currency") ?: "MXN",
        estado = o.textoDePago("status").orEmpty().uppercase(),
        referencia = o.textoDePago("referenceId"),
        desde = o.textoDePago("periodStart"),
        hasta = o.textoDePago("periodEnd"),
    )
}

fun parsePagosAVendedores(raw: String): List<PagoAVendedor> = filasDe(raw, "items").map { o ->
    PagoAVendedor(
        id = o.textoDePago("id").orEmpty(),
        folio = o.textoDePago("publicId") ?: o.textoDePago("id").orEmpty().take(8),
        neto = o.monto("sellerPayout"),
        cargo = o.monto("fee"),
        moneda = o.textoDePago("currency") ?: "MXN",
        pagado = o.textoDePago("payoutStatus")?.uppercase() == "PAID",
        clabe = o.textoDePago("sellerClabe"),
        referencia = o.textoDePago("payoutReference"),
        pagadoEl = o.textoDePago("payoutPaidAt"),
        vendidoEl = o.textoDePago("completedAt"),
        evento = o.optJSONObject("event")?.textoDePago("title") ?: "Evento",
    )
}

/** «$1,234.50» en pesos; otra moneda lleva su código y una que no se sabe va sin símbolo. */
fun importeDePago(valor: Double, moneda: String?): String {
    val pesos = Dinero.pesosAuto(valor)
    return when (val m = moneda?.uppercase()) {
        "MXN" -> pesos
        null -> pesos.replace("$", "")
        else -> pesos.replace("$", "") + " " + m
    }
}

/** La suma, solo si todo va en la misma moneda: pesos con dólares no se suman. */
fun totalDePagos(importes: List<Pair<Double, String?>>): String {
    if (importes.isEmpty()) return importeDePago(0.0, "MXN")
    val moneda = importes.first().second
    return if (importes.any { it.second != moneda }) "Varias monedas" else importeDePago(importes.sumOf { it.first }, moneda)
}

/** «1 oct – 31 oct». */
fun periodoDePago(desde: String?, hasta: String?): String {
    val dias = listOf(desde, hasta).mapNotNull { FormatoEquipo.diaYMes(it) }.map { (d, m) -> "$d ${m.lowercase()}" }.distinct()
    return dias.joinToString(" – ").ifEmpty { "Periodo sin fechas" }
}

/** Sin espacios de sobra y con el tope del API; `null` si no se escribió nada. */
fun referenciaDePago(texto: String): String? = texto.trim().take(120).takeIf { it.isNotEmpty() }

class PagosApi(private val api: ApiClient) {
    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    suspend fun aOrganizadores(): List<PagoAOrganizador> = parsePagosAOrganizadores(api.get("admin/payouts"))

    /** `pagados`: `null` = todos. */
    suspend fun aVendedores(pagados: Boolean?): List<PagoAVendedor> = parsePagosAVendedores(
        api.get("admin/resale/seller-payouts" + when (pagados) { null -> ""; true -> "?status=PAID"; false -> "?status=PENDING" }),
    )

    suspend fun ponerEnProceso(id: String, referencia: String?) =
        escribir("admin/payouts/${enc(id)}/process", JSONObject().apply { if (referencia != null) put("referenceId", referencia) })

    suspend fun marcarPagada(id: String, referencia: String) =
        escribir("admin/payouts/${enc(id)}/complete", JSONObject().put("referenceId", referencia))

    suspend fun marcarDepositado(id: String, referencia: String) =
        escribir("admin/resale/seller-payouts/${enc(id)}/paid", JSONObject().put("reference", referencia))

    /** Un solo intento: si la respuesta no llegó, el servidor pudo haberlo guardado y repetirlo a ciegas confunde. */
    private suspend fun escribir(ruta: String, cuerpo: JSONObject) {
        val duda = "No supimos si quedó guardado. Cierra esta hoja y mira la lista antes de volver a intentarlo."
        try {
            api.post(ruta, cuerpo, reintentar503 = false, sinReintentoDeRed = true)
        } catch (e: ApiException) {
            throw if (e.code == 0 || e.code >= 500) ApiException(400, duda) else e
        } catch (_: IOException) {
            throw ApiException(400, duda)
        }
    }
}
