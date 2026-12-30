package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class PlanoDeRecintoTest {
    private fun seccion(nombre: String, x: Int, rango: Int?, butacas: Int = 0): JSONObject = JSONObject()
        .put("id", nombre).put("slug", nombre).put("name", nombre).put("capacity", 40).put("priceRank", rango ?: JSONObject.NULL)
        .put("shape", JSONObject().put("points", JSONArray("[[$x,50],[${x + 100},50],[${x + 100},150],[$x,150]]")))
        .put("seats", JSONArray().apply { repeat(butacas) { put(JSONObject().put("id", "$nombre-$it").put("x", x + 10 * it).put("y", 60).put("row", "A").put("label", "${it + 1}")) } })

    private fun mapa(vararg s: JSONObject): JSONObject = JSONObject()
        .put("sections", JSONArray(s.toList()))
        .put("venue", JSONObject().put("stage", JSONObject().put("x", 100).put("y", 0).put("width", 100).put("depth", 30)))

    @Test
    fun `las secciones y los lados de un nivel son una sola zona`() {
        val zona = zonasDeRecinto(listOf("Luneta Derecha", "Luneta Central", "Balcón Central", "Platea 103", "Nivel 300 · 301"))
        assertEquals("Luneta", zona("Luneta Derecha"))
        assertEquals("Luneta", zona("Luneta Central"))
        assertEquals("Balcón Central", zona("Balcón Central"))
        assertEquals("Platea", zona("Platea 103"))
        assertEquals("Nivel 300", zona("Nivel 300 · 301"))
    }

    @Test
    fun `la leyenda va de la mas cara a la mas barata y pinta igual sus secciones`() {
        val p = planoDeRecinto(mapa(seccion("Balcón", 200, 2), seccion("Platea 101", 0, 1), seccion("Platea 102", 100, 1)))!!
        assertEquals(listOf("Platea", "Balcón"), p.zonas.map { it.nombre })
        assertEquals(listOf(1, 0, 0), p.tonos.toList())
        assertEquals(listOf(0, 1), p.zonas.map { it.tono })
    }

    @Test
    fun `las zonas de pie se dibujan aunque el plano traiga butacas`() {
        val p = planoDeRecinto(mapa(seccion("Pista", 0, 1), seccion("Grada", 150, 2, butacas = 5)))!!
        assertEquals(40, p.mapa.lugares[0]!!.total)
        assertNull(p.mapa.lugares[1])
        assertNull(p.butacas[0])
        assertEquals(10, p.butacas[1]!!.size)
        assertEquals(10f, p.pasoDeButaca, 0.01f)
        assertNotNull(p.mapa.escenario)
    }

    @Test
    fun `sin mapa no hay plano`() {
        assertNull(planoDeRecinto(null))
        assertNull(planoDeRecinto(JSONObject()))
    }
}
