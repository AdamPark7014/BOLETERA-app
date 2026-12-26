package mx.boletera.mobile.data

import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/**
 * LA hora de la app (igual que iOS): «15:41» y «09:30», en 24 horas con dos cifras y sin segundos, en todas las pantallas. No
 * depende del idioma ni del reloj de 12 horas del aparato. El nombre del objeto se conserva porque lo usan muchas pantallas.
 */
object Hora12 {
    fun formato(ms: Long, zona: TimeZone): String {
        val c = Calendar.getInstance(zona, Locale.US)
        c.timeInMillis = ms
        return formato(c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE))
    }

    /** Lo mismo que [formato]. */
    fun formato24(ms: Long, zona: TimeZone): String = formato(ms, zona)

    fun formato(hora24: Int, minuto: Int): String =
        String.format(Locale.US, "%02d:%02d", hora24.coerceIn(0, 23), minuto.coerceIn(0, 59))
}
