package mx.boletera.mobile.data

import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.job
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Qué hacer al tocar «Cobrar» según lo que hay apartado. */
enum class AlCobrar { COBRAR, REAPARTAR, BLOQUEAR }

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
