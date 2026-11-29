package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class EventExtrasTest {

    @Test
    fun puntosDeVentaPorCiudadSinHorarioVacio() {
        val raw = """
            {"cities":[
              {"city":"Puebla","points":[
                {"name":"Auditorio","slug":"auditorio","address":"Av. Reforma 1","postalCode":"72000",
                 "city":"Puebla","boxOfficeHours":"Lun a sáb 10:00–19:00","phone":null,"upcomingCount":2,
                 "nextEvents":[{"slug":"a","title":"Concierto"},{"slug":"b","title":"Teatro"}]},
                {"name":"Sin taquilla","slug":"x","address":"","city":"Puebla","boxOfficeHours":"  ",
                 "upcomingCount":1,"nextEvents":[]}
              ]},
              {"city":"CDMX","points":[]}
            ]}
        """.trimIndent()
        val ciudades = parsePuntosVenta(raw)
        assertEquals(1, ciudades.size)
        val p = ciudades[0].puntos.single()
        assertEquals("Auditorio", p.nombre)
        assertEquals("Av. Reforma 1 · C.P. 72000", p.direccion)
        assertEquals("Lun a sáb 10:00–19:00", p.horario)
        assertEquals(null, p.telefono)
        assertEquals(listOf("Concierto", "Teatro"), p.siguientes)
    }

    @Test
    fun whatsappConTextoCodificado() {
        val url = whatsappUrl("522221234567", "Rock & Roll", "2026-12-12 21:00")
        assertTrue(url.startsWith("https://wa.me/522221234567?text="))
        assertTrue(url.contains("Rock%20%26%20Roll"))
        assertTrue(!url.contains("+"))
    }

    @Test
    fun enlaceDeCompartirSinDobleDiagonal() {
        assertEquals(
            "https://boletos.mx/events/concierto",
            eventShareUrl("https://boletos.mx/", "concierto"),
        )
    }
}
