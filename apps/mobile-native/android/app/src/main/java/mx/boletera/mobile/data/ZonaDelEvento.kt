package mx.boletera.mobile.data

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/**
 * La hora de un evento se dice en la hora de SU recinto: ni la del teléfono (quien viaja o vive fuera ve lo mismo que en la puerta)
 * ni siempre la de Ciudad de México (Cancún va una hora adelante, Tijuana dos atrás). El API manda `timezone` del recinto; sin él o
 * con un id que no existe se usa Ciudad de México, como hasta ahora.
 *
 * Paridad con la web: «hora de Cancún» solo se escribe cuando la hora del recinto NO es la de Ciudad de México.
 */
object ZonaDelEvento {
    const val CDMX = "America/Mexico_City"

    private const val DIA_MS = 24L * 60 * 60 * 1000

    private val idsConocidos: Set<String> by lazy { TimeZone.getAvailableIDs().toSet() }

    /** La zona del recinto; `null`, vacía o desconocida = Ciudad de México (`TimeZone.getTimeZone` devolvería GMT sin avisar). */
    fun zona(id: String?): TimeZone {
        val limpio = id?.trim().orEmpty()
        return TimeZone.getTimeZone(if (limpio.isNotEmpty() && limpio in idsConocidos) limpio else CDMX)
    }

    /**
     * ¿La hora del recinto es la de Ciudad de México? Se compara el desfase en el instante del evento y medio año antes y después,
     * no el nombre: Monterrey y Mérida llevan la misma hora que Ciudad de México y no necesitan etiqueta; Cancún y Tijuana sí.
     */
    fun esComoCdmx(id: String?, ms: Long): Boolean {
        val z = zona(id)
        val mx = TimeZone.getTimeZone(CDMX)
        return listOf(0L, 182 * DIA_MS, -182 * DIA_MS).all { z.getOffset(ms + it) == mx.getOffset(ms + it) }
    }

    /** «21:30»: la hora en 24 h del recinto (la de toda la app) para ese instante. */
    fun hora24(ms: Long, id: String?): String {
        val c = Calendar.getInstance(zona(id), Locale.US)
        c.timeInMillis = ms
        return String.format(Locale.US, "%02d:%02d", c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE))
    }

    /** «2026-12-20»: el día de ese instante en la zona del recinto (no el del teléfono ni, siempre, el de Ciudad de México). */
    fun diaIso(ms: Long, id: String?): String =
        SimpleDateFormat("yyyy-MM-dd", Locale.US).also { it.timeZone = zona(id) }.format(ms)

    /** «hora de Cancún», o `null` cuando la hora del recinto es la de Ciudad de México. */
    fun etiqueta(id: String?, ms: Long): String? =
        if (esComoCdmx(id, ms)) null else "hora de ${ciudad(id)}"

    /** El nombre que la gente usa para la zona: «Cancún», «Tijuana», «Ciudad Juárez». */
    fun ciudad(id: String?): String {
        val limpio = id?.trim().orEmpty()
        val ultimo = limpio.substringAfterLast('/').ifEmpty { return "Ciudad de México" }
        return NOMBRES[ultimo] ?: ultimo.replace('_', ' ')
    }

    private val NOMBRES = mapOf(
        "Mexico_City" to "Ciudad de México",
        "Cancun" to "Cancún",
        "Merida" to "Mérida",
        "Mazatlan" to "Mazatlán",
        "Ciudad_Juarez" to "Ciudad Juárez",
        "Bahia_Banderas" to "Bahía de Banderas",
        "Bogota" to "Bogotá",
        "Panama" to "Panamá",
        "Asuncion" to "Asunción",
        "Sao_Paulo" to "São Paulo",
    )
}
