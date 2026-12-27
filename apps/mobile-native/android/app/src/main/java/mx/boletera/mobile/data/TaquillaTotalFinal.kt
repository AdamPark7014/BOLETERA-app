package mx.boletera.mobile.data

import org.json.JSONObject

// Ronda 5 del capataz (TQ-A4-01, 02 y 03): el cobro mostraba una cifra y el servidor registraba otra. Una sola fuente de
// verdad: el total que da el servidor para la orden de TAQUILLA, con la forma de pago con la que se va a cobrar.
//
//  - La cotización viaja con `channel: TAQUILLA` y `paymentMethod` (CASH en efectivo y mixto, CARD en tarjeta): sin canal
//    el servidor ponía los cargos de la web y el cajero cobraba de más.
//  - Con tarjeta o mixto el cajero teclea una cifra en la terminal del banco y eso no se deshace desde la app. Por eso la
//    cifra no se enseña ni se registra hasta que el servidor la calcule para ESTA venta y ESTA forma de pago (vale 2 min).
//  - Ronda 7 (A6-TAQUILLA-01 a 04): una COTIZACIÓN no es la ORDEN. La pantalla nunca dice «confirmado» sobre una cotización
//    (la orden no existe hasta registrar la venta) y, ya creada la orden, TODO sale de su total: el cambio es
//    `entregado − total de la orden` y el del servidor solo sirve para contrastarlo (si difieren manda la cuenta de la orden
//    y se avisa una vez). Con pago mixto el servidor ajusta el efectivo (`cashDue`) cuando la tarjeta ya cobró.

/** `paymentMethod` de la cotización del carrito: la tarjeta pide el suyo (CARD); efectivo y mixto, CASH. */
fun formaDeCotizacion(metodo: MetodoPago): String = if (metodo == MetodoPago.TARJETA) "CARD" else "CASH"

/**
 * De qué forma es la cifra en pantalla. El mixto no comparte la del efectivo: con precio por forma de pago cuesta distinto
 * (el ensayo lo cotiza con tarjeta) y al cambiar de uno a otro hay que volver a pedirla.
 */
fun familiaDeCotizacion(metodo: MetodoPago): String = if (metodo == MetodoPago.MIXTO) "MIXED" else formaDeCotizacion(metodo)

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
    "${venta.eventId}|${venta.offerId}|${venta.cantidad}|${familiaDeCotizacion(venta.metodo)}|" +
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

/** Textos del total que calcula el servidor para la venta (una cotización: la orden se crea al registrar el cobro). */
object TotalConfirmado {
    const val CONFIRMANDO = "Calculando el total con el servidor…"
    const val NO_SE_PUDO = "No pudimos calcular el total con el servidor."
    const val BOTON_CONFIRMANDO = "Calculando el total…"
    const val TARDA = "El servidor está tardando en dar el total."

    /** Cuánto se espera callado antes de decir [TARDA] y ofrecer «Reintentar». */
    const val TARDA_MS = 5_000L
    const val BOTON_SIN_CONFIRMAR = "Total sin calcular"
    const val FALTA_CONFIRMAR = "Calcula el total con el servidor antes de registrar el cobro."
    const val ESPERA = "Espera a que el servidor calcule el total antes de cobrar en la terminal del banco."
    const val NO_SUMAN =
        "El total de la orden ya no coincide con las partes del pago. No se registró nada: no cobres en la terminal " +
            "hasta que se calcule el total otra vez."

    /** La cotización NO es la orden: el total final lo fija la orden al registrarse (nunca se llama «confirmado»). */
    const val CALCULADO = "Total calculado por el servidor. La orden fija el total final al registrar la venta."

    /** La línea corta bajo «Total a cobrar» cuando el servidor ya calculó el total (con su palomita). Nunca «confirmado». */
    const val CALCULADO_CORTO = "Total calculado por el servidor"

    /** Lo que se dice junto a la cifra de la terminal: lo cotizado vale hasta que la orden diga otra cosa. */
    const val LA_ORDEN_MANDA = "Si el total final de la orden cambia, la pantalla te dice cuánto ajustar."

    /** El total cambió entre que la persona lo vio y el envío: no se registra nada (iOS 366d8ab). */
    fun cambioMientrasConfirmaba(esperado: Double, ahora: Double): String =
        "El total cambió a ${dinero(ahora)} (calculaste ${dinero(esperado)}). No se registró nada: revisa la cifra y calcula otra vez."

    fun tituloDeCambio(ahora: Double): String = "El total cambió: ahora son ${dinero(ahora)}"

    /** `tarjeta`: en mixto, la parte que iría a la terminal. Nunca pide pasar la tarjeta: falta confirmar. */
    fun detalleDeCambio(antes: Double, tarjeta: Double? = null): String =
        "Antes decía ${dinero(antes)}. No se tocó la terminal: revísalo con la persona antes de seguir." +
            (tarjeta?.let { " En tarjeta van ${dinero(it)}." } ?: "")

    /** El servidor calculó otra cifra que la que se enseñaba. */
    fun avisoDeCambio(antes: Double, ahora: Double, enTerminal: Double, esParteDeTarjeta: Boolean): String =
        "${tituloDeCambio(ahora)}. ${detalleDeCambio(antes, enTerminal.takeIf { esParteDeTarjeta })}"

    /** ¿El error del servidor es el de las partes del pago que no suman la orden? */
    fun esPartesNoSuman(mensaje: String?): Boolean {
        val m = sinAcentos(mensaje.orEmpty()).lowercase()
        return "no suman" in m
    }

    /**
     * ¿La tarjeta ya cobró más que la venta? El servidor anuló la orden y pide cancelar ese cobro en la terminal
     * («…la tarjeta cobró $X y la venta es de $Y. Cancela ese cobro en la terminal.»): es un incidente, no un reintento.
     */
    fun esTarjetaCobroDeMas(mensaje: String?): Boolean {
        val m = sinAcentos(mensaje.orEmpty()).lowercase()
        return "no suman" in m && ("tarjeta cobro" in m || "cancela ese cobro" in m)
    }

    /** Lo que ve el cajero cuando la tarjeta cobró de más: sin orden, con la cifra a cancelar y sin «Reintentar». */
    fun avisoTarjetaDeMas(mensajeServidor: String): String =
        "No se registró la venta. $mensajeServidor Cancela ese cobro en la terminal y vuelve a cobrar con el total de la pantalla."
}

/** El servidor ya no conoce la terminal guardada: 400 o 404 «Terminal no encontrada», o `code` TERMINAL_NOT_FOUND. */
fun esTerminalDesconocida(codigo: Int, errorCode: String?, mensaje: String?): Boolean {
    if (codigo != 400 && codigo != 404) return false
    if (errorCode == "TERMINAL_NOT_FOUND") return true
    val m = sinAcentos(mensaje.orEmpty())
    return "terminal no encontrada" in m || "terminal not found" in m
}

/** Turno de la caja (A6-TAQUILLA-04, API 19-12): el cobro exige un turno ACTIVO de este cajero en esta terminal. */
object TurnoDeCaja {
    const val SIN_TURNO = "No hay un turno activo en esta caja. Abre turno para cobrar."
    const val SIN_TURNO_TARJETA =
        "No hay un turno activo en esta caja. Abre turno y registra esta venta: la tarjeta ya cobró, no la cobres otra vez."
    const val BOTON_ABRIR = "Abrir turno"

    /**
     * `POST taquilla/checkout` sin turno responde (taquilla-pos.service.ts): 400 «Abre tu turno en esta terminal antes de
     * vender.», 400 «El turno está cerrado. Abre uno nuevo para vender.», 403 «Ese turno es de otro cajero.» y, de otras
     * rutas, 400 «Session not found».
     */
    fun esSinTurnoActivo(codigo: Int, mensaje: String?): Boolean {
        val m = sinAcentos(mensaje.orEmpty())
        return when (codigo) {
            400 -> "abre tu turno" in m || "el turno esta cerrado" in m || "session not found" in m || "turno no encontrado" in m
            403 -> "turno es de otro cajero" in m
            else -> false
        }
    }
}

/**
 * Cuenta de cierre de una venta contra el total FINAL de la ORDEN que devolvió el servidor.
 *
 * - `entregado`: el efectivo que dio la persona (en mixto, solo la parte en efectivo). Null si no pagó en efectivo.
 * - `efectivoADevolver`… `cambio`: SIEMPRE `entregado − lo que se debe en efectivo` con el total de la orden. El `cambio` que
 *   manda el servidor solo se contrasta: si difiere (una API vieja calculó sobre la cotización) manda la cuenta de la orden,
 *   `cambioDelServidor` guarda lo que dijo y `aviso` lo avisa una sola vez (A6-TAQUILLA-03).
 * - `debidoEnEfectivo`: lo que la orden pide en efectivo (el total; en mixto, `cashDue` del servidor). Null sin efectivo.
 * - `falta`: lo que falta cobrar si lo entregado no alcanza.
 * - `aviso`: lo que hay que hacer si lo cobrado difiere de lo que se enseñó. Null si todo coincide.
 */
data class CierreDeVenta(
    val totalFinal: Double,
    val entregado: Double?,
    val cambio: Double?,
    val falta: Double,
    val aviso: String?,
    val debidoEnEfectivo: Double? = null,
    val cambioDelServidor: Double? = null,
    /** El cambio que dijo el servidor no es entregado − total de la orden: se usó la cuenta de la orden. */
    val servidorDifiere: Boolean = false,
)

fun cierreDeVenta(
    metodo: MetodoPago,
    cortesia: Boolean,
    totalCotizado: Double,
    totalFinal: Double,
    recibido: Double?,
    efectivoMixto: Double?,
    cambioServidor: Double?,
    /** `cashDue` de la respuesta: lo que la orden pide en efectivo (total − tarjeta). Null si la API no lo manda. */
    cashDue: Double? = null,
): CierreDeVenta {
    val cotizado = redondear2(totalCotizado)
    // Un total vacío o en cero del servidor no es un total: se queda el cotizado.
    val final = if (totalFinal > 0.004) redondear2(totalFinal) else cotizado
    if (cortesia) return CierreDeVenta(final, null, null, 0.0, null)
    val hayDiferencia = Math.abs(final - cotizado) > 0.009
    val base = "El total final fue ${dinero(final)} y no ${dinero(cotizado)}. "
    val delServidor = cambioServidor?.let { redondear2(it) }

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
            if (cashDue != null) {
                // La tarjeta ya cobró lo que se tecleó en la terminal: el servidor ajusta el EFECTIVO (total − tarjeta).
                val debido = redondear2(maxOf(0.0, cashDue))
                val tarjeta = redondear2(maxOf(0.0, final - debido))
                val cambio = redondear2(maxOf(0.0, entregado - debido))
                val falta = redondear2(maxOf(0.0, debido - entregado))
                val difiere = delServidor != null && Math.abs(delServidor - cambio) > 0.009
                val ajustado = Math.abs(debido - efectivo) > 0.009
                val cola = when {
                    cambio > 0.009 -> " Devuelve ${dinero(cambio)} de cambio."
                    falta > 0.009 -> " Faltan ${dinero(falta)} por recibir en efectivo."
                    else -> ""
                }
                val aviso = when {
                    hayDiferencia ->
                        base + "La tarjeta ya cobró ${dinero(tarjeta)}: el efectivo a recibir quedó en ${dinero(debido)}." + cola
                    ajustado -> "El efectivo a recibir quedó en ${dinero(debido)}." + cola
                    else -> null
                }
                CierreDeVenta(
                    totalFinal = final,
                    entregado = entregado,
                    cambio = cambio,
                    falta = falta,
                    aviso = unirAvisos(aviso, if (difiere) avisoDeCambioDistinto(delServidor!!, cambio) else null),
                    debidoEnEfectivo = debido,
                    cambioDelServidor = delServidor,
                    servidorDifiere = difiere,
                )
            } else {
                // Una API anterior (sin `cashDue`) rechazaba el mixto que no sumaba: lo que llega aquí sumaba.
                val tarjeta = redondear2(maxOf(0.0, final - efectivo))
                val calculado = redondear2(maxOf(0.0, entregado - efectivo))
                val cambio = calculado
                val difiere = delServidor != null && Math.abs(delServidor - calculado) > 0.009
                CierreDeVenta(
                    totalFinal = final,
                    entregado = entregado,
                    cambio = cambio,
                    falta = redondear2(maxOf(0.0, efectivo - entregado)),
                    aviso = unirAvisos(
                        if (hayDiferencia) base + "En la terminal cobra solo la parte de tarjeta: ${dinero(tarjeta)}." else null,
                        if (difiere) avisoDeCambioDistinto(delServidor!!, cambio) else null,
                    ),
                    debidoEnEfectivo = efectivo,
                    cambioDelServidor = delServidor,
                    servidorDifiere = difiere,
                )
            }
        }
        MetodoPago.EFECTIVO -> {
            // Lo que entregó la persona se define contra lo que se le cotizó: «exacto» era el total cotizado, no el final.
            val entregado = recibido ?: cotizado
            // El cambio es lo entregado menos el total de la ORDEN, nunca el de la cotización ni el que diga el servidor.
            val cambio = redondear2(maxOf(0.0, entregado - final))
            val falta = redondear2(maxOf(0.0, final - entregado))
            val difiere = delServidor != null && Math.abs(delServidor - cambio) > 0.009
            val aviso = when {
                hayDiferencia && falta > 0.009 ->
                    base + "Recibiste ${dinero(entregado)}: faltan ${dinero(falta)} por cobrar."
                hayDiferencia && cambio > 0.009 ->
                    base + "Recibiste ${dinero(entregado)}: devuelve ${dinero(cambio)}."
                hayDiferencia -> base.trim()
                else -> null
            }
            CierreDeVenta(
                totalFinal = final,
                entregado = entregado,
                cambio = cambio,
                falta = falta,
                aviso = unirAvisos(aviso, if (difiere) avisoDeCambioDistinto(delServidor!!, cambio) else null),
                debidoEnEfectivo = final,
                cambioDelServidor = delServidor,
                servidorDifiere = difiere,
            )
        }
    }
}

/** El servidor y la cuenta de la orden no coinciden: manda la cuenta de la orden y se dice una sola vez. */
internal fun avisoDeCambioDistinto(delServidor: Double, calculado: Double): String =
    "El servidor calculó otro cambio (${dinero(delServidor)}). Devuelve ${dinero(calculado)}: lo recibido menos el total de la orden."

/** Junta avisos con un espacio, sin renglones vacíos. */
internal fun unirAvisos(primero: String?, segundo: String?): String? =
    listOfNotNull(primero?.trim()?.takeIf { it.isNotEmpty() }, segundo?.trim()?.takeIf { it.isNotEmpty() })
        .joinToString(" ")
        .ifEmpty { null }
