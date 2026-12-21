package mx.boletera.mobile.ui.v4

import java.util.Calendar
import mx.boletera.mobile.data.DiaVenta
import mx.boletera.mobile.data.FormatoEquipo

/*
 * Lógica pura de las pantallas v4 del Promotor (sin Compose, para probarla sola). El API manda los días con venta; la gráfica de
 * «Ventas por día» necesita siempre los últimos siete días, también los que no vendieron.
 */

/** Un día de la gráfica: su fecha (día de México), cómo se rotula y lo que se vendió. */
class DiaDeGrafica(val dia: String, val rotulo: String, val boletos: Int, val ingreso: Double, val esHoy: Boolean)

private val NOMBRES_DE_DIA = listOf("dom", "lun", "mar", "mié", "jue", "vie", "sáb")

/**
 * Los últimos `cuantos` días de calendario de México, del más viejo al de hoy, con cero donde no hubo venta. Se alinean por la fecha
 * («2026-12-20»; si el API manda hora, se ignora), no por posición: un día sin ventas no corre las barras.
 */
fun ultimosDiasDeVentas(dias: List<DiaVenta>, ahoraMs: Long, cuantos: Int = 7): List<DiaDeGrafica> {
    val porDia = HashMap<String, DiaVenta>()
    dias.forEach { d ->
        val clave = d.dia.take(10)
        val previo = porDia[clave]
        // Si el API repitiera un día, se suman (no se pierde nada).
        porDia[clave] = if (previo == null) d else DiaVenta(clave, previo.ordenes + d.ordenes, previo.boletos + d.boletos, previo.ingreso + d.ingreso)
    }
    return (cuantos - 1 downTo 0).map { atras ->
        val ms = FormatoEquipo.mismaHoraHaceMx(ahoraMs, atras)
        val iso = FormatoEquipo.fechaIsoDelDiaMx(ms)
        val d = porDia[iso]
        val semana = Calendar.getInstance(FormatoEquipo.zonaMx()).apply { timeInMillis = ms }.get(Calendar.DAY_OF_WEEK) - 1
        DiaDeGrafica(iso, NOMBRES_DE_DIA[semana.coerceIn(0, 6)], d?.boletos ?: 0, d?.ingreso ?: 0.0, esHoy = atras == 0)
    }
}

/** «$850», «$1.2k», «$12k», «$1.5M»: el dinero en pocas letras para ponerlo sobre una barra. */
fun pesosCompactos(v: Double): String {
    val n = Math.abs(v)
    fun corto(x: Double, sufijo: String): String {
        val t = if (x >= 10) Math.round(x).toString() else String.format(java.util.Locale.US, "%.1f", x).removeSuffix(".0")
        return "\$$t$sufijo"
    }
    return when {
        n < 999.5 -> "\$" + Math.round(n).toString()
        n < 999_500 -> corto(n / 1_000.0, "k")
        else -> corto(n / 1_000_000.0, "M")
    }
}
