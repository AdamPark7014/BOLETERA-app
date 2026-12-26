package mx.boletera.mobile.data

import mx.boletera.mobile.ui.taquilla.casosDelCorte
import mx.boletera.mobile.ui.taquilla.estadoDeDevolucion
import mx.boletera.mobile.ui.taquilla.explicacionDeDevolucion
import mx.boletera.mobile.ui.taquilla.esMasQueLaVenta
import mx.boletera.mobile.ui.taquilla.iniciales
import mx.boletera.mobile.ui.taquilla.puedeMarcarDevuelta
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Las reglas sueltas del cobro con terminal: la compuerta, lo que sobrevive en el teléfono y la devolución. */
class TaquillaCobroTerminalTest {

    private fun puede(
        sinConexion: Boolean = false,
        lugares: List<String> = listOf("h1", "h2"),
        boletos: Int = 2,
        ensayada: String? = "v1",
        actual: String? = "v1",
        confirmado: Long = 1_000L,
        ahora: Long = 2_000L,
        tarjeta: Double = 100.0,
    ) = CobroConTerminal.puedeAbrirTerminal(sinConexion, lugares, boletos, ensayada, actual, confirmado, ahora, tarjeta)

    @Test
    fun laTerminalSoloSeAbreConTodoVigenteParaEstaVenta() {
        assertTrue(puede())
        assertFalse("sin red", puede(sinConexion = true))
        assertFalse("falta un lugar", puede(lugares = listOf("h1")))
        assertFalse("sin ensayo", puede(ensayada = null))
        assertFalse("nada va a tarjeta", puede(tarjeta = 0.0))
        assertFalse("la confirmación venció", puede(ahora = 1_000L + 10 * 60_000L))
    }

    @Test
    fun cambiarAsientosEntreElEnsayoYLaTerminalLaDetiene() {
        val ensayada = ApartadoDeVenta.clave("s1", "e1", "z1", 2, listOf("A", "B"))
        val actual = ApartadoDeVenta.clave("s1", "e1", "z1", 2, listOf("B", "C"))
        assertNotEquals(ensayada, actual)
        assertFalse(puede(ensayada = ensayada, actual = actual))
    }

    @Test
    fun sinRedSoloSeBloqueaLoQueUsaTerminal() {
        assertTrue(CobroConTerminal.sinRed(MetodoPago.TARJETA, false, true))
        assertTrue(CobroConTerminal.sinRed(MetodoPago.MIXTO, false, true))
        assertFalse(CobroConTerminal.sinRed(MetodoPago.EFECTIVO, false, true))
        assertFalse(CobroConTerminal.sinRed(MetodoPago.TARJETA, true, true))
        assertFalse(CobroConTerminal.sinRed(MetodoPago.TARJETA, false, false))
    }

    private fun cobro(paso: PasoDeCobro = PasoDeCobro.EN_TERMINAL) = CobroEnTerminal(
        clientSaleId = "clave-1",
        organizationId = "org1",
        terminalId = "t1",
        sessionId = "s1",
        cuerpo = JSONObject()
            .put("terminalId", "t1")
            .put("sessionId", "s1")
            .put("checkoutData", JSONObject().put("clientSaleId", "clave-1").put("holdIds", org.json.JSONArray(listOf("h1"))))
            .toString(),
        forma = MetodoPago.MIXTO,
        total = 1500.0,
        tarjeta = 1000.0,
        efectivo = 500.0,
        moneda = "MXN",
        resumen = ResumenDeCobro("sáb 27 feb", "Platea baja · Fila F", "Platea baja", listOf("Fila F · 11"), 1, 1500.0, 0.0, 0.0, 0.0),
        creadaIso = "2026-12-26T01:00:00.000Z",
        paso = paso,
        cajeroId = "u1",
    )

    private class Memoria : AlmacenDeCobros {
        var texto: String? = null
        override fun leer() = texto
        override fun escribir(json: String): Boolean {
            texto = json
            return true
        }

        var apartado: String? = null
        override fun apartar(json: String) {
            apartado = json
        }
    }

    @Test
    fun elCobroGuardadoSeLeeIgualYSoloDeSuOrganizacion() {
        val memoria = Memoria()
        CobrosEnTerminal(memoria, "org1").guardar(cobro(PasoDeCobro.COBRADA))
        val leido = CobrosEnTerminal(memoria, "org1").abierto()!!
        assertEquals("clave-1", leido.clientSaleId)
        assertEquals(PasoDeCobro.COBRADA, leido.paso)
        assertEquals(1000.0, leido.tarjeta, 0.001)
        assertEquals(listOf("h1"), leido.apartados())
        assertEquals("Platea baja · Fila F", leido.resumen.lugares)
        assertEquals(null, CobrosEnTerminal(memoria, "org2").abierto())
    }

    @Test
    fun laAnotadaNoOcupaLaCaja() {
        val cobros = CobrosEnTerminal(Memoria(), "org1")
        cobros.guardar(cobro(PasoDeCobro.ANOTADA))
        assertEquals(null, cobros.abierto())
        assertEquals(1, cobros.anotados().size)
    }

    @Test
    fun anotarLlevaLaReferenciaOElMotivoYLosApartados() {
        val con = CobroConTerminal.cuerpoAnotar(cobro().copy(forma = MetodoPago.TARJETA, referencia = "482913"))
        assertEquals("t1", con.getString("terminalId"))
        assertEquals("s1", con.getString("sessionId"))
        assertEquals(1500.0, con.getDouble("monto"), 0.001)
        assertEquals("CARD", con.getString("forma"))
        assertEquals("482913", con.getString("referencia"))
        assertEquals("h1", con.getJSONArray("holdIds").getString(0))

        val sin = CobroConTerminal.cuerpoAnotar(cobro().copy(motivo = "La terminal no imprimió"))
        // La parte en efectivo de la mixta: sin ella el servidor cuenta 0 en el cajón.
        assertEquals(500.0, sin.getDouble("efectivo"), 0.001)
        assertEquals("MIXED", sin.getString("forma"))
        assertFalse(sin.has("referencia"))
        assertEquals("La terminal no imprimió", sin.getString("sinReferenciaMotivo"))
    }

    @Test
    fun elRegistroEsLaVentaComoSeGuardo() {
        val venta = cobro().cuerpoParaRegistrar().getJSONObject("checkoutData")
        assertEquals("clave-1", venta.getString("clientSaleId"))
        assertEquals("h1", venta.getJSONArray("holdIds").getString(0))
    }

    @Test
    fun devolverPidePinEnEfectivoMixtoOSinReferencia() {
        val tarjeta = sinBoleto
        assertFalse(CobroConTerminal.pidePinAlDevolver(tarjeta, "991"))
        assertTrue(CobroConTerminal.pidePinAlDevolver(tarjeta, "  "))
        assertTrue(puedeMarcarDevuelta(tarjeta, "991", "", "", "", pidePin = false))
        assertFalse(puedeMarcarDevuelta(tarjeta, "", "", "sin papel", "", pidePin = true))
        assertTrue(puedeMarcarDevuelta(tarjeta, "", "", "sin papel", "1234", pidePin = true))

        val mixta = sinBoleto.copy(tarjeta = 2000.0, efectivo = 1000.0, terminalId = "t1")
        assertTrue(CobroConTerminal.pidePinAlDevolver(mixta, "991"))
        // Dos devoluciones, cada una con su llave: el efectivo sale del cajón; la tarjeta, como diga el cajero.
        val lista = mixta.copy(devolucionId = "llave-t", devolucionIdEfectivo = "llave-e", delCajon = false)
        val cuerpos = CobroConTerminal.cuerposDevolver(lista, "t9", "991", "sin lugar", "1234")
        assertEquals(2, cuerpos.size)
        val (efectivo, tarjeta2) = cuerpos
        assertEquals("llave-e", efectivo.getString("devolucionId"))
        assertEquals(1000.0, efectivo.getDouble("monto"), 0.001)
        assertTrue(efectivo.getBoolean("delCajon"))
        assertFalse(efectivo.has("referencia"))
        assertEquals("llave-t", tarjeta2.getString("devolucionId"))
        assertEquals(2000.0, tarjeta2.getDouble("monto"), 0.001)
        assertFalse(tarjeta2.getBoolean("delCajon"))
        assertEquals("991", tarjeta2.getString("referencia"))
        cuerpos.forEach {
            // La caja que devuelve, no la que cobró.
            assertEquals("t9", it.getString("terminalId"))
            assertEquals("MIXED", it.getString("forma"))
            assertEquals("s1", it.getString("sessionId"))
            assertEquals("sin lugar", it.getString("motivo"))
            assertEquals("1234", it.getString("managerPin"))
        }
    }

    @Test
    fun conElMontoPorConfirmarViajaLoTecleadoYSeAvisaSiEsMasQueLaVenta() {
        val porConfirmar = sinBoleto.copy(monto = 0.0, tarjeta = 0.0, montoPorConfirmar = true, devolucionId = "llave", delCajon = false)
        assertFalse(CobroConTerminal.cuerposDevolver(porConfirmar, "t1", "991", "", "").single().has("monto"))
        val tecleado = porConfirmar.copy(montoTecleado = CobroConTerminal.montoTecleado("1,500.50"))
        assertEquals(1500.5, CobroConTerminal.cuerposDevolver(tecleado, "t1", "991", "", "").single().getDouble("monto"), 0.001)
        assertNull(CobroConTerminal.montoTecleado("cero"))
        assertTrue(esMasQueLaVenta(porConfirmar.copy(montoDeLaVenta = 1000.0), 1200.0))
        assertFalse(esMasQueLaVenta(porConfirmar, 1200.0))
    }

    @Test
    fun laLlaveSeGuardaYNoCambiaEnElReintento() {
        val devoluciones = DevolucionesPendientes(object : AlmacenDeDevoluciones {
            private var json: String? = null
            override fun leer() = json
            override fun escribir(json: String) {
                this.json = json
            }
        })
        devoluciones.agregar(sinBoleto)
        val primera = devoluciones.prepararEnvio("clave-1", false, null)!!
        val otra = devoluciones.prepararEnvio("clave-1", false, null)!!
        assertEquals(primera.devolucionId, otra.devolucionId)
        assertEquals(false, otra.delCajon)
        assertTrue(otra.enviada)
        val resto = otra.resto(200.0, "2026-12-26T02:00:00.000Z")
        assertEquals(200.0, resto.monto, 0.001)
        assertNull(resto.devolucionId)
        assertNotEquals(otra.id, resto.id)
    }

    @Test
    fun soloUn409DeVentaCierraElRegistro() {
        val anulada = ApiException(409, "x", body = """{"code":"VENTA_ANULADA"}""")
        assertEquals("VENTA_ANULADA", CobroConTerminal.codigoFinal(anulada))
        assertEquals("VENTA_POR_DEVOLVER", CobroConTerminal.codigoFinal(ApiException(409, "x", body = """{"code":"VENTA_POR_DEVOLVER"}""")))
        assertNull(CobroConTerminal.codigoFinal(ApiException(409, "x", body = """{"code":"ORDER_PENDING"}""")))
        assertNull(CobroConTerminal.codigoFinal(ApiException(400, "Some holds expired or missing")))
        assertNull(CobroConTerminal.codigoFinal(java.io.IOException("sin red")))
        assertTrue(CobroConTerminal.esPasajero(java.io.IOException("sin red")))
        assertTrue(CobroConTerminal.esPasajero(ApiException(503, "saturado")))
        assertFalse(CobroConTerminal.esPasajero(ApiException(400, "datos")))
    }

    @Test
    fun lasVentasDelServidorSeLeenYLaFilaRaraSeSalta() {
        val ventas = parseVentasDeCaja(
            """{"ventas":[{"clientSaleId":"a","estado":"SIN_REGISTRAR","monto":500,"forma":"CARD","cashierId":"u1"},
                {"clientSaleId":"b","estado":"OTRO"}]}""",
        )
        assertEquals(listOf("a"), ventas.map { it.clientSaleId })
        assertEquals(EstadoDeVenta.SIN_REGISTRAR, ventas.single().estado)
        assertEquals(500.0, ventas.single().monto!!, 0.001)
        assertEquals("u1", ventas.single().cajeroId)
    }

    @Test
    fun loQueNoSeLeeSeApartaAntesDeEscribirEncima() {
        val memoria = Memoria().also { it.texto = "[{\"clientSaleId\":\"rota\"}]" }
        CobrosEnTerminal(memoria, "org1").guardar(cobro())
        assertEquals("[{\"clientSaleId\":\"rota\"}]", memoria.apartado)
    }

    @Test
    fun alCerrarElTurnoViajanLosCobrosSinRegistrarYLosCobradosSinBoleto() {
        val anotada = cobro(PasoDeCobro.ANOTADA).copy(referencia = "482913")
        val casos = listOf(
            sinBoleto.copy(clientSaleId = "clave-2"),
            sinBoleto.copy(id = "ya", clientSaleId = "clave-3", reportada = true),
            sinBoleto.copy(id = "dev", clientSaleId = "clave-4", devueltoIso = "2026-12-26T02:00:00.000Z"),
        )
        val delServidor = VentaDeCaja("z", EstadoDeVenta.SIN_REGISTRAR, monto = 100.0)
        val lista = ventasParaElCorte(listOf(anotada), casos, "u1", listOf(delServidor))
        assertEquals(3, lista.length())
        assertEquals("z", lista.getJSONObject(2).getString("clientSaleId"))
        val primera = lista.getJSONObject(0)
        assertEquals("clave-1", primera.getString("clientSaleId"))
        assertEquals("MIXED", primera.getString("forma"))
        assertEquals(1500.0, primera.getDouble("total"), 0.001)
        assertTrue(primera.getString("razon").contains("482913"))
        assertEquals("clave-2", lista.getJSONObject(1).getString("clientSaleId"))
    }

    @Test
    fun delApartadoSeLeenLasButacas() {
        val a = TaquillaApartados.apartadoDe("""{"holdIds":["h1"],"seatIds":["A1"],"ttlSeconds":300}""", 0L)!!
        assertEquals(listOf("A1"), a.butacas)
        val general = TaquillaApartados.apartadoDe("""{"holdIds":["h1"],"seatIds":[],"ttlSeconds":300}""", 0L)!!
        assertEquals(emptyList<String>(), general.butacas)
        assertEquals(null, TaquillaApartados.apartadoDe("""{"holdIds":["h1"],"ttlSeconds":300}""", 0L)!!.butacas)
    }

    private val sinBoleto = DevolucionPendiente(
        id = "clave-1", publicId = null, monto = 3000.0, efectivo = 0.0, tarjeta = 3000.0, moneda = "MXN",
        origen = OrigenDeDevolucion.COBRADO_SIN_BOLETO, creadaIso = "2026-12-26T01:00:00.000Z",
        referencia = "482913", sessionId = "s1", motivo = "El apartado venció y los lugares ya no están libres.",
    )

    @Test
    fun marcarDevueltoPideLaReferenciaDeLaDevolucionYLaDelCobroOElMotivo() {
        assertFalse(puedeMarcarDevuelta(sinBoleto, "", "", ""))
        assertTrue(puedeMarcarDevuelta(sinBoleto, "991", "", ""))
        val sinReferencia = sinBoleto.copy(referencia = null)
        assertFalse(puedeMarcarDevuelta(sinReferencia, "991", "", ""))
        assertTrue(puedeMarcarDevuelta(sinReferencia, "991", "", "no imprimió"))
        val delCajonDelApi = sinBoleto.copy(tarjeta = 0.0, efectivo = 3000.0, origen = OrigenDeDevolucion.SERVIDOR)
        assertFalse("en efectivo también se pide el motivo", puedeMarcarDevuelta(delCajonDelApi, "", "", ""))
        assertTrue(puedeMarcarDevuelta(delCajonDelApi, "", "", "se le dio al cliente"))
        // Del cajón no hay operación en la terminal: basta el motivo. A la tarjeta sin referencia, también.
        assertFalse(puedeMarcarDevuelta(sinBoleto, "", "", "", delCajon = true))
        assertTrue(puedeMarcarDevuelta(sinBoleto, "", "", "se dio en efectivo", delCajon = true))
        assertTrue(puedeMarcarDevuelta(sinBoleto, "", "", "no imprimió", delCajon = false))
        // En mixto, sin la parte en efectivo confirmada no hay cifra para la terminal.
        assertEquals(300.0, CobroConTerminal.parteDeTarjeta(MetodoPago.MIXTO, 500.0, 200.0, 100.0)!!, 0.001)
        assertNull(CobroConTerminal.parteDeTarjeta(MetodoPago.MIXTO, 500.0, null, 100.0))
        assertNull(CobroConTerminal.parteDeTarjeta(MetodoPago.MIXTO, 500.0, 0.0, 100.0))
        assertEquals(0.0, CobroConTerminal.parteDeTarjeta(MetodoPago.MIXTO, 500.0, null, 500.0)!!, 0.001)
    }

    @Test
    fun laPantallaDiceQuePasoYDondeDevolver() {
        assertEquals(
            "El apartado venció y los lugares ya no están libres. Devuelve en la terminal (ref. 482913) y anota la devolución.",
            explicacionDeDevolucion(sinBoleto, "otra"),
        )
    }

    @Test
    fun elCorteConservaLoAbiertoYLoDevueltoDeEsteTurno() {
        val gerente = sinBoleto.copy(id = "g", paraGerente = true, sessionId = "s0")
        val devueltaHoy = sinBoleto.copy(id = "h", devueltoIso = "2026-12-26T02:00:00.000Z", referenciaDevolucion = "991")
        val devueltaAyer = devueltaHoy.copy(id = "a", sessionId = "s0")
        val casos = casosDelCorte(listOf(sinBoleto, gerente, devueltaHoy, devueltaAyer), "s1")
        assertEquals(listOf("clave-1", "g", "h"), casos.map { it.id })
        assertEquals("Lo resuelve el gerente", estadoDeDevolucion(gerente))
        assertEquals("Devuelto · ref. 991", estadoDeDevolucion(devueltaHoy))
    }

    @Test
    fun laTerminalDesconocidaSeReconoceCon400Con404YConSuCodigo() {
        assertTrue(esTerminalDesconocida(400, null, "Terminal no encontrada"))
        assertTrue(esTerminalDesconocida(404, null, "Terminal not found"))
        assertTrue(esTerminalDesconocida(400, "TERMINAL_NOT_FOUND", "Otra cosa"))
        assertTrue(esTerminalDesconocida(404, "TERMINAL_NOT_FOUND", null))
        assertFalse(esTerminalDesconocida(500, "TERMINAL_NOT_FOUND", "Terminal no encontrada"))
        assertFalse(esTerminalDesconocida(404, "FUNCION_NOT_FOUND", "Función no encontrada"))
    }

    @Test
    fun loQueFaltaPorDevolverSeLeeDelServidor() {
        val filas = parseVentasDeCaja(
            """{"ventas":[{"clientSaleId":"a","estado":"POR_DEVOLVER","monto":3000,"porDevolver":2000},
                {"clientSaleId":"b","estado":"POR_DEVOLVER","monto":3000,"porDevolver":null}]}""",
        )
        assertEquals(2000.0, filas[0].porDevolver!!, 0.001)
        assertNull(filas[1].porDevolver)
    }

    @Test
    fun lasInicialesNoCuentanLosConectores() {
        assertEquals("CP", iniciales("Cajero de Prueba"))
        assertEquals("AC", iniciales("Ana de la Cruz"))
    }
}
