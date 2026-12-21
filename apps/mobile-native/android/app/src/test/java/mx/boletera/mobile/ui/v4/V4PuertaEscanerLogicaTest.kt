package mx.boletera.mobile.ui.v4

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class V4PuertaEscanerLogicaTest {
    @Test
    fun cadaTamanoDePantallaTieneSuEsquema() {
        // Los de los diseños: iPad vertical 820x1180, horizontal 1180x820, teléfono acostado 844x390, vertical 390x844.
        assertEquals(EsquemaDeEscaner.TABLET_VERTICAL, esquemaDeEscaner(820, 1180))
        assertEquals(EsquemaDeEscaner.TABLET_HORIZONTAL, esquemaDeEscaner(1180, 820))
        assertEquals(EsquemaDeEscaner.TELEFONO_ACOSTADO, esquemaDeEscaner(844, 390))
        assertEquals(EsquemaDeEscaner.RETRATO, esquemaDeEscaner(390, 844))
    }

    @Test
    fun unTelefonoGrandeAcostadoSigueSiendoTelefono() {
        // 900x500: el lado menor no llega a 600, así que no es tableta aunque sea ancho.
        assertEquals(EsquemaDeEscaner.TELEFONO_ACOSTADO, esquemaDeEscaner(900, 500))
        // Justo 600 de lado menor ya es tableta.
        assertEquals(EsquemaDeEscaner.TABLET_HORIZONTAL, esquemaDeEscaner(960, 600))
        assertEquals(EsquemaDeEscaner.TABLET_VERTICAL, esquemaDeEscaner(600, 960))
        assertEquals(EsquemaDeEscaner.RETRATO, esquemaDeEscaner(599, 960))
    }

    @Test
    fun elCuadradoCuentaComoVertical() {
        assertEquals(EsquemaDeEscaner.TABLET_VERTICAL, esquemaDeEscaner(800, 800))
        assertEquals(EsquemaDeEscaner.RETRATO, esquemaDeEscaner(500, 500))
    }

    @Test
    fun elMarcoMideLoQueDiceElDiseno() {
        assertEquals(440, topeDelMarcoDeLectura(EsquemaDeEscaner.TABLET_VERTICAL))
        assertEquals(360, topeDelMarcoDeLectura(EsquemaDeEscaner.TABLET_HORIZONTAL))
        assertEquals(190, topeDelMarcoDeLectura(EsquemaDeEscaner.TELEFONO_ACOSTADO))
        assertEquals(480, topeDelMarcoDeLectura(EsquemaDeEscaner.RETRATO))
        assertEquals(300, topeDelMarcoDeLectura(EsquemaDeEscaner.RETRATO, topeBase = 300))
    }

    @Test
    fun losControlesVanEnColumnaSoloAcostados() {
        assertTrue(EsquemaDeEscaner.TABLET_HORIZONTAL.controlesEnColumna)
        assertTrue(EsquemaDeEscaner.TELEFONO_ACOSTADO.controlesEnColumna)
        assertFalse(EsquemaDeEscaner.TABLET_VERTICAL.controlesEnColumna)
        assertFalse(EsquemaDeEscaner.RETRATO.controlesEnColumna)
    }
}
