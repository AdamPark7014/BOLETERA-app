package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

/** Formas de respuesta copiadas de promoter-portal.service.ts y reglas comunes del equipo. */
class PromotorApiTest {

    private val eventos = """
        [
          {"id":"e1","title":"Rock en el Zócalo","image":null,"status":"SCHEDULED","startsAt":"2026-12-20T02:00:00.000Z",
           "venue":{"name":"Zócalo","city":"CDMX"},"capacity":1000,"sold":320},
          {"id":"e2","title":"Jazz","image":"x.jpg","status":"COMPLETED","startsAt":"2026-11-01T02:00:00.000Z",
           "venue":null,"capacity":0,"sold":0},
          {"id":"e3","title":"Hoy a las ocho","image":null,"status":"LIVE","startsAt":"2026-12-12T02:00:00.000Z",
           "venue":{"name":"Foro","city":null},"capacity":200,"sold":200}
        ]
    """.trimIndent()

    @Test
    fun eventosLeeAforoYSede() {
        val l = parseEventos(eventos)
        assertEquals(3, l.size)
        assertEquals("Zócalo · CDMX", l[0].lugar)
        assertEquals(32, l[0].porcentaje)
        assertEquals(0.32f, l[0].avance, 0.001f)
        // Sin sede ni aforo no truena ni divide entre cero.
        assertEquals("", l[1].lugar)
        assertEquals(0, l[1].porcentaje)
        assertEquals(0f, l[1].avance, 0f)
        assertTrue(l[1].terminado)
        assertEquals("Foro", l[2].lugar)
        assertEquals(1f, l[2].avance, 0f)
    }

    @Test
    fun separaProximosDePasados() {
        // 12-dic-2026 20:00 UTC.
        val ahora = FormatoEquipo.parseInstante("2026-12-12T20:00:00.000Z")!!
        val (proximos, pasados) = separarProximos(parseEventos(eventos), ahora)
        // «Hoy a las ocho» empezó a las 20:00 de México del día 11 (02:00 UTC del 12): ya pasó hace más de 6 h.
        assertEquals(listOf("e1"), proximos.map { it.id })
        assertEquals(listOf("e3", "e2"), pasados.map { it.id })
    }

    private val resumenPromotor = """
        {
          "event":{"id":"e1","title":"Rock en el Zócalo","slug":"rock-en-el-zocalo","image":null,"status":"SCHEDULED",
                   "startsAt":"2026-12-20T02:00:00.000Z","venue":{"name":"Zócalo","city":"CDMX"}},
          "totals":{"capacity":1000,"sold":320,"held":15,"available":665,"orders":140,"ticketRevenue":160000.5,
                    "soldValue":170000,"checkedIn":80,"checkedInLastHour":12},
          "zones":[
            {"offerId":"z1","name":"General","price":500,"capacity":800,"sold":300,"held":10,"available":490,"revenue":150000,"soldValue":150000},
            {"offerId":"z2","name":"VIP","price":1500,"capacity":200,"sold":20,"held":5,"available":175,"revenue":10000.5,"soldValue":30000}
          ],
          "daily":[
            {"day":"2026-12-10","orders":50,"tickets":120,"revenue":60000},
            {"day":"2026-12-11","orders":90,"tickets":200,"revenue":100000.5}
          ]
        }
    """.trimIndent()

    @Test
    fun resumenDelPromotorNoTraeBloqueInterno() {
        val r = parseResumen(resumenPromotor)
        assertEquals("rock-en-el-zocalo", r.slug)
        assertEquals("Zócalo · CDMX", r.lugar)
        assertEquals(1000, r.totales.capacidad)
        assertEquals(320, r.totales.vendidos)
        assertEquals(32, r.totales.porcentajeVendido)
        assertEquals(160000.5, r.totales.ingresoBoletos, 0.001)
        assertEquals(80, r.totales.adentro)
        assertEquals(12, r.totales.adentroUltimaHora)
        assertEquals(2, r.zonas.size)
        assertEquals("VIP", r.zonas[1].nombre)
        assertEquals(0.1f, r.zonas[1].avance, 0.001f)
        assertEquals(2, r.dias.size)
        assertEquals(200, r.dias[1].boletos)
        assertNull(r.interno)
    }

    @Test
    fun resumenDelEquipoTraeLoCobradoCargosYComision() {
        val conInterno = resumenPromotor.trimEnd().removeSuffix("}") + """
            ,"internal":{"collected":185000,"serviceFees":15000,"commission":8000,"tax":1000,"discounts":500,
                         "ticketRevenue":160000.5,"ourMargin":23000,"promoterNet":152000.5}}
        """.trimIndent()
        val r = parseResumen(conInterno)
        val i = r.interno
        assertNotNull(i)
        assertEquals(185000.0, i!!.cobrado, 0.001)
        assertEquals(15000.0, i.cargosPorServicio, 0.001)
        assertEquals(8000.0, i.comision, 0.001)
        assertEquals(23000.0, i.margenNuestro, 0.001)
        assertEquals(152000.5, i.netoPromotor, 0.001)
    }

    @Test
    fun resumenSinZonasNiDiasNoRompe() {
        val minimo = """
            {"event":{"id":"e9","title":"Nuevo","slug":"nuevo","status":"DRAFT","startsAt":"2027-01-01T00:00:00.000Z","venue":null},
             "totals":{"capacity":0,"sold":0,"held":0,"available":0,"orders":0,"ticketRevenue":0,"soldValue":0,"checkedIn":0,"checkedInLastHour":0},
             "zones":[],"daily":[]}
        """.trimIndent()
        val r = parseResumen(minimo)
        assertTrue(r.zonas.isEmpty())
        assertTrue(r.dias.isEmpty())
        assertEquals(0, r.totales.porcentajeVendido)
        assertEquals("Borrador", etiquetaEstadoEvento(r.estado))
    }

    @Test
    fun nombreDelArchivoDeVentasEsSeguroYLleva_ElDiaDeMexico() {
        // 13-dic-2026 03:30 UTC = 12-dic 21:30 en México.
        val ahora = FormatoEquipo.parseInstante("2026-12-13T03:30:00.000Z")!!
        assertEquals("ventas-rock-en-el-zocalo-2026-12-12.csv", nombreArchivoVentas("rock-en-el-zocalo", ahora))
        assertEquals("ventas-evento-2026-12-12.csv", nombreArchivoVentas(null, ahora))
        assertEquals("ventas-a-b-2026-12-12.csv", nombreArchivoVentas("../A/B?", ahora))
    }

    // ── Errores y formato ──

    @Test
    fun cuatrocientosTresEsSinPermisoYCuatrocientosUnoSinSesion() {
        assertEquals(ErrorEquipo.SinPermiso, clasificarError(ApiException(403, "Forbidden resource")))
        assertEquals("Tu cuenta no tiene permiso para esto", ErrorEquipo.SinPermiso.mensaje)
        assertEquals(ErrorEquipo.SinSesion, clasificarError(ApiException(401, "x")))
    }

    @Test
    fun laFaltaDeRedEsSinSenalYElRestoLleva_ElMensajeDelApi() {
        assertEquals(ErrorEquipo.SinSenal, clasificarError(IOException("timeout")))
        assertEquals(ErrorEquipo.SinSenal, clasificarError(java.net.UnknownHostException("x")))
        val otro = clasificarError(ApiException(500, "El servidor no responde. Inténtalo en un momento."))
        assertTrue(otro is ErrorEquipo.Otro)
        assertEquals("El servidor no responde. Inténtalo en un momento.", otro.mensaje)
        val sinOrg = clasificarError(ApiException(400, "organizationId is required"))
        assertEquals("Tu cuenta no tiene una organización asignada.", sinOrg.mensaje)
    }

    @Test
    fun dineroEnPesosMexicanos() {
        assertEquals("$48,250", FormatoEquipo.pesos(48250.0))
        assertEquals("$1,234.50", FormatoEquipo.pesos(1234.5, 2))
        assertEquals("$0", FormatoEquipo.pesos(0.0))
        assertEquals("1,234", FormatoEquipo.entero(1234))
    }

    @Test
    fun porcentajesYVariacion() {
        assertEquals(32, FormatoEquipo.porcentaje(320, 1000))
        assertEquals(0, FormatoEquipo.porcentaje(5, 0))
        assertEquals("▲ 12 %", FormatoEquipo.variacion(12.21))
        assertEquals("▼ 8 %", FormatoEquipo.variacion(-7.9))
        assertNull(FormatoEquipo.variacion(null))
        assertEquals("1 boleto", FormatoEquipo.boletos(1))
        assertEquals("1,200 boletos", FormatoEquipo.boletos(1200))
    }

    @Test
    fun fechasEnHoraDeMexico() {
        // 20-dic-2026 02:00 UTC = 19-dic 20:00 en México (sábado).
        assertEquals("sáb 19 dic · 20:00", FormatoEquipo.fechaEvento("2026-12-20T02:00:00.000Z"))
        assertEquals("", FormatoEquipo.fechaEvento(null))
        assertEquals("", FormatoEquipo.fechaEvento("no es fecha"))
        assertEquals("19" to "DIC", FormatoEquipo.diaYMes("2026-12-20T02:00:00.000Z"))
        assertEquals("sáb 12 dic", FormatoEquipo.diaCorto("2026-12-12"))
        assertEquals("hoy", FormatoEquipo.cuandoEmpieza(0))
        assertEquals("mañana", FormatoEquipo.cuandoEmpieza(1))
        assertEquals("en 8 días", FormatoEquipo.cuandoEmpieza(8))
    }

    @Test
    fun hoyEmpiezaALasCeroHorasDeMexico() {
        // 12-dic-2026 20:32 UTC = 14:32 en México: el día arrancó a las 06:00 UTC.
        val ahora = FormatoEquipo.parseInstante("2026-12-12T20:32:00.000Z")!!
        assertEquals("2026-12-12T06:00:00.000Z", FormatoEquipo.inicioDelDiaMx(ahora))
        // 13-dic 03:30 UTC sigue siendo el 12 en México.
        val tarde = FormatoEquipo.parseInstante("2026-12-13T03:30:00.000Z")!!
        assertEquals("2026-12-12T06:00:00.000Z", FormatoEquipo.inicioDelDiaMx(tarde))
        assertEquals(21, FormatoEquipo.horaDelDiaMx(tarde))
        assertFalse(FormatoEquipo.horaMx(ahora).isBlank())
        assertEquals("14:32", FormatoEquipo.horaMx(ahora))
    }
}
