package mx.boletera.mobile.data

import java.util.GregorianCalendar
import java.util.TimeZone

/*
 * «Mis abonos» como pases (SISTEMA-V2): cada abono comprado es una tarjeta con su cartel, el nombre, cuántos abonos son y
 * cómo va la temporada. El API de «Mis abonos» (`season/mine`) trae fechas de temporada pero no cuántas funciones se
 * usaron; por eso la barra mide el TIEMPO de la temporada y lo dice así, sin inventar «3 de 5 funciones».
 */

enum class FaseDePase { PROXIMA, EN_CURSO, TERMINADA, SIN_FECHAS }

/** `fraccion` de 0 a 1 (cuánto de la temporada ya pasó) y la frase que va bajo la barra. */
data class ProgresoDePase(val fase: FaseDePase, val fraccion: Float, val texto: String)

private const val DIA_MS = 24L * 60 * 60 * 1000

/** Días de calendario (México) entre hoy y `destinoMs`; nunca negativo. */
private fun diasHasta(destinoMs: Long, ahoraMs: Long): Int {
    fun dia(ms: Long): Long {
        val (a, m, d) = FormatoEquipo.fechaIsoDelDiaMx(ms).split("-").map { it.toInt() }
        val c = GregorianCalendar(TimeZone.getTimeZone("UTC"))
        c.clear()
        c.set(a, m - 1, d)
        return c.timeInMillis / DIA_MS
    }
    return (dia(destinoMs) - dia(ahoraMs)).toInt().coerceAtLeast(0)
}

private fun enDias(n: Int): String = when (n) {
    0 -> "hoy"
    1 -> "mañana"
    else -> "en $n días"
}

fun progresoDePase(empiezaIso: String?, terminaIso: String?, ahoraMs: Long): ProgresoDePase {
    val ini = FormatoEquipo.parseInstante(empiezaIso)
    val fin = FormatoEquipo.parseInstante(terminaIso)
    if (ini == null || fin == null || fin <= ini) return ProgresoDePase(FaseDePase.SIN_FECHAS, 0f, "")
    return when {
        ahoraMs < ini -> ProgresoDePase(FaseDePase.PROXIMA, 0f, "Empieza ${enDias(diasHasta(ini, ahoraMs))}")
        ahoraMs >= fin -> ProgresoDePase(FaseDePase.TERMINADA, 1f, "Temporada terminada")
        else -> {
            val n = diasHasta(fin, ahoraMs)
            val texto = when (n) {
                0 -> "En curso · termina hoy"
                1 -> "En curso · termina mañana"
                else -> "En curso · faltan $n días"
            }
            ProgresoDePase(FaseDePase.EN_CURSO, ((ahoraMs - ini).toDouble() / (fin - ini)).toFloat().coerceIn(0f, 1f), texto)
        }
    }
}

/**
 * Dos abonos con el mismo nombre («Abono General») no se distinguen en la lista: al repetido se le suma lo que lo hace
 * distinto (temporada, si no sede, si no el precio). Devuelve el nombre a mostrar por id.
 */
fun nombresDistinguidos(abonos: List<Abono>): Map<String, String> {
    val repetidos = abonos.groupBy { it.nombre.trim().lowercase() }.filterValues { it.size > 1 }.keys
    return abonos.associate { a ->
        val nombre = a.nombre.trim()
        if (a.nombre.trim().lowercase() !in repetidos) {
            a.id to nombre
        } else {
            val extra = a.temporada?.takeIf { it.isNotBlank() && !nombre.contains(it, ignoreCase = true) }
                ?: a.sede?.takeIf { it.isNotBlank() }
                ?: String.format(java.util.Locale.US, "$%,.2f", a.precio)
            a.id to "$nombre · $extra"
        }
    }
}
