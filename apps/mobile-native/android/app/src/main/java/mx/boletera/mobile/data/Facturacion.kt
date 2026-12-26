package mx.boletera.mobile.data

import kotlinx.coroutines.CancellationException
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

/*
 * Facturación: los datos fiscales de la organización, sus comprobantes y timbrar la factura de una orden. Gemelo de
 * `Facturacion.swift` de iPhone y de `billing/cfdi` del panel.
 *  - GET/POST billing/:org/fiscal-profile   datos fiscales (la clave del proveedor solo se escribe: nunca se enseña)
 *  - GET billing/:org/cfdi                  los últimos 100 comprobantes
 *  - POST billing/:org/cfdi/stamp           timbra una orden pagada; si ya tenía factura, contesta la misma
 */

/** Los mismos roles que `billing.controller.ts` deja escribir y timbrar. Finanzas solo consulta. */
fun puedeFacturar(rol: String?): Boolean = rol?.trim()?.uppercase() in setOf("PROMOTER", "ADMIN", "SUPER_ADMIN")

fun puedeVerFacturacion(rol: String?): Boolean = puedeFacturar(rol) || "admin.facturacion" in modulosDe(rol)

/** El API entrega cuando mucho estos comprobantes, del más nuevo al más viejo. */
const val TOPE_DE_COMPROBANTES = 100

data class PerfilFiscal(
    val rfc: String,
    val razonSocial: String,
    val regimen: String,
    val codigoPostal: String,
    val serie: String,
    val siguienteFolio: Int,
    /** `pacMode = production`. */
    val real: Boolean,
    val proveedor: String,
    /** Si hay clave guardada. La clave misma no se lee. */
    val conClave: Boolean,
)

data class Comprobante(
    val id: String,
    val serie: String,
    val folio: Int,
    /** DRAFT, STAMPED, CANCELLED o ERROR. */
    val estado: String,
    val esEgreso: Boolean,
    val rfc: String,
    val receptor: String,
    val uso: String,
    val subtotal: Double,
    val iva: Double,
    val total: Double,
    val folioFiscal: String?,
    val fecha: String?,
    val ordenId: String?,
    /** Se timbró en pruebas: no vale ante el SAT. */
    val sinValidez: Boolean,
    val error: String?,
) {
    /** «A-0148». */
    val nombre: String get() = "$serie-" + folio.toString().padStart(4, '0')
}

enum class EstadoDeComprobante(val etiqueta: String) {
    TIMBRADA("Timbrada"), PRUEBA("Prueba"), ERROR("Con error"), CANCELADA("Cancelada"), BORRADOR("Borrador")
}

fun estadoDe(c: Comprobante): EstadoDeComprobante = when (c.estado) {
    "STAMPED" -> if (c.sinValidez) EstadoDeComprobante.PRUEBA else EstadoDeComprobante.TIMBRADA
    "ERROR" -> EstadoDeComprobante.ERROR
    "CANCELLED" -> EstadoDeComprobante.CANCELADA
    else -> EstadoDeComprobante.BORRADOR
}

private fun JSONObject.textoFiscal(llave: String): String = if (isNull(llave)) "" else optString(llave).trim()

private fun JSONObject.montoFiscal(llave: String): Double = textoFiscal(llave).toDoubleOrNull() ?: 0.0

/** `null` cuando la organización todavía no captura sus datos (el API contesta `null` o vacío). */
internal fun parsePerfilFiscal(raw: String): PerfilFiscal? {
    val limpio = raw.trim()
    if (limpio.isEmpty() || limpio == "null") return null
    val o = JSONObject(limpio)
    if (o.textoFiscal("rfc").isEmpty()) return null
    return PerfilFiscal(
        rfc = o.textoFiscal("rfc"),
        razonSocial = o.textoFiscal("legalName"),
        regimen = o.textoFiscal("regimenFiscal").ifEmpty { "601" },
        codigoPostal = o.textoFiscal("codigoPostal"),
        serie = o.textoFiscal("serie").ifEmpty { "A" },
        siguienteFolio = o.optInt("nextFolio", 1),
        real = o.textoFiscal("pacMode") == "production",
        proveedor = o.textoFiscal("pacProvider"),
        conClave = o.textoFiscal("pacApiKey").isNotEmpty(),
    )
}

internal fun parseComprobante(o: JSONObject): Comprobante? {
    val id = o.textoFiscal("id")
    if (id.isEmpty()) return null
    val pac = o.optJSONObject("pacRaw")
    return Comprobante(
        id = id,
        serie = o.textoFiscal("serie").ifEmpty { "A" },
        folio = o.optInt("folio"),
        estado = o.textoFiscal("status"),
        esEgreso = o.textoFiscal("tipo") == "E",
        rfc = o.textoFiscal("receptorRfc"),
        receptor = o.textoFiscal("receptorNombre"),
        uso = o.textoFiscal("receptorUsoCfdi"),
        subtotal = o.montoFiscal("subtotal"),
        iva = o.montoFiscal("iva"),
        total = o.montoFiscal("total"),
        folioFiscal = o.textoFiscal("uuid").ifEmpty { null },
        fecha = o.textoFiscal("stampedAt").ifEmpty { o.textoFiscal("createdAt") }.ifEmpty { null },
        ordenId = o.textoFiscal("orderId").ifEmpty { null },
        sinValidez = pac?.optBoolean("withoutFiscalValidity", false) == true || o.optBoolean("withoutFiscalValidity", false),
        error = o.textoFiscal("errorMessage").ifEmpty { null },
    )
}

internal fun parseComprobantes(raw: String): List<Comprobante> {
    val limpio = raw.trim()
    if (!limpio.startsWith("[")) return emptyList()
    val arr = JSONArray(limpio)
    return (0 until arr.length()).mapNotNull { i -> arr.optJSONObject(i)?.let(::parseComprobante) }
}

/** «148 en total»; con el tope del API no se sabe cuántos hay, así que se dice «Últimos 100». */
fun cuentaDeComprobantes(cuantos: Int): String? = when {
    cuantos == 0 -> null
    cuantos >= TOPE_DE_COMPROBANTES -> "Últimos $TOPE_DE_COMPROBANTES"
    else -> "$cuantos en total"
}

/** Las órdenes que ya tienen factura vigente. */
fun ordenesFacturadas(lista: List<Comprobante>): Set<String> =
    lista.filter { it.estado == "STAMPED" && !it.esEgreso }.mapNotNull { it.ordenId }.toSet()

// ───────────────────────── Datos fiscales ─────────────────────────

/** Los regímenes del SAT que más se usan: el número solo no le dice nada a nadie. */
private val REGIMENES = mapOf(
    "601" to "General de Ley Personas Morales",
    "603" to "Personas Morales con Fines no Lucrativos",
    "605" to "Sueldos y Salarios",
    "606" to "Arrendamiento",
    "612" to "Personas Físicas con Actividad Empresarial",
    "616" to "Sin obligaciones fiscales",
    "621" to "Incorporación Fiscal",
    "625" to "Plataformas Tecnológicas",
    "626" to "Régimen Simplificado de Confianza",
)

fun nombreDeRegimen(clave: String): String? = REGIMENES[clave.trim()]

/** Lo que se está escribiendo en el formulario. */
data class DatosFiscalesEscritos(
    val razonSocial: String = "",
    val rfc: String = "",
    val codigoPostal: String = "",
    val regimen: String = "601",
    val serie: String = "A",
    val proveedor: String = "",
    val real: Boolean = false,
    /** Vacía = se queda la que ya estaba. */
    val claveNueva: String = "",
)

fun datosParaEditar(p: PerfilFiscal?): DatosFiscalesEscritos =
    if (p == null) DatosFiscalesEscritos()
    else DatosFiscalesEscritos(p.razonSocial, p.rfc, p.codigoPostal, p.regimen, p.serie, p.proveedor, p.real)

fun soloRfc(texto: String): String = texto.uppercase().filter { it in 'A'..'Z' || it in '0'..'9' || it == '&' || it == 'Ñ' }.take(13)

fun faltasDeDatosFiscales(d: DatosFiscalesEscritos): Map<String, String> = buildMap {
    if (d.razonSocial.isBlank()) put("razonSocial", "Escribe la razón social, como en la constancia fiscal.")
    if (!rfcValido(d.rfc)) put("rfc", "El RFC lleva 12 o 13 caracteres, con homoclave.")
    if (!Regex("\\d{5}").matches(d.codigoPostal.trim())) put("codigoPostal", "El código postal lleva 5 números.")
    if (!Regex("\\d{3}").matches(d.regimen.trim())) put("regimen", "El régimen es una clave de 3 números, como 601.")
}

internal fun cuerpoDeDatosFiscales(d: DatosFiscalesEscritos): JSONObject = JSONObject()
    .put("rfc", d.rfc.trim().uppercase())
    .put("legalName", d.razonSocial.trim())
    .put("regimenFiscal", d.regimen.trim())
    .put("codigoPostal", d.codigoPostal.trim())
    .put("serie", d.serie.trim().ifEmpty { "A" })
    .put("pacMode", if (d.real) "production" else "sandbox")
    .put("pacProvider", if (d.proveedor.isBlank()) JSONObject.NULL else d.proveedor.trim())
    .also { if (d.claveNueva.isNotBlank()) it.put("pacApiKey", d.claveNueva.trim()) }

// ───────────────────────── Facturar una orden ─────────────────────────

data class ReceptorEscrito(val rfc: String = "", val nombre: String = "", val uso: String = "G03")

/** Los usos que más se piden: los mismos tres que ve el comprador y la web. */
val USOS_DE_FACTURA: List<Pair<String, String>> = listOf("G03" to "Gastos en general", "S01" to "Sin efectos fiscales", "P01" to "Por definir")

/** Quien no da su RFC: el genérico del SAT, que solo admite «Sin efectos fiscales». */
val PUBLICO_EN_GENERAL = ReceptorEscrito("XAXX010101000", "PUBLICO EN GENERAL", "S01")

fun faltasDeReceptor(r: ReceptorEscrito): Map<String, String> = buildMap {
    if (!rfcValido(r.rfc)) put("rfc", "El RFC lleva 12 o 13 caracteres, con homoclave.")
    if (r.nombre.trim().length < 3) put("nombre", "Escribe el nombre o razón social, como en la constancia fiscal.")
}

internal fun cuerpoDeTimbrado(ordenId: String, r: ReceptorEscrito): JSONObject = JSONObject()
    .put("orderId", ordenId)
    .put("receptorRfc", r.rfc.trim().uppercase())
    .put("receptorNombre", r.nombre.trim())
    .put("receptorUsoCfdi", r.uso)

/** Qué se le dice a quien facturó. `yaEstaban` son los comprobantes que ya se veían: el API devuelve el mismo si la orden ya tenía uno. */
fun avisoDeTimbrado(c: Comprobante, yaEstaban: Set<String>): String = when {
    c.id in yaEstaban -> "Esa orden ya tenía la factura ${c.nombre}."
    c.sinValidez -> "Factura ${c.nombre} de prueba, sin validez fiscal."
    else -> "Factura ${c.nombre} timbrada."
}

/** El motivo en español cuando no se pudo timbrar; `null` si el error se explica solo (sin señal, sesión vencida). */
internal fun motivoDeTimbrado(codigo: Int, mensaje: String): String? = when {
    codigo == 403 && mensaje.contains("muestra", ignoreCase = true) -> "Las compras de muestra no se facturan."
    codigo == 404 -> "Esa orden no se puede facturar: no está pagada o es de otra organización."
    codigo == 400 && mensaje.contains("fiscal profile", ignoreCase = true) -> "Primero guarda los datos fiscales."
    codigo >= 500 -> "No se pudo timbrar. Revisa el RFC y el nombre, e inténtalo de nuevo."
    else -> null
}

class FacturacionApi(private val api: ApiClient) {
    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    suspend fun perfil(org: String): PerfilFiscal? = parsePerfilFiscal(api.get("billing/${enc(org)}/fiscal-profile"))

    suspend fun comprobantes(org: String): List<Comprobante> = parseComprobantes(api.get("billing/${enc(org)}/cfdi"))

    suspend fun guardar(org: String, datos: DatosFiscalesEscritos) {
        api.post("billing/${enc(org)}/fiscal-profile", cuerpoDeDatosFiscales(datos))
    }

    /** Órdenes pagadas que coinciden con lo escrito, las más nuevas primero. */
    suspend fun ordenesPagadas(org: String, texto: String): List<OrdenAdmin> {
        val filtro = FiltroOrdenes(texto = texto, estado = "COMPLETED")
        val pagina = parsePaginaOrdenes(api.get(rutaOrdenes(filtro, null, 30) + "&organizationId=${enc(org)}"))
        return aplicarFiltrosLocales(pagina.ordenes, filtro, pagina.aplicados)
    }

    suspend fun timbrar(org: String, ordenId: String, receptor: ReceptorEscrito): Comprobante {
        val raw = try {
            api.post("billing/${enc(org)}/cfdi/stamp", cuerpoDeTimbrado(ordenId, receptor))
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            val motivo = motivoDeTimbrado(e.code, e.message) ?: throw e
            throw ApiException(400, motivo)
        }
        return parseComprobante(JSONObject(raw)) ?: throw ApiException(400, "No llegó la factura. Revisa la lista antes de intentarlo de nuevo.")
    }
}
