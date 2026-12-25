package mx.boletera.mobile.ui.v4

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Datos y seguridad (lámina 151): el celular agrupado y el cursor. */
class V4DatosLogicaTest {
    @Test
    fun claveDeTresDigitosYDeDos() {
        assertEquals("222 555 0148", V4DatosLogica.celularAgrupado("2225550148"))
        assertEquals("55 1234 5678", V4DatosLogica.celularAgrupado("5512345678"))
        assertEquals("222", V4DatosLogica.celularAgrupado("222"))
        assertEquals("222 5", V4DatosLogica.celularAgrupado("2225"))
        assertEquals("", V4DatosLogica.celularAgrupado(""))
    }

    @Test
    fun elCursorVaYVuelveSinSalirse() {
        listOf("", "2", "222", "2225", "2225550148", "55", "551", "5512345678").forEach { digitos ->
            val agrupado = V4DatosLogica.celularAgrupado(digitos)
            var anterior = 0
            for (i in 0..digitos.length) {
                val t = V4DatosLogica.posicionAgrupada(digitos, i)
                assertTrue("$digitos: $i -> $t", t in anterior..agrupado.length)
                assertEquals("$digitos en $i", i, V4DatosLogica.posicionSinAgrupar(digitos, t))
                anterior = t
            }
            for (t in 0..agrupado.length) assertTrue(V4DatosLogica.posicionSinAgrupar(digitos, t) in 0..digitos.length)
        }
    }
}
