package mx.boletera.mobile.data

import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/**
 * LA hora de la app (paridad con iOS d890ac2, PU3-07): «3:41 p. m.» y «9:30 a. m.», con espacio, igual en todas las pantallas.
 * Antes unas escribían «15:41» y las gráficas «3 p. m.»: la misma hora con dos formatos. No depende del idioma del aparato.
 */
object Hora12 {
    fun formato(ms: Long, zona: TimeZone): String {
        val c = Calendar.getInstance(zona, Locale.US)
        c.timeInMillis = ms
        return formato(c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE))
    }

    /** «18:42» (24 h, con cero a la izquierda): la hora de la Puerta en el diseño v4, que ya no usa «6:42 p. m.». */
    fun formato24(ms: Long, zona: TimeZone): String {
        val c = Calendar.getInstance(zona, Locale.US)
        c.timeInMillis = ms
        return String.format(Locale.US, "%02d:%02d", c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE))
    }

    fun formato(hora24: Int, minuto: Int): String {
        val h = hora24.coerceIn(0, 23)
        val h12 = if (h % 12 == 0) 12 else h % 12
        return String.format(Locale.US, "%d:%02d %s", h12, minuto.coerceIn(0, 59), if (h < 12) "a. m." else "p. m.")
    }
}
