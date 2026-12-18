package mx.boletera.mobile.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FechasEventoTest {
    @Test
    fun laFichaTraeLasDemasFechasDelMismoEvento() {
        val e = parseCatalogEvent(
            JSONObject(
                """{"id":"e1","slug":"gira-1","title":"Gira","startsAt":"2027-01-10T03:00:00.000Z","dates":[
                  {"id":"e1","slug":"gira-1","startsAt":"2027-01-10T03:00:00.000Z",
                   "venue":{"name":"Auditorio","city":"Puebla"},"mark":null,"soldOut":true},
                  {"id":"e2","slug":"gira-2","startsAt":"2027-02-14T02:30:00.000Z",
                   "venue":{"name":"Foro","city":"CDMX"},"mark":"Nueva fecha","soldOut":false}]}""",
            ),
        )
        assertEquals(listOf("gira-1", "gira-2"), e.fechas.map { it.slug })
        assertTrue(e.fechas[0].agotada)
        assertNull(e.fechas[0].marca)
        assertEquals("Nueva fecha", e.fechas[1].marca)
        assertEquals("Foro", e.fechas[1].recinto)
    }

    @Test
    fun sinFechasEnLaRespuestaQuedaVacio() {
        val e = parseCatalogEvent(JSONObject("""{"id":"e1","slug":"uno","title":"Uno"}"""))
        assertTrue(e.fechas.isEmpty())
    }
}
