package mx.boletera.mobile.ui.comprador

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Reglas de diseño adaptable (ronda 2 del capataz, G-01, G-02, G-07, G-10, G-11): se prueban sin emulador. */
class AdaptableTest {

    @Test
    fun laClaseDeAnchoSigueLosCortesDeMaterial() {
        assertEquals(ClaseAncho.Compacta, Adaptable.claseAncho(360f))
        assertEquals(ClaseAncho.Compacta, Adaptable.claseAncho(599f))
        assertEquals(ClaseAncho.Media, Adaptable.claseAncho(600f))
        assertEquals(ClaseAncho.Media, Adaptable.claseAncho(839f))
        assertEquals(ClaseAncho.Expandida, Adaptable.claseAncho(840f))
        assertEquals(ClaseAncho.Expandida, Adaptable.claseAncho(1180f))
    }

    @Test
    fun lasColumnasDeLasListasCrecenConElAncho() {
        assertEquals(1, Adaptable.columnasLista(360f))
        assertEquals(1, Adaptable.columnasLista(599f))
        assertEquals(2, Adaptable.columnasLista(600f))
        assertEquals(2, Adaptable.columnasLista(820f))
        assertEquals(3, Adaptable.columnasLista(900f))
        // El panel de un teléfono horizontal (800 dp menos el riel) cabe en dos columnas, no en tres.
        assertEquals(2, Adaptable.columnasLista(720f))
    }

    @Test
    fun dosPanelesSoloEnHorizontalConAnchoDeSobra() {
        assertTrue(Adaptable.dosPaneles(800f, 360f))
        assertTrue(Adaptable.dosPaneles(1180f, 820f))
        // Tableta vertical: una sola columna centrada, no dos paneles.
        assertFalse(Adaptable.dosPaneles(820f, 1180f))
        assertFalse(Adaptable.dosPaneles(360f, 800f))
        // Horizontal pero angosto: no hay lugar para dos paneles.
        assertFalse(Adaptable.dosPaneles(500f, 400f))
    }

    @Test
    fun elRielSeUsaConSeiscientosDpOMasYEnTelefonoApaisado() {
        assertFalse(Adaptable.usaRiel(360f, 800f))
        assertFalse(Adaptable.usaRiel(599f, 900f))
        assertTrue(Adaptable.usaRiel(600f, 960f))
        assertTrue(Adaptable.usaRiel(820f, 1180f))
        assertTrue(Adaptable.usaRiel(800f, 360f))
    }

    @Test
    fun laLetraGrandeEmpiezaEnUnoPuntoTres() {
        assertFalse(Adaptable.esLetraGrande(1.0f))
        assertFalse(Adaptable.esLetraGrande(1.15f))
        assertTrue(Adaptable.esLetraGrande(1.3f))
        assertTrue(Adaptable.esLetraGrande(2.0f))
    }

    @Test
    fun lasAccionesDeMiBoletoNuncaSeApretanEnUnRenglonConLetraGrande() {
        assertFalse(Adaptable.accionesEnPagina(1.0f))
        assertEquals(1, Adaptable.renglonesDeAcciones(1.0f))
        assertTrue(Adaptable.accionesEnPagina(1.15f))
        assertEquals(2, Adaptable.renglonesDeAcciones(1.15f))
        assertEquals(2, Adaptable.renglonesDeAcciones(1.3f))
        assertEquals(3, Adaptable.renglonesDeAcciones(1.6f))
        assertEquals(3, Adaptable.renglonesDeAcciones(2.0f))
    }

    @Test
    fun laTarjetaDeCarrilCreceConLaLetraParaQueElPrecioQuedeEntero() {
        assertEquals(160f, Adaptable.anchoTarjeta(1.0f, 360f).value, 0.01f)
        assertEquals(200f, Adaptable.anchoTarjeta(1.0f, 820f).value, 0.01f)
        assertEquals(208f, Adaptable.anchoTarjeta(1.3f, 360f).value, 0.01f)
        // Con letra 2.0 el crecimiento se detiene en 1.6 para que una tarjeta no ocupe toda la pantalla.
        assertEquals(256f, Adaptable.anchoTarjeta(2.0f, 360f).value, 0.01f)
        // Una letra menor a 1 no la encoge.
        assertEquals(160f, Adaptable.anchoTarjeta(0.85f, 360f).value, 0.01f)
    }

    @Test
    fun elHeroeCreceConLaLetraYTieneTope() {
        assertEquals(330f, Adaptable.altoHeroe(1.0f).value, 0.01f)
        assertEquals(396f, Adaptable.altoHeroe(1.3f).value, 0.01f)
        assertEquals(550f, Adaptable.altoHeroe(2.0f).value, 0.01f)
        assertEquals(550f, Adaptable.altoHeroe(3.0f).value, 0.01f)
    }

    @Test
    fun laPaginaDelHeroeEnTabletaDejaAsomarLaSiguiente() {
        assertEquals(328f, Adaptable.anchoPaginaHeroe(360f).value, 0.01f)
        assertEquals(560f, Adaptable.anchoPaginaHeroe(800f).value, 0.01f)
        assertTrue(Adaptable.anchoPaginaHeroe(640f).value < 640f - 2 * Adaptable.Margen.value)
    }

    @Test
    fun losFormulariosNuncaPasanDeSeiscientosCuarentaDp() {
        assertEquals(640f, Adaptable.AnchoForma.value, 0.01f)
        assertTrue(Adaptable.AnchoFormaPanel < Adaptable.AnchoForma)
        assertTrue(Adaptable.AnchoForma < Adaptable.AnchoContenido)
    }
}
