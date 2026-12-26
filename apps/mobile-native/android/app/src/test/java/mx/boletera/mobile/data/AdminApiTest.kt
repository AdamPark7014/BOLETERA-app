package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Formas de respuesta copiadas de metrics.service.ts, promoter-portal.service.ts y taquilla-pos.service.ts. */
class AdminApiTest {

    private val executive = """
        {
          "organizationId": "org1",
          "currency": "MXN",
          "kpis": {
            "grossRevenue": {"key":"grossRevenue","label":"Ingresos brutos","value":48250,"previousValue":43000,"delta":5250,"deltaPercent":12.21,"unit":"mxn","currency":"MXN"},
            "ticketsSold": {"key":"ticketsSold","label":"Boletos vendidos","value":127,"previousValue":0,"delta":127,"deltaPercent":null,"unit":"count"},
            "ordersCompleted": {"key":"ordersCompleted","label":"Órdenes completadas","value":61,"previousValue":55,"delta":6,"deltaPercent":10.9,"unit":"count"}
          },
          "series": [
            {"key":"revenue","label":"Ingresos","granularity":"hour","unit":"mxn","points":[
              {"bucket":"2026-12-12T09:00:00.000Z","value":12000},
              {"bucket":"2026-12-12T10:00:00.000Z","value":8000},
              {"bucket":"2026-12-12T14:00:00.000Z","value":28250}
            ]}
          ],
          "generatedAt": "2026-12-12T20:32:10.000Z"
        }
    """.trimIndent()

    @Test
    fun hoyLeeVentasBoletosYOrdenesSinUsarLaComparacionDelApi() {
        val h = parseHoyAdmin(executive)
        assertEquals(48250.0, h.ventasHoy, 0.001)
        assertEquals(127, h.boletosHoy)
        assertEquals(61, h.ordenesHoy)
        // El previousValue del API compara contra un día completo: no se usa. Las comparaciones salen de AdminApi.hoy().
        assertNull(h.ayer)
        assertNull(h.semanaPasada)
    }

    @Test
    fun laVariacionSoloCuentaContraLaMismaHoraYNoInventaPorcentajes() {
        // 14:00, hoy $1,000 y ayer a esta hora $800: +25 %.
        assertEquals(25.0, variacionDeHoy(1000.0, 800.0, 14)!!, 0.001)
        assertEquals(-50.0, variacionDeHoy(400.0, 800.0, 14)!!, 0.001)
        // Sin con qué comparar: nada de «infinito» ni de «+100 %».
        assertNull(variacionDeHoy(1000.0, 0.0, 14))
        // Hoy en $0 de madrugada: -100 % a la 1 a. m. no dice nada.
        assertNull(variacionDeHoy(0.0, 800.0, 1))
        assertNull(variacionDeHoy(0.0, 800.0, 11))
        // Pasado el mediodía sí es una señal.
        assertEquals(-100.0, variacionDeHoy(0.0, 800.0, 15)!!, 0.001)
    }

    @Test
    fun elComparativoLlevaSuNombreYSuVariacion() {
        val hoy = HoyAdmin(1000.0, 10, 5, List(24) { 0.0 }, 14)
        val c = armarComparativo("ayer", Corte(800.0, 8), hoy)
        assertEquals("ayer", c.nombre)
        assertEquals(800.0, c.ventas, 0.001)
        assertEquals(25.0, c.variacionVentas!!, 0.001)
        assertEquals(25.0, c.variacionBoletos!!, 0.001)
        assertNull(armarComparativo("ayer", Corte(0.0, 0), hoy).variacionVentas)
    }

    @Test
    fun elCorteLeeSoloElValorDelPeriodoPedido() {
        val c = parseCorte(executive)
        assertEquals(48250.0, c.ventas, 0.001)
        assertEquals(127, c.boletos)
    }

    @Test
    fun hoyPonePorHoraLoQueLlegaYLaHoraDeMexico() {
        val h = parseHoyAdmin(executive)
        assertEquals(24, h.ventasPorHora.size)
        assertEquals(12000.0, h.ventasPorHora[9], 0.001)
        assertEquals(28250.0, h.ventasPorHora[14], 0.001)
        assertEquals(0.0, h.ventasPorHora[11], 0.001)
        // 20:32 UTC = 14:32 en México (UTC-6 todo el año).
        assertEquals(14, h.horaActual)
        assertTrue(h.hayVentasEnLaGrafica)
    }

    @Test
    fun hoySinVentasNoRompe() {
        val vacio = """
            {"kpis":{
              "grossRevenue":{"value":0,"previousValue":0,"delta":0,"deltaPercent":null},
              "ticketsSold":{"value":0,"previousValue":0,"delta":0,"deltaPercent":null},
              "ordersCompleted":{"value":0,"previousValue":0,"delta":0,"deltaPercent":null}},
             "series":[{"key":"revenue","points":[]}]}
        """.trimIndent()
        val h = parseHoyAdmin(vacio, ahora = 1_800_000_000_000L)
        assertEquals(0.0, h.ventasHoy, 0.0)
        assertFalse(h.hayVentasEnLaGrafica)
    }

    private val salesPace = """
        {
          "organizationId":"org1",
          "events":[
            {"eventId":"e1","title":"Rock en el Zócalo","status":"SCHEDULED","startsAt":"2026-12-20T02:00:00.000Z","daysUntilEvent":8,
             "totalCapacity":1000,"ticketsSold":320,"occupancyPercent":32,"remainingCapacity":680,"grossRevenue":160000,
             "actualPace":0.32,"expectedPace":0.55,"paceDelta":-0.23,"riskLevel":"at_risk"},
            {"eventId":"e2","title":"Jazz de invierno","status":"SCHEDULED","startsAt":"2026-12-25T02:00:00.000Z","daysUntilEvent":13,
             "totalCapacity":500,"ticketsSold":410,"occupancyPercent":82,"remainingCapacity":90,"grossRevenue":205000,
             "actualPace":0.82,"expectedPace":0.5,"paceDelta":0.32,"riskLevel":"on_track"},
            {"eventId":"e3","title":"Teatro","status":"SCHEDULED","startsAt":"2026-12-30T02:00:00.000Z","daysUntilEvent":18,
             "totalCapacity":300,"ticketsSold":10,"occupancyPercent":3.33,"remainingCapacity":290,"grossRevenue":4000,
             "actualPace":0.0333,"expectedPace":0.6,"paceDelta":-0.5667,"riskLevel":"critical"},
            {"eventId":"e4","title":"Stand up","status":"SCHEDULED","startsAt":"2027-01-10T02:00:00.000Z","daysUntilEvent":29,
             "totalCapacity":200,"ticketsSold":60,"occupancyPercent":30,"remainingCapacity":140,"grossRevenue":24000,
             "actualPace":0.3,"expectedPace":0.4,"paceDelta":-0.1,"riskLevel":"watch"}
          ],
          "atRisk":[],"topPerformers":[],"generatedAt":"2026-12-12T20:00:00.000Z"
        }
    """.trimIndent()

    @Test
    fun ritmoLeeAvanceYRiesgo() {
        val r = parseRitmo(salesPace)
        assertEquals(4, r.size)
        assertEquals("Rock en el Zócalo", r[0].titulo)
        assertEquals(Riesgo.VIGILAR, r[0].riesgo)
        assertEquals(Riesgo.AL_CORRIENTE, r[1].riesgo)
        assertEquals(Riesgo.EN_RIESGO, r[2].riesgo)
        assertEquals(Riesgo.VIGILAR, r[3].riesgo)
        assertEquals(0.32f, r[0].avance, 0.001f)
        assertEquals(8, r[0].diasParaEvento)
        assertEquals(1000, r[0].capacidad)
        assertEquals(320, r[0].vendidos)
    }

    @Test
    fun laAlertaSoloTraeLosQueVanAtrasados() {
        val alertas = eventosEnAlerta(parseRitmo(salesPace))
        assertEquals(listOf("e3"), alertas.map { it.id })
    }

    @Test
    fun ritmoSinEventosEsListaVacia() {
        assertTrue(parseRitmo("""{"events":[]}""").isEmpty())
        assertTrue(parseRitmo("""{}""").isEmpty())
    }

    @Test
    fun elSemaforoDiceLoMismoEnPalabras() {
        assertEquals("Al corriente", Riesgo.AL_CORRIENTE.etiqueta)
        assertEquals("Vigilar", Riesgo.VIGILAR.etiqueta)
        assertEquals("Atrasado", Riesgo.EN_RIESGO.etiqueta)
    }

    @Test
    fun elRitmoUsaLosCortesDelPanel() {
        assertEquals(Riesgo.EN_RIESGO, riesgoDe(-0.30, "on_track"))
        assertEquals(Riesgo.VIGILAR, riesgoDe(-0.29, "critical"))
        assertEquals(Riesgo.VIGILAR, riesgoDe(-0.10, ""))
        assertEquals(Riesgo.AL_CORRIENTE, riesgoDe(-0.09, ""))
        // Sin la diferencia queda la palabra del servidor.
        assertEquals(Riesgo.EN_RIESGO, riesgoDe(Double.NaN, "critical"))
        assertEquals(Riesgo.VIGILAR, riesgoDe(Double.NaN, "at_risk"))
    }

    @Test
    fun losPuntosDeAtrasoSeRedondeanComoElResto() {
        val r = parseRitmo(salesPace)
        // 55 % esperado contra 32 % real: 23 puntos.
        assertEquals(23, r[0].puntosDeAtraso)
        // Va por delante: no hay atraso.
        assertEquals(0, r[1].puntosDeAtraso)
    }

    // ───── Órdenes ─────

    private val paginaOrdenes = """
        {
          "data":[
            {"id":"o1","publicId":"ORD-001","status":"COMPLETED","channel":"WEB","buyerEmail":"ana@correo.com","buyerName":"Ana López",
             "createdAt":"2026-12-12T18:30:00.000Z","event":{"id":"e1","title":"Final Regional","slug":"final"},
             "ticketCount":2,"refundCount":0,"expectedAmount":"1380.00","payment":{"status":"COMPLETED","gateway":"STRIPE"}},
            {"id":"o2","publicId":"ORD-002","status":"PENDING","channel":"TAQUILLA","buyerEmail":"luis@correo.com","buyerName":null,
             "createdAt":"2026-12-11T10:00:00.000Z","event":{"id":"e2","title":"Jazz","slug":"jazz"},
             "ticketCount":1,"refundCount":0,"expectedAmount":"690.50","payment":null}
          ],
          "nextCursor":"o2","hasMore":true,"limit":50,
          "filters":{"search":null,"status":"COMPLETED","eventId":null,"from":null,"to":null}
        }
    """.trimIndent()

    @Test
    fun laPaginaDeOrdenesLeeFilasCursorYFiltrosQueElServidorAplico() {
        val p = parsePaginaOrdenes(paginaOrdenes)
        assertEquals(2, p.ordenes.size)
        assertEquals("Ana López", p.ordenes[0].titulo)
        assertEquals("ORD-001", p.ordenes[0].folio)
        assertEquals(1380.0, p.ordenes[0].total, 0.001)
        assertEquals("Final Regional", p.ordenes[0].evento)
        assertEquals("e1", p.ordenes[0].eventoId)
        // Sin nombre, la fila se titula con el correo.
        assertEquals("luis@correo.com", p.ordenes[1].titulo)
        assertEquals("Taquilla", etiquetaCanal(p.ordenes[1].canal))
        assertEquals(690.5, p.ordenes[1].total, 0.001)
        assertTrue(p.hayMas)
        assertEquals("o2", p.siguiente)
        // El servidor dijo que filtró por estado y por nada más.
        assertEquals(setOf("estado"), p.aplicados)
    }

    @Test
    fun unServidorViejoQueNoDevuelveFiltrosDejaQueElTelefonoFiltre() {
        val sinEco = paginaOrdenes.replace(Regex("\"filters\":\\{[^}]*\\}"), "\"filters\":{}")
        val p = parsePaginaOrdenes(sinEco)
        assertTrue(p.aplicados.isEmpty())
        val soloCompletadas = aplicarFiltrosLocales(p.ordenes, FiltroOrdenes(estado = "COMPLETED"), p.aplicados)
        assertEquals(listOf("o1"), soloCompletadas.map { it.id })
        val deJazz = aplicarFiltrosLocales(p.ordenes, FiltroOrdenes(eventoId = "e2"), p.aplicados)
        assertEquals(listOf("o2"), deJazz.map { it.id })
        val porCanal = aplicarFiltrosLocales(p.ordenes, FiltroOrdenes(canal = "TAQUILLA"), p.aplicados)
        assertEquals(listOf("o2"), porCanal.map { it.id })
        // La búsqueda por texto ignora acentos y mayúsculas, y mira folio, nombre y correo.
        assertEquals(listOf("o1"), aplicarFiltrosLocales(p.ordenes, FiltroOrdenes(texto = "lopez"), p.aplicados).map { it.id })
        assertEquals(listOf("o2"), aplicarFiltrosLocales(p.ordenes, FiltroOrdenes(texto = "ORD-002"), p.aplicados).map { it.id })
        assertEquals(listOf("o2"), aplicarFiltrosLocales(p.ordenes, FiltroOrdenes(texto = "luis@"), p.aplicados).map { it.id })
    }

    @Test
    fun loQueElServidorYaFiltroNoSeVuelveAFiltrarEnElTelefono() {
        val p = parsePaginaOrdenes(paginaOrdenes)
        // «estado» está en los aplicados: no se toca la lista aunque el filtro sea distinto de lo que llegó.
        val lista = aplicarFiltrosLocales(p.ordenes, FiltroOrdenes(estado = "COMPLETED"), p.aplicados)
        assertEquals(2, lista.size)
    }

    @Test
    fun laFechaDeLaOrdenFiltraPorDiaDeMexico() {
        val p = parsePaginaOrdenes(paginaOrdenes.replace("\"status\":\"COMPLETED\",\"eventId\"", "\"x\":null,\"eventId\""))
        val medianocheMx = FormatoEquipo.parseInstante("2026-12-12T06:00:00.000Z")!!
        val deHoy = aplicarFiltrosLocales(p.ordenes, FiltroOrdenes(desdeMs = medianocheMx), emptySet())
        assertEquals(listOf("o1"), deHoy.map { it.id })
    }

    @Test
    fun laRutaDeOrdenesLlevaSoloLosFiltrosPuestos() {
        assertEquals("admin/orders?limit=50", rutaOrdenes(FiltroOrdenes(), null))
        val f = FiltroOrdenes(texto = "ana lópez", estado = "COMPLETED", canal = "WEB", eventoId = "e1", zonaId = "z9", desdeMs = 0L)
        val ruta = rutaOrdenes(f, "o2")
        assertTrue(ruta, ruta.contains("search=ana+l%C3%B3pez"))
        assertTrue(ruta.contains("status=COMPLETED"))
        assertTrue(ruta.contains("channel=WEB"))
        assertTrue(ruta.contains("eventId=e1"))
        assertTrue(ruta.contains("offerId=z9"))
        assertTrue(ruta.contains("from=1970-01-01T00%3A00%3A00.000Z"))
        assertTrue(ruta.contains("cursor=o2"))
        assertFalse(ruta.contains("to="))
        assertTrue(f.hayFiltros)
        assertFalse(FiltroOrdenes().hayFiltros)
    }

    @Test
    fun elDetalleDeLaOrdenLeePagoFechaBoletosYReembolsos() {
        val raw = """
            {"id":"o1","publicId":"ORD-001","status":"PARTIALLY_REFUNDED","channel":"WEB","paymentMethod":"CARD",
             "buyerName":"Ana López","buyerEmail":"ana@correo.com","buyerPhone":"+52 55 1234 5678",
             "createdAt":"2026-12-12T18:30:00.000Z","completedAt":"2026-12-12T18:31:00.000Z",
             "subtotal":"1200.00","fees":"180.00","discountAmount":"20.00","totalAmount":"1360.00",
             "event":{"id":"e1","title":"Final Regional","slug":"final"},
             "items":[{"quantity":2,"tickets":[
                {"code":"T-1","status":"SOLD","section":"Platino","row":"A","seatNumber":"3"},
                {"code":"T-2","status":"USED","section":null,"row":null,"seatNumber":null}]}],
             "payment":{"status":"COMPLETED"},
             "refunds":[{"status":"COMPLETED","amount":"680.00"},{"status":"PENDING","amount":"100.00"}]}
        """.trimIndent()
        val d = parseOrdenDetalle(raw)
        assertEquals("ORD-001", d.folio)
        assertEquals("Tarjeta", etiquetaMetodoPago(d.metodo))
        assertEquals("Reembolso parcial", etiquetaEstadoOrden(d.estado))
        assertEquals("+52 55 1234 5678", d.telefono)
        assertEquals(2, d.boletosComprados)
        assertEquals(2, d.boletos.size)
        assertEquals("Sección Platino · Fila A · Asiento 3", d.boletos[0].lugar)
        assertEquals("GA", d.boletos[1].lugar)
        assertEquals("Ya entró", etiquetaEstadoBoleto(d.boletos[1].estado))
        assertEquals(1360.0, d.total, 0.001)
        assertEquals(180.0, d.cargos, 0.001)
        assertEquals(20.0, d.descuento, 0.001)
        // Solo cuenta lo ya reembolsado, no la solicitud pendiente.
        assertEquals(680.0, d.reembolsado, 0.001)
    }

    @Test
    fun lasEtiquetasDeEstadoYMetodoEstanEnEspanolSencillo() {
        assertEquals("Completada", etiquetaEstadoOrden("COMPLETED"))
        assertEquals("Pendiente de pago", etiquetaEstadoOrden("PENDING"))
        assertEquals("Cobrado sin boleto, por reembolsar", etiquetaEstadoOrden("PENDING_REFUND"))
        assertEquals("Transferencia", etiquetaMetodoPago("BANK_TRANSFER"))
        assertEquals("Sin dato", etiquetaMetodoPago(null))
        assertTrue(ESTADOS_DE_ORDEN.all { etiquetaEstadoOrden(it) != "Sin estado" })
        assertTrue(CANALES_DE_ORDEN.all { etiquetaCanal(it).isNotBlank() })
    }

    /** El mismo texto y color que la web: en rojo, con la forma corta solo en el filtro. */
    @Test
    fun elCobroSinBoletoSeDiceEnteroYEnRojo() {
        assertEquals("Sin boleto", etiquetaCortaEstadoOrden("PENDING_REFUND"))
        assertEquals("Reembolsada", etiquetaCortaEstadoOrden("REFUNDED"))
        assertEquals(mx.boletera.mobile.ui.v4.V4Tono.Error, mx.boletera.mobile.ui.v4.v4TonoDeOrden("PENDING_REFUND"))
    }
}
