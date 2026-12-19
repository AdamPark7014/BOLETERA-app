package mx.boletera.mobile.ui.taquilla

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ronda 7 del capataz en la taquilla: el folio nuevo `ORD-XXXX-XXXX-XXXX` cabe en una línea sin cortarse. */
class TaquillaRonda7UiTest {

    private val folio = "ORD-7K2M-Q9XB-4TNA"

    @Test
    fun conAnchoDeSobraElFolioConservaSuTamanoPedido() {
        assertEquals(26f, tamanoDeFolio(folio.length, 400f, 1f, 26f), 0.001f)
        assertEquals(16f, tamanoDeFolio(folio.length, 300f, 1f, 16f), 0.001f)
    }

    @Test
    fun enUnaColumnaEstrechaLaLetraBajaLoJustoParaQueQuepaEnUnaLinea() {
        val sp = tamanoDeFolio(folio.length, 250f, 1f, 26f)
        assertTrue(sp < 26f)
        assertTrue("el folio de ${folio.length} caracteres a $sp sp mide más de 250 dp", folio.length * 0.62f * sp <= 250f + 0.01f)
    }

    @Test
    fun conLetraDelSistemaAl200ElFolioTambienCabe() {
        val sp = tamanoDeFolio(folio.length, 300f, 2f, 16f)
        assertTrue(folio.length * 0.62f * sp * 2f <= 300f + 0.01f)
        assertTrue("no baja de 10 sp", sp >= 10f)
    }

    @Test
    fun unFolioViejoDeMenosCaracteresNoSeEncoge() {
        assertEquals(16f, tamanoDeFolio("ORD-1234".length, 300f, 1f, 16f), 0.001f)
    }

    @Test
    fun sinAnchoOSinTextoSeRespetaElPedido() {
        assertEquals(20f, tamanoDeFolio(0, 300f, 1f, 20f), 0.001f)
        assertEquals(20f, tamanoDeFolio(18, 0f, 1f, 20f), 0.001f)
    }
}
