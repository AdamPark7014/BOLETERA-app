package mx.boletera.mobile.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class TaquillaApiTest {

    // ── Cambio y teclado ──

    @Test
    fun cambioConBilleteMayor() {
        val c = calcularCambio(total = 1260.0, recibidoTexto = "1500")
        assertEquals(240.0, c.cambio, 0.001)
        assertTrue(c.suficiente)
        assertEquals(0.0, c.falta, 0.001)
    }

    @Test
    fun campoVacioEsImporteExacto() {
        val c = calcularCambio(total = 630.0, recibidoTexto = "")
        assertEquals(630.0, c.recibido, 0.001)
        assertEquals(0.0, c.cambio, 0.001)
        assertTrue(c.suficiente)
    }

    @Test
    fun siNoAlcanzaDiceCuantoFalta() {
        val c = calcularCambio(total = 630.0, recibidoTexto = "500")
        assertFalse(c.suficiente)
        assertEquals(130.0, c.falta, 0.001)
        assertEquals(0.0, c.cambio, 0.001)
    }

    @Test
    fun centavosNoGeneranFaltantes() {
        // 0.1 + 0.2 no puede acabar en un faltante de caja.
        val c = calcularCambio(total = 0.1 + 0.2, recibidoTexto = "0.3")
        assertTrue(c.suficiente)
        assertEquals(0.0, c.cambio, 0.0001)
        assertEquals(0.15, redondear2(0.145), 0.00001)
    }

    @Test
    fun opcionesRapidasIncluyenExactoYBilletesQueAlcanzan() {
        assertEquals(listOf(630.0, 650.0, 700.0, 1000.0), opcionesEfectivoRapido(630.0))
        // 50 exacto ya es billete; después 100, 200, 500 y 1000.
        assertEquals(listOf(50.0, 100.0, 200.0, 500.0, 1000.0), opcionesEfectivoRapido(50.0))
        assertTrue(opcionesEfectivoRapido(0.0).isEmpty())
        assertTrue(opcionesEfectivoRapido(123.45).size <= 6)
        assertEquals(123.45, opcionesEfectivoRapido(123.45).first(), 0.001)
    }

    @Test
    fun totalesGrandesOfrecenLosRedondeosDeLaCaja() {
        // Desde $1,000 ya no hay billete chico que lo cubra: aparecen los siguientes múltiplos de 500 y de 1,000.
        assertEquals(listOf(1260.0, 1500.0, 2000.0), opcionesEfectivoRapido(1260.0))
        assertEquals(listOf(3500.0, 4000.0, 5000.0), opcionesEfectivoRapido(3500.0))
        // Un total que ya es múltiplo de 500 o de 1,000 no repite su propio monto y sigue con los siguientes.
        assertEquals(listOf(1000.0, 1500.0, 2000.0), opcionesEfectivoRapido(1000.0))
        assertEquals(listOf(2000.0, 2500.0, 3000.0), opcionesEfectivoRapido(2000.0))
        // Menos de $1,000 no cambia: los billetes de siempre.
        assertEquals(listOf(630.0, 650.0, 700.0, 1000.0), opcionesEfectivoRapido(630.0))
        // Tres como máximo: con «Otro monto» son dos filas y no se desplaza.
        assertTrue(opcionesEfectivoRapido(1230.0).size <= 3)
        assertEquals(1230.0, opcionesEfectivoRapido(1230.0).first(), 0.001)
    }

    @Test
    fun tecladoNumerico() {
        var t = ""
        for (k in listOf("1", "2", ".", "5", "0", "9")) t = teclear(t, k)
        assertEquals("12.50", t) // el tercer decimal se ignora
        assertEquals("12.5", teclear(t, "⌫"))
        assertEquals("0.", teclear("", "."))
        assertEquals("5", teclear("0", "5"))
        assertEquals("1.5", teclear("1.5", "."))
        assertEquals("1234567", teclear("1234567", "9")) // tope de 7 enteros
        assertEquals("", teclear("", "⌫"))
        assertEquals(12.5, montoDeTexto("12.5")!!, 0.0)
        assertNull(montoDeTexto(""))
        assertEquals(7.0, montoDeTexto("7.")!!, 0.0)
    }

    @Test
    fun montosEnPesos() {
        assertTrue(dinero(1234.5).contains("1,234.50"))
        assertEquals("$500", billete(500.0))
        assertEquals("$1,000", billete(1000.0))
    }

    // ── Lectura de respuestas ──

    @Test
    fun leeFuncionesConZonasYTipos() {
        val raw = """
        [{"id":"ev1","title":"Concierto","slug":"c","category":"MUSIC","startsAt":"2026-12-12T02:00:00.000Z",
          "venue":{"name":"Foro Sol"},
          "offers":[
            {"id":"o2","name":"Preferente","zone":"B","basePrice":"900","remainingQuantity":0,"isAvailable":true},
            {"id":"o1","name":"General","zone":"A","basePrice":"450.00","remainingQuantity":120,"isAvailable":true}
          ],
          "buyerTypes":[{"id":"bt1","name":"INAPAM","discountPercent":50,"offerIds":[],"maxPerOrder":2,"requiresGeneral":false,"doorNote":"Credencial vigente"}]}]
        """.trimIndent()
        val f = parsePosFunciones(raw).single()
        assertEquals("Concierto", f.titulo)
        assertEquals("Foro Sol", f.recinto)
        // La más barata primero, igual que la taquilla web.
        assertEquals(listOf("General", "Preferente"), f.ofertas.map { it.nombre })
        assertEquals(450.0, f.ofertas[0].precio, 0.001)
        assertEquals(120, f.ofertas[0].libres)
        assertFalse(f.ofertas[0].agotada)
        assertTrue(f.ofertas[1].agotada)
        assertEquals("INAPAM", f.tipos.single().name)
        assertEquals(2, f.tipos.single().maxPerOrder)
    }

    @Test
    fun respuestaRotaNoTumbaLaPantalla() {
        assertTrue(parsePosFunciones("no es json").isEmpty())
        assertTrue(parsePosOrdenes("{}").isEmpty())
    }

    @Test
    fun soloFuncionesDeHoyPeroNuncaVacio() {
        val ahora = milisDeIso("2026-12-12T20:00:00Z")!!
        val ayer = PosFuncion("a", "Ayer", "2026-12-11T01:00:00Z", null, emptyList(), emptyList())
        val noche = PosFuncion("b", "Esta noche", "2026-12-13T02:00:00Z", null, emptyList(), emptyList())
        assertEquals(listOf("Esta noche"), funcionesParaHoy(listOf(ayer, noche), ahora).map { it.titulo })
        assertEquals(listOf("Ayer"), funcionesParaHoy(listOf(ayer), ahora).map { it.titulo })
    }

    @Test
    fun leeCobroConFolio() {
        val c = parsePosCobro(
            """{"orderId":"ord1","publicId":"BT-7K2M","total":1260,"subtotal":1000,"quantity":2,
                "paymentMethod":"CASH","cashReceived":1500,"changeGiven":240,"status":"COMPLETED"}""",
        )
        assertEquals("BT-7K2M", c.folio)
        assertEquals(1260.0, c.total, 0.001)
        assertEquals(2, c.boletos)
        assertEquals(240.0, c.cambio!!, 0.001)
    }

    @Test
    fun leeResumenDelTurno() {
        val r = parsePosResumen(
            """{"totalTransactions":3,"totalRevenue":2100.5,"byMethod":{"CASH":1260,"CARD":840.5},
                "cashSales":1260,"cardSales":840.5,"compCount":1,"openingCash":500,"dropsTotal":0,
                "expectedCash":1760,"cashVariancePinThreshold":50,"startTime":"2026-12-12T16:00:00.000Z",
                "recentSales":[{"orderId":"o1","publicId":"BT-1","eventTitle":"Concierto","total":630,
                "paymentMethod":"CASH","quantity":1,"createdAt":"2026-12-12T17:00:00.000Z","isComp":false}]}""",
        )
        assertEquals(3, r.transacciones)
        assertEquals(1760.0, r.efectivoEsperado, 0.001)
        assertEquals(50.0, r.umbralPin, 0.001)
        assertEquals("BT-1", r.recientes.single().folio)
        assertEquals(1, r.cortesias)
    }

    @Test
    fun leeCierreDelTurno() {
        val c = parsePosCierre("""{"expectedCash":1760,"closingCashCounted":1750,"variance":-10,"totalRevenue":2100.5,"totalTransactions":3,"status":"CLOSED"}""")
        assertEquals(-10.0, c.diferencia, 0.001)
        assertEquals(1750.0, c.contado, 0.001)
    }

    @Test
    fun leeTurnoRetomado() {
        val t = parsePosTurno("""{"sessionId":"s1","status":"ACTIVE","openingCash":300,"resumed":true}""")
        assertTrue(t.retomado)
        assertEquals(300.0, t.fondo, 0.001)
        assertEquals("Caja 3", parsePosTerminal("""{"id":"t1","name":"Caja 3"}""").nombre)
    }

    @Test
    fun leeOrdenesParaEntregar() {
        val ordenes = parsePosOrdenes(
            """[{"orderId":"o1","publicId":"BT-9","buyerName":"Ana Pérez","buyerEmail":"ana@x.mx","total":900,
                 "eventTitle":"Concierto","channel":"WEB","pickedUpAt":null,"pickedUpBy":null,
                 "tickets":[{"code":"C1","status":"SOLD","seatInfo":"GA"},{"code":"C2","status":"SOLD","seatInfo":"A-3-12"}]},
                {"orderId":"o2","publicId":"BT-10","buyerName":null,"total":0,"eventTitle":"Concierto",
                 "pickedUpAt":"2026-12-12T18:00:00.000Z","pickedUpBy":"u1","tickets":[]}]""",
        )
        assertEquals(2, ordenes.size)
        assertFalse(ordenes[0].entregada)
        assertEquals(2, ordenes[0].boletos.size)
        assertEquals("A-3-12", ordenes[0].boletos[1].lugar)
        assertTrue(ordenes[1].entregada)
        assertEquals("Sin nombre", ordenes[1].comprador)
    }

    // ── Lo que se envía ──

    @Test
    fun elCobroEnEfectivoLlevaRecibidoYCambio() {
        val venta = PosVenta("ev1", "o1", 2, MetodoPago.EFECTIVO, mapOf("bt1" to 1, "bt2" to 0))
        val cuerpo = cuerpoDeCobro("t1", "s1", "u1", venta, "uuid-1", recibido = 1500.0, cambio = 240.0)
        assertEquals("t1", cuerpo.getString("terminalId"))
        assertEquals("s1", cuerpo.getString("sessionId"))
        val d = cuerpo.getJSONObject("checkoutData")
        assertEquals("CASH", d.getString("paymentMethod"))
        assertEquals("uuid-1", d.getString("clientSaleId"))
        assertEquals(2, d.getInt("quantity"))
        assertEquals(1500.0, d.getDouble("cashReceived"), 0.001)
        assertEquals(240.0, d.getDouble("changeGiven"), 0.001)
        val tipos = d.getJSONArray("buyerTypes")
        assertEquals(1, tipos.length()) // el tipo en cero no viaja
        assertEquals("bt1", tipos.getJSONObject(0).getString("buyerTypeId"))
        assertFalse(tipos.getJSONObject(0).has("offerId")) // el cobro no lleva zona por tipo
    }

    @Test
    fun elCobroConTarjetaNoLlevaEfectivo() {
        val venta = PosVenta("ev1", "o1", 1, MetodoPago.TARJETA, emptyMap())
        val d = cuerpoDeCobro("t1", "s1", null, venta, "uuid-2", recibido = 500.0, cambio = 0.0)
            .getJSONObject("checkoutData")
        assertEquals("CARD", d.getString("paymentMethod"))
        assertFalse(d.has("cashReceived"))
        assertFalse(d.has("buyerTypes"))
        assertFalse(d.has("cashierId"))
    }

    @Test
    fun laMismaVentaTieneLaMismaFirma() {
        val a = PosVenta("ev1", "o1", 2, MetodoPago.EFECTIVO, mapOf("b" to 1, "a" to 1))
        val b = PosVenta("ev1", "o1", 2, MetodoPago.EFECTIVO, mapOf("a" to 1, "b" to 1, "c" to 0))
        assertEquals(a.firma(), b.firma())
        assertNotEquals(a.firma(), a.copy(cantidad = 3).firma())
        assertNotEquals(a.firma(), a.copy(metodo = MetodoPago.TARJETA).firma())
    }

    // ── Errores y fechas ──

    @Test
    fun erroresEnPalabrasDeLaOperacion() {
        assertEquals(MENSAJE_SIN_PERMISO, errorParaPersonal(ApiException(403, "Forbidden resource")).mensaje)
        assertEquals(TipoErrorPersonal.SIN_PERMISO, errorParaPersonal(ApiException(403, "x")).tipo)
        assertEquals(TipoErrorPersonal.SESION_VENCIDA, errorParaPersonal(ApiException(401, "Unauthorized")).tipo)
        assertEquals(TipoErrorPersonal.SIN_SENAL, errorParaPersonal(IOException("timeout")).tipo)
        // Mensajes en inglés del servidor no se enseñan.
        assertEquals("No se pudo cobrar.", errorParaPersonal(ApiException(400, "Session not found"), "No se pudo cobrar.").mensaje)
        // En español sí.
        assertEquals(
            "Las partes del pago no suman el total cobrado",
            errorParaPersonal(ApiException(400, "Las partes del pago no suman el total cobrado")).mensaje,
        )
        assertTrue(errorParaPersonal(ApiException(502, "Bad gateway")).mensaje.contains("servidor"))
    }

    @Test
    fun fechasIsoSinJavaTime() {
        assertEquals(milisDeIso("2026-12-12T00:00:00Z"), milisDeIso("2026-12-12T00:00:00.000Z"))
        // +06:00 = 6 horas antes en UTC
        assertEquals(milisDeIso("2026-12-11T18:00:00Z"), milisDeIso("2026-12-12T00:00:00+06:00"))
        assertNull(milisDeIso("ayer"))
        assertNull(milisDeIso(null))
        val ahora = milisDeIso("2026-12-12T12:10:00Z")!!
        assertEquals("hace unos segundos", haceCuanto("2026-12-12T12:09:50Z", ahora))
        assertEquals("hace 5 min", haceCuanto("2026-12-12T12:05:00Z", ahora))
        assertEquals("hace 2 h", haceCuanto("2026-12-12T10:10:00Z", ahora))
        assertNull(haceCuanto("nada", ahora))
    }

    @Test
    fun cuerpoDeCotizacionDeTiposYaExiste() {
        // La cotización reutiliza el cuerpo del comprador: la zona viaja en cada tipo.
        val c = cartQuoteBody("ev1", "o1", 2, mapOf("bt1" to 1))
        assertEquals(
            "o1",
            c.getJSONArray("buyerTypes").getJSONObject(0).getString("offerId"),
        )
        assertEquals(JSONObject(c.toString()).getJSONArray("items").length(), 1)
    }
}
