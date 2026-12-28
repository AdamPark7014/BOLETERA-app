package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * M-ADMIN-2 · reportes. Las formas de respuesta están copiadas de lo que contestó el API local (`metrics/executive`,
 * `metrics/events/:id/analytics`, `metrics/inventory`, `metrics/campaigns`, `platform/super/overview`).
 */
class AdminReportesTest {

    // ── Quién ve qué ──

    @Test
    fun `cada pantalla nueva solo la ven los roles que el API acepta`() {
        val reportes = listOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER", "FINANCE", "MARKETING", "AUDITOR")
        reportes.forEach { assertTrue(it, puedeVerReportes(it)) }
        listOf("SUPPORT", "PROMOTER", "CUSTOMER", "TAQUILLA", null, "").forEach { assertFalse(it.toString(), puedeVerReportes(it)) }

        assertTrue(puedeVerLiquidaciones("FINANCE"))
        assertTrue(puedeVerLiquidaciones("AUDITOR"))
        assertFalse(puedeVerLiquidaciones("MARKETING"))
        assertFalse(puedeVerLiquidaciones("VENUE_MANAGER"))

        assertTrue(puedeVerConciliacion("ADMIN"))
        assertFalse(puedeVerConciliacion("FINANCE"))

        assertTrue(puedeVerReembolsos("FINANCE"))
        assertFalse(puedeVerReembolsos("VENUE_MANAGER"))

        // Adam, 25-12: el gerente de recinto no ve órdenes ni datos de compradores.
        assertFalse(puedeVerOrdenes("VENUE_MANAGER"))
        // Desde el 20-12 el API abre la lista y el detalle de órdenes a Finanzas (para reembolsar); el directorio de compradores no.
        assertTrue(puedeVerOrdenes("FINANCE"))
        assertFalse(puedeVerCompradores("FINANCE"))
        assertFalse(puedeVerCompradores("VENUE_MANAGER"))
        listOf("MARKETING", "AUDITOR", "SUPPORT", "PROMOTER", null).forEach { assertFalse(it.toString(), puedeVerOrdenes(it)) }

        assertTrue(puedeVerCalendario("ADMIN"))
        assertFalse(puedeVerCalendario("VENUE_MANAGER"))

        assertTrue(puedeElegirOrganizacion("SUPER_ADMIN"))
        assertFalse(puedeElegirOrganizacion("ADMIN"))
        assertTrue(puedeElegirOrganizacion("super_admin"))
    }

    @Test
    fun `las pestanas del Admin son las que el rol puede abrir`() {
        val todas = listOf(PestanaAdmin.HOY, PestanaAdmin.EVENTOS, PestanaAdmin.ORDENES, PestanaAdmin.REPORTES, PestanaAdmin.PERFIL)
        assertEquals(todas, pestanasDeAdmin("ADMIN"))
        assertEquals(todas, pestanasDeAdmin("SUPER_ADMIN"))
        assertEquals(listOf(PestanaAdmin.HOY, PestanaAdmin.EVENTOS, PestanaAdmin.REPORTES, PestanaAdmin.PERFIL), pestanasDeAdmin("VENUE_MANAGER"))
        // Quien administra y además vende o escanea elige perfil al entrar; una sola vez. Los demás entran directo a lo suyo.
        assertTrue(debeElegirPerfil("ADMIN", null) && debeElegirPerfil("VENUE_MANAGER", null))
        assertFalse(debeElegirPerfil("ADMIN", Perfil.TAQUILLA))
        listOf("FINANCE", "PROMOTER", "BOX_OFFICE", "SCANNER", "CUSTOMER", null).forEach { assertFalse("$it", debeElegirPerfil(it, null)) }
        // Finanzas: la lista de órdenes y la cola de reembolsos dentro de la pestaña Órdenes.
        assertEquals(listOf(PestanaAdmin.HOY, PestanaAdmin.ORDENES, PestanaAdmin.REPORTES, PestanaAdmin.PERFIL), pestanasDeAdmin("FINANCE"))
        assertEquals(listOf(PestanaAdmin.HOY, PestanaAdmin.REPORTES, PestanaAdmin.PERFIL), pestanasDeAdmin("MARKETING"))
        assertEquals(listOf(PestanaAdmin.HOY, PestanaAdmin.REPORTES, PestanaAdmin.PERFIL), pestanasDeAdmin("AUDITOR"))
        // Soporte no entra a metrics ni a las órdenes del Admin: solo le queda su Perfil.
        assertEquals(listOf(PestanaAdmin.PERFIL), pestanasDeAdmin("SUPPORT"))
        // Una sesión vieja sin rol conserva lo de antes y el API decide.
        assertEquals(listOf(PestanaAdmin.HOY, PestanaAdmin.EVENTOS, PestanaAdmin.ORDENES, PestanaAdmin.PERFIL), pestanasDeAdmin(null))
    }

    @Test
    fun `las secciones de Ordenes dependen del rol`() {
        assertEquals(
            listOf(SeccionDeOrdenes.ORDENES, SeccionDeOrdenes.REEMBOLSOS, SeccionDeOrdenes.COMPRADORES),
            seccionesDeOrdenes("ADMIN"),
        )
        assertTrue(seccionesDeOrdenes("VENUE_MANAGER").isEmpty())
        assertEquals(listOf(SeccionDeOrdenes.ORDENES, SeccionDeOrdenes.REEMBOLSOS), seccionesDeOrdenes("FINANCE"))
        assertTrue(seccionesDeOrdenes("MARKETING").isEmpty())
        assertEquals(listOf(SeccionDeOrdenes.ORDENES), seccionesDeOrdenes(null))
    }

    // ── Periodo ──

    // 20-dic-2026 10:30 a. m. en México (UTC−6; México ya no cambia de horario).
    private val ahora = FormatoEquipo.parseInstante("2026-12-20T16:30:00.000Z")!!

    @Test
    fun `el rango arranca a las cero horas de Mexico del primer dia`() {
        assertEquals("2026-12-20T06:00:00.000Z" to "2026-12-20T16:30:00.000Z", rangoDelPeriodo(PeriodoReporte.HOY, ahora))
        assertEquals("2026-12-14T06:00:00.000Z", rangoDelPeriodo(PeriodoReporte.SIETE, ahora).first)
        assertEquals("2026-11-21T06:00:00.000Z", rangoDelPeriodo(PeriodoReporte.TREINTA, ahora).first)
    }

    @Test
    fun `los dias del periodo son uno por dia y terminan hoy`() {
        assertEquals(listOf("2026-12-20"), diasDelPeriodo(PeriodoReporte.HOY, ahora))
        val siete = diasDelPeriodo(PeriodoReporte.SIETE, ahora)
        assertEquals(7, siete.size)
        assertEquals("2026-12-14", siete.first())
        assertEquals("2026-12-20", siete.last())
        assertEquals(30, diasDelPeriodo(PeriodoReporte.TREINTA, ahora).size)
    }

    @Test
    fun `una fecha se escribe corta y lo que no es fecha queda igual`() {
        assertEquals("7 dic", etiquetaDeDia("2026-12-07"))
        assertEquals("21 ene", etiquetaDeDia("2027-01-21T00:00:00Z"))
        assertEquals("hoy", etiquetaDeDia("hoy"))
        assertEquals("2026-13-01", etiquetaDeDia("2026-13-01"))
    }

    @Test
    fun `la consulta lleva solo lo que hay y va codificada`() {
        assertEquals("", consultaDeReporte(null, null))
        assertEquals("?from=2026-12-14T06%3A00%3A00.000Z&to=2026-12-20T16%3A30%3A00.000Z", consultaDeReporte("2026-12-14T06:00:00.000Z", "2026-12-20T16:30:00.000Z"))
        assertEquals("?organizationId=org1&eventId=e+1", consultaDeReporte(null, null, "org1", "e 1"))
        assertEquals("", consultaDeReporte("", " ", "", null))
    }

    // ── Ventas de la organización ──

    private val ejecutivo = """
        {"organizationId":"o1","dateRange":{"from":"2026-11-20T00:00:00.000Z","to":"2026-12-20T00:00:00.000Z"},
         "comparisonRange":{"from":"2026-10-21T00:00:00.000Z","to":"2026-11-20T00:00:00.000Z"},"currency":"MXN","timezone":"America/Mexico_City",
         "kpis":{
          "grossRevenue":{"key":"grossRevenue","label":"Ingresos brutos","value":5460,"previousValue":0,"delta":5460,"deltaPercent":null,"unit":"mxn","currency":"MXN"},
          "netRevenue":{"key":"netRevenue","label":"Ingresos netos","value":5460,"previousValue":0,"delta":5460,"deltaPercent":null,"unit":"mxn","currency":"MXN"},
          "ticketsSold":{"key":"ticketsSold","label":"Boletos","value":4,"previousValue":2,"delta":2,"deltaPercent":100,"unit":"count"},
          "averageTicketPrice":{"key":"averageTicketPrice","label":"Boleto promedio","value":1365,"previousValue":0,"delta":1365,"deltaPercent":null,"unit":"mxn"},
          "conversionRate":{"key":"conversionRate","label":"Conversión","value":0,"previousValue":0,"delta":0,"deltaPercent":null,"unit":"percent"},
          "ordersCompleted":{"key":"ordersCompleted","label":"Órdenes","value":4,"previousValue":0,"delta":4,"deltaPercent":null,"unit":"count"}},
         "revenueByChannel":{"dimension":"channel","label":"Canal","total":5460,"rows":[
           {"key":"WEB","label":"WEB","value":1440,"percentOfTotal":26.37},{"key":"TAQUILLA","label":"TAQUILLA","value":960,"percentOfTotal":17.58},
           {"key":"PROMOTER","label":"PROMOTER","value":1760,"percentOfTotal":32.23},{"key":"AFFILIATE","label":"AFFILIATE","value":1300,"percentOfTotal":23.81}]},
         "projection":{"projectedGrossRevenue":5460,"projectedTicketsSold":4,"method":"linear","daysElapsed":30,"daysInPeriod":30},
         "series":[{"key":"revenue","label":"Ingresos","granularity":"day","unit":"mxn","points":[
           {"bucket":"2026-12-07","value":1300},{"bucket":"2026-12-08","value":1760},{"bucket":"2026-12-09","value":960},{"bucket":"2026-12-10","value":1440}]}],
         "generatedAt":"2026-12-20T10:56:29.000Z"}
    """.trimIndent()

    @Test
    fun `el reporte de ventas lee cifras canales dias y proyeccion`() {
        val r = parseReporteDeVentas(ejecutivo)
        assertEquals("MXN", r.moneda)
        assertEquals(5460.0, r.kpi("grossRevenue")!!.valor, 0.001)
        assertNull("sin periodo anterior no hay porcentaje", r.kpi("grossRevenue")!!.variacionPct)
        assertEquals(100.0, r.kpi("ticketsSold")!!.variacionPct!!, 0.001)
        assertEquals("Boletos vendidos", r.kpi("ticketsSold")!!.etiqueta)
        assertTrue(r.hayVentas)
        assertEquals(listOf("Promotor", "Web", "Afiliado", "Taquilla"), r.porCanal.map { it.etiqueta })
        assertEquals(32.23, r.porCanal.first().porcentaje, 0.001)
        assertEquals(4, r.porDia.size)
        assertEquals(1760.0, r.porDia[1].valor, 0.001)
        assertEquals(5460.0, r.proyeccionIngresos!!, 0.001)
        assertEquals(4, r.proyeccionBoletos)
    }

    @Test
    fun `un periodo sin ventas no se presenta como si las hubiera`() {
        val vacio = """{"currency":"MXN","kpis":{"grossRevenue":{"value":0,"previousValue":0,"deltaPercent":null,"unit":"mxn"},
            "ordersCompleted":{"value":0,"previousValue":0,"unit":"count"}},"revenueByChannel":{"rows":[]},"series":[]}"""
        val r = parseReporteDeVentas(vacio)
        assertFalse(r.hayVentas)
        assertTrue(r.porCanal.isEmpty())
        assertTrue(r.porDia.isEmpty())
        assertNull(r.proyeccionIngresos)
    }

    @Test
    fun `los dias sin ventas se rellenan con cero`() {
        val puntos = listOf(PuntoDeSerie("2026-12-07", 1300.0), PuntoDeSerie("2026-12-09", 960.0))
        val dias = listOf("2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10")
        val r = rellenarDias(puntos, dias)
        assertEquals(dias, r.map { it.cubeta })
        assertEquals(listOf(0.0, 1300.0, 0.0, 960.0, 0.0), r.map { it.valor })
        // Sin días de referencia no se inventa nada.
        assertEquals(puntos, rellenarDias(puntos, emptyList()))
    }

    // ── Analítica de un evento ──

    private val analitica = """
        {"eventId":"e1","title":"Festival Urbano GA","range":{"from":"2026-11-20T00:00:00.000Z","to":"2026-12-20T00:00:00.000Z"},
         "series":{"minute":[],"hour":[],"day":[{"bucket":"2026-12-07","revenue":1300,"tickets":2}]},
         "funnel":{"visits":0,"holds":0,"orders":1,"paid":1},
         "goal":{"ticketsTarget":null,"revenueTarget":null,"ticketsSold":2,"revenue":1300,"ticketsProgress":0,"revenueProgress":0},
         "byChannel":[{"key":"AFFILIATE","label":"Enlace","orders":1,"tickets":2,"revenue":1300}],
         "byPaymentMethod":[{"key":"CARD","label":"Tarjeta","orders":1,"tickets":2,"revenue":1300}],
         "byZone":[{"key":"vip","label":"VIP","orders":1,"tickets":2,"revenue":1300}]}
    """.trimIndent()

    @Test
    fun `la analitica de un evento trae dia embudo canal pago y zona`() {
        val a = parseAnaliticaDeEvento(analitica)
        assertEquals("Festival Urbano GA", a.titulo)
        assertEquals(1300.0, a.ingresos, 0.001)
        assertEquals(2, a.boletos)
        assertTrue(a.hayVentas)
        assertEquals(EmbudoDeVenta(0, 0, 1, 1), a.embudo)
        assertEquals("Enlace", a.porCanal.single().etiqueta)
        assertEquals(100.0, a.porCanal.single().porcentaje, 0.001)
        assertEquals("Tarjeta", a.porMetodo.single().etiqueta)
        assertEquals("VIP", a.porZona.single().etiqueta)
        assertEquals(2, a.porDia.single().boletos)
        // Una meta en null no es una meta de cero.
        assertNull(a.metaBoletos)
        assertNull(a.metaIngresos)
    }

    @Test
    fun `una meta con valor se conserva`() {
        val conMeta = analitica.replace("\"ticketsTarget\":null,\"revenueTarget\":null", "\"ticketsTarget\":500,\"revenueTarget\":250000.5")
        val a = parseAnaliticaDeEvento(conMeta)
        assertEquals(500, a.metaBoletos)
        assertEquals(250000.5, a.metaIngresos!!, 0.001)
    }

    // ── Ocupación por zona ──

    private val inventario = """
        {"organizationId":"o1","summary":{"totalCapacity":2000},"byZone":[
         {"eventId":"e1","eventTitle":"A","offerId":"f1","zone":"vip","tierName":"VIP","totalQuantity":200,"remainingQuantity":120,"soldQuantity":70,"holdQuantity":10},
         {"eventId":"e1","eventTitle":"A","offerId":"f2","zone":"ga","tierName":"General","totalQuantity":1000,"remainingQuantity":0,"soldQuantity":1000,"holdQuantity":0},
         {"eventId":"e2","eventTitle":"B","offerId":"f3","zone":"ga","tierName":"General","totalQuantity":800,"remainingQuantity":800,"soldQuantity":0,"holdQuantity":0}]}
    """.trimIndent()

    @Test
    fun `la ocupacion se filtra por evento y calcula el porcentaje vendido`() {
        val z = parseOcupacionDeZonas(inventario, "e1")
        assertEquals(listOf("VIP", "General"), z.map { it.zona })
        assertEquals(35.0, z[0].ocupacionPct, 0.001)
        assertEquals(10, z[0].apartados)
        assertEquals(100.0, z[1].ocupacionPct, 0.001)
        assertEquals(3, parseOcupacionDeZonas(inventario).size)
        assertEquals(0.0, OcupacionDeZona("x", "Z", 0, 0, 0, 0).ocupacionPct, 0.0)
    }

    // ── Cupones y organizaciones ──

    @Test
    fun `los cupones salen de mayor a menor ingreso y un limite en cero es sin limite`() {
        val raw = """{"promotions":[
            {"promotionId":"p1","code":"VERANO","name":"Verano","usageCount":3,"usageLimit":100,"ordersAttributed":3,"revenueAttributed":900,"discountGiven":100},
            {"promotionId":"p2","code":"AMIGOS","name":"Amigos","usageCount":5,"usageLimit":null,"ordersAttributed":5,"revenueAttributed":2500.5,"discountGiven":250},
            {"promotionId":"p3","code":"LIBRE","name":"Libre","usageCount":0,"usageLimit":0,"ordersAttributed":0,"revenueAttributed":0,"discountGiven":0}],"funnel":{}}"""
        val c = parseCuponesDeReporte(raw)
        assertEquals(listOf("AMIGOS", "VERANO", "LIBRE"), c.map { it.codigo })
        assertNull(c[0].limite)
        assertEquals(100, c[1].limite)
        assertNull("un límite de 0 no es un límite", c[2].limite)
        assertEquals(250.0, c[0].descuento, 0.001)
    }

    @Test
    fun `las organizaciones salen en orden alfabetico`() {
        val raw = """{"totals":{"organizations":3},"organizations":[
            {"id":"o3","name":"Teatro Capital","events":8},{"id":"o1","name":"arena Norte","events":8},{"id":"o2","name":"Estadio Sur","events":0},{"name":"sin id"}]}"""
        val o = parseOrganizaciones(raw)
        assertEquals(listOf("arena Norte", "Estadio Sur", "Teatro Capital"), o.map { it.nombre })
        assertEquals("o1", o.first().id)
        assertTrue(parseOrganizaciones("""{"totals":{}}""").isEmpty())
    }

    // ── CSV ──

    @Test
    fun `una celda de CSV se protege de comas comillas y formulas`() {
        assertEquals("Hola", celdaCsv("Hola"))
        assertEquals("\"Rock, vol. 2\"", celdaCsv("Rock, vol. 2"))
        assertEquals("\"Dijo \"\"hola\"\"\"", celdaCsv("Dijo \"hola\""))
        assertEquals("'=SUMA(A1)", celdaCsv("=SUMA(A1)"))
        assertEquals("'+52 55", celdaCsv("+52 55"))
        assertEquals("'@usuario", celdaCsv("@usuario"))
        // Un número negativo es un número, no una fórmula.
        assertEquals("-5", celdaCsv("-5"))
    }

    @Test
    fun `una fila de CSV escribe numeros sin notacion cientifica`() {
        assertEquals("a,1440,12.50,,x", filaCsv("a", 1440.0, 12.5, null, "x"))
        assertEquals("1234567890", filaCsv(1234567890.0))
    }

    @Test
    fun `el CSV del reporte lleva cifras dias canales eventos y cupones`() {
        val r = parseReporteDeVentas(ejecutivo)
        val evento = RitmoEvento("e1", "Festival, Urbano", "SCHEDULED", null, 7, 8000, 120, 1.5, 1300.0, 0.015, 0.1, Riesgo.EN_RIESGO)
        val csv = csvDeReporteDeVentas(
            PeriodoReporte.TREINTA,
            "Arena Norte",
            r,
            r.porDia,
            listOf(evento),
            listOf(CuponDeReporte("VERANO", "Verano", 3, 100, 3, 900.0, 100.0)),
        )
        val lineas = csv.trim().lines()
        assertEquals("seccion,clave,etiqueta,valor,anterior,variacion_pct", lineas.first())
        assertTrue(lineas.any { it.startsWith("periodo,treinta,30 días") })
        assertTrue(lineas.any { it == "organizacion,,Arena Norte,,," })
        assertTrue(lineas.any { it.startsWith("cifra,grossRevenue,Ventas brutas,5460,0") })
        assertEquals(4, lineas.count { it.startsWith("dia,") })
        assertTrue(lineas.any { it.startsWith("canal,PROMOTER,Promotor,1760") })
        assertTrue("el título con coma va entre comillas", lineas.any { it.startsWith("evento,e1,\"Festival, Urbano\",1300,120,1.5") })
        assertTrue(lineas.any { it.startsWith("cupon,VERANO,Verano,900,3,100") })
        assertTrue(csv.endsWith("\n"))
    }

    @Test
    fun `el CSV de analitica local cubre embudo canal pago zona y dia`() {
        val csv = csvDeAnaliticaLocal(parseAnaliticaDeEvento(analitica))
        assertTrue(csv.contains("embudo,pagadas,Pagadas"))
        assertTrue(csv.contains("canal,AFFILIATE,Enlace,1,2,1300"))
        assertTrue(csv.contains("pago,CARD,Tarjeta,1,2,1300"))
        assertTrue(csv.contains("zona,vip,VIP,1,2,1300"))
        assertTrue(csv.contains("dia,2026-12-07,7 dic,,2,1300"))
        assertNotNull(csv)
    }
}
