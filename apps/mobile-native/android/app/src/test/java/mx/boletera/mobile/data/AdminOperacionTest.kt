package mx.boletera.mobile.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Formas de respuesta copiadas de metrics.service.ts, admin onsale-ops, waitlist, campaigns, team y promoter statement. */
class AdminOperacionTest {

    private val hoyJson = """
        {"at":"2026-12-20T20:00:00.000Z","timezone":"America/Mexico_City","currentHour":14,
         "today":{"amount":4500,"tickets":9,"orders":4,"avgOrder":1125,
           "byHour":{"amount":[0,0,0,0,0,0,0,0,500,1000,0,1500,0,1500,500,0,0,0,0,0,0,0,0,0],"tickets":[0,0,0,0,0,0,0,0,1,2,0,3,0,3,0,0,0,0,0,0,0,0,0,0]}},
         "yesterday":{"amountSoFar":3000,"ticketsSoFar":6,"amountFullDay":9000,
           "byHour":{"amount":[0,0,0,0,0,0,0,0,300,0,0,0,0,2700,0,0,0,0,0,0,0,0,0,0],"tickets":[]}},
         "vsYesterdayPct":50,
         "pending":{"refundRequests":2,"paidNotIssued":1,"disputes":0,"stuckPayments":3,"total":6}}
    """.trimIndent()

    private fun tablero(ventas: Double, ayer: Double?, ordenes: Int, hora: Int = 15) = TableroHoy(
        horaActual = hora, ventasHoy = ventas, boletosHoy = ordenes, ordenesHoy = ordenes,
        ticketPromedio = if (ordenes > 0) ventas / ordenes else 0.0,
        hoyPorHora = List(24) { 0.0 }, ayerPorHora = null, ayerALaHora = ayer, ayerTodoElDia = null, pendientes = null,
    )

    // ── Hoy ──

    @Test
    fun hoyLeeCifrasCurvaYPendientes() {
        val t = parseTableroHoy(hoyJson)
        assertEquals(14, t.horaActual)
        assertEquals(4500.0, t.ventasHoy, 0.001)
        assertEquals(9, t.boletosHoy)
        assertEquals(4, t.ordenesHoy)
        assertEquals(1125.0, t.ticketPromedio, 0.001)
        assertEquals(24, t.hoyPorHora.size)
        assertEquals(1500.0, t.hoyPorHora[11], 0.001)
        assertEquals(3000.0, t.ayerALaHora!!, 0.001)
        assertEquals(9000.0, t.ayerTodoElDia!!, 0.001)
        assertEquals(2700.0, t.ayerPorHora!![13], 0.001)
        assertEquals(6, t.pendientes!!.total)
        assertEquals(3, t.pendientes!!.pagosTrabados)
        assertFalse(t.sinVentas)
    }

    @Test
    fun hoyConAyerVacioNoInventaCurvaDeAyer() {
        val t = parseTableroHoy("""{"currentHour":9,"today":{"amount":0,"tickets":0,"orders":0,"avgOrder":0},"pending":{"total":0}}""")
        assertTrue(t.sinVentas)
        assertNull(t.ayerPorHora)
        assertNull(t.ayerALaHora)
        assertEquals(24, t.hoyPorHora.size)
    }

    @Test
    fun elAcumuladoSoloSube() {
        val a = acumulado(listOf(0.0, 100.0, 0.0, 50.0))
        assertEquals(listOf(0.0, 100.0, 100.0, 150.0), a)
    }

    @Test
    fun conPocasOrdenesElCambioVaEnPesosNoEnPorcentaje() {
        val d = deltaDeHoy(tablero(ventas = 4500.0, ayer = 3000.0, ordenes = 4))!!
        assertEquals(SentidoDelta.SUBE, d.sentido)
        assertTrue("va en pesos: ${d.valor}", d.valor.startsWith("+$1,500"))
        assertFalse(d.valor.contains("%"))
    }

    @Test
    fun conDiezOrdenesOMasElCambioVaEnPorcentaje() {
        val d = deltaDeHoy(tablero(ventas = 4500.0, ayer = 3000.0, ordenes = 10))!!
        assertEquals(SentidoDelta.SUBE, d.sentido)
        assertEquals("+50 %", d.valor)
        val baja = deltaDeHoy(tablero(ventas = 1500.0, ayer = 3000.0, ordenes = 12))!!
        assertEquals(SentidoDelta.BAJA, baja.sentido)
        assertEquals("−50 %", baja.valor)
    }

    @Test
    fun igualQueAyerSeDiceIgual() {
        val d = deltaDeHoy(tablero(ventas = 3000.0, ayer = 3000.0, ordenes = 5))!!
        assertEquals(SentidoDelta.IGUAL, d.sentido)
        assertEquals("Igual", d.valor)
    }

    @Test
    fun deMadrugadaSinVentasNoDiceQueCayo() {
        assertNull(deltaDeHoy(tablero(ventas = 0.0, ayer = 3000.0, ordenes = 0, hora = 7)))
        // Por la tarde sí: ya hubo tiempo de vender.
        assertEquals(SentidoDelta.BAJA, deltaDeHoy(tablero(ventas = 0.0, ayer = 3000.0, ordenes = 0, hora = 16))!!.sentido)
    }

    @Test
    fun sinNadaConQueComparar() {
        assertNull(deltaDeHoy(tablero(ventas = 4500.0, ayer = null, ordenes = 4)))
        assertNull(deltaDeHoy(tablero(ventas = 0.0, ayer = 0.0, ordenes = 0)))
        val primero = deltaDeHoy(tablero(ventas = 900.0, ayer = 0.0, ordenes = 2))!!
        assertEquals(SentidoDelta.SUBE, primero.sentido)
        assertEquals("Ayer a esta hora no había ventas", primero.texto)
    }

    @Test
    fun elTableroDeRespaldoUsaLoQueYaSeLeia() {
        val h = HoyAdmin(
            ventasHoy = 1000.0, boletosHoy = 2, ordenesHoy = 2, ventasPorHora = List(24) { 0.0 }, horaActual = 10,
            ayer = Comparativo("ayer", 800.0, 1, 25.0, 100.0),
        )
        val t = tableroDeRespaldo(h)
        assertEquals(500.0, t.ticketPromedio, 0.001)
        assertEquals(800.0, t.ayerALaHora!!, 0.001)
        assertNull(t.ayerPorHora)
        assertNull(t.pendientes)
    }

    // ── Por atender y alertas ──

    @Test
    fun alertasSeLeenTalCualLasMandaElApi() {
        val l = parseAlertas(
            """{"alerts":[{"id":"a1","domain":"inventory","severity":"critical","title":"VIP casi agotada","explanation":"Quedan 3","suggestedAction":"Abrir más","entityType":"zone","entityId":"z1","entityLabel":"VIP","metricValue":3,"threshold":5,"detectedAt":"2026-12-20T10:00:00.000Z"}],"countsBySeverity":{}}""",
        )
        assertEquals(1, l.size)
        assertTrue(l[0].critica)
        assertEquals("VIP casi agotada", l[0].titulo)
        assertEquals("zone", l[0].entidadTipo)
        assertTrue(parseAlertas("""{"alerts":[]}""").isEmpty())
    }

    @Test
    fun sinPendientesNiAlertasNoHayFilas() {
        assertTrue(itemsPorAtender(PorAtender(0, 0, 0, 0, 0), emptyList(), emptyList()).isEmpty())
        assertTrue(itemsPorAtender(null, emptyList(), emptyList()).isEmpty())
    }

    @Test
    fun porAtenderVaDeLoMasUrgenteAlMenos() {
        val items = itemsPorAtender(PorAtender(reembolsos = 2, pagadasSinEmitir = 1, disputas = 0, pagosTrabados = 3, total = 6), emptyList(), emptyList())
        assertEquals(listOf("sin-emitir", "reembolsos", "trabados"), items.map { it.clave })
        assertEquals(Gravedad.CRITICA, items[0].gravedad)
        assertEquals(DestinoAtencion.Ordenes("PENDING_REFUND"), items[0].destino)
        assertEquals(DestinoAtencion.Ordenes("PENDING"), items[2].destino)
        // Los reembolsos por aprobar son solicitudes (sección Reembolsos), no órdenes con un estado.
        assertEquals(DestinoAtencion.Reembolsos, items[1].destino)
        assertEquals("1 orden cobrada sin boletos", items[0].titulo)
        assertEquals("3 pagos sin terminar", items[2].titulo)
    }

    @Test
    fun lasDisputasNoPrometenUnaListaQueNoExiste() {
        val items = itemsPorAtender(PorAtender(0, 0, 2, 0, 2), emptyList(), emptyList())
        assertEquals(DestinoAtencion.Ninguno, items.single().destino)
    }

    @Test
    fun alertasDeInventarioEntranYLasDeRitmoSeQuedanFuera() {
        val inv = AlertaOperativa("i", "inventory", "warning", "Zona por agotarse", "Quedan 8", "", "zone", "z", "VIP")
        val ritmo = AlertaOperativa("r", "events", "warning", "Evento atrasado", "", "", "event", "e", "Show")
        val items = itemsPorAtender(null, listOf(inv, ritmo), emptyList())
        assertEquals(listOf("i"), items.map { it.clave })
        assertEquals(DestinoAtencion.Eventos, items[0].destino)
    }

    @Test
    fun elCobroRepetidoSeVeComoPorDevolverYAbreSuOrden() {
        val doble = AlertaOperativa(
            "cobro-duplicado:o1:ch_2", "orders", "critical", "Posible cobro doble",
            "La orden BT-ABC123 recibió un segundo aviso de cobro de ${'$'}450.00 MXN.", "", "order", "o1", "BT-ABC123",
        )
        val otra = AlertaOperativa("x", "orders", "warning", "Otra de órdenes", "", "", "order", "o2", "BT-XYZ999")
        val items = itemsPorAtender(PorAtender(reembolsos = 1, pagadasSinEmitir = 0, disputas = 0, pagosTrabados = 0, total = 1), listOf(doble, otra), emptyList())
        // Es dinero de más en la tarjeta de alguien: va antes que los avisos, y las demás de órdenes siguen fuera.
        assertEquals(listOf(doble.id, "reembolsos"), items.map { it.clave })
        assertEquals("Cobro repetido por devolver", items[0].titulo)
        assertEquals(doble.explicacion, items[0].detalle)
        assertEquals(Gravedad.CRITICA, items[0].gravedad)
        assertEquals(DestinoAtencion.Orden("o1", "BT-ABC123"), items[0].destino)
    }

    // ── Operación de venta (M1) ──

    @Test
    fun operacionDeVentaLeeFilaYCierre() {
        val o = parseOperacionVenta(
            """{"eventId":"e1","saleClosed":false,"waitingRoom":{"enabled":true,"paused":false,"queueSize":120,"admittedEstimate":40},"activeHolds":12,
               "last30Min":{"orders":8,"tickets":14,"revenue":9800,"paidOrders":7,"failedOrders":1,"paymentSuccessRate":0.875},"errorsPerMinute":0}""",
        )
        assertFalse(o.ventaCerrada)
        assertTrue(o.filaActiva)
        assertFalse(o.filaPausada)
        assertEquals(120, o.enFila)
        assertEquals(12, o.apartados)
        assertEquals(14, o.boletosUltimos30)
        assertEquals(0.875, o.pagosAprobados, 0.0001)
    }

    @Test
    fun operacionSinFilaNoSeRompe() {
        val o = parseOperacionVenta("""{"eventId":"e1","saleClosed":true}""")
        assertTrue(o.ventaCerrada)
        assertFalse(o.filaActiva)
        assertEquals(0, o.enFila)
    }

    @Test
    fun cadaAccionDeVentaMandaSuCuerpo() {
        assertTrue(cuerpoDeAccionVenta(AccionVenta.PAUSAR_FILA).getBoolean("pauseAdmission"))
        assertFalse(cuerpoDeAccionVenta(AccionVenta.REANUDAR_FILA).getBoolean("pauseAdmission"))
        assertTrue(cuerpoDeAccionVenta(AccionVenta.CERRAR_VENTA).getBoolean("closeSale"))
        assertFalse(cuerpoDeAccionVenta(AccionVenta.REABRIR_VENTA).getBoolean("closeSale"))
        // Una sola cosa por petición: pausar no cierra y cerrar no pausa.
        assertFalse(cuerpoDeAccionVenta(AccionVenta.PAUSAR_FILA).has("closeSale"))
        assertFalse(cuerpoDeAccionVenta(AccionVenta.CERRAR_VENTA).has("pauseAdmission"))
    }

    @Test
    fun cerrarLaVentaEsPeligrosoYPausarLaFilaNo() {
        val cerrar = confirmacionDeAccionVenta(AccionVenta.CERRAR_VENTA, "Show", 0)
        assertTrue(cerrar.peligro)
        assertTrue(cerrar.mensaje.contains("Show"))
        val pausar = confirmacionDeAccionVenta(AccionVenta.PAUSAR_FILA, "Show", 120)
        assertFalse(pausar.peligro)
        assertTrue(pausar.mensaje.contains("120"))
        assertFalse(confirmacionDeAccionVenta(AccionVenta.PAUSAR_FILA, "Show", 0).mensaje.contains("esperando"))
    }

    // ── Meta de ventas (M6) ──

    @Test
    fun metaSeLeeYSinMetaQuedaVacia() {
        val m = parseMetaVentas("""{"goal":{"ticketsTarget":500,"revenueTarget":250000.5,"ticketsSold":10,"revenue":10}}""")
        assertEquals(500, m.boletos)
        assertEquals(250000.5, m.ingreso!!, 0.001)
        assertTrue(m.hayMeta)
        val sin = parseMetaVentas("""{"goal":{"ticketsTarget":null,"revenueTarget":null}}""")
        assertFalse(sin.hayMeta)
        assertFalse(parseMetaVentas("{}").hayMeta)
    }

    @Test
    fun laMetaVaciaMandaNullParaQuitarla() {
        val c = cuerpoDeMeta(boletos = null, ingreso = 1000.0)
        assertTrue(c.isNull("tickets"))
        assertEquals(1000.0, c.getDouble("revenue"), 0.001)
        assertTrue(c.has("tickets"))
    }

    @Test
    fun elAvanceDeLaMetaNoPasaDeUno() {
        assertEquals(0.5f, avanceDeMeta(50.0, 100.0)!!, 0.001f)
        assertEquals(1f, avanceDeMeta(150.0, 100.0)!!, 0.001f)
        assertNull(avanceDeMeta(50.0, null))
        assertNull(avanceDeMeta(50.0, 0.0))
    }

    @Test
    fun leerNumeroDeMetaEntiendeComasPesosYVacio() {
        assertEquals(1500.0, leerNumeroDeMeta("1,500").getOrThrow()!!, 0.001)
        assertEquals(2000.0, leerNumeroDeMeta(" $2000 ").getOrThrow()!!, 0.001)
        assertNull(leerNumeroDeMeta("   ").getOrThrow())
        assertTrue(leerNumeroDeMeta("mil").isFailure)
        assertTrue(leerNumeroDeMeta("-5").isFailure)
    }

    // ── Lista de espera (M11) ──

    @Test
    fun esperaCuentaPorEstado() {
        val s = parseEsperaStats(
            """{"total":9,"byStatus":[{"status":"PENDING","_count":5},{"status":"NOTIFIED","_count":2},{"status":"CONVERTED","_count":1},{"status":"EXPIRED","_count":1}]}""",
        )
        assertEquals(9, s.total)
        assertEquals(5, s.esperando)
        assertEquals(2, s.avisados)
        assertEquals(1, s.compraron)
        assertEquals(0, parseEsperaStats("""{"total":0,"byStatus":[]}""").esperando)
        assertEquals(3, parseAvisoDeEspera("""{"notified":3,"total":3}"""))
    }

    // ── «Avísame cuando abra la venta» ──

    @Test
    fun avisosDeVentaLeeCuantosEsperanYSiElCorreoEstaEncendido() {
        val a = parseAvisosDeVenta("""{"waiting":42,"sendingEnabled":false}""")
        assertEquals(42, a.esperan)
        assertFalse(a.envioActivo)
        assertEquals("42 personas esperan que abra la venta", fraseDeEspera(a.esperan))
        assertEquals("1 persona espera que abra la venta", fraseDeEspera(1))
        assertNull(fraseDeEspera(0))
    }

    @Test
    fun laVistaPreviaNoDiceQueSalioNada() {
        val r = parseResultadoAvisoDeVenta("""{"sent":false,"reason":"PREVIEW","eventTitle":"Show","waiting":42,"reachable":40}""")
        assertFalse(r.enviado)
        assertEquals(MotivoSinAviso.VISTA_PREVIA, r.motivo)
        val msg = mensajeDeAvisoDeVenta(r)
        assertTrue(msg, msg.startsWith("Vista previa"))
        assertTrue(msg.contains("40 de 42"))
    }

    @Test
    fun conElCorreoApagadoSeDiceClaroQueNoSalio() {
        val r = parseResultadoAvisoDeVenta("""{"sent":false,"reason":"SENDING_DISABLED","waiting":10,"reachable":9}""")
        assertEquals(MotivoSinAviso.ENVIO_APAGADO, r.motivo)
        assertTrue(mensajeDeAvisoDeVenta(r).contains("apagado"))
        assertTrue(mensajeDeAvisoDeVenta(r).contains("no salió ningún aviso"))
    }

    @Test
    fun conLaVentaCerradaNoSePuedeAvisar() {
        val r = parseResultadoAvisoDeVenta("""{"sent":false,"reason":"SALE_NOT_OPEN","waiting":10,"reachable":9}""")
        assertEquals(MotivoSinAviso.VENTA_CERRADA, r.motivo)
        assertTrue(mensajeDeAvisoDeVenta(r).contains("no está abierta"))
    }

    @Test
    fun unAvisoEnviadoDiceCuantos() {
        val r = parseResultadoAvisoDeVenta("""{"sent":true,"delivered":38,"waiting":42,"reachable":38}""")
        assertTrue(r.enviado)
        assertNull(r.motivo)
        assertEquals("Aviso enviado a 38 personas.", mensajeDeAvisoDeVenta(r))
    }

    // ── Cupones (M2) ──

    private val cuponesJson = """
        [{"id":"clx1234567890abcdef","eventId":"e1","name":"AMIGOS","type":"early_bird","status":"ACTIVE","startsAt":"2026-12-20T00:00:00.000Z","endsAt":"2026-12-27T00:00:00.000Z",
          "allocation":50,"quantityPerUser":2,"discountType":"percentage","discountValue":15,"redeemed":20},
         {"id":"c2","eventId":"e1","name":"Preventa","type":"presale","status":"DRAFT","allocation":10,"quantityPerUser":1,"discountType":"fixed","discountValue":100,"codes":["A1","B2"]}]
    """.trimIndent()

    @Test
    fun cuponesSeLeenConSuUso() {
        val l = parseCupones(cuponesJson)
        assertEquals(2, l.size)
        val c = l[0]
        assertEquals(EstadoCupon.ACTIVO, c.estado)
        assertEquals("15 %", c.descuento)
        assertEquals(30, c.usosRestantes)
        assertEquals(0.4f, c.avance, 0.001f)
        assertEquals("CAMP-" + "1234567890ABCDEF".takeLast(10), c.codigo)
        assertTrue(c.sePuedePausar)
        assertFalse(c.sePuedeActivar)
        assertEquals(EstadoCupon.BORRADOR, l[1].estado)
        assertEquals("$100", l[1].descuento)
        assertEquals(listOf("A1", "B2"), l[1].codigos)
        assertTrue(l[1].sePuedeActivar)
        assertNull(l[1].codigo)
    }

    @Test
    fun unCuponTerminadoYaNoSePuedeTocar() {
        val c = parseCupones("""[{"id":"x","name":"n","type":"early_bird","status":"ENDED","allocation":5,"quantityPerUser":1,"discountType":"fixed","discountValue":10}]""")[0]
        assertFalse(c.sePuedePausar)
        assertFalse(c.sePuedeActivar)
        assertEquals(0, c.usados)
    }

    @Test
    fun validarCuponPideLoQueFalta() {
        val bien = FormaDeCupon("AMIGOS", true, "15", "50", "2", 7)
        assertTrue(validarCupon(bien).isEmpty())
        val mal = validarCupon(FormaDeCupon("", true, "150", "0", "0", 7))
        assertEquals(setOf("nombre", "valor", "usos", "porPersona"), mal.keys)
        assertTrue(validarCupon(bien.copy(porcentaje = false, valor = "150")).isEmpty())
        assertEquals(setOf("usos"), validarCupon(bien.copy(usos = "101")).keys)
    }

    @Test
    fun elCuerpoDelCuponTraeVigenciaYDescuento() {
        val c = cuerpoDeCupon(FormaDeCupon("  AMIGOS ", false, "100", "50", "2", 7), ahoraMs = 1_766_200_000_000L)
        assertEquals("AMIGOS", c.getString("name"))
        assertEquals("early_bird", c.getString("type"))
        assertEquals("fixed", c.getString("discountType"))
        assertEquals(100.0, c.getDouble("discountValue"), 0.001)
        assertEquals(50, c.getInt("allocation"))
        assertEquals(2, c.getInt("quantityPerUser"))
        val ini = FormatoEquipo.parseInstante(c.getString("startsAt"))!!
        val fin = FormatoEquipo.parseInstante(c.getString("endsAt"))!!
        assertEquals(7 * 86_400_000L, fin - ini)
    }

    // ── Cupones: editar, borrar y vigencia (API 4052255e) ──

    private fun unCupon(json: String = cuponesJson) = parseCupones(json)[0]

    @Test
    fun editarSoloMandaLoQueCambio() {
        val c = unCupon()
        val igual = formaDeEdicionDeCupon(c)
        assertNull(cuerpoDeEdicionDeCupon(c, igual))
        val cuerpo = cuerpoDeEdicionDeCupon(c, igual.copy(nombre = " AMIGOS 2 ", usos = "60", valor = "20"))!!
        assertEquals("AMIGOS 2", cuerpo.getString("name"))
        assertEquals(60, cuerpo.getInt("allocation"))
        assertEquals(20.0, cuerpo.getDouble("discountValue"), 0.001)
        assertFalse(cuerpo.has("startsAt"))
        assertFalse(cuerpo.has("quantityPerUser"))
        assertFalse(cuerpo.has("discountType"))
    }

    @Test
    fun cambiarDePorcentajeAMontoManda_tipoYValor() {
        val c = unCupon()
        val cuerpo = cuerpoDeEdicionDeCupon(c, formaDeEdicionDeCupon(c).copy(porcentaje = false))!!
        assertEquals("fixed", cuerpo.getString("discountType"))
        assertEquals(15.0, cuerpo.getDouble("discountValue"), 0.001)
    }

    @Test
    fun editarFechasLasPasaAInstantesUtc() {
        val c = unCupon()
        val f = formaDeEdicionDeCupon(c).copy(termina = "2026-12-31T23:59")
        val cuerpo = cuerpoDeEdicionDeCupon(c, f)!!
        assertFalse(cuerpo.has("startsAt"))
        // México es UTC-6 todo el año desde 2022: las 23:59 locales son las 05:59 del día siguiente en UTC.
        assertEquals("2027-01-01T05:59:00.000Z", cuerpo.getString("endsAt"))
    }

    @Test
    fun elCupoNoBajaDeLoYaUsadoNiElFinAntesDelInicio() {
        val c = unCupon() // 20 usados de 50
        val f = formaDeEdicionDeCupon(c)
        assertTrue(validarEdicionDeCupon(f, c).isEmpty())
        assertEquals(setOf("usos"), validarEdicionDeCupon(f.copy(usos = "19"), c).keys)
        assertTrue(validarEdicionDeCupon(f.copy(usos = "20"), c).isEmpty())
        assertEquals(setOf("termina"), validarEdicionDeCupon(f.copy(termina = f.empieza), c).keys)
        assertEquals(setOf("empieza", "termina"), validarEdicionDeCupon(f.copy(empieza = "", termina = ""), c).keys)
        assertEquals(setOf("nombre", "valor"), validarEdicionDeCupon(f.copy(nombre = " ", valor = "0"), c).keys)
    }

    @Test
    fun soloSeEditaYSeBorraLoQueElServidorDeja() {
        val activo = unCupon()
        assertTrue(activo.sePuedeEditar)
        assertFalse(activo.sePuedeBorrar) // ya tiene 20 usos
        val sinUsos = parseCupones(cuponesJson)[1]
        assertTrue(sinUsos.sePuedeEditar)
        assertTrue(sinUsos.sePuedeBorrar)
        val terminado = parseCupones("""[{"id":"x","name":"n","type":"early_bird","status":"ENDED","allocation":5,"quantityPerUser":1,"discountType":"fixed","discountValue":10}]""")[0]
        assertFalse(terminado.sePuedeEditar)
        val lealtad = parseCupones("""[{"id":"y","name":"Puntos","type":"loyalty","status":"ACTIVE","allocation":0,"quantityPerUser":1,"discountType":"fixed","discountValue":5}]""")[0]
        assertFalse(lealtad.sePuedeEditar)
    }

    @Test
    fun laVigenciaDiceSiElCodigoYaVale() {
        val c = unCupon() // 20-dic-2026 00:00Z a 27-dic-2026 00:00Z
        val dentro = FormatoEquipo.parseInstante("2026-12-22T12:00:00.000")!!
        assertEquals(VigenciaDeCupon.VIGENTE, vigenciaDeCupon(c, dentro))
        assertEquals(VigenciaDeCupon.PENDIENTE, vigenciaDeCupon(c, FormatoEquipo.parseInstante("2026-12-19T12:00:00.000")!!))
        assertEquals(VigenciaDeCupon.VENCIDO, vigenciaDeCupon(c, FormatoEquipo.parseInstante("2027-01-02T12:00:00.000")!!))
        val sinFechas = parseCupones("""[{"id":"z","name":"n","type":"early_bird","status":"ACTIVE","allocation":5,"quantityPerUser":1,"discountType":"fixed","discountValue":10}]""")[0]
        assertEquals(VigenciaDeCupon.SIN_FECHAS, vigenciaDeCupon(sinFechas, dentro))
    }

    // ── Equipo (M9) ──

    @Test
    fun equipoSeLeeConNombreRolYEstado() {
        val l = parseEquipo(
            """[{"id":"u1","email":"ana@x.mx","firstName":"Ana","lastName":"Ruiz","role":"TAQUILLA","active":true,"lastLogin":"2026-12-19T10:00:00.000Z"},
                {"id":"u2","email":"sin@nombre.mx","firstName":"","lastName":"","role":"SCANNER","active":false,"lastLogin":null}]""",
        )
        assertEquals("Ana Ruiz", l[0].nombre)
        assertEquals("Taquilla", etiquetaRolDeEquipo(l[0].rol))
        assertTrue(l[0].activo)
        assertNotNull(l[0].ultimoAcceso)
        assertEquals("sin@nombre.mx", l[1].nombre)
        assertFalse(l[1].activo)
        assertNull(l[1].ultimoAcceso)
        assertEquals("Puerta", etiquetaRolDeEquipo("SCANNER"))
        // Los roles que el API ya conoce no salen en inglés crudo en la lista del equipo.
        assertEquals("Soporte", etiquetaRolDeEquipo("SUPPORT"))
        assertEquals("Administrador de taquilla", etiquetaRolDeEquipo("TAQUILLA_ADMIN"))
        assertEquals("Afiliado", etiquetaRolDeEquipo("affiliate"))
    }

    @Test
    fun invitacionesSeLeenComoListaOComoData() {
        val a = parseInvitaciones("""[{"id":"i1","email":"a@x.mx","role":"TAQUILLA","expiresAt":"2026-12-27T00:00:00.000Z","acceptedAt":null}]""")
        assertEquals(1, a.size)
        assertFalse(a[0].aceptada)
        val b = parseInvitaciones("""{"data":[{"id":"i2","email":"b@x.mx","role":"SCANNER","acceptedAt":"2026-12-20T00:00:00.000Z"}]}""")
        assertTrue(b[0].aceptada)
    }

    @Test
    fun unPromotorNoInvitaAdministradores() {
        assertTrue("ADMIN" in rolesQueSePuedenInvitar("ADMIN"))
        assertFalse("ADMIN" in rolesQueSePuedenInvitar("PROMOTER"))
        assertTrue("PROMOTER" in rolesQueSePuedenInvitar("PROMOTER"))
        assertEquals("TAQUILLA", rolesQueSePuedenInvitar("SUPER_ADMIN").first())
        // Sin saber quién es, no se ofrece nada.
        assertTrue(rolesQueSePuedenInvitar(null).isEmpty())
    }

    @Test
    fun laBajaSigueLasReglasDelApi() {
        val ana = MiembroEquipo("u1", "Ana", "ana@x.mx", "TAQUILLA", true, null)
        val otroAdmin = MiembroEquipo("u2", "Luis", "l@x.mx", "ADMIN", true, null)
        val promotor = MiembroEquipo("u3", "Pedro", "p@x.mx", "PROMOTER", true, null)
        val superior = MiembroEquipo("u4", "Sol", "s@x.mx", "SUPER_ADMIN", true, null)
        assertNull(motivoSinCambiarMiembro("ADMIN", "yo", ana))
        assertEquals("No puedes dar de baja tu propia cuenta.", motivoSinCambiarMiembro("ADMIN", "u1", ana))
        assertNotNull(motivoSinCambiarMiembro("ADMIN", "yo", otroAdmin))
        assertNotNull(motivoSinCambiarMiembro("PROMOTER", "yo", promotor))
        assertNull(motivoSinCambiarMiembro("ADMIN", "yo", promotor))
        assertNotNull(motivoSinCambiarMiembro("ADMIN", "yo", superior))
        assertNull(motivoSinCambiarMiembro("SUPER_ADMIN", "yo", otroAdmin))
    }

    @Test
    fun laInvitacionNoLlevaContrasenaYVaEnMinusculas() {
        val c = cuerpoDeInvitacion("org1", "  Ana@X.MX ", "TAQUILLA")
        assertEquals("ana@x.mx", c.getString("email"))
        assertEquals("org1", c.getString("organizationId"))
        assertFalse(c.has("password"))
    }

    @Test
    fun unaOrdenConCorreoDeRellenoSeMarcaYNoSeUsaDeTitulo() {
        val p = parsePaginaOrdenes(
            """{"data":[
                {"id":"o1","publicId":"BT-1","status":"COMPLETED","buyerEmail":"taquilla+1@pos.boletera.local","buyerName":null,"syntheticEmail":true,"event":{"id":"e1","title":"Show"},"ticketCount":2,"expectedAmount":"500"},
                {"id":"o2","publicId":"BT-2","status":"COMPLETED","buyerEmail":"ana@x.mx","buyerName":"Ana","syntheticEmail":false,"event":{"id":"e1","title":"Show"},"ticketCount":1,"expectedAmount":"250"},
                {"id":"o3","publicId":"BT-3","status":"COMPLETED","buyerEmail":"caja@pos.boletera.local","buyerName":null,"event":{"id":"e1","title":"Show"},"ticketCount":1,"expectedAmount":"250"}
            ],"hasMore":false}""",
        )
        assertTrue(p.ordenes[0].correoDeRelleno)
        assertTrue(p.ordenes[0].sinCorreoReal)
        assertEquals("BT-1", p.ordenes[0].titulo)
        assertFalse(p.ordenes[1].sinCorreoReal)
        assertEquals("Ana", p.ordenes[1].titulo)
        // Un servidor viejo no manda `syntheticEmail`: el dominio interno basta para no pintarlo.
        assertFalse(p.ordenes[2].correoDeRelleno)
        assertTrue(p.ordenes[2].sinCorreoReal)
        assertEquals("BT-3", p.ordenes[2].titulo)
    }

    @Test
    fun soloSeCancelaLoQueNoCobro() {
        assertTrue(puedeCancelarOrden("ADMIN", "PENDING"))
        assertTrue(puedeCancelarOrden("promoter", "FAILED"))
        assertFalse(puedeCancelarOrden("ADMIN", "COMPLETED"))
        assertFalse(puedeCancelarOrden("ADMIN", "REFUNDED"))
        assertFalse(puedeCancelarOrden("ADMIN", "CANCELLED"))
        assertFalse(puedeCancelarOrden("ADMIN", "PENDING_REFUND"))
        assertFalse(puedeCancelarOrden("TAQUILLA", "PENDING"))
        assertFalse(puedeCancelarOrden(null, "PENDING"))
        val c = confirmacionDeCancelarOrden("BT-9", "PENDING")
        assertTrue(c.peligro)
        assertTrue(c.titulo.contains("BT-9"))
        assertTrue(c.mensaje.contains("No se cobró"))
    }

    @Test
    fun correoDeInvitacionPideArrobaYDominio() {
        assertTrue(correoDeInvitacionValido("ana@x.mx"))
        assertTrue(correoDeInvitacionValido(" ana@x.mx "))
        assertFalse(correoDeInvitacionValido("ana@x"))
        assertFalse(correoDeInvitacionValido("ana x@x.mx"))
        assertFalse(correoDeInvitacionValido(""))
    }

    // ── Estado de cuenta (M5) ──

    @Test
    fun estadoDeCuentaSeLeeCompleto() {
        val e = parseEstadoDeCuenta(
            """{"eventId":"e1","eventTitle":"Show","currency":"MXN","zones":[{"zone":"VIP","channel":"ONLINE","tickets":10,"amount":15000},{"zone":"General","channel":"TAQUILLA","tickets":20,"amount":6662}],
               "rows":[{"key":"SALES","label":"Ventas de boletos","amount":18620,"count":30},{"key":"COURTESY","label":"Cortesías","amount":0,"count":2,"info":true}],
               "fees":0,"courtesies":2,"ticketsSold":30,"gross":21662,"net":15827,"reserve":{"amount":1000,"releaseAt":"2027-01-20T00:00:00.000Z"},"generatedAt":"2026-12-20T00:00:00.000Z"}""",
        )
        assertEquals("Show", e.evento)
        assertEquals(15827.0, e.neto, 0.001)
        assertEquals(21662.0, e.bruto, 0.001)
        assertEquals(30, e.boletosVendidos)
        assertEquals(2, e.cortesias)
        assertEquals(1000.0, e.reserva, 0.001)
        assertEquals(2, e.zonas.size)
        assertEquals(2, e.renglones.size)
        assertEquals(1, e.queSuman.size)
        assertEquals("SALES", e.queSuman[0].clave)
    }

    @Test
    fun estadoDeCuentaSinReservaNoSeRompe() {
        val e = parseEstadoDeCuenta("""{"eventTitle":"Show","gross":0,"net":0,"ticketsSold":0}""")
        assertEquals(0.0, e.reserva, 0.001)
        assertNull(e.reservaSeLibera)
        assertTrue(e.zonas.isEmpty())
    }

    @Test
    fun losArchivosDeEstadoDeCuentaSeNombranConLaFecha() {
        val ms = 1_766_200_000_000L
        val a = nombreArchivoEstadoDeCuenta("Función de Hoy", ms)
        assertTrue(a, a.startsWith("estado-de-cuenta-funcion-de-hoy-"))
        assertTrue(a.endsWith(".csv"))
        assertTrue(nombreArchivoAnalitica("Show", ms).startsWith("analitica-show-"))
    }

    // ── Cuerpos JSON ──

    @Test
    fun noSeMandaNadaDeMasEnElCuerpoDeLaMeta() {
        val c: JSONObject = cuerpoDeMeta(500, null)
        assertEquals(setOf("tickets", "revenue"), c.keys().asSequence().toSet())
    }

    // ── API de la ola 5: neto, canales, cancelar con apartados e invitación por correo ──

    private val hoyConNeto = """{"currentHour":15,"today":{"amount":10000,"tickets":20,"orders":8,"avgOrder":1250,
        "commission":800,"refunds":200,"net":9000,
        "byChannel":{"web":{"amount":6000,"tickets":12,"orders":4},"app":{"amount":1000,"tickets":2,"orders":1},
        "taquilla":{"amount":3000,"tickets":6,"orders":3},"other":{"amount":0,"tickets":0,"orders":0}},
        "byHour":{"amount":[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]}},"pending":{"total":0}}"""

    @Test
    fun hoyLeeElNetoYLosCanalesDelServidor() {
        val t = parseTableroHoy(hoyConNeto)
        assertEquals(9000.0, t.neto!!, 0.001)
        assertEquals(800.0, t.comision!!, 0.001)
        assertEquals(200.0, t.reembolsos!!, 0.001)
        // El que más deja, primero; el canal sin ventas no sale.
        assertEquals(listOf("web", "taquilla", "app"), t.canales.map { it.clave })
        assertEquals(listOf("Web", "Taquilla", "App"), t.canales.map { it.etiqueta })
        assertEquals(6000.0, t.canales.first().importe, 0.001)
        assertEquals(12, t.canales.first().boletos)
    }

    @Test
    fun hoyDeUnServidorViejoNoInventaNetoNiCanales() {
        val t = parseTableroHoy(hoyJson)
        assertNull(t.neto)
        assertNull(t.comision)
        assertNull(t.reembolsos)
        assertTrue(t.canales.isEmpty())
        // El tablero de respaldo tampoco.
        assertTrue(parseCanales(null).isEmpty())
    }

    @Test
    fun lasPorcionesDeCanalesSumanUnoYSinVentasNoHay() {
        val canales = parseTableroHoy(hoyConNeto).canales
        val p = porcionesDeCanales(canales)
        assertEquals(3, p.size)
        assertEquals(0.6f, p[0], 0.0001f)
        assertEquals(1.0f, p.sum(), 0.0001f)
        assertTrue(porcionesDeCanales(emptyList()).isEmpty())
        assertTrue(porcionesDeCanales(listOf(CanalDeVenta("web", "Web", 0.0, 0, 1))).isEmpty())
    }

    @Test
    fun cancelarUnaOrdenDiceCuantosLugaresLiberoElServidor() {
        assertEquals(3, parseCancelacion("""{"id":"o1","publicId":"BT-1","status":"CANCELLED","holdsReleased":3}"""))
        assertEquals(0, parseCancelacion("""{"id":"o1","status":"CANCELLED"}"""))
        assertEquals("Orden cancelada.", mensajeDeOrdenCancelada(0))
        assertEquals("Orden cancelada. Se liberó 1 lugar.", mensajeDeOrdenCancelada(1))
        assertEquals("Orden cancelada. Se liberaron 4 lugares.", mensajeDeOrdenCancelada(4))
        assertTrue(confirmacionDeCancelarOrden("BT-1", "PENDING").mensaje.contains("se liberan"))
    }

    @Test
    fun laInvitacionNoPrometeUnCorreoQueNoSalio() {
        assertTrue(parseInvitacionEnviada("""{"id":"i1","email":"a@x.mx","role":"TAQUILLA","emailed":true}"""))
        assertFalse(parseInvitacionEnviada("""{"id":"i1","email":"a@x.mx","role":"TAQUILLA","emailed":false}"""))
        // Un servidor de antes no manda `emailed`: se asume que no salió.
        assertFalse(parseInvitacionEnviada("""{"id":"i1","email":"a@x.mx","role":"TAQUILLA"}"""))
        assertFalse(parseInvitacionEnviada("no es json"))
        val enviada = mensajeDeInvitacion("ana@x.mx", "TAQUILLA", true)
        assertTrue(enviada.startsWith("Invitación enviada a ana@x.mx"))
        assertFalse(enviada.contains("avísale"))
        val guardada = mensajeDeInvitacion("ana@x.mx", "TAQUILLA", false)
        assertTrue(guardada.contains("el correo no salió"))
        assertTrue(guardada.contains("avísale tú"))
    }
}
