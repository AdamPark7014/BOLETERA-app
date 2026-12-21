package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SeguidosTest {
    @Test
    fun lasRutasLlevanElTipoQueEsperaElApi() {
        assertEquals("me/follows/ARTIST/abc123", rutaDeSeguir(TipoSeguido.ARTISTA, "abc123"))
        assertEquals("me/follows/VENUE/v-9", rutaDeSeguir(TipoSeguido.RECINTO, " v-9 "))
        assertEquals("me/sale-alerts/ev1", rutaDeAvisoDeVenta("ev1"))
    }

    @Test
    fun elIdSeCodificaParaNoRomperLaRuta() {
        assertEquals("me/follows/ARTIST/a%2Fb%20c", rutaDeSeguir(TipoSeguido.ARTISTA, "a/b c"))
        assertEquals("me/sale-alerts/x%3Fy", rutaDeAvisoDeVenta("x?y"))
    }

    @Test
    fun leeElEstadoDeSeguirYAguantaTextoRoto() {
        assertEquals(EstadoSeguir(true, 2310), parseEstadoSeguir("""{"following":true,"followers":2310}"""))
        assertEquals(EstadoSeguir(false, null), parseEstadoSeguir("""{"following":false}"""))
        assertEquals(EstadoSeguir(false, null), parseEstadoSeguir("""{"ok":true,"followers":null}"""))
        assertEquals(EstadoSeguir(false, null), parseEstadoSeguir("no es json"))
    }

    @Test
    fun elTextoDeSeguidoresNoEnseñaCeros() {
        assertNull(textoDeSeguidores(null))
        assertNull(textoDeSeguidores(0))
        assertEquals("1 seguidor", textoDeSeguidores(1))
        assertEquals("48 seguidores", textoDeSeguidores(48))
        assertEquals("2,310 seguidores", textoDeSeguidores(2310))
    }

    @Test
    fun leeAQuienSigueYOmiteLoMalFormado() {
        val raw = """
            {"items":[
              {"kind":"ARTIST","targetId":"a1","followedAt":"2026-12-01T00:00:00Z","target":{"id":"a1","name":"Natalia Lafourcade","slug":"natalia","image":"https://x/n.jpg"}},
              {"kind":"VENUE","targetId":"v1","target":{"id":"v1","name":"Foro Sol","slug":"foro-sol","city":"CDMX"}},
              {"kind":"ORGANIZER","targetId":"o1","target":{"id":"o1","name":"Productora"}},
              {"kind":"ARTIST","targetId":"a2"},
              {"kind":"ARTIST","target":{"name":"Sin id"}}
            ]}
        """.trimIndent()
        val l = parseSeguidos(raw)
        assertEquals(listOf("a1", "v1"), l.map { it.id })
        assertEquals(TipoSeguido.ARTISTA, l[0].tipo)
        assertEquals("https://x/n.jpg", l[0].imagen)
        assertEquals(TipoSeguido.RECINTO, l[1].tipo)
        assertEquals("CDMX", l[1].ciudad)
        assertTrue(parseSeguidos("{}").isEmpty())
        assertTrue(parseSeguidos("basura").isEmpty())
    }

    @Test
    fun leeLasFechasDeQuienesSigue() {
        val raw = """
            {"items":[
              {"id":"e1","slug":"gira","title":"Gira 2027","startsAt":"2027-02-01T03:00:00Z","venue":"Arena","city":"CDMX","because":"Natalia"},
              {"id":"e2","title":"Sin slug"},
              {"id":"e3"},
              {"title":"Sin id"}
            ]}
        """.trimIndent()
        val l = parseFechasDeSeguidos(raw)
        assertEquals(listOf("e1", "e2"), l.map { it.id })
        assertEquals("Natalia", l[0].porque)
        assertEquals("e2", l[1].slug) // sin slug: usa el id
        assertNull(l[1].inicio)
    }

    @Test
    fun leeLosAvisosDeVentaPropios() {
        val raw = """
            {"items":[
              {"eventId":"e1","createdAt":"2026-12-01T00:00:00Z","notifiedAt":null,"saleOpen":false,"event":{"id":"e1","slug":"festival","title":"Festival","image":"https://x/f.jpg","startsAt":"2027-03-01T02:00:00Z","salesStartAt":"2027-01-10T17:00:00Z"}},
              {"eventId":"e2","notifiedAt":"2026-12-05T10:00:00Z","saleOpen":true,"event":{"id":"e2","title":"Ya abrió"}},
              {"eventId":"e3"}
            ]}
        """.trimIndent()
        val l = parseAvisosDeVentaPropios(raw)
        assertEquals(listOf("e1", "e2"), l.map { it.eventId })
        assertEquals("2027-01-10T17:00:00Z", l[0].abreVenta)
        assertFalse(l[0].ventaAbierta)
        assertFalse(l[0].avisado)
        assertTrue(l[1].ventaAbierta)
        assertTrue(l[1].avisado)
        assertEquals("e2", l[1].slug)
    }
}
