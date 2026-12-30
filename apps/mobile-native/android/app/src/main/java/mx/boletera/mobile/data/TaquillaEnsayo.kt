package mx.boletera.mobile.data

import org.json.JSONObject

/**
 * 404 de una ruta que no existe (API anterior): no trae `code`. Con `code` es un «no» del servidor de ahora (terminal,
 * función o apartado que no encontró): se enseña y la terminal no se abre.
 */
fun rutaInexistente(e: Throwable): Boolean {
    val api = e as? ApiException ?: return false
    if (api.code != 404) return false
    val cuerpo = runCatching { JSONObject(api.body.orEmpty()) }.getOrNull() ?: return false
    return cuerpo.optString("code").isEmpty() && cuerpo.optString("message").startsWith("Cannot ")
}

// Ensayo del cobro (25-12-2026): con los lugares ya apartados, el total de la hoja sale de `POST taquilla/checkout/ensayo`,
// que arma la orden igual que el cobro (precio del apartado y su tope) sin crear nada. Con tarjeta o mixto el servidor
// además confirma y alarga el apartado ANTES de enseñar la cifra de la terminal; si algo de eso no se confirma, no se cobra.

/**
 * «Efectivo $450.00 · Tarjeta $500.00 · En efectivo ahorra $50.00». Los importes son los del servidor (`methodTotals` y
 * `methodSavings`); aquí no se calcula nada. Null cuando todas las formas cuestan igual.
 */
fun textoPorForma(porForma: Map<String, Double>, ahorros: Map<String, Double>): String? {
    val totales = listOf("CASH" to "Efectivo", "CARD" to "Tarjeta")
        .mapNotNull { (clave, nombre) -> porForma[clave]?.let { "$nombre ${dinero(it)}" } }
    if (totales.isEmpty()) return null
    val ahorro = ahorros["CASH"]?.takeIf { it >= 0.01 }?.let { "En efectivo ahorra ${dinero(it)}" }
    return (totales + listOfNotNull(ahorro)).joinToString(" · ")
}

object EnsayoDeCobro {
    const val RUTA = "taquilla/checkout/ensayo"
    const val NO_SE_PUDO = "No se pudo confirmar el total. No se cobró: vuelve a intentarlo."

    /**
     * El cuerpo del cobro sin efectivo recibido ni clave de venta. El mixto va marcado (`mixed`): sin eso el servidor lo
     * cotizaba como efectivo y luego cobraba como mixto. Con `total` (el que se ve) y el efectivo ya tecleado, el mixto
     * lleva sus dos partes: el servidor dice si suman (`partsMatch`) y cuánto queda en efectivo (`cashDue`).
     */
    internal fun cuerpo(
        terminalId: String,
        sessionId: String,
        cashierId: String?,
        venta: PosVenta,
        holdIds: List<String>,
        total: Double? = null,
        ventasSinRespuesta: List<String> = emptyList(),
    ): JSONObject = cuerpoDeCobro(
        terminalId, sessionId, cashierId, venta, "", recibido = null, cambio = null,
        total = total?.takeIf { venta.conDosPartes(it) }, holdIds = holdIds,
        ventasSinRespuesta = ventasSinRespuesta,
    )
        .also {
            val datos = it.getJSONObject("checkoutData")
            datos.remove("clientSaleId")
            if (venta.metodo == MetodoPago.MIXTO && !venta.cortesia) datos.put("mixed", true)
        }

    /** Mixto de verdad contra `total`: algo en efectivo y algo en tarjeta. */
    private fun PosVenta.conDosPartes(total: Double): Boolean =
        metodo == MetodoPago.MIXTO && !cortesia && (efectivoMixto ?: 0.0) > 0.004 && (efectivoMixto ?: 0.0) < total - 0.004

    /** 429, 5xx o la red: la ruta está y no contestó. Otro «no» del servidor se dice con sus palabras. */
    fun mensaje(e: Throwable): String {
        val api = e as? ApiException
        return if (api == null || api.code == 0 || api.code == 429 || api.code >= 500) {
            NO_SE_PUDO
        } else {
            errorParaPersonal(e, NO_SE_PUDO).mensaje
        }
    }

    /**
     * Por qué no se abre la terminal si el apartado no quedó confirmado (los mismos textos que la caja web). Null = API
     * anterior sin la ruta ([rutaInexistente]): se sigue como antes.
     */
    fun motivoSinApartado(e: Throwable): String? {
        val api = e as? ApiException
        return when {
            rutaInexistente(e) -> null
            api?.code == 404 -> "${errorParaPersonal(api, NO_SE_PUDO).mensaje.trimEnd('.')}. No se cobró."
            api?.errorCode == "HOLD_EXPIRED" -> "El apartado venció. No se cobró: elige los lugares otra vez."
            api?.errorCode == "HOLD_NOT_YOURS" -> "Ese apartado ya no es de esta caja. No se cobró: elige los lugares otra vez."
            api?.errorCode == "HOLD_CONVERTED" -> "Esos lugares ya aparecen vendidos. No se cobró: revisa las últimas ventas."
            api?.errorCode == "SEAT_PAYING" -> "Esos lugares ya se están cobrando. No se cobró: revisa las últimas ventas."
            api?.errorCode == "HOLD_RENEW_LIMIT" ->
                "Ya no queda tiempo para cobrar con terminal. No se cobró: vuelve a la venta y abre «Cobrar» otra vez."
            else -> "No se pudo confirmar el apartado. No se cobró: revisa la conexión y vuelve a cobrar."
        }
    }
}
