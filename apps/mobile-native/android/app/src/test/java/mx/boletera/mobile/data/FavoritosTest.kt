package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FavoritosTest {
    private val respuesta = """
        {"items":[
          {"eventId":"e1","savedAt":"2026-12-01T10:00:00Z","event":{"id":"e1","slug":"open-air","title":"Open Air Fest","image":"https://x/i.jpg","startsAt":"2027-01-03T02:00:00Z","status":"PUBLISHED","venue":"Foro Sol","city":"CDMX"}},
          {"eventId":"e2","savedAt":null,"event":{"id":"e2","title":"Cancelado","status":"CANCELLED"}},
          {"eventId":"e3"},
          {"event":{"title":"sin id"}}
        ]}
    """.trimIndent()

    @Test
    fun leeLaListaYOmiteLoMalFormado() {
        val l = parseGuardados(respuesta)
        assertEquals(listOf("e1", "e2"), l.map { it.eventId })
        assertEquals("open-air", l[0].slug)
        assertEquals("Foro Sol", l[0].recinto)
        assertEquals("e2", l[1].slug) // sin slug: usa el id
        assertTrue(l[1].cancelado)
        assertFalse(l[0].cancelado)
        assertNull(l[1].imagen)
    }

    @Test
    fun respuestaRotaNoTumbaNada() {
        assertTrue(parseGuardados("no es json").isEmpty())
        assertTrue(parseGuardados("""{"otra":1}""").isEmpty())
    }

    @Test
    fun fusionSinRepetidosNiVaciosYConTope() {
        val cuerpo = cuerpoDeFusion(listOf("a", "b", "a", " ", ""))
        assertEquals("""{"eventIds":["a","b"]}""", cuerpo)
        val muchos = cuerpoDeFusion((1..300).map { "e$it" })
        assertEquals(TOPE_DE_FAVORITOS, org.json.JSONObject(muchos).getJSONArray("eventIds").length())
    }

    @Test
    fun guardarYQuitarSinSenalSeCancelan() {
        var p = pendientesTras(emptySet(), "e1", guardar = true)
        assertEquals(setOf("+e1"), p)
        p = pendientesTras(p, "e1", guardar = false)
        assertTrue(p.isEmpty())
        p = pendientesTras(p, "e2", guardar = false)
        assertEquals(setOf("-e2"), p)
    }

    @Test
    fun elCorazonMuestraLaCuentaConLosPendientesEncima() {
        val ids = idsConPendientes(listOf("e1", "e2"), setOf("+e3", "-e1"))
        assertEquals(setOf("e2", "e3"), ids)
    }

    @Test
    fun estadoDeGuardadoPrefiereCanceladoSobreYaPaso() {
        val base = Guardado("e", "s", "T", null, "2026-01-01T00:00:00Z", "CANCELLED", null, null, null)
        assertEquals("Cancelado", estadoDeGuardado(base, 10L, 5L))
        assertEquals("Ya pasó", estadoDeGuardado(base.copy(estado = "PUBLISHED"), 10L, 5L))
        assertNull(estadoDeGuardado(base.copy(estado = "PUBLISHED"), 10L, 50L))
        assertNull(estadoDeGuardado(base.copy(estado = null), 10L, null))
    }
}
