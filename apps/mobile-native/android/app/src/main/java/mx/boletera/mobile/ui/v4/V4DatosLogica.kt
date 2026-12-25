package mx.boletera.mobile.ui.v4

/*
 * Lógica pura de «Datos y seguridad» (lámina 151): cómo se agrupa el celular mientras se escribe. Solo es presentación: lo que se
 * guarda y se valida siguen siendo los dígitos (`validarPerfil`, `celularNacional`).
 */
object V4DatosLogica {
    /** Las claves de ciudad de dos dígitos (Ciudad de México, Guadalajara y Monterrey); las demás son de tres. */
    private val LADAS_DE_DOS = setOf("33", "55", "56", "81")

    /** Antes de qué dígito va un espacio: «55 1234 5678» o «222 555 0148». */
    private fun cortes(digitos: String): List<Int> =
        (if (digitos.take(2) in LADAS_DE_DOS) listOf(2, 6) else listOf(3, 6)).filter { it < digitos.length }

    fun celularAgrupado(digitos: String): String {
        val cortes = cortes(digitos)
        return buildString {
            digitos.forEachIndexed { i, d ->
                if (i in cortes) append(' ')
                append(d)
            }
        }
    }

    /** Dónde cae en el texto con espacios el cursor que está en `posicion` de los dígitos. */
    fun posicionAgrupada(digitos: String, posicion: Int): Int = posicion + cortes(digitos).count { posicion > it }

    /** Y al revés: de una posición del texto con espacios a la de los dígitos. */
    fun posicionSinAgrupar(digitos: String, posicion: Int): Int =
        (posicion - celularAgrupado(digitos).take(posicion).count { it == ' ' }).coerceIn(0, digitos.length)
}
