package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

/**
 * Cupón en el pago y texto del error al pagar. Todo puro (sin red ni pantallas): el servidor manda el total; aquí se prueba
 * lo que la app decide con lo que contesta.
 */
class CuponYPagoTest {

    /* ── Cupón: el total es del servidor ── */

    @Test
    fun conCuponYDescuentoCeroElCuponNoSePresumeAplicado() {
        // El servidor ignora en silencio un código que no descuenta (otra organización, monto mínimo, vencido a media compra).
        assertTrue(codigoSinEfecto("VERANO", 0.0))
        assertFalse(codigoSinEfecto("VERANO", 150.0))
        assertFalse("sin cupón no hay nada que quitar", codigoSinEfecto(null, 0.0))
        assertFalse(codigoSinEfecto("  ", 0.0))
        assertTrue(AVISO_CODIGO_SIN_DESCUENTO.contains("lo quitamos"))
    }

    @Test
    fun unaCotizacionFallidaFrenaElPagoConTiposOConCupon() {
        assertFalse("sin error no se frena", cotizacionImpideElPago(null, mapOf("bt-nino" to 1), "VERANO"))
        assertFalse("sin tipos ni cupón basta el total estimado", cotizacionImpideElPago("Sin señal", emptyMap(), null))
        assertTrue(cotizacionImpideElPago("Sin señal", mapOf("bt-nino" to 1), null))
        assertTrue("el total mostrado llevaría un descuento sin confirmar", cotizacionImpideElPago("Sin señal", emptyMap(), "VERANO"))
        assertFalse(cotizacionImpideElPago("Sin señal", emptyMap(), "  "))
    }

    @Test
    fun cadaMotivoDelCuponLlegaEnEspanolYConPunto() {
        fun motivo(razon: String) =
            (leerValidacionDeCodigo("X", true, """{"valid":false,"reason":"$razon"}""") as ResultadoDeCodigo.NoAplica).motivo
        assertEquals("Código vencido.", motivo("Código vencido"))
        assertEquals("Código aún no vigente.", motivo("Código aún no vigente"))
        assertEquals("Código agotado.", motivo("Código agotado"))
        // El genérico no da pistas.
        assertEquals(MOTIVO_DE_CODIGO_POR_OMISION, motivo("Código inválido"))
    }

    @Test
    fun laCotizacionYLaOrdenMandanElCuponRecortadoYSinCuponNoMandanNada() {
        assertEquals("VERANO", cartQuoteBody("ev1", "o1", 2, emptyMap(), " VERANO ").getString("promotionCode"))
        assertFalse(cartQuoteBody("ev1", "o1", 2, emptyMap(), null).has("promotionCode"))
        // El cupón es parte de lo que se compra: otra llave de pedido si cambia, para no reutilizar la orden de otro total.
        val sin = llaveDePedido(huellaDePedido("ev1", listOf("h1"), "CARD", null, null, emptyList(), "ana@example.test"))
        val con = llaveDePedido(huellaDePedido("ev1", listOf("h1"), "CARD", null, "VERANO", emptyList(), "ana@example.test"))
        assertTrue(sin != con)
    }

    /* ── Texto del error al pagar ── */

    private fun aviso(e: Throwable): AvisoDePago = avisoDeFalloDePago(textoDeFalloDePago(e))!!

    @Test
    fun sinSenalAlPagarEsSinSenalYNoUnTextoTecnico() {
        assertEquals(CausaDePago.SIN_SENAL, aviso(ApiException(0, "Unable to resolve host")).causa)
        assertEquals(CausaDePago.SIN_SENAL, aviso(IOException("timeout")).causa)
        assertEquals("Sin señal. Revisa tu conexión e inténtalo de nuevo.", textoDeFalloDePago(IOException("x")))
    }

    @Test
    fun unaSesionVencidaAlPagarLlevaAEntrar() {
        assertEquals(CausaDePago.SESION, aviso(ApiException(401, "Unauthorized")).causa)
    }

    @Test
    fun unServidorCaidoNoSeDiceComoFaltaDeSenalNiMuestraElCuerpo() {
        val t = textoDeFalloDePago(ApiException(503, "Service Unavailable"))
        assertTrue(t, t.contains("servidor"))
        assertFalse(t.contains("Service Unavailable"))
        assertEquals(CausaDePago.OTRA, avisoDeFalloDePago(t)!!.causa)
    }

    @Test
    fun unApartadoVencidoSigueLlevandoAElegirLugaresDeNuevoAunqueElServidorLoDigaEnIngles() {
        // «Invalid or expired holds» es texto técnico: textoDeFalla lo taparía y se perdería el camino «Elegir lugares de nuevo».
        val t = textoDeFalloDePago(ApiException(400, "Invalid or expired holds"))
        assertEquals("Invalid or expired holds", t)
        assertEquals(CausaDePago.APARTADO_VENCIDO, avisoDeFalloDePago(t)!!.causa)
        assertEquals(CausaDePago.APARTADO_VENCIDO, aviso(ApiException(409, "El apartado venció.")).causa)
    }

    @Test
    fun unRechazoDelBancoSeConserva() {
        assertEquals(CausaDePago.TARJETA_RECHAZADA, aviso(ApiException(402, "Tarjeta rechazada por el banco")).causa)
    }

    @Test
    fun elMotivoPropioDelServidorEnEspanolSeMuestraTalCualConPunto() {
        assertEquals("Escribe tu nombre.", textoDeFalloDePago(ApiException(400, "Escribe tu nombre")))
    }

    @Test
    fun unTextoTecnicoSinMotivoReconocibleNoLlegaALaPantalla() {
        val t = textoDeFalloDePago(ApiException(400, "Tenant not found"))
        assertFalse(t.contains("Tenant"))
        assertTrue(t.startsWith("No pudimos"))
    }
}
