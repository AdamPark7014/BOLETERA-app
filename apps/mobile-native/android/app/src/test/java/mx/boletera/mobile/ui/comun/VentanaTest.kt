package mx.boletera.mobile.ui.comun

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * La regla ÚNICA de tamaño de ventana (ronda 6): qué es una tableta, cuándo hay dos paneles y cuánto crece la letra.
 * Se prueba en la JVM, sin dibujar nada.
 */
class VentanaTest {

    @Test fun unTelefonoAcostadoNoEsTabletaAunqueSeaAnchoDe844() {
        assertFalse(ReglasVentana.esTableta(minOf(844, 390)))
        assertFalse(Ventana(844, 390, 390, 1f).esTableta)
        assertTrue(Ventana(844, 390, 390, 1f).telefonoApaisado)
    }

    @Test fun elLadoMenorDe600EsTableta() {
        assertTrue(ReglasVentana.esTableta(600))
        assertTrue(ReglasVentana.esTableta(800))
        assertFalse(ReglasVentana.esTableta(599))
    }

    @Test fun laClasePorAnchoSigueLosCortesDeMaterial() {
        assertEquals(ClaseVentana.Compacta, ReglasVentana.clase(390))
        assertEquals(ClaseVentana.Compacta, ReglasVentana.clase(599))
        assertEquals(ClaseVentana.Media, ReglasVentana.clase(600))
        assertEquals(ClaseVentana.Media, ReglasVentana.clase(839))
        assertEquals(ClaseVentana.Expandida, ReglasVentana.clase(840))
        assertEquals(ClaseVentana.Expandida, ReglasVentana.clase(1180))
    }

    @Test fun dosPanelesSoloEnTabletaAcostadaConAnchoDeSobra() {
        // Tableta de 1180 × 820 acostada: dos paneles.
        assertTrue(ReglasVentana.dosPaneles(1180, 820, 820))
        // La misma tableta vertical: una columna de lectura.
        assertFalse(ReglasVentana.dosPaneles(820, 1180, 820))
        // Tableta chica acostada (960 × 600): cabe.
        assertTrue(ReglasVentana.dosPaneles(960, 600, 600))
        // Tableta acostada pero angosta (800 × 600, menor a 840): no.
        assertFalse(ReglasVentana.dosPaneles(800, 600, 600))
        // Teléfono acostado: nunca, le falta alto y no ancho.
        assertFalse(ReglasVentana.dosPaneles(844, 390, 390))
        assertFalse(ReglasVentana.dosPaneles(1000, 400, 400))
        assertTrue(Ventana(1180, 820, 820, 1f).dosPaneles)
        assertFalse(Ventana(390, 844, 390, 1f).dosPaneles)
    }

    @Test fun enTabletaLaLetraCrece15PorCientoSinPasarDe13() {
        assertEquals(1.15f, ReglasVentana.letraEfectiva(800, 1.0f), 0.0001f)
        assertEquals(1.265f, ReglasVentana.letraEfectiva(800, 1.1f), 0.0001f)
        // Con 1.2 el tope de tableta (1.3) manda: 1.2 × 1.15 = 1.38 → 1.3.
        assertEquals(1.3f, ReglasVentana.letraEfectiva(800, 1.2f), 0.0001f)
    }

    @Test fun quienYaSubioLaLetraLaConservaTalCual() {
        assertEquals(1.3f, ReglasVentana.letraEfectiva(800, 1.3f), 0.0001f)
        assertEquals(2.0f, ReglasVentana.letraEfectiva(800, 2.0f), 0.0001f)
    }

    @Test fun enTelefonoLaLetraNoCambia() {
        assertEquals(1.0f, ReglasVentana.letraEfectiva(390, 1.0f), 0.0001f)
        assertEquals(2.0f, ReglasVentana.letraEfectiva(390, 2.0f), 0.0001f)
        assertEquals(1.0f, Ventana(844, 390, 390, 1f).letraEfectiva, 0.0001f)
        assertEquals(1.15f, Ventana(820, 1180, 820, 1f).letraEfectiva, 0.0001f)
    }

    @Test fun unaLetraDe12spEnTabletaPasaDe13Sp() {
        // El caso del capataz: la letra de apoyo de 12–14 sp se lee a 30 cm, no a 60 cm.
        val factor = ReglasVentana.letraEfectiva(800, 1.0f)
        assertTrue(12f * factor >= 13.5f)
        assertTrue(14f * factor >= 16f)
        // El piso de 16 sp de la taquilla pasa a más de 18 sp: la vara del quiosco.
        assertTrue(16f * factor >= 18f)
    }

    @Test fun laColumnaDeLecturaSoloLimitaEnTableta() {
        assertEquals(390f, ReglasVentana.columnaDeLectura(390f, esTableta = false), 0.001f)
        assertEquals(844f, ReglasVentana.columnaDeLectura(844f, esTableta = false), 0.001f)
        assertEquals(560f, ReglasVentana.columnaDeLectura(820f, esTableta = true), 0.001f)
        // Una tableta angosta no se estira a lo que no tiene.
        assertEquals(520f, ReglasVentana.columnaDeLectura(520f, esTableta = true), 0.001f)
    }

    @Test fun elAlturaBajaEsMenorDe480() {
        assertTrue(Ventana(844, 390, 390, 1f).altoBajo)
        assertFalse(Ventana(390, 844, 390, 1f).altoBajo)
    }

    @Test fun laLetraGrandeEmpiezaEn13() {
        assertFalse(Ventana(390, 844, 390, 1.15f).letraGrande)
        assertTrue(Ventana(390, 844, 390, 1.3f).letraGrande)
        assertTrue(Ventana(390, 844, 390, 2.0f).letraGrande)
    }
}
