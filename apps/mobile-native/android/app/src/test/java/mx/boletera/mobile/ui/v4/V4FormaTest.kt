package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.ui.comun.Ventana
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class V4FormaTest {
    private fun ventana(ancho: Int, alto: Int) = Ventana(ancho, alto, minOf(ancho, alto), 1f)

    @Test
    fun lasCuatroFormasDelDiseno() {
        assertEquals(V4Forma.TELEFONO, V4Forma.de(ventana(390, 844)))
        assertEquals(V4Forma.TELEFONO_H, V4Forma.de(ventana(844, 390)))
        assertEquals(V4Forma.TABLET_V, V4Forma.de(ventana(820, 1180)))
        assertEquals(V4Forma.TABLET_H, V4Forma.de(ventana(1180, 820)))
    }

    @Test
    fun unTelefonoMuyAngostoNoSeReparteEnColumnas() {
        // Un teléfono chico acostado (ancho de 540) se queda como teléfono: no hay ancho para dos columnas.
        assertEquals(V4Forma.TELEFONO, V4Forma.de(ventana(540, 360)))
    }

    @Test
    fun elRielVaEnTodoMenosElTelefonoVertical() {
        assertFalse(V4Forma.TELEFONO.conRiel)
        assertTrue(V4Forma.TELEFONO_H.conRiel)
        assertTrue(V4Forma.TABLET_V.conRiel)
        assertTrue(V4Forma.TABLET_H.conRiel)
    }

    @Test
    fun soloLasAcostadasSeRepartenEnColumnas() {
        assertTrue(V4Forma.TELEFONO_H.acostada)
        assertTrue(V4Forma.TABLET_H.acostada)
        assertFalse(V4Forma.TABLET_V.acostada)
        assertFalse(V4Forma.TELEFONO.acostada)
    }
}
