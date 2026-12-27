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
    fun hoyMananaYEnNDiasSeCuentanPorFechaDeMexicoNoPorBloquesDe24Horas() {
        // 12-dic 21:00 en México (13-dic 03:00 UTC).
        val noche = FormatoEquipo.parseInstante("2026-12-13T03:00:00.000Z")!!
        // El evento es hoy 12-dic a las 20:00 de México (02:00 UTC del 13): «hoy», no «ayer» ni «en 0 días».
        assertEquals("hoy", FormatoEquipo.cuandoEmpieza("2026-12-13T02:00:00.000Z", noche))
        // Mañana 13-dic a las 20:00 de México: faltan 23 horas pero es «mañana».
        assertEquals("mañana", FormatoEquipo.cuandoEmpieza("2026-12-14T02:00:00.000Z", noche))
        assertEquals("en 2 días", FormatoEquipo.cuandoEmpieza("2026-12-15T02:00:00.000Z", noche))
        // De madrugada (01:00 en México del 12-dic) el evento de las 20:00 del mismo día ya es «hoy».
        val madrugada = FormatoEquipo.parseInstante("2026-12-12T07:00:00.000Z")!!
        assertEquals("hoy", FormatoEquipo.cuandoEmpieza("2026-12-13T02:00:00.000Z", madrugada))
        assertEquals("ayer", FormatoEquipo.cuandoEmpieza("2026-12-12T02:00:00.000Z", noche))
        assertEquals("hace 3 días", FormatoEquipo.cuandoEmpieza(-3))
        assertEquals("", FormatoEquipo.cuandoEmpieza(null, noche))
    }

    @Test
    fun elDineroLlevaCentavosSoloCuandoLosHay() {
        assertEquals("$1,600", FormatoEquipo.pesos(1600.0))
        assertEquals("$1,234.50", FormatoEquipo.pesos(1234.5))
        assertEquals("$0", FormatoEquipo.pesos(0.0))
        assertEquals("$1,600.00", FormatoEquipo.pesos(1600.0, 2))
    }

    @Test
    fun laFechaYElDiaDeLaSemanaSonLosDeMexico() {
        val noche = FormatoEquipo.parseInstante("2026-12-13T03:00:00.000Z")!!
        assertEquals("sábado", FormatoEquipo.nombreDiaMx(noche))
        assertEquals("sábado 12 de diciembre", FormatoEquipo.fechaLargaMx(noche))
        // Hace 7 días a esta hora: otro sábado, 5 de diciembre.
        assertEquals("2026-12-05", FormatoEquipo.fechaIsoDelDiaMx(FormatoEquipo.mismaHoraHaceMx(noche, 7)))
    }

    @Test
    fun laZonaSeAgrupaSinSuNumeroDeSeccion() {
        assertEquals("Cielo", grupoDeZona("Cielo 302"))
        assertEquals("Platino", grupoDeZona("Platino 108"))
        assertEquals("Palco A", grupoDeZona("Palco A 12"))
        assertEquals("General", grupoDeZona("General"))
        // Si todo el nombre es el número, se queda tal cual.
        assertEquals("100", grupoDeZona("100"))
    }

    @Test
    fun elRitmoDelPromotorCuentaHoyAyerYElPromedioDeLaSemana() {
        // 12-dic 21:00 en México.
        val ahora = FormatoEquipo.parseInstante("2026-12-13T03:00:00.000Z")!!
        fun dia(d: String, b: Int) = DiaVenta(d, 1, b, b * 500.0)
        val dias = listOf(
            dia("2026-12-04", 999), // fuera de la ventana de 7 días
            dia("2026-12-06", 14), dia("2026-12-10", 21), dia("2026-12-11", 7), dia("2026-12-12", 30),
        )
        val r = resumenConDias(dias, disponibles = 70)
        val ritmo = ritmoPromotor(r, ahora)
        assertEquals(30, ritmo.boletosHoy)
        assertEquals(7, ritmo.boletosAyer)
        // 14 + 21 + 7 = 42 en los 7 días anteriores a hoy: 6 al día.
        assertEquals(6.0, ritmo.promedioSemana, 0.001)
        // Faltan 70: a 6 por día son 12 días.
        assertEquals(12, ritmo.diasParaAgotar)
    }

    @Test
    fun sinVentasNoHayProyeccion() {
        val ahora = FormatoEquipo.parseInstante("2026-12-13T03:00:00.000Z")!!
        val ritmo = ritmoPromotor(resumenConDias(emptyList(), disponibles = 100), ahora)
        assertEquals(0, ritmo.boletosHoy)
        assertNull(ritmo.diasParaAgotar)
        // Agotado: tampoco.
        assertNull(ritmoPromotor(resumenConDias(listOf(DiaVenta("2026-12-11", 1, 10, 0.0)), disponibles = 0), ahora).diasParaAgotar)
    }

    @Test
    fun lasZonasVanDeLaQueMasDejaALaQueMenos() {
        val z = { id: String, n: String, v: Int, ing: Double -> ZonaResumen(id, n, 100.0, 100, v, 0, 100 - v, ing) }
        val orden = zonasOrdenadas(listOf(z("a", "Barata", 90, 900.0), z("b", "Cara", 10, 5000.0), z("c", "Cortesía", 50, 0.0), z("d", "Otra", 20, 0.0)))
        assertEquals(listOf("b", "a", "c", "d"), orden.map { it.id })
    }

    private fun resumenConDias(dias: List<DiaVenta>, disponibles: Int) = ResumenEvento(
        "e1", "Rock", "rock", "SCHEDULED", "2026-12-20T02:00:00.000Z", null, null, null,
        TotalesEvento(1000, 1000 - disponibles, 0, disponibles, 10, 0.0, 0.0, 0, 0), emptyList(), dias, null,
    )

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

class RotulosPerfilPromotorTest {
    @org.junit.Test
    fun losRotulosDicenDeCuantosEventosSon() {
        org.junit.Assert.assertEquals("Boletos vendidos", RotulosPerfilPromotor.boletos(0))
        org.junit.Assert.assertEquals("Boletos en tu evento", RotulosPerfilPromotor.boletos(1))
        org.junit.Assert.assertEquals("Boletos en tus 3 eventos", RotulosPerfilPromotor.boletos(3))
        org.junit.Assert.assertEquals("Del aforo vendido", RotulosPerfilPromotor.aforo(0))
        org.junit.Assert.assertEquals("Del aforo de tu evento", RotulosPerfilPromotor.aforo(1))
        org.junit.Assert.assertEquals("Del aforo de todos tus eventos", RotulosPerfilPromotor.aforo(4))
    }
}

class BarraDeEventoTest {
    @org.junit.Test
    fun laBarraSoloApareceCuandoLaTarjetaYaSalio() {
        // Antes de medir la tarjeta o con ella a la vista: no hay barra (el nombre se dice una sola vez).
        org.junit.Assert.assertFalse(mx.boletera.mobile.ui.promotor.barraDeEventoVisible(0, 0))
        org.junit.Assert.assertFalse(mx.boletera.mobile.ui.promotor.barraDeEventoVisible(0, 220))
        org.junit.Assert.assertFalse(mx.boletera.mobile.ui.promotor.barraDeEventoVisible(100, 220))
        org.junit.Assert.assertTrue(mx.boletera.mobile.ui.promotor.barraDeEventoVisible(212, 220))
        org.junit.Assert.assertTrue(mx.boletera.mobile.ui.promotor.barraDeEventoVisible(900, 220))
    }
}

/** PR-A4-08: la proyección de venta no pasa de la fecha del evento. */
class FraseDeRitmoTest {
    private fun resumen(dias: List<DiaVenta>, disponibles: Int, empieza: String) = ResumenEvento(
        "e1", "Rock", "rock", "SCHEDULED", empieza, null, null, null,
        TotalesEvento(1000, 1000 - disponibles, 0, disponibles, 10, 0.0, 0.0, 0, 0), emptyList(), dias, null,
    )

    private val semana = listOf(
        DiaVenta("2026-12-06", 1, 14, 0.0), DiaVenta("2026-12-10", 1, 21, 0.0), DiaVenta("2026-12-11", 1, 7, 0.0),
    )

    @org.junit.Test
    fun conElEventoDeHoyNoDicePorDias() {
        // 19-dic 14:00 en México; el evento es 19-dic 20:00 en México (20-dic 02:00 UTC).
        val ahora = FormatoEquipo.parseInstante("2026-12-19T20:00:00.000Z")!!
        val dias = listOf(DiaVenta("2026-12-14", 1, 14, 0.0), DiaVenta("2026-12-15", 1, 21, 0.0), DiaVenta("2026-12-16", 1, 7, 0.0))
        val r = resumen(dias, disponibles = 70, empieza = "2026-12-20T02:00:00.000Z")
        val frase = fraseDeRitmo(r, ritmoPromotor(r, ahora), ahora, "hoy")
        org.junit.Assert.assertEquals("El evento es hoy y todavía faltan 70 boletos por vender.", frase)
    }

    @org.junit.Test
    fun siNoAlcanzaAntesDelEventoDiceCuantosQuedarian() {
        val ahora = FormatoEquipo.parseInstante("2026-12-13T03:00:00.000Z")!!
        val r = resumen(semana, disponibles = 70, empieza = "2026-12-20T02:00:00.000Z")
        val ritmo = ritmoPromotor(r, ahora)
        org.junit.Assert.assertEquals(6.0, ritmo.promedioSemana, 0.001)
        val frase = fraseDeRitmo(r, ritmo, ahora, "en 7 días")!!
        org.junit.Assert.assertTrue(frase, frase.contains("quedarán sin vender unos 34 boletos"))
        org.junit.Assert.assertFalse(frase, frase.contains("12 días"))
    }

    @org.junit.Test
    fun siAlcanzaDiceEnCuantosDias() {
        val ahora = FormatoEquipo.parseInstante("2026-12-13T03:00:00.000Z")!!
        val r = resumen(semana, disponibles = 20, empieza = "2026-12-20T02:00:00.000Z")
        val frase = fraseDeRitmo(r, ritmoPromotor(r, ahora), ahora, "en 7 días")!!
        org.junit.Assert.assertTrue(frase, frase.contains("se vende en 4 días"))
    }

    @org.junit.Test
    fun sinRitmoOConElEventoYaEmpezadoNoHayFrase() {
        val ahora = FormatoEquipo.parseInstante("2026-12-13T03:00:00.000Z")!!
        val sinVentas = resumen(emptyList(), disponibles = 70, empieza = "2026-12-20T02:00:00.000Z")
        org.junit.Assert.assertNull(fraseDeRitmo(sinVentas, ritmoPromotor(sinVentas, ahora), ahora, ""))
        val empezado = resumen(semana, disponibles = 70, empieza = "2026-12-01T02:00:00.000Z")
        org.junit.Assert.assertNull(fraseDeRitmo(empezado, ritmoPromotor(empezado, ahora), ahora, ""))
    }

    @org.junit.Test
    fun menosDeUnoPorCientoDiceMenosDeUno() {
        org.junit.Assert.assertEquals("<1 %", FormatoEquipo.pctSuave(69, 30000))
        org.junit.Assert.assertEquals("0 %", FormatoEquipo.pctSuave(0, 30000))
        org.junit.Assert.assertEquals("12 %", FormatoEquipo.pctSuave(12, 100))
    }

    @Test
    fun `la lista del equipo lee el aforo y las ventas de admin events`() {
        val l = parseEventos("""[{"id":"e1","title":"Gala","status":"SCHEDULED","startsAt":"2027-01-16T02:00:00.000Z","totalCapacity":194,"soldQuantity":64}]""")
        assertEquals(194, l.single().capacidad)
        assertEquals(64, l.single().vendidos)
    }
}
