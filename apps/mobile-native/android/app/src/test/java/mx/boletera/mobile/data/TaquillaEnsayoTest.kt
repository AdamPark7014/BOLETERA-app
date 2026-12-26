package mx.boletera.mobile.data

import java.io.IOException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** El ensayo del cobro (25-12-2026): el mismo contrato que la API y la caja web (`CONTRATO-ENSAYO.md`). */
class TaquillaEnsayoTest {

    private val mixta = PosVenta(
        eventId = "ev1",
        offerId = "of1",
        cantidad = 2,
        metodo = MetodoPago.MIXTO,
        tipos = emptyMap(),
        efectivoMixto = 240.0,
    )

    @Test
    fun elEnsayoDelMixtoVaMarcado_sinEfectivoPartesNiClave() {
        val datos = EnsayoDeCobro.cuerpo("t1", "s1", "c1", mixta, listOf("h1", "h2")).getJSONObject("checkoutData")
        assertTrue(datos.getBoolean("mixed"))
        assertEquals("CASH", datos.getString("paymentMethod"))
        assertEquals("""["h1","h2"]""", datos.getJSONArray("holdIds").toString())
        assertFalse(datos.has("clientSaleId"))
        assertFalse(datos.has("cashReceived"))
        assertFalse(datos.has("paymentParts"))
        assertFalse(datos.has("expectedTotal"))
        assertFalse(datos.has("totalEnsayado"))
    }

    /** La regla del servidor: mandan las partes con dinero (dos = mixto, una = su forma); sin partes, `mixed`. */
    private fun formaSegunServidor(datos: org.json.JSONObject): String {
        val partes = datos.optJSONArray("paymentParts")?.let { a ->
            (0 until a.length()).map { a.getJSONObject(it) }.filter { it.getDouble("amount") > 0 }
        }.orEmpty()
        return when {
            partes.size >= 2 -> "MIXED"
            partes.size == 1 -> partes[0].getString("method")
            datos.optBoolean("mixed") -> "MIXED"
            else -> datos.getString("paymentMethod")
        }
    }

    private fun ensayoDe(venta: PosVenta) =
        EnsayoDeCobro.cuerpo("t1", "s1", "c1", venta, listOf("h1", "h2")).getJSONObject("checkoutData")

    private fun cobroDe(venta: PosVenta, total: Double) =
        cuerpoDeCobro("t1", "s1", "c1", venta, "v1", null, null, total, listOf("h1", "h2"), total, total)
            .getJSONObject("checkoutData")

    @Test
    fun conPrecioPorFormaDePagoLoEnsayadoYLoCobradoSonLaMismaForma() {
        listOf(mixta, mixta.copy(metodo = MetodoPago.EFECTIVO), mixta.copy(metodo = MetodoPago.TARJETA)).forEach {
            assertEquals(it.metodo.name, formaSegunServidor(ensayoDe(it)), formaSegunServidor(cobroDe(it, 500.0)))
        }
        assertEquals("MIXED", formaSegunServidor(cobroDe(mixta, 500.0)))
        assertFalse(ensayoDe(mixta.copy(metodo = MetodoPago.EFECTIVO)).has("mixed"))
        assertTrue(cobroDe(mixta, 500.0).getBoolean("mixed"))
    }

    @Test
    fun unaParteEnCeroYaNoEsMixto() {
        // Un total que bajó hasta quedar cubierto por la tarjeta: se cobra como tarjeta, sin la parte de $0.
        val soloTarjeta = cuerpoDeCobro(
            "t1", "s1", "c1", mixta.copy(efectivoMixto = 0.0), "v1", 0.0, 0.0, 300.0, listOf("h1", "h2"), 300.0, 300.0,
        ).getJSONObject("checkoutData")
        assertEquals("CARD", soloTarjeta.getString("paymentMethod"))
        assertEquals(1, soloTarjeta.getJSONArray("paymentParts").length())
        assertEquals("CARD", soloTarjeta.getJSONArray("paymentParts").getJSONObject(0).getString("method"))
        assertFalse(soloTarjeta.has("cashReceived"))
        assertFalse(soloTarjeta.has("mixed"))
        // Y uno que el efectivo tecleado cubre entero es efectivo.
        val soloEfectivo = cobroDe(mixta, 200.0)
        assertEquals("CASH", soloEfectivo.getString("paymentMethod"))
        assertEquals(1, soloEfectivo.getJSONArray("paymentParts").length())
        assertEquals(200.0, soloEfectivo.getJSONArray("paymentParts").getJSONObject(0).getDouble("amount"), 0.0)
    }

    @Test
    fun pasarDeEfectivoAMixtoConLaHojaAbiertaVuelveAPedirElTotal() {
        val efectivo = mixta.copy(metodo = MetodoPago.EFECTIVO, efectivoMixto = null)
        assertNotEquals(claveDeCotizacion(efectivo), claveDeCotizacion(mixta))
        assertNotEquals(familiaDeCotizacion(MetodoPago.EFECTIVO), familiaDeCotizacion(MetodoPago.MIXTO))
        assertNotEquals(familiaDeCotizacion(MetodoPago.TARJETA), familiaDeCotizacion(MetodoPago.MIXTO))
        // La cotización del carrito sigue igual: el mixto se pregunta como efectivo.
        assertEquals("CASH", formaDeCotizacion(MetodoPago.MIXTO))
    }

    @Test
    fun soloUnaRutaQueNoExisteCaeAlRespaldo() {
        fun del(cuerpo: String) = ApiClient.parseError(404, cuerpo)
        val sinRuta = del("""{"statusCode":404,"message":"Cannot POST /api/v1/taquilla/checkout/ensayo","error":"Not Found"}""")
        val deNegocio = del("""{"statusCode":404,"message":"Función no encontrada","error":"Not Found"}""")
        assertTrue(rutaInexistente(sinRuta))
        assertFalse(rutaInexistente(deNegocio))
        assertFalse(rutaInexistente(del("404 page not found")))
        assertFalse(rutaInexistente(IOException("corte")))
        assertNull(EnsayoDeCobro.motivoSinApartado(sinRuta))
        assertEquals("Función no encontrada", EnsayoDeCobro.mensaje(deNegocio))
        // Con `code` nunca es un servidor anterior: se enseña y no se abre la terminal.
        val conCodigo = del("{\"statusCode\":404,\"code\":\"TERMINAL_NOT_FOUND\",\"message\":\"Terminal no encontrada\"}")
        assertFalse(rutaInexistente(conCodigo))
        assertFalse(rutaInexistente(del("{\"statusCode\":404,\"code\":\"X\",\"message\":\"Cannot POST /api/v1/x\"}")))
        assertEquals("Terminal no encontrada", EnsayoDeCobro.mensaje(conCodigo))
        assertEquals("Terminal no encontrada. No se cobró.", EnsayoDeCobro.motivoSinApartado(conCodigo))
    }

    @Test
    fun elCobroLlevaTotalEnsayadoSoloCuandoSaleDelEnsayo() {
        fun datos(totalEnsayado: Double?, venta: PosVenta = mixta) =
            cuerpoDeCobro("t1", "s1", "c1", venta, "v1", 240.0, 0.0, 540.0, listOf("h1"), 540.0, totalEnsayado)
                .getJSONObject("checkoutData")
        assertEquals(540.0, datos(540.0).getDouble("totalEnsayado"), 0.0)
        assertEquals(540.0, datos(540.0).getDouble("expectedTotal"), 0.0)
        assertFalse(datos(null).has("totalEnsayado"))
        assertFalse(datos(540.0, mixta.copy(cortesia = true)).has("totalEnsayado"))
    }

    @Test
    fun paraCobrarSoloViajaCuandoLaTerminalVaAAbrirse() {
        assertFalse(TaquillaApartados.cuerpoRenovar("s1", listOf("h1")).has("paraCobrar"))
        assertTrue(TaquillaApartados.cuerpoRenovar("s1", listOf("h1"), paraCobrar = true).getBoolean("paraCobrar"))
    }

    @Test
    fun sinRespuestaDelServidorNoSeTocaLaTerminal() {
        listOf(
            ApiException(429, "Too Many Requests"),
            ApiException(500, "Internal server error"),
            ApiException(0, "sin red"),
            IOException("corte"),
        ).forEach { assertEquals(EnsayoDeCobro.NO_SE_PUDO, EnsayoDeCobro.mensaje(it)) }
    }

    @Test
    fun unNoDelServidorSeDiceConSusPalabras() {
        val e = ApiException(400, "Aparta los lugares antes de cobrar.", errorCode = "HOLDS_REQUIRED")
        assertEquals("Aparta los lugares antes de cobrar.", EnsayoDeCobro.mensaje(e))
    }

    @Test
    fun sinApartadoConfirmadoNoSeCobra_salvoApiAnterior() {
        val sinRuta = """{"statusCode":404,"message":"Cannot POST /api/v1/inventory/staff/holds/renew","error":"Not Found"}"""
        assertNull(EnsayoDeCobro.motivoSinApartado(ApiClient.parseError(404, sinRuta)))
        assertEquals(
            "El apartado venció. No se cobró: elige los lugares otra vez.",
            EnsayoDeCobro.motivoSinApartado(ApiException(409, "venció", errorCode = "HOLD_EXPIRED")),
        )
        assertEquals(
            "Esos lugares ya se están cobrando. No se cobró: revisa las últimas ventas.",
            EnsayoDeCobro.motivoSinApartado(ApiException(409, "pagando", errorCode = "SEAT_PAYING")),
        )
        assertEquals(
            "No se pudo confirmar el apartado. No se cobró: revisa la conexión y vuelve a cobrar.",
            EnsayoDeCobro.motivoSinApartado(IOException("corte")),
        )
    }

    @Test
    fun losTotalesPorFormaSonLosDelServidor() {
        assertEquals(
            "Efectivo $450.00 · Tarjeta $500.00 · En efectivo ahorra $50.00",
            textoPorForma(mapOf("CARD" to 500.0, "CASH" to 450.0), mapOf("CASH" to 50.0)),
        )
        // Sin ahorro del servidor no se inventa uno aunque las cifras difieran.
        assertEquals("Efectivo $450.00 · Tarjeta $500.00", textoPorForma(mapOf("CARD" to 500.0, "CASH" to 450.0), emptyMap()))
        assertNull(textoPorForma(emptyMap(), emptyMap()))
    }

    // ───────────── El total bajó (mismos textos que la web) ─────────────

    @Test
    fun bajoConTarjeta_seDevuelveEnLaTerminal() {
        val h = hojaDeTotalCambiado(MetodoPago.TARJETA, 540.0, 500.0)
        assertEquals("El total cambió", h.titulo)
        assertEquals(listOf("La terminal ya cobró $540.00. El total bajó a $500.00: devuelve $40.00 en la terminal."), h.lineas)
        assertEquals("Ya devolví $40.00", h.etiquetaConfirmar)
        assertEquals("Cancelar y devolver $540.00", h.etiquetaCancelar)
        assertEquals(540.0, h.devolverAlCancelar!!, 0.001)
    }

    @Test
    fun bajoEnMixto_laTarjetaCabe_faltaMenosEfectivo() {
        val h = hojaDeTotalCambiado(MetodoPago.MIXTO, 540.0, 500.0, tarjeta = 300.0)
        assertEquals(listOf("La tarjeta ya cobró $300.00. El total bajó a $500.00: en efectivo son $200.00."), h.lineas)
        assertEquals("Cobrar $200.00 en efectivo", h.etiquetaConfirmar)
        assertEquals("Cancelar y devolver $540.00", h.etiquetaCancelar)
    }

    @Test
    fun bajoEnMixto_laTarjetaYaNoCabe_noSeCobraEfectivo() {
        val h = hojaDeTotalCambiado(MetodoPago.MIXTO, 540.0, 500.0, tarjeta = 520.0)
        assertEquals(
            listOf("La tarjeta ya cobró $520.00. El total bajó a $500.00: devuelve $20.00 en la terminal y no cobres efectivo."),
            h.lineas,
        )
        assertEquals("Ya devolví $20.00", h.etiquetaConfirmar)
        assertEquals(540.0, h.devolverAlCancelar!!, 0.001)
    }

    @Test
    fun bajoEnEfectivo_cancelarNoDevuelveNada() {
        val h = hojaDeTotalCambiado(MetodoPago.EFECTIVO, 540.0, 500.0)
        assertEquals(
            listOf("Antes $540.00", "Ahora $500.00", "El total bajó: cobra el nuevo y devuelve lo que sobre."),
            h.lineas,
        )
        assertEquals("Cobrar $500.00", h.etiquetaConfirmar)
        assertEquals("Cancelar", h.etiquetaCancelar)
        assertNull(h.devolverAlCancelar)
    }
}
