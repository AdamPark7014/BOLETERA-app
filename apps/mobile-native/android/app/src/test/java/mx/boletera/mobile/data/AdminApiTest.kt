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
    fun hoyLeeVentasBoletosYComparacion() {
        val h = parseHoyAdmin(executive)
        assertEquals(48250.0, h.ventasHoy, 0.001)
        assertEquals(43000.0, h.ventasAyer, 0.001)
        assertEquals(12.21, h.variacionVentas!!, 0.001)
        assertEquals(127, h.boletosHoy)
        assertEquals(0, h.boletosAyer)
        // Ayer sin boletos: el API manda null y la pantalla no inventa un porcentaje.
        assertNull(h.variacionBoletos)
        assertEquals(61, h.ordenesHoy)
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
        assertNull(h.variacionVentas)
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
        assertEquals(Riesgo.EN_RIESGO, r[0].riesgo)
        assertEquals(Riesgo.AL_CORRIENTE, r[1].riesgo)
        assertEquals(Riesgo.CRITICO, r[2].riesgo)
        assertEquals(Riesgo.VIGILAR, r[3].riesgo)
        assertEquals(0.32f, r[0].avance, 0.001f)
        assertEquals(8, r[0].diasParaEvento)
        assertEquals(1000, r[0].capacidad)
        assertEquals(320, r[0].vendidos)
    }

    @Test
    fun laAlertaPoneAlCriticoPrimeroYIgnoraLosQueVanBien() {
        val alertas = eventosEnAlerta(parseRitmo(salesPace))
        assertEquals(listOf("e3", "e1"), alertas.map { it.id })
    }

    @Test
    fun ritmoSinEventosEsListaVacia() {
        assertTrue(parseRitmo("""{"events":[]}""").isEmpty())
        assertTrue(parseRitmo("""{}""").isEmpty())
    }

    @Test
    fun ordenesLeeFilasYBoletos() {
        val raw = """
            [
              {"orderId":"o1","publicId":"RCP-8XK2","buyerName":"Ana López","buyerEmail":"ana@correo.com","total":1380,
               "eventTitle":"Rock en el Zócalo","eventStartsAt":"2026-12-20T02:00:00.000Z","channel":"WEB",
               "pickedUpAt":null,"pickedUpBy":null,
               "tickets":[{"code":"T-1","status":"SOLD","seatInfo":"GA"},{"code":"T-2","status":"USED","seatInfo":"A-3-12"}]},
              {"orderId":"o2","publicId":"RCP-77","buyerName":null,"buyerEmail":"luis@correo.com","total":690.5,
               "eventTitle":"Jazz","eventStartsAt":"2026-12-25T02:00:00.000Z","channel":"TAQUILLA",
               "pickedUpAt":"2026-12-12T18:00:00.000Z","pickedUpBy":"u1","tickets":[]}
            ]
        """.trimIndent()
        val o = parseOrdenes(raw)
        assertEquals(2, o.size)
        assertEquals("Ana López", o[0].titulo)
        assertEquals("RCP-8XK2", o[0].folio)
        assertEquals(1380.0, o[0].total, 0.001)
        assertNull(o[0].entregadaEn)
        assertEquals(2, o[0].boletos.size)
        assertEquals("Ya entró", etiquetaEstadoBoleto(o[0].boletos[1].estado))
        assertEquals("A-3-12", o[0].boletos[1].lugar)
        // Sin nombre, la fila se titula con el correo.
        assertEquals("luis@correo.com", o[1].titulo)
        assertNotNull(o[1].entregadaEn)
        assertEquals("Taquilla", etiquetaCanal(o[1].canal))
    }

    @Test
    fun ordenesSinResultadosEsListaVacia() {
        assertTrue(parseOrdenes("[]").isEmpty())
    }
}
