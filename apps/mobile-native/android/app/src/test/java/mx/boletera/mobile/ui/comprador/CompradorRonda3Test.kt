package mx.boletera.mobile.ui.comprador

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Capataz de la ronda 3: acciones de Mi boleto según el ancho real (B-04). */
class CompradorRonda3Test {

    @Test
    fun `en un telefono vertical con letra normal las tres acciones van en un renglon`() {
        assertEquals(1, Adaptable.renglonesDeAcciones(1.0f, 328f))
    }

    @Test
    fun `en media pantalla de un telefono acostado las acciones pasan a dos renglones y Transferir no se parte`() {
        // 640 dp de ancho, la mitad menos márgenes: unos 288 dp.
        assertEquals(2, Adaptable.renglonesDeAcciones(1.0f, 288f))
    }

    @Test
    fun `en una columna muy angosta van una por renglon`() {
        assertEquals(3, Adaptable.renglonesDeAcciones(1.0f, 180f))
    }

    @Test
    fun `la letra grande nunca baja el numero de renglones que ya pedia`() {
        assertEquals(2, Adaptable.renglonesDeAcciones(1.3f, 700f))
        assertEquals(3, Adaptable.renglonesDeAcciones(2.0f, 700f))
        assertTrue(Adaptable.renglonesDeAcciones(1.3f, 200f) >= 2)
    }

    @Test
    fun `en una tableta cada accion cabe en un renglon`() {
        assertEquals(1, Adaptable.renglonesDeAcciones(1.0f, 640f))
    }
}
