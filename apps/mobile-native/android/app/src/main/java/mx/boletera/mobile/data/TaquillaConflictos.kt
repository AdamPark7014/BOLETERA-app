package mx.boletera.mobile.data

import android.content.Context
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/*
 * Los tres 409 de `POST taquilla/checkout` y lo que dice la pantalla de cada uno (21-12-2026).
 *
 * Espejo EXACTO de `packages/shared/src/checkout-conflict.ts` y `pending-refund-store.ts` (la web y el iPhone dicen lo mismo,
 * letra por letra; las cadenas de `TaquillaConflictosTest` son las de `checkout-conflict.test.cjs`). Si cambia una cadena, cambia
 * primero allá. Todo es lógica pura: sin Context ni red, se prueba en la JVM.
 *
 *  - `ORDER_TOTAL_CHANGED` { expectedTotal, total, currency }: el total real superó lo que el cajero tenía en pantalla. No se creó
 *    la orden: se confirma y se reenvía con la MISMA `clientSaleId` y `expectedTotal` = el total nuevo.
 *  - `SETTLEMENT_REFUND_REQUIRED` { publicId, refundAmount, currency, paymentMethod, reason }: el dinero entró y los boletos no se
 *    pudieron emitir. Pantalla «Devuelve $X al cliente»: nunca «vendido», boletos ni impresión.
 *  - `ORDER_FAILED` { publicId }: la venta falló sin cobro del servidor; repetir la misma `clientSaleId` ya no sirve.
 */

/** Los `code` del API que decide este contrato (`ORDER_TOTAL_CHANGED` ya vive en `ConflictoOrden.kt`). */
object CodigosDeCobro {
    const val TOTAL_CAMBIADO = ORDER_TOTAL_CHANGED
    const val POR_DEVOLVER = "SETTLEMENT_REFUND_REQUIRED"
    const val VENTA_FALLIDA = "ORDER_FAILED"

    /** `offline/sync`: la orden sigue en proceso en el servidor. No es un rechazo: la venta se reenvía sola. */
    const val EN_PROCESO = "ORDER_PENDING"
}

/** El conflicto que trae un 409 de cobro o una entrada de `failures` de `offline/sync`. */
sealed interface ConflictoDeCobro {
    data class TotalCambiado(val esperado: Double, val total: Double, val moneda: String) : ConflictoDeCobro

    data class PorDevolver(
        val publicId: String?,
        val monto: Double,
        val moneda: String,
        /** `CASH`, `CARD`… tal como lo manda el API, en mayúsculas. */
        val metodoDePago: String,
        val motivo: String?,
        val mensaje: String?,
    ) : ConflictoDeCobro

    data class VentaFallida(val publicId: String?, val mensaje: String?) : ConflictoDeCobro
}

internal fun JSONObject.textoDeCobro(clave: String): String? {
    if (!has(clave) || isNull(clave)) return null
    return (opt(clave) as? String)?.trim()?.takeIf { it.isNotEmpty() }
}

internal fun JSONObject.numeroDeCobro(clave: String): Double? {
    if (!has(clave) || isNull(clave)) return null
    val n = when (val v = opt(clave)) {
        is Number -> v.toDouble()
        is String -> v.trim().toDoubleOrNull()
        else -> null
    }
    return n?.takeIf { it.isFinite() }
}

/**
 * El conflicto que trae un cuerpo de error o una entrada de `failures`. Sin `code` conocido = null. Un cuerpo sin cifras válidas
 * tampoco cuenta (no se puede enseñar «$0.00»): quien llama cae al mensaje del servidor.
 */
fun conflictoDeCobroDeCuerpo(o: JSONObject?): ConflictoDeCobro? {
    if (o == null) return null
    return when (o.textoDeCobro("code")) {
        CodigosDeCobro.TOTAL_CAMBIADO -> {
            val esperado = o.numeroDeCobro("expectedTotal")
            val total = o.numeroDeCobro("total")
            if (esperado == null || total == null || total <= 0) {
                null
            } else {
                ConflictoDeCobro.TotalCambiado(redondear2(esperado), redondear2(total), o.textoDeCobro("currency") ?: "MXN")
            }
        }
        CodigosDeCobro.POR_DEVOLVER -> {
            val monto = o.numeroDeCobro("refundAmount")
            if (monto == null || monto <= 0) {
                null
            } else {
                ConflictoDeCobro.PorDevolver(
                    publicId = o.textoDeCobro("publicId"),
                    monto = redondear2(monto),
                    moneda = o.textoDeCobro("currency") ?: "MXN",
                    metodoDePago = (o.textoDeCobro("paymentMethod") ?: "CASH").uppercase(),
                    motivo = o.textoDeCobro("reason"),
                    mensaje = o.textoDeCobro("message"),
                )
            }
        }
        CodigosDeCobro.VENTA_FALLIDA -> ConflictoDeCobro.VentaFallida(o.textoDeCobro("publicId"), o.textoDeCobro("message"))
        else -> null
    }
}

/** Igual que [conflictoDeCobroDeCuerpo] pero desde el texto crudo; un JSON dañado o que no es un objeto es null. */
fun conflictoDeCobroDeTexto(cuerpo: String?): ConflictoDeCobro? {
    if (cuerpo.isNullOrBlank()) return null
    val o = runCatching { JSONObject(cuerpo) }.getOrNull() ?: return null
    return conflictoDeCobroDeCuerpo(o)
}

/** Solo los 409 cuentan: otro código HTTP con el mismo `code` no es este contrato. */
fun conflictoDeCobro(codigoHttp: Int?, cuerpo: String?): ConflictoDeCobro? =
    if (codigoHttp != 409) null else conflictoDeCobroDeTexto(cuerpo)

/** El conflicto de un error del cobro directo (`ApiException.body` es el cuerpo crudo de la respuesta). */
fun conflictoDeApi(e: ApiException): ConflictoDeCobro? = conflictoDeCobro(e.code, e.body)

// ───────────────────────── Total cambiado: antes y ahora, confirmar antes de cobrar ─────────────────────────

/** Lo que dice la hoja «El total cambió» y lo que hace cada botón. */
data class HojaDeTotalCambiado(
    val titulo: String,
    /** Renglones de la hoja, en orden. */
    val lineas: List<String>,
    val etiquetaConfirmar: String,
    val etiquetaCancelar: String,
    /** Lo que la terminal ya cobró: si se cancela hay que devolverlo. Null = no se cobró nada que devolver (efectivo). */
    val devolverAlCancelar: Double?,
    /** Lo que sube el cobro con el total nuevo (nunca negativo). */
    val diferencia: Double,
)

/**
 * `esperado` es lo que el cajero tenía en pantalla y `total` lo que ahora pide el servidor (mayor). `tarjeta`: en mixto, solo la
 * parte que ya cobró la terminal con tarjeta.
 */
fun hojaDeTotalCambiado(
    forma: MetodoPago,
    esperado: Double,
    total: Double,
    tarjeta: Double? = null,
    formato: (Double) -> String = ::dinero,
): HojaDeTotalCambiado {
    val antes = redondear2(esperado)
    val ahora = redondear2(total)
    val diferencia = redondear2(maxOf(0.0, ahora - antes))
    return when (forma) {
        MetodoPago.TARJETA -> HojaDeTotalCambiado(
            titulo = "El total cambió",
            lineas = listOf("La terminal ya cobró ${formato(antes)}. El total ahora es ${formato(ahora)}: faltan ${formato(diferencia)}."),
            etiquetaConfirmar = "Ya cobré los ${formato(diferencia)}",
            etiquetaCancelar = "Cancelar y devolver ${formato(antes)}",
            devolverAlCancelar = antes,
            diferencia = diferencia,
        )
        MetodoPago.MIXTO -> HojaDeTotalCambiado(
            titulo = "El total cambió",
            lineas = listOf(
                "La tarjeta ya cobró ${formato(redondear2(tarjeta ?: 0.0))}. El total ahora es ${formato(ahora)}: faltan ${formato(diferencia)} en efectivo.",
            ),
            etiquetaConfirmar = "Ya recibí los ${formato(diferencia)}",
            etiquetaCancelar = "Cancelar y devolver ${formato(antes)}",
            devolverAlCancelar = antes,
            diferencia = diferencia,
        )
        MetodoPago.EFECTIVO -> HojaDeTotalCambiado(
            titulo = "El total cambió",
            lineas = listOf("Antes ${formato(antes)}", "Ahora ${formato(ahora)}", "Confírmalo con el cliente antes de cobrar."),
            etiquetaConfirmar = "Cobrar ${formato(ahora)}",
            etiquetaCancelar = "Cancelar",
            devolverAlCancelar = null,
            diferencia = diferencia,
        )
    }
}

// ───────────────────────── «Devuelve $X al cliente» ─────────────────────────

data class RepartoDeDevolucion(val efectivo: Double, val tarjeta: Double)

/**
 * Cuánto va por efectivo y cuánto por tarjeta. En mixto, la tarjeta es lo que ya había aprobado la terminal (sin pasar de lo
 * devuelto).
 */
fun repartirDevolucion(monto: Double, forma: MetodoPago, tarjeta: Double? = null): RepartoDeDevolucion {
    val total = redondear2(maxOf(0.0, monto))
    return when (forma) {
        MetodoPago.TARJETA -> RepartoDeDevolucion(0.0, total)
        MetodoPago.MIXTO -> {
            val t = redondear2(minOf(total, maxOf(0.0, tarjeta ?: 0.0)))
            RepartoDeDevolucion(redondear2(total - t), t)
        }
        MetodoPago.EFECTIVO -> RepartoDeDevolucion(total, 0.0)
    }
}

enum class OrigenDeDevolucion(val api: String) {
    /** El servidor dejó la venta «por devolver». */
    SERVIDOR("SERVER"),

    /** El cajero canceló la venta porque el total cambió con la terminal ya cobrada. */
    TOTAL_CANCELADO("TOTAL_CANCELLED"),
}

/** Una devolución que el cajero todavía debe hacer. Se guarda en el aparato hasta «Ya lo devolví». */
data class DevolucionPendiente(
    /** Folio de la venta (`publicId`) o un id local si no hay orden. */
    val id: String,
    val publicId: String?,
    val monto: Double,
    val efectivo: Double,
    val tarjeta: Double,
    val moneda: String,
    val origen: OrigenDeDevolucion,
    /** ISO 8601, cuándo se detectó. */
    val creadaIso: String,
) {
    /** Mismas llaves que `PendingRefund` de `@boletera/shared`. */
    fun aJson(): JSONObject = JSONObject()
        .put("id", id)
        .put("publicId", publicId ?: JSONObject.NULL)
        .put("amount", monto)
        .put("cash", efectivo)
        .put("card", tarjeta)
        .put("currency", moneda)
        .put("origin", origen.api)
        .put("createdAt", creadaIso)

    companion object {
        /** Null si el dato no sirve (sin id, monto no positivo, sin fecha…): un dato dañado nunca rompe la pantalla. */
        fun deJson(j: JSONObject?): DevolucionPendiente? {
            if (j == null) return null
            val id = (j.opt("id") as? String)?.takeIf { it.isNotEmpty() } ?: return null
            val monto = (j.opt("amount") as? Number)?.toDouble()?.takeIf { it.isFinite() && it > 0 } ?: return null
            val efectivo = (j.opt("cash") as? Number)?.toDouble()?.takeIf { it.isFinite() } ?: return null
            val tarjeta = (j.opt("card") as? Number)?.toDouble()?.takeIf { it.isFinite() } ?: return null
            val creada = j.opt("createdAt") as? String ?: return null
            val origen = OrigenDeDevolucion.entries.firstOrNull { it.api == (j.opt("origin") as? String) } ?: OrigenDeDevolucion.SERVIDOR
            return DevolucionPendiente(
                id = id,
                publicId = j.textoDeCobro("publicId"),
                monto = monto,
                efectivo = efectivo,
                tarjeta = tarjeta,
                moneda = j.textoDeCobro("currency") ?: "MXN",
                origen = origen,
                creadaIso = creada,
            )
        }
    }
}

/** Lo que dice la pantalla completa de una devolución. */
data class TextosDeDevolucion(
    val titulo: String,
    val explicacion: String,
    /** «Venta BT-12»; null si la devolución no tiene folio. */
    val folio: String?,
    val lineas: List<String>,
    /** La venta NO se vendió: ni boletos ni impresión. */
    val aviso: String,
    val boton: String,
)

fun textosDeDevolucion(d: DevolucionPendiente, formato: (Double) -> String = ::dinero): TextosDeDevolucion {
    val lineas = buildList {
        if (d.efectivo > 0) add("Efectivo ${formato(d.efectivo)}")
        if (d.tarjeta > 0) add("Tarjeta ${formato(d.tarjeta)}: anula el cobro en la terminal")
    }
    return TextosDeDevolucion(
        titulo = "Devuelve ${formato(d.monto)} al cliente",
        explicacion = if (d.origen == OrigenDeDevolucion.TOTAL_CANCELADO) {
            "Cancelaste la venta porque el total cambió."
        } else {
            "La venta no se completó: no se emitieron boletos."
        },
        folio = d.publicId?.let { "Venta $it" },
        lineas = lineas,
        aviso = "No entregues boletos ni imprimas nada.",
        boton = "Ya lo devolví",
    )
}

/** La devolución pendiente que sale de un 409 `SETTLEMENT_REFUND_REQUIRED`, repartida con la forma de pago de la venta. */
fun devolucionDeConflicto(c: ConflictoDeCobro.PorDevolver, forma: MetodoPago, tarjeta: Double?, ahoraIso: String): DevolucionPendiente {
    val reparto = repartirDevolucion(c.monto, forma, tarjeta)
    return DevolucionPendiente(
        id = c.publicId ?: "local-$ahoraIso",
        publicId = c.publicId,
        monto = c.monto,
        efectivo = reparto.efectivo,
        tarjeta = reparto.tarjeta,
        moneda = c.moneda,
        origen = OrigenDeDevolucion.SERVIDOR,
        creadaIso = ahoraIso,
    )
}

/** La devolución pendiente de cancelar una venta cuyo total cambió con la terminal ya cobrada. */
fun devolucionDeCancelacion(
    monto: Double,
    forma: MetodoPago,
    tarjeta: Double?,
    moneda: String,
    idLocal: String,
    ahoraIso: String,
): DevolucionPendiente {
    val reparto = repartirDevolucion(monto, forma, tarjeta)
    return DevolucionPendiente(
        id = idLocal,
        publicId = null,
        monto = redondear2(monto),
        efectivo = reparto.efectivo,
        tarjeta = reparto.tarjeta,
        moneda = moneda,
        origen = OrigenDeDevolucion.TOTAL_CANCELADO,
        creadaIso = ahoraIso,
    )
}

/** `2026-12-21T17:00:00.000Z`: el instante de [ms] en UTC, ordenable como texto. */
fun isoDeMomento(ms: Long): String =
    SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(ms))

// ───────────────────────── Almacén de devoluciones pendientes ─────────────────────────

/** Dónde se guardan las devoluciones: SharedPreferences en el teléfono; en memoria en las pruebas. */
interface AlmacenDeDevoluciones {
    fun leer(): String?
    fun escribir(json: String)
}

/**
 * Las devoluciones de ESTE teléfono (no de un cajero: es dinero que se le debe a un cliente en la caja). Se escribe con `commit` para
 * que sobreviva aunque el sistema mate la app justo después.
 */
class AlmacenPrefsDeDevoluciones(context: Context) : AlmacenDeDevoluciones {
    private val prefs = context.applicationContext.getSharedPreferences("boletera_taquilla_devoluciones", Context.MODE_PRIVATE)
    override fun leer(): String? = prefs.getString("devoluciones", null)
    override fun escribir(json: String) {
        prefs.edit().putString("devoluciones", json).commit()
    }
}

/**
 * Las devoluciones pendientes (mismas semánticas que `pending-refund-store.ts`): «Devuelve $X al cliente» no se cierra hasta que el
 * cajero toca «Ya lo devolví», aunque cierre o le maten la app. Se lee de la más vieja a la más nueva y un dato dañado se ignora.
 */
class DevolucionesPendientes(private val almacen: AlmacenDeDevoluciones) {

    fun leer(): List<DevolucionPendiente> {
        val raw = runCatching { almacen.leer() }.getOrNull()
        if (raw.isNullOrBlank()) return emptyList()
        val arr = runCatching { org.json.JSONArray(raw) }.getOrNull() ?: return emptyList()
        return (0 until arr.length())
            .mapNotNull { i -> DevolucionPendiente.deJson(arr.optJSONObject(i)) }
            .sortedBy { it.creadaIso }
    }

    /** Agrega la devolución; si ya estaba (mismo folio o id) se queda la primera: no se debe dos veces. */
    fun agregar(devolucion: DevolucionPendiente): List<DevolucionPendiente> {
        val actual = leer()
        if (actual.any { it.id == devolucion.id }) return actual
        return guardar(actual + devolucion)
    }

    /** «Ya lo devolví»: quita solo esa devolución. */
    fun resolver(id: String): List<DevolucionPendiente> {
        val actual = leer()
        val siguiente = actual.filterNot { it.id == id }
        return if (siguiente.size == actual.size) actual else guardar(siguiente)
    }

    private fun guardar(lista: List<DevolucionPendiente>): List<DevolucionPendiente> {
        val arr = org.json.JSONArray()
        lista.forEach { arr.put(it.aJson()) }
        almacen.escribir(arr.toString())
        return lista
    }
}

// ───────────────────────── Venta fallida con el cajero presente ─────────────────────────

/**
 * `ORDER_FAILED`: no hubo cobro en el servidor. La venta queda armada y se reenvía con una `clientSaleId` nueva. Con tarjeta o
 * mixto la terminal sí cobró: no se vuelve a cobrar, solo se registra.
 */
fun avisoDeVentaFallida(forma: MetodoPago): String =
    if (forma == MetodoPago.EFECTIVO) {
        "Esa venta no se completó y no hubo cobro. Vuelve a cobrar."
    } else {
        "Esa venta no se completó. La terminal ya cobró: no la cobres otra vez, solo vuelve a registrarla."
    }

// ───────────────────────── «Por revisar»: ventas sin señal que el servidor no aceptó ─────────────────────────

/** Qué hacer con una venta guardada sin señal que el servidor no registró (el cliente ya pagó en efectivo). */
fun consejoPorRevisar(conflicto: ConflictoDeCobro?, monto: Double, formato: (Double) -> String = ::dinero): String =
    when (conflicto) {
        is ConflictoDeCobro.PorDevolver ->
            "Devuelve ${formato(conflicto.monto)} en efectivo al cliente: no se pudieron emitir los boletos y la venta quedó «por devolver»."
        is ConflictoDeCobro.VentaFallida ->
            "La venta de ${formato(monto)} no se completó y no se registró. Véndela otra vez con una venta nueva o devuelve el efectivo al cliente."
        is ConflictoDeCobro.TotalCambiado -> {
            val diferencia = redondear2(maxOf(0.0, conflicto.total - conflicto.esperado))
            "El total cambió de ${formato(conflicto.esperado)} a ${formato(conflicto.total)}. Cobra ${formato(diferencia)} más al cliente y avisa a tu supervisor."
        }
        null -> "No se registró la venta de ${formato(monto)}. El cliente ya pagó en efectivo: avisa a tu supervisor antes de devolverle el dinero."
    }

/** El botón de cada venta de «Por revisar»: lo que el cajero hizo con el cliente. */
fun etiquetaPorRevisar(conflicto: ConflictoDeCobro?, formato: (Double) -> String = ::dinero): String =
    when (conflicto) {
        is ConflictoDeCobro.PorDevolver -> "Ya devolví"
        is ConflictoDeCobro.TotalCambiado -> "Confirmar ${formato(conflicto.total)} y enviar"
        else -> "Ya la resolví"
    }

// ───────────────────────── Qué hacer con cada conflicto del cobro directo ─────────────────────────

/** Lo que el cajero tenía armado al cobrar: con eso se reparte lo cobrado y se reenvía. */
data class InstantaneaDeVenta(
    val forma: MetodoPago,
    /** El total que veía en pantalla (en mixto, el completo). */
    val totalEsperado: Double,
    /** Solo en mixto: lo que ya cobró la terminal con tarjeta. En tarjeta es `totalEsperado`. */
    val tarjeta: Double? = null,
    /** El efectivo que recibió (efectivo y mixto). */
    val efectivoRecibido: Double? = null,
)

sealed interface PlanDeConflicto {
    /** Preguntar antes de cobrar: «Antes… Ahora…». */
    data class PreguntarTotal(val hoja: HojaDeTotalCambiado, val conflicto: ConflictoDeCobro.TotalCambiado) : PlanDeConflicto

    /** Pantalla completa «Devuelve $X al cliente»: sin vendido, sin boletos, sin impresión. */
    data class MostrarDevolucion(val devolucion: DevolucionPendiente) : PlanDeConflicto

    /** La venta sigue armada; la siguiente vez va con una `clientSaleId` nueva. */
    data class RearmarVenta(val aviso: String, val terminalYaCobro: Boolean) : PlanDeConflicto
}

fun planDeConflicto(
    conflicto: ConflictoDeCobro,
    venta: InstantaneaDeVenta,
    ahoraIso: String,
    formato: (Double) -> String = ::dinero,
): PlanDeConflicto = when (conflicto) {
    is ConflictoDeCobro.TotalCambiado -> PlanDeConflicto.PreguntarTotal(
        hoja = hojaDeTotalCambiado(venta.forma, conflicto.esperado, conflicto.total, venta.tarjeta, formato),
        conflicto = conflicto,
    )
    is ConflictoDeCobro.PorDevolver -> PlanDeConflicto.MostrarDevolucion(devolucionDeConflicto(conflicto, venta.forma, venta.tarjeta, ahoraIso))
    is ConflictoDeCobro.VentaFallida -> PlanDeConflicto.RearmarVenta(
        aviso = avisoDeVentaFallida(venta.forma),
        terminalYaCobro = venta.forma != MetodoPago.EFECTIVO,
    )
}

/** Lo que se reenvía tras confirmar el total nuevo. La `clientSaleId` es la misma (la orden no se creó). */
data class ReenvioConTotalNuevo(
    val totalEsperado: Double,
    /** Lo que se debe en efectivo con el total nuevo; null en tarjeta. */
    val efectivoDebido: Double?,
    /** El efectivo recibido, subido lo que haga falta para cubrir lo debido; null en tarjeta. */
    val efectivoRecibido: Double?,
    /** La parte de tarjeta: igual que antes en mixto, el total nuevo en tarjeta; null en efectivo. */
    val tarjeta: Double?,
)

/**
 * El cajero confirmó el total nuevo. En mixto la tarjeta queda como estaba y el efectivo sube a `total − tarjeta`; el efectivo
 * recibido sube lo que haga falta para cubrirlo.
 */
fun reenvioTrasConfirmar(venta: InstantaneaDeVenta, conflicto: ConflictoDeCobro.TotalCambiado): ReenvioConTotalNuevo {
    val total = conflicto.total
    if (venta.forma == MetodoPago.TARJETA) return ReenvioConTotalNuevo(total, null, null, total)
    val tarjeta = if (venta.forma == MetodoPago.MIXTO) redondear2(minOf(total, venta.tarjeta ?: 0.0)) else 0.0
    val debido = redondear2(total - tarjeta)
    val recibido = redondear2(maxOf(venta.efectivoRecibido ?: 0.0, debido))
    return ReenvioConTotalNuevo(total, debido, recibido, if (venta.forma == MetodoPago.MIXTO) tarjeta else null)
}
