package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** Lectura de las respuestas del API de recintos y reglas del flujo Borrador → Revisión → Publicado → Archivo. */
class RecintosModeloTest {

    private val lista = """
        [
          {"id":"v1","name":"Auditorio Citibanamex","slug":"auditorio","city":"Monterrey","totalCapacity":8000,
           "_count":{"events":8},
           "layouts":[{"id":"l1","name":"Layout principal","version":3,"publishStatus":"PUBLISHED","updatedAt":"2026-12-19T10:00:00.000Z","_count":{"sections":12}}]},
          {"id":"v2","name":"Teatro Ángel","slug":"angel","city":"Puebla","capacity":600,"_count":{"events":0},"layouts":[]},
          {"name":"sin id"},
          {"id":"v3","name":"","slug":"x","city":null,"layouts":[{"version":1,"publishStatus":"DRAFT","_count":{"sections":0}}]}
        ]
    """.trimIndent()

    @Test fun `la lista lee aforo zonas estado y eventos`() {
        val r = parseRecintos(lista)
        assertEquals(3, r.size)
        assertEquals("Auditorio Citibanamex", r[0].nombre)
        assertEquals(8000, r[0].aforo)
        assertEquals(12, r[0].zonas)
        assertEquals(EstadoMapa.PUBLICADO, r[0].estadoMapa)
        assertEquals(3, r[0].version)
        assertEquals(8, r[0].eventos)
        assertTrue(r[0].tieneMapa)
    }

    @Test fun `un recinto sin mapa se reconoce y usa capacity cuando falta totalCapacity`() {
        val r = parseRecintos(lista)
        assertEquals(600, r[1].aforo)
        assertFalse(r[1].tieneMapa)
        assertNull(r[1].estadoMapa)
        assertEquals("Recinto sin nombre", r[2].nombre)
        assertEquals("", r[2].ciudad)
    }

    @Test fun `una respuesta rota da lista vacia`() {
        assertTrue(parseRecintos("no es json").isEmpty())
        assertTrue(parseRecintos("{}").isEmpty())
    }

    @Test fun `la clave de la miniatura cambia con la version`() {
        val a = parseRecintos(lista)[0]
        val b = a.copy(version = 4)
        assertTrue(a.claveMiniatura != b.claveMiniatura)
    }

    @Test fun `filtrar busca sin acentos ni mayusculas en nombre y ciudad`() {
        val r = parseRecintos(lista)
        assertEquals(listOf("v2"), filtrarRecintos(r, "angel").map { it.id })
        assertEquals(listOf("v1"), filtrarRecintos(r, "MONTERREY").map { it.id })
        assertEquals(3, filtrarRecintos(r, "  ").size)
        assertTrue(filtrarRecintos(r, "zzz").isEmpty())
    }

    private fun flujo(estado: String, ventas: Boolean = false, snaps: String = "[]") = parseFlujo(
        """{"layoutId":"l1","version":4,"publishStatus":"$estado","publishedAt":null,"reviewSubmittedAt":null,
            "salesLocked":$ventas,"soldTicketCount":${if (ventas) 120 else 0},"linkedEventCount":${if (ventas) 2 else 0},"snapshots":$snaps}""",
    )

    @Test fun `el flujo lee estado version ventas e historial`() {
        val f = flujo("PUBLISHED", true, """[{"id":"s1","version":2,"publishStatus":"PUBLISHED","label":"Antes de rollback","createdAt":"2026-12-18T20:30:00.000Z"}]""")
        assertEquals(EstadoMapa.PUBLICADO, f.estado)
        assertEquals(4, f.version)
        assertTrue(f.ventasBloqueadas)
        assertEquals(120, f.boletosVendidos)
        assertEquals(1, f.versiones.size)
        assertEquals("Antes de rollback", f.versiones[0].etiqueta)
        assertNull(f.publicado)
    }

    @Test fun `los pasos disponibles siguen la web`() {
        assertEquals(listOf(PasoFlujo.ENVIAR_A_REVISION), ReglasFlujo.pasos(flujo("DRAFT")))
        assertEquals(listOf(PasoFlujo.PUBLICAR, PasoFlujo.VOLVER_A_BORRADOR), ReglasFlujo.pasos(flujo("IN_REVIEW")))
        assertEquals(listOf(PasoFlujo.ARCHIVAR), ReglasFlujo.pasos(flujo("PUBLISHED")))
        assertTrue(ReglasFlujo.pasos(flujo("PUBLISHED", ventas = true)).isEmpty())
        assertTrue(ReglasFlujo.pasos(flujo("ARCHIVED")).isEmpty())
    }

    @Test fun `con ventas no se restaura ni se archiva y se explica por que`() {
        val con = flujo("PUBLISHED", true, """[{"id":"s1","version":2}]""")
        assertFalse(ReglasFlujo.puedeRestaurar(con))
        val msg = ReglasFlujo.explicacion(con)
        assertNotNull(msg)
        assertTrue(msg!!.contains("120 boletos"))
        assertTrue(msg.contains("2 eventos"))
    }

    @Test fun `sin ventas y con historial se puede restaurar`() {
        assertTrue(ReglasFlujo.puedeRestaurar(flujo("DRAFT", false, """[{"id":"s1","version":2}]""")))
        assertFalse(ReglasFlujo.puedeRestaurar(flujo("DRAFT")))
    }

    @Test fun `el resumen dice version estado y ventas`() {
        assertEquals("v4 · Borrador", ReglasFlujo.resumen(flujo("DRAFT")))
        assertEquals("v4 · Publicado · Ventas activas", ReglasFlujo.resumen(flujo("PUBLISHED", true)))
    }

    @Test fun `publicar y archivar piden el boton de peligro y enviar a revision no`() {
        val f = flujo("IN_REVIEW")
        assertTrue(ReglasFlujo.confirmacion(PasoFlujo.PUBLICAR, f, false).irreversible)
        assertTrue(ReglasFlujo.confirmacion(PasoFlujo.ARCHIVAR, f, false).irreversible)
        assertFalse(ReglasFlujo.confirmacion(PasoFlujo.ENVIAR_A_REVISION, f, true).irreversible)
        assertTrue(ReglasFlujo.confirmacion(PasoFlujo.ENVIAR_A_REVISION, f, true).mensaje.contains("se guardan tus cambios"))
        assertTrue(ReglasFlujo.confirmacionRestaurar(VersionMapa("s1", 2, null, null, null)).irreversible)
    }

    @Test fun `las rutas del flujo son las del API`() {
        assertEquals("submit-review", PasoFlujo.ENVIAR_A_REVISION.ruta)
        assertEquals("publish-map", PasoFlujo.PUBLICAR.ruta)
        assertEquals("revert-draft", PasoFlujo.VOLVER_A_BORRADOR.ruta)
        assertEquals("archive", PasoFlujo.ARCHIVAR.ruta)
    }

    @Test fun `las claves de plantilla son las del API`() {
        assertEquals(listOf("arena", "theater", "stadium", "festival"), PlantillaMapa.entries.map { it.clave })
    }

    @Test fun `el aforo se lee con comas y espacios y respeta los limites del API`() {
        assertEquals(1500, LimitesAforo.leer("1,500"))
        assertEquals(1500, LimitesAforo.leer("1 500"))
        assertNull(LimitesAforo.leer("19"))
        assertEquals(20, LimitesAforo.leer("20"))
        assertEquals(120_000, LimitesAforo.leer("120000"))
        assertNull(LimitesAforo.leer("120001"))
        assertNull(LimitesAforo.leer("mil"))
    }

    @Test fun `la fecha de una version sale en hora de Mexico`() {
        val f = fechaDeVersion("2026-12-18T20:30:00.000Z")
        assertNotNull(f)
        assertTrue(f!!.contains("2:30 p. m."))
        assertNull(fechaDeVersion(null))
    }

    /* ── Respuestas del mapa, plano, IA, eventos y bloqueos ── */

    @Test fun `el mapa cargado lee estado ventas y quita la copia de secciones`() {
        val raw = """{"venue":{"id":"v1","name":"Auditorio","slug":"a"},
            "layout":{"id":"l1","version":2,"publishStatus":"IN_REVIEW","salesLocked":true,"soldTicketCount":5,"linkedEventCount":1,
              "sections":[{"id":"copia"}],
              "mapData":{"version":3,"sections":[{"id":"s1","name":"A","slug":"a","color":"#112233","seats":[{"id":"x","label":"A-1","row":"A","x":0,"y":0}]}]}}}"""
        val m = parseMapaCargado(raw, "v1")
        assertEquals("Auditorio", m.recintoNombre)
        assertEquals("l1", m.layoutId)
        assertEquals(EstadoMapa.REVISION, m.estado)
        assertTrue(m.ventasBloqueadas)
        assertEquals(1, m.mapa.zonas.size)
        assertEquals(1, m.mapa.capacidad)
    }

    @Test fun `sin mapData el recinto queda con mapa vacio`() {
        val m = parseMapaCargado("""{"layout":{"id":"l9","version":1,"publishStatus":"DRAFT"}}""", "v9")
        assertTrue(m.mapa.vacio)
        assertEquals(EstadoMapa.BORRADOR, m.estado)
    }

    @Test fun `la propuesta de plano lista lo que la IA entendio`() {
        val raw = """{"mapData":{"sections":[{"id":"a","name":"Platea","slug":"p","color":"#fff000","seats":[{"id":"1","label":"A-1","row":"A","x":0,"y":0}]}]},
            "brief":{"zones":[{"name":"Platea","seated":true,"capacity":1200},{"name":"Pista","seated":false},{"seated":true}]}}"""
        val p = parsePropuestaPlano(raw)
        assertEquals(2, p.zonasLeidas.size)
        assertTrue(p.zonasLeidas[0].startsWith("Platea · con butacas · 1"))
        assertEquals("Pista · de pie", p.zonasLeidas[1])
    }

    @Test fun `un plano sin zonas da el error de la web`() {
        try {
            parsePropuestaPlano("""{"mapData":{"sections":[]},"brief":{"zones":[]}}""")
            fail("debía fallar")
        } catch (e: ApiException) {
            assertEquals(422, e.code)
        }
    }

    @Test fun `la respuesta de la IA trae texto y operaciones validas`() {
        val r = parseRespuestaIA("""{"reply":"Quito la última fila.","ops":[{"op":"remove_rows","zone":"z1","count":1,"side":"back"},{"op":"remove","zone":"z8"}]}""", 2)
        assertEquals("Quito la última fila.", r.texto)
        assertEquals(1, r.ops.size)
        assertFalse(r.sinCambios)
        assertTrue(parseRespuestaIA("""{"reply":"No entendí.","ops":[]}""", 2).sinCambios)
    }

    @Test fun `los eventos del recinto saltan los cancelados y van por fecha`() {
        val raw = """[
          {"id":"e2","venueId":"v1","title":"Segundo","status":"SCHEDULED","startsAt":"2027-01-08T02:00:00.000Z"},
          {"id":"e1","venueId":"v1","title":"Primero","status":"SCHEDULED","startsAt":"2027-01-01T02:00:00.000Z"},
          {"id":"e3","venueId":"v1","title":"Cancelado","status":"CANCELLED","startsAt":"2027-01-02T02:00:00.000Z"},
          {"id":"e4","venueId":"otro","title":"Ajeno","status":"SCHEDULED"}
        ]"""
        assertEquals(listOf("e1", "e2"), parseEventosDelRecinto(raw, "v1").map { it.id })
    }

    @Test fun `los bloqueos activos se leen con la etiqueta de la butaca`() {
        val raw = """{"eventId":"e1","total":2,"active":1,"blocks":[
          {"id":"b1","seatId":"s1","reason":"Cortesía del patrocinador","category":"CORTESIA","releasedAt":null,"seat":{"id":"s1","label":"A-4","sectionId":"x"}},
          {"id":"b2","seatId":"s2","reason":"viejo","category":"OTRO","releasedAt":"2026-12-01T00:00:00.000Z"}]}"""
        val b = parseBloqueos(raw)
        assertEquals(1, b.size)
        assertEquals("A-4", b[0].etiqueta)
        assertEquals("CORTESIA", b[0].categoria)
    }

    @Test fun `el motivo del bloqueo pide ocho letras`() {
        assertFalse(ReglasBloqueo.motivoValido("corto"))
        assertFalse(ReglasBloqueo.motivoValido("   ocho   "))
        assertTrue(ReglasBloqueo.motivoValido("Cortesía"))
    }

    @Test fun `el recinto nuevo manda los cinco datos que pide el API`() {
        val j = RecintoNuevo("  Foro Sol ", " CDMX", "CDMX ", " Viaducto 1 ", 65000).aJson()
        assertEquals("Foro Sol", j.getString("name"))
        assertEquals("Viaducto 1", j.getString("address"))
        assertEquals("CDMX", j.getString("city"))
        assertEquals("CDMX", j.getString("state"))
        assertEquals(65000, j.getInt("totalCapacity"))
        assertEquals(5, j.length())
    }

    /* ── Archivo del plano ── */

    @Test fun `el tipo del archivo se reconoce por su cabecera`() {
        assertEquals(TipoPlano.PDF, ReglasPlano.tipoPorCabecera("%PDF-1.7".toByteArray()))
        assertEquals(TipoPlano.PNG, ReglasPlano.tipoPorCabecera(byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)))
        assertEquals(TipoPlano.JPEG, ReglasPlano.tipoPorCabecera(byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte())))
        assertEquals(TipoPlano.WEBP, ReglasPlano.tipoPorCabecera("RIFF....WEBPVP8 ".toByteArray()))
        assertNull(ReglasPlano.tipoPorCabecera("hola mundo".toByteArray()))
    }

    @Test fun `una foto grande se reduce a 2000 px y una chica no se toca`() {
        assertEquals(1f, ReglasPlano.escalaParaReducir(1500, 1000), 0f)
        assertEquals(0.5f, ReglasPlano.escalaParaReducir(4000, 3000), 0.0001f)
        assertEquals(1, ReglasPlano.muestreo(1999, 1000))
        assertEquals(2, ReglasPlano.muestreo(4000, 3000))
        assertEquals(4, ReglasPlano.muestreo(8000, 6000))
    }

    @Test fun `el limite de 5 MB y el de base64 del API son coherentes`() {
        assertTrue(ReglasPlano.cabeEnElApi(5_000_000))
        assertFalse(ReglasPlano.cabeEnElApi(5_000_001))
        assertFalse(ReglasPlano.cabeEnElApi(0))
        assertTrue(ReglasPlano.largoBase64(ReglasPlano.MAX_BYTES) <= ReglasPlano.MAX_BASE64)
    }

    @Test fun `la url de datos es la que pide el API`() {
        assertEquals("data:image/jpeg;base64,AAAA", ReglasPlano.urlDeDatos(TipoPlano.JPEG, "AAAA"))
        assertEquals("data:application/pdf;base64,AAAA", ReglasPlano.urlDeDatos(TipoPlano.PDF, "AAAA"))
        assertTrue(Regex("^data:(image/(?:png|jpeg|webp)|application/pdf);base64,([A-Za-z0-9+/=]+)$").matches(ReglasPlano.urlDeDatos(TipoPlano.WEBP, "QUJD")))
    }

    @Test fun `con el resumen ligero las miniaturas se bajan solas tambien con datos moviles`() {
        val conMapa = parseRecintos(lista)[0]
        val sinMapa = parseRecintos(lista)[1]
        assertTrue(ReglasMiniatura.bajarSolo(conMapa, redSinCosto = false, yaBajadas = 0, resumenLigero = true))
        assertTrue(ReglasMiniatura.bajarSolo(conMapa, redSinCosto = false, yaBajadas = ReglasMiniatura.MAX_AUTOMATICAS, resumenLigero = true))
        assertFalse(ReglasMiniatura.bajarSolo(conMapa, redSinCosto = true, yaBajadas = ReglasMiniatura.MAX_RESUMENES, resumenLigero = true))
        assertFalse(ReglasMiniatura.bajarSolo(sinMapa, redSinCosto = true, yaBajadas = 0, resumenLigero = true))
    }

    @Test fun `sin resumen ligero el mapa entero solo se baja solo con red sin costo y hasta seis`() {
        val conMapa = parseRecintos(lista)[0]
        val sinMapa = parseRecintos(lista)[1]
        assertTrue(ReglasMiniatura.bajarSolo(conMapa, true, 0, resumenLigero = false))
        assertFalse(ReglasMiniatura.bajarSolo(conMapa, false, 0, resumenLigero = false))
        assertFalse(ReglasMiniatura.bajarSolo(conMapa, true, ReglasMiniatura.MAX_AUTOMATICAS, resumenLigero = false))
        assertFalse(ReglasMiniatura.bajarSolo(sinMapa, true, 0, resumenLigero = false))
        assertEquals("v1.sil", ReglasMiniatura.nombreDeArchivo("v1"))
        assertEquals("abc.sil", ReglasMiniatura.nombreDeArchivo("a/b../c"))
    }
}
