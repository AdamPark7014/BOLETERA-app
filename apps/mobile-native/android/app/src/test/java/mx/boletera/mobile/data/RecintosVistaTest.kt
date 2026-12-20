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

    /** Lo que `summarizeMap` del API (layout-view.ts) devolvió con el mapa real de la demo: 12 zonas, 8,000 butacas, 3 KB en vez de 7 MB. */
    private val resumenDelServidor = """{"version":3,"viewport":{"minX":-2326.56,"minY":118.03,"width":4641.8099999999995,"height":2581.1699999999996},"stage":{"x":-528,"y":-484,"kind":"stage","depth":484,"width":1056,"elevation":62},"sectionCount":12,"seatCount":8000,"capacity":8000,"sections":[{"id":"6oecnk-citibanamex-sec-luneta-vip-der","name":"Luneta VIP Derecha","color":"#C6A56D","seatCount":277,"capacity":277,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":200.27,"minY":158.03,"maxX":842.87,"maxY":782.66},"shape":null},{"id":"6oecnk-citibanamex-sec-luneta-vip","name":"Luneta VIP","color":"#D8C08A","seatCount":455,"capacity":455,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-433.23,"minY":318.85,"maxX":433.23,"maxY":921.93},"shape":null},{"id":"6oecnk-citibanamex-sec-luneta-vip-izq","name":"Luneta VIP Izquierda","color":"#C6A56D","seatCount":277,"capacity":277,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-842.87,"minY":158.03,"maxX":-200.27,"maxY":782.66},"shape":null},{"id":"6oecnk-citibanamex-sec-luneta-der","name":"Luneta Derecha","color":"#B07A4F","seatCount":705,"capacity":705,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":550.98,"minY":422.99,"maxX":1550.68,"maxY":1443.77},"shape":null},{"id":"6oecnk-citibanamex-sec-luneta-central","name":"Luneta Central","color":"#C9847A","seatCount":1133,"capacity":1133,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-811.79,"minY":913.23,"maxX":811.79,"maxY":1685.16},"shape":null},{"id":"6oecnk-citibanamex-sec-luneta-izq","name":"Luneta Izquierda","color":"#B07A4F","seatCount":705,"capacity":705,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-1550.68,"minY":422.99,"maxX":-550.98,"maxY":1443.77},"shape":null},{"id":"6oecnk-citibanamex-sec-balcon-1-der","name":"Balcón 1 Derecho","color":"#8EAFD0","seatCount":708,"capacity":708,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":819.6,"minY":819.6,"maxX":1987.9,"maxY":1987.9},"shape":null},{"id":"6oecnk-citibanamex-sec-balcon-1-central","name":"Balcón 1 Central","color":"#8EAFD0","seatCount":977,"capacity":977,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-947.83,"minY":1640.78,"maxX":947.83,"maxY":2229.17},"shape":null},{"id":"6oecnk-citibanamex-sec-balcon-1-izq","name":"Balcón 1 Izquierdo","color":"#8EAFD0","seatCount":708,"capacity":708,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-1987.9,"minY":819.6,"maxX":-819.6,"maxY":1987.9},"shape":null},{"id":"6oecnk-citibanamex-sec-balcon-2-der","name":"Balcón 2 Derecho","color":"#8EAE96","seatCount":627,"capacity":627,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":990.64,"minY":1208.56,"maxX":2275.25,"maxY":2415.94},"shape":null},{"id":"6oecnk-citibanamex-sec-balcon-2-central","name":"Balcón 2 Central","color":"#9C86B8","seatCount":800,"capacity":800,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-1037.78,"minY":2163.43,"maxX":1037.78,"maxY":2659.2},"shape":null},{"id":"6oecnk-citibanamex-sec-balcon-2-izq","name":"Balcón 2 Izquierdo","color":"#8EAE96","seatCount":628,"capacity":628,"generalAdmission":false,"priceRank":null,"levelId":null,"box":{"minX":-2286.56,"minY":1208.56,"maxX":-990.64,"maxY":2415.94},"shape":null}]}"""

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

    @Test fun `el resumen real de la demo se lee entero y se dibuja con lo grande primero`() {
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
