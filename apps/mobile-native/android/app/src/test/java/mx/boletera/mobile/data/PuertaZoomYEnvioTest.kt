package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Zoom del escáner (P5) y aviso de envío de lo escaneado sin señal. */
class PuertaZoomYEnvioTest {
    @Test fun elBotonDeZoomDaLaVueltaYSeAcotaAlMaximoDeLaCamara() {
        assertEquals(2f, ReglasZoom.siguiente(1f, 8f), 0f)
        assertEquals(3f, ReglasZoom.siguiente(2f, 8f), 0f)
        assertEquals(1f, ReglasZoom.siguiente(3f, 8f), 0f)
        // Después de pellizcar a 2.4×, el botón sigue al próximo paso.
        assertEquals(3f, ReglasZoom.siguiente(2.4f, 8f), 0f)
        // Una cámara que solo llega a 2×: la vuelta es 1× → 2× → 1×.
        assertEquals(2f, ReglasZoom.siguiente(1f, 2f), 0f)
        assertEquals(1f, ReglasZoom.siguiente(2f, 2f), 0f)
    }

    @Test fun sinZoomOpticoNoSeOfreceElBoton() {
        assertFalse(ReglasZoom.seOfrece(1f))
        assertFalse(ReglasZoom.seOfrece(1.5f))
        assertTrue(ReglasZoom.seOfrece(2f))
        assertTrue(ReglasZoom.seOfrece(8f))
        assertEquals(1f, ReglasZoom.siguiente(1f, 1f), 0f)
    }

    @Test fun elPellizcoNuncaPasaDeLosLimites() {
        assertEquals(1f, ReglasZoom.acotar(0.4f, 5f), 0f)
        assertEquals(5f, ReglasZoom.acotar(9f, 5f), 0f)
        assertEquals(2.5f, ReglasZoom.acotar(2.5f, 5f), 0f)
        assertEquals(1f, ReglasZoom.acotar(3f, 0.5f), 0f)
    }

    @Test fun elRotuloDelZoomSeLee() {
        assertEquals("1×", ReglasZoom.rotulo(1f))
        assertEquals("2×", ReglasZoom.rotulo(2.01f))
        assertEquals("2.5×", ReglasZoom.rotulo(2.5f))
    }

    @Test fun elAvisoDeEnvioDiceCuantosSeSubieron() {
        assertEquals("Se envió 1 escaneo", textoDeEnvio(1))
        assertEquals("Se enviaron 12 escaneos", textoDeEnvio(12))
        assertTrue(textoDeEnvio(1500).startsWith("Se enviaron 1"))
    }
}
