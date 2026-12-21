package mx.boletera.mobile.data

import org.json.JSONObject

// Cambio de boletos en la taquilla (paridad con «Cambio de boletos» de la taquilla web, `POST taquilla/exchange`):
// se anula la venta del turno y se emite una nueva, de otra zona o de otra cantidad. Lo que el cliente pone o recibe de
// diferencia (`delta`) se cobra o se devuelve en efectivo. Todo es lógica pura: la pantalla solo la dibuja y el servidor
// decide (PIN del gerente, mismo cajero, mismo turno, solo ventas de taquilla).

/**
 * Cuerpo del cambio. `ofertaNuevaId` null = la misma zona de la venta (el servidor toma la de la orden anterior).
 * La diferencia siempre es en efectivo, igual que en la taquilla web.
 */
internal fun cuerpoDeCambio(
    orderId: String,
    sessionId: String,
    terminalId: String,
    ofertaNuevaId: String?,
    cantidad: Int,
    pin: String,
): JSONObject {
    val c = JSONObject()
        .put("orderId", orderId)
        .put("sessionId", sessionId)
        .put("terminalId", terminalId)
        .put("paymentMethod", "CASH")
        .put("managerPin", pin)
    if (!ofertaNuevaId.isNullOrBlank()) c.put("newOfferId", ofertaNuevaId)
    if (cantidad > 0) c.put("quantity", cantidad)
    return c
}

/** Lo que dejó el servidor: la orden nueva (la que vale en la puerta) y cuánto se cobra o se devuelve. */
data class ResultadoDeCambio(
    val orderId: String,
    val folioNuevo: String,
    val totalNuevo: Double,
    val totalAnterior: Double,
    /** Positivo: el cliente paga la diferencia. Negativo: se le devuelve. Cero: sin diferencia. */
    val diferencia: Double,
    val enlace: String? = null,
)

/** `delta` es lo que manda el servidor; si faltara, se calcula con los dos totales. Null si la respuesta no trae la orden nueva. */
internal fun parseCambio(raw: String): ResultadoDeCambio? {
    val o = JSONObject(raw)
    val orderId = o.optStringOrNull("orderId") ?: return null
    val nuevo = o.optNumeroOrNull("total") ?: return null
    val anterior = o.optNumeroOrNull("previousTotal") ?: 0.0
    val delta = o.optNumeroOrNull("delta") ?: (nuevo - anterior)
    return ResultadoDeCambio(
        orderId = orderId,
        folioNuevo = o.optStringOrNull("publicId") ?: orderId,
        totalNuevo = redondear2(nuevo),
        totalAnterior = redondear2(anterior),
        diferencia = redondear2(delta),
        enlace = enlaceValido(o.optStringOrNull("shareUrl")),
    )
}

enum class SentidoDeDiferencia { COBRAR, DEVOLVER, IGUAL }

fun sentidoDeDiferencia(diferencia: Double): SentidoDeDiferencia = when {
    diferencia > 0.004 -> SentidoDeDiferencia.COBRAR
    diferencia < -0.004 -> SentidoDeDiferencia.DEVOLVER
    else -> SentidoDeDiferencia.IGUAL
}

/** «COBRA», «DEVUELVE» o «SIN DIFERENCIA»: lo primero que se lee al terminar el cambio. */
fun etiquetaDeDiferencia(diferencia: Double): String = when (sentidoDeDiferencia(diferencia)) {
    SentidoDeDiferencia.COBRAR -> "Cobra al cliente"
    SentidoDeDiferencia.DEVOLVER -> "Devuelve al cliente"
    SentidoDeDiferencia.IGUAL -> "Sin diferencia"
}

/** El cambio se manda con el PIN del gerente (4 dígitos o más) y al menos un boleto. */
fun puedeCambiar(pin: String, cantidad: Int): Boolean = pin.length >= 4 && cantidad >= 1

/** La función de la venta entre las que la caja tiene cargadas (el nombre es lo único que trae la venta del corte). */
fun funcionDeLaVenta(funciones: List<PosFuncion>, titulo: String): PosFuncion? {
    val buscado = titulo.trim()
    if (buscado.isEmpty()) return null
    return funciones.firstOrNull { it.titulo.trim().equals(buscado, ignoreCase = true) }
}

/** Zonas a las que se puede cambiar: las que todavía tienen lugares. */
fun zonasParaCambio(funcion: PosFuncion?): List<PosOferta> = funcion?.ofertas?.filter { !it.agotada }.orEmpty()

/** Tope de boletos del cambio: los libres de la zona elegida, o 99 si es la misma zona o no se sabe. */
fun maximoParaCambio(zona: PosOferta?): Int = (zona?.libres ?: 99).coerceIn(1, 99)

/**
 * El servidor contesta en inglés a lo que no deja cambiar. Se dice en palabras de ventanilla; null si no es una de esas
 * respuestas (entonces se usa el aviso común).
 */
fun mensajeDeFallaDeCambio(codigo: Int, mensaje: String): String? {
    val m = mensaje.lowercase()
    return when {
        "another cashier" in m -> "Esta venta es de otro cajero. Solo quien la cobró puede cambiarla."
        "current shift" in m -> "Solo se pueden cambiar ventas de este turno."
        "only taquilla" in m -> "Solo se cambian ventas hechas en taquilla."
        "cannot void" in m || "completed order required" in m || "ya se anuló" in m ->
            "Esta venta ya no se puede cambiar: ya está anulada, cambiada o reembolsada."
        "offer required" in m -> "Elige la zona del cambio."
        "active session" in m -> "Abre tu turno para hacer el cambio."
        codigo == 403 && "pin" in m -> mensaje
        else -> null
    }
}
