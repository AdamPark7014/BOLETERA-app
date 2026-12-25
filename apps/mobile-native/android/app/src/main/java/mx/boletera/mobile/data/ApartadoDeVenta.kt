package mx.boletera.mobile.data

import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.job
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Qué hacer al tocar «Cobrar» según lo que hay apartado. */
enum class AlCobrar { COBRAR, REAPARTAR, BLOQUEAR }

/** Lo que contesta el servidor al preguntar por el apartado propio o al pedir renovarlo. */
sealed interface EnServidor {
    data class Vivo(val apartado: PosApartado) : EnServidor

    /** Ya no es un apartado de esta caja (venció, se soltó o ya se vendió): se puede pedir otro. */
    data object Muerto : EnServidor

    /** No se alarga o no se sabe: NO se suelta; corre el reloj que había. */
    data class Conservar(val volverAProbar: Boolean) : EnServidor
}

/** Lo que quedó de lo pendiente al reabrir: con cuál se sigue, cuáles se sueltan y de cuáles no hubo respuesta. */
data class Retomado(val sigue: PosApartado?, val porSoltar: List<PosApartado>, val enDuda: List<PosApartado>)

/** Apartar y soltar van en fila: nada se pide mientras lo anterior sigue en el aire (cerrar y reabrir el cobro muy rápido). */
class FilaDeApartado {
    private val candado = Mutex()
    suspend fun <T> enFila(paso: suspend () -> T): T = candado.withLock { paso() }
}

/**
 * Lo apartado y lo que se cobra tienen que ser LA MISMA venta (función, zona, cantidad y asientos). El API contesta 400
 * `HOLDS_MISMATCH` si no cuadran, así que la app nunca manda `holdIds` de otra venta: se sueltan y se apartan los suyos, y si
 * no se puede, no se cobra. Mismo contrato que iOS (`ApartadoDeVenta`).
 */
object ApartadoDeVenta {
    const val CAMBIO = "La venta cambió: se están apartando sus lugares. Revisa y toca «Cobrar» otra vez."
    const val SIN_APARTAR_TRAS_CAMBIO =
        "La venta cambió y no se pudieron apartar sus lugares. No se puede cobrar: cierra el cobro y vuelve a abrirlo."
    const val SIN_CONFIRMAR =
        "No pudimos confirmar con el servidor los lugares que quedaron apartados en esta caja. Revisa la señal, cierra el cobro y vuelve a abrirlo."

    /**
     * Lo que se intentó soltar y el servidor no confirmó. Antes de pedir lugares otra vez se vuelve a soltar (el API acepta soltar
     * dos veces) y NUNCA se reutiliza como apartado: la respuesta pudo perderse y el lugar ya no ser de esta caja. Devuelve lo que
     * sigue sin confirmar; lo vencido ya se soltó solo.
     */
    suspend fun soltarPendientes(
        pendientes: List<PosApartado>,
        ahoraMs: Long,
        soltar: suspend (List<String>) -> Unit,
    ): List<PosApartado> = pendientes.filter { !it.vencido(ahoraMs) && TaquillaApartados.devolver(it.holdIds, soltar) != null }

    private val MUERTOS = setOf("HOLD_EXPIRED", "HOLD_NOT_YOURS", "HOLD_CONVERTED")

    suspend fun preguntar(pedir: suspend () -> PosApartado): EnServidor = try {
        EnServidor.Vivo(pedir())
    } catch (e: CancellationException) {
        throw e
    } catch (e: Throwable) {
        val api = e as? ApiException
        when {
            api?.errorCode in MUERTOS -> EnServidor.Muerto
            // 404: API anterior sin la ruta. Tope o pagando: insistir no cambia nada.
            api?.code == 404 || api?.errorCode == "HOLD_RENEW_LIMIT" || api?.errorCode == "SEAT_PAYING" ->
                EnServidor.Conservar(volverAProbar = false)
            else -> EnServidor.Conservar(volverAProbar = true)
        }
    }

    /**
     * Al reabrir: lo que quedó sin soltar de ESTA venta se consulta antes de tocarlo y, si vive (o el API todavía no sabe
     * contestar), se sigue con él en vez de soltarlo y pedir otro. Lo de otra venta, lo vencido y lo que el servidor ya
     * rechazó (sin `venta`) se sueltan como siempre.
     */
    suspend fun retomar(
        pendientes: List<PosApartado>,
        venta: String,
        ahoraMs: Long,
        consultar: suspend (List<String>) -> PosApartado,
    ): Retomado {
        var sigue: PosApartado? = null
        val porSoltar = mutableListOf<PosApartado>()
        val enDuda = mutableListOf<PosApartado>()
        for (lote in pendientes) {
            if (sigue != null || lote.venta != venta || lote.vencido(ahoraMs)) {
                porSoltar += lote
                continue
            }
            when (val r = preguntar { consultar(lote.holdIds) }) {
                is EnServidor.Vivo -> sigue = r.apartado.copy(venta = venta)
                EnServidor.Muerto -> Unit
                is EnServidor.Conservar -> if (r.volverAProbar) enDuda += lote else sigue = lote
            }
        }
        return Retomado(sigue, porSoltar, enDuda)
    }

    fun clave(sessionId: String, eventId: String, offerId: String, cantidad: Int, asientos: List<String>): String =
        "$sessionId|$eventId|$offerId|$cantidad|${asientos.sorted()}"

    /** Los ids que se pueden mandar con esta venta: solo si se apartaron para ella. */
    fun holdIds(apartado: PosApartado?, claveApartada: String, claveVenta: String): List<String> =
        if (apartado != null && claveApartada == claveVenta) apartado.holdIds else emptyList()

    /**
     * ¿Lo elegido está garantizado por lo que esta caja ya apartó? Entonces «libres» (que ya descuenta esos lugares) no puede
     * quitar la zona ni bajar la cantidad a media venta.
     */
    fun eleccionAsegurada(cobroAbierto: Boolean, hayApartado: Boolean, claveApartada: String, claveVenta: String?): Boolean =
        cobroAbierto && hayApartado && claveApartada == claveVenta

    /** `cambioPendiente`: la venta cambió con lugares apartados y todavía no se apartan los suyos. */
    fun alCobrar(hayApartado: Boolean, claveApartada: String, claveVenta: String, cambioPendiente: Boolean): AlCobrar = when {
        hayApartado && claveApartada != claveVenta -> AlCobrar.REAPARTAR
        !hayApartado && cambioPendiente -> AlCobrar.BLOQUEAR
        else -> AlCobrar.COBRAR
    }

    /** El servidor dijo que los apartados mandados no son los lugares de la venta. */
    fun noSonLosLugares(e: Throwable): Boolean =
        (e as? ApiException)?.let { it.code == 400 && it.errorCode == "HOLDS_MISMATCH" } ?: false

    /**
     * Pide el apartado sin cortar la petición a medias. Si cuando contesta ya no es de nadie (se cerró el cobro o la venta
     * cambió: el trabajo que lo pidió está cancelado), se devuelve ahí mismo y no se entrega: antes podía caer en la hoja
     * recién abierta, con otra cantidad u otra zona.
     */
    suspend fun pedirVigente(pedir: suspend () -> PosApartado, devolver: suspend (PosApartado) -> Unit): PosApartado? {
        val trabajo = currentCoroutineContext().job
        return withContext(NonCancellable) {
            val apartado = pedir()
            if (trabajo.isActive) {
                apartado
            } else {
                devolver(apartado)
                null
            }
        }
    }
}
