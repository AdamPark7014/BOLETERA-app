package mx.boletera.mobile.data

import java.time.Instant

/*
 * «Mejor lugar» con varios boletos: el servidor responde `together: false` cuando no encontró lugares juntos y dio los más
 * cercanos. Eso se dice ANTES de pagar (paridad con `lib/tienda/juntos.ts` de la web): quien compra para ir en grupo decide
 * si sirve o busca otra zona. Sin pantalla, para que cada decisión tenga su prueba (LugaresJuntosTest).
 */

const val AVISO_SIN_JUNTOS = "No hay lugares juntos. Estos son los más cercanos."

/** ¿Hay que avisar? Solo con «Mejor lugar», más de un boleto y `together` explícitamente en false (null = el servidor no dijo nada). */
fun pedirAvisoSinJuntos(together: Boolean?, cantidad: Int, mejorLugar: Boolean): Boolean =
    mejorLugar && together == false && cantidad > 1

/** Los lugares apartados mientras la persona decide: sus ids, cómo se leen y cuándo vencen. */
data class SinJuntos(val holdIds: List<String>, val lugares: List<String>, val expiresAt: String?)

/** ¿Ya venció el apartado? Sin hora o con una hora ilegible no se presume vencido: el pago lo confirmará con el servidor. */
fun apartadoVencido(expiresAt: String?, ahoraMs: Long): Boolean {
    val fin = runCatching { Instant.parse(expiresAt.orEmpty().trim()).toEpochMilli() }.getOrNull() ?: return false
    return fin <= ahoraMs
}

const val AVISO_SIN_JUNTOS_VENCIO =
    "Se acabó el tiempo de estos lugares. Elige de nuevo y buscamos los mejores otra vez."

/* ── Apartar: un candado y una llave por intento ── */

/**
 * Lo que identifica un intento de apartar: qué evento, zona, cuántos, cómo (mejor lugar o libre), qué asientos y qué código. Usa lo
 * que la persona pidió, no los ids de lo apartado (esos todavía no existen): por eso quien compra 2 generales y después otros 2
 * iguales tiene que obtener un apartado NUEVO, no la repetición del primero; [LlavesDeApartado.cerrar] lo garantiza.
 */
fun huellaDeApartado(eventId: String, offerId: String, cantidad: Int, mejorLugar: Boolean, seatIds: List<String>, codigo: String): String =
    listOf(eventId, offerId, cantidad.toString(), mejorLugar.toString(), seatIds.sorted().joinToString(","), codigo.trim().uppercase(java.util.Locale.ROOT))
        .joinToString("|")

/**
 * Una `Idempotency-Key` por intento de apartar. Si el intento falla sin que se sepa si el servidor lo recibió (sin señal), repetirlo
 * manda la misma llave y el servidor devuelve el apartado ya creado en vez de quitarle lugares a otros compradores. Al lograrse el
 * apartado se [cerrar]: la siguiente compra igual es otro intento y otra llave. El servidor rechaza una llave con otro cuerpo, por
 * eso la llave cambia en cuanto cambia la huella.
 */
class LlavesDeApartado(private val nueva: () -> String = { java.util.UUID.randomUUID().toString() }) {
    private var huella: String? = null
    private var llave: String? = null

    @Synchronized
    fun para(huellaDelIntento: String): String {
        if (huella == huellaDelIntento) llave?.let { return it }
        val l = nueva()
        huella = huellaDelIntento
        llave = l
        return l
    }

    @Synchronized
    fun cerrar() {
        huella = null
        llave = null
    }
}
