package mx.boletera.mobile.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * M-EVENTOS · crear. Formas de respuesta copiadas de lo que contestaron `admin/venues` y `events/ai/draft` en el API local
 * (events/ai/draft con el texto «Concierto de Los Ángeles Azules el 14 de marzo de 2027 en Auditorio Citibanamex, general $650
 * y VIP $1,800») y de event-ai.service.ts (create, poster).
 */
class AdminEventosTest {

    private val recintosJson = """
        [{"id":"v1","organizationId":"o1","name":"Auditorio Citibanamex","city":"Monterrey","state":"Nuevo León","timezone":"America/Mexico_City",
          "totalCapacity":8000,"layouts":[{"id":"l1","name":"Auditorio (8,000)","version":1,"publishStatus":"DRAFT","_count":{"sections":12}}],"_count":{"events":8}},
         {"id":"v2","name":"Foro Tijuana","city":"Tijuana","timezone":"America/Tijuana","totalCapacity":1500,"layouts":[]},
         {"id":"v3","name":"Sin datos","city":null,"totalCapacity":0}]
    """.trimIndent()

    private val borradorJson = """
        {"title":"Los Ángeles Azules","description":"Los Ángeles Azules se presenta en concierto.\n\nLa cita es el domingo 14 de marzo de 2027.",
         "summary":"Los Ángeles Azules · Monterrey · 14 de marzo","metaDescription":"Boletos para Los Ángeles Azules.","category":"MUSIC","genre":"",
         "tags":["cumbia","grupo musical"],"artists":["Los Ángeles Azules"],"startDate":"2027-03-14T20:00","endDate":"","doorsAt":"","salesStartAt":"",
         "venueText":"Auditorio Citibanamex","city":"Monterrey","venueId":"v1","zones":[{"name":"General","price":650,"capacity":null},{"name":"VIP","price":1800,"capacity":null}],
         "minAge":null,"durationMinutes":null,"color":"","extraDates":[],"salesPhases":[],"priceNote":"",
         "evidence":{"title":{"from":"texto","quote":"Concierto de Los Ángeles Azules"},"doors":{"from":"falta","quote":""}},
         "warnings":["No venía la hora del 14 de marzo de 2027: puse 20:00; corrígela si es otra."],"source":"ia"}
    """.trimIndent()

    private val recintos get() = parseRecintosParaElegir(recintosJson)

    // ── Fechas locales ──

    @Test fun `una fecha local con forma y calendario reales se lee`() {
        val m = FechaLocal.partes("2027-03-14T20:00")!!
        assertEquals(MomentoLocal(2027, 3, 14, 20, 0), m)
        assertEquals("2027-03-14T20:00", m.texto)
    }

    @Test fun `fechas que no existen se rechazan`() {
        assertNull(FechaLocal.partes("2027-02-30T20:00"))
        assertNull(FechaLocal.partes("2027-13-01T20:00"))
        assertNull(FechaLocal.partes("2027-03-14T24:00"))
        assertNull(FechaLocal.partes("2027-03-14 20:00"))
        assertNull(FechaLocal.partes(""))
        assertNull(FechaLocal.partes(null))
        assertTrue(FechaLocal.esValida("2028-02-29T00:00"))
        assertFalse(FechaLocal.esValida("2027-02-29T00:00"))
    }

    @Test fun `la etiqueta dice el dia de la semana y la hora en a m y p m`() {
        assertEquals("dom 14 mar 2027 · 8:00 p. m.", FechaLocal.etiqueta("2027-03-14T20:00"))
        assertEquals("lun 1 ene 2029 · 12:05 a. m.", FechaLocal.etiqueta("2029-01-01T00:05"))
        assertEquals("", FechaLocal.etiqueta("nada"))
        assertEquals("dom 14 mar", FechaLocal.etiquetaDelDia("2027-03-14T20:00"))
        assertEquals("8:00 p. m.", FechaLocal.etiquetaDeLaHora("2027-03-14T20:00"))
    }

    @Test fun `sumar minutos y dias cruza el fin de mes y de año`() {
        assertEquals("2027-03-01T00:30", FechaLocal.sumarMinutos("2027-02-28T23:30", 60))
        assertEquals("2028-01-01T00:00", FechaLocal.sumarDias("2027-12-31T00:00", 1))
        assertEquals("2027-03-14T19:00", FechaLocal.sumarMinutos("2027-03-14T20:00", -60))
        assertNull(FechaLocal.sumarMinutos("mal", 5))
    }

    @Test fun `de local a UTC y de vuelta respeta la zona del recinto`() {
        // Ciudad de México en marzo de 2027 es UTC-6 (el horario de verano se quitó en 2022).
        assertEquals("2027-03-15T02:00:00.000Z", FechaLocal.aIsoUtc("2027-03-14T20:00", "America/Mexico_City"))
        assertEquals("2027-03-14T20:00", FechaLocal.deIsoUtc("2027-03-15T02:00:00.000Z", "America/Mexico_City"))
        // Tijuana en marzo de 2027 sí tiene horario de verano desde el segundo domingo (14 de marzo): UTC-7 ese día a las 20:00.
        assertEquals("2027-03-15T03:00:00.000Z", FechaLocal.aIsoUtc("2027-03-14T20:00", "America/Tijuana"))
        assertEquals("2027-03-14T20:00", FechaLocal.deIsoUtc("2027-03-15T03:00:00.000Z", "America/Tijuana"))
    }

    @Test fun `una zona que no existe cae a Ciudad de Mexico y no a GMT`() {
        assertEquals("2027-03-15T02:00:00.000Z", FechaLocal.aIsoUtc("2027-03-14T20:00", "Marte/Olimpo"))
        assertEquals("2027-03-15T02:00:00.000Z", FechaLocal.aIsoUtc("2027-03-14T20:00", null))
    }

    @Test fun `ahora en una zona y la fecha sugerida a 30 dias a las 8 de la noche`() {
        val ahoraMs = FormatoEquipo.parseInstante("2026-12-20T18:00:00.000Z")!! // 12:00 en México
        assertEquals("2026-12-20T12:00", FechaLocal.ahoraEn(ahoraMs, "America/Mexico_City"))
        assertEquals("2027-01-19T20:00", FechaLocal.sugerida(ahoraMs, "America/Mexico_City"))
    }

    // ── Recintos ──

    @Test fun `los recintos traen aforo zona y mapa`() {
        val r = recintos
        assertEquals(3, r.size)
        assertEquals("Auditorio Citibanamex", r[0].nombre)
        assertEquals(8000, r[0].aforo)
        assertEquals(12, r[0].secciones)
        assertTrue(r[0].tieneMapa)
        assertEquals("DRAFT", r[0].estadoDelMapa)
        assertEquals("Mapa de 12 secciones", r[0].textoDelMapa)
        assertEquals("Monterrey · 8,000 lugares", r[0].subtitulo)
        assertEquals("America/Tijuana", r[1].zonaHoraria)
        assertFalse(r[1].tieneMapa)
        assertEquals("Sin mapa", r[1].textoDelMapa)
        assertEquals("", r[2].ciudad)
        assertEquals(FechaLocal.ZONA_POR_OMISION, r[2].zonaHoraria)
    }

    @Test fun `los recintos tambien se leen si vienen envueltos en data`() {
        assertEquals(1, parseRecintosParaElegir("""{"data":[{"id":"x","name":"Uno"}]}""").size)
        assertEquals(0, parseRecintosParaElegir("[]").size)
    }

    // ── El borrador ──

    @Test fun `el borrador de la IA se lee completo`() {
        val b = parseBorrador(borradorJson)
        assertEquals("Los Ángeles Azules", b.titulo)
        assertEquals("MUSIC", b.categoria)
        assertEquals("2027-03-14T20:00", b.inicio)
        assertEquals("", b.fin)
        assertEquals("v1", b.recintoId)
        assertEquals(listOf("cumbia", "grupo musical"), b.etiquetas)
        assertEquals(listOf("Los Ángeles Azules"), b.artistas)
        assertEquals(2, b.zonas.size)
        assertEquals(ZonaDeBorrador("General", 650.0, null), b.zonas[0])
        assertEquals(1800.0, b.zonas[1].precio, 0.0)
        assertNull(b.edadMinima)
        assertEquals("ia", b.origen)
        assertEquals("texto", b.evidencia["title"]?.origen)
        assertEquals("falta", b.evidencia["doors"]?.origen)
        assertEquals(1, b.avisos.size)
        assertEquals(650.0, b.precioDesde!!, 0.0)
        assertEquals(0, b.cupoTotal)
    }

    @Test fun `un null de JSON es vacio y no la palabra null`() {
        val b = parseBorrador("""{"title":null,"description":null,"venueId":null,"zones":[{"name":null,"price":null,"capacity":null}],"minAge":null}""")
        assertEquals("", b.titulo)
        assertEquals("", b.descripcion)
        assertEquals("", b.recintoId)
        assertEquals("", b.zonas[0].nombre)
        assertEquals(0.0, b.zonas[0].precio, 0.0)
    }

    @Test fun `el borrador reglas y la edad fuera de rango no se inventan`() {
        val b = parseBorrador("""{"title":"X","minAge":150,"durationMinutes":0,"source":"reglas","zones":[{"name":"A","price":10,"capacity":0}]}""")
        assertNull(b.edadMinima)
        assertNull(b.duracionMin)
        assertEquals("reglas", b.origen)
        assertNull(b.zonas[0].cupo)
    }

    @Test fun `el cuerpo de crear lleva todo y los vacios como null`() {
        val b = parseBorrador(borradorJson).copy(zonas = listOf(ZonaDeBorrador("General", 650.0, 500), ZonaDeBorrador("VIP", 1800.0, 100)))
        val o = cuerpoParaCrear(b)
        assertEquals("Los Ángeles Azules", o.getString("title"))
        assertEquals("2027-03-14T20:00", o.getString("startDate"))
        assertEquals("v1", o.getString("venueId"))
        assertEquals("ia", o.getString("source"))
        assertTrue(o.isNull("minAge"))
        assertEquals(2, o.getJSONArray("zones").length())
        assertEquals(500, o.getJSONArray("zones").getJSONObject(0).getInt("capacity"))
        assertEquals(1800.0, o.getJSONArray("zones").getJSONObject(1).getDouble("price"), 0.0)
        assertEquals("Los Ángeles Azules", o.getJSONArray("artists").getString(0))
        assertFalse(o.has("poster"))
    }

    @Test fun `con cartel el cuerpo lleva poster en base64`() {
        val o = cuerpoParaCrear(borradorEnBlanco(0L), ImagenEnBase64("QUJD", "image/jpeg"))
        assertEquals("QUJD", o.getJSONObject("poster").getString("data"))
        assertEquals("image/jpeg", o.getJSONObject("poster").getString("mediaType"))
        // Una zona sin cupo viaja como null: el servidor contesta «no tiene cupo» y la pantalla ya lo dijo antes.
        assertTrue(o.getJSONArray("zones").getJSONObject(0).isNull("capacity"))
    }

    @Test fun `la peticion de borrador lleva texto y cartel y recorta a 6000`() {
        val o = cuerpoDeBorradorIa("  hola  ", ImagenEnBase64("AA", "image/png"))
        assertEquals("hola", o.getString("text"))
        assertEquals("image/png", o.getJSONObject("image").getString("mediaType"))
        assertFalse(cuerpoDeBorradorIa("", null).has("text"))
        assertEquals(6000, cuerpoDeBorradorIa("x".repeat(7000), null).getString("text").length)
        assertFalse(sePuedePedirBorrador("   ", false))
        assertTrue(sePuedePedirBorrador("", true))
        assertTrue(sePuedePedirBorrador("algo", false))
    }

    @Test fun `un borrador en blanco trae fecha sugerida y una zona General`() {
        val b = borradorEnBlanco(FormatoEquipo.parseInstante("2026-12-20T18:00:00.000Z")!!, "America/Mexico_City")
        assertEquals("2027-01-19T20:00", b.inicio)
        assertEquals(1, b.zonas.size)
        assertEquals("General", b.zonas[0].nombre)
        assertEquals("reglas", b.origen)
    }

    // ── Revisar antes de crear ──

    private val ahora = "2026-12-20T12:00"

    private fun bueno() = BorradorDeEvento(
        titulo = "Gran noche", inicio = "2027-03-14T20:00", recintoId = "v1",
        zonas = listOf(ZonaDeBorrador("General", 650.0, 500), ZonaDeBorrador("VIP", 1800.0, 100)),
    )

    @Test fun `un borrador completo no tiene faltas`() {
        assertTrue(revisarBorrador(bueno(), recintos, ahora).isEmpty())
    }

    @Test fun `titulo corto, sin fecha y sin recinto`() {
        val f = revisarBorrador(BorradorDeEvento(titulo = "ab"), recintos, ahora)
        val campos = f.map { it.campo }
        assertTrue(CampoDelBorrador.TITULO in campos)
        assertTrue(CampoDelBorrador.INICIO in campos)
        assertTrue(CampoDelBorrador.RECINTO in campos)
        assertTrue(CampoDelBorrador.ZONAS in campos)
    }

    @Test fun `una fecha pasada se dice y no se manda`() {
        val f = revisarBorrador(bueno().copy(inicio = "2026-12-01T20:00"), recintos, ahora)
        assertEquals(1, f.size)
        assertEquals(CampoDelBorrador.INICIO, f[0].campo)
        assertTrue(f[0].mensaje.contains("pasó"))
    }

    @Test fun `fin, puertas y venta tienen que cuadrar con el inicio`() {
        val f = revisarBorrador(bueno().copy(fin = "2027-03-14T19:00", puertas = "2027-03-14T21:00", abreVenta = "2027-03-14T20:00"), recintos, ahora).map { it.campo }
        assertTrue(CampoDelBorrador.FIN in f)
        assertTrue(CampoDelBorrador.PUERTAS in f)
        assertTrue(CampoDelBorrador.ABRE_VENTA in f)
        assertTrue(revisarBorrador(bueno().copy(fin = "2027-03-14T23:00", puertas = "2027-03-14T19:00", abreVenta = "2027-03-01T10:00"), recintos, ahora).isEmpty())
    }

    @Test fun `cada zona necesita nombre precio cupo y no repetirse`() {
        val b = bueno().copy(
            zonas = listOf(
                ZonaDeBorrador("", 100.0, 10),
                ZonaDeBorrador("Sin precio", 0.0, 10),
                ZonaDeBorrador("Sin cupo", 100.0, null),
                ZonaDeBorrador("General", 100.0, 10),
                ZonaDeBorrador(" general ", 100.0, 10),
            ),
        )
        val f = revisarBorrador(b, recintos, ahora)
        assertEquals(listOf(0, 1, 2, 4), f.map { it.indice })
        assertTrue(f[1].mensaje.contains("«Sin precio»") && f[1].mensaje.contains("precio"))
        assertTrue(f[2].mensaje.contains("cupo"))
        assertTrue(f[3].mensaje.contains("repetida"))
    }

    @Test fun `el cupo de las zonas no pasa el aforo del recinto`() {
        val f = revisarBorrador(bueno().copy(recintoId = "v2", zonas = listOf(ZonaDeBorrador("General", 100.0, 1501))), recintos, ahora)
        assertEquals(1, f.size)
        assertTrue(f[0].mensaje.contains("1,501") && f[0].mensaje.contains("1,500") && f[0].mensaje.contains("Foro Tijuana"))
        // Con aforo 0 (sin dato) no se compara.
        assertTrue(revisarBorrador(bueno().copy(recintoId = "v3", zonas = listOf(ZonaDeBorrador("General", 100.0, 99999))), recintos, ahora).isEmpty())
    }

    @Test fun `las otras funciones piden dia y recinto y no pueden ser pasadas`() {
        val b = bueno().copy(
            funciones = listOf(
                FuncionDeBorrador("", "", "", "", "v1"),
                FuncionDeBorrador("2026-11-01T20:00", "", "", "", "v1"),
                FuncionDeBorrador("2027-03-15T20:00", "", "", "", ""),
                FuncionDeBorrador("2027-03-16T20:00", "2027-03-16T21:00", "", "", "v1"),
                FuncionDeBorrador("2027-03-17T20:00", "2027-03-17T19:00", "", "", "v1"),
            ),
        )
        val f = revisarBorrador(b, recintos, ahora)
        assertEquals(listOf(0, 1, 2, 3), f.map { it.indice })
        assertTrue(f.all { it.campo == CampoDelBorrador.FUNCIONES })
        assertTrue(f[0].mensaje.contains("función 2"))
    }

    @Test fun `cada falta se arregla en su paso del flujo a mano`() {
        assertEquals(0, pasoDeLaFalta(CampoDelBorrador.TITULO))
        assertEquals(1, pasoDeLaFalta(CampoDelBorrador.INICIO))
        assertEquals(1, pasoDeLaFalta(CampoDelBorrador.RECINTO))
        assertEquals(2, pasoDeLaFalta(CampoDelBorrador.ZONAS))
    }

    // ── Lo que contesta el servidor ──

    @Test fun `la creacion devuelve el id, todas las funciones y los avisos`() {
        val c = parseCreacion("""{"id":"e1","title":"Gran noche","ids":["e1","e2","e3"],"seriesId":"s1","notes":["No se pudo generar el arte del evento; puedes subirlo después."]}""")
        assertEquals("e1", c.id)
        assertEquals(3, c.funciones)
        assertEquals("s1", c.serieId)
        assertEquals(1, c.avisos.size)
        val una = parseCreacion("""{"id":"e9","title":"Uno"}""")
        assertEquals(listOf("e9"), una.ids)
        assertEquals(1, una.funciones)
        assertNull(una.serieId)
    }

    @Test fun `el poster dice si salio bien o con avisos`() {
        assertTrue(parseResultadoDePoster("""{"ok":true,"notes":[]}""").bien)
        val mal = parseResultadoDePoster("""{"ok":false,"notes":["No se pudo generar el arte del evento; puedes subirlo después."]}""")
        assertFalse(mal.bien)
        assertEquals(1, mal.avisos.size)
    }

    @Test fun `el cuerpo del poster lleva cartel o foto solo si hay`() {
        assertEquals("{}", cuerpoDePoster().toString())
        assertTrue(cuerpoDePoster(foto = ImagenEnBase64("AA", "image/jpeg")).has("photo"))
        assertTrue(cuerpoDePoster(cartel = ImagenEnBase64("AA", "image/png")).has("poster"))
    }

    // ── Reducir la foto ──

    @Test fun `una foto grande se reduce al lado maximo sin deformarse y una chica no se agranda`() {
        assertEquals(1600 to 1200, tamanoReducido(4000, 3000))
        assertEquals(1200 to 1600, tamanoReducido(3000, 4000))
        assertEquals(800 to 600, tamanoReducido(800, 600))
        assertEquals(0 to 0, tamanoReducido(0, 100))
        assertEquals(1600 to 1, tamanoReducido(100000, 10))
    }

    @Test fun `la calidad baja de 88 a 40 y luego avisa que ya no hay mas`() {
        val pasos = generateSequence(calidadSiguiente(null)) { calidadSiguiente(it) }.toList()
        assertEquals(listOf(88, 80, 72, 64, 56, 48, 40), pasos)
        assertNull(calidadSiguiente(40))
    }

    @Test fun `las categorias son las once del panel`() {
        assertEquals(11, CATEGORIAS_DE_EVENTO.size)
        assertEquals("Música", etiquetaDeCategoria("MUSIC"))
        assertEquals("Stand-up", etiquetaDeCategoria("standup"))
        assertEquals("Otro", etiquetaDeCategoria(null))
        assertNotNull(CATEGORIAS_DE_EVENTO.firstOrNull { it.clave == "CINEMA" })
    }

    @Test fun `un JSON de borrador roto no deja pasar un objeto a medias`() {
        val ok = runCatching { JSONObject("{").length() }.isFailure
        assertTrue(ok)
        assertTrue(runCatching { parseBorrador("no es json") }.isFailure)
    }

    // ── Cupos, ida y vuelta del borrador y permisos ──

    @Test fun `el aforo se reparte a partes iguales entre las zonas sin cupo y la ultima se lleva el resto`() {
        val zonas = listOf(ZonaDeBorrador("General", 650.0, null), ZonaDeBorrador("VIP", 1800.0, null), ZonaDeBorrador("Palco", 3000.0, null))
        val r = repartirAforo(zonas, 1000)
        assertEquals(listOf(333, 333, 334), r.map { it.cupo })
        assertEquals(1000, r.sumOf { it.cupo ?: 0 })
        assertEquals(listOf("General", "VIP", "Palco"), r.map { it.nombre })
        assertEquals(listOf(650.0, 1800.0, 3000.0), r.map { it.precio })
    }

    @Test fun `repartir el aforo respeta los cupos que ya traen las zonas`() {
        val zonas = listOf(ZonaDeBorrador("VIP", 1800.0, 200), ZonaDeBorrador("General", 650.0, null), ZonaDeBorrador("Piso", 400.0, 0))
        val r = repartirAforo(zonas, 1000)
        assertEquals(200, r[0].cupo)
        assertEquals(400, r[1].cupo)
        assertEquals(400, r[2].cupo)
    }

    @Test fun `repartir el aforo no hace nada si no cabe o no hace falta`() {
        val sinCupo = listOf(ZonaDeBorrador("A", 1.0, null), ZonaDeBorrador("B", 1.0, null))
        assertEquals(sinCupo, repartirAforo(sinCupo, 0))
        assertEquals(sinCupo, repartirAforo(sinCupo, 1))
        val conCupo = listOf(ZonaDeBorrador("A", 1.0, 50))
        assertEquals(conCupo, repartirAforo(conCupo, 1000))
        assertEquals(sinCupo, repartirAforo(sinCupo, -5))
    }

    @Test fun `el borrador sobrevive a girar el telefono`() {
        val original = parseBorrador(borradorJson)
        val guardado = cuerpoParaCrear(original).toString()
        val vuelto = parseBorrador(guardado)
        assertEquals(original.titulo, vuelto.titulo)
        assertEquals(original.inicio, vuelto.inicio)
        assertEquals(original.zonas, vuelto.zonas)
        assertEquals(original.recintoId, vuelto.recintoId)
        assertEquals(original.categoria, vuelto.categoria)
        // y una segunda vuelta no cambia nada
        assertEquals(guardado, cuerpoParaCrear(vuelto).toString())
    }

    @Test fun `solo admin y super admin crean y editan eventos`() {
        assertTrue(puedeAdministrarEventos("ADMIN"))
        assertTrue(puedeAdministrarEventos("super_admin"))
        for (rol in listOf("PROMOTER", "FINANCE", "MARKETING", "SUPPORT", "AUDITOR", "VENUE_MANAGER", "TAQUILLA", "", null)) {
            assertFalse("$rol no debería ver Crear", puedeAdministrarEventos(rol))
        }
    }

    @Test fun `recintos y mapas lo ven admin super admin y gerente de recinto pero no el promotor`() {
        for (rol in listOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER", "venue_manager")) assertTrue(puedeVerRecintos(rol))
        for (rol in listOf("PROMOTER", "FINANCE", "MARKETING", "SUPPORT", "AUDITOR", "TAQUILLA", null)) {
            assertFalse("$rol no debería ver Recintos", puedeVerRecintos(rol))
        }
    }

    // ── Salir de «Crear evento» sin tirar el trabajo ──

    @Test fun elBorradorEnBlancoNoCuentaComoTrabajoDeLaPersona() {
        val b = borradorEnBlanco(1_800_000_000_000L)
        assertFalse(borradorTieneContenido(b))
        assertFalse(creacionTieneCambios(b, "", hayCartel = false))
        assertFalse(creacionTieneCambios(b, "   ", hayCartel = false))
    }

    @Test fun cualquierCosaEscritaOSubidaPideConfirmarAlSalir() {
        val b = borradorEnBlanco(1_800_000_000_000L)
        assertTrue(creacionTieneCambios(b, "Concierto el 14 de marzo", hayCartel = false))
        assertTrue(creacionTieneCambios(b, "", hayCartel = true))
        assertTrue(borradorTieneContenido(b.copy(titulo = "Rock en el Foro")))
        assertTrue(borradorTieneContenido(b.copy(artistas = listOf("Ana"))))
        assertTrue(borradorTieneContenido(b.copy(recintoId = "v1")))
        assertTrue(borradorTieneContenido(b.copy(zonas = listOf(ZonaDeBorrador("General", 650.0, null)))))
        assertTrue(borradorTieneContenido(b.copy(zonas = listOf(ZonaDeBorrador("General", 0.0, 200)))))
        assertTrue(borradorTieneContenido(b.copy(zonas = listOf(ZonaDeBorrador("VIP", 0.0, null)))))
        assertTrue(borradorTieneContenido(b.copy(zonas = b.zonas + ZonaDeBorrador("", 0.0, null))))
    }
}
