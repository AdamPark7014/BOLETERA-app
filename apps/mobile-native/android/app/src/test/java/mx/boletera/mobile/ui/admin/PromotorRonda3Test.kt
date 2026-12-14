package mx.boletera.mobile.ui.admin

import mx.boletera.mobile.data.ResumenEvento
import mx.boletera.mobile.data.TotalesEvento
import mx.boletera.mobile.data.ZonaResumen
import mx.boletera.mobile.ui.promotor.ladoDelAnillo
import mx.boletera.mobile.ui.promotor.tamCifraDelAnillo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Capataz de la ronda 3, promotor: el dinero que se mide, las filas sin repetir y la gráfica con sentido (P3-G2, G3, G4). */
class PromotorRonda3Test {

    private fun resumen(vendidos: Int, ordenes: Int, cobrado: Double, valor: Double) = ResumenEvento(
        "e1", "Concierto Demo 2026", "demo", "SCHEDULED", "2026-12-20T02:00:00.000Z", "Arena", "CDMX", null,
        TotalesEvento(22300, vendidos, 0, 22300 - vendidos, ordenes, cobrado, valor, 0, 0), emptyList(), emptyList(), null,
    )

    private fun zona(vendidos: Int, ingreso: Double) = ZonaResumen("z", "Zona", 100.0, 50, vendidos, 0, 50 - vendidos, ingreso)

    // ── P3-G2 ──

    @Test
    fun conMuchoMenosCobradoQueVendidoLaCifraGrandeSeLlamaCobradoPorOrdenes() {
        val t = textoIngresoDelHero(resumen(10874, 3, 20220.0, 18410680.0))
        assertEquals("Cobrado por órdenes", t.etiqueta)
        assertEquals("$20,220", t.cifra)
        assertTrue(t.segunda!!, t.segunda!!.contains("$18,410,680"))
    }

    @Test
    fun cuandoLoCobradoCuadraSeLlamaIngresoDeBoletosSinNota() {
        val t = textoIngresoDelHero(resumen(100, 40, 5000.0, 5000.0))
        assertEquals("Ingreso de boletos", t.etiqueta)
        assertEquals("$5,000", t.cifra)
        assertNull(t.segunda)
    }

    @Test
    fun sinOrdenesDiceSinOrdenesYExplicaUnaVez() {
        val t = textoIngresoDelHero(resumen(7466, 0, 0.0, 0.0))
        assertEquals("Sin órdenes", t.cifra)
        assertTrue(t.segunda!!.contains("no tienen una orden ligada"))
    }

    @Test
    fun unaZonaSinMontoNoRepiteSinOrdenesEnSuFila() {
        assertNull(ingresoDeZonaEnFila(zona(10, 0.0)))
        assertEquals("–", ingresoDeZonaEnFila(zona(0, 0.0)))
        assertEquals("$11,700", ingresoDeZonaEnFila(zona(6, 11700.0)))
    }

    @Test
    fun elAvisoDeZonasSinOrdenSaleUnaSolaVezConLaCuenta() {
        assertNull(avisoZonasSinOrden(listOf(zona(0, 0.0), zona(6, 11700.0))))
        assertEquals("1 zona con boletos vendidos no tiene orden ligada, por eso no muestra monto.", avisoZonasSinOrden(listOf(zona(3, 0.0), zona(6, 11700.0))))
        val aviso = avisoZonasSinOrden(listOf(zona(3, 0.0), zona(4, 0.0), zona(5, 0.0)))!!
        assertTrue(aviso, aviso.startsWith("3 zonas"))
        assertFalse(aviso.contains("Sin órdenes"))
    }

    // ── P3-G3 ──

    @Test
    fun conUnoODosDiasDeVentaNoHayBarras() {
        assertFalse(usaBarrasPorDia(1))
        assertFalse(usaBarrasPorDia(2))
        assertTrue(usaBarrasPorDia(3))
    }

    // ── P3-G4 ──

    @Test
    fun elAnilloCreceConLaLetraYLaCifraSiempreCabeEnElAro() {
        assertEquals(176f, ladoDelAnillo(1.0f), 0.01f)
        assertEquals(264f, ladoDelAnillo(1.5f), 0.01f)
        assertEquals(264f, ladoDelAnillo(2.0f), 0.01f)
        for (escala in listOf(1.0f, 1.3f, 2.0f)) {
            for (caracteres in 1..8) {
                val sp = tamCifraDelAnillo(caracteres, escala)
                // Ancho aproximado de la cifra en dp: 0.56 em por carácter, ya con la escala de letra.
                val ancho = 0.56f * caracteres * sp * escala
                assertTrue("$caracteres cifras a $escala: $ancho", ancho <= ladoDelAnillo(escala) * 0.8f + 0.5f)
            }
        }
        assertEquals(48f, tamCifraDelAnillo(1, 1.0f), 0.01f)
    }
}
