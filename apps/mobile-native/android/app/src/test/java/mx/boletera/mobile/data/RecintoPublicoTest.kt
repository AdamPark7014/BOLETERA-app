package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RecintoPublicoTest {

    @Test
    fun recintoCompletoTraeDatosEventosYEl3D() {
        val r = parseRecintoPublico(
            """
            {"id":"v1","slug":"auditorio-uno","name":"Auditorio Uno","description":"Foro techado.","address":"Av. Reforma 10",
             "city":"Puebla","state":"Puebla","latitude":19.04,"longitude":-98.2,"phone":"2220000000","website":"https://uno.test",
             "image":"https://img.test/uno.jpg","boxOfficeHours":"Lun a vie 10:00 a 18:00","totalCapacity":5800,
             "events":[{"id":"e1","slug":"concierto","title":"Concierto","startsAt":"2027-01-12T02:00:00.000Z","minPriceAllIn":360}],
             "plans":[{"layoutId":"l0","eventId":null,"eventSlug":null},{"layoutId":"l1","eventId":"e1","eventSlug":"concierto"}]}
            """.trimIndent(),
        )!!
        assertEquals("v1", r.id)
        assertEquals("Puebla · 5,800 lugares", r.linea)
        assertEquals("Auditorio Uno, Av. Reforma 10, Puebla", r.lugarEnMapa)
        assertEquals("Lun a vie 10:00 a 18:00", r.horarioTaquilla)
        assertEquals(listOf("concierto"), r.eventos.map { it.slug })
        assertEquals("concierto", r.eventoDel3D)
        assertNull(r.planoSinEvento)
        assertTrue(r.tiene3D)
        assertEquals(19.04, r.lat!!, 0.0001)
    }

    @Test
    fun sinFuncionesElRecintoEnsenaSuPlano() {
        val r = parseRecintoPublico(
            """{"name":"Foro","slug":"foro","events":[],"plans":[{"layoutId":"l 1","eventId":null,"eventSlug":null},{"layoutId":"l2"}]}""",
        )!!
        assertNull(r.eventoDel3D)
        assertEquals("l 1", r.planoSinEvento)
        assertTrue(r.tiene3D)
        assertEquals("discovery/plans/l%201", rutaDePlano(r.planoSinEvento!!))
    }

    @Test
    fun recintoConLoMinimoNoInventaDatos() {
        val r = parseRecintoPublico("""{"name":"Foro","slug":"foro","city":null,"totalCapacity":0,"website":"javascript:alert(1)"}""")!!
        assertEquals("", r.linea)
        assertNull(r.lugares)
        assertNull(r.sitio)
        assertNull(r.telefono)
        assertNull(r.eventoDel3D)
        assertEquals(false, r.tiene3D)
        assertTrue(r.eventos.isEmpty())
    }

    @Test
    fun unaRespuestaSinRecintoEsNull() {
        assertNull(parseRecintoPublico("null"))
        assertNull(parseRecintoPublico(""))
        assertNull(parseRecintoPublico("{}"))
    }

    @Test
    fun laRutaCodificaElSlug() {
        assertEquals("discovery/venues/foro%20sol", rutaDeRecinto(" foro sol "))
    }
}
