package mx.boletera.mobile.data

import kotlin.coroutines.cancellation.CancellationException
import org.json.JSONArray
import org.json.JSONObject

// T8: apartar los lugares al abrir el cobro. Mientras el cajero cobra, ningún otro aparato (ni la web) vende esos boletos.
// El servidor guarda el apartado 5 minutos; aquí se cuenta el tiempo, se renueva antes de que venza y se libera al cancelar.
// Mismo contrato que iOS (`TaquillaApartados`): `POST taquilla/holds`, `POST taquilla/holds/release` y `holdIds` en la orden;
// `POST inventory/staff/holds/renew` alarga el mismo apartado y `GET inventory/staff/holds/status` dice cuánto le queda.

/** Lo que apartó el servidor y hasta cuándo (reloj del teléfono, en ms). `venta`: la venta para la que se pidió. */
data class PosApartado(
    val holdIds: List<String>,
    val venceMs: Long,
    val venta: String = "",
    /** Las butacas que apartó el servidor (también en venta por cantidad). Vacía = admisión general; null = no lo dijo. */
    val butacas: List<String>? = null,
) {
    fun segundosRestantes(ahoraMs: Long): Int = ((venceMs - ahoraMs) / 1000L).toInt().coerceAtLeast(0)
    fun vencido(ahoraMs: Long): Boolean = venceMs <= ahoraMs
}

/** En qué va el apartado de la venta que se está cobrando. */
sealed interface EstadoApartado {
    /** Todavía no se apartó (hoja cerrada o venta de cortesía/tarjeta sin asientos que cuidar). */
    data object Ninguno : EstadoApartado
    data object Apartando : EstadoApartado
    data class Listo(val apartado: PosApartado) : EstadoApartado

    /** Otro aparato ya tomó esos lugares: no se puede cobrar. */
    data class Ocupado(val mensaje: String) : EstadoApartado

    /** No se pudo apartar (sin señal, error del servidor): el cobro sigue, pero otro aparato podría vender esos lugares. */
    data class SinApartar(val mensaje: String) : EstadoApartado

    /** Lo apartado, o null si no hay lugares apartados ahora. */
    val activo: PosApartado? get() = (this as? Listo)?.apartado
}

object TaquillaApartados {
    /** Con menos de 90 s de vida se le pide al servidor alargar el mismo apartado. */
    const val RENOVAR_FALTANDO_S = 90

    /** Entre un intento de renovar y el siguiente (cerca del tope el servidor alarga poco: no se le insiste cada segundo). */
    const val REINTENTO_RENOVAR_MS = 15_000L

    const val RUTA_RENOVAR = "inventory/staff/holds/renew"

    fun rutaEstado(sessionId: String, ids: List<String>): String {
        fun en(v: String) = java.net.URLEncoder.encode(v, "UTF-8")
        return "inventory/staff/holds/status?ids=${en(ids.joinToString(","))}&sessionId=${en(sessionId)}"
    }

    internal fun cuerpoRenovar(sessionId: String, ids: List<String>, paraCobrar: Boolean = false): JSONObject =
        JSONObject().put("holdIds", JSONArray(ids)).put("sessionId", sessionId)
            .apply { if (paraCobrar) put("paraCobrar", true) }

    /** Lo que dura un apartado si el servidor no lo dice (300 s en el API). */
    const val SEGUNDOS_POR_OMISION = 300

    /** Del último minuto en adelante el contador se pone ámbar: el color solo acompaña, el texto lo dice igual. */
    const val ULTIMO_MINUTO_S = 60

    const val APARTANDO = "Apartando tus lugares…"
    const val SIN_APARTAR = "No pudimos apartar los lugares. En efectivo puedes cobrar, pero otro aparato podría vender esos boletos."
    const val VENCIDO = "Los lugares apartados vencieron y se volvieron a apartar. Toca «Cobrar» otra vez."

    /** Con la terminal ya abierta: «Cobrar» otra vez se leería como cobrar de nuevo la tarjeta. */
    const val VENCIDO_CON_TERMINAL =
        "Los lugares apartados vencieron y se volvieron a apartar. No cobres otra vez en la terminal: toca «Aprobada»."

    const val SIGUE_APARTADO = "Sigue apartado en esta venta."
    const val SE_LIBERA_SOLO = "No se devolvieron los lugares apartados; se liberan solos al vencer."

    /**
     * Devuelve lo apartado. Null si quedó devuelto (o no había nada); si el servidor no pudo, el aviso para el cajero: el lugar
     * sigue apartado y no se quita en silencio.
     */
    suspend fun devolver(ids: List<String>, liberar: suspend (List<String>) -> Unit): String? {
        if (ids.isEmpty()) return null
        return try {
            liberar(ids)
            null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            "${errorParaPersonal(e, "No se pudo quitar el lugar.").mensaje} $SIGUE_APARTADO"
        }
    }

    fun textoOcupado(cantidad: Int, conAsientos: Boolean = false): String = when {
        conAsientos && cantidad == 1 -> "Otro aparato ya tomó ese asiento. Vuelve al plano y elige otro."
        conAsientos -> "Otro aparato ya tomó uno de esos asientos. Vuelve al plano y elige de nuevo."
        cantidad == 1 -> "Otro aparato ya tomó ese lugar. Elige otro o cambia la zona."
        else -> "Otro aparato ya tomó esos lugares. Baja la cantidad o cambia la zona."
    }

    /**
     * Cuerpo de `POST taquilla/holds`: por zona y cantidad (`offerId` + `quantity`) o, con `asientos`, ESOS lugares (`seatIds` y sin
     * `quantity`: el servidor cuenta los asientos). Mismo contrato que iPhone.
     */
    internal fun cuerpoApartar(
        terminalId: String,
        sessionId: String,
        eventId: String,
        offerId: String,
        cantidad: Int,
        asientos: List<String> = emptyList(),
        /** Los apartados anteriores de la misma hoja: el servidor sigue contando el plazo desde el primero. */
        heredaDe: List<String> = emptyList(),
    ): JSONObject {
        val cuerpo = JSONObject()
            .put("terminalId", terminalId)
            .put("sessionId", sessionId)
            .put("eventId", eventId)
            .put("offerId", offerId)
        if (asientos.isEmpty()) cuerpo.put("quantity", cantidad) else cuerpo.put("seatIds", JSONArray(asientos))
        if (heredaDe.isNotEmpty()) cuerpo.put("heredaDe", JSONArray(heredaDe))
        return cuerpo
    }

    internal fun cuerpoLiberar(ids: List<String>): JSONObject = JSONObject().put("holdIds", JSONArray(ids))

    /** El apartado a partir de la respuesta (`{holdIds, expiresAt, ttlSeconds}`); null si el servidor no devolvió ningún id. */
    internal fun apartadoDe(raw: String, ahoraMs: Long): PosApartado? {
        val o = runCatching { JSONObject(raw) }.getOrNull() ?: return null
        val arr = o.optJSONArray("holdIds") ?: return null
        val ids = (0 until arr.length()).mapNotNull { arr.optString(it).takeIf { s -> s.isNotBlank() } }
        if (ids.isEmpty()) return null
        val ttl = o.optInt("ttlSeconds", 0).let { if (it > 0) it else SEGUNDOS_POR_OMISION }
        val butacas = o.optJSONArray("seatIds")?.let { a -> (0 until a.length()).mapNotNull { a.optString(it).takeIf { s -> s.isNotBlank() } } }
        return PosApartado(ids, ahoraMs + ttl * 1000L, butacas = butacas)
    }

    /** La respuesta de renovar o consultar: los segundos del servidor mandan, también el 0 (último segundo). */
    internal fun apartadoConTiempo(raw: String, ahoraMs: Long): PosApartado? {
        val segundos = runCatching { JSONObject(raw) }.getOrNull()?.takeIf { it.has("ttlSeconds") }?.optInt("ttlSeconds") ?: return null
        return apartadoDe(raw, ahoraMs)?.copy(venceMs = ahoraMs + segundos.coerceAtLeast(0) * 1000L)
    }

    /** ¿Toca renovar? Faltan menos de [RENOVAR_FALTANDO_S] s (o ya venció). */
    fun debeRenovar(apartado: PosApartado, ahoraMs: Long): Boolean = apartado.segundosRestantes(ahoraMs) <= RENOVAR_FALTANDO_S

    /** La caja renueva solo si la cajera sigue en el cobro: con la hoja abierta sin uso, el reloj corre. */
    fun tocaRenovar(apartado: PosApartado, ahoraMs: Long, ultimaActividadMs: Long): Boolean =
        debeRenovar(apartado, ahoraMs) && sigueEnElPago(ultimaActividadMs, ahoraMs)

    /** «Lugares apartados · 4:32». Los segundos van siempre con dos dígitos para que el reloj no baile. */
    fun etiqueta(segundos: Int): String {
        val s = segundos.coerceAtLeast(0)
        return "Lugares apartados · ${s / 60}:${(s % 60).toString().padStart(2, '0')}"
    }

    fun enUltimoMinuto(segundos: Int): Boolean = segundos <= ULTIMO_MINUTO_S

    /** 409 del servidor: «Seat … held by another user», «Only N of M tickets available…». */
    fun esOcupado(e: Throwable): Boolean = (e as? ApiException)?.code == 409

    /** 400 al cobrar con apartados que ya no existen («Some holds expired or missing», «Invalid or expired holds»). */
    fun esApartadoVencido(e: Throwable): Boolean {
        val api = e as? ApiException ?: return false
        return api.code == 400 && api.message.contains("hold", ignoreCase = true)
    }

    /**
     * ¿Esta venta aparta lugares? Solo una venta con zona y cantidad. La cortesía también aparta (el boleto existe igual); lo
     * que no aparta es una venta ya cobrada sin señal, que se manda con su propio `clientSaleId`.
     */
    fun aparta(terminalId: String?, sessionId: String?, eventId: String?, offerId: String?): Boolean =
        !terminalId.isNullOrBlank() && !sessionId.isNullOrBlank() && !eventId.isNullOrBlank() && !offerId.isNullOrBlank()
}
