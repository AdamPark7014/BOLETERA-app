package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

/*
 * Comisiones e IVA: qué se cobra de más sobre el boleto, a quién y de dónde sale cada valor. Gemelo de `Cobros.swift` de iPhone y de
 * `dinero/_ticket/charges.ts` del panel. El cálculo vive en el API (`pricing/charge-rules/preview`, el mismo del pago): aquí solo se
 * lee, se arma el borrador y se escribe.
 *  - GET pricing/charge-rules                       el valor vigente de cada concepto y las reglas guardadas
 *  - POST pricing/charge-rules · PATCH · DELETE/:id  crear, cambiar y volver a lo heredado (ADMIN y SUPER_ADMIN)
 *  - GET/PATCH pricing/rates                         IVA de los cargos
 *  - GET/PATCH organization/:id                      comisión de la organización y de la reventa (las tasas, solo la plataforma)
 */

/** Administración cambia los cobros. Finanzas solo los consulta. */
fun puedeCambiarCobros(rol: String?): Boolean = rol?.trim()?.uppercase() in setOf("ADMIN", "SUPER_ADMIN")

/** Quien los cambia siempre los ve, aunque un servidor anterior no mande el módulo. */
fun puedeVerCobros(rol: String?): Boolean = puedeCambiarCobros(rol) || "admin.comisiones" in modulosDe(rol)

/** Los porcentajes de comisión los fija la plataforma: al resto el API le contesta 403. */
fun puedeCambiarComisiones(rol: String?): Boolean = rol?.trim()?.uppercase() == "SUPER_ADMIN"

data class EscalonDeCobro(val hasta: Double?, val porcentaje: Double, val fijo: Double)

data class ReglaDeCobro(
    val origen: String,
    /** De 0 a 1, como lo guarda el API. */
    val porcentaje: Double,
    val fijo: Double,
    val minimo: Double?,
    val maximo: Double?,
    val escalones: List<EscalonDeCobro>,
    val porOrden: Boolean,
    /** BUYER, PROMOTER o VENUE. */
    val paga: String,
    val loAbsorbeElPromotor: Boolean,
    val beneficiario: String,
    val iva: Double,
    val seDevuelve: Boolean,
    val opcional: Boolean,
) {
    val sinCargo: Boolean get() = escalones.isEmpty() && porcentaje <= 0 && fijo <= 0
}

data class ConceptoDeCobro(val clave: String, val nombre: String, val vigente: ReglaDeCobro?, val enTaquilla: ReglaDeCobro?) {
    /** El impuesto municipal se pone en cada evento, no aquí. */
    val soloPorEvento: Boolean get() = clave == "MUNICIPAL_TAX_INFO"
}

data class ReglaGuardada(
    val id: String,
    val concepto: String,
    /** PLATFORM, ORGANIZATION, EVENT u OFFER. */
    val nivel: String,
    val canal: String?,
    val formaDePago: String?,
    val encendida: Boolean,
    val regla: ReglaDeCobro,
)

data class ConceptosLeidos(val conceptos: List<ConceptoDeCobro>, val reglas: List<ReglaGuardada>)

data class GrupoDeCobros(val titulo: String, val claves: List<String>)

val GRUPOS_DE_COBROS = listOf(
    GrupoDeCobros("Al comprador", listOf("SERVICE_FEE", "ORDER_FEE", "PAYMENT_METHOD_FEE", "FACILITY_FEE", "DELIVERY_FEE", "ADDON_FEE")),
    GrupoDeCobros("Reventa", listOf("RESALE_BUYER_FEE", "RESALE_SELLER_FEE")),
    GrupoDeCobros("Al promotor", listOf("PROMOTER_COMMISSION", "COURTESY_FEE", "CHARGEBACK_FEE", "MUNICIPAL_TAX_INFO")),
)

/** (clave del API, cómo se dice). */
val CANALES_DE_COBRO = listOf("WEB" to "Web", "MOBILE" to "App", "TAQUILLA" to "Taquilla")
val PAGOS_DE_COBRO = listOf("CARD" to "Tarjeta", "OXXO" to "OXXO", "SPEI" to "SPEI")

private val NOMBRE_DE_PAGO = mapOf(
    "CARD" to "Tarjeta", "OXXO" to "OXXO", "SPEI" to "SPEI", "BANK_TRANSFER" to "Transferencia", "CASH" to "Efectivo",
    "PAYPAL" to "PayPal", "APPLE_PAY" to "Apple Pay", "GOOGLE_PAY" to "Google Pay", "CLIP" to "Terminal",
)

// ───────────────────────── Leer ─────────────────────────

private fun JSONObject.num(k: String): Double? = if (isNull(k)) null else optString(k).toDoubleOrNull()?.takeIf { it.isFinite() }
private fun JSONObject.txtONulo(k: String): String? = if (isNull(k)) null else optString(k).trim().ifEmpty { null }
private fun JSONArray?.objetos(): List<JSONObject> = this?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) } }.orEmpty()

private fun reglaDe(o: JSONObject?): ReglaDeCobro? {
    if (o == null) return null
    return ReglaDeCobro(
        origen = o.txtONulo("source").orEmpty(),
        porcentaje = o.num("percent") ?: 0.0,
        fijo = o.num("fixedAmount") ?: 0.0,
        minimo = o.num("minAmount"),
        maximo = o.num("maxAmount"),
        escalones = o.optJSONArray("tiers").objetos().map { EscalonDeCobro(it.num("upTo"), it.num("percent") ?: 0.0, it.num("fixedAmount") ?: 0.0) },
        porOrden = o.optString("perUnit") == "ORDER",
        paga = o.txtONulo("payer") ?: "BUYER",
        loAbsorbeElPromotor = o.optBoolean("absorbedByPromoter", false),
        beneficiario = o.txtONulo("beneficiary") ?: "PLATFORM",
        iva = o.num("vatRate") ?: 0.0,
        seDevuelve = o.optBoolean("refundable", true),
        opcional = o.optBoolean("optional", false),
    )
}

fun parseConceptosDeCobro(raw: String): ConceptosLeidos {
    val o = JSONObject(raw)
    return ConceptosLeidos(
        conceptos = o.optJSONArray("concepts").objetos().map {
            ConceptoDeCobro(it.optString("concept"), it.txtONulo("label") ?: "Cargo", reglaDe(it.optJSONObject("effective")), reglaDe(it.optJSONObject("taquilla")))
        },
        reglas = o.optJSONArray("rules").objetos().mapNotNull { r ->
            val id = r.txtONulo("id") ?: return@mapNotNull null
            ReglaGuardada(
                id = id,
                concepto = r.optString("concept"),
                nivel = r.optString("scope"),
                canal = r.txtONulo("channel"),
                formaDePago = r.txtONulo("paymentMethod"),
                encendida = r.optBoolean("enabled", true),
                regla = reglaDe(r)!!,
            )
        },
    )
}

// ───────────────────────── Decir ─────────────────────────

/** 0.1 → «10 %», 0.029 → «2.9 %». */
fun porcentajeDeTasa(tasa: Double): String = puntosDe(tasa) + " %"

private fun puntosDe(tasa: Double): String = numeroLimpio(Math.round(tasa * 10_000) / 100.0)

private fun numeroLimpio(n: Double): String = if (n == Math.rint(n)) n.toLong().toString() else n.toString()

/** «10 % · mín $15 · máx $250», «$150 por orden», «3 escalones», «Sin cargo». */
fun valorDeRegla(r: ReglaDeCobro?): String {
    if (r == null || r.sinCargo) return "Sin cargo"
    if (r.escalones.isNotEmpty()) return if (r.escalones.size == 1) "1 escalón" else "${r.escalones.size} escalones"
    val partes = listOfNotNull(
        r.porcentaje.takeIf { it > 0 }?.let { porcentajeDeTasa(it) },
        r.fijo.takeIf { it > 0 }?.let { Dinero.pesosAuto(it) },
    )
    val valor = partes.joinToString(" + ") + if (r.porOrden) " por orden" else ""
    val topes = listOfNotNull(
        r.minimo?.takeIf { it > 0 }?.let { "mín " + Dinero.pesosAuto(it) },
        r.maximo?.takeIf { it > 0 }?.let { "máx " + Dinero.pesosAuto(it) },
    )
    return (listOf(valor) + topes).joinToString(" · ")
}

fun quienPaga(concepto: ConceptoDeCobro): String {
    val r = concepto.vigente
    return when {
        concepto.clave == "RESALE_SELLER_FEE" -> "Paga quien revende"
        r == null || r.paga == "BUYER" && !r.loAbsorbeElPromotor -> if (r?.opcional == true) "Paga el comprador, si lo elige" else "Paga el comprador"
        r.loAbsorbeElPromotor -> "Lo absorbe el promotor"
        r.paga == "VENUE" -> "Paga el recinto"
        else -> "Paga el promotor"
    }
}

/** Lo que cambia en taquilla o con una forma de pago: «Taquilla: 5 %», «OXXO: $12». La de la organización le gana a la de plataforma. */
fun excepcionesDe(concepto: ConceptoDeCobro, reglas: List<ReglaGuardada>): List<String> {
    val taquilla = concepto.enTaquilla
        ?.takeIf { concepto.clave == "SERVICE_FEE" && valorDeRegla(it) != valorDeRegla(concepto.vigente) }
        ?.let { "Taquilla: " + valorDeRegla(it) }
    val porPago = reglas
        .filter { it.concepto == concepto.clave && it.encendida && it.formaDePago != null && it.nivel in setOf("ORGANIZATION", "PLATFORM") }
        .sortedBy { if (it.nivel == "ORGANIZATION") 0 else 1 }
        .distinctBy { it.formaDePago }
        .map { (NOMBRE_DE_PAGO[it.formaDePago] ?: it.formaDePago.orEmpty()) + ": " + valorDeRegla(it.regla) }
    return listOfNotNull(taquilla) + porPago
}

// ───────────────────────── Simulador ─────────────────────────

data class LineaDeCobro(val concepto: String, val nombre: String, val cantidad: Int, val monto: Double, val iva: Double)

data class SimulacionDeCobro(
    val delComprador: List<LineaDeCobro>,
    val iva: Double,
    val total: Double,
    val recibeElPromotor: Double,
    val absorbeElPromotor: Double,
)

fun parseSimulacion(raw: String): SimulacionDeCobro {
    val o = JSONObject(raw)
    val linea = { l: JSONObject ->
        LineaDeCobro(l.optString("concept"), l.txtONulo("label") ?: "Cargo", l.optInt("quantity", 1), l.num("amount") ?: 0.0, l.num("vat") ?: 0.0)
    }
    val delPromotor = o.optJSONArray("promoterLines").objetos().map(linea).filter { it.concepto != "TICKET" }
    return SimulacionDeCobro(
        delComprador = o.optJSONArray("buyerLines").objetos().map(linea),
        iva = o.num("taxes") ?: 0.0,
        total = o.num("total") ?: 0.0,
        recibeElPromotor = (o.num("subtotal") ?: 0.0) - delPromotor.sumOf { it.monto + it.iva },
        absorbeElPromotor = o.num("absorbedByPromoter") ?: 0.0,
    )
}

fun cuerpoDeSimulacion(precio: Double, cantidad: Int, canal: String, pago: String, borrador: JSONObject?): JSONObject = JSONObject()
    .put("price", precio)
    .put("quantity", cantidad)
    .put("channel", canal)
    .put("paymentMethod", pago)
    .put("draft", borrador ?: JSONObject.NULL)

// ───────────────────────── Cambiar un concepto ─────────────────────────

enum class FormaDeCobro(val etiqueta: String) { PORCENTAJE("%"), FIJO("Fijo"), MIXTO("% + fijo"), ESCALONES("Escalones") }

data class EscalonEscrito(val hasta: String, val porcentaje: String, val fijo: String)

data class BorradorDeCobro(
    /** Solo la plataforma puede cambiar la regla de todos. */
    val enTodaLaPlataforma: Boolean = false,
    /** `null` = todos los canales. */
    val canal: String? = null,
    val forma: FormaDeCobro,
    val porcentaje: String,
    val fijo: String,
    val minimo: String,
    val maximo: String,
    val escalones: List<EscalonEscrito>,
    val loAbsorbeElPromotor: Boolean,
    val iva: String,
    val seDevuelve: Boolean,
    val opcional: Boolean,
)

fun borradorDeCobro(r: ReglaDeCobro?): BorradorDeCobro = BorradorDeCobro(
    forma = when {
        r == null -> FormaDeCobro.PORCENTAJE
        r.escalones.isNotEmpty() -> FormaDeCobro.ESCALONES
        r.porcentaje > 0 && r.fijo > 0 -> FormaDeCobro.MIXTO
        r.fijo > 0 -> FormaDeCobro.FIJO
        else -> FormaDeCobro.PORCENTAJE
    },
    porcentaje = puntosDe(r?.porcentaje ?: 0.0),
    fijo = numeroLimpio(r?.fijo ?: 0.0),
    minimo = r?.minimo?.let(::numeroLimpio).orEmpty(),
    maximo = r?.maximo?.let(::numeroLimpio).orEmpty(),
    escalones = r?.escalones.orEmpty().map { EscalonEscrito(it.hasta?.let(::numeroLimpio).orEmpty(), puntosDe(it.porcentaje), numeroLimpio(it.fijo)) },
    loAbsorbeElPromotor = r?.loAbsorbeElPromotor ?: false,
    iva = puntosDe(r?.iva ?: 0.16),
    seDevuelve = r?.seDevuelve ?: true,
    opcional = r?.opcional ?: false,
)

/** Solo dígitos y un punto; la coma del teclado cuenta como punto. */
fun soloNumero(texto: String): String {
    val limpio = texto.replace(',', '.').filter { it.isDigit() || it == '.' }
    val punto = limpio.indexOf('.')
    return if (punto < 0) limpio else limpio.substring(0, punto + 1) + limpio.substring(punto + 1).replace(".", "")
}

private const val MONTO_MAXIMO = 1_000_000.0

private fun faltaDePorcentaje(texto: String): String? =
    if ((texto.toDoubleOrNull() ?: -1.0) in 0.0..100.0) null else "Entre 0 y 100."

private fun faltaDeMonto(texto: String, opcional: Boolean = false): String? = when {
    texto.isBlank() && opcional -> null
    (texto.toDoubleOrNull() ?: -1.0) in 0.0..MONTO_MAXIMO -> null
    else -> "Escribe un monto."
}

/** Qué le falta al borrador, por campo («porcentaje», «fijo», «minimo», «maximo», «iva», «escalones»); vacío = se puede guardar. */
fun faltasDeCobro(b: BorradorDeCobro): Map<String, String> = buildMap {
    faltaDePorcentaje(b.iva)?.let { put("iva", it) }
    if (b.forma == FormaDeCobro.ESCALONES) {
        val topes = b.escalones.map { it.hasta.toDoubleOrNull() }
        when {
            b.escalones.isEmpty() -> put("escalones", "Agrega al menos un escalón.")
            b.escalones.any { faltaDePorcentaje(it.porcentaje) != null || faltaDeMonto(it.fijo) != null || faltaDeMonto(it.hasta, opcional = true) != null } ->
                put("escalones", "Revisa los números de cada escalón.")
            topes.dropLast(1).any { it == null } || topes.filterNotNull().zipWithNext().any { (a, z) -> z <= a } ->
                put("escalones", "Ordena los escalones de menor a mayor; solo el último va sin tope.")
        }
        return@buildMap
    }
    if (b.forma != FormaDeCobro.FIJO) faltaDePorcentaje(b.porcentaje)?.let { put("porcentaje", it) }
    if (b.forma != FormaDeCobro.PORCENTAJE) faltaDeMonto(b.fijo)?.let { put("fijo", it) }
    faltaDeMonto(b.minimo, opcional = true)?.let { put("minimo", it) }
    faltaDeMonto(b.maximo, opcional = true)?.let { put("maximo", it) }
    val min = b.minimo.toDoubleOrNull()
    val max = b.maximo.toDoubleOrNull()
    if (min != null && max != null && min > max) put("maximo", "No puede ser menor que el mínimo.")
}

private fun tasaDe(texto: String): Double = Math.round((texto.toDoubleOrNull() ?: 0.0) * 100) / 10_000.0

fun cuerpoDeCobro(concepto: ConceptoDeCobro, b: BorradorDeCobro): JSONObject {
    val base = concepto.vigente
    val porEscalones = b.forma == FormaDeCobro.ESCALONES
    val usaPorcentaje = b.forma == FormaDeCobro.PORCENTAJE || b.forma == FormaDeCobro.MIXTO
    val usaFijo = b.forma == FormaDeCobro.FIJO || b.forma == FormaDeCobro.MIXTO
    val opcional = { t: String -> if (porEscalones) JSONObject.NULL else t.toDoubleOrNull() ?: JSONObject.NULL }
    return JSONObject()
        .put("concept", concepto.clave)
        .put("scope", if (b.enTodaLaPlataforma) "PLATFORM" else "ORGANIZATION")
        .put("channel", b.canal ?: JSONObject.NULL)
        .put("percent", if (usaPorcentaje) tasaDe(b.porcentaje) else 0.0)
        .put("fixedAmount", if (usaFijo) b.fijo.toDoubleOrNull() ?: 0.0 else 0.0)
        .put("minAmount", opcional(b.minimo))
        .put("maxAmount", opcional(b.maximo))
        .put(
            "tiers",
            if (!porEscalones) JSONObject.NULL else JSONArray().apply {
                b.escalones.forEach { e ->
                    put(
                        JSONObject()
                            .put("upTo", e.hasta.toDoubleOrNull() ?: JSONObject.NULL)
                            .put("percent", tasaDe(e.porcentaje))
                            .put("fixedAmount", e.fijo.toDoubleOrNull() ?: 0.0),
                    )
                }
            },
        )
        .put("perUnit", if (base?.porOrden == true) "ORDER" else "TICKET")
        // El API dice que paga el promotor cuando absorbe un cargo del comprador: al guardar vuelve a ser del comprador, o dejar de
        // absorberlo no lo regresaría.
        .put("payer", if (base == null || base.loAbsorbeElPromotor) "BUYER" else base.paga)
        .put("beneficiary", base?.beneficiario ?: "PLATFORM")
        .put("absorbedByPromoter", b.loAbsorbeElPromotor)
        .put("vatRate", tasaDe(b.iva))
        .put("refundable", b.seDevuelve)
        .put("optional", b.opcional)
}

/** ¿Es un cargo del comprador (aunque hoy lo absorba el promotor)? Solo esos se pueden absorber o volver opcionales. */
fun esDelComprador(concepto: ConceptoDeCobro): Boolean =
    concepto.vigente?.let { it.paga == "BUYER" || it.loAbsorbeElPromotor } ?: true

/** La regla que ya existe en ese nivel y canal: se cambia esa en lugar de crear otra. Las de una forma de pago o de un evento no cuentan. */
fun reglaQueSeCambia(concepto: String, b: BorradorDeCobro, reglas: List<ReglaGuardada>): ReglaGuardada? = reglas.firstOrNull {
    it.concepto == concepto && it.encendida && it.formaDePago == null && it.canal == b.canal &&
        it.nivel == if (b.enTodaLaPlataforma) "PLATFORM" else "ORGANIZATION"
}

// ───────────────────────── Tasas ─────────────────────────

data class TasasLeidas(
    val iva: Double,
    /** `null` si la organización no se pudo leer: esas filas no se enseñan. */
    val comision: Double?,
    val comisionDeReventa: Double?,
    val permiteReventa: Boolean?,
)

fun parseIvaDeCargos(raw: String): Double =
    JSONObject(raw).num("taxRate") ?: throw IllegalStateException("La respuesta no trae el IVA")

fun tasasCon(iva: Double, organizacion: String?): TasasLeidas {
    val o = organizacion?.let(::JSONObject)
    return TasasLeidas(
        iva = iva,
        comision = o?.let { it.num("commissionRate") ?: 0.0 },
        comisionDeReventa = o?.let { it.num("resaleCommission") ?: 0.08 },
        permiteReventa = o?.optBoolean("allowResale", true),
    )
}

data class TasasEscritas(val iva: String, val comision: String, val comisionDeReventa: String, val permiteReventa: Boolean)

fun tasasParaEditar(t: TasasLeidas) = TasasEscritas(
    puntosDe(t.iva), puntosDe(t.comision ?: 0.0), puntosDe(t.comisionDeReventa ?: 0.0), t.permiteReventa ?: true,
)

fun faltasDeTasas(e: TasasEscritas): Map<String, String> = buildMap {
    faltaDePorcentaje(e.iva)?.let { put("iva", it) }
    faltaDePorcentaje(e.comision)?.let { put("comision", it) }
    faltaDePorcentaje(e.comisionDeReventa)?.let { put("reventa", it) }
}

/** El IVA, si cambió. */
fun cuerpoDeIva(antes: TasasLeidas, e: TasasEscritas): JSONObject? =
    if (e.iva == tasasParaEditar(antes).iva) null else JSONObject().put("taxRate", tasaDe(e.iva))

/** Lo que cambió de la organización; las comisiones solo van si quien guarda puede cambiarlas. */
fun cuerpoDeComisiones(antes: TasasLeidas, e: TasasEscritas, cambiaComisiones: Boolean): JSONObject? {
    val a = tasasParaEditar(antes)
    val o = JSONObject()
    if (cambiaComisiones && e.comision != a.comision) o.put("commissionRate", tasaDe(e.comision))
    if (cambiaComisiones && e.comisionDeReventa != a.comisionDeReventa) o.put("resaleCommission", tasaDe(e.comisionDeReventa))
    if (e.permiteReventa != a.permiteReventa) o.put("allowResale", e.permiteReventa)
    return o.takeIf { it.length() > 0 }
}
