package mx.boletera.mobile.data

import java.math.RoundingMode
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.util.Locale

/**
 * LA función de dinero de la app (capataz r3, TQ-G1 y TQ-M4): «$1,000», «$1,000.00», «$1,234.50».
 * Coma de miles y punto decimal, siempre; no depende del idioma del aparato (un teléfono con otro idioma
 * escribiría «$1.000», que en una caja puede leerse como un peso). Redondea a la mitad hacia arriba.
 *
 * `Dinero.pesos(valor, decimales)` es para columnas contables (siempre los mismos decimales);
 * `Dinero.pesosAuto(valor)` omite los centavos cuando son «.00» (chips, precios de lista).
 */
object Dinero {
    private val SIMBOLOS: DecimalFormatSymbols = DecimalFormatSymbols(Locale.US)

    /** Con exactamente `decimales` decimales (0 o 2). Un número roto (NaN, infinito) es «$0». */
    fun pesos(valor: Double, decimales: Int = 2): String {
        val roto = if (valor.isNaN() || valor.isInfinite()) 0.0 else valor
        // Un «cero con signo» (−0.0, o −0.004 que redondea a 0) se escribía «-$0»: lo que redondea a cero es cero, sin signo.
        val v = if (java.math.BigDecimal.valueOf(roto).setScale(decimales.coerceAtLeast(0), RoundingMode.HALF_UP).signum() == 0) 0.0 else roto
        val patron = if (decimales <= 0) "$#,##0" else "$#,##0." + "0".repeat(decimales)
        val f = DecimalFormat(patron, SIMBOLOS)
        f.roundingMode = RoundingMode.HALF_UP
        return f.format(v)
    }

    /** Sin centavos cuando son pesos exactos: «$1,000»; con ellos, «$1,234.50». */
    fun pesosAuto(valor: Double): String = pesos(valor, decimalesNecesarios(valor))

    /** 0 si el valor son pesos exactos (al centavo), 2 si lleva centavos. */
    fun decimalesNecesarios(valor: Double): Int {
        if (valor.isNaN() || valor.isInfinite()) return 0
        val centavos = Math.round(valor * 100.0)
        return if (centavos % 100L == 0L) 0 else 2
    }
}
