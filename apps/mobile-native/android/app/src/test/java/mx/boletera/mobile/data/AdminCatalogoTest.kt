package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Formas copiadas de artists.controller (GET artists) y promoters de evento (events/:eventId/promoters). */
class AdminCatalogoTest {

    private val artistasJson = """
        [{"id":"a1","name":"Café Tacvba","genre":"Rock","bio":null,"image":"https://cdn.mx/a1.jpg","website":"","instagram":"https://instagram.com/cafetacvba","spotify":null,"eventCount":2,"upcomingCount":1},
         {"id":"a2","name":"Natalia Lafourcade","genre":"","image":null,"eventCount":0,"upcomingCount":0},
         {"id":"a3","name":"Los Ángeles Azules","genre":"Cumbia","eventCount":3,"upcomingCount":0},
         {"name":"Sin id"}]
    """.trimIndent()

    // ── Artistas ──

    @Test
    fun `lee el catalogo, descarta lo que no trae id y un null no es la palabra null`() {
        val l = parseArtistasAdmin(artistasJson)
        assertEquals(listOf("a1", "a2", "a3"), l.map { it.id })
        assertEquals("", l[0].bio)
        assertEquals("", l[0].spotify)
        assertEquals("", l[1].imagen)
        assertEquals(2, l[0].eventos)
        assertEquals(1, l[0].proximos)
    }

    @Test
    fun `tambien lee la respuesta envuelta en data`() {
        assertEquals(1, parseArtistasAdmin("""{"data":[{"id":"a1","name":"X"}]}""").size)
        assertEquals(0, parseArtistasAdmin("""{"data":[]}""").size)
    }

    @Test
    fun `el resumen dice genero y cuantos eventos, y solo se borra a quien no esta en ninguno`() {
        val l = parseArtistasAdmin(artistasJson)
        assertEquals("Rock · 1 evento próximo", l[0].resumen)
        assertEquals("Sin eventos", l[1].resumen)
        assertEquals("Cumbia · 3 eventos pasados", l[2].resumen)
        assertFalse(l[0].sePuedeBorrar)
        assertTrue(l[1].sePuedeBorrar)
    }

    @Test
    fun `valida el artista con los limites del API`() {
        val ok = FormaDeArtista(nombre = "Los Tigres", genero = "Norteño")
        assertTrue(validarArtista(ok).isEmpty())
        // La ruta que devuelve el servidor al subir la foto se puede guardar tal cual.
        assertTrue(validarArtista(ok.copy(imagen = "/media/art/externa-0123456789ab/web-clean.jpg")).isEmpty())
        assertNotNull(validarArtista(ok.copy(nombre = "X"))["nombre"])
        assertNotNull(validarArtista(ok.copy(nombre = "x".repeat(81)))["nombre"])
        assertNotNull(validarArtista(ok.copy(genero = "x".repeat(41)))["genero"])
        assertNotNull(validarArtista(ok.copy(bio = "x".repeat(2001)))["bio"])
        assertNotNull(validarArtista(ok.copy(imagen = "ftp://x.mx/a.jpg"))["imagen"])
        assertNull("una ruta del sitio vale", validarArtista(ok.copy(imagen = "/img/a.jpg"))["imagen"])
        assertNotNull(validarArtista(ok.copy(spotify = "spotify.com/artista"))["spotify"])
        assertNull(validarArtista(ok.copy(instagram = "@lostigres"))["instagram"])
        assertNull(validarArtista(ok.copy(instagram = "lostigres"))["instagram"])
        assertNull(validarArtista(ok.copy(instagram = "https://instagram.com/lostigres"))["instagram"])
        assertNotNull(validarArtista(ok.copy(instagram = "javascript:alert(1)"))["instagram"])
    }

    @Test
    fun `el alta manda solo lo escrito y sin espacios sobrantes`() {
        val c = cuerpoDeArtistaNuevo(FormaDeArtista(nombre = "  Los Tigres  ", genero = "Norteño", bio = "  "))
        assertEquals("Los Tigres", c.getString("name"))
        assertEquals("Norteño", c.getString("genre"))
        assertFalse(c.has("bio"))
        assertFalse(c.has("image"))
    }

    @Test
    fun `la edicion manda solo lo que cambio y nada si no cambio nada`() {
        val a = parseArtistasAdmin(artistasJson)[0]
        assertNull(cuerpoDeArtistaEditado(a, formaDeArtista(a)))
        val c = cuerpoDeArtistaEditado(a, formaDeArtista(a).copy(genero = "Rock alternativo", instagram = ""))!!
        assertEquals("Rock alternativo", c.getString("genre"))
        assertEquals("vaciar un dato lo manda vacío", "", c.getString("instagram"))
        assertFalse(c.has("name"))
        assertFalse(c.has("image"))
    }

    @Test
    fun `el buscador no distingue acentos ni mayusculas y mira nombre y genero`() {
        val l = parseArtistasAdmin(artistasJson)
        assertEquals(listOf("a1"), filtrarArtistas(l, "CAFE").map { it.id })
        assertEquals(listOf("a3"), filtrarArtistas(l, "angeles").map { it.id })
        assertEquals(listOf("a3"), filtrarArtistas(l, "cumbia").map { it.id })
        assertEquals(3, filtrarArtistas(l, "  ").size)
        assertEquals(0, filtrarArtistas(l, "zzz").size)
    }

    // ── Promotores ──

    private val promotoresJson = """
        [{"id":"u2","email":"zeta@mail.mx","firstName":"Zeta","lastName":"Ruiz","lastLogin":"2026-12-18T20:00:00.000Z","grantedAt":"2026-12-01T10:00:00.000Z","revokedAt":null},
         {"id":"u1","email":"ana@mail.mx","firstName":"Ana","lastName":null,"lastLogin":null,"grantedAt":"2026-12-02T10:00:00.000Z","revokedAt":"2026-12-10T10:00:00.000Z"},
         {"id":"u3","email":"beto@mail.mx","firstName":"","lastName":"","lastLogin":null,"grantedAt":null,"revokedAt":null}]
    """.trimIndent()

    @Test
    fun `lee los promotores del evento, quien tiene fecha de baja ya no tiene acceso`() {
        val l = parsePromotoresDeEvento(promotoresJson)
        assertEquals(3, l.size)
        assertEquals("Zeta Ruiz", l[0].nombre)
        assertFalse(l[0].quitado)
        assertTrue(l[1].quitado)
        assertEquals("Ana", l[1].nombre)
        assertEquals("sin nombre se muestra el correo", "beto@mail.mx", l[2].nombre)
        assertNull(l[1].ultimoAcceso)
    }

    @Test
    fun `los que siguen con acceso van primero y por orden alfabetico`() {
        val orden = ordenarPromotores(parsePromotoresDeEvento(promotoresJson)).map { it.userId }
        assertEquals(listOf("u3", "u2", "u1"), orden)
    }

    @Test
    fun `valida el alta de un promotor`() {
        val ok = FormaDePromotor(correo = "nuevo@mail.mx", nombre = "Nuevo")
        assertTrue(validarPromotor(ok).isEmpty())
        assertNotNull(validarPromotor(ok.copy(correo = "sin-arroba"))["correo"])
        assertNotNull(validarPromotor(ok.copy(nombre = "N"))["nombre"])
        assertNotNull(validarPromotor(ok.copy(clave = "corta"))["clave"])
        assertNull("vacía se genera sola", validarPromotor(ok.copy(clave = ""))["clave"])
        assertNull(validarPromotor(ok.copy(clave = "una-clave-larga"))["clave"])
    }

    @Test
    fun `el alta manda el correo en minusculas y no manda lo vacio`() {
        val c = cuerpoDePromotor(FormaDePromotor(correo = " Nuevo@Mail.MX ", nombre = " Nuevo ", apellido = "", clave = ""))
        assertEquals("nuevo@mail.mx", c.getString("email"))
        assertEquals("Nuevo", c.getString("firstName"))
        assertFalse(c.has("lastName"))
        assertFalse(c.has("password"))
        val con = cuerpoDePromotor(FormaDePromotor("a@b.mx", "A", "Ruiz", "una-clave-larga"))
        assertEquals("Ruiz", con.getString("lastName"))
        assertEquals("una-clave-larga", con.getString("password"))
    }

    @Test
    fun `la contrasena del acceso se lee una vez y nunca sale en el texto de depuracion`() {
        val nuevo = parseAccesoDePromotor("""{"userId":"u9","email":"nuevo@mail.mx","password":"S3creta-larga","newAccount":true}""")
        assertEquals("S3creta-larga", nuevo.clave)
        assertTrue(nuevo.cuentaNueva)
        assertFalse(nuevo.toString().contains("S3creta-larga"))
        val viejo = parseAccesoDePromotor("""{"userId":"u9","email":"viejo@mail.mx","newAccount":false}""")
        assertNull(viejo.clave)
        assertFalse(viejo.cuentaNueva)
    }

    @Test
    fun `el mensaje para el promotor lleva la contrasena solo si es nueva`() {
        val nuevo = AccesoDePromotor("u9", "nuevo@mail.mx", "S3creta-larga", true)
        val m = mensajeDeAccesoDePromotor(nuevo, "Gran Final")
        assertTrue(m.contains("«Gran Final»"))
        assertTrue(m.contains("Correo: nuevo@mail.mx"))
        assertTrue(m.contains("Contraseña: S3creta-larga"))
        val viejo = mensajeDeAccesoDePromotor(AccesoDePromotor("u9", "viejo@mail.mx", null, false), "Gran Final")
        assertFalse(viejo.contains("Contraseña:"))
        assertTrue(viejo.contains("contraseña de siempre"))
    }
}
