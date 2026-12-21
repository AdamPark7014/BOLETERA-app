package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Ronda 7 del capataz, dinero de la taquilla (A6-TAQUILLA-01 a 04). Contrato de `POST taquilla/checkout` del API de
 * 19-12-2026: exige un turno ACTIVO del cajero en esa terminal, el cambio lo calcula el servidor con el total de la orden y,
 * en el pago mixto, si las partes no suman el servidor ajusta el efectivo y lo dice en `cashDue`.
 */
class TaquillaRonda7Test {

    // ── Una cotización no es la orden: nunca «confirmado» ──

    @Test
    fun ningunTextoLlamaConfirmadoPorElServidorALaCotizacion() {
        val textos = listOf(
            TotalConfirmado.CONFIRMANDO, TotalConfirmado.NO_SE_PUDO, TotalConfirmado.BOTON_CONFIRMANDO,
            TotalConfirmado.BOTON_SIN_CONFIRMAR, TotalConfirmado.FALTA_CONFIRMAR, TotalConfirmado.ESPERA,
            TotalConfirmado.NO_SUMAN, TotalConfirmado.CALCULADO, TotalConfirmado.CALCULADO_CORTO, TotalConfirmado.LA_ORDEN_MANDA,
            TotalConfirmado.cambioMientrasConfirmaba(450.0, 502.20),
            TotalConfirmado.avisoDeCambio(502.20, 450.0, 450.0, esParteDeTarjeta = false),
        )
        textos.forEach { t ->
            assertFalse("«$t» llama confirmado a una cotización", t.lowercase().contains("confirmad"))
            assertFalse("«$t» dice que el servidor confirmó", t.lowercase().contains("confirmó"))
        }
        assertTrue(TotalConfirmado.CALCULADO.contains("orden"))
    }

    // ── Cambio = entregado − total de la ORDEN, contrastado con el del servidor ──

    @Test
    fun elCambioSaleDeLaOrdenAunqueElServidorViejoDigaOtraCosa() {
        // El caso de la ronda 6: la hoja decía $502.20, la orden fue de $450.00, dio $1,000 y una API vieja contestó $497.80.
        val c = cierreDeVenta(MetodoPago.EFECTIVO, false, 502.20, 450.0, recibido = 1000.0, efectivoMixto = null, cambioServidor = 497.80)
        assertEquals(450.0, c.totalFinal, 0.001)
        assertEquals(550.0, c.cambio!!, 0.001)
        assertTrue(c.servidorDifiere)
        assertEquals(497.80, c.cambioDelServidor!!, 0.001)
        assertNotNull(c.aviso)
        assertTrue(c.aviso!!.contains("\$550.00"))
        // El aviso del servidor distinto se dice UNA sola vez.
        assertEquals(1, Regex("El servidor calculó otro cambio").findAll(c.aviso!!).count())
    }

    @Test
    fun elCambioDelServidorQueCoincideNoAvisaNada() {
        val c = cierreDeVenta(MetodoPago.EFECTIVO, false, 450.0, 450.0, recibido = 1000.0, efectivoMixto = null, cambioServidor = 550.0)
        assertEquals(550.0, c.cambio!!, 0.001)
        assertFalse(c.servidorDifiere)
        assertNull(c.aviso)
    }

    @Test
    fun siLoEntregadoNoAlcanzaFaltaYElCambioEsCero() {
        val c = cierreDeVenta(MetodoPago.EFECTIVO, false, 450.0, 502.20, recibido = 500.0, efectivoMixto = null, cambioServidor = 0.0)
        assertEquals(0.0, c.cambio!!, 0.001)
        assertEquals(2.20, c.falta, 0.001)
    }

    @Test
    fun laCuentaDeLaOrdenSeHaceEnCentavosSinArrastrarFlotantes() {
        val c = cierreDeVenta(MetodoPago.EFECTIVO, false, 0.3, 0.1 + 0.2, recibido = 1.0, efectivoMixto = null, cambioServidor = null)
        assertEquals(0.70, c.cambio!!, 0.0001)
        assertEquals(0.0, c.falta, 0.0001)
    }

    // ── Pago mixto con `cashDue` ──

    @Test
    fun mixtoLaTarjetaYaCobroLoQueSeTeclearonYElServidorAjustaElEfectivo() {
        // Cotizado $502.20: efectivo $100 + tarjeta $402.20. La orden fue de $450.00: la tarjeta ya cobró $402.20 y el
        // efectivo queda en $47.80 (`cashDue`). La persona dio $100: devuelve $52.20.
        val c = cierreDeVenta(
            MetodoPago.MIXTO, false, 502.20, 450.0, recibido = 100.0, efectivoMixto = 100.0, cambioServidor = 52.20, cashDue = 47.80,
        )
        assertEquals(47.80, c.debidoEnEfectivo!!, 0.001)
        assertEquals(52.20, c.cambio!!, 0.001)
        assertEquals(0.0, c.falta, 0.001)
        assertFalse(c.servidorDifiere)
        assertEquals(
            "El total final fue \$450.00 y no \$502.20. La tarjeta ya cobró \$402.20: el efectivo a recibir quedó en \$47.80. " +
                "Devuelve \$52.20 de cambio.",
            c.aviso,
        )
    }

    @Test
    fun mixtoConElTotalMasAltoPideMasEfectivoYDiceCuantoFalta() {
        // La orden subió a $520: la tarjeta ya cobró $402.20; en efectivo ahora se deben $117.80 y la persona dio $100.
        val c = cierreDeVenta(
            MetodoPago.MIXTO, false, 502.20, 520.0, recibido = 100.0, efectivoMixto = 100.0, cambioServidor = 0.0, cashDue = 117.80,
        )
        assertEquals(117.80, c.debidoEnEfectivo!!, 0.001)
        assertEquals(0.0, c.cambio!!, 0.001)
        assertEquals(17.80, c.falta, 0.001)
        assertTrue(c.aviso!!.contains("Faltan \$17.80 por recibir en efectivo."))
    }

    @Test
    fun mixtoQueSumaSinAjusteNoAvisaNada() {
        val c = cierreDeVenta(
            MetodoPago.MIXTO, false, 500.0, 500.0, recibido = 100.0, efectivoMixto = 100.0, cambioServidor = 0.0, cashDue = 100.0,
        )
        assertNull(c.aviso)
        assertEquals(0.0, c.cambio!!, 0.001)
        assertEquals(100.0, c.debidoEnEfectivo!!, 0.001)
    }

    @Test
    fun mixtoConBilleteMayorDevuelveLaDiferenciaContraLoQueDebeElEfectivo() {
        val c = cierreDeVenta(
            MetodoPago.MIXTO, false, 500.0, 500.0, recibido = 200.0, efectivoMixto = 150.0, cambioServidor = 50.0, cashDue = 150.0,
        )
        assertEquals(50.0, c.cambio!!, 0.001)
    }

    @Test
    fun mixtoConCambioDelServidorDistintoManda_laCuentaDeLaOrden() {
        val c = cierreDeVenta(
            MetodoPago.MIXTO, false, 500.0, 500.0, recibido = 200.0, efectivoMixto = 150.0, cambioServidor = 60.0, cashDue = 150.0,
        )
        assertEquals(50.0, c.cambio!!, 0.001)
        assertTrue(c.servidorDifiere)
        assertTrue(c.aviso!!.contains("\$60.00"))
    }

    @Test
    fun mixtoSinCashDueEsLaApiAnteriorYSeConservaSuCuenta() {
        val c = cierreDeVenta(MetodoPago.MIXTO, false, 502.20, 450.0, recibido = 100.0, efectivoMixto = 100.0, cambioServidor = 0.0)
        assertEquals(100.0, c.debidoEnEfectivo!!, 0.001)
        assertEquals(0.0, c.cambio!!, 0.001)
    }

    // ── Tarjeta: un solo total ──

    @Test
    fun conTarjetaLaCuentaNoInventaCambioNiEfectivo() {
        val c = cierreDeVenta(MetodoPago.TARJETA, false, 502.20, 450.0, null, null, cambioServidor = 497.80)
        assertNull(c.cambio)
        assertNull(c.entregado)
        assertNull(c.debidoEnEfectivo)
        assertEquals(450.0, c.totalFinal, 0.001)
    }

    // ── La respuesta del cobro: `cashDue` y partes, todo opcional ──

    @Test
    fun laRespuestaDelCobroDecodificaCashDueYPartes() {
        val c = parsePosCobro(
            """{"orderId":"o1","publicId":"ORD-7K2M-Q9XB-4TNA","total":450,"quantity":1,"paymentMethod":"MIXED","cashDue":47.8,
               "cashReceived":100,"changeGiven":52.2,"status":"COMPLETED",
               "paymentParts":[{"method":"CARD","amount":402.2},{"method":"CASH","amount":47.8}]}""",
        )
        assertEquals("ORD-7K2M-Q9XB-4TNA", c.folio)
        assertEquals(450.0, c.total, 0.001)
        assertEquals(47.8, c.cashDue!!, 0.001)
        assertEquals(52.2, c.cambio!!, 0.001)
        assertEquals("COMPLETED", c.estado)
        assertEquals(listOf("CARD" to 402.2, "CASH" to 47.8), c.partes)
    }

    @Test
    fun unaApiAnteriorSinCashDueSigueDecodificando() {
        val c = parsePosCobro("""{"orderId":"o1","publicId":"ORD-1","total":"500.00","paymentMethod":"CASH"}""")
        assertNull(c.cashDue)
        assertEquals(500.0, c.total, 0.001)
        assertTrue(c.partes.isEmpty())
        assertNull(c.estado)
        assertNull(c.cambio)
    }

    @Test
    fun cashDueEnTextoOEnCeroSeLee() {
        assertEquals(480.5, parsePosCobro("""{"orderId":"o","total":500,"cashDue":"480.50"}""").cashDue!!, 0.001)
        assertEquals(0.0, parsePosCobro("""{"orderId":"o","total":500,"cashDue":0}""").cashDue!!, 0.001)
        assertNull(parsePosCobro("""{"orderId":"o","total":500,"cashDue":null}""").cashDue)
        assertNull(parsePosCobro("""{"orderId":"o","total":500,"cashDue":"abc"}""").cashDue)
    }

    // ── Sin turno activo ──

    @Test
    fun losTresRechazosDeTurnoDelServidorSeReconocen() {
        assertTrue(TurnoDeCaja.esSinTurnoActivo(400, "Abre tu turno en esta terminal antes de vender."))
        assertTrue(TurnoDeCaja.esSinTurnoActivo(400, "El turno está cerrado. Abre uno nuevo para vender."))
        assertTrue(TurnoDeCaja.esSinTurnoActivo(403, "Ese turno es de otro cajero."))
        assertTrue(TurnoDeCaja.esSinTurnoActivo(400, "Session not found"))
    }

    @Test
    fun otrosErroresNoSeConfundenConFaltaDeTurno() {
        assertFalse(TurnoDeCaja.esSinTurnoActivo(400, "Some holds expired or missing"))
        assertFalse(TurnoDeCaja.esSinTurnoActivo(403, "PIN de gerente inválido"))
        assertFalse(TurnoDeCaja.esSinTurnoActivo(500, "Abre tu turno en esta terminal antes de vender."))
        assertFalse(TurnoDeCaja.esSinTurnoActivo(400, null))
    }

    @Test
    fun elMensajeDeSinTurnoLlevaAAbrirTurnoYCuandoLaTarjetaYaCobroNoPideCobrarOtraVez() {
        assertTrue(TurnoDeCaja.SIN_TURNO.contains("Abre turno"))
        assertTrue(TurnoDeCaja.SIN_TURNO_TARJETA.contains("no la cobres otra vez"))
        assertEquals("Abrir turno", TurnoDeCaja.BOTON_ABRIR)
    }

    // ── La tarjeta cobró de más (el servidor anuló la orden) ──

    @Test
    fun laTarjetaQueCobroDeMasSeReconoceYNoEsUnReintento() {
        val msg = "Las partes del pago no suman el total cobrado: la tarjeta cobró \$500.00 y la venta es de \$450.00. " +
            "Cancela ese cobro en la terminal."
        assertTrue(TotalConfirmado.esTarjetaCobroDeMas(msg))
        assertTrue(TotalConfirmado.esPartesNoSuman(msg))
        assertFalse(TotalConfirmado.esTarjetaCobroDeMas("Las partes del pago no suman el total cobrado"))
        val aviso = TotalConfirmado.avisoTarjetaDeMas(msg)
        assertTrue(aviso.startsWith("No se registró la venta."))
        assertTrue(aviso.contains("Cancela ese cobro en la terminal"))
    }
}
