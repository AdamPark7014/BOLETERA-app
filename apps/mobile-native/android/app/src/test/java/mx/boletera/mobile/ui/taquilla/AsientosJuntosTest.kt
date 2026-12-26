package mx.boletera.mobile.ui.taquilla

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AsientosJuntosTest {
    @Test
    fun `los de la misma fila van juntos`() {
        assertEquals("Luneta, fila E" to listOf("27", "28"), asientosJuntos(listOf("Luneta-E-27", "Luneta-E-28")))
    }

    @Test
    fun `una zona con guion conserva su nombre`() {
        assertEquals("Sur-A, fila C" to listOf("3"), asientosJuntos(listOf("Sur-A-C-3")))
    }

    @Test
    fun `filas distintas, entrada general o textos sin asiento van en renglones`() {
        assertNull(asientosJuntos(listOf("Luneta-E-27", "Luneta-F-1")))
        assertNull(asientosJuntos(listOf("General-GENERAL-6")))
        assertNull(asientosJuntos(listOf("GA")))
        assertNull(asientosJuntos(emptyList()))
        assertNull(asientosJuntos(List(9) { "Luneta-E-${it + 1}" }))
    }
}
