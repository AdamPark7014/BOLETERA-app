package mx.boletera.mobile.data

import org.json.JSONObject

// Ronda 5 del capataz (TQ-A4-01, 02 y 03): el cobro mostraba una cifra y el servidor registraba otra. Una sola fuente de
// verdad: el total que da el servidor para la orden de TAQUILLA, con la forma de pago con la que se va a cobrar.
//
//  - La cotización viaja con `channel: TAQUILLA` y `paymentMethod` (CASH en efectivo y mixto, CARD en tarjeta): sin canal
//    el servidor ponía los cargos de la web y el cajero cobraba de más.
//  - Con tarjeta o mixto el cajero teclea una cifra en la terminal del banco y eso no se deshace desde la app. Por eso la
//    cifra no se enseña ni se registra hasta que el servidor la confirme para ESTA venta y ESTA forma de pago.
//  - El cambio lo calcula el servidor al crear la orden; la pantalla de éxito enseña ese y avisa si difiere de lo cotizado.

/** Forma de pago de la cotización: efectivo y mixto comparten total (CASH); la tarjeta pide el suyo (CARD). */
fun formaDeCotizacion(metodo: MetodoPago): String = if (metodo == MetodoPago.TARJETA) "CARD" else "CASH"

/** Cuerpo de `POST pricing/calculate-cart` de la taquilla: el de la web más canal y forma de pago. */
internal fun cuerpoDeCotizacion(
    eventId: String,
    offerId: String,
    cantidad: Int,
    tipos: Map<String, Int>,
    codigoPromo: String,
    metodo: MetodoPago,
): JSONObject {
    val cuerpo = cartQuoteBody(eventId, offerId, cantidad, tipos)
        .put("channel", "TAQUILLA")
        .put("paymentMethod", formaDeCotizacion(metodo))
    if (codigoPromo.isNotBlank()) cuerpo.put("promotionCode", codigoPromo.trim())
    return cuerpo
}

/**
 * Lo que identifica una cotización: si la venta cambia (zona, cantidad, tipos, código, forma de pago) deja de valer.
 * El efectivo de un mixto NO entra: tecleaste otro monto y el total sigue siendo el mismo.
 */
fun claveDeCotizacion(venta: PosVenta): String =
    "${venta.eventId}|${venta.offerId}|${venta.cantidad}|${formaDeCotizacion(venta.metodo)}|" +
        venta.tipos.filterValues { it > 0 }.toSortedMap().entries.joinToString(",") { "${it.key}=${it.value}" } +
        "|c=${venta.cortesia}|p=${venta.codigoPromo}"

/** ¿La cifra de la terminal del banco depende de una cotización fresca del servidor? (tarjeta y mixto; la cortesía no cobra). */
fun exigeTotalConfirmado(metodo: MetodoPago, cortesia: Boolean): Boolean =
    !cortesia && (metodo == MetodoPago.TARJETA || metodo == MetodoPago.MIXTO)

/**
 * Cuánto vale una confirmación del servidor (iOS daeb899/366d8ab, TQ5-01): el precio de una zona puede cambiar con la
 * ocupación, así que una cifra confirmada hace más de 2 minutos deja de ser «confirmada». Con la hoja abierta se renueva
 * sola a los 45 s (antes de vencer); si una renovación falla se reintenta a los 4 s.
 */
const val VIGENCIA_DEL_TOTAL_MS = 120_000L
const val RENOVAR_TOTAL_CADA_MS = 45_000L
const val REINTENTO_TRAS_FALLA_MS = 4_000L

/** ¿La confirmación de [momentoMs] sigue valiendo en [ahoraMs]? (0 = nunca se confirmó). */
fun confirmacionVigente(momentoMs: Long, ahoraMs: Long): Boolean =
    momentoMs > 0 && ahoraMs - momentoMs in 0 until VIGENCIA_DEL_TOTAL_MS

/** ¿Toca pedir otra confirmación? Si nunca hubo, si ya venció o si ya pasaron los 45 s de la última. */
fun tocaRenovarTotal(momentoMs: Long, ahoraMs: Long): Boolean =
    !confirmacionVigente(momentoMs, ahoraMs) || ahoraMs - momentoMs >= RENOVAR_TOTAL_CADA_MS

/** Textos de la confirmación del total con el servidor. */
object TotalConfirmado {
    const val CONFIRMANDO = "Confirmando el total con el servidor…"
    const val NO_SE_PUDO = "No pudimos confirmar el total con el servidor."
    const val BOTON_CONFIRMANDO = "Confirmando el total…"
    const val BOTON_SIN_CONFIRMAR = "Total sin confirmar"
    const val FALTA_CONFIRMAR = "Confirma el total con el servidor antes de registrar el cobro."
    const val ESPERA = "Espera a que se confirme el total antes de cobrar en la terminal del banco."
    const val NO_SUMAN =
        "El total de la orden ya no coincide con las partes del pago. No se registró nada: no cobres en la terminal " +
            "hasta que se confirme el total otra vez."

    /** El total cambió entre que la persona lo vio y el envío: no se registra nada (iOS 366d8ab). */
    fun cambioMientrasConfirmaba(esperado: Double, ahora: Double): String =
        "El total cambió a ${dinero(ahora)} (confirmaste ${dinero(esperado)}). No se registró nada: revisa la cifra y confirma otra vez."

    fun confirmado(total: Double): String = "Total confirmado por el servidor: ${dinero(total)}"

    /**
     * El servidor confirmó otra cifra que la que se enseñaba. `enTerminal` es lo que se teclea en la terminal del banco:
     * con tarjeta, el total; en mixto, solo la parte de tarjeta (el efectivo se cobra aparte).
     */
    fun avisoDeCambio(antes: Double, ahora: Double, enTerminal: Double, esParteDeTarjeta: Boolean): String {
        val base = "El servidor confirmó otro total: ${dinero(ahora)} y no ${dinero(antes)}. "
        return if (esParteDeTarjeta) {
            base + "En la terminal cobra solo la parte de tarjeta: ${dinero(enTerminal)}."
        } else {
            base + "Cobra ${dinero(enTerminal)} en la terminal."
        }
    }

    /** ¿El error del servidor es el de las partes del pago que no suman la orden? */
    fun esPartesNoSuman(mensaje: String?): Boolean {
        val m = sinAcentos(mensaje.orEmpty()).lowercase()
        return "no suman" in m
    }
}

/**
 * Cuenta de cierre de una venta contra el total FINAL que devolvió el servidor.
 *
 * - `entregado`: el efectivo que dio la persona (en mixto, solo la parte en efectivo). Null si no pagó en efectivo.
 * - `cambio`: lo que se devuelve (el del servidor si lo mandó; si no, `entregado − totalFinal`). Null sin efectivo.
 * - `falta`: lo que falta cobrar si el total final salió más alto que lo entregado.
 * - `aviso`: lo que hay que hacer si lo cobrado difiere de lo que se enseñó. Null si todo coincide.
 */
data class CierreDeVenta(
    val totalFinal: Double,
    val entregado: Double?,
    val cambio: Double?,
    val falta: Double,
    val aviso: String?,
)

fun cierreDeVenta(
    metodo: MetodoPago,
    cortesia: Boolean,
    totalCotizado: Double,
    totalFinal: Double,
    recibido: Double?,
    efectivoMixto: Double?,
    cambioServidor: Double?,
): CierreDeVenta {
    val cotizado = redondear2(totalCotizado)
    // Un total vacío o en cero del servidor no es un total: se queda el cotizado.
    val final = if (totalFinal > 0.004) redondear2(totalFinal) else cotizado
    if (cortesia) return CierreDeVenta(final, null, null, 0.0, null)
    val hayDiferencia = Math.abs(final - cotizado) > 0.009
    val base = "El total final fue ${dinero(final)} y no ${dinero(cotizado)}. "

    return when (metodo) {
        MetodoPago.TARJETA -> CierreDeVenta(
            totalFinal = final,
            entregado = null,
            cambio = null,
            falta = 0.0,
            aviso = if (hayDiferencia) base + "Ajusta el cobro de la terminal de tarjeta a ${dinero(final)}." else null,
        )
        MetodoPago.MIXTO -> {
            val efectivo = efectivoMixto ?: 0.0
            val entregado = recibido ?: efectivo
            val tarjeta = redondear2(maxOf(0.0, final - efectivo))
            val calculado = redondear2(maxOf(0.0, entregado - efectivo))
            CierreDeVenta(
                totalFinal = final,
                entregado = entregado,
                cambio = cambioServidor?.let { redondear2(it) } ?: calculado,
                falta = redondear2(maxOf(0.0, efectivo - entregado)),
                aviso = if (hayDiferencia) base + "En la terminal cobra solo la parte de tarjeta: ${dinero(tarjeta)}." else null,
            )
        }
        MetodoPago.EFECTIVO -> {
            // Lo que entregó la persona se define contra lo que se le cotizó: «exacto» era el total cotizado, no el final.
            val entregado = recibido ?: cotizado
            val calculado = redondear2(maxOf(0.0, entregado - final))
            val falta = redondear2(maxOf(0.0, final - entregado))
            val cambio = cambioServidor?.let { redondear2(it) } ?: calculado
            val aviso = when {
                hayDiferencia && falta > 0.009 ->
                    base + "Recibiste ${dinero(entregado)}: faltan ${dinero(falta)} por cobrar."
                hayDiferencia && cambio > 0.009 ->
                    base + "Recibiste ${dinero(entregado)}: devuelve ${dinero(cambio)}."
                hayDiferencia -> base.trim()
                // El servidor calculó otro cambio que la pantalla: manda el del servidor.
                Math.abs(cambio - calculado) > 0.009 ->
                    "El servidor calculó el cambio: devuelve ${dinero(cambio)}."
                else -> null
            }
            CierreDeVenta(final, entregado, cambio, falta, aviso)
        }
    }
}
