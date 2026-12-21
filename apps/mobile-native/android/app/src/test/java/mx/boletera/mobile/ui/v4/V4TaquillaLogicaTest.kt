package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.DiaVenta
import mx.boletera.mobile.data.PosBoletoOrden
import mx.boletera.mobile.data.PosOferta
import mx.boletera.mobile.data.lugarLegible
import mx.boletera.mobile.ui.mapa.CapaPlano
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Lógica pura de Taquilla y Promotor v4: cómo se dicen los lugares, el color y la barra de cada zona, y la gráfica de 7 días. */
class V4TaquillaLogicaTest {
    private fun b(codigo: String, lugar: String) = PosBoletoOrden(codigo, "ACTIVE", lugar)
    private fun o(id: String, precio: Double, libres: Int?, total: Int? = null, disponible: Boolean = true) =
        PosOferta(id, "Zona $id", precio, libres, disponible, zona = id, total = total)

    @Test
    fun losBoletosDeUnaZonaSinButacasSeDicenJuntos() {
        val boletos = listOf(b("A1", "GENERAL-GENERAL-6"), b("A2", "GENERAL-GENERAL-7"))
        val lugares = lugaresDeEntrega(boletos)
        assertEquals(1, lugares.size)
        assertEquals("GENERAL · 2 boletos", lugares[0].texto)
        assertEquals(listOf("A1", "A2"), lugares[0].codigos)
        assertEquals("GENERAL · 2 boletos", resumenDeEntrega(boletos))
        assertFalse(resumenDeEntrega(boletos).contains("Fila"))
    }

    @Test
    fun unSoloBoletoGeneralDiceUnBoleto() {
        assertEquals("Entrada general · 1 boleto", resumenDeEntrega(listOf(b("A1", "GA"))))
    }

    @Test
    fun losBoletosConButacaConservanSuLugarYElOrden() {
        val boletos = listOf(b("A1", "Platea 104-C-3"), b("A2", "Pista-GA-9"), b("A3", "Platea 104-C-4"))
        val lugares = lugaresDeEntrega(boletos)
        assertEquals(3, lugares.size)
        assertEquals(lugarLegible("Platea 104-C-3"), lugares[0].texto)
        assertEquals("Pista · 1 boleto", lugares[1].texto)
        assertEquals(lugarLegible("Platea 104-C-4"), lugares[2].texto)
    }

    @Test
    fun unaOrdenSinBoletosLoDice() {
        assertEquals("Sin boletos", resumenDeEntrega(emptyList()))
    }

    @Test
    fun laBarraDeDisponiblesSoloSePintaConElTotalDelServidor() {
        val todas = listOf(o("a", 500.0, 50, total = 200), o("b", 900.0, 200), o("c", 1200.0, 100))
        assertEquals(0.25f, fraccionDisponible(todas[0])!!, 0.0001f)
        // Sin total no hay barra: no se compara contra la zona con más libres ni se inventa un aforo.
        assertNull(fraccionDisponible(todas[1]))
        assertNull(fraccionDisponible(todas[2]))
    }

    @Test
    fun laBarraConTotalNuncaBajaDelMinimoNiSePasaDelTope() {
        assertEquals(0.04f, fraccionDisponible(o("a", 500.0, 1, total = 1000))!!, 0.0001f)
        assertEquals(0f, fraccionDisponible(o("b", 900.0, 0, total = 100))!!, 0f)
        assertEquals(1f, fraccionDisponible(o("d", 1.0, 500, total = 100))!!, 0f)
        // Sin libres conocidos o sin total: sin barra.
        assertNull(fraccionDisponible(o("c", 100.0, null, total = 100)))
        assertNull(fraccionDisponible(o("e", 100.0, 5)))
        assertNull(fraccionDisponible(o("f", 100.0, 5, total = 0)))
    }

    @Test
    fun quedanPocosConTotalEsElQuinceYSinTotalSonVeinte() {
        assertTrue(quedanPocos(o("a", 1.0, 15, total = 100)))
        assertFalse(quedanPocos(o("a", 1.0, 16, total = 100)))
        assertTrue(quedanPocos(o("a", 1.0, 20)))
        assertFalse(quedanPocos(o("a", 1.0, 21)))
        assertFalse(quedanPocos(o("a", 1.0, 0)))
        assertFalse(quedanPocos(o("a", 1.0, null)))
    }

    @Test
    fun cadaZonaTomaElColorDeSuPrecioIgualQueEnElPlano() {
        val estilo = v4EstiloPlano(V4Paleta.Marfil, V4Tinte.de(V4Tinte.MATIZ_RESPALDO, false), CapaPlano.PRECIO)
        val todas = listOf(o("a", 500.0, 10), o("b", 900.0, 10), o("c", 900.0, 10), o("d", 1500.0, 0, disponible = false))
        val a = colorDeZonaDeVenta(todas, todas[0], estilo)
        val b = colorDeZonaDeVenta(todas, todas[1], estilo)
        val c = colorDeZonaDeVenta(todas, todas[2], estilo)
        assertEquals("mismo precio, mismo color", b, c)
        assertTrue("precios distintos, colores distintos", a != b)
        assertEquals("agotada en gris", estilo.agotadaBorde, colorDeZonaDeVenta(todas, todas[3], estilo))
    }

    // ── Promotor: ventas por día ──

    @Test
    fun laGraficaTieneSiempreSieteDiasYPonceroDondeNoHuboVenta() {
        // 21-dic-2026 12:00 en México (18:00Z): hoy es lunes.
        val ahora = java.time.Instant.parse("2026-12-21T18:00:00Z").toEpochMilli()
        val dias = listOf(DiaVenta("2026-12-21", 3, 5, 2500.0), DiaVenta("2026-12-19T00:00:00.000Z".take(10), 1, 2, 800.0), DiaVenta("2026-11-01", 9, 9, 9999.0))
        val g = ultimosDiasDeVentas(dias, ahora)
        assertEquals(7, g.size)
        assertEquals("2026-12-15", g.first().dia)
        assertEquals("2026-12-21", g.last().dia)
        assertTrue(g.last().esHoy)
        assertEquals(1, g.count { it.esHoy })
        assertEquals("lun", g.last().rotulo)
        assertEquals(2500.0, g.last().ingreso, 0.0)
        assertEquals(5, g.last().boletos)
        // El sábado 19 vendió; el domingo 20 no: queda en cero y no corre las barras.
        assertEquals(800.0, g[4].ingreso, 0.0)
        assertEquals("sáb", g[4].rotulo)
        assertEquals(0.0, g[5].ingreso, 0.0)
        // Lo de hace más de siete días no entra.
        assertEquals(3300.0, g.sumOf { it.ingreso }, 0.0)
    }

    @Test
    fun elDiaNoSeCorreSiLaHoraDeMexicoYaEsOtroDiaQueEnUtc() {
        // 22:30 del 20-dic en México = 04:30Z del 21: el día de México sigue siendo el 20.
        val ahora = java.time.Instant.parse("2026-12-21T04:30:00Z").toEpochMilli()
        val g = ultimosDiasDeVentas(listOf(DiaVenta("2026-12-20", 1, 1, 100.0)), ahora)
        assertEquals("2026-12-20", g.last().dia)
        assertEquals(100.0, g.last().ingreso, 0.0)
    }

    @Test
    fun elDineroSeAcortaParaPonerloSobreUnaBarra() {
        assertEquals("\$0", pesosCompactos(0.0))
        assertEquals("\$850", pesosCompactos(850.0))
        assertEquals("\$1.2k", pesosCompactos(1234.0))
        assertEquals("\$1k", pesosCompactos(1000.0))
        assertEquals("\$12k", pesosCompactos(12_400.0))
        assertEquals("\$128k", pesosCompactos(128_000.0))
        assertEquals("\$1.5M", pesosCompactos(1_500_000.0))
        assertEquals("\$1M", pesosCompactos(999_800.0))
    }
}
