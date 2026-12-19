package mx.boletera.mobile.ui.taquilla

import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Capataz r4, ronda 5: PU-A4-03/12 (filas de perfil) y PU-A4-10 (interlineado de títulos). */
class FilasDelEquipoTest {
    @Test fun losMontosYConteosSeQuedanALaDerecha() {
        assertFalse(filaMontoApilada("$1,234.50", 1.0f))
        assertFalse(filaMontoApilada("12", 2.0f))
        assertFalse(filaMontoApilada("<1 %", 2.0f))
        assertFalse(filaMontoApilada("-$20.00", 2.0f))
    }

    @Test fun unValorEnPalabrasLargoOConLetraGrandeSubeAUnRenglonPropio() {
        assertTrue(filaMontoApilada("Función de Hoy · Demo de Puerta", 1.0f))
        assertTrue(filaMontoApilada("Sin señal · 3 por enviar", 1.0f))
        assertTrue(filaMontoApilada("Todo enviado", 1.3f))
        // Corto y a letra normal: se queda en su fila.
        assertFalse(filaMontoApilada("Hoy", 1.0f))
    }

    @Test fun losTitularesGrandesLlevanInterlineadoPropio() {
        assertEquals(TextUnit.Unspecified, interlineadoDeTitulo(16.sp))
        assertEquals(TextUnit.Unspecified, interlineadoDeTitulo(21.sp))
        assertEquals(33.6f, interlineadoDeTitulo(28.sp).value, 0.01f)
    }
}
