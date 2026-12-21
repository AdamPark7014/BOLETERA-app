package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Ventas cruzadas del promotor (`promoter/events/:id/sales-matrix`). La forma del JSON es la que arma `salesMatrix` en
 * promoter-portal.service.ts: `zones` con `offerId/name/price/capacity` y `cells` con `offerId/day/channel/buyerType/tickets/
 * revenue/orders`. Las cifras de aquí son inventadas para la prueba; no son de ningún evento.
 */
class VentasCruzadasTest {

    private val json = """
        {"eventId":"e1",
         "zones":[
           {"offerId":"z1","name":"Platea 101","price":1800,"capacity":100},
           {"offerId":"z2","name":"Platea 102 · Visibilidad limitada","price":1500,"capacity":50},
           {"offerId":"z3","name":"General","price":600,"capacity":400},
           {"offerId":"z4","name":"Palco","price":5000,"capacity":null}],
         "cells":[
           {"offerId":"z1","day":"2026-12-14","channel":"WEB","buyerType":"General","tickets":10,"revenue":18000,"orders":6},
           {"offerId":"z1","day":"2026-12-15","channel":"TAQUILLA","buyerType":"INAPAM","tickets":2,"revenue":1800,"orders":2},
           {"offerId":"z2","day":"2026-12-15","channel":"WEB","buyerType":"General","tickets":4,"revenue":6000,"orders":3},
           {"offerId":"z3","day":"2026-12-15","channel":"WEB","buyerType":"General","tickets":30,"revenue":18000,"orders":12},
           {"offerId":"z3","day":"2026-12-15","channel":"TAQUILLA","buyerType":"General","tickets":6,"revenue":3600,"orders":5}]}
    """.trimIndent()

    private val matriz get() = parseMatrizDeVentas(json)

    @Test fun leeLasZonasYLasCeldasDelApi() {
        val m = matriz
        assertEquals(4, m.zonas.size)
        assertEquals(5, m.celdas.size)
        assertEquals(100, m.zonas[0].cupo)
        assertNull("capacity null = sin tope", m.zonas[3].cupo)
        assertEquals(52, m.boletosTotales)
        assertTrue(m.seMuestra)
        assertEquals("INAPAM", m.celdas[1].tipo)
    }

    @Test fun sinVentasNoSeMuestra() {
        val vacia = parseMatrizDeVentas("""{"eventId":"e1","zones":[{"offerId":"z1","name":"General","price":600,"capacity":10}],"cells":[]}""")
        assertFalse(vacia.seMuestra)
        assertEquals(0, vacia.boletosTotales)
    }

    @Test fun unTipoDeCompradorVacioEsGeneral() {
        val m = parseMatrizDeVentas(
            """{"zones":[{"offerId":"z1","name":"A","price":1,"capacity":1}],"cells":[{"offerId":"z1","day":"2026-12-14","channel":"WEB","buyerType":null,"tickets":1,"revenue":1,"orders":1}]}""",
        )
        assertEquals("General", m.celdas.single().tipo)
    }

    @Test fun lasZonasConVisibilidadSeJuntanConSuFamilia() {
        assertEquals("Platea", familiaDeZona("Platea 101"))
        assertEquals("Platea", familiaDeZona("Platea 102 · Visibilidad limitada"))
        assertEquals("Nivel 300", familiaDeZona("Nivel 300 · 301"))
        assertEquals("General", familiaDeZona("General"))
        assertEquals("Palco", familiaDeZona("Palco"))
    }

    @Test fun porCanalCuentaBoletosPorFamiliaYOrdenaLasColumnasPorVentas() {
        val t = tablaDeMatriz(matriz, DimensionDeMatriz.CANAL, UnidadDeMatriz.BOLETOS)
        // En línea 44 boletos, Taquilla 8: la que más vendió, primero.
        assertEquals(listOf("En línea", "Taquilla"), t.columnas.map { it.etiqueta })
        assertEquals(listOf(44.0, 8.0), t.columnas.map { it.total })
        assertEquals(52, t.boletos)
        assertEquals(47400.0, t.ingreso, 0.001)
        assertNull(t.unica)
        val general = t.filas.first { it.zona == "General" }
        assertEquals(36.0, general.total, 0.001)
        assertEquals(listOf(30.0, 6.0), general.porColumna)
    }

    @Test fun laFilaMasRentableVaPrimeroYLaZonaSinVentasSeQuedaALaVista() {
        val t = tablaDeMatriz(matriz, DimensionDeMatriz.CANAL, UnidadDeMatriz.DINERO)
        // Platea (z1 + z2) dejó 25,800; General 21,600; Palco 0.
        assertEquals("Platea", t.filas.first().zona)
        assertEquals("General", t.filas[1].zona)
        val palco = t.filas.last()
        assertEquals("Palco", palco.zona)
        assertEquals(0.0, palco.total, 0.0)
        assertEquals(5000.0, palco.precio, 0.0)
    }

    @Test fun elDineroSumaElImporteDeBoletos() {
        val t = tablaDeMatriz(matriz, DimensionDeMatriz.CANAL, UnidadDeMatriz.DINERO)
        assertEquals(47400.0, t.total, 0.001)
        assertEquals(listOf(42000.0, 5400.0), t.columnas.map { it.total })
    }

    @Test fun porTipoDeCompradorUsaLaPalabraDelApi() {
        val t = tablaDeMatriz(matriz, DimensionDeMatriz.TIPO, UnidadDeMatriz.BOLETOS)
        assertEquals(listOf("General", "INAPAM"), t.columnas.map { it.etiqueta })
        assertEquals(listOf(50.0, 2.0), t.columnas.map { it.total })
    }

    @Test fun porDiaVaDelMasViejoAlMasNuevoYDiceElDia() {
        val t = tablaDeMatriz(matriz, DimensionDeMatriz.DIA, UnidadDeMatriz.BOLETOS)
        assertEquals(listOf("2026-12-14", "2026-12-15"), t.columnas.map { it.clave })
        assertEquals(listOf("lun 14 dic", "mar 15 dic"), t.columnas.map { it.etiqueta })
        assertEquals(listOf(10.0, 42.0), t.columnas.map { it.total })
    }

    @Test fun soloLosUltimosSieteDiasYLosTotalesCuadranConLoQueSeVe() {
        val celdas = (1..9).map { d ->
            CeldaDeMatriz("z1", "2026-12-%02d".format(d), "WEB", "General", boletos = d, ingreso = d * 10.0, ordenes = 1)
        }
        val m = MatrizDeVentas(listOf(ZonaDeMatriz("z1", "General", 10.0, 100)), celdas)
        val t = tablaDeMatriz(m, DimensionDeMatriz.DIA, UnidadDeMatriz.BOLETOS)
        assertEquals(7, t.columnas.size)
        assertEquals("2026-12-03", t.columnas.first().clave)
        assertEquals("2026-12-09", t.columnas.last().clave)
        // 3 + 4 + … + 9 = 42; los dos días que no se ven no suman.
        assertEquals(42.0, t.filas.single().total, 0.0)
        assertEquals(42.0, t.total, 0.0)
        assertEquals(42, t.boletos)
    }

    @Test fun unaSolaColumnaSeDiceConPalabrasNoSePinta() {
        val m = MatrizDeVentas(
            listOf(ZonaDeMatriz("z1", "General", 10.0, 100)),
            listOf(CeldaDeMatriz("z1", "2026-12-14", "WEB", "General", 5, 50.0, 2), CeldaDeMatriz("z1", "2026-12-15", "WEB", "General", 3, 30.0, 1)),
        )
        val porCanal = tablaDeMatriz(m, DimensionDeMatriz.CANAL, UnidadDeMatriz.BOLETOS)
        assertNotNull(porCanal.unica)
        assertEquals("En línea", porCanal.unica?.etiqueta)
        assertEquals(8.0, porCanal.filas.single().total, 0.0)
    }

    @Test fun elAforoYLosVendidosSalenDelResumenSiSeDa() {
        val resumen = listOf(
            ZonaResumen("z1", "Platea 101", 1800.0, capacidad = 100, vendidos = 60, retenidos = 0, disponibles = 40, ingreso = 0.0),
            ZonaResumen("z2", "Platea 102 · Visibilidad limitada", 1500.0, capacidad = 50, vendidos = 10, retenidos = 0, disponibles = 40, ingreso = 0.0),
            ZonaResumen("z3", "General", 600.0, capacidad = 400, vendidos = 36, retenidos = 0, disponibles = 364, ingreso = 0.0),
            ZonaResumen("z4", "Palco", 5000.0, capacidad = 20, vendidos = 0, retenidos = 0, disponibles = 20, ingreso = 0.0),
        )
        val t = tablaDeMatriz(matriz, DimensionDeMatriz.CANAL, UnidadDeMatriz.BOLETOS, resumen)
        val platea = t.filas.first { it.zona == "Platea" }
        assertEquals(150, platea.aforo)
        assertEquals(70, platea.vendidos)
        assertEquals(1800.0, platea.precio, 0.0)
        assertEquals(20, t.filas.first { it.zona == "Palco" }.aforo)
    }

    @Test fun sinResumenElAforoSaleDeLaMatrizYLosVendidosDeLasCeldas() {
        val t = tablaDeMatriz(matriz, DimensionDeMatriz.CANAL, UnidadDeMatriz.BOLETOS)
        val general = t.filas.first { it.zona == "General" }
        assertEquals(400, general.aforo)
        assertEquals(36, general.vendidos)
        assertEquals(0, t.filas.first { it.zona == "Palco" }.aforo)
    }

    @Test fun lasEtiquetasDeCanalDicenLoMismoQueLaWeb() {
        assertEquals("En línea", etiquetaDeCanalDeMatriz("WEB"))
        assertEquals("Taquilla", etiquetaDeCanalDeMatriz("TAQUILLA"))
        assertEquals("App", etiquetaDeCanalDeMatriz("MOBILE"))
        assertEquals("Aliados", etiquetaDeCanalDeMatriz("API"))
        assertEquals("Sin canal", etiquetaDeCanalDeMatriz(""))
        assertEquals("Kiosco", etiquetaDeCanalDeMatriz("KIOSCO"))
    }

    @Test fun losDiasSeEscribenEnEspanolSinJavaTime() {
        assertEquals("lun 14 dic", etiquetaDeDiaDeMatriz("2026-12-14"))
        assertEquals("domingo 20 de diciembre", etiquetaDeDiaDeMatriz("2026-12-20", largo = true))
        assertEquals("sáb 2 ene", etiquetaDeDiaDeMatriz("2027-01-02"))
        assertEquals("no es fecha", etiquetaDeDiaDeMatriz("no es fecha"))
        assertEquals("2026-13-01", etiquetaDeDiaDeMatriz("2026-13-01"))
    }
}
