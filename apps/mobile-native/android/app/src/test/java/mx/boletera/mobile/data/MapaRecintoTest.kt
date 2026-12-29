package mx.boletera.mobile.data

import mx.boletera.mobile.ui.mapa.puntoEnPoligono
import mx.boletera.mobile.ui.mapa.ubicacionDelEscenario
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** El mapa que manda el API se lee completo: zonas, asientos, escenario, niveles y estados. */
class MapaRecintoTest {

    @Test
    fun `lee las secciones que se pueden dibujar y salta la que no trae nada`() {
        val m = MapaDePrueba.mapa()
        assertEquals(listOf("platea-1", "palco-1", "pista"), m.secciones.map { it.slug })
        assertEquals(17, m.totalAsientos)
        assertTrue(m.tieneAsientos)
        assertEquals(MapaDePrueba.PASO, m.pasoAsiento, 0.001f)
    }

    @Test
    fun `une el nivel de cada seccion con su orden`() {
        val m = MapaDePrueba.mapa()
        assertEquals(0, m.secciones.first { it.slug == "platea-1" }.orden)
        assertEquals(1, m.secciones.first { it.slug == "palco-1" }.orden)
        assertEquals(listOf("Nivel 1", "Nivel 2"), m.niveles.map { it.nombre })
    }

    @Test
    fun `el escenario y la cancha se distinguen`() {
        assertEquals(TipoEscenario.ESCENARIO, MapaDePrueba.mapa("stage").escenario!!.tipo)
        assertEquals(TipoEscenario.CANCHA, MapaDePrueba.mapa("field").escenario!!.tipo)
        assertEquals(TipoEscenario.PISTA, TipoEscenario.de("field", "dirt"))
        assertEquals(TipoEscenario.CANCHA, TipoEscenario.de("field", ""))
        // La tierra solo cuenta en una pista: un escenario sigue siendo escenario.
        assertEquals(TipoEscenario.ESCENARIO, TipoEscenario.de("stage", "dirt"))
    }

    @Test
    fun `una pista sin asientos usa el poligono dibujado y guarda su aforo`() {
        val pista = MapaDePrueba.mapa().secciones.first { it.slug == "pista" }
        assertFalse(pista.tieneAsientos)
        assertEquals(500, pista.capacidad)
        assertEquals(8, pista.poligono.size)
        assertEquals(100f, pista.limites.minX, 0.001f)
        assertEquals(300f, pista.limites.maxX, 0.001f)
    }

    @Test
    fun `el numero del asiento sale de la etiqueta y el palco de metadata`() {
        val m = MapaDePrueba.mapa()
        val platea = m.secciones.first { it.slug == "platea-1" }.asientos!!
        assertEquals("A", platea.filas[0])
        assertEquals("1", platea.numeros[0])
        assertEquals("5", platea.numeros[4])
        assertEquals("Fila A · Asiento 1", platea.descripcion(0))
        val palco = m.secciones.first { it.slug == "palco-1" }.asientos!!
        assertEquals(1, palco.palcos[0])
        assertTrue(palco.restringido[0])
        assertFalse(palco.restringido[1])
        assertEquals("Palco 1 · Fila P · Asiento 2", palco.descripcion(1))
    }

    @Test
    fun `la mancha de una seccion con asientos cubre todos sus asientos y sobra medio paso`() {
        val s = MapaDePrueba.mapa().secciones.first { it.slug == "platea-1" }
        val a = s.asientos!!
        for (i in 0 until a.cantidad) {
            assertTrue("asiento $i dentro", puntoEnPoligono(a.xs[i], a.ys[i], s.poligono))
        }
        // Los asientos van de x 100 a 188 y de y 300 a 376: la mancha se pasa unas 15 unidades de cada lado.
        assertTrue(s.limites.minX < 100f - 8f)
        assertTrue(s.limites.maxX > 188f + 8f)
        assertTrue(s.limites.minY < 300f - 8f)
        assertTrue(s.limites.maxY > 376f + 8f)
    }

    @Test
    fun `una sola fila de asientos tambien tiene mancha con area`() {
        val s = MapaDePrueba.mapa().secciones.first { it.slug == "palco-1" }
        val a = s.asientos!!
        assertTrue(puntoEnPoligono(a.xs[0], a.ys[0], s.poligono))
        assertTrue(puntoEnPoligono(a.xs[1], a.ys[1], s.poligono))
        assertTrue(s.limites.alto > MapaDePrueba.PASO)
    }

    @Test
    fun `los limites del mapa incluyen el escenario`() {
        val m = MapaDePrueba.mapa()
        assertEquals(20f, m.limites.minY, 0.001f)
        assertTrue(m.limites.maxY > 376f)
        assertTrue(m.limites.minX <= 100f)
        assertTrue(m.limites.maxX >= 300f)
    }

    @Test
    fun `sin mapa o sin nada que dibujar devuelve null y la ficha lo dice`() {
        assertNull(parseMapaRecinto(null))
        assertNull(parseMapaRecinto(JSONObject()))
        val soloVacias = JSONObject().put("sections", JSONArray().put(MapaDePrueba.seccion("x", "X", "n1")))
        assertNull(parseMapaRecinto(soloVacias))
    }

    @Test
    fun `sin escenario el mapa sigue sirviendo`() {
        val s = MapaDePrueba.snapshot()
        s.getJSONObject("venue").remove("stage")
        val m = parseMapaRecinto(s)
        assertNotNull(m)
        assertNull(m!!.escenario)
        assertNull(ubicacionDelEscenario(m))
    }

    @Test
    fun `el escenario esta arriba de la grada`() {
        val m = MapaDePrueba.mapa()
        assertEquals("arriba", ubicacionDelEscenario(m))
        val g = direccionDelEscenario(m)!!
        assertTrue("direccion $g", g in 225f..315f)
    }

    @Test
    fun `el lector de pantalla sabe donde esta el escenario y que hay botones`() {
        val t = mx.boletera.mobile.ui.mapa.textoDelMapa(MapaDePrueba.mapa())
        assertTrue(t, t.contains("El escenario está arriba"))
        assertTrue(t, t.contains("acercar, alejar y, con el mapa acercado, ver todo"))
        assertTrue(mx.boletera.mobile.ui.mapa.textoDelMapa(MapaDePrueba.mapa("field")).contains("La cancha está arriba"))
    }

    @Test
    fun `traduce los estados de asiento del API`() {
        assertEquals(EstadoAsiento.DISPONIBLE, estadoDeAsiento("AVAILABLE"))
        assertEquals(EstadoAsiento.APARTADO, estadoDeAsiento("held"))
        assertEquals(EstadoAsiento.VENDIDO, estadoDeAsiento("SOLD"))
        assertEquals(EstadoAsiento.VENDIDO, estadoDeAsiento("BLOCKED"))
        assertEquals(EstadoAsiento.VENDIDO, estadoDeAsiento(null))
    }

    @Test
    fun `lee una pagina de estados con su cursor`() {
        val raw = """{"eventId":"e1","items":[
            {"id":"t1","seatId":"s-1","status":"AVAILABLE"},
            {"id":"t2","seatId":"s-2","status":"HELD"},
            {"id":"t3","seatId":"s-3","status":"SOLD"},
            {"id":"t4","status":"AVAILABLE"}],"limit":5000,"nextCursor":"t4"}"""
        val p = parsePaginaAsientos(raw)
        assertEquals(3, p.estados.size)
        assertEquals(EstadoAsiento.DISPONIBLE, p.estados["s-1"])
        assertEquals(EstadoAsiento.APARTADO, p.estados["s-2"])
        assertEquals(EstadoAsiento.VENDIDO, p.estados["s-3"])
        assertEquals("t4", p.siguiente)
    }

    @Test
    fun `la ultima pagina no trae cursor`() {
        assertNull(parsePaginaAsientos("""{"items":[],"nextCursor":null}""").siguiente)
        assertNull(parsePaginaAsientos("""{"items":[]}""").siguiente)
    }

    @Test
    fun `el numero de asiento se saca de la etiqueta con o sin fila`() {
        assertEquals("12", numeroDeEtiqueta("A-12", "A"))
        assertEquals("7", numeroDeEtiqueta("106-A-7", "A"))
        assertEquals("", numeroDeEtiqueta("", "A"))
    }
}
