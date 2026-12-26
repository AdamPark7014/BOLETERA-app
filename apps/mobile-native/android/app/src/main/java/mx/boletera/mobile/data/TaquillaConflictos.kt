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
 *  - `ORDER_PENDING` { publicId, message } (22-12-2026, `checkout-conflict.ts` 7437b57e): la venta TODAVÍA puede completarse en el servidor.
 *    No es rechazo ni devolución: con el cajero presente el intento sigue incierto (misma `clientSaleId`); en la cola sin señal es
 *    un tipo propio de «Por revisar» que se reenvía solo, espaciado, con la misma clave.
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

    /** `ORDER_PENDING`: el servidor todavía está terminando la venta. Ni se devuelve ni se cobra otra vez: se reenvía con la misma clave. */
    data class EnProceso(val publicId: String?, val mensaje: String?) : ConflictoDeCobro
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
        CodigosDeCobro.EN_PROCESO -> ConflictoDeCobro.EnProceso(o.textoDeCobro("publicId"), o.textoDeCobro("message"))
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
    /** Lo que cambia entre el total que se veía y el nuevo (nunca negativo): falta si subió, sobra si bajó. */
    val diferencia: Double,
)

/**
 * `esperado` es lo que el cajero tenía en pantalla y `total` lo que ahora pide el servidor. Sube, o baja cuando el cobro va con
 * el total del ensayo (`totalEnsayado`), que el servidor exige al centavo. `tarjeta`: en mixto, lo que ya cobró la terminal.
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
    if (ahora < antes - 0.004) return hojaDeTotalQueBajo(forma, antes, ahora, tarjeta, formato)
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

/** El total bajó: nada se cobra de más. Lo que la terminal cobró de sobra se devuelve ahí mismo (mismos textos que la web). */
private fun hojaDeTotalQueBajo(
    forma: MetodoPago,
    antes: Double,
    ahora: Double,
    tarjeta: Double?,
    formato: (Double) -> String,
): HojaDeTotalCambiado {
    fun hoja(lineas: List<String>, confirmar: String, devolver: Double?, diferencia: Double) = HojaDeTotalCambiado(
        titulo = "El total cambió",
        lineas = lineas,
        etiquetaConfirmar = confirmar,
        etiquetaCancelar = if (devolver == null) "Cancelar" else "Cancelar y devolver ${formato(devolver)}",
        devolverAlCancelar = devolver,
        diferencia = diferencia,
    )
    val baja = redondear2(antes - ahora)
    return when (forma) {
        MetodoPago.TARJETA -> hoja(
            listOf("La terminal ya cobró ${formato(antes)}. El total bajó a ${formato(ahora)}: devuelve ${formato(baja)} en la terminal."),
            "Ya devolví ${formato(baja)}",
            antes,
            baja,
        )
        MetodoPago.MIXTO -> {
            val cobrado = redondear2(tarjeta ?: 0.0)
            if (cobrado > ahora + 0.004) {
                val sobra = redondear2(cobrado - ahora)
                hoja(
                    listOf(
                        "La tarjeta ya cobró ${formato(cobrado)}. El total bajó a ${formato(ahora)}: " +
                            "devuelve ${formato(sobra)} en la terminal y no cobres efectivo.",
                    ),
                    "Ya devolví ${formato(sobra)}",
                    antes,
                    baja,
                )
            } else {
                val efectivo = redondear2(ahora - cobrado)
                hoja(
                    listOf("La tarjeta ya cobró ${formato(cobrado)}. El total bajó a ${formato(ahora)}: en efectivo son ${formato(efectivo)}."),
                    "Cobrar ${formato(efectivo)} en efectivo",
                    antes,
                    baja,
                )
            }
        }
        MetodoPago.EFECTIVO -> hoja(
            listOf("Antes ${formato(antes)}", "Ahora ${formato(ahora)}", "El total bajó: cobra el nuevo y devuelve lo que sobre."),
            "Cobrar ${formato(ahora)}",
            null,
            baja,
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

    /** La terminal ya cobró y el servidor contestó 409 sin hacer la orden. */
    COBRADO_SIN_BOLETO("CHARGED_NO_TICKET"),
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
    /** Solo en «cobrado sin boleto»: la referencia que tecleó el cajero y la venta a la que pertenece el cobro. */
    val referencia: String? = null,
    val clientSaleId: String? = null,
    val terminalId: String? = null,
    val sessionId: String? = null,
    /** Cuándo se marcó devuelto y con qué referencia. El registro se conserva hasta que suba al servidor (parche 6). */
    val devueltoIso: String? = null,
    val referenciaDevolucion: String? = null,
    /** «Lo resuelve el gerente»: la caja sigue vendiendo y el caso queda en el Corte. */
    val paraGerente: Boolean = false,
    /** Lo que dijo el servidor al no registrar la venta, o por qué no hay referencia. */
    val motivo: String? = null,
    /** La función y los lugares de la venta que no se registró: para saber de qué cobro se habla. */
    val funcion: String? = null,
    val lugares: String? = null,
    /** Ya viajó anotado en un corte: no vuelve a pedir el PIN al cerrar. */
    val reportada: Boolean = false,
    /** Falta avisarle al servidor que ya se devolvió (sin señal al marcarla). */
    val porAvisar: Boolean = false,
    /** Venta mixta que este teléfono no guarda: no se sabe cuánto fue con tarjeta. */
    val mixtoSinReparto: Boolean = false,
    /** Quién cobró: solo esa persona avisa sin PIN. */
    val cajeroId: String? = null,
    /** El servidor no sabe cuánto se cobró: `monto` es 0 y no se enseña como cifra. */
    val montoPorConfirmar: Boolean = false,
    /** Llave de esta devolución en el servidor: la misma en cada reintento. */
    val devolucionId: String? = null,
    /** La de la parte en efectivo de una mixta, que se devuelve aparte. */
    val devolucionIdEfectivo: String? = null,
    /** Lo de tarjeta, ¿sale en efectivo del cajón? Lo contesta el cajero. */
    val delCajon: Boolean? = null,
    /** Cuánto salió del cajón, según el servidor. */
    val montoDelCajon: Double? = null,
    /** Lo que tecleó el cajero cuando el monto estaba por confirmar. */
    val montoTecleado: Double? = null,
    /** La cifra de la venta que manda el servidor, solo como referencia. */
    val montoDeLaVenta: Double? = null,
    /** Ya se mandó: la cifra no se cambia (con la misma llave el servidor la rechaza). */
    val enviada: Boolean = false,
    /** De qué organización es: en un teléfono con dos, cada una ve solo lo suyo. */
    val organizationId: String? = null,
    /** Mixta sin reparto conocido: cuánto se cobró en efectivo y cuánto con tarjeta, escrito por el gerente. */
    val cobroEfectivo: Double? = null,
    val cobroTarjeta: Double? = null,
    /** Turno en que se entregó el dinero, si se anotó sin conexión. */
    val devueltaEnTurno: String? = null,
    /** El API ya la tiene, sin registrar: falta que un gerente la registre. */
    val porRegistrar: Double? = null,
    /** El API no aceptó anotarla: ya no se reintenta sola y la registra un gerente. */
    val rechazada: Boolean = false,
) {
    val repartidaAMano: Boolean get() = cobroEfectivo != null && cobroTarjeta != null

    /** ¿Hay que escribir cuánto se cobró en efectivo y cuánto con tarjeta? */
    val seReparteAMano: Boolean get() = mixtoSinReparto || repartidaAMano

    /**
     * La misma devolución con otra cifra: es otra devolución para el API, así que las llaves no se reusan. Con dos formas de
     * pago ya no se sabe cuánto queda de cada una.
     */
    fun conCifra(cifra: Double): DevolucionPendiente {
        if (!montoPorConfirmar && kotlin.math.abs(cifra - monto) < 0.005) return this
        val mixta = mixtoSinReparto || repartidaAMano || (efectivo > 0.004 && tarjeta > 0.004)
        val enEfectivo = !mixta && tarjeta <= 0.004 && (efectivo > 0.004 || origen == OrigenDeDevolucion.SERVIDOR)
        return copy(
            monto = cifra, efectivo = if (enEfectivo) cifra else 0.0, tarjeta = if (enEfectivo) 0.0 else cifra,
            mixtoSinReparto = mixta, montoPorConfirmar = false, cobroEfectivo = null, cobroTarjeta = null,
            devolucionId = null, devolucionIdEfectivo = null, enviada = false, rechazada = false,
        )
    }

    /** Las dos partes que el API dice que faltan: se proponen tal cual. */
    fun conReparto(falta: Double, enEfectivo: Double, conTarjeta: Double): DevolucionPendiente {
        val igual = !montoPorConfirmar && !mixtoSinReparto && !repartidaAMano && kotlin.math.abs(monto - falta) < 0.005 &&
            kotlin.math.abs(efectivo - enEfectivo) < 0.005 && kotlin.math.abs(tarjeta - conTarjeta) < 0.005
        if (igual) return this
        return copy(
            monto = falta, efectivo = enEfectivo, tarjeta = conTarjeta, mixtoSinReparto = false, montoPorConfirmar = false,
            cobroEfectivo = null, cobroTarjeta = null, devolucionId = null, devolucionIdEfectivo = null, delCajon = null,
            montoTecleado = null, enviada = false, rechazada = false,
        )
    }

    /** Lo que el servidor dice que todavía falta: una devolución nueva, que llevará su propia llave. */
    fun resto(falta: Double, ahoraIso: String): DevolucionPendiente = conCifra(falta).copy(
        id = "resto-${devolucionId ?: id}", creadaIso = ahoraIso, devueltoIso = null, referenciaDevolucion = null,
        devolucionId = null, devolucionIdEfectivo = null, delCajon = null, montoDelCajon = null, montoTecleado = null,
        enviada = false, porAvisar = false, reportada = false, paraGerente = false,
        motivo = CobroConTerminal.FALTA_LA_DIFERENCIA, mixtoSinReparto = mixtoSinReparto || repartidaAMano,
        cobroEfectivo = null, cobroTarjeta = null, devueltaEnTurno = null, porRegistrar = null, rechazada = false,
    )

    /** ¿Falta que el cajero haga algo? */
    val porHacer: Boolean get() = devueltoIso == null && !paraGerente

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
        .put("reference", referencia)
        .put("clientSaleId", clientSaleId)
        .put("terminalId", terminalId)
        .put("sessionId", sessionId)
        .put("returnedAt", devueltoIso)
        .put("refundReference", referenciaDevolucion)
        .put("forManager", paraGerente.takeIf { it })
        .put("reason", motivo)
        .put("event", funcion)
        .put("places", lugares)
        .put("reported", reportada.takeIf { it })
        .put("pendingNotice", porAvisar.takeIf { it })
        .put("unknownSplit", mixtoSinReparto.takeIf { it })
        .put("cashierId", cajeroId)
        .put("amountUnknown", montoPorConfirmar.takeIf { it })
        .put("returnId", devolucionId)
        .put("cashReturnId", devolucionIdEfectivo)
        .put("fromDrawer", delCajon)
        .put("drawerAmount", montoDelCajon)
        .put("typedAmount", montoTecleado)
        .put("saleAmount", montoDeLaVenta)
        .put("sent", enviada.takeIf { it })
        .put("organizationId", organizationId)
        .put("chargedCash", cobroEfectivo)
        .put("chargedCard", cobroTarjeta)
        .put("returnShift", devueltaEnTurno)
        .put("toRegister", porRegistrar)
        .put("rejected", rechazada.takeIf { it })

    companion object {
        /** Null si el dato no sirve (sin id, monto no positivo, sin fecha…): un dato dañado nunca rompe la pantalla. */
        fun deJson(j: JSONObject?): DevolucionPendiente? {
            if (j == null) return null
            val id = (j.opt("id") as? String)?.takeIf { it.isNotEmpty() } ?: return null
            val porConfirmar = j.optBoolean("amountUnknown")
            val monto = (j.opt("amount") as? Number)?.toDouble()?.takeIf { it.isFinite() && (it > 0 || porConfirmar) } ?: return null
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
                referencia = j.textoDeCobro("reference"),
                clientSaleId = j.textoDeCobro("clientSaleId"),
                terminalId = j.textoDeCobro("terminalId"),
                sessionId = j.textoDeCobro("sessionId"),
                devueltoIso = j.textoDeCobro("returnedAt"),
                referenciaDevolucion = j.textoDeCobro("refundReference"),
                paraGerente = j.optBoolean("forManager"),
                motivo = j.textoDeCobro("reason"),
                funcion = j.textoDeCobro("event"),
                lugares = j.textoDeCobro("places"),
                reportada = j.optBoolean("reported"),
                porAvisar = j.optBoolean("pendingNotice"),
                mixtoSinReparto = j.optBoolean("unknownSplit"),
                cajeroId = j.textoDeCobro("cashierId"),
                montoPorConfirmar = porConfirmar,
                devolucionId = j.textoDeCobro("returnId"),
                devolucionIdEfectivo = j.textoDeCobro("cashReturnId"),
                delCajon = j.opt("fromDrawer") as? Boolean,
                montoDelCajon = (j.opt("drawerAmount") as? Number)?.toDouble(),
                montoTecleado = (j.opt("typedAmount") as? Number)?.toDouble(),
                montoDeLaVenta = (j.opt("saleAmount") as? Number)?.toDouble(),
                enviada = j.optBoolean("sent"),
                organizationId = j.textoDeCobro("organizationId"),
                cobroEfectivo = (j.opt("chargedCash") as? Number)?.toDouble(),
                cobroTarjeta = (j.opt("chargedCard") as? Number)?.toDouble(),
                devueltaEnTurno = j.textoDeCobro("returnShift"),
                porRegistrar = (j.opt("toRegister") as? Number)?.toDouble(),
                rechazada = j.optBoolean("rejected"),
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
        if (d.montoPorConfirmar) {
            add("Monto por confirmar: revisa en el voucher de la terminal cuánto se cobró.")
        } else if (d.mixtoSinReparto) {
            add(
                "Pago mixto de ${formato(d.monto)}: anula en la terminal solo lo cobrado con tarjeta (mira el voucher) " +
                    "y devuelve el resto en efectivo.",
            )
        } else {
            if (d.efectivo > 0) add("Efectivo ${formato(d.efectivo)}")
            if (d.tarjeta > 0) add("Tarjeta ${formato(d.tarjeta)}: anula el cobro en la terminal")
        }
    }
    val sinBoleto = d.origen == OrigenDeDevolucion.COBRADO_SIN_BOLETO
    return TextosDeDevolucion(
        titulo = if (sinBoleto) {
            TITULO_COBRADO_SIN_BOLETO
        } else {
            "Devuelve ${if (d.montoPorConfirmar) "lo cobrado" else formato(d.monto)} al cliente"
        },
        explicacion = when (d.origen) {
            OrigenDeDevolucion.TOTAL_CANCELADO -> "Cancelaste la venta porque el total cambió."
            OrigenDeDevolucion.COBRADO_SIN_BOLETO -> "La terminal ya cobró y la venta no quedó registrada: no se emitieron boletos."
            OrigenDeDevolucion.SERVIDOR -> "La venta no se completó: no se emitieron boletos."
        },
        folio = d.publicId?.let { "Venta $it" } ?: d.referencia?.let { "Referencia de la terminal: $it" },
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

const val TITULO_COBRADO_SIN_BOLETO = "Cobrado sin boleto: devuelve en la terminal"

internal fun codigoDeCuerpo(cuerpo: String?): String? =
    runCatching { JSONObject(cuerpo.orEmpty()) }.getOrNull()?.textoDeCobro("code")

/**
 * El cobro que la terminal aprobó y no tiene boletos: queda en la lista de devoluciones con lo necesario para registrarlo
 * después en el servidor. La clave es la de la venta, así el mismo cobro no se anota dos veces.
 */
fun cobradoSinBoleto(
    venta: InstantaneaDeVenta,
    moneda: String,
    referencia: String,
    clientSaleId: String,
    terminalId: String,
    sessionId: String,
    ahoraIso: String,
): DevolucionPendiente {
    val reparto = repartirDevolucion(venta.totalEsperado, venta.forma, venta.tarjeta)
    return DevolucionPendiente(
        id = clientSaleId,
        publicId = null,
        monto = redondear2(venta.totalEsperado),
        efectivo = reparto.efectivo,
        tarjeta = reparto.tarjeta,
        moneda = moneda,
        origen = OrigenDeDevolucion.COBRADO_SIN_BOLETO,
        creadaIso = ahoraIso,
        referencia = referencia.trim().takeIf { it.isNotEmpty() },
        clientSaleId = clientSaleId,
        terminalId = terminalId,
        sessionId = sessionId,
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

    /** Deja una copia de lo que no se pudo leer. */
    fun apartar(json: String) {}

    /** Como [escribir], diciendo si quedó en disco. */
    fun escribirConfirmado(json: String): Boolean {
        escribir(json)
        return true
    }
}

/**
 * Las devoluciones de ESTE teléfono (no de un cajero: es dinero que se le debe a un cliente en la caja). Se escribe con `commit` para
 * que sobreviva aunque el sistema mate la app justo después.
 */
class AlmacenPrefsDeDevoluciones(context: Context) : AlmacenDeDevoluciones {
    private val prefs = context.applicationContext.getSharedPreferences("boletera_taquilla_devoluciones", Context.MODE_PRIVATE)
    override fun leer(): String? = prefs.getString("devoluciones", null)
    override fun escribir(json: String) {
        escribirConfirmado(json)
    }
    override fun escribirConfirmado(json: String): Boolean = prefs.edit().putString("devoluciones", json).commit()
    override fun apartar(json: String) {
        prefs.edit().putString("devoluciones_apartado", json).apply()
    }
}

/**
 * Las devoluciones pendientes (mismas semánticas que `pending-refund-store.ts`): «Devuelve $X al cliente» no se cierra hasta que el
 * cajero toca «Ya lo devolví», aunque cierre o le maten la app. Se lee de la más vieja a la más nueva y un dato dañado se ignora.
 */
class DevolucionesPendientes(private val almacen: AlmacenDeDevoluciones, private val organizacion: String? = null) {

    private fun esPropia(d: DevolucionPendiente) =
        organizacion.isNullOrEmpty() || d.organizationId == null || d.organizationId == organizacion

    private fun sellada(d: DevolucionPendiente) =
        if (d.organizationId != null) d else d.copy(organizationId = organizacion?.ifEmpty { null })

    /** Las de esta organización (y las guardadas antes de anotarla). */
    fun leer(): List<DevolucionPendiente> = todas().filter(::esPropia)

    private fun todas(): List<DevolucionPendiente> {
        val raw = runCatching { almacen.leer() }.getOrNull()
        if (raw.isNullOrBlank()) return emptyList()
        val arr = runCatching { org.json.JSONArray(raw) }.getOrNull()
        val leidas = arr?.let { a -> (0 until a.length()).mapNotNull { i -> DevolucionPendiente.deJson(a.optJSONObject(i)) } }.orEmpty()
        // Lo que no se entiende se aparta antes de que una escritura lo pise.
        if (arr == null || leidas.size < arr.length()) runCatching { almacen.apartar(raw) }
        return leidas.sortedBy { it.creadaIso }
    }

    /** Ya estaba: el mismo folio, o una abierta de la misma venta (la del folio y la del servidor son el mismo dinero). */
    private fun yaEsta(actual: List<DevolucionPendiente>, d: DevolucionPendiente) = actual.any {
        it.id == d.id || (d.clientSaleId != null && it.clientSaleId == d.clientSaleId && it.devueltoIso == null)
    }

    /** Agrega la devolución; si ya estaba se queda la primera: no se debe dos veces. */
    fun agregar(devolucion: DevolucionPendiente): List<DevolucionPendiente> {
        val actual = todas()
        if (yaEsta(actual.filter(::esPropia), devolucion)) return actual.filter(::esPropia)
        return guardar(actual + sellada(devolucion))
    }

    /** Agrega y dice si quedó en disco: antes de borrar el cobro hay que saberlo. */
    fun agregarConfirmado(devolucion: DevolucionPendiente): Boolean {
        val actual = todas()
        if (yaEsta(actual.filter(::esPropia), devolucion)) return true
        val arr = org.json.JSONArray()
        (actual + sellada(devolucion)).forEach { arr.put(it.aJson()) }
        return runCatching { almacen.escribirConfirmado(arr.toString()) }.getOrDefault(false)
    }

    /**
     * ¿Hay una devolución sin hacer? Se lee del teléfono EN CADA decisión de vender, no de una copia en memoria: otro cajero que entró
     * en el mismo teléfono (el ViewModel de la sesión anterior sigue vivo en la actividad) pudo dejar una o resolverla, y una copia
     * vieja haría vender con una devolución pendiente o pedir otra vez una ya hecha (dinero devuelto dos veces).
     */
    fun hayPendientes(): Boolean = porHacer().isNotEmpty()

    /** Las que todavía esperan al cajero (las devueltas y las del gerente se conservan y salen en el Corte). */
    fun porHacer(): List<DevolucionPendiente> = leer().filter { it.porHacer }

    /**
     * Devuelta. Si el cobro no traía referencia de la terminal, aquí se completa: la referencia, o el motivo de que no la haya.
     */
    fun marcarDevuelto(
        id: String,
        referencia: String?,
        ahoraIso: String,
        referenciaTerminal: String? = null,
        motivoSinReferencia: String? = null,
    ): List<DevolucionPendiente> = cambiar(id) { it.entregada(referencia, ahoraIso, referenciaTerminal, motivoSinReferencia) }

    private fun DevolucionPendiente.entregada(
        referencia: String?, ahoraIso: String, referenciaTerminal: String?, dicho: String?,
    ): DevolucionPendiente {
        val terminal = this.referencia?.takeIf(String::isNotBlank) ?: referenciaTerminal?.trim()?.takeIf(String::isNotEmpty)
        val deLaDevolucion = referencia?.trim()?.takeIf(String::isNotEmpty)
        val porque = dicho?.trim()?.takeIf(String::isNotEmpty)?.trimEnd('.')
        val nota = when {
            porque == null -> null
            terminal == null -> "Sin referencia: $porque."
            deLaDevolucion == null -> "$porque."
            else -> null
        }
        return copy(
            devueltoIso = ahoraIso,
            referenciaDevolucion = deLaDevolucion,
            referencia = terminal,
            motivo = listOfNotNull(nota, motivo).joinToString(" ").ifEmpty { null },
        )
    }

    /**
     * El dinero se entregó: queda marcado en UNA sola escritura (con lo que falta avisar y en qué turno). False = no quedó
     * en el teléfono; quien llama no la da por cerrada.
     */
    fun marcarEntregada(
        id: String,
        referencia: String?,
        ahoraIso: String,
        referenciaTerminal: String? = null,
        motivo: String? = null,
        porAvisar: Boolean = false,
        turno: String? = null,
    ): Boolean = cambiarConfirmado(id) {
        val marcada = it.entregada(referencia, ahoraIso, referenciaTerminal, motivo)
        if (!porAvisar) marcada else marcada.copy(porAvisar = true, devueltaEnTurno = marcada.devueltaEnTurno ?: turno)
    }

    /** El API no aceptó anotarla: se deja de reintentar y queda para el gerente. */
    fun marcarRechazada(id: String): List<DevolucionPendiente> = cambiar(id) { it.copy(rechazada = true) }

    fun dejarAlGerente(id: String): List<DevolucionPendiente> = cambiar(id) { it.copy(paraGerente = true) }

    /** Antes de mandar: las llaves y lo que contestó el cajero quedan en el teléfono. */
    fun prepararEnvio(
        id: String, delCajon: Boolean?, montoTecleado: Double?, reparto: Pair<Double, Double>? = null,
    ): DevolucionPendiente? {
        val guardada = cambiarConfirmado(id) {
            val preparada = it.copy(
                devolucionId = it.devolucionId ?: java.util.UUID.randomUUID().toString(),
                devolucionIdEfectivo = it.devolucionIdEfectivo ?: java.util.UUID.randomUUID().toString(),
                delCajon = delCajon, montoTecleado = montoTecleado, enviada = true,
            )
            if (reparto == null) preparada
            else preparada.copy(
                cobroEfectivo = reparto.first, cobroTarjeta = reparto.second,
                montoTecleado = if (it.montoPorConfirmar) redondear2(reparto.first + reparto.second) else preparada.montoTecleado,
            )
        }
        // Sin las llaves en el teléfono no se manda nada: un reintento sería otra devolución.
        return if (guardada) leer().firstOrNull { it.id == id } else null
    }

    /** El servidor rechazó el envío sin anotar nada: la cifra puede volver a cambiar (la llave sigue libre). */
    fun soltar(id: String): List<DevolucionPendiente> = cambiar(id) { it.copy(enviada = false) }

    /** «Devuelve $porDevolver»: la cifra es la del servidor. */
    fun actualizarCifra(id: String, cifra: Double): List<DevolucionPendiente> = cambiar(id) { it.conCifra(cifra) }

    fun actualizarReparto(id: String, falta: Double, efectivo: Double, tarjeta: Double): List<DevolucionPendiente> =
        cambiar(id) { it.conReparto(falta, efectivo, tarjeta) }

    /** El API no sabe cuánto fue de cada forma: lo escribe el gerente. */
    fun sinReparto(id: String): List<DevolucionPendiente> =
        cambiar(id) { it.copy(mixtoSinReparto = true, cobroEfectivo = null, cobroTarjeta = null) }

    /** Se entregó sin conexión: en qué turno. */
    fun entregadaEn(id: String, turno: String?): List<DevolucionPendiente> =
        cambiar(id) { it.copy(devueltaEnTurno = it.devueltaEnTurno ?: turno) }

    /** El API la tiene sin registrar: ya no se sube ni se vuelve a pedir. */
    fun porRegistrarEnServidor(id: String, importe: Double): List<DevolucionPendiente> =
        cambiar(id) { it.copy(porAvisar = false, porRegistrar = importe) }

    /** El gerente ya registró lo de esa venta. */
    fun registradaPorGerente(clientSaleId: String) = leer()
        .filter { it.clientSaleId == clientSaleId && (it.porRegistrar != null || it.porAvisar) }
        .forEach { d -> cambiar(d.id) { it.copy(porAvisar = false, porRegistrar = null) } }

    /** Entró dinero a una venta marcada «no devuelvas»: se vuelve a ofrecer. */
    fun reabrir(id: String, motivo: String?): List<DevolucionPendiente> =
        cambiar(id) { it.copy(paraGerente = true, reportada = false, motivo = motivo) }

    /** Lo que el servidor anotó: cuánto salió del cajón. */
    fun delCajonDijo(id: String, salio: Double): List<DevolucionPendiente> = cambiar(id) { it.copy(montoDelCajon = salio) }

    /** El servidor la rechazó sin remedio desde aquí: no se reintenta y queda en el Corte. */
    fun paraElGerentePorRechazo(id: String, porQue: String): List<DevolucionPendiente> =
        cambiar(id) { it.copy(paraGerente = true, porAvisar = false, motivo = porQue) }

    /** El corte ya las recibió. */
    fun marcarReportadas(ids: List<String>) = ids.forEach { id -> cambiar(id) { it.copy(reportada = true) } }

    /** La devolución se marcó sin señal: el servidor todavía no la sabe. */
    fun porAvisar(id: String, falta: Boolean): List<DevolucionPendiente> = cambiar(id) { it.copy(porAvisar = falta) }

    /** El servidor dice que la venta sí quedó registrada: nadie devuelve; queda dicho en el Corte. */
    fun registradaEnServidor(id: String, porQue: String): List<DevolucionPendiente> =
        cambiar(id) { it.copy(paraGerente = true, reportada = true, motivo = porQue) }

    /** El gerente ya lo tiene en la mano: vuelve a la pantalla de devolución para anotar su referencia. */
    fun retomar(id: String): List<DevolucionPendiente> = cambiar(id) { it.copy(paraGerente = false) }

    private fun cambiar(id: String, como: (DevolucionPendiente) -> DevolucionPendiente): List<DevolucionPendiente> {
        val actual = todas()
        val siguiente = actual.map { if (it.id == id && esPropia(it)) como(it) else it }
        return if (siguiente == actual) actual.filter(::esPropia) else guardar(siguiente)
    }

    /** Quita el registro: solo cuando ya está en el servidor (parche 6). */
    fun resolver(id: String): List<DevolucionPendiente> {
        val actual = todas()
        val siguiente = actual.filterNot { it.id == id && esPropia(it) }
        return if (siguiente.size == actual.size) actual.filter(::esPropia) else guardar(siguiente)
    }

    private fun cambiarConfirmado(id: String, como: (DevolucionPendiente) -> DevolucionPendiente): Boolean {
        val actual = todas()
        val siguiente = actual.map { if (it.id == id && esPropia(it)) como(it) else it }
        if (siguiente == actual) return actual.any { it.id == id && esPropia(it) }
        val arr = org.json.JSONArray()
        siguiente.forEach { arr.put(it.aJson()) }
        return runCatching { almacen.escribirConfirmado(arr.toString()) }.getOrDefault(false)
    }

    private fun guardar(lista: List<DevolucionPendiente>): List<DevolucionPendiente> {
        val arr = org.json.JSONArray()
        lista.forEach { arr.put(it.aJson()) }
        almacen.escribir(arr.toString())
        return lista.filter(::esPropia)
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

/** La venta sigue en proceso en el servidor: no es un rechazo, no se devuelve nada y se reenvía sola con la misma clave. */
const val ORDER_PENDING_ADVICE = "La venta sigue en proceso. No devuelvas el dinero ni cobres otra vez: se vuelve a enviar sola."

/**
 * Con el cajero presente el cobro en línea contestó «sigue en proceso» (`ORDER_PENDING` o una orden `PENDING` al repetir la clave): aquí
 * NADA se reenvía solo, así que el aviso dice que el siguiente «Cobrar» lleva la misma clave (mismo texto que el iPhone).
 */
const val AVISO_EN_PROCESO_EN_LINEA =
    "La venta sigue en proceso. No devuelvas el dinero ni cobres otra vez: espera un momento y vuelve a intentarlo; no se cobra doble."

/**
 * Qué hacer con una venta guardada sin señal que el servidor no registró (el cliente ya pagó). [forma] es cómo pagó; la app solo
 * guarda ventas en efectivo, así que el valor por omisión es el de siempre (mismos textos que `reviewAdvice` de `checkout-conflict.ts`).
 */
fun consejoPorRevisar(
    conflicto: ConflictoDeCobro?,
    monto: Double,
    formato: (Double) -> String = ::dinero,
    forma: MetodoPago = MetodoPago.EFECTIVO,
): String {
    val efectivo = forma == MetodoPago.EFECTIVO
    return when (conflicto) {
        is ConflictoDeCobro.EnProceso -> ORDER_PENDING_ADVICE
        is ConflictoDeCobro.PorDevolver -> when {
            efectivo ->
                "Devuelve ${formato(conflicto.monto)} en efectivo al cliente: no se pudieron emitir los boletos y la venta quedó «por devolver»."
            forma == MetodoPago.TARJETA ->
                "Anula el cobro de ${formato(conflicto.monto)} en la terminal: no se pudieron emitir los boletos y la venta quedó «por devolver»."
            else ->
                "Devuelve ${formato(conflicto.monto)} al cliente: anula en la terminal la parte de tarjeta y regresa el resto en efectivo. No se pudieron emitir los boletos y la venta quedó «por devolver»."
        }
        is ConflictoDeCobro.VentaFallida ->
            if (efectivo) {
                "La venta de ${formato(monto)} no se completó y no se registró. Véndela otra vez con una venta nueva o devuelve el efectivo al cliente."
            } else {
                "La venta de ${formato(monto)} no se completó y no se registró. La terminal ya cobró: véndela otra vez sin cobrar de nuevo o anula el cobro y devuelve lo cobrado."
            }
        is ConflictoDeCobro.TotalCambiado -> {
            val bajo = conflicto.total < conflicto.esperado - 0.004
            val diferencia = redondear2(kotlin.math.abs(conflicto.total - conflicto.esperado))
            val cambio = "El total cambió de ${formato(conflicto.esperado)} a ${formato(conflicto.total)}."
            val bajada = "El total bajó de ${formato(conflicto.esperado)} a ${formato(conflicto.total)}."
            when {
                bajo && efectivo -> "$bajada Devuelve ${formato(diferencia)} al cliente y avisa a tu supervisor."
                bajo && forma == MetodoPago.TARJETA ->
                    "$bajada La terminal ya cobró ${formato(conflicto.esperado)}: devuelve ${formato(diferencia)} en la terminal y avisa a tu supervisor."
                bajo -> "$bajada Devuelve ${formato(diferencia)} al cliente (en la terminal si la tarjeta cobró de más) y avisa a tu supervisor."

                efectivo -> "$cambio Cobra ${formato(diferencia)} más al cliente y avisa a tu supervisor."
                forma == MetodoPago.TARJETA ->
                    "$cambio La terminal ya cobró ${formato(conflicto.esperado)}: cobra ${formato(diferencia)} más en la terminal y avisa a tu supervisor."
                else -> "$cambio Cobra ${formato(diferencia)} más en efectivo y avisa a tu supervisor."
            }
        }
        null ->
            if (efectivo) {
                "No se registró la venta de ${formato(monto)}. El cliente ya pagó en efectivo: avisa a tu supervisor antes de devolverle el dinero."
            } else {
                "No se registró la venta de ${formato(monto)}. El cliente ya pagó: avisa a tu supervisor antes de devolverle el dinero o anular el cobro en la terminal."
            }
    }
}

/** El botón de cada venta de «Por revisar»: lo que el cajero hizo con el cliente. */
fun etiquetaPorRevisar(conflicto: ConflictoDeCobro?, formato: (Double) -> String = ::dinero): String =
    when (conflicto) {
        is ConflictoDeCobro.EnProceso -> "Reintentar ahora"
        is ConflictoDeCobro.PorDevolver -> "Ya devolví"
        is ConflictoDeCobro.TotalCambiado -> "Confirmar ${formato(conflicto.total)} y enviar"
        else -> "Ya la resolví"
    }

/** Una venta en proceso no se puede marcar como resuelta ni borrar: el servidor todavía puede completarla (`canResolveByHand`). */
fun puedeResolverseAMano(conflicto: ConflictoDeCobro?): Boolean = conflicto !is ConflictoDeCobro.EnProceso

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

    /**
     * `ORDER_PENDING` (o una orden que sigue `PENDING` al repetir la clave): el servidor todavía puede completarla. El intento queda
     * incierto: el siguiente «Cobrar» lleva la MISMA `clientSaleId` y la terminal, si ya cobró, sigue marcada como cobrada.
     */
    data class SigueEnProceso(val aviso: String, val terminalYaCobro: Boolean) : PlanDeConflicto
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
    is ConflictoDeCobro.EnProceso -> PlanDeConflicto.SigueEnProceso(
        aviso = AVISO_EN_PROCESO_EN_LINEA,
        terminalYaCobro = venta.forma != MetodoPago.EFECTIVO,
    )
}

// ───────────────────────── Un 200 que NO es una venta hecha ─────────────────────────

/**
 * Qué trae el `status` de la orden que contesta `POST taquilla/checkout`. Una venta nueva sale `COMPLETED`; al repetir la clave el API
 * contesta 200 con la orden de entonces (`replayResponse`): solo `FAILED` y `PENDING_REFUND` lanzan 409, así que una orden `PENDING`
 * o `CANCELLED` también vuelve como 200 y NO es una venta hecha: ni «cobrado», ni boletos, ni recibo, ni impresión.
 */
enum class SalidaDeCobro {
    /** `COMPLETED` (o un API que no dice el estado): la venta salió. */
    COMPLETA,

    /** `PENDING`: el servidor todavía puede completarla. */
    EN_PROCESO,

    /** `CANCELLED`, `FAILED`, `REFUNDED`… o un estado desconocido: la venta no existe como venta hecha. */
    NO_SALIO,
}

fun salidaDeCobro(estado: String?): SalidaDeCobro = when (estado?.trim()?.uppercase()) {
    null, "", "COMPLETED" -> SalidaDeCobro.COMPLETA
    "PENDING" -> SalidaDeCobro.EN_PROCESO
    else -> SalidaDeCobro.NO_SALIO
}

/** El plan de un 200 que no es una venta hecha; null si la venta sí salió. Mismos avisos que los 409 equivalentes. */
fun planDeEstadoDeCobro(estado: String?, forma: MetodoPago): PlanDeConflicto? = when (salidaDeCobro(estado)) {
    SalidaDeCobro.COMPLETA -> null
    SalidaDeCobro.EN_PROCESO -> PlanDeConflicto.SigueEnProceso(AVISO_EN_PROCESO_EN_LINEA, forma != MetodoPago.EFECTIVO)
    SalidaDeCobro.NO_SALIO -> PlanDeConflicto.RearmarVenta(avisoDeVentaFallida(forma), forma != MetodoPago.EFECTIVO)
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

// ───────────────────────── Lo ya confirmado de UNA venta: un reintento manda exactamente eso ─────────────────────────

/**
 * Lo que el cajero confirmó con el cliente cuando el total subió (la diferencia YA se cobró: en la terminal o en efectivo). Si luego se
 * pierde la respuesta (sin señal) o la venta falla (`ORDER_FAILED`), el siguiente «Cobrar» NO puede volver a mandar el total viejo:
 * el servidor volvería a pedir la diferencia y se cobraría dos veces, o al cancelar se devolvería de menos. Vale mientras la venta sea
 * la misma ([firma]).
 */
data class ConfirmacionDeTotal(
    val firma: String,
    /** El total nuevo: es el `expectedTotal` del reenvío. */
    val total: Double,
    /** Lo que se debe en efectivo con el total nuevo (en mixto, `total − tarjeta`); null en tarjeta. */
    val efectivoDebido: Double?,
    /** El efectivo recibido, ya subido lo que hacía falta; null en tarjeta. */
    val efectivoRecibido: Double?,
    val mixto: Boolean,
)

/** Lo que se manda en este cobro: lo confirmado si lo hay, y si no lo que el cajero ve en pantalla. */
data class CobroDelIntento(
    val total: Double,
    /** `expectedTotal` de la petición. */
    val esperado: Double,
    val efectivoDebido: Double?,
    val efectivoRecibido: Double?,
    val mixto: Boolean,
    /** ¿Sale de un total ya confirmado con el cliente (y no de la cotización de pantalla)? */
    val confirmado: Boolean,
)

/** El efectivo de un reenvío confirmado: lo debido ya está cubierto (`falta` = 0). Null en tarjeta. */
fun CobroDelIntento.cambioConfirmado(): CambioEfectivo? {
    if (!confirmado) return null
    val recibido = efectivoRecibido ?: return null
    val debido = efectivoDebido ?: total
    return CambioEfectivo(total = debido, recibido = recibido, cambio = redondear2(maxOf(0.0, recibido - debido)), falta = 0.0)
}

/** La venta que se manda: en pago mixto con total confirmado el efectivo es lo que se debe ahora (la tarjeta queda igual). */
fun CobroDelIntento.ventaParaEnviar(venta: PosVenta): PosVenta =
    if (confirmado && mixto && efectivoDebido != null) venta.copy(efectivoMixto = efectivoDebido) else venta

fun confirmacionDeTotal(firma: String, venta: InstantaneaDeVenta, conflicto: ConflictoDeCobro.TotalCambiado): ConfirmacionDeTotal {
    val r = reenvioTrasConfirmar(venta, conflicto)
    return ConfirmacionDeTotal(firma, r.totalEsperado, r.efectivoDebido, r.efectivoRecibido, mixto = venta.forma == MetodoPago.MIXTO)
}

/**
 * El intento de cobro de la venta en curso: su `clientSaleId` (la misma mientras la venta no cambie, para no cobrar doble) y el total
 * que el cajero ya confirmó. Lógica pura: el ViewModel solo lo consulta.
 */
class IntentoDeCobro {
    private var firma: String? = null
    private var clave: String? = null

    var confirmacion: ConfirmacionDeTotal? = null
        private set

    /** La `clientSaleId` de esta venta; si la venta cambió (otra firma) se pide una nueva con [nueva]. */
    fun clave(firma: String, nueva: () -> String): String {
        val actual = clave
        if (actual != null && this.firma == firma) return actual
        return nueva().also {
            this.firma = firma
            clave = it
        }
    }

    fun claveActual(): String? = clave

    /** El cajero confirmó el total nuevo: de aquí en adelante un reintento de la misma venta manda esto. */
    fun confirmar(c: ConfirmacionDeTotal) {
        confirmacion = c
    }

    /** Lo que se manda ahora. Una confirmación de otra venta (otra firma) se olvida. */
    fun cobro(firma: String, totalVisto: Double, esperadoVisto: Double): CobroDelIntento {
        if (confirmacion?.firma != firma) confirmacion = null
        val c = confirmacion
            ?: return CobroDelIntento(totalVisto, esperadoVisto, null, null, mixto = false, confirmado = false)
        return CobroDelIntento(c.total, c.total, c.efectivoDebido, c.efectivoRecibido, c.mixto, confirmado = true)
    }

    /**
     * El servidor no dejó orden (`ORDER_FAILED`, un rechazo definitivo): el siguiente cobro es otra venta, con otra clave. Lo ya
     * confirmado se conserva: la terminal cobró ese total y la venta sigue siendo la misma.
     */
    fun ventaNueva() {
        firma = null
        clave = null
    }

    /** La venta terminó, se canceló o se devolvió: no queda nada. */
    fun terminar() {
        firma = null
        clave = null
        confirmacion = null
    }
}
