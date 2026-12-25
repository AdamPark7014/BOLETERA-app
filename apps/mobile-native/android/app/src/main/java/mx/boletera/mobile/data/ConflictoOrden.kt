package mx.boletera.mobile.data

import org.json.JSONObject

/**
 * Los 409 de «crear orden» que se deciden por `code`, nunca por el texto (paridad con `lib/tienda/conflicto-orden.ts` de la web):
 *
 *  · [HOLDS_IN_ANOTHER_ORDER]: los lugares ya están en otra compra en curso. Solo si el API comprobó que quien pide es el mismo
 *    comprador agrega `resume` (su orden, con un accessToken nuevo); sin prueba no trae nada de la orden ajena y se dice «Alguien
 *    más está comprando estos lugares».
 *  · [ORDER_TOTAL_CHANGED]: el total real es mayor que el que la persona aprobó (`expectedTotal`). No se creó ni se canceló nada:
 *    se le enseña antes y ahora y se le pide confirmar. Nunca se cobra solo.
 */
const val HOLDS_IN_ANOTHER_ORDER = "HOLDS_IN_ANOTHER_ORDER"
const val ORDER_TOTAL_CHANGED = "ORDER_TOTAL_CHANGED"

/** 409 `HOLD_NOT_YOURS`: el apartado no es de quien compra (otra sesión y otra cuenta). No se creó ni se cobró nada. */
const val HOLD_NOT_YOURS = "HOLD_NOT_YOURS"

/** 409 `ORDER_ACCESS_BUSY`: el API está atendiendo esa misma orden en otra petición; se reintenta en ~1 s con la MISMA llave. */
const val ORDER_ACCESS_BUSY = "ORDER_ACCESS_BUSY"

/** El texto fijo de «compra en proceso» (igual que la web, `lib/tienda/conflicto-orden.ts`): no promete nada del dinero. */
const val TEXTO_COMPRA_EN_PROCESO = "Tu compra anterior sigue en proceso. Revisa Mis boletos antes de volver a pagar."

/** La compra propia que sigue en curso. Se retoma como si se acabara de crear: banco, referencia SPEI u OXXO. */
data class OrdenARetomar(
    val publicId: String,
    val accessToken: String?,
    val paymentAction: PaymentAction?,
) {
    fun comoOrdenCreada() = CreatedOrder(publicId = publicId, accessToken = accessToken, totalAmount = null, paymentAction = paymentAction)
}

sealed interface ConflictoDeOrden {
    /** `retomar == null`: son de alguien más (o no se pudo comprobar de quién son). */
    data class LugaresEnOtraOrden(val retomar: OrdenARetomar?) : ConflictoDeOrden

    data class TotalCambio(val esperado: Double, val total: Double, val moneda: String?) : ConflictoDeOrden

    /**
     * `ORDER_ACCESS_BUSY` agotados los reintentos: hay un intento anterior en curso que PUDO haber cobrado. Nunca se dice «no se cobró».
     * `publicId` = la orden (`resume.publicId`) si el API la manda; sin ella se va a Mis boletos.
     */
    data class CompraEnProceso(val publicId: String?) : ConflictoDeOrden

    /** `HOLD_NOT_YOURS`. `repetido` = ya es la segunda vez en este evento (lo anota quien paga, ver [RechazosDeApartado]). */
    data class ApartadoNoValido(val repetido: Boolean = false) : ConflictoDeOrden
}

private fun JSONObject.textoDeConflicto(clave: String): String? = optStringOrNull(clave)?.trim()?.takeIf { it.isNotEmpty() }

private fun JSONObject.monto(clave: String): Double? {
    if (!has(clave) || isNull(clave)) return null
    val v = opt(clave)
    val n = when (v) {
        is Number -> v.toDouble()
        is String -> if (v.isBlank()) return null else v.trim().toDoubleOrNull()
        else -> null
    }
    return n?.takeIf { it.isFinite() }
}

/** Lee el cuerpo de un error HTTP. `null` = no es uno de estos dos casos (se sigue con el error genérico). */
fun interpretarConflictoDeOrden(codigoHttp: Int, cuerpo: String?): ConflictoDeOrden? {
    if (codigoHttp != 409 || cuerpo.isNullOrBlank()) return null
    val o = runCatching { JSONObject(cuerpo) }.getOrNull() ?: return null
    return when (o.textoDeConflicto("code")) {
        HOLDS_IN_ANOTHER_ORDER -> {
            val resume = o.optJSONObject("resume")
            val publicId = resume?.textoDeConflicto("publicId")
            if (resume == null || publicId == null) {
                ConflictoDeOrden.LugaresEnOtraOrden(null)
            } else {
                val accion = resume.optJSONObject("paymentAction")
                val meta = accion?.optJSONObject("metadata")
                ConflictoDeOrden.LugaresEnOtraOrden(
                    OrdenARetomar(
                        publicId = publicId,
                        accessToken = resume.textoDeConflicto("accessToken"),
                        paymentAction = accion?.let {
                            PaymentAction(
                                gateway = it.textoDeConflicto("gateway"),
                                intentId = it.textoDeConflicto("intentId"),
                                redirectUrl = it.textoDeConflicto("redirectUrl"),
                                reference = it.textoDeConflicto("reference"),
                                clabe = meta?.textoDeConflicto("clabe"),
                                concept = meta?.textoDeConflicto("concept"),
                                status = it.textoDeConflicto("status"),
                            )
                        },
                    ),
                )
            }
        }
        ORDER_TOTAL_CHANGED -> {
            val esperado = o.monto("expectedTotal")
            val total = o.monto("total")
            // Sin los dos importes no se puede enseñar «antes y ahora»: queda el error genérico, que tampoco cobra.
            if (esperado == null || total == null) null else ConflictoDeOrden.TotalCambio(esperado, total, o.textoDeConflicto("currency"))
        }
        HOLD_NOT_YOURS -> ConflictoDeOrden.ApartadoNoValido()
        // Con los reintentos ya agotados (ver `reintentandoSiOcupada`): lo anterior sigue en curso y puede haber cobrado.
        ORDER_ACCESS_BUSY -> ConflictoDeOrden.CompraEnProceso(o.optJSONObject("resume")?.textoDeConflicto("publicId"))
        else -> null
    }
}

/** ¿Es el 409 `ORDER_ACCESS_BUSY`? Se decide por `code`, nunca por el texto. */
fun esOrdenOcupada(codigoHttp: Int, cuerpo: String?): Boolean {
    if (codigoHttp != 409 || cuerpo.isNullOrBlank()) return false
    val o = runCatching { JSONObject(cuerpo) }.getOrNull() ?: return false
    return o.textoDeConflicto("code") == ORDER_ACCESS_BUSY
}
