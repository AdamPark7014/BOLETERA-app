package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ArtistsTest {

    private val paginaArtista = """
        {"name":"Banda Uno","slug":"banda-uno","bio":"Rock desde Puebla.","image":"https://img.test/uno.jpg",
         "genre":"Rock","website":"https://bandauno.test","instagram":"https://instagram.com/bandauno",
         "spotify":null,
         "events":[
           {"id":"ev1","slug":"gran-concierto","title":"Gran concierto","startsAt":"2026-12-12T21:00:00.000Z",
            "venue":{"name":"Auditorio","city":"Puebla"},"minPriceAllIn":360,"artistRole":"HEADLINER"},
           {"id":"ev2","slug":"fiesta-fin-de-año","title":"Fiesta de fin de año","startsAt":"2026-12-31T22:00:00.000Z",
            "venue":{"name":"Foro","city":"CDMX"},"minPriceAllIn":0,"artistRole":"SUPPORT"}
         ],
         "truncated":false}
    """.trimIndent()

    @Test
    fun paginaDelArtistaTraeDatosYSusFechas() {
        val a = parseArtistProfile(paginaArtista)
        assertEquals("Banda Uno", a.name)
        assertEquals("banda-uno", a.slug)
        assertEquals("Rock desde Puebla.", a.bio)
        assertEquals("Rock", a.genre)
        assertEquals("https://img.test/uno.jpg", a.image)
        assertEquals("https://bandauno.test", a.website)
        assertEquals("https://instagram.com/bandauno", a.instagram)
        // spotify: null en el JSON no es el texto "null".
        assertNull(a.spotify)
        assertEquals(listOf("gran-concierto", "fiesta-fin-de-año"), a.events.map { it.slug })
        assertEquals("Auditorio", a.events[0].venueName)
        assertEquals("Puebla", a.events[0].city)
        assertEquals(360.0, a.events[0].minPriceAllIn, 0.001)
        assertEquals(false, a.truncated)
    }

    @Test
    fun artistaSinFechasNiBioSeLeeSinErrores() {
        val a = parseArtistProfile(
            """{"name":"Solista","slug":"solista","bio":null,"image":null,"genre":null,
                "website":null,"instagram":null,"spotify":null,"events":[],"truncated":false}""",
        )
        assertTrue(a.events.isEmpty())
        assertNull(a.bio)
        assertNull(a.image)
    }

    @Test
    fun respuestaSinListaDeFechasEsListaVacia() {
        val a = parseArtistProfile("""{"name":"X","slug":"x"}""")
        assertTrue(a.events.isEmpty())
        assertEquals(false, a.truncated)
    }

    @Test
    fun avisaCuandoHayMasFechasDeLasQueCaben() {
        val a = parseArtistProfile("""{"name":"X","slug":"x","events":[],"truncated":true}""")
        assertTrue(a.truncated)
    }

    @Test
    fun textoConArtistasEnElOrdenDelCartel() {
        val refs = parseArtistRefs(
            org.json.JSONArray(
                """[{"name":"Banda Uno","slug":"banda-uno","role":"HEADLINER"},
                    {"name":"Dúo Dos","slug":"duo-dos","role":"SUPPORT"}]""",
            ),
        )
        assertEquals("Con: Banda Uno, Dúo Dos", conArtistas(refs))
        assertEquals("Con: Banda Uno", conArtistas(refs.take(1)))
        assertNull(conArtistas(emptyList()))
        assertTrue(parseArtistRefs(null).isEmpty())
    }

    @Test
    fun rutaDelArtistaCodificaElSlug() {
        assertEquals("discovery/artists/banda-uno", artistPath("banda-uno"))
        assertEquals("discovery/artists/ni%C3%B1os-del-rock", artistPath("  niños-del-rock "))
        assertEquals("discovery/artists/a%20b", artistPath("a b"))
        // Una diagonal en el slug no debe abrir otra ruta.
        assertEquals("discovery/artists/a%2Fb", artistPath("a/b"))
    }

    @Test
    fun soloSeAbrenEnlacesHttp() {
        assertEquals("https://bandauno.test", enlaceSeguro("https://bandauno.test"))
        assertEquals("http://bandauno.test/x", enlaceSeguro("  http://bandauno.test/x  "))
        assertEquals("HTTPS://bandauno.test", enlaceSeguro("HTTPS://bandauno.test"))
        assertNull(enlaceSeguro("javascript:alert(1)"))
        assertNull(enlaceSeguro("file:///sdcard/x"))
        assertNull(enlaceSeguro("intent://scan/#Intent;scheme=zxing;end"))
        assertNull(enlaceSeguro("tel:+522221234567"))
        assertNull(enlaceSeguro("bandauno.test"))
        assertNull(enlaceSeguro("   "))
        assertNull(enlaceSeguro(null))
    }
}
