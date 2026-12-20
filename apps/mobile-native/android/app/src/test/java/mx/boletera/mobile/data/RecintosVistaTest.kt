package mx.boletera.mobile.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** Lo nuevo del API del 20-12 (ca77faee): resumen para miniaturas, vista previa (dryRun), guardado corto y alta de recinto. */
class RecintosVistaTest {

    private val resumenJson = """
        {"version":3,"viewport":{"width":800,"height":500},
         "stage":{"x":-100,"y":-200,"width":200,"depth":60,"kind":"stage"},
         "sectionCount":2,"seatCount":2,"capacity":502,
         "sections":[
           {"id":"s1","name":"VIP","color":"#ff0000","seatCount":2,"capacity":2,"generalAdmission":false,"priceRank":1,"levelId":null,
            "box":{"minX":10,"minY":5,"maxX":30,"maxY":20},"shape":null},
           {"id":"s2","name":"General","color":"#00ff00","seatCount":0,"capacity":500,"generalAdmission":true,"priceRank":null,"levelId":null,
            "box":null,"shape":{"points":[[100,0],[300,0],[300,100],[100,100]]}}
         ]}
    """.trimIndent()

    private val mapaJson = """
        {"version":3,"viewport":{"width":800,"height":500},
         "sections":[
           {"id":"s1","name":"VIP","slug":"vip","color":"#ff0000","priceRank":1,
            "seats":[{"id":"a","label":"A1","x":10,"y":20},{"id":"b","label":"A2","x":30,"y":5}]},
           {"id":"s2","name":"General","slug":"general","color":"#00ff00","capacity":500,"seats":[]}
         ]}
    """.trimIndent()

    /**
     * Lo que `summarizeMap` del API devolvía ANTES de a7946254 con el mapa real de la demo: 12 zonas, 8,000 butacas, 3 KB en vez de 7 MB.
     * Sin contorno en las zonas con butacas (`shape: null`): solo quedan las cajas.
     */
    private val resumenDelServidor = """{"version":3,"viewport":{"minX":-2326.56,"minY":118.03,"width":4641.8099999999995,"height":2581.1699999999996},"stage":{"x":-528,"y":-484,"kind":"stage","depth":484,"width":1056,"elevation":62},"sectionCount":12,"seatCount":8000,"capacity":8000,"sections":[{"id":"6oecnk-citibanamex-sec-luneta-vip-der","name":"Luneta VIP Derecha","color":"#C6A56D","seatCount":277,"capacity":277,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":200.27,"minY":158.03,"maxX":842.87,"maxY":782.66},"shape":null},{"id":"6oecnk-citibanamex-sec-luneta-vip","name":"Luneta VIP","color":"#D8C08A","seatCount":455,"capacity":455,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-433.23,"minY":318.85,"maxX":433.23,"maxY":921.93},"shape":null},{"id":"6oecnk-citibanamex-sec-luneta-vip-izq","name":"Luneta VIP Izquierda","color":"#C6A56D","seatCount":277,"capacity":277,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-842.87,"minY":158.03,"maxX":-200.27,"maxY":782.66},"shape":null},{"id":"6oecnk-citibanamex-sec-luneta-der","name":"Luneta Derecha","color":"#B07A4F","seatCount":705,"capacity":705,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":550.98,"minY":422.99,"maxX":1550.68,"maxY":1443.77},"shape":null},{"id":"6oecnk-citibanamex-sec-luneta-central","name":"Luneta Central","color":"#C9847A","seatCount":1133,"capacity":1133,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-811.79,"minY":913.23,"maxX":811.79,"maxY":1685.16},"shape":null},{"id":"6oecnk-citibanamex-sec-luneta-izq","name":"Luneta Izquierda","color":"#B07A4F","seatCount":705,"capacity":705,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-1550.68,"minY":422.99,"maxX":-550.98,"maxY":1443.77},"shape":null},{"id":"6oecnk-citibanamex-sec-balcon-1-der","name":"Balcón 1 Derecho","color":"#8EAFD0","seatCount":708,"capacity":708,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":819.6,"minY":819.6,"maxX":1987.9,"maxY":1987.9},"shape":null},{"id":"6oecnk-citibanamex-sec-balcon-1-central","name":"Balcón 1 Central","color":"#8EAFD0","seatCount":977,"capacity":977,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-947.83,"minY":1640.78,"maxX":947.83,"maxY":2229.17},"shape":null},{"id":"6oecnk-citibanamex-sec-balcon-1-izq","name":"Balcón 1 Izquierdo","color":"#8EAFD0","seatCount":708,"capacity":708,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-1987.9,"minY":819.6,"maxX":-819.6,"maxY":1987.9},"shape":null},{"id":"6oecnk-citibanamex-sec-balcon-2-der","name":"Balcón 2 Derecho","color":"#8EAE96","seatCount":627,"capacity":627,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":990.64,"minY":1208.56,"maxX":2275.25,"maxY":2415.94},"shape":null},{"id":"6oecnk-citibanamex-sec-balcon-2-central","name":"Balcón 2 Central","color":"#9C86B8","seatCount":800,"capacity":800,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-1037.78,"minY":2163.43,"maxX":1037.78,"maxY":2659.2},"shape":null},{"id":"6oecnk-citibanamex-sec-balcon-2-izq","name":"Balcón 2 Izquierdo","color":"#8EAE96","seatCount":628,"capacity":628,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-2286.56,"minY":1208.56,"maxX":-990.64,"maxY":2415.94},"shape":null}]}"""

    /**
     * Lo que `summarizeMap` devuelve DESPUÉS de a7946254 con tres zonas reales de la demo (VIP derecha, Luneta central, Balcón 2 izquierdo):
     * `shape.points` es el casco de sus butacas y `shapeSource` dice «hull».
     */
    private val cascoDelServidor = """{"version":3,"viewport":{"minX":-2326.56,"minY":118.03,"width":4641.8099999999995,"height":2581.1699999999996},"stage":{"x":-528,"y":-484,"kind":"stage","depth":484,"width":1056,"elevation":62},"sectionCount":3,"seatCount":2038,"capacity":2038,"sections":[{"id":"6oecnk-citibanamex-sec-luneta-vip-der","name":"Luneta VIP Derecha","color":"#C6A56D","seatCount":277,"capacity":277,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":200.27,"minY":158.03,"maxX":842.87,"maxY":782.66},"shape":{"points":[[200.27,289.48],[314.53,158.03],[526.93,242.37],[773.67,342.28],[842.87,373.7],[833.72,393.7],[824.09,413.48],[813.99,433.03],[803.42,452.32],[792.4,471.36],[780.93,490.13],[769.01,508.63],[756.66,526.83],[743.87,544.73],[730.67,562.33],[717.04,579.6],[703.01,596.54],[688.58,613.14],[673.75,629.4],[658.54,645.29],[642.96,660.82],[627.01,675.98],[610.7,690.74],[594.05,705.12],[577.06,719.09],[559.74,732.65],[542.1,745.8],[524.15,758.52],[505.9,770.81],[487.37,782.66],[467,750.58],[446.63,718.5],[313.34,488.07]]},"shapeSource":"hull"},{"id":"6oecnk-citibanamex-sec-luneta-central","name":"Luneta Central","color":"#C9847A","seatCount":1133,"capacity":1133,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-811.79,"minY":913.23,"maxX":811.79,"maxY":1685.16},"shape":{"points":[[-811.79,1476.79],[-800.57,1439.57],[-495.94,913.23],[495.94,913.23],[800.57,1439.57],[811.79,1476.79],[792.44,1487.26],[772.96,1497.48],[753.34,1507.44],[733.6,1517.15],[713.73,1526.59],[693.74,1535.78],[673.63,1544.71],[653.41,1553.37],[633.08,1561.77],[612.63,1569.9],[592.09,1577.76],[571.44,1585.36],[550.7,1592.68],[529.86,1599.73],[508.93,1606.52],[487.91,1613.02],[466.81,1619.25],[445.64,1625.21],[424.38,1630.89],[403.05,1636.29],[381.66,1641.41],[360.2,1646.25],[338.68,1650.82],[317.1,1655.1],[295.46,1659.1],[273.78,1662.81],[252.05,1666.24],[230.28,1669.39],[208.46,1672.26],[186.62,1674.84],[164.74,1677.13],[142.83,1679.14],[120.9,1680.86],[98.94,1682.29],[76.97,1683.44],[54.99,1684.3],[33,1684.88],[11,1685.16],[-11,1685.16],[-33,1684.88],[-54.99,1684.3],[-76.97,1683.44],[-98.94,1682.29],[-120.9,1680.86],[-142.83,1679.14],[-164.74,1677.13],[-186.62,1674.84],[-208.46,1672.26],[-230.28,1669.39],[-252.05,1666.24],[-273.78,1662.81],[-295.46,1659.1],[-317.1,1655.1],[-338.68,1650.82],[-360.2,1646.25],[-381.66,1641.41],[-403.05,1636.29],[-424.38,1630.89],[-445.64,1625.21],[-466.81,1619.25],[-487.91,1613.02],[-508.93,1606.52],[-529.86,1599.73],[-550.7,1592.68],[-571.44,1585.36],[-592.09,1577.76],[-612.63,1569.9],[-633.08,1561.77],[-653.41,1553.37],[-673.63,1544.71],[-693.74,1535.78],[-713.73,1526.59],[-733.6,1517.15],[-753.34,1507.44],[-772.96,1497.48],[-792.44,1487.26]]},"shapeSource":"hull"},{"id":"6oecnk-citibanamex-sec-balcon-2-izq","name":"Balcón 2 Izquierdo","color":"#8EAE96","seatCount":628,"capacity":628,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-2286.56,"minY":1208.56,"maxX":-990.64,"maxY":2415.94},"shape":{"points":[[-2286.56,1357.57],[-2254.13,1337.76],[-2091.96,1238.72],[-2021.47,1208.56],[-990.64,2136.73],[-1013.27,2209.98],[-1062.19,2312.96],[-1078.5,2347.29],[-1111.12,2415.94],[-1131.07,2406.66],[-1150.94,2397.22],[-1170.74,2387.62],[-1190.45,2377.85],[-1210.08,2367.92],[-1229.63,2357.83],[-1249.09,2347.57],[-1268.47,2337.16],[-1287.77,2326.59],[-1306.97,2315.85],[-1326.08,2304.96],[-1345.11,2293.91],[-1364.04,2282.7],[-1382.88,2271.34],[-1401.62,2259.82],[-1420.27,2248.15],[-1438.82,2236.32],[-1457.27,2224.34],[-1475.62,2212.21],[-1493.87,2199.93],[-1512.02,2187.49],[-1530.07,2174.91],[-1548.01,2162.18],[-1565.85,2149.3],[-1583.57,2136.27],[-1601.19,2123.09],[-1618.7,2109.77],[-1636.1,2096.31],[-1653.39,2082.7],[-1670.56,2068.95],[-1687.62,2055.06],[-1704.56,2041.03],[-1721.39,2026.86],[-1738.1,2012.55],[-1754.69,1998.1],[-1771.16,1983.51],[-1787.51,1968.79],[-1803.74,1953.94],[-1819.84,1938.95],[-1835.82,1923.83],[-1851.67,1908.57],[-1867.4,1893.19],[-1883,1877.67],[-1898.47,1862.03],[-1913.81,1846.26],[-1929.02,1830.37],[-1944.09,1814.34],[-1959.04,1798.2],[-1973.85,1781.93],[-1988.52,1765.54],[-2003.06,1749.03],[-2017.46,1732.4],[-2031.72,1715.65],[-2045.85,1698.78],[-2059.83,1681.8],[-2073.68,1664.7],[-2087.38,1647.48],[-2100.93,1630.16],[-2114.35,1612.72],[-2127.62,1595.17],[-2140.74,1577.52],[-2153.72,1559.75],[-2166.55,1541.88],[-2179.23,1523.91],[-2191.77,1505.82],[-2204.15,1487.64],[-2216.38,1469.35],[-2228.46,1450.97],[-2240.39,1432.48],[-2252.16,1413.9],[-2263.78,1395.22],[-2275.25,1376.44]]},"shapeSource":"hull"}]}"""

    private val layoutCampos = """"id":"l1","version":4,"publishStatus":"DRAFT","salesLocked":false,"soldTicketCount":0,"linkedEventCount":2,"updatedAt":"2026-12-20T10:00:00.000Z""""

    /* ── Resumen ── */

    @Test fun `el resumen trae cada zona con su caja, su contorno y su nivel de precio`() {
        val r = parseResumenMapa(JSONObject(resumenJson))
        assertEquals(2, r.zonas.size)
        assertEquals(502, r.capacidad)
        assertEquals(2, r.butacas)
        val vip = r.zonas[0]
        assertEquals("VIP", vip.nombre)
        assertTrue(vip.conButacas)
        assertEquals(1, vip.nivelPrecio)
        assertEquals(20.0, vip.caja!!.ancho, 0.0)
        assertEquals(15.0, vip.caja!!.alto, 0.0)
        assertTrue(vip.forma.isEmpty())
        val general = r.zonas[1]
        assertFalse(general.conButacas)
        assertEquals(500, general.aforo)
        assertNull(general.nivelPrecio)
        assertNull(general.caja)
        assertEquals(4, general.forma.size)
        assertEquals(listOf(Punto(-100.0, -200.0), Punto(100.0, -200.0), Punto(100.0, -140.0), Punto(-100.0, -140.0)), r.escenario)
    }

    @Test fun `la silueta del resumen dibuja primero lo grande y la caja de una sola fila tiene grosor`() {
        val s = Silueta.deResumen(parseResumenMapa(JSONObject(resumenJson)))
        assertEquals(2, s.zonas.size)
        // La zona de pie (200 × 100) va primero y la caja de 20 × 15 queda encima.
        assertEquals("#00ff00", s.zonas[0].color)
        assertEquals("#ff0000", s.zonas[1].color)
        assertEquals(-100.0, s.minX, 0.0)
        assertEquals(-200.0, s.minY, 0.0)
        assertEquals(400.0, s.ancho, 0.0)
        assertEquals(300.0, s.alto, 0.0)
        val fila = CajaMapa(5.0, 5.0, 25.0, 5.0).esquinas()
        assertEquals(0.0, fila.minOf { it.y }, 0.0)
        assertEquals(10.0, fila.maxOf { it.y }, 0.0)
        assertEquals(5.0, fila.minOf { it.x }, 0.0)
        assertEquals(25.0, fila.maxOf { it.x }, 0.0)
    }

    @Test fun `con el casco del servidor la miniatura dibuja el contorno de las butacas y no las cajas`() {
        val r = parseResumenMapa(JSONObject(cascoDelServidor))
        assertEquals(3, r.zonas.size)
        assertEquals(listOf("hull", "hull", "hull"), r.zonas.map { it.fuenteForma })
        assertEquals(listOf(33, 82, 81), r.zonas.map { it.forma.size })
        // El contorno de dibujo es el casco; la caja queda de respaldo.
        assertEquals(r.zonas[1].forma, r.zonas[1].contorno)
        assertNotNull(r.zonas[1].caja)
        val s = Silueta.deResumen(r)
        assertEquals(listOf(82, 81, 33), s.zonas.map { it.contorno.size })
        // Se dibuja primero lo de más área del casco (Luneta central), no lo de más área de caja (Balcón 2 izquierdo).
        assertEquals(listOf("#C9847A", "#8EAE96", "#C6A56D"), s.zonas.map { it.color })
        assertEquals(-2286.56, s.minX, 0.01)
        assertEquals(-484.0, s.minY, 0.01)
        assertEquals(3129.43, s.ancho, 0.01)
        assertEquals(2899.94, s.alto, 0.01)
    }

    @Test fun `sin casco o con menos de tres puntos la zona cae a su caja`() {
        val sinCasco = parseResumenMapa(JSONObject(resumenDelServidor)).zonas[0]
        assertNull(sinCasco.fuenteForma)
        assertTrue(sinCasco.forma.isEmpty())
        assertEquals(4, sinCasco.contorno.size)
        val dosPuntos = ZonaDeResumen("z", "Z", "#fff", 2, true, null, CajaMapa(0.0, 0.0, 20.0, 20.0), listOf(Punto(0.0, 0.0), Punto(1.0, 1.0)))
        assertEquals(CajaMapa(0.0, 0.0, 20.0, 20.0).esquinas(), dosPuntos.contorno)
        val nada = ZonaDeResumen("z", "Z", "#fff", 2, true, null, null, emptyList())
        assertTrue(nada.contorno.isEmpty())
        assertTrue(Silueta.deResumen(ResumenMapa(listOf(nada), emptyList(), 2, 2)).zonas.isEmpty())
    }

    @Test fun `el area de un poligono no depende del sentido ni del origen`() {
        val cuadro = listOf(Punto(10.0, 10.0), Punto(12.0, 10.0), Punto(12.0, 13.0), Punto(10.0, 13.0))
        assertEquals(6.0, areaDePoligono(cuadro), 1e-9)
        assertEquals(6.0, areaDePoligono(cuadro.reversed()), 1e-9)
        assertEquals(0.0, areaDePoligono(cuadro.take(2)), 0.0)
    }

    @Test fun `el resumen sin casco de la demo se lee entero y se dibuja con lo grande primero`() {
        assertTrue(resumenDelServidor.length < 5_000)
        val r = parseResumenMapa(JSONObject(resumenDelServidor))
        assertEquals(12, r.zonas.size)
        assertEquals(8000, r.capacidad)
        assertEquals(8000, r.butacas)
        assertTrue(r.zonas.all { it.conButacas && it.caja != null && it.nivelPrecio == null && it.forma.isEmpty() })
        assertEquals("Luneta VIP Derecha", r.zonas[0].nombre)
        assertEquals(277, r.zonas[0].aforo)
        assertEquals(4, r.escenario.size)
        val s = Silueta.deResumen(r)
        assertEquals(12, s.zonas.size)
        assertEquals(-2286.56, s.minX, 0.01)
        assertEquals(-484.0, s.minY, 0.01)
        assertEquals(4561.81, s.ancho, 0.01)
        assertEquals(3143.2, s.alto, 0.01)
        assertEquals("#8EAE96", s.zonas.first().color)
        assertEquals("#C6A56D", s.zonas.last().color)
    }

    @Test fun `un resumen sin zonas dibujables da una silueta vacia y no truena`() {
        val s = Silueta.deResumen(ResumenMapa(emptyList(), emptyList(), 0, 0))
        assertTrue(s.zonas.isEmpty())
        assertEquals(400.0, s.ancho, 0.0)
    }

    @Test fun `la silueta del resumen se guarda y se lee como texto`() {
        val s = Silueta.deResumen(parseResumenMapa(JSONObject(resumenJson)))
        val otra = Silueta.deTexto(s.aTexto())
        assertNotNull(otra)
        assertEquals(2, otra!!.zonas.size)
        assertEquals("#00ff00", otra.zonas[0].color)
    }

    @Test fun `la respuesta de view summary es ligera y un servidor viejo manda el mapa entero`() {
        val ligera = parseCapaResumen("""{"venue":{"id":"v","name":"Sala"},"layout":{$layoutCampos,"summary":$resumenJson}}""", "v")
        assertTrue(ligera is CapaResumen.Ligera)
        assertEquals(2, (ligera as CapaResumen.Ligera).resumen.zonas.size)

        val completa = parseCapaResumen(
            """{"venue":{"id":"v","name":"Sala"},"layout":{$layoutCampos,"mapData":$mapaJson,"sections":[{"big":true}]}}""", "v",
        )
        assertTrue(completa is CapaResumen.Completa)
        val capa = (completa as CapaResumen.Completa).capa
        assertEquals("l1", capa.layoutId)
        assertEquals(2, capa.mapa.zonas.size)
    }

    /* ── Vista previa (dryRun) ── */

    @Test fun `una vista previa trae el mapa y las lineas de sus zonas sin guardar nada`() {
        val r = parseMapaNuevo("""{"dryRun":true,"venue":{"id":"v","name":"Sala","slug":"sala"},"mapData":$mapaJson,"summary":$resumenJson}""", "v")
        assertTrue(r is ResultadoMapaNuevo.Vista)
        r as ResultadoMapaNuevo.Vista
        assertEquals(2, r.mapa.zonas.size)
        assertEquals(listOf("VIP · con butacas · 2 lugares · nivel 1", "General · de pie · 500 lugares"), r.resumen.lineas())
    }

    @Test fun `sin summary la vista previa saca el resumen del propio mapa`() {
        val r = parseMapaNuevo("""{"dryRun":true,"venue":{"id":"v"},"mapData":$mapaJson}""", "v") as ResultadoMapaNuevo.Vista
        assertEquals(502, r.resumen.capacidad)
        assertEquals("VIP · con butacas · 2 lugares · nivel 1", r.resumen.lineas()[0])
    }

    @Test fun `una vista previa vacia es un error dicho en palabras`() {
        try {
            parseMapaNuevo("""{"dryRun":true,"venue":{"id":"v"},"mapData":{"version":3,"sections":[]}}""", "v")
            fail("debía fallar")
        } catch (e: ApiException) {
            assertEquals(422, e.code)
            assertTrue(e.message.contains("No pudimos armar"))
        }
    }

    @Test fun `un servidor que ignora dryRun ya guardo el mapa y lo dice con la capa completa`() {
        val r = parseMapaNuevo("""{"venue":{"id":"v","name":"Sala"},"layout":{$layoutCampos,"mapData":$mapaJson,"sections":[]}}""", "v")
        assertTrue(r is ResultadoMapaNuevo.Guardado)
        assertEquals("l1", (r as ResultadoMapaNuevo.Guardado).capa.layoutId)
        assertTrue(parseMapaNuevo("""{"dryRun":false,"venue":{"id":"v"},"layout":{$layoutCampos,"mapData":$mapaJson}}""", "v") is ResultadoMapaNuevo.Guardado)
    }

    @Test fun `la linea de una zona dice el tipo, los lugares y el nivel`() {
        assertEquals("Pista · de pie", lineaDeZona("Pista", false, 0))
        assertEquals("Palco · con butacas · 1 lugar", lineaDeZona("Palco", true, 1))
        assertEquals("Platea · con butacas · 1,200 lugares · nivel 2", lineaDeZona("Platea", true, 1200, 2))
    }

    /* ── Guardado corto ── */

    @Test fun `el guardado corto devuelve el layout y conserva el mapa que se mando`() {
        val mapa = MapaEditable.desdeJson(JSONObject(mapaJson))
        val capa = parseCapaGuardada("""{"venue":{"id":"v","name":"Sala"},"layout":{$layoutCampos,"summary":$resumenJson}}""", "v", mapa)
        assertNotNull(capa)
        assertEquals("l1", capa!!.layoutId)
        assertEquals(4, capa.version)
        assertEquals(EstadoMapa.BORRADOR, capa.estado)
        assertEquals(2, capa.eventosVinculados)
        assertSame(mapa, capa.mapa)
    }

    @Test fun `un guardado sin layout legible no es una falla, solo no trae datos`() {
        val mapa = MapaEditable.vacioNuevo()
        assertNull(parseCapaGuardada("", "v", mapa))
        assertNull(parseCapaGuardada("no es json", "v", mapa))
        assertNull(parseCapaGuardada("""{"venue":{"id":"v"}}""", "v", mapa))
        assertNull(parseCapaGuardada("""{"layout":{"version":2}}""", "v", mapa))
    }

    /* ── Alta de recinto ── */

    @Test fun `el id del recinto creado sale del recinto o de su envoltorio`() {
        assertEquals("ven_1", parseRecintoCreado("""{"id":"ven_1","name":"Foro","blackouts":[]}"""))
        assertEquals("ven_2", parseRecintoCreado("""{"venue":{"id":"ven_2"}}"""))
        for (raw in listOf("{}", "", "<html>")) {
            try {
                parseRecintoCreado(raw)
                fail("debía fallar con «$raw»")
            } catch (e: ApiException) {
                assertEquals(500, e.code)
            }
        }
    }

    @Test fun `el formulario pide nombre, direccion, ciudad y estado, y el aforo es opcional`() {
        assertFalse(ReglasRecinto.validar("Foro Sol", "Viaducto 1", "CDMX", "CDMX", "").hayErrores)
        assertFalse(ReglasRecinto.validar("Foro Sol", "Viaducto 1", "CDMX", "CDMX", "65,000").hayErrores)
        val vacio = ReglasRecinto.validar(" ", "", " ", "", "")
        assertNotNull(vacio.nombre)
        assertNotNull(vacio.direccion)
        assertNotNull(vacio.ciudad)
        assertNotNull(vacio.estado)
        assertNull(vacio.aforo)
        assertNotNull(ReglasRecinto.validar("A", "x", "y", "z", "").nombre)
        assertNotNull(ReglasRecinto.validar("Foro", "x", "y", "z", "999999").aforo)
    }

    @Test fun `el aforo del recinto vacio es cero y el tope es el del mapa`() {
        assertEquals(0, ReglasRecinto.leerAforo(""))
        assertEquals(0, ReglasRecinto.leerAforo("   "))
        assertEquals(0, ReglasRecinto.leerAforo("0"))
        assertEquals(1500, ReglasRecinto.leerAforo("1,500"))
        assertEquals(1500, ReglasRecinto.leerAforo("1 500"))
        assertEquals(LimitesAforo.MAXIMO, ReglasRecinto.leerAforo("120000"))
        assertNull(ReglasRecinto.leerAforo("120001"))
        assertNull(ReglasRecinto.leerAforo("abc"))
    }
}
