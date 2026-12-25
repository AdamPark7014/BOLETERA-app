package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class GraciaDeCobroTest {
    private val abierto = 10_000L

    @Test
    fun `el segundo toque de un doble toque no confirma`() {
        assertFalse(aceptaElToqueDeConfirmar(abierto, abierto))
        assertFalse(aceptaElToqueDeConfirmar(abierto, abierto + 120))
        assertFalse(aceptaElToqueDeConfirmar(abierto, abierto + 449))
    }

    @Test
    fun `pasado el tiempo de gracia el toque si confirma`() {
        assertTrue(aceptaElToqueDeConfirmar(abierto, abierto + 450))
        assertTrue(aceptaElToqueDeConfirmar(abierto, abierto + 5_000))
    }

    @Test
    fun `la gracia es la misma que la de la web`() {
        assertEquals(450L, GRACIA_DE_CONFIRMAR_MS)
    }
}
