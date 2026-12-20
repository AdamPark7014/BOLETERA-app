package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** «Nivel de precio» (`priceRank`) y «Proteger de la IA» (`locked`) por zona: lo mismo que la hoja de zona de iOS. */
class RecintosNivelProteccionTest {

    private fun mapa(): MapaEditable {
        fun zona(id: String, nombre: String, extra: JSONObject.() -> Unit = {}): JSONObject {
            val asientos = JSONArray()
            for (c in 0 until 4) asientos.put(JSONObject().put("id", "$id-$c").put("label", "A-$c").put("row", "A").put("x", c * 22.0).put("y", 0.0))
            return JSONObject().put("id", id).put("name", nombre).put("slug", nombre.lowercase()).put("color", "#d4af37").put("seats", asientos).also(extra)
        }
        return MapaEditable.desdeJson(
            JSONObject().put("version", 3).put("viewport", JSONObject().put("width", 800).put("height", 500))
                .put("sections", JSONArray().put(zona("a", "Platea") { put("priceRank", 2) }).put(zona("b", "Balcón"))),
        )
    }

    @Test fun `una zona lee su nivel de precio y una sin nivel da null`() {
        val m = mapa()
        assertEquals(2, m.zonas[0].nivelPrecio)
        assertNull(m.zonas[1].nivelPrecio)
        // Un priceRank en cero o nulo no es un nivel.
        assertNull(m.zonas[1].conMeta { put("priceRank", 0) }.nivelPrecio)
        assertNull(m.zonas[1].conMeta { put("priceRank", JSONObject.NULL) }.nivelPrecio)
    }

    @Test fun `fijar el nivel de precio lo escribe como priceRank y sobrevive a guardar`() {
        val m = MotorDeMapa.nivelDePrecio(mapa(), "b", 1)
        assertEquals(1, m.zonas[1].nivelPrecio)
        assertEquals(2, m.zonas[0].nivelPrecio)
        val guardado = MapaEditable.desdeJson(m.aJson())
        assertEquals(1, guardado.aJson().getJSONArray("sections").getJSONObject(1).getInt("priceRank"))
        assertEquals(4, guardado.zonas[1].asientos.size)
    }

    @Test fun `quitar el nivel borra la marca en vez de guardar un cero`() {
        val m = MotorDeMapa.nivelDePrecio(mapa(), "a", null)
        assertNull(m.zonas[0].nivelPrecio)
        assertFalse(m.aJson().getJSONArray("sections").getJSONObject(0).has("priceRank"))
    }

    @Test fun `un nivel fuera de 1 a 5, uno repetido o una zona que no existe no cambian nada`() {
        val m = mapa()
        assertSame(m, MotorDeMapa.nivelDePrecio(m, "a", 0))
        assertSame(m, MotorDeMapa.nivelDePrecio(m, "a", 6))
        assertSame(m, MotorDeMapa.nivelDePrecio(m, "a", -1))
        assertSame(m, MotorDeMapa.nivelDePrecio(m, "a", 2))
        assertSame(m, MotorDeMapa.nivelDePrecio(m, "b", null))
        assertSame(m, MotorDeMapa.nivelDePrecio(m, "no-existe", 3))
        assertEquals(1..5, MotorDeMapa.NIVELES_PRECIO)
    }

    @Test fun `proteger una zona la marca locked y quitarla borra la marca`() {
        val protegida = MotorDeMapa.proteger(mapa(), "a", true)
        assertTrue(protegida.zonas[0].bloqueada)
        assertFalse(protegida.zonas[1].bloqueada)
        assertTrue(protegida.aJson().getJSONArray("sections").getJSONObject(0).getBoolean("locked"))
        val libre = MotorDeMapa.proteger(protegida, "a", false)
        assertFalse(libre.zonas[0].bloqueada)
        assertFalse(libre.aJson().getJSONArray("sections").getJSONObject(0).has("locked"))
    }

    @Test fun `proteger lo ya protegido, o quitar lo que no lo esta, no cambia nada`() {
        val m = mapa()
        assertSame(m, MotorDeMapa.proteger(m, "a", false))
        assertSame(m, MotorDeMapa.proteger(m, "no-existe", true))
        val p = MotorDeMapa.proteger(m, "a", true)
        assertSame(p, MotorDeMapa.proteger(p, "a", true))
    }

    @Test fun `una zona protegida solo deja que la IA le cambie el color`() {
        val m = MotorDeMapa.proteger(mapa(), "a", true)
        val r = MotorDeMapa.aplicar(m, listOf(OpEdicion.Renombrar("z1", "Otro nombre"), OpEdicion.Recolorear("z1", "#5b8def")), prefijo = "t")
        assertEquals("Platea", r.mapa.zonas[0].nombre)
        assertEquals("#5b8def", r.mapa.zonas[0].color)
        assertTrue(r.omitido.any { it.contains("Platea") && it.contains("bloqueada") })
        assertEquals(1, r.hecho.size)
    }

    @Test fun `nivel y proteccion entran al historial y se deshacen`() {
        val h0 = HistorialMapa(mapa())
        val h1 = h0.registrar(MotorDeMapa.nivelDePrecio(h0.actual, "b", 3), "Nivel de precio")
        val h2 = h1.registrar(MotorDeMapa.proteger(h1.actual, "b", true), "Zona protegida")
        assertTrue(h2.sinGuardar)
        assertEquals("Zona protegida", h2.etiquetaDeshacer)
        val h3 = h2.deshacer()
        assertFalse(h3.actual.zonas[1].bloqueada)
        assertEquals(3, h3.actual.zonas[1].nivelPrecio)
        val h4 = h3.deshacer()
        assertNull(h4.actual.zonas[1].nivelPrecio)
        assertFalse(h4.sinGuardar)
    }
}
