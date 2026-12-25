package mx.boletera.mobile.data

import java.time.Instant
import kotlin.coroutines.cancellation.CancellationException

/*
 * De quién es el apartado. `POST orders` solo cobra lo que apartó quien compra: la misma sesión de invitado (`x-session-id`)
 * o la misma cuenta. La sesión con la que se apartó manda en TODA la compra, también si la persona entra a su cuenta a la mitad
 * o si el teléfono ya guardó otra. Sin pantalla ni red, para poder probarlo (ApartadoDeCompraTest).
 */

/**
 * El reloj del pago es el del servidor. `GET inventory/holds/status` dice cuánto le queda al apartado propio sin alargarlo y
 * con eso se rehace `expiresAt` en el reloj de este teléfono. Con un API anterior (404) o sin señal se deja el que había.
 */
suspend fun vencimientoDelServidor(actual: String?, ahoraMs: () -> Long, ttlSegundos: suspend () -> Int): String? = try {
    val segundos = ttlSegundos().coerceAtLeast(0)
    Instant.ofEpochMilli(ahoraMs() + segundos * 1000L).toString()
} catch (e: CancellationException) {
    throw e
} catch (e: Throwable) {
    if ((e as? ApiException)?.errorCode == "HOLD_EXPIRED") Instant.ofEpochMilli(ahoraMs()).toString() else actual
}

/**
 * Lo que va alrededor de `POST orders`. Con cuenta primero se toca la cuenta (`GET auth/me`): si el token de acceso venció, el
 * cliente lo renueva solo ante el 401. `POST orders` no contesta 401 (con un token vencido crearía la orden como invitado y no
 * saldría en Mis boletos). Si la sesión ya no se puede renovar, [tocarCuenta] lanza y no se crea ni se cobra nada.
 */
inline fun <T> pedirConSuApartado(
    conCuenta: Boolean,
    sesionDelApartado: String?,
    tocarCuenta: () -> Unit,
    sesionVigente: () -> String?,
    crear: (sesion: String?) -> T,
): T {
    if (conCuenta) tocarCuenta()
    return crear(sesionDelApartado?.takeIf { it.isNotBlank() } ?: sesionVigente())
}

/**
 * Cuántas veces el servidor dijo «ese apartado no es tuyo» comprando un mismo evento. A la segunda ya no se ofrece elegir otra
 * vez en bucle: se sueltan los lugares y se vuelve al evento. Una orden creada lo borra.
 */
class RechazosDeApartado {
    private var evento: String? = null
    private var veces = 0

    /** Anota uno y dice si ya es repetido (segundo o más) en el mismo evento. */
    fun anotar(eventId: String): Boolean {
        if (eventId != evento) {
            evento = eventId
            veces = 0
        }
        veces++
        return veces >= 2
    }

    fun olvidar() {
        evento = null
        veces = 0
    }
}

/**
 * Los apartados de la pantalla de pago que hay que devolver a la venta al elegir otra vez: sin esto se acumulan hasta el tope de
 * 10 por sesión. Con la orden ya creada son de la orden y no se tocan.
 */
fun apartadosPorSoltar(holdIds: List<String>, conOrden: Boolean): List<String> = if (conOrden) emptyList() else holdIds
