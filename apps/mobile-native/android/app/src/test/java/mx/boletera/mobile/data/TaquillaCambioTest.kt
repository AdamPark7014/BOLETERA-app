package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Cambio de boletos en la taquilla: cuerpo del POST, lectura de la respuesta y la regla de la diferencia (a favor y en contra). */
class TaquillaCambioTest {

    @Test
    fun cuerpo_mandaOrdenTurnoTerminalPinYEfectivo() {
        val c = cuerpoDeCambio("o1", "s1", "t1", "z2", 3, "1234")
        assertEquals("o1", c.getString("orderId"))
        assertEquals("s1", c.getString("sessionId"))
        assertEquals("t1", c.getString("terminalId"))
        assertEquals("CASH", c.getString("paymentMethod"))
        assertEquals("1234", c.getString("managerPin"))
        assertEquals("z2", c.getString("newOfferId"))
        assertEquals(3, c.getInt("quantity"))
    }

    @Test
    fun cuerpo_sinZonaNueva_noManda_newOfferId_yElServidorUsaLaMisma() {
        val c = cuerpoDeCambio("o1", "s1", "t1", null, 2, "1234")
        assertFalse(c.has("newOfferId"))
        val vacia = cuerpoDeCambio("o1", "s1", "t1", "  ", 2, "1234")
        assertFalse(vacia.has("newOfferId"))
    }

    @Test
    fun cuerpo_nuncaMandaCajero_loPoneElServidorConLaSesion() {
        // cashierId sale del token del servidor: mandarlo desde el teléfono no sirve y no debe viajar.
        val c = cuerpoDeCambio("o1", "s1", "t1", null, 1, "1234")
        assertFalse(c.has("cashierId"))
    }

    @Test
    fun parse_diferenciaAFavorDeLaCaja_elClientePaga() {
        val r = parseCambio("""{"orderId":"n1","publicId":"ORD-NEW","total":700,"previousTotal":500,"delta":200}""")
        assertNotNull(r)
        r!!
        assertEquals("n1", r.orderId)
        assertEquals("ORD-NEW", r.folioNuevo)
        assertEquals(700.0, r.totalNuevo, 0.001)
        assertEquals(500.0, r.totalAnterior, 0.001)
        assertEquals(200.0, r.diferencia, 0.001)
        assertEquals(SentidoDeDiferencia.COBRAR, sentidoDeDiferencia(r.diferencia))
    }

    @Test
    fun parse_diferenciaEnContra_seDevuelveAlCliente() {
        val r = parseCambio("""{"orderId":"n1","publicId":"ORD-NEW","total":"300.00","previousTotal":"500.00","delta":-200}""")!!
        assertEquals(-200.0, r.diferencia, 0.001)
        assertEquals(SentidoDeDiferencia.DEVOLVER, sentidoDeDiferencia(r.diferencia))
        assertEquals("Devuelve al cliente", etiquetaDeDiferencia(r.diferencia))
    }

    @Test
    fun parse_sinDelta_secalculaConLosDosTotales() {
        val r = parseCambio("""{"orderId":"n1","total":450.5,"previousTotal":500}""")!!
        assertEquals(-49.5, r.diferencia, 0.001)
        // Sin folio público se usa el id de la orden, para que la pantalla nunca enseñe un folio vacío.
        assertEquals("n1", r.folioNuevo)
    }

    @Test
    fun parse_sinOrdenNueva_noInventaElCambio() {
        assertNull(parseCambio("""{"total":100,"delta":0}"""))
        assertNull(parseCambio("""{"orderId":"n1"}"""))
    }

    @Test
    fun parse_enlaceInvalido_seDescarta() {
        val r = parseCambio("""{"orderId":"n1","total":100,"previousTotal":100,"delta":0,"shareUrl":"javascript:alert(1)"}""")!!
        assertNull(r.enlace)
    }

    @Test
    fun diferenciaCero_oCentavosDeRedondeo_esSinDiferencia() {
        assertEquals(SentidoDeDiferencia.IGUAL, sentidoDeDiferencia(0.0))
        assertEquals(SentidoDeDiferencia.IGUAL, sentidoDeDiferencia(0.001))
        assertEquals(SentidoDeDiferencia.IGUAL, sentidoDeDiferencia(-0.002))
        assertEquals("Sin diferencia", etiquetaDeDiferencia(0.0))
        assertEquals("Cobra al cliente", etiquetaDeDiferencia(0.01))
    }

    @Test
    fun puedeCambiar_pideElPinDeCuatroDigitosYAlMenosUnBoleto() {
        assertFalse(puedeCambiar("", 1))
        assertFalse(puedeCambiar("123", 1))
        assertFalse(puedeCambiar("1234", 0))
        assertTrue(puedeCambiar("1234", 1))
        assertTrue(puedeCambiar("12345678", 5))
    }

    @Test
    fun funcionDeLaVenta_buscaPorTituloSinImportarMayusculasNiEspacios() {
        val a = PosFuncion("e1", "Gran Concierto", "2026-12-24T20:00:00Z", "Foro", emptyList(), emptyList())
        val b = PosFuncion("e2", "Otro Evento", "2026-12-25T20:00:00Z", "Foro", emptyList(), emptyList())
        assertEquals("e1", funcionDeLaVenta(listOf(a, b), "  gran concierto ")?.id)
        assertNull(funcionDeLaVenta(listOf(a, b), "No existe"))
        assertNull(funcionDeLaVenta(listOf(a, b), ""))
    }

    @Test
    fun zonasParaCambio_omiteLasAgotadas_yElTopeSigueLosLugaresLibres() {
        val libre = PosOferta("z1", "General", 500.0, 40, true)
        val agotada = PosOferta("z2", "VIP", 900.0, 0, true)
        val cerrada = PosOferta("z3", "Palco", 1200.0, 10, false)
        val f = PosFuncion("e1", "Concierto", "2026-12-24T20:00:00Z", "Foro", listOf(libre, agotada, cerrada), emptyList())
        assertEquals(listOf("z1"), zonasParaCambio(f).map { it.id })
        assertTrue(zonasParaCambio(null).isEmpty())
        assertEquals(40, maximoParaCambio(libre))
        assertEquals(99, maximoParaCambio(null))
        assertEquals(1, maximoParaCambio(PosOferta("z4", "Última", 100.0, 0, true)))
    }

    @Test
    fun mensajesDelServidor_seDicenEnPalabrasDeVentanilla() {
        assertEquals(
            "Esta venta es de otro cajero. Solo quien la cobró puede cambiarla.",
            mensajeDeFallaDeCambio(403, "Order belongs to another cashier"),
        )
        assertEquals("Solo se pueden cambiar ventas de este turno.", mensajeDeFallaDeCambio(400, "Can only void sales from the current shift"))
        assertEquals("PIN incorrecto. Quedan 2 intentos.", mensajeDeFallaDeCambio(403, "PIN incorrecto. Quedan 2 intentos."))
        assertEquals("Solo se cambian ventas hechas en taquilla.", mensajeDeFallaDeCambio(403, "Only taquilla orders can be voided here"))
        assertEquals(
            "Esta venta ya no se puede cambiar: ya está anulada, cambiada o reembolsada.",
            mensajeDeFallaDeCambio(400, "Completed order required"),
        )
        assertEquals("Abre tu turno para hacer el cambio.", mensajeDeFallaDeCambio(400, "Active session required to void"))
        assertNull(mensajeDeFallaDeCambio(500, "boom"))
    }

    // ── Retiro de caja: no más de lo que debe haber ──

    @Test
    fun retiro_masDeLoQueHayEnCaja_seAvisa_yMenosOIgualPasa() {
        assertNull(errorDeRetiro(500.0, 500.0))
        assertNull(errorDeRetiro(499.99, 500.0))
        assertNotNull(errorDeRetiro(500.01, 500.0))
        assertTrue(errorDeRetiro(900.0, 500.0)!!.contains("500"))
    }

    @Test
    fun retiro_sinMontoOSinSaberLaCaja_noBloquea_elServidorDecide() {
        assertNull(errorDeRetiro(null, 500.0))
        assertNull(errorDeRetiro(0.0, 500.0))
        assertNull(errorDeRetiro(300.0, null))
    }
}
