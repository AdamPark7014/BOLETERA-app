package mx.boletera.mobile.data

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** La terminal ya cobró y la venta no se registró: el caso queda guardado con lo necesario y no se pierde. */
class TaquillaCobradoSinBoletoTest {

    private class Memoria : AlmacenDeDevoluciones {
        var json: String? = null
        override fun leer(): String? = json
        override fun escribir(json: String) {
            this.json = json
        }
    }

    @Test
    fun marcarDevueltoConservaElRegistro() {
        val almacen = Memoria()
        val lista = DevolucionesPendientes(almacen)
        val tarjeta = InstantaneaDeVenta(forma = MetodoPago.TARJETA, totalEsperado = 500.0, tarjeta = 500.0)
        lista.agregar(cobradoSinBoleto(tarjeta, "MXN", "4821", "v1", "t", "s", "2026-12-25T10:00:00.000Z"))
        lista.agregar(cobradoSinBoleto(tarjeta, "MXN", "", "v2", "t", "s", "2026-12-25T11:00:00.000Z"))
        lista.marcarDevuelto("v1", " 9911 ", "2026-12-25T12:00:00.000Z")
        lista.dejarAlGerente("v2")
        assertTrue(lista.porHacer().isEmpty())
        assertFalse(lista.hayPendientes())
        val (uno, dos) = DevolucionesPendientes(almacen).leer()
        assertEquals("9911", uno.referenciaDevolucion)
        assertEquals("2026-12-25T12:00:00.000Z", uno.devueltoIso)
        assertTrue(dos.paraGerente)
        assertNull(dos.devueltoIso)
    }

    @Test
    fun otraOrganizacionNoVeNiTocaLaDevolucion() {
        val almacen = Memoria()
        val tarjeta = InstantaneaDeVenta(forma = MetodoPago.TARJETA, totalEsperado = 500.0, tarjeta = 500.0)
        DevolucionesPendientes(almacen, "org1").agregar(cobradoSinBoleto(tarjeta, "MXN", "4821", "v1", "t", "s", "2026-12-25T10:00:00.000Z"))
        val otra = DevolucionesPendientes(almacen, "org2")
        assertTrue(otra.leer().isEmpty())
        otra.marcarDevuelto("v1", "9911", "2026-12-25T12:00:00.000Z")
        otra.resolver("v1")
        val propia = DevolucionesPendientes(almacen, "org1").leer().single()
        assertEquals("org1", propia.organizationId)
        assertNull(propia.devueltoIso)
    }

    @Test
    fun elRepartoEscritoDaUnaDevolucionPorParte() {
        val lista = DevolucionesPendientes(Memoria())
        val tarjeta = InstantaneaDeVenta(forma = MetodoPago.TARJETA, totalEsperado = 500.0, tarjeta = 500.0)
        lista.agregar(cobradoSinBoleto(tarjeta, "MXN", "4821", "v1", "t", "s", "2026-12-25T10:00:00.000Z").copy(mixtoSinReparto = true))
        assertFalse(CobroConTerminal.repartoCuadra(200.0, 200.0, 500.0))
        assertFalse(CobroConTerminal.repartoCuadra(500.0, CobroConTerminal.parteTecleada(""), 500.0))
        assertTrue(CobroConTerminal.repartoCuadra(CobroConTerminal.parteTecleada("200"), CobroConTerminal.parteTecleada("300"), 500.0))
        assertNull(CobroConTerminal.parteTecleada("0"))

        val dos = lista.prepararEnvio("v1", null, null, 200.0 to 300.0)!!
        val cuerpos = CobroConTerminal.cuerposDevolver(dos, "t", "991", "se revisó", "1234")
        assertEquals(listOf(200.0, 300.0), cuerpos.map { it.getDouble("monto") })
        assertEquals(listOf(true, false), cuerpos.map { it.getBoolean("delCajon") })
        assertEquals(listOf("MIXED", "MIXED"), cuerpos.map { it.getString("forma") })
        // Cómo se cobró viaja en las dos.
        assertEquals(listOf(200.0, 200.0), cuerpos.map { it.getDouble("cobroEfectivo") })
        assertEquals(listOf(300.0, 300.0), cuerpos.map { it.getDouble("cobroTarjeta") })
    }

    @Test
    fun laComaDecimalNoSeLeeComoMiles() {
        assertEquals(1500.5, CobroConTerminal.montoTecleado("1500,50")!!, 0.001)
        assertEquals(1500.0, CobroConTerminal.montoTecleado("1,500")!!, 0.001)
        assertEquals(1500.5, CobroConTerminal.montoTecleado("1.500,50")!!, 0.001)
        assertEquals(1500.5, CobroConTerminal.montoTecleado("1,500.50")!!, 0.001)
    }

    @Test
    fun elRepartoDelApiSeTomaTalCualYConLlavesNuevas() {
        val lista = DevolucionesPendientes(Memoria())
        val tarjeta = InstantaneaDeVenta(forma = MetodoPago.TARJETA, totalEsperado = 500.0, tarjeta = 500.0)
        lista.agregar(cobradoSinBoleto(tarjeta, "MXN", "4821", "v1", "t", "s", "2026-12-25T10:00:00.000Z").copy(mixtoSinReparto = true))
        lista.prepararEnvio("v1", null, null)
        lista.soltar("v1")
        lista.actualizarReparto("v1", 500.0, 200.0, 300.0)
        val con = lista.leer().single()
        assertEquals(200.0, con.efectivo, 0.001)
        assertEquals(300.0, con.tarjeta, 0.001)
        assertNull(con.devolucionId)
        assertFalse(con.seReparteAMano)
        // Otra cifra es otra devolución: la llave no se reusa.
        lista.prepararEnvio("v1", false, null)
        lista.soltar("v1")
        lista.actualizarCifra("v1", 300.0)
        assertNull(lista.leer().single().devolucionId)
    }

    @Test
    fun loAnotadoSinConexionSubeSinPinYDiceEnQueTurno() {
        val lista = DevolucionesPendientes(Memoria())
        val tarjeta = InstantaneaDeVenta(forma = MetodoPago.TARJETA, totalEsperado = 500.0, tarjeta = 500.0)
        lista.agregar(cobradoSinBoleto(tarjeta, "MXN", "4821", "v1", "t", "s", "2026-12-25T10:00:00.000Z"))
        lista.prepararEnvio("v1", false, null)
        lista.entregadaEn("v1", "turno-2")
        val cuerpo = CobroConTerminal.cuerposDevolver(lista.leer().single(), "t", "991", "", "", sinConexion = true).single()
        assertTrue(cuerpo.getBoolean("anotadaSinRed"))
        assertEquals("turno-2", cuerpo.getString("devueltaEnTurno"))
        assertFalse(cuerpo.has("managerPin"))
        assertFalse(cuerpo.has("motivo"))
        // Con PIN no es una subida sin conexión.
        assertFalse(CobroConTerminal.cuerposDevolver(lista.leer().single(), "t", "991", "x", "1234", sinConexion = true).single().has("anotadaSinRed"))
    }

    @Test
    fun unaVentaNoTieneDosDevolucionesAbiertas() {
        val lista = DevolucionesPendientes(Memoria())
        val tarjeta = InstantaneaDeVenta(forma = MetodoPago.TARJETA, totalEsperado = 500.0, tarjeta = 500.0)
        val propia = cobradoSinBoleto(tarjeta, "MXN", "4821", "v1", "t", "s", "2026-12-25T10:00:00.000Z")
        lista.agregar(propia)
        // La del folio del servidor es el mismo dinero.
        assertEquals(1, lista.agregar(propia.copy(id = "ORD-9")).size)
        // Cerrada la primera, el dinero nuevo sí es otra.
        lista.marcarDevuelto("v1", "9911", "2026-12-25T12:00:00.000Z")
        assertEquals(2, lista.agregar(propia.copy(id = "ORD-9")).size)
    }

    @Test
    fun quedaEnLaListaConLoNecesarioParaRegistrarloDespues() {
        val mixta = InstantaneaDeVenta(forma = MetodoPago.MIXTO, totalEsperado = 500.0, tarjeta = 260.0, efectivoRecibido = 240.0)
        val d = cobradoSinBoleto(mixta, "MXN", " 4821 ", "venta-1", "terminal-1", "turno-1", "2026-12-25T10:00:00.000Z")
        assertEquals(OrigenDeDevolucion.COBRADO_SIN_BOLETO, d.origen)
        assertEquals(500.0, d.monto, 0.001)
        assertEquals(260.0, d.tarjeta, 0.001)
        assertEquals(240.0, d.efectivo, 0.001)

        val almacen = Memoria()
        val lista = DevolucionesPendientes(almacen)
        lista.agregar(d)
        // El mismo cobro no se anota dos veces.
        assertEquals(1, lista.agregar(d).size)

        val guardada = JSONArray(almacen.json).getJSONObject(0)
        assertEquals("venta-1", guardada.getString("clientSaleId"))
        assertEquals("terminal-1", guardada.getString("terminalId"))
        assertEquals("turno-1", guardada.getString("sessionId"))
        assertEquals("4821", guardada.getString("reference"))
        assertEquals("MXN", guardada.getString("currency"))
        assertEquals(500.0, guardada.getDouble("amount"), 0.001)

        // Sobrevive a cerrar la app: se vuelve a leer igual.
        val leida = DevolucionesPendientes(almacen).leer().single()
        assertEquals(d, leida)

        val textos = textosDeDevolucion(leida) { "$$it" }
        assertEquals("Cobrado sin boleto: devuelve en la terminal", textos.titulo)
        assertEquals("Referencia de la terminal: 4821", textos.folio)
        assertTrue(textos.lineas.any { it.startsWith("Tarjeta") && it.contains("anula el cobro en la terminal") })
    }

    @Test
    fun sinReferenciaNoSeInventaYLasDeAntesSeSiguenLeyendo() {
        val tarjeta = InstantaneaDeVenta(forma = MetodoPago.TARJETA, totalEsperado = 500.0, tarjeta = 500.0)
        assertNull(cobradoSinBoleto(tarjeta, "MXN", "", "v2", "t", "s", "2026-12-25T10:00:00.000Z").referencia)

        val vieja = """[{"id":"BT-1","publicId":"BT-1","amount":10,"cash":10,"card":0,"currency":"MXN","origin":"SERVER","createdAt":"2026-12-01T00:00:00.000Z"}]"""
        val leida = DevolucionesPendientes(Memoria().also { it.json = vieja }).leer().single()
        assertEquals(OrigenDeDevolucion.SERVIDOR, leida.origen)
        assertNull(leida.clientSaleId)
    }

    @Test
    fun alVolverAApartarSeMandanLosApartadosAnteriores() {
        val sin = TaquillaApartados.cuerpoApartar("t", "s", "e", "o", 2)
        assertFalse(sin.has("heredaDe"))
        val con = TaquillaApartados.cuerpoApartar("t", "s", "e", "o", 2, emptyList(), listOf("h1", "h2"))
        assertEquals("""["h1","h2"]""", con.getJSONArray("heredaDe").toString())
    }
}
