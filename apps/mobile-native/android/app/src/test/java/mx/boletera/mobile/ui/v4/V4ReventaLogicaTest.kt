package mx.boletera.mobile.ui.v4

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class V4ReventaLogicaTest {

    @Test
    fun totalSoloConElCargoQueMandaElApi() {
        assertEquals(1_030.0, V4ReventaLogica.totalAPagar(1_000.0, 30.0)!!, 0.0001)
        assertEquals(1_000.0, V4ReventaLogica.totalAPagar(1_000.0, 0.0)!!, 0.0001)
        assertNull(V4ReventaLogica.totalAPagar(1_000.0, null))
        assertNull(V4ReventaLogica.totalAPagar(1_000.0, -5.0))
        assertNull(V4ReventaLogica.totalAPagar(1_000.0, Double.NaN))
        assertNull(V4ReventaLogica.totalAPagar(1_000.0, Double.POSITIVE_INFINITY))
    }

    @Test
    fun estadosDelAnuncioEnEspanolYSuColor() {
        assertEquals("En venta", V4ReventaLogica.etiquetaDeEstado("ACTIVE"))
        assertEquals("En venta", V4ReventaLogica.etiquetaDeEstado(null))
        assertEquals("Vendido", V4ReventaLogica.etiquetaDeEstado("sold"))
        assertEquals("Quitado de la venta", V4ReventaLogica.etiquetaDeEstado("CANCELLED"))
        assertEquals("Retirado", V4ReventaLogica.etiquetaDeEstado("DELISTED"))
        assertEquals("Venció", V4ReventaLogica.etiquetaDeEstado("EXPIRED"))
        assertEquals("En proceso de compra", V4ReventaLogica.etiquetaDeEstado("PENDING"))
        assertEquals("Raro", V4ReventaLogica.etiquetaDeEstado("RARO"))
        assertEquals(V4TonoDeVenta.Ok, V4ReventaLogica.tonoDeEstado("ACTIVE"))
        assertEquals(V4TonoDeVenta.Info, V4ReventaLogica.tonoDeEstado("SOLD"))
        assertEquals(V4TonoDeVenta.Atencion, V4ReventaLogica.tonoDeEstado("RESERVED"))
        assertEquals(V4TonoDeVenta.Neutro, V4ReventaLogica.tonoDeEstado("CANCELLED"))
    }

    @Test
    fun soloSeQuitaLoQueSigueEnVenta() {
        assertTrue(V4ReventaLogica.estaActiva("ACTIVE"))
        assertTrue(V4ReventaLogica.estaActiva("listed"))
        assertTrue(V4ReventaLogica.estaActiva(null))
        assertFalse(V4ReventaLogica.estaActiva("SOLD"))
        assertFalse(V4ReventaLogica.estaActiva("CANCELLED"))
        assertFalse(V4ReventaLogica.estaActiva("EXPIRED"))
    }

    @Test
    fun elDepositoSoloSeEnsenaCuandoExiste() {
        assertNull(V4ReventaLogica.etiquetaDeDeposito(null))
        assertNull(V4ReventaLogica.etiquetaDeDeposito("  "))
        assertEquals("Depositado", V4ReventaLogica.etiquetaDeDeposito("PAID"))
        assertEquals("Depósito en proceso", V4ReventaLogica.etiquetaDeDeposito("pending"))
        assertEquals("Depósito con problema: escríbenos", V4ReventaLogica.etiquetaDeDeposito("FAILED"))
        assertTrue(V4ReventaLogica.depositado("PAID"))
        assertFalse(V4ReventaLogica.depositado("PENDING"))
        assertTrue(V4ReventaLogica.depositoConProblema("FAILED"))
        assertEquals("Recibes $850", V4ReventaLogica.lineaDeRecibes(850.0) { "$" + it.toInt() })
        assertNull(V4ReventaLogica.lineaDeRecibes(null) { it.toString() })
        assertNull(V4ReventaLogica.lineaDeRecibes(0.0) { it.toString() })
    }

    @Test
    fun avisaDeLaClabeSoloAQuienYaVendioYNoCobra() {
        val vendidaSinDeposito = listOf<Pair<String?, String?>>("SOLD" to null)
        assertTrue(V4ReventaLogica.requiereClabe(vendidaSinDeposito, clabeGuardada = false))
        assertFalse(V4ReventaLogica.requiereClabe(vendidaSinDeposito, clabeGuardada = true))
        assertFalse(V4ReventaLogica.requiereClabe(listOf("SOLD" to "PAID"), clabeGuardada = false))
        assertFalse(V4ReventaLogica.requiereClabe(listOf("ACTIVE" to null), clabeGuardada = false))
        assertFalse(V4ReventaLogica.requiereClabe(emptyList(), clabeGuardada = false))
    }

    @Test
    fun elPagoSeLeeDelEstadoDeLaOrden() {
        assertEquals(V4ResultadoDePago.Pagada, V4ReventaLogica.resultadoDePago("COMPLETED"))
        assertEquals(V4ResultadoDePago.Fallida, V4ReventaLogica.resultadoDePago("failed"))
        assertEquals(V4ResultadoDePago.Fallida, V4ReventaLogica.resultadoDePago("CANCELLED"))
        assertEquals(V4ResultadoDePago.Fallida, V4ReventaLogica.resultadoDePago("EXPIRED"))
        assertEquals(V4ResultadoDePago.Devolucion, V4ReventaLogica.resultadoDePago("PENDING_REFUND"))
        assertEquals(V4ResultadoDePago.Devolucion, V4ReventaLogica.resultadoDePago("REFUNDED"))
        assertEquals(V4ResultadoDePago.Pendiente, V4ReventaLogica.resultadoDePago("PENDING"))
        assertEquals(V4ResultadoDePago.Pendiente, V4ReventaLogica.resultadoDePago(null))
    }

    @Test
    fun elPasoDeLaHojaSigueLaCompra() {
        fun paso(comprando: Boolean = false, error: String? = null, estado: String? = null, hay: Boolean = false, seg: Int = 0) =
            V4ReventaLogica.paso(comprando, error, estado, hay, seg)
        assertEquals(V4PasoDeCompra.Confirmar, paso())
        assertEquals(V4PasoDeCompra.Iniciando, paso(comprando = true))
        assertEquals(V4PasoDeCompra.Iniciando, paso(comprando = true, error = "x", hay = true))
        assertEquals(V4PasoDeCompra.Fallo, paso(error = "El anuncio ya no está disponible."))
        assertEquals(V4PasoDeCompra.Esperando, paso(estado = "PENDING", hay = true, seg = 10))
        assertEquals(V4PasoDeCompra.Esperando, paso(estado = "PENDING", hay = true, seg = 119))
        assertEquals(V4PasoDeCompra.SinRespuesta, paso(estado = "PENDING", hay = true, seg = 120))
        assertEquals(V4PasoDeCompra.Pagada, paso(estado = "COMPLETED", hay = true, seg = 500))
        assertEquals(V4PasoDeCompra.Fallo, paso(estado = "FAILED", hay = true))
        assertEquals(V4PasoDeCompra.Devolucion, paso(estado = "PENDING_REFUND", hay = true))
    }

    @Test
    fun elPrecioSeLimpiaComoEnIphone() {
        assertEquals("850", V4ReventaLogica.precioLimpio("850"))
        assertEquals("850.50", V4ReventaLogica.precioLimpio("850.50"))
        assertEquals("850.50", V4ReventaLogica.precioLimpio("850,50"))
        assertEquals("1200", V4ReventaLogica.precioLimpio("1,200"))
        assertEquals("1200.5", V4ReventaLogica.precioLimpio("1,200.5"))
        assertEquals("0.5", V4ReventaLogica.precioLimpio(".5"))
        assertEquals("12.34", V4ReventaLogica.precioLimpio("12.345"))
        assertEquals("1234567", V4ReventaLogica.precioLimpio("123456789"))
        assertEquals("85", V4ReventaLogica.precioLimpio("8a5"))
        assertEquals("", V4ReventaLogica.precioLimpio("abc"))
        assertEquals(850.5, V4ReventaLogica.precio("850.50")!!, 0.0001)
        assertNull(V4ReventaLogica.precio(""))
        assertNull(V4ReventaLogica.precio("0"))
        assertNull(V4ReventaLogica.precio("0.00"))
    }

    @Test
    fun laPaginaDePagoSeAbreSoloSiEsSegura() {
        assertEquals("https://banco.example/pagar/1", V4ReventaLogica.urlDePago(" https://banco.example/pagar/1 ", "https://web.example"))
        assertEquals("https://web.example/pagar/abc", V4ReventaLogica.urlDePago("/pagar/abc", "https://web.example/"))
        assertNull(V4ReventaLogica.urlDePago("//malo.example/x", "https://web.example"))
        assertNull(V4ReventaLogica.urlDePago("javascript:alert(1)", "https://web.example"))
        assertNull(V4ReventaLogica.urlDePago(null, "https://web.example"))
        assertTrue(V4ReventaLogica.faltaLaPaginaDePago("PENDING", null))
        assertTrue(V4ReventaLogica.faltaLaPaginaDePago(null, " "))
        assertFalse(V4ReventaLogica.faltaLaPaginaDePago("PENDING", "https://banco.example"))
        assertFalse(V4ReventaLogica.faltaLaPaginaDePago("COMPLETED", null))
    }

    @Test
    fun elErrorDeLaClabeEsperaAQueSeIntenteOLleguea18() {
        assertNull(V4ReventaLogica.errorDeClabe("", intentado = false))
        assertNull(V4ReventaLogica.errorDeClabe("1234", intentado = false))
        assertEquals("Escribe tu CLABE de 18 dígitos.", V4ReventaLogica.errorDeClabe("", intentado = true))
        assertEquals("La CLABE tiene 18 dígitos (llevas 4).", V4ReventaLogica.errorDeClabe("1234", intentado = true))
        assertNull(V4ReventaLogica.errorDeClabe("002010077777777771", intentado = true))
        assertTrue(V4ReventaLogica.errorDeClabe("002010077777777772", intentado = false)!!.startsWith("Esa CLABE no es válida"))
    }

    @Test
    fun laClabeSeValidaConSuDigitoDeControl() {
        // Ejemplo público de Banxico: 00201007777777777 + dígito de control 1.
        assertEquals(1, V4ReventaLogica.digitoDeControl("00201007777777777"))
        assertTrue(V4ReventaLogica.clabeValida("002010077777777771"))
        assertFalse(V4ReventaLogica.clabeValida("002010077777777772"))
        assertFalse(V4ReventaLogica.clabeValida("00201007777777777"))
        assertEquals("002010077777777771", V4ReventaLogica.clabeLimpia("0020 1007 7777 7777 71 99"))
        assertNull(V4ReventaLogica.mensajeDeClabe(""))
        assertNull(V4ReventaLogica.mensajeDeClabe("002010077777777771"))
        assertEquals("La CLABE tiene 18 dígitos (llevas 5).", V4ReventaLogica.mensajeDeClabe("12345"))
        assertEquals(
            "Esa CLABE no es válida: el dígito verificador no coincide. Revísala en tu app bancaria.",
            V4ReventaLogica.mensajeDeClabe("002010077777777772"),
        )
        assertNull(V4ReventaLogica.digitoDeControl("123"))
    }

    @Test
    fun noSeCobroNadaSoloConElServidorDiciendoFailedOCancelled() {
        assertTrue(V4ReventaLogica.mensajeDePagoFallido("FAILED").contains("No se cobró nada"))
        assertTrue(V4ReventaLogica.mensajeDePagoFallido("cancelled").contains("No se cobró nada"))
        listOf("EXPIRED", "PENDING", "", null).forEach {
            val m = V4ReventaLogica.mensajeDePagoFallido(it)
            assertFalse(m, m.contains("cobró"))
            assertTrue(m.contains("Revisa Mis boletos"))
        }
    }
}
