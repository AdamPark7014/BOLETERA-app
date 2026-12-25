package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.TimeZone

/*
 * Mis compras: lo que `GET orders/mine` dice de cada orden, convertido a lo que una persona necesita saber (qué pasó con
 * mi dinero, qué falta y qué puedo hacer). Las reglas son un espejo de `apps/web/lib/refund-policy.ts`: NINGUNA pantalla
 * escribe un plazo por su cuenta, sale del par de días que manda el API para la organización.
 */

/** Cómo está una compra, en palabras de quien compró. */
enum class EstadoDeCompra {
    Pagada,
    PorPagar,
    /** Quedó por pagar y se acabó el tiempo del apartado: los lugares ya se liberaron. */
    Vencida,
    Fallida,
    Cancelada,
    ReembolsoEnCurso,
    Reembolsada,
}

data class EventoDeCompra(
    val id: String,
    val titulo: String,
    val slug: String?,
    val inicio: String?,
    val estado: String?,
    val motivoDeCancelacion: String?,
    val recinto: String?,
    val ciudad: String?,
    /** `event.timezone` (IANA) si el API la manda; null = Ciudad de México. */
    val timezone: String? = null,
) {
    val cancelado: Boolean get() = estado.equals("CANCELLED", ignoreCase = true)
}

data class ReembolsoDeCompra(
    val id: String,
    val monto: Double,
    /** PENDING, COMPLETED, FAILED o DISPUTED. */
    val estado: String,
    val motivo: String?,
    val solicitadoEn: String?,
    val procesadoEn: String?,
    /** Siempre enmascarada por el API («••••••••••••1234»). */
    val clabe: String?,
    val titular: String?,
) {
    val yaDioSuCuenta: Boolean get() = !clabe.isNullOrBlank()
}

data class Compra(
    val folio: String,
    val estadoCrudo: String,
    val estado: EstadoDeCompra,
    val total: Double,
    val moneda: String,
    val metodo: String?,
    val creadaEn: String?,
    val venceEn: String?,
    val boletos: Int,
    val evento: EventoDeCompra?,
    val reembolsos: List<ReembolsoDeCompra>,
    val diasDeLiquidacion: Int,
    val diasDeBanco: Int,
    /** Cancelada con el dinero ya devuelto; al comprador no se le dice quién. */
    val devolucion: Devolucion? = null,
) {
    /** Se puede pedir factura solo de lo ya pagado (el API rechaza el resto). */
    val sePuedeFacturar: Boolean get() = estado == EstadoDeCompra.Pagada

    /** Reintentar el pago existe solo para tarjeta: SPEI y OXXO se pagan con su referencia. */
    val sePuedeReintentarElPago: Boolean
        get() = (estadoCrudo == "FAILED" || estadoCrudo == "PENDING") && pagaConTarjeta(metodo)

    /** El reembolso que sigue esperando que la persona diga a qué cuenta devolverlo. */
    val reembolsoQuePideCuenta: ReembolsoDeCompra?
        get() = if (necesitaCuentaBancaria(metodo)) {
            reembolsos.firstOrNull { it.estado.equals("PENDING", ignoreCase = true) && !it.yaDioSuCuenta }
        } else null
}

fun pagaConTarjeta(metodo: String?): Boolean = when (metodo?.uppercase()) {
    "CARD", "CLIP", "APPLE_PAY", "GOOGLE_PAY", null -> true
    else -> false
}

/** Las compras en efectivo (OXXO…) no tienen tarjeta a la que volver: el reembolso pide una cuenta (CLABE). */
fun necesitaCuentaBancaria(metodo: String?): Boolean = when (metodo?.uppercase()) {
    "OXXO", "CASH", "LOCAL_PAYMENT" -> true
    else -> false
}

fun parseCompras(raw: String): List<Compra> {
    val arr = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
    return (0 until arr.length()).mapNotNull { parseCompra(arr.optJSONObject(it)) }
}

fun parseCompra(o: JSONObject?): Compra? {
    o ?: return null
    val folio = o.optString("publicId").takeIf { it.isNotBlank() } ?: return null
    val crudo = o.optString("status", "PENDING").uppercase()
    val reembolsos = o.optJSONArray("refunds")?.let { a ->
        (0 until a.length()).mapNotNull { parseReembolso(a.optJSONObject(it)) }
    }.orEmpty()
    val ev = o.optJSONObject("event")?.let { e ->
        EventoDeCompra(
            id = e.optString("id"),
            titulo = e.optString("title"),
            slug = e.optStringOrNull("slug"),
            inicio = e.optStringOrNull("startsAt"),
            estado = e.optStringOrNull("status"),
            motivoDeCancelacion = e.optStringOrNull("cancellationReason"),
            recinto = e.optJSONObject("venue")?.optStringOrNull("name"),
            ciudad = e.optJSONObject("venue")?.optStringOrNull("city"),
            timezone = e.optStringOrNull("timezone") ?: e.optJSONObject("venue")?.optStringOrNull("timezone"),
        )
    }
    val boletos = o.optJSONArray("items")?.let { a ->
        (0 until a.length()).sumOf { a.optJSONObject(it)?.optInt("quantity", 0) ?: 0 }
    } ?: 0
    return Compra(
        folio = folio,
        estadoCrudo = crudo,
        estado = estadoDeCompra(crudo, reembolsos),
        // El API manda los importes como texto decimal.
        total = o.optString("totalAmount", "0").toDoubleOrNull() ?: 0.0,
        moneda = o.optString("currency", "MXN").ifBlank { "MXN" },
        metodo = o.optStringOrNull("paymentMethod"),
        creadaEn = o.optStringOrNull("createdAt"),
        venceEn = o.optStringOrNull("expiresAt"),
        boletos = boletos,
        evento = ev,
        reembolsos = reembolsos,
        diasDeLiquidacion = o.optInt("settlementBusinessDays", 5).coerceIn(1, 90),
        diasDeBanco = o.optInt("bankBusinessDays", 10).coerceIn(1, 90),
        devolucion = parseDevolucion(o.optJSONObject("devolucion")),
    )
}

private fun parseReembolso(o: JSONObject?): ReembolsoDeCompra? {
    o ?: return null
    return ReembolsoDeCompra(
        id = o.optString("id").takeIf { it.isNotBlank() } ?: return null,
        monto = o.optString("amount", "0").toDoubleOrNull() ?: 0.0,
        estado = o.optString("status", "PENDING").uppercase(),
        motivo = o.optStringOrNull("reason"),
        solicitadoEn = o.optStringOrNull("requestedAt"),
        procesadoEn = o.optStringOrNull("processedAt"),
        clabe = o.optStringOrNull("payoutClabe"),
        titular = o.optStringOrNull("payoutAccountHolder"),
    )
}

fun estadoDeCompra(crudo: String, reembolsos: List<ReembolsoDeCompra>): EstadoDeCompra = when (crudo) {
    "COMPLETED" -> EstadoDeCompra.Pagada
    "PENDING" -> EstadoDeCompra.PorPagar
    "FAILED" -> EstadoDeCompra.Fallida
    "CANCELLED" -> EstadoDeCompra.Cancelada
    "REFUNDED" -> EstadoDeCompra.Reembolsada
    // Parcial o con el dinero recibido fuera de tiempo: si todo lo devuelto ya salió, es reembolsada; si no, en curso.
    "PENDING_REFUND", "PARTIALLY_REFUNDED" ->
        if (reembolsos.isNotEmpty() && reembolsos.all { it.estado == "COMPLETED" }) EstadoDeCompra.Reembolsada
        else EstadoDeCompra.ReembolsoEnCurso
    else -> EstadoDeCompra.PorPagar
}

/** Una línea que dice cómo va la compra. */
fun titularDeEstado(e: EstadoDeCompra): String = when (e) {
    EstadoDeCompra.Pagada -> "Pagada"
    EstadoDeCompra.PorPagar -> "Por pagar"
    EstadoDeCompra.Vencida -> "Venció sin pagarse"
    EstadoDeCompra.Fallida -> "Pago rechazado"
    EstadoDeCompra.Cancelada -> "Cancelada"
    EstadoDeCompra.ReembolsoEnCurso -> "Reembolso en camino"
    EstadoDeCompra.Reembolsada -> "Reembolsada"
}

/** Por qué medio vuelve el dinero (copy de la web, sin cambios de sentido). */
fun medioDeReembolso(metodo: String?): String = when (metodo?.uppercase()) {
    "CARD", "CLIP" -> "la misma tarjeta con la que pagaste"
    "APPLE_PAY" -> "la tarjeta que usaste en Apple Pay"
    "GOOGLE_PAY" -> "la tarjeta que usaste en Google Pay"
    "PAYPAL" -> "tu cuenta de PayPal"
    "SPEI", "BANK_TRANSFER" -> "transferencia SPEI a la cuenta desde la que pagaste"
    "OXXO", "CASH", "LOCAL_PAYMENT" -> "transferencia SPEI a la cuenta bancaria que nos indiques"
    else -> "el mismo medio con el que pagaste"
}

/** Qué se le dice en cada estado del reembolso: qué falta, quién lo hace y cuándo (nunca solo «pendiente»). */
data class TextoDeReembolso(val titular: String, val detalle: String, val alerta: Boolean, val listo: Boolean)

fun textoDeReembolso(estado: String, medio: String, enviadoA: String, visibleEn: String): TextoDeReembolso =
    when (estado.uppercase()) {
        "COMPLETED" -> TextoDeReembolso(
            "Reembolso enviado a tu banco",
            "Ya salió de nuestras manos por $medio. Tu banco lo abona a más tardar el $visibleEn; si ese día no aparece, " +
                "escríbenos con el folio y lo reclamamos nosotros.",
            alerta = false,
            listo = true,
        )
        "FAILED" -> TextoDeReembolso(
            "El envío del reembolso falló",
            "El banco rechazó el movimiento. No perdiste el dinero: la devolución sigue a tu nombre y la reintentamos. " +
                "Te avisamos por correo en cuanto salga.",
            alerta = true,
            listo = false,
        )
        "DISPUTED" -> TextoDeReembolso(
            "Reembolso en revisión con el banco",
            "Hay una aclaración abierta sobre este cargo. Mientras se resuelve no podemos enviar el abono; te avisamos en cuanto haya respuesta.",
            alerta = true,
            listo = false,
        )
        else -> TextoDeReembolso(
            "Reembolso aprobado, en camino",
            "Está autorizado y el importe apartado. Sale por $medio a más tardar el $enviadoA y tu banco lo refleja a más " +
                "tardar el $visibleEn. No tienes que hacer nada.",
            alerta = false,
            listo = false,
        )
    }

/** Suma días hábiles saltando fin de semana (no descuenta festivos: por eso todo texto dice «a más tardar el»). */
fun sumarDiasHabiles(desdeMs: Long, dias: Int, zona: TimeZone = TimeZone.getTimeZone("America/Mexico_City")): Long {
    val c = Calendar.getInstance(zona).also { it.timeInMillis = desdeMs }
    var faltan = dias.coerceAtLeast(0)
    while (faltan > 0) {
        c.add(Calendar.DAY_OF_MONTH, 1)
        val d = c.get(Calendar.DAY_OF_WEEK)
        if (d != Calendar.SATURDAY && d != Calendar.SUNDAY) faltan--
    }
    return c.timeInMillis
}

/** CLABE interbancaria: 18 dígitos y el dígito de control (pesos 3-7-1 del Banco de México). */
fun clabeValida(texto: String): Boolean {
    val limpio = texto.filter { !it.isWhitespace() && it != '-' }
    if (limpio.length != 18 || !limpio.all { it.isDigit() }) return false
    val pesos = intArrayOf(3, 7, 1)
    val suma = (0 until 17).sumOf { ((limpio[it] - '0') * pesos[it % 3]) % 10 }
    return (10 - suma % 10) % 10 == limpio[17] - '0'
}

/** RFC de persona física (13) o moral (12), con homoclave. No valida el dígito verificador del SAT. */
fun rfcValido(texto: String): Boolean =
    Regex("^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$").matches(texto.trim().uppercase())

/** Los lugares de una compra sin pagar siguen apartados mientras no llegue `expiresAt`; sin fecha se da por sí. */
fun Compra.sigueApartada(ahora: Long): Boolean {
    val vence = FormatoEquipo.parseInstante(venceEn) ?: return true
    return vence > ahora
}

/** El estado con el reloj en la mano: una compra por pagar cuyo apartado ya pasó es «Vencida», no «Por pagar». */
fun Compra.estadoEn(ahora: Long): EstadoDeCompra =
    if (estado == EstadoDeCompra.PorPagar && !sigueApartada(ahora)) EstadoDeCompra.Vencida else estado

/** Reintentar el pago solo sirve mientras los lugares siguen apartados (el API lo rechaza después). */
fun Compra.puedeReintentarElPago(ahora: Long): Boolean = sePuedeReintentarElPago && sigueApartada(ahora)

/**
 * Lo que sigue vivo (por pagar a tiempo, rechazado con lugares apartados o con reembolso abierto) sube; el resto queda en
 * «Historial». Sin `ahora` no se mira el reloj (solo el estado).
 */
fun esVigente(c: Compra, ahora: Long? = null): Boolean {
    val porPagar = c.estado == EstadoDeCompra.PorPagar || c.estado == EstadoDeCompra.Fallida
    val sinPagar = porPagar && (ahora == null || c.sigueApartada(ahora))
    return sinPagar || c.estado == EstadoDeCompra.ReembolsoEnCurso ||
        c.reembolsos.any { it.estado == "PENDING" || it.estado == "FAILED" || it.estado == "DISPUTED" }
}

/** Resultado de pedir factura (`POST orders/:id/cfdi`). */
data class FacturaPedida(val uuid: String?, val pruebas: Boolean)

fun parseFacturaPedida(raw: String): FacturaPedida {
    val o = runCatching { JSONObject(raw) }.getOrNull() ?: return FacturaPedida(null, false)
    return FacturaPedida(uuid = o.optString("uuid").takeIf { it.isNotBlank() }, pruebas = o.optBoolean("sandbox", false))
}

/**
 * Una compra con los intentos anteriores del mismo evento que quedaron sin pagar. Quien abre el checkout dos o tres veces deja
 * varias órdenes «Por pagar» idénticas; en la lista se ve UNA (la más reciente, que es la que se paga) y las demás debajo.
 */
data class GrupoDeCompras(val principal: Compra, val anteriores: List<Compra>)

private fun Compra.esIntentoSinPagar(): Boolean =
    (estado == EstadoDeCompra.PorPagar || estado == EstadoDeCompra.Fallida) && !evento?.id.isNullOrBlank()

/**
 * Junta los intentos sin pagar del mismo evento (los que siguen apartados por un lado, los ya vencidos por otro: no se mezclan
 * un pago que se puede terminar con uno que ya se liberó). El orden de la lista no cambia: el grupo ocupa el lugar del intento más
 * reciente. Lo demás (pagadas, canceladas, reembolsos) queda una por una.
 */
fun agruparIntentos(lista: List<Compra>, ahora: Long): List<GrupoDeCompras> {
    fun llave(c: Compra) = (c.evento?.id ?: "") to c.sigueApartada(ahora)
    val intentos = lista.filter { it.esIntentoSinPagar() }.groupBy { llave(it) }
    fun instante(c: Compra) = FormatoEquipo.parseInstante(c.creadaEn) ?: Long.MIN_VALUE
    val principales = intentos.filterValues { it.size > 1 }
        .mapValues { (_, v) -> v.maxByOrNull { instante(it) }!! }
    return lista.mapNotNull { c ->
        if (!c.esIntentoSinPagar()) return@mapNotNull GrupoDeCompras(c, emptyList())
        val grupo = intentos[llave(c)].orEmpty()
        val principal = principales[llave(c)]
        when {
            principal == null -> GrupoDeCompras(c, emptyList())
            principal.folio == c.folio -> GrupoDeCompras(c, grupo.filter { it.folio != c.folio }.sortedByDescending { instante(it) })
            else -> null
        }
    }
}
