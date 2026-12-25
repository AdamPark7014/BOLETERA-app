package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

/*
 * Tipos de comprador (Niño, INAPAM, Estudiante…): un descuento sobre el precio general de la zona.
 * El precio y las reglas las calcula el API; aquí solo se leen, se avisa antes de enviar lo que el
 * servidor va a rechazar y se arma el cuerpo de la cotización y de la orden.
 */

/** Tipo de comprador del evento. `offerIds` vacío = aplica a todas las zonas. */
data class BuyerType(
    val id: String,
    val name: String,
    val discountPercent: Int,
    val offerIds: List<String>,
    val maxPerOrder: Int?,
    val requiresGeneral: Boolean,
    /** Lo que la puerta revisa («Credencial INAPAM vigente»). */
    val doorNote: String?,
) {
    fun appliesTo(offerId: String): Boolean = offerIds.isEmpty() || offerId in offerIds
}

/** Precio final (con cargo e IVA) de un tipo en una zona, como lo anuncia la ficha. */
data class BuyerTypePrice(
    val buyerTypeId: String,
    val name: String,
    val discountPercent: Int,
    val allInPrice: Double,
)

/** Un tipo que se puede elegir en la zona apartada, con su precio por boleto si se conoce. */
data class BuyerTypeChoice(val type: BuyerType, val allInPrice: Double?)

/** Partida de la cotización: cuántos boletos van con un tipo (`buyerTypeId` null = general). */
data class CartSlot(
    val buyerTypeId: String?,
    val buyerTypeName: String?,
    val discountPercent: Int,
    val quantity: Int,
    val unitTotal: Double,
    val total: Double,
)

data class CartLine(
    val offerId: String,
    val quantity: Int,
    val total: Double,
    val slots: List<CartSlot>,
)

/** Respuesta de `POST pricing/calculate-cart`: el total que se muestra sale de aquí. */
data class CartQuote(
    val subtotal: Double,
    val fees: Double,
    val taxes: Double,
    val total: Double,
    val discount: Double,
    val lines: List<CartLine>,
    /** Total de esta misma compra con cada forma de pago (`methodTotals`); vacío cuando todas cuestan igual. */
    val methodTotals: Map<String, Double> = emptyMap(),
    /** Lo que se ahorra con cada forma frente a la tarjeta de contado (`methodSavings`). */
    val methodSavings: Map<String, Double> = emptyMap(),
) {
    /** Lo que se ahorra con esta forma de pago según el servidor (contra tarjeta de contado); `null` si no cuesta menos. */
    fun ahorroCon(metodo: String): Double? = methodSavings[metodo.uppercase()]?.takeIf { it >= 0.01 }

    /** Partidas con descuento por tipo (sin el general). */
    val partidasConTipo: List<CartSlot>
        get() = lines.flatMap { it.slots }.filter { it.buyerTypeId != null && it.quantity > 0 }
}

/** Boletos de una zona que van con un tipo; es lo que viaja en `buyerTypes` de la cotización y la orden. */
data class BuyerTypeLine(val buyerTypeId: String, val offerId: String, val quantity: Int)

internal fun parseBuyerTypes(arr: JSONArray?): List<BuyerType> {
    if (arr == null) return emptyList()
    return (0 until arr.length()).mapNotNull { i ->
        val o = arr.optJSONObject(i) ?: return@mapNotNull null
        val id = o.optStringOrNull("id") ?: return@mapNotNull null
        val name = o.optStringOrNull("name") ?: return@mapNotNull null
        val zonas = o.optJSONArray("offerIds")
        BuyerType(
            id = id,
            name = name,
            discountPercent = o.optInt("discountPercent", 0),
            offerIds = if (zonas == null) emptyList()
            else (0 until zonas.length()).mapNotNull { j -> zonas.optString(j).takeIf { it.isNotBlank() } },
            maxPerOrder = o.optIntOrNull("maxPerOrder")?.takeIf { it > 0 },
            requiresGeneral = o.optBoolean("requiresGeneral", false),
            doorNote = o.optStringOrNull("doorNote"),
        )
    }
}

internal fun parseBuyerTypePrices(arr: JSONArray?): List<BuyerTypePrice> {
    if (arr == null) return emptyList()
    return (0 until arr.length()).mapNotNull { i ->
        val o = arr.optJSONObject(i) ?: return@mapNotNull null
        val id = o.optStringOrNull("buyerTypeId") ?: return@mapNotNull null
        BuyerTypePrice(
            buyerTypeId = id,
            name = o.optString("name"),
            discountPercent = o.optInt("discountPercent", 0),
            allInPrice = o.optDouble("allInPrice", 0.0),
        )
    }
}

/** `POST pricing/calculate-cart`. Los importes del servidor llegan como número o como texto. */
internal fun parseCartQuote(raw: String): CartQuote {
    val o = JSONObject(raw)
    val lines = o.optJSONArray("lines")
    fun porForma(campo: String): Map<String, Double> {
        val montos = o.optJSONObject(campo) ?: return emptyMap()
        return montos.keys().asSequence()
            .map { it.uppercase() to montos.optDouble(it) }
            .filter { (_, monto) -> monto.isFinite() }
            .toMap()
    }
    return CartQuote(
        subtotal = o.optDouble("subtotal", 0.0),
        fees = o.optDouble("fees", 0.0),
        taxes = o.optDouble("taxes", 0.0),
        total = o.optDouble("total", 0.0),
        discount = o.optDouble("discount", 0.0),
        methodTotals = porForma("methodTotals"),
        methodSavings = porForma("methodSavings"),
        lines = if (lines == null) emptyList()
        else (0 until lines.length()).mapNotNull { i ->
            val l = lines.optJSONObject(i) ?: return@mapNotNull null
            val slots = l.optJSONArray("slots")
            CartLine(
                offerId = l.optString("offerId"),
                quantity = l.optInt("quantity", 0),
                total = l.optDouble("total", 0.0),
                slots = if (slots == null) emptyList()
                else (0 until slots.length()).mapNotNull { j ->
                    val s = slots.optJSONObject(j) ?: return@mapNotNull null
                    CartSlot(
                        buyerTypeId = s.optStringOrNull("buyerTypeId"),
                        buyerTypeName = s.optStringOrNull("buyerTypeName"),
                        discountPercent = s.optInt("discountPercent", 0),
                        quantity = s.optInt("quantity", 0),
                        unitTotal = s.optDouble("unitTotal", 0.0),
                        total = s.optDouble("total", 0.0),
                    )
                },
            )
        },
    )
}

/** Tipos que se pueden elegir en la zona apartada, con el precio por boleto que anunció la ficha. */
fun tiposParaZona(event: CatalogEvent, offer: OfferCard): List<BuyerTypeChoice> =
    event.buyerTypes
        .filter { it.appliesTo(offer.id) }
        .map { t ->
            BuyerTypeChoice(t, offer.buyerTypePrices.firstOrNull { it.buyerTypeId == t.id }?.allInPrice)
        }

/** «Niño $630 · INAPAM $882»: lo que se ve debajo de cada zona. */
fun resumenPreciosPorTipo(precios: List<BuyerTypePrice>, formato: (Double) -> String): String =
    precios.joinToString(" · ") { "${it.name} ${formato(it.allInPrice)}" }

/** Cuántos boletos más puede llevar este tipo sin pasar lo apartado ni su máximo por compra. */
fun maximoParaTipo(cantidad: Int, tipo: BuyerType, seleccion: Map<String, Int>): Int {
    val enOtros = seleccion.filterKeys { it != tipo.id }.values.sum()
    val porApartado = (cantidad - enOtros).coerceAtLeast(0)
    return tipo.maxPerOrder?.let { minOf(porApartado, it) } ?: porApartado
}

/**
 * Mismas reglas que el servidor, para avisar antes de enviar (sin señal o con el tiempo corriendo).
 * Devuelve el aviso en español, o null si la elección es válida. El servidor sigue mandando.
 */
fun validarTipos(cantidad: Int, tipos: List<BuyerType>, seleccion: Map<String, Int>): String? {
    val elegidos = seleccion.filterValues { it > 0 }
    if (elegidos.isEmpty()) return null
    val porId = tipos.associateBy { it.id }
    val total = elegidos.values.sum()
    if (total > cantidad) {
        return "Elegiste $total boletos con descuento pero apartaste $cantidad."
    }
    for ((id, qty) in elegidos) {
        val t = porId[id] ?: return "Ese tipo de boleto ya no está disponible. Regresa a la ficha del evento."
        val max = t.maxPerOrder
        if (max != null && qty > max) {
            return "«${t.name}»: máximo $max ${if (max == 1) "boleto" else "boletos"} por compra."
        }
    }
    val generales = cantidad - total
    if (generales <= 0) {
        elegidos.keys.mapNotNull { porId[it] }.firstOrNull { it.requiresGeneral }?.let {
            return "«${it.name}» necesita al menos un boleto general en la misma compra."
        }
    }
    return null
}

/** Partidas de la elección (solo cantidades mayores que cero), en orden estable. */
fun buyerTypeLines(offerId: String?, seleccion: Map<String, Int>): List<BuyerTypeLine> {
    if (offerId.isNullOrBlank()) return emptyList()
    return seleccion.filterValues { it > 0 }.entries
        .sortedBy { it.key }
        .map { BuyerTypeLine(it.key, offerId, it.value) }
}

internal fun buyerTypesJson(lines: List<BuyerTypeLine>): JSONArray = JSONArray().apply {
    lines.forEach {
        put(
            JSONObject()
                .put("buyerTypeId", it.buyerTypeId)
                .put("offerId", it.offerId)
                .put("quantity", it.quantity),
        )
    }
}

/** Cuerpo de `POST pricing/calculate-cart` para una zona con su elección de tipos. */
internal fun cartQuoteBody(
    eventId: String,
    offerId: String,
    quantity: Int,
    seleccion: Map<String, Int>,
    promotionCode: String? = null,
    /** Cómo se paga: cambia los cargos (paridad con la web 4b78ad57). El API lee hoy `paymentMethod`; `installments` aún no, pero viaja. */
    paymentMethod: String? = null,
    installments: Int? = null,
    /** Los apartados de la zona: el API cotiza lo que va a cobrar, nunca más que el precio con que se apartaron. */
    holdIds: List<String> = emptyList(),
): JSONObject {
    val partida = JSONObject().put("offerId", offerId).put("quantity", quantity)
    if (holdIds.isNotEmpty()) partida.put("holdIds", JSONArray(holdIds))
    val body = JSONObject()
        .put("eventId", eventId)
        .put(
            "items",
            JSONArray().put(partida),
        )
    val tipos = buyerTypeLines(offerId, seleccion)
    if (tipos.isNotEmpty()) body.put("buyerTypes", buyerTypesJson(tipos))
    if (!promotionCode.isNullOrBlank()) body.put("promotionCode", promotionCode.trim())
    if (!paymentMethod.isNullOrBlank()) {
        body.put("paymentMethod", paymentMethod.trim())
        // Los meses solo existen con tarjeta (mismo criterio que la llave del pedido y que la orden).
        if (paymentMethod.trim() == "CARD" && installments != null && installments > 1) body.put("installments", installments)
    }
    return body
}
