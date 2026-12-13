package mx.boletera.mobile.ui.comun

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Las reglas de tableta, horizontal, teclado y avatar que comparten Promotor, Taquilla y Puerta. */
class AdaptativoTest {

    // ── Riel o barra de abajo ──

    @Test
    fun elTelefonoVerticalUsaBarraDeAbajo() {
        assertFalse(usaRielEquipo(360, 800))
        assertFalse(usaRielEquipo(390, 844))
        assertFalse(usaRielEquipo(430, 932))
    }

    @Test
    fun desdeSeiscientosDpHayRiel() {
        assertFalse(usaRielEquipo(599, 900))
        assertTrue(usaRielEquipo(600, 900))
        assertTrue(usaRielEquipo(820, 1180)) // tableta vertical
        assertTrue(usaRielEquipo(1180, 820)) // tableta horizontal
        assertTrue(usaRielEquipo(2560, 1440))
    }

    @Test
    fun elTelefonoAcostadoUsaRielAunqueMidaMenosDeSeiscientos() {
        assertTrue(usaRielEquipo(540, 360))
        assertTrue(usaRielEquipo(844, 390))
    }

    // ── Ancho del contenido ──

    @Test
    fun laColumnaNoPasaDelTopeNiDelEspacio() {
        assertEquals(328f, anchoDeColumna(360f, 600, 16f), 0.01f)
        assertEquals(600f, anchoDeColumna(1180f, 600, 16f), 0.01f)
        assertEquals(0f, anchoDeColumna(20f, 600, 16f), 0.01f)
    }

    // ── Teclado de Abrir turno: cabe entero o se cambia por un campo (B1) ──

    @Test
    fun elTecladoSoloSeDibujaSiCabenLasCuatroFilasConTeclasDeCincuentaYSeis() {
        assertTrue(ReglasTeclado.cabe(ReglasTeclado.altoMinimoDp))
        assertTrue(ReglasTeclado.cabe(ReglasTeclado.altoMinimoDp + 100f))
        assertFalse(ReglasTeclado.cabe(ReglasTeclado.altoMinimoDp - 1f))
        assertFalse(ReglasTeclado.cabe(0f))
    }

    @Test
    fun elAltoMinimoSumaLasCuatroFilasYSusSeparaciones() {
        assertEquals(4 * 56f + 3 * 8f, ReglasTeclado.altoMinimoDp, 0.01f)
        assertEquals(4 * 96f + 3 * 8f, ReglasTeclado.altoMaximoDp, 0.01f)
    }

    @Test
    fun cadaTeclaMideEntreCincuentaYSeisYNoventaYSeis() {
        assertEquals(56f, ReglasTeclado.alturaDeTecla(100f), 0.01f)
        assertEquals(56f, ReglasTeclado.alturaDeTecla(ReglasTeclado.altoMinimoDp), 0.01f)
        assertEquals(96f, ReglasTeclado.alturaDeTecla(2000f), 0.01f)
        val media = ReglasTeclado.alturaDeTecla(340f)
        assertTrue(media in 56f..96f)
    }

    @Test
    fun losTopesDeTabletaSonLosAcordados() {
        assertEquals(480, MedidasEquipo.TECLADO_MAX_DP)
        assertEquals(480, MedidasEquipo.ESCANER_MAX_DP)
        assertEquals(600, MedidasEquipo.COLUMNA_MAX_DP)
        assertEquals(600, MedidasEquipo.CORTE_RIEL_DP)
        assertEquals(1.3f, MedidasEquipo.LETRA_TOPE, 0.0001f)
    }

    // ── Contraste del avatar (G7) ──

    private fun contrasteConLaTintaElegida(r: Int, g: Int, b: Int): Double {
        val fondo = luminanciaRelativa(r, g, b)
        val tinta = if (avatarUsaTintaOscura(r, g, b)) luminanciaRelativa(0x1A, 0x12, 0x05) else 1.0
        return contrasteWcag(fondo, tinta)
    }

    @Test
    fun elAvatarAmbarDeLaTaquillaLlevaTintaOscuraYPasaSieteAUno() {
        assertTrue(avatarUsaTintaOscura(0xD9, 0x90, 0x1F))
        assertTrue(contrasteConLaTintaElegida(0xD9, 0x90, 0x1F) >= 7.0)
    }

    @Test
    fun elVerdeClaroDeLaPuertaLlevaTintaOscura() {
        assertTrue(avatarUsaTintaOscura(0x4A, 0xDE, 0x80))
        assertTrue(contrasteConLaTintaElegida(0x4A, 0xDE, 0x80) >= 7.0)
    }

    @Test
    fun losAvataresQueYaPasabanConBlancoNoCambian() {
        assertFalse(avatarUsaTintaOscura(0x15, 0x80, 0x3D)) // verde de la puerta
        assertFalse(avatarUsaTintaOscura(0x1E, 0x7A, 0x55)) // verde del promotor
        assertFalse(avatarUsaTintaOscura(0x14, 0x14, 0x14)) // tinta del admin
        assertFalse(avatarUsaTintaOscura(0xA6, 0x8A, 0x6B)) // cobre del comprador
    }

    @Test
    fun elContrasteWcagEsSimetricoYVaDeUnoAVeintiuno() {
        assertEquals(21.0, contrasteWcag(1.0, 0.0), 0.001)
        assertEquals(21.0, contrasteWcag(0.0, 1.0), 0.001)
        assertEquals(1.0, contrasteWcag(0.5, 0.5), 0.001)
        assertEquals(1.0, luminanciaRelativa(255, 255, 255), 0.0001)
        assertEquals(0.0, luminanciaRelativa(0, 0, 0), 0.0001)
    }
}
