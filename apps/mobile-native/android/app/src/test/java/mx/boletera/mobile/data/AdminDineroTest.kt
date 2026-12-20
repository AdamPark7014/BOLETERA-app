package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * M-ADMIN-2 · reembolsos, liquidaciones y conciliación. Las formas salen de `PaymentService.listRefunds`, `createRefund`,
 * `reconciliationReport` y de lo que contestó el API local en `metrics/settlements` y `admin/reconciliation`.
 */
class AdminDineroTest {

    // ── El importe ──

    @Test
    fun `un importe se lee con coma de miles o de decimales y signo de pesos`() {
        assertEquals(1234.5, leerMonto("1,234.50")!!, 0.0001)
        assertEquals(1234.0, leerMonto("$1234")!!, 0.0001)
        assertEquals(1234.5, leerMonto("1234,5")!!, 0.0001)
        assertEquals(1234.0, leerMonto("1,234")!!, 0.0001)
        assertEquals(250.0, leerMonto(" 250 ")!!, 0.0001)
        assertNull(leerMonto(""))
        assertNull(leerMonto("abc"))
        assertNull(leerMonto("12.3.4"))
        assertNull(leerMonto("-5"))
        assertNull(leerMonto("1e3"))
    }

    @Test
    fun `lo que falta por devolver nunca es negativo`() {
        assertEquals(1140.0, restanteParaReembolsar(1440.0, 200.0, 100.0), 0.0001)
        assertEquals(0.0, restanteParaReembolsar(1440.0, 1440.0), 0.0001)
        assertEquals(0.0, restanteParaReembolsar(100.0, 150.0, 20.0), 0.0001)
        assertEquals(33.33, restanteParaReembolsar(100.0, 66.67), 0.0001)
    }

    @Test
    fun `un importe vacio o igual a lo que falta es un reembolso total`() {
        assertEquals(MontoDeReembolso.Total(1440.0), interpretarMontoDeReembolso("", 1440.0))
        assertEquals(MontoDeReembolso.Total(1440.0), interpretarMontoDeReembolso("  ", 1440.0))
        assertEquals(MontoDeReembolso.Total(1440.0), interpretarMontoDeReembolso("1440", 1440.0))
        assertEquals(MontoDeReembolso.Total(1440.0), interpretarMontoDeReembolso("$1,440.00", 1440.0))
    }

    @Test
    fun `un importe menor es parcial`() {
        assertEquals(MontoDeReembolso.Parcial(250.0), interpretarMontoDeReembolso("250", 1440.0))
        assertEquals(MontoDeReembolso.Parcial(250.5), interpretarMontoDeReembolso("250.50", 1440.0))
        assertEquals(MontoDeReembolso.Parcial(0.01), interpretarMontoDeReembolso("0.01", 1440.0))
    }

    @Test
    fun `un importe que no cabe no se manda al API`() {
        // El servidor no revisa que el importe quepa en lo cobrado: la app es el único candado.
        assertTrue(interpretarMontoDeReembolso("1440.01", 1440.0) is MontoDeReembolso.Invalido)
        assertTrue(interpretarMontoDeReembolso("99999", 1440.0) is MontoDeReembolso.Invalido)
        assertTrue(interpretarMontoDeReembolso("0", 1440.0) is MontoDeReembolso.Invalido)
        assertTrue(interpretarMontoDeReembolso("0.00", 1440.0) is MontoDeReembolso.Invalido)
        assertTrue(interpretarMontoDeReembolso("12.345", 1440.0) is MontoDeReembolso.Invalido)
        assertTrue(interpretarMontoDeReembolso("abc", 1440.0) is MontoDeReembolso.Invalido)
        assertTrue(interpretarMontoDeReembolso("-5", 1440.0) is MontoDeReembolso.Invalido)
        // Una orden ya devuelta del todo no admite ni el campo vacío.
        assertTrue(interpretarMontoDeReembolso("", 0.0) is MontoDeReembolso.Invalido)
        assertTrue(interpretarMontoDeReembolso("10", 0.0) is MontoDeReembolso.Invalido)
    }

    @Test
    fun `el mensaje de un importe pasado dice cuanto falta`() {
        val m = interpretarMontoDeReembolso("2000", 1440.0) as MontoDeReembolso.Invalido
        assertTrue(m.motivo, m.motivo.contains("1,440"))
    }

    @Test
    fun `la confirmacion fuerte pide escribir el importe`() {
        assertTrue(confirmaElMonto("1,440", 1440.0))
        assertTrue(confirmaElMonto("$1440.00", 1440.0))
        assertTrue(confirmaElMonto("1440", 1440.0))
        assertTrue(confirmaElMonto("250.5", 250.5))
        assertFalse(confirmaElMonto("1441", 1440.0))
        assertFalse(confirmaElMonto("144", 1440.0))
        assertFalse(confirmaElMonto("", 1440.0))
        assertFalse(confirmaElMonto("mil", 1440.0))
    }

    @Test
    fun `el cuerpo del reembolso manda importe solo si es parcial y deja el motivo escrito`() {
        val total = cuerpoDeReembolso(MontoDeReembolso.Total(1440.0), "EVENT_CANCELLED", "")
        assertEquals("EVENT_CANCELLED", total.getString("reason"))
        assertFalse("un reembolso total deja que el API use lo cobrado", total.has("amount"))
        assertEquals("Motivo: Evento cancelado. (App del equipo)", total.getString("notes"))

        val parcial = cuerpoDeReembolso(MontoDeReembolso.Parcial(250.5), "DUPLICATE", "  Cobro doble el sábado ")
        assertEquals(250.5, parcial.getDouble("amount"), 0.0001)
        assertEquals("Motivo: Cobro duplicado. Cobro doble el sábado (App del equipo)", parcial.getString("notes"))
    }

    @Test
    fun `un todo despues de otra devolucion manda el importe que falta para no devolver de mas`() {
        // El API toma «sin importe» como TODO lo cobrado: con 200 ya devueltos de 1,440 eso serían 200 de más.
        val faltante = cuerpoDeReembolso(MontoDeReembolso.Total(1240.0), "CUSTOMER_REQUEST", "", cobrado = 1440.0)
        assertEquals(1240.0, faltante.getDouble("amount"), 0.0001)
        // Sin devoluciones previas, lo que falta es lo cobrado y no se manda importe.
        assertFalse(cuerpoDeReembolso(MontoDeReembolso.Total(1440.0), "CUSTOMER_REQUEST", "", cobrado = 1440.0).has("amount"))
        assertFalse(cuerpoDeReembolso(MontoDeReembolso.Total(1440.0), "CUSTOMER_REQUEST", "").has("amount"))
    }

    @Test
    fun `las notas del reembolso no pasan de 500 caracteres`() {
        val largo = cuerpoDeReembolso(MontoDeReembolso.Total(10.0), "FRAUD", "x".repeat(900))
        assertEquals(500, largo.getString("notes").length)
    }

    @Test
    fun `los motivos son los del panel web`() {
        assertEquals(7, MOTIVOS_DE_REEMBOLSO.size)
        assertEquals("Solicitud del cliente", etiquetaDeMotivoDeReembolso("CUSTOMER_REQUEST"))
        assertEquals("Fraude", etiquetaDeMotivoDeReembolso("FRAUD"))
        assertEquals("OTRO", etiquetaDeMotivoDeReembolso("OTRO"))
        assertEquals("Sin motivo", etiquetaDeMotivoDeReembolso(null))
    }

    // ── Lo que contesta el API al reembolsar ──

    @Test
    fun `un reembolso cerrado y uno pendiente se explican distinto`() {
        val cerrado = parseResultadoDeReembolso("""{"refund":{"id":"r1","status":"COMPLETED","amount":"1440"},"banorte":{"success":true},"nextStep":null}""")
        assertTrue(cerrado.cerrado)
        assertEquals("Reembolso de $1,440.00 registrado y cerrado.", avisoDeReembolsoPedido(cerrado))

        val pendiente = parseResultadoDeReembolso(
            """{"refund":{"id":"r2","status":"PENDING","amount":"250.5"},"banorte":{"success":false,"error":"Sin reembolso por API"},"nextStep":"manual"}""",
        )
        assertFalse(pendiente.cerrado)
        assertEquals("r2", pendiente.id)
        assertEquals("Sin reembolso por API", pendiente.errorDePasarela)
        assertTrue(avisoDeReembolsoPedido(pendiente).contains("marcarlo como completado"))
        assertTrue(avisoDeReembolsoPedido(pendiente).contains("$250.50"))
    }

    // ── La cola ──

    private val cola = """
        {"data":[
          {"id":"r1","amount":"1440","currency":"MXN","reason":"CUSTOMER_REQUEST","status":"PENDING","notes":"Motivo: Solicitud del cliente.","requestedBy":"u1","processedBy":null,
           "requestedAt":"2026-12-19T10:00:00.000Z","processedAt":null,"pendingForHours":26.5,
           "order":{"id":"o1","publicId":"AN-ORD-WEB-001","status":"PENDING_REFUND","buyerEmail":"garza@example.com","buyerName":"Familia Garza","organizationId":"org1",
                    "expectedAmount":"1440","chargedAmount":"1440","paymentStatus":"COMPLETED","gateway":"BANORTE","gatewayReference":"BN-99",
                    "event":{"id":"e1","title":"Liga Norte — Jornada 12","slug":"liga-norte-j12"}}},
          {"id":"r2","amount":"200.00","currency":"MXN","reason":"DUPLICATE","status":"COMPLETED","notes":null,"requestedBy":"u1","processedBy":"u2",
           "requestedAt":"2026-12-10T10:00:00.000Z","processedAt":"2026-12-11T10:00:00.000Z","pendingForHours":null,
           "order":{"id":"o2","publicId":"AN-ORD-WEB-002","status":"PARTIALLY_REFUNDED","buyerEmail":"sin.nombre@example.com","buyerName":null,"organizationId":"org1",
                    "expectedAmount":"960","chargedAmount":null,"paymentStatus":null,"gateway":null,"gatewayReference":null,"event":{"id":"e2","title":"Rock","slug":"rock"}}}],
         "nextCursor":"r2","hasMore":true,"limit":2}
    """.trimIndent()

    @Test
    fun `la cola de reembolsos lee orden comprador cobro y espera`() {
        val p = parsePaginaDeReembolsos(cola)
        assertEquals(2, p.reembolsos.size)
        assertTrue(p.hayMas)
        assertEquals("r2", p.siguiente)
        val r = p.reembolsos[0]
        assertEquals(1440.0, r.importe, 0.001)
        assertTrue(r.abierto)
        assertEquals("Familia Garza", r.titulo)
        assertEquals("AN-ORD-WEB-001", r.folio)
        assertEquals("PENDING_REFUND", r.estadoDeOrden)
        assertEquals(1440.0, r.cobrado!!, 0.001)
        assertEquals("BN-99", r.referenciaDePasarela)
        assertEquals(26.5, r.horasPendiente!!, 0.001)
        assertFalse("devuelve todo lo cobrado", r.parcial)
        val c = p.reembolsos[1]
        assertFalse(c.abierto)
        assertEquals("sin.nombre@example.com", c.titulo)
        assertNull(c.cobrado)
        assertNull(c.horasPendiente)
        assertTrue("200 de 960 es parcial", c.parcial)
    }

    @Test
    fun `una cola vacia no es un error`() {
        val p = parsePaginaDeReembolsos("""{"data":[],"nextCursor":null,"hasMore":false,"limit":50}""")
        assertTrue(p.reembolsos.isEmpty())
        assertFalse(p.hayMas)
        assertNull(p.siguiente)
    }

    @Test
    fun `solo un reembolso pendiente se puede completar y solo por quien el API deja`() {
        assertTrue(puedeCompletarReembolso("ADMIN", "PENDING"))
        assertTrue(puedeCompletarReembolso("FINANCE", "PENDING"))
        assertFalse(puedeCompletarReembolso("FINANCE", "COMPLETED"))
        assertFalse(puedeCompletarReembolso("ADMIN", "DISPUTED"))
        assertFalse(puedeCompletarReembolso("MARKETING", "PENDING"))
        assertFalse(puedeCompletarReembolso(null, "PENDING"))
        assertTrue(reembolsoAbierto("DISPUTED"))
        assertFalse(reembolsoAbierto("FAILED"))
    }

    @Test
    fun `la espera se dice en horas o dias`() {
        assertNull(textoDeEspera(null))
        assertEquals("hace menos de 1 hora", textoDeEspera(0.4))
        assertEquals("hace 1 hora", textoDeEspera(1.2))
        assertEquals("hace 5 horas", textoDeEspera(5.0))
        assertEquals("hace 3 días", textoDeEspera(72.0))
    }

    // ── El detalle de una orden con reembolsos ──

    private val ordenConReembolsos = """
        {"id":"o1","publicId":"AN-ORD-WEB-001","status":"PARTIALLY_REFUNDED","channel":"WEB","paymentMethod":"CARD","buyerName":"Familia Garza","buyerEmail":"garza@example.com",
         "subtotal":"1200","fees":"120","discountAmount":"0","taxAmount":"120","totalAmount":"1440","event":{"title":"Liga Norte"},
         "items":[{"quantity":2,"tickets":[]}],"payment":{"amount":"1440","status":"COMPLETED"},
         "refunds":[{"id":"r1","status":"COMPLETED","amount":"200"},{"id":"r2","status":"PENDING","amount":"100","requestedAt":"2026-12-19T10:00:00.000Z","notes":"x"},{"id":"r3","status":"FAILED","amount":"500"}]}
    """.trimIndent()

    @Test
    fun `la orden calcula lo que falta por devolver con lo devuelto y lo que va en camino`() {
        val d = parseOrdenDetalle(ordenConReembolsos)
        assertEquals(200.0, d.reembolsado, 0.001)
        assertEquals(1440.0, d.cobrado!!, 0.001)
        assertEquals(listOf("r2"), d.reembolsosAbiertos.map { it.id })
        assertEquals(1140.0, d.porDevolver, 0.001)
    }

    @Test
    fun `una orden sin cobro registrado no se puede reembolsar y una devuelta del todo no tiene nada por devolver`() {
        // El API contesta «No payment found» si la orden no tiene Payment: no se ofrece el reembolso.
        val sinPago = parseOrdenDetalle(ordenConReembolsos.replace("\"payment\":{\"amount\":\"1440\",\"status\":\"COMPLETED\"},", ""))
        assertNull(sinPago.cobrado)
        assertEquals(0.0, sinPago.porDevolver, 0.001)
        val todo = parseOrdenDetalle(ordenConReembolsos.replace("\"amount\":\"200\"", "\"amount\":\"1340\""))
        assertEquals(0.0, todo.porDevolver, 0.001)
    }

    @Test
    fun `el motivo que se eligio se lee de las notas porque el API guarda siempre solicitud del cliente`() {
        assertEquals("Fraude", motivoDeNotas("Motivo: Fraude. (App del equipo)"))
        assertEquals("Cobro duplicado", motivoDeNotas("Motivo: Cobro duplicado. Cobro doble el sábado (App del equipo)"))
        assertNull(motivoDeNotas("Pending manual Banorte portal refund"))
        assertNull(motivoDeNotas("Motivo: Algo raro. x"))
        assertNull(motivoDeNotas(null))
        val r = parsePaginaDeReembolsos(cola).reembolsos[0].copy(notas = "Motivo: Evento cancelado. (App del equipo)", motivo = "CUSTOMER_REQUEST")
        assertEquals("Evento cancelado", r.etiquetaDeMotivo)
        assertEquals("Solicitud del cliente", r.copy(notas = null).etiquetaDeMotivo)
    }

    @Test
    fun `completar un reembolso ya cerrado por otra persona se nota`() {
        assertTrue(yaEstabaCompletado("""{"refund":{"id":"r1","status":"COMPLETED"},"alreadyCompleted":true}"""))
        assertFalse(yaEstabaCompletado("""{"refund":{"id":"r1","status":"COMPLETED"}}"""))
        assertFalse(yaEstabaCompletado(""))
        assertFalse(yaEstabaCompletado("no es json"))
    }

    // ── Liquidaciones ──

    private val liquidaciones = """
        {"organizationId":"o1","dateRange":{"from":"2026-11-20T00:00:00.000Z","to":"2026-12-20T00:00:00.000Z"},
         "summary":{"grossRevenue":5460,"refunds":200,"commission":288,"netPayable":4972,"pendingPayouts":1000,"completedPayouts":500},
         "payouts":[{"id":"p1","periodStart":"2026-12-01T00:00:00.000Z","periodEnd":"2026-12-07T00:00:00.000Z","grossRevenue":1000,"commission":120,"netAmount":880,
                     "status":"PENDING","referenceId":null,"processedAt":null},
                    {"id":"p2","periodStart":"2026-11-24T00:00:00.000Z","periodEnd":"2026-11-30T00:00:00.000Z","grossRevenue":600,"commission":72,"netAmount":528,
                     "status":"COMPLETED","referenceId":"SPEI-1","processedAt":"2026-12-02T00:00:00.000Z"}],
         "byEvent":[{"key":"e2","label":"Rock","value":900,"meta":{"sold":1000,"fees":0,"commissions":100,"refunds":0,"resaleFees":0,"net":900}},
                    {"key":"e1","label":"Liga Norte — Jornada 12","value":2112,"meta":{"sold":2400,"fees":0,"commissions":288,"refunds":0,"resaleFees":0,"net":2112}}]}
    """.trimIndent()

    @Test
    fun `las liquidaciones leen resumen eventos y pagos`() {
        val l = parseLiquidaciones(liquidaciones)
        assertEquals(4972.0, l.resumen.netoAPagar, 0.001)
        assertEquals(200.0, l.resumen.reembolsos, 0.001)
        assertEquals(1000.0, l.resumen.pagosPendientes, 0.001)
        assertEquals(listOf("Liga Norte — Jornada 12", "Rock"), l.porEvento.map { it.titulo })
        assertEquals(288.0, l.porEvento.first().comisiones, 0.001)
        assertEquals(2, l.pagos.size)
        assertEquals("Pendiente", etiquetaDeEstadoDePago(l.pagos[0].estado))
        assertEquals("SPEI-1", l.pagos[1].referencia)
        assertNull(l.pagos[0].referencia)
        assertFalse(l.vacia)
    }

    @Test
    fun `sin ventas las liquidaciones estan vacias`() {
        val l = parseLiquidaciones("""{"summary":{"grossRevenue":0,"refunds":0,"commission":0,"netPayable":0,"pendingPayouts":0,"completedPayouts":0},"payouts":[],"byEvent":[]}""")
        assertTrue(l.vacia)
        assertEquals("Pagada", etiquetaDeEstadoDePago("COMPLETED"))
        assertEquals("Fallida", etiquetaDeEstadoDePago("FAILED"))
        assertEquals("Sin estado", etiquetaDeEstadoDePago(null))
    }

    @Test
    fun `el CSV de liquidaciones lleva resumen eventos y pagos`() {
        val csv = csvDeLiquidaciones(parseLiquidaciones(liquidaciones), PeriodoReporte.TREINTA, "Arena Norte")
        val lineas = csv.trim().lines()
        assertEquals("seccion,clave,etiqueta,vendido,comisiones,reembolsos,neto", lineas.first())
        assertTrue(lineas.any { it == "resumen,total,Total del periodo,5460,288,200,4972" })
        assertTrue(lineas.any { it.startsWith("evento,e1,Liga Norte — Jornada 12,2400,288,0,2112") })
        assertTrue(lineas.any { it.startsWith("liquidacion,p2,Pagada 2026-11-24 a 2026-11-30,600,72,,528") })
    }

    // ── Conciliación ──

    private val conciliacion = """
        {"period":{"from":"2026-11-20T00:00:00.000Z","to":"2026-12-20T00:00:00.000Z"},"scope":{"organizationId":"o1","eventId":null},
         "byCurrency":[{"currency":"MXN","orders":4,"expected":"5460","settled":"5360","refunded":"0","pendingRefunds":"100","difference":"-100","net":"5360",
                        "ordersWithoutPayment":1,"mismatchedOrders":1,"balanced":false}],
         "mismatches":[{"orderId":"o9","publicId":"AN-9","status":"COMPLETED","reason":"importe liquidado ≠ total de la orden","expected":"1000","settled":"900","difference":"-100",
                        "expectedCurrency":"MXN","settledCurrency":"MXN","createdAt":"2026-12-01T00:00:00.000Z"},
                       {"orderId":"o8","publicId":"AN-8","status":"COMPLETED","reason":"orden sin Payment asociado","expected":"500","settled":null,"difference":null,
                        "expectedCurrency":"MXN","settledCurrency":null,"createdAt":"2026-12-02T00:00:00.000Z"}],
         "mismatchesTruncated":false,"ordersScanned":4,"truncated":false,"note":null,"strictSettlementMode":false}
    """.trimIndent()

    @Test
    fun `la conciliacion dice si cuadra y cuales ordenes no`() {
        val c = parseConciliacion(conciliacion)
        assertFalse(c.cuadra)
        assertEquals(4, c.ordenesRevisadas)
        assertFalse(c.incompleta)
        val m = c.monedas.single()
        assertEquals("MXN", m.moneda)
        assertEquals(-100.0, m.diferencia, 0.001)
        assertEquals(100.0, m.reembolsosPendientes, 0.001)
        assertEquals(1, m.sinPago)
        assertEquals(2, c.descuadres.size)
        assertEquals(-100.0, c.descuadres[0].diferencia!!, 0.001)
        assertNull("una orden sin pago no tiene importe liquidado", c.descuadres[1].liquidado)
        assertNull(c.descuadres[1].diferencia)
    }

    @Test
    fun `con todo cuadrado y sin descuadres la conciliacion cuadra`() {
        val raw = """{"byCurrency":[{"currency":"MXN","orders":4,"expected":"5460","settled":"5460","refunded":"0","pendingRefunds":"0","difference":"0","net":"5460",
            "ordersWithoutPayment":0,"mismatchedOrders":0,"balanced":true}],"mismatches":[],"mismatchesTruncated":false,"ordersScanned":4,"truncated":true,"note":"Se revisó una parte."}"""
        val c = parseConciliacion(raw)
        assertTrue(c.cuadra)
        assertTrue("un periodo recortado se avisa", c.incompleta)
        assertEquals("Se revisó una parte.", c.nota)
    }

    @Test
    fun `una moneda que no cuadra aunque no haya descuadres listados no cuadra`() {
        val raw = conciliacion.replace(Regex("\"mismatches\":\\[.*?\\],\"mismatchesTruncated\""), "\"mismatches\":[],\"mismatchesTruncated\"")
        assertFalse(parseConciliacion(raw).cuadra)
    }

    @Test
    fun `las revisiones automaticas llegan con su estado`() {
        val raw = """{"generatedAt":"x","scope":"organization","checks":[
            {"id":"orders_without_payment","label":"Órdenes completadas sin pago","description":"d","status":"ok","count":0,"samples":[]},
            {"id":"paid_without_tickets","label":"Pagadas sin boletos","description":"d2","status":"error","count":3,"samples":[]}],"summary":{"ok":1,"warn":0,"error":1}}"""
        val r = parseRevisionesDeConciliacion(raw)
        assertEquals(listOf("ok", "error"), r.map { it.estado })
        assertEquals(3, r[1].cantidad)
        assertTrue(parseRevisionesDeConciliacion("""{"checks":[]}""").isEmpty())
    }

    @Test
    fun `el CSV de conciliacion lleva monedas descuadres y revisiones`() {
        val c = parseConciliacion(conciliacion).copy(revisiones = listOf(RevisionDeConciliacion("x", "Pagadas sin boletos", "d", "error", 3)))
        val csv = csvDeConciliacion(c, PeriodoReporte.SIETE, null)
        val lineas = csv.trim().lines()
        assertTrue(lineas.any { it.startsWith("moneda,MXN,No cuadra,4,5460,5360,0,-100") })
        assertTrue(lineas.any { it.startsWith("descuadre,AN-9,importe liquidado ≠ total de la orden") })
        assertTrue(lineas.any { it.startsWith("revision,x,Pagadas sin boletos: error,3") })
        assertFalse("sin organización no se escribe la fila", lineas.any { it.startsWith("organizacion") })
    }

    @Test
    fun `el nombre del archivo lleva el periodo y la fecha`() {
        val ahora = FormatoEquipo.parseInstante("2026-12-20T16:30:00.000Z")!!
        assertEquals("liquidaciones-30-dias-2026-12-20.csv", nombreDeArchivoDeReporte("liquidaciones", PeriodoReporte.TREINTA, ahora))
        assertEquals("reporte-ventas-hoy-2026-12-20.csv", nombreDeArchivoDeReporte("reporte-ventas", PeriodoReporte.HOY, ahora))
        assertEquals("conciliacion-7-dias-2026-12-20.csv", nombreDeArchivoDeReporte("conciliacion", PeriodoReporte.SIETE, ahora))
    }
}
