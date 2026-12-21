package mx.boletera.mobile.ui.v4

/**
 * El cartel de un evento sin imagen (V4Imagen.kt) NUNCA parte una palabra: baja el tamaño de la letra hasta que la palabra más
 * larga quepa en una línea y el nombre entero en 4 renglones como máximo. Si ni a la letra mínima cabe («Extraordinariamente» en
 * una miniatura), muestra solo las iniciales. Si las palabras caben pero faltan renglones (un título de 80 letras en un cuadro
 * chico), pone la letra mínima, recorta a los renglones que sí caben y el «…» queda solo al final.
 *
 * Es lógica pura: quien la usa le da `medir` (en la pantalla, el `TextMeasurer` de Compose; en las pruebas, una regla fija), así
 * que se prueba en la JVM sin pantalla.
 */
object V4CartelLogica {
    /** Máximo de renglones del nombre. */
    const val MAX_RENGLONES = 4

    /** Tamaño más grande que se intenta (sp) y el más chico que sigue siendo legible. */
    const val TAMANO_MAX = 22f
    const val TAMANO_MIN = 10f

    /** Lo que ocupa el nombre a un tamaño: renglones, alto total (px) y si alguna palabra tuvo que partirse para caber. */
    class Medida(val renglones: Int, val alto: Float, val palabraPartida: Boolean)

    sealed interface Plan {
        /** El nombre a `tamano` sp en hasta `maxRenglones` renglones; `recortado` = termina en «…». */
        data class Nombre(val tamano: Float, val maxRenglones: Int, val recortado: Boolean) : Plan

        /** Solo las iniciales (vacías si el nombre no tiene letras ni números). */
        data class Iniciales(val texto: String) : Plan
    }

    /**
     * @param altoDisponible alto que puede ocupar el texto, en la misma unidad que `Medida.alto` (px).
     * @param medir mide el nombre completo a ese tamaño (sp) con el ancho disponible.
     */
    fun plan(titulo: String, altoDisponible: Float, medir: (tamano: Float) -> Medida): Plan {
        val limpio = titulo.trim().replace(Regex("\\s+"), " ")
        val iniciales = iniciales(limpio)
        if (limpio.isEmpty() || altoDisponible <= 0f) return Plan.Iniciales(iniciales)
        var tamano = TAMANO_MAX
        while (tamano >= TAMANO_MIN - 0.01f) {
            val m = medir(tamano)
            if (!m.palabraPartida && m.renglones <= MAX_RENGLONES && m.alto <= altoDisponible) {
                return Plan.Nombre(tamano, MAX_RENGLONES, recortado = false)
            }
            tamano -= 1f
        }
        // Ni a la letra mínima cabe entero. Con las palabras enteras se recorta al final; con una palabra partida, iniciales.
        val m = medir(TAMANO_MIN)
        if (m.palabraPartida || m.renglones <= 0) return Plan.Iniciales(iniciales)
        val altoDeRenglon = m.alto / m.renglones
        val caben = if (altoDeRenglon > 0f) (altoDisponible / altoDeRenglon).toInt() else 0
        if (caben < 1) return Plan.Iniciales(iniciales)
        return Plan.Nombre(TAMANO_MIN, minOf(caben, MAX_RENGLONES), recortado = true)
    }

    private val CONECTORES = setOf("de", "del", "la", "el", "los", "las", "y", "e", "en", "a", "al", "the", "of", "and")

    /** Hasta dos iniciales en mayúscula, sin «de», «la», «y»…: «Concierto de Prueba 2026» → «CP»; «Extraordinariamente» → «E». */
    fun iniciales(titulo: String): String {
        val palabras = titulo.trim().split(Regex("\\s+")).filter { p -> p.any { it.isLetterOrDigit() } }
        val utiles = palabras.filter { it.lowercase() !in CONECTORES }.ifEmpty { palabras }
        return utiles.take(2).mapNotNull { p -> p.firstOrNull { it.isLetterOrDigit() } }.joinToString("").uppercase()
    }
}
