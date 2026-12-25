package mx.boletera.mobile.data

import org.json.JSONObject

/**
 * «Cancelada · dinero devuelto»: una orden cobrada sin boletos y devuelta entera queda CANCELLED para no contar como venta,
 * y en pantalla hay que decir que el dinero ya volvió, cuánto y cuándo. El API manda `devolucion` solo en ese caso; si no
 * viene, se queda la etiqueta de siempre. Mismos textos que la web (`lib/tienda/devolucion.ts` y `orders/_v4/ordenes.ts`).
 */
const val CANCELADA_Y_DEVUELTA = "Cancelada · dinero devuelto"

/** [por] (quién del equipo la cerró) solo llega a las pantallas del personal; al comprador no se le manda. */
data class Devolucion(val monto: Double, val moneda: String, val fecha: String, val por: String? = null)

fun parseDevolucion(o: JSONObject?): Devolucion? {
    o ?: return null
    val monto = o.optString("monto").toDoubleOrNull() ?: return null
    val fecha = o.optStringOrNull("fecha") ?: return null
    return Devolucion(monto, o.optStringOrNull("moneda") ?: "MXN", fecha, o.optStringOrNull("por"))
}

/** La etiqueta de una orden: la devolución manda sobre el estado. */
fun etiquetaDeOrden(estado: String, devolucion: Devolucion?): String =
    if (devolucion != null) CANCELADA_Y_DEVUELTA else etiquetaEstadoOrden(estado)

/** [monto] y [fecha] ya vienen escritos como los muestra la pantalla. */
fun fraseDevolucionDelComprador(monto: String, fecha: String): String = "Devueltos $monto el $fecha por el organizador."

fun fraseDevolucionDelPersonal(monto: String, fecha: String, por: String?): String =
    "Devueltos $monto el $fecha" + (if (por.isNullOrBlank()) "" else " por $por") + "."
