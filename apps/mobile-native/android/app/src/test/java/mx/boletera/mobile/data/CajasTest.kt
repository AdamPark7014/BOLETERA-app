package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Las cajas abiertas, los cortes, las ventas sin red y las reglas, tal como los da el API. */
class CajasTest {
    private val ahora = FormatoEquipo.parseInstante("2026-12-26T23:30:00.000Z")!!
    private val cajas = parseCajasAbiertas(
        """[{"sessionId":"a","terminalName":"Taquilla norte","cashierName":"Luis Cervantes","startedAt":"2026-12-26T16:58:00.000Z",
        "openingCash":1500,"salesCount":24,"salesTotal":21427.2},
        {"sessionId":"b","terminalName":null,"cashierName":null,"startedAt":"2026-12-23T16:58:00.000Z","openingCash":0,"salesCount":1,"salesTotal":0},
        {"terminalName":"Sin id"}]""",
    )

    private fun corte(diferencia: String) = parseCortesDeCaja(
        """[{"sessionId":"c","terminalName":"Taquilla norte","cashierName":"Luis","startedAt":"2026-12-24T16:00:00.000Z","endedAt":"2026-12-25T02:00:00.000Z",
        "report":{"totalRevenue":900,"totalTransactions":3,"byMethod":{"CASH":300,"CARD":600,"COURTESY":0},"openingCash":1000,"cashSales":300,
        "dropsTotal":200,"expectedCash":1100,"closingCashCounted":1050,"variance":$diferencia,"pendientes":{"cuantas":2,"total":400,"motivo":"Se fue la luz"}},
        "registradasDespues":{"cuantas":1,"efectivo":200}}]""",
    ).single()

    @Test
    fun `solo quien supervisa ve las cajas y solo administracion cambia el corte ciego`() {
        assertTrue(listOf("TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN", "VENUE_MANAGER", "ADMIN", "super_admin").all(::puedeVerCajas))
        assertFalse(listOf("TAQUILLA", "PROMOTER", "FINANCE", "SCANNER", null).any(::puedeVerCajas))
        assertFalse(puedeCambiarCorteCiego("TAQUILLA_ADMIN"))
        assertTrue(puedeCambiarCorteCiego("ADMIN"))
    }

    @Test
    fun `las cajas abiertas dicen quien, desde cuando y cuanto llevan`() {
        assertEquals(listOf("a", "b"), cajas.map { it.id })
        assertEquals("Luis Cervantes · desde\u00A0las\u00A010:58", quienYDesde(cajas[0], ahora))
        assertEquals("Sin nombre · desde\u00A0el\u00A023\u00A0dic,\u00A010:58", quienYDesde(cajas[1], ahora))
        assertEquals("6 h 32 min", tiempoAbierta(cajas[0].inicio, ahora))
        assertEquals("3 días", tiempoAbierta(cajas[1].inicio, ahora))
        assertFalse(cajaOlvidada(cajas[0].inicio, ahora))
        assertTrue(cajaOlvidada(cajas[1].inicio, ahora))
    }

    @Test
    fun `el corte dice si cuadro`() {
        val c = corte("-50")
        assertEquals("Faltan $50", textoDeResultado(c))
        assertEquals(ResultadoDeCorte.SOBRAN, resultadoDe(corte("12.5")))
        assertEquals("Cuadró", textoDeResultado(corte("0")))
        assertEquals("Sin conteo", textoDeResultado(corte("null")))
        assertEquals(listOf("Tarjeta" to 600.0, "Efectivo" to 300.0), c.porMetodo)
        assertEquals(2 to 400.0, c.sinRegistrar)
        assertEquals(1 to 200.0, c.subieronDespues)
        assertNull(c.devueltas)
        assertEquals("Se fue la luz", c.motivo)
        assertEquals("24 dic", diaDeCaja(c.fin))
    }

    @Test
    fun `las ventas sin red y su nota`() {
        val v = parseVentasSinRed(
            """[{"clientSaleId":"v1","total":350,"forma":"CARD","creada":"2026-12-26T18:00:00.000Z","caja":"Norte","cajero":"Luis"},
            {"clientSaleId":"v2","total":100,"forma":"CASH","creada":"","caja":"Norte","cajero":null}]""",
        )
        assertEquals("Tarjeta", v[0].forma)
        assertNull(v[1].creada)
        assertEquals("Norte", cajasDeSinRed(v))
        assertFalse(notaValida("  corto "))
        assertTrue(notaValida("Devolví el dinero"))
    }

    @Test
    fun `las reglas solo mandan lo que cambio`() {
        val r = parseReglasDelCorte("""{"cashVariancePinThreshold":100,"eventsLookbackHours":2,"blindCount":false}""")
        assertEquals(ReglasDelCorte(100.0, 2, false), r)
        assertNull(cuerpoDeReglas(r, r.copy()))
        val cuerpo = cuerpoDeReglas(r, r.copy(horas = 3))!!
        assertEquals(1, cuerpo.length())
        assertEquals(3, cuerpo.getInt("posEventsLookbackHours"))
        assertEquals(1000.0, umbralEscrito("$1,000")!!, 0.0)
        assertNull(umbralEscrito("-1"))
        assertNull(horasEscritas("169"))
    }
}
