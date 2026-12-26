package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Ronda 5 del capataz (TQ-A4-01, 02 y 03): la cotización lleva canal y forma de pago, el total de la terminal se confirma
 * con el servidor y el éxito enseña el total final y el cambio del servidor, con un aviso de lo que hay que hacer.
 */
class TaquillaRonda5Test {

    // ── La cotización lleva canal TAQUILLA y la forma de pago ──

    @Test
    fun laCotizacionDeEfectivoYMixtoVaComoCashYLaDeTarjetaComoCard() {
        assertEquals("CASH", formaDeCotizacion(MetodoPago.EFECTIVO))
        assertEquals("CASH", formaDeCotizacion(MetodoPago.MIXTO))
        assertEquals("CARD", formaDeCotizacion(MetodoPago.TARJETA))
    }

    @Test
    fun elCuerpoDeLaCotizacionManda_channelTaquilla_yPaymentMethod() {
        val efectivo = cuerpoDeCotizacion("ev1", "of1", 2, emptyMap(), "", MetodoPago.EFECTIVO)
        assertEquals("TAQUILLA", efectivo.getString("channel"))
        assertEquals("CASH", efectivo.getString("paymentMethod"))
        assertEquals("ev1", efectivo.getString("eventId"))
        assertEquals(2, efectivo.getJSONArray("items").getJSONObject(0).getInt("quantity"))
        assertFalse(efectivo.has("promotionCode"))

        val tarjeta = cuerpoDeCotizacion("ev1", "of1", 1, emptyMap(), "  VERANO  ", MetodoPago.TARJETA)
        assertEquals("TAQUILLA", tarjeta.getString("channel"))
        assertEquals("CARD", tarjeta.getString("paymentMethod"))
        assertEquals("VERANO", tarjeta.getString("promotionCode"))

        assertEquals("CASH", cuerpoDeCotizacion("ev1", "of1", 1, emptyMap(), "", MetodoPago.MIXTO).getString("paymentMethod"))
    }

    private fun venta(metodo: MetodoPago, efectivoMixto: Double? = null, cortesia: Boolean = false) = PosVenta(
        eventId = "ev1", offerId = "of1", cantidad = 1, metodo = metodo, tipos = emptyMap(),
        efectivoMixto = efectivoMixto, cortesia = cortesia,
    )

    @Test
    fun laClaveDeCotizacionCambiaConLaFormaDePagoPeroNoConElEfectivoDelMixto() {
        assertNotEquals(claveDeCotizacion(venta(MetodoPago.EFECTIVO)), claveDeCotizacion(venta(MetodoPago.TARJETA)))
        assertEquals(
            claveDeCotizacion(venta(MetodoPago.MIXTO, efectivoMixto = 100.0)),
            claveDeCotizacion(venta(MetodoPago.MIXTO, efectivoMixto = 200.0)),
        )
        assertNotEquals(claveDeCotizacion(venta(MetodoPago.TARJETA)), claveDeCotizacion(venta(MetodoPago.TARJETA).copy(cantidad = 2)))
    }

    @Test
    fun soloTarjetaYMixtoExigenElTotalConfirmado() {
        assertTrue(exigeTotalConfirmado(MetodoPago.TARJETA, cortesia = false))
        assertTrue(exigeTotalConfirmado(MetodoPago.MIXTO, cortesia = false))
        assertFalse(exigeTotalConfirmado(MetodoPago.EFECTIVO, cortesia = false))
        assertFalse(exigeTotalConfirmado(MetodoPago.TARJETA, cortesia = true))
    }

    // ── El servidor rechaza las partes que no suman: se reconoce el mensaje ──

    @Test
    fun elMensajeDePartesQueNoSumanSeReconoce() {
        assertTrue(TotalConfirmado.esPartesNoSuman("Las partes del pago no suman el total cobrado"))
        assertFalse(TotalConfirmado.esPartesNoSuman("El servidor no responde. Inténtalo en un momento."))
        assertFalse(TotalConfirmado.esPartesNoSuman(null))
    }

    @Test
    fun elAvisoDeCambioDeTotalDiceQueCobrarEnLaTerminal() {
        assertEquals(
            "El total cambió: ahora son \$450.00. Antes decía \$502.20. No se tocó la terminal: revísalo con la persona antes de seguir.",
            TotalConfirmado.avisoDeCambio(502.20, 450.0, 450.0, esParteDeTarjeta = false),
        )
        assertEquals(
            "El total cambió: ahora son \$450.00. Antes decía \$502.20. No se tocó la terminal: revísalo con la persona antes de " +
                "seguir. En tarjeta van \$350.00.",
            TotalConfirmado.avisoDeCambio(502.20, 450.0, 350.0, esParteDeTarjeta = true),
        )
    }

    // ── Cuenta de cierre contra el total FINAL del servidor ──

    @Test
    fun efectivoConElTotalDeLaWebElCambioSaleDelTotalFinalDelServidor() {
        // La hoja decía $502.20; el servidor cobró $450.00. Dio un billete de $1,000: devuelve $550.00 (no $497.80).
        val c = cierreDeVenta(MetodoPago.EFECTIVO, false, 502.20, 450.0, recibido = 1000.0, efectivoMixto = null, cambioServidor = 550.0)
        assertEquals(450.0, c.totalFinal, 0.001)
        assertEquals(1000.0, c.entregado!!, 0.001)
        assertEquals(550.0, c.cambio!!, 0.001)
        assertEquals(0.0, c.falta, 0.001)
        assertEquals(
            "El total final fue \$450.00 y no \$502.20. Recibiste \$1,000.00: devuelve \$550.00.",
            c.aviso,
        )
    }

    @Test
    fun efectivoExactoContraLoCotizadoDevuelveLaDiferenciaDelTotalFinal() {
        // «Exacto» era $502.20; el total final fue $450.00: se devuelven $52.20.
        val c = cierreDeVenta(MetodoPago.EFECTIVO, false, 502.20, 450.0, recibido = 502.20, efectivoMixto = null, cambioServidor = null)
        assertEquals(52.20, c.cambio!!, 0.001)
        assertEquals("El total final fue \$450.00 y no \$502.20. Recibiste \$502.20: devuelve \$52.20.", c.aviso)
    }

    @Test
    fun siElTotalFinalEsMasAltoLeFaltaPorCobrar() {
        val c = cierreDeVenta(MetodoPago.EFECTIVO, false, 450.0, 502.20, recibido = 450.0, efectivoMixto = null, cambioServidor = 0.0)
        assertEquals(52.20, c.falta, 0.001)
        assertEquals("El total final fue \$502.20 y no \$450.00. Recibiste \$450.00: faltan \$52.20 por cobrar.", c.aviso)
    }

    @Test
    fun siTodoCoincideNoHayAvisoYLaHojaYElExitoDicenLoMismo() {
        // Con el canal correcto la hoja y el éxito enseñan la misma cifra.
        val c = cierreDeVenta(MetodoPago.EFECTIVO, false, 450.0, 450.0, recibido = 1000.0, efectivoMixto = null, cambioServidor = 550.0)
        assertNull(c.aviso)
        assertEquals(550.0, c.cambio!!, 0.001)
        assertEquals(calcularCambio(450.0, "1000").cambio, c.cambio!!, 0.001)
    }

    @Test
    fun siElServidorCalculaOtroCambio_mandaLaCuentaDeLaOrdenYSeAvisaUnaVez() {
        // Ronda 7 (A6-TAQUILLA-03): el cambio es entregado − total de la ORDEN. El del servidor solo se contrasta: si difiere
        // (una API vieja lo calculó sobre la cotización) manda la cuenta de la orden y se dice una sola vez.
        val c = cierreDeVenta(MetodoPago.EFECTIVO, false, 450.0, 450.0, recibido = 1000.0, efectivoMixto = null, cambioServidor = 540.0)
        assertEquals(550.0, c.cambio!!, 0.001)
        assertEquals(540.0, c.cambioDelServidor!!, 0.001)
        assertTrue(c.servidorDifiere)
        assertEquals(
            "El servidor calculó otro cambio (\$540.00). Devuelve \$550.00: lo recibido menos el total de la orden.",
            c.aviso,
        )
    }

    @Test
    fun tarjetaConOtroTotalAvisaQueAjusteLaTerminal_yNuncaHablaDeCambio() {
        val c = cierreDeVenta(MetodoPago.TARJETA, false, 502.20, 450.0, recibido = null, efectivoMixto = null, cambioServidor = null)
        assertNull(c.cambio)
        assertNull(c.entregado)
        assertEquals("El total final fue \$450.00 y no \$502.20. Ajusta el cobro de la terminal de tarjeta a \$450.00.", c.aviso)
        assertNull(cierreDeVenta(MetodoPago.TARJETA, false, 450.0, 450.0, null, null, null).aviso)
    }

    @Test
    fun mixtoConOtroTotalDiceCuantoCobrarSoloEnTarjeta() {
        val c = cierreDeVenta(MetodoPago.MIXTO, false, 502.20, 450.0, recibido = 100.0, efectivoMixto = 100.0, cambioServidor = 0.0)
        assertEquals(0.0, c.cambio!!, 0.001)
        assertEquals(
            "El total final fue \$450.00 y no \$502.20. En la terminal cobra solo la parte de tarjeta: \$350.00.",
            c.aviso,
        )
    }

    @Test
    fun unTotalFinalVacioOEnCeroSeQuedaConElCotizado_yLaCortesiaNoAvisa() {
        val sinTotal = cierreDeVenta(MetodoPago.TARJETA, false, 450.0, 0.0, null, null, null)
        assertEquals(450.0, sinTotal.totalFinal, 0.001)
        assertNull(sinTotal.aviso)
        val cortesia = cierreDeVenta(MetodoPago.EFECTIVO, true, 450.0, 0.0, null, null, null)
        assertNull(cortesia.aviso)
        assertNull(cortesia.cambio)
    }
}

/** Paridad con iOS (daeb899, 366d8ab): la confirmación del total vale 120 s y se renueva a los 45 s. */
class TotalVigenteTest {
    @Test fun sinConfirmarNoVale() {
        assertFalse(confirmacionVigente(0L, 5_000L))
        assertTrue(tocaRenovarTotal(0L, 5_000L))
    }

    @Test fun valeHastaLosCientoVeinteSegundos() {
        assertTrue(confirmacionVigente(1_000L, 1_000L + 119_999L))
        assertFalse(confirmacionVigente(1_000L, 1_000L + 120_000L))
    }

    @Test fun seRenuevaALosCuarentaYCincoSegundos() {
        assertFalse(tocaRenovarTotal(10_000L, 10_000L + 44_999L))
        assertTrue(tocaRenovarTotal(10_000L, 10_000L + 45_000L))
        // Vencida: se renueva aunque no hayan pasado los 45 s desde el último intento.
        assertTrue(tocaRenovarTotal(10_000L, 10_000L + 130_000L))
    }

    @Test fun unRelojQueVaParaAtrasNoDejaLaCifraConfirmada() {
        assertFalse(confirmacionVigente(50_000L, 40_000L))
    }

    @Test fun elAvisoDeCambioDiceNadaSeRegistro() {
        val t = TotalConfirmado.cambioMientrasConfirmaba(1004.40, 1100.0)
        assertTrue(t, t.contains("No se registró nada"))
        assertTrue(t, t.contains("\$1,100.00"))
        assertTrue(t, t.contains("\$1,004.40"))
    }
}
