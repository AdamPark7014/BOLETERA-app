package mx.boletera.mobile.ui

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import mx.boletera.mobile.ui.comprador.contrasteRelativo
import org.junit.Assert.assertTrue
import org.junit.Test

class DestelloDelQrTest {
    /** Lo peor que le pasa a un módulo negro: queda cubierto por el destello al máximo de su intensidad. */
    @Test
    fun elDestelloDejaContrasteDeSobraParaQueLeaElLector() {
        val negroConDestello = Marca.Dorado.copy(alpha = INTENSIDAD_DESTELLO_QR).compositeOver(Color.Black)
        val contraste = contrasteRelativo(negroConDestello, Color.White)
        assertTrue("contraste $contraste", contraste >= 8.0)
    }

    @Test
    fun laIntensidadNoSeSubeSinQuerer() {
        assertTrue(INTENSIDAD_DESTELLO_QR <= 0.35f)
    }
}
