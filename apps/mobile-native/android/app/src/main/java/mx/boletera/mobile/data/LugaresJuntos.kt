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
