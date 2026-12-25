package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Ventas sin señal que el servidor todavía está terminando (`ORDER_PENDING`), 25-12-2026. Reglas de Adam:
 *  - una venta en proceso nunca sale de la cola por «Reintentar ahora» ni se cobra dos veces: siempre se reintenta con la misma clave;
 *  - si no se sabe qué pasó con la venta queda «por revisar»; «error técnico» solo si consta que no llegó al servidor.
 */
class TaquillaColaEnProcesoTest {

    private fun venta(id: String, total: Double = 500.0) = VentaEnCola(
        clientSaleId = id,
        terminalId = "t1",
        sessionId = "s1",
        checkoutData = """{"eventId":"e1","offerId":"o1","quantity":2,"paymentMethod":"CASH","clientSaleId":"$id","expectedTotal":$total}""",
        total = total,
        estimado = true,
        boletos = 2,
        resumen = "2 × Pista",
        creadaMs = 1L,
        recibido = total,
        cambio = 0.0,
    )

    private val pendiente = parseResultadoEnvioCola(
        """{"synced":0,"failed":1,"errors":["ORDER_PENDING"],"failures":[{"clientSaleId":"a","code":"ORDER_PENDING","message":"La venta BT-12 sigue en proceso"}]}""",
    )

    private fun enProceso(cola: ColaOffline, id: String, ahora: Long) {
        val d = destinoDeEnvio(pendiente, id, ahora) as DestinoDeEnvio.EnProceso
        cola.marcarEnProceso(id, d.revision, ahora)
    }

    // ───────────── Qué destino toma cada respuesta ─────────────

    @Test
    fun orderPending_esEnProceso_conElFolio() {
        val d = destinoDeEnvio(pendiente, "a", 10L) as DestinoDeEnvio.EnProceso
        assertEquals(CodigosDeCobro.EN_PROCESO, d.revision.codigo)
        assertEquals("BT-12", d.revision.publicId)
    }

    @Test
    fun unaFallaSinCodigo_noSeSabe_quedaPorRevisar() {
        // El API mete cualquier excepción en `failures` sin `code`: no consta que no se registró.
        val r = parseResultadoEnvioCola("""{"synced":0,"failed":1,"errors":[],"failures":[{"clientSaleId":"a","message":"Timeout"}]}""")
        val d = destinoDeEnvio(r, "a", 1L) as DestinoDeEnvio.PorRevisar
        assertNull(d.revision.codigo)
    }

    @Test
    fun soloTextoONadaQueDecir_quedaPorRevisar() {
        assertTrue(destinoDeEnvio(parseResultadoEnvioCola("""{"synced":0,"failed":1,"errors":["Session not found"]}"""), "a", 1L) is DestinoDeEnvio.PorRevisar)
        assertTrue(destinoDeEnvio(parseResultadoEnvioCola("""{"synced":0,"failed":0,"errors":[]}"""), "a", 1L) is DestinoDeEnvio.PorRevisar)
    }

    @Test
    fun unaRespuestaIlegible_noPruebaQueNoLlego_quedaSinConfirmar() {
        val d = destinoDeEnvio(parseResultadoEnvioCola("<html>Bad gateway</html>"), "a", 1L) as DestinoDeEnvio.EnProceso
        assertEquals(CodigosDeCobro.EN_PROCESO, d.revision.codigo)
        assertTrue(d.revision.mensaje.contains("No sabemos si la venta llegó"))
    }

    // ───────────── Fallas del envío: solo «no llegó» si consta (coordinador, 25-12) ─────────────

    @Test
    fun un502oUn504DelProxy_quedanSinConfirmar_conLaMismaClave() {
        for (codigo in listOf(500, 502, 503, 504, 408)) {
            val d = destinoDeFallaDeEnvio(ApiException(codigo, "Bad gateway"), 1L)
            assertTrue("$codigo", d is DestinoDeEnvio.EnProceso)
        }
    }

    @Test
    fun unTiempoDeLecturaAgotado_quedaSinConfirmar() {
        assertTrue(destinoDeFallaDeEnvio(java.net.SocketTimeoutException("timeout"), 1L) is DestinoDeEnvio.EnProceso)
        assertTrue(destinoDeFallaDeEnvio(java.net.SocketTimeoutException("Read timed out"), 1L) is DestinoDeEnvio.EnProceso)
        // Un corte a medio envío (la conexión se cerró después de mandar) tampoco prueba nada.
        assertTrue(destinoDeFallaDeEnvio(java.io.IOException("unexpected end of stream"), 1L) is DestinoDeEnvio.EnProceso)
    }

    @Test
    fun sinConexionOPortal_constaQueNoLlego_esErrorTecnico() {
        assertEquals(DestinoDeEnvio.ErrorTecnico, destinoDeFallaDeEnvio(java.net.UnknownHostException("api.blackticketapp.com"), 1L))
        assertEquals(DestinoDeEnvio.ErrorTecnico, destinoDeFallaDeEnvio(java.net.ConnectException("Failed to connect"), 1L))
        assertEquals(DestinoDeEnvio.ErrorTecnico, destinoDeFallaDeEnvio(java.net.SocketTimeoutException("failed to connect to /1.2.3.4 (port 443) after 8000ms"), 1L))
        assertEquals(DestinoDeEnvio.ErrorTecnico, destinoDeFallaDeEnvio(javax.net.ssl.SSLHandshakeException("cert"), 1L))
        // El ApiClient convierte la redirección a otro dominio (portal de wifi) en code 0.
        assertEquals(DestinoDeEnvio.ErrorTecnico, destinoDeFallaDeEnvio(ApiException(0, "portal", errorCode = "PORTAL_DE_RED"), 1L))
    }

    @Test
    fun un429NoSeProceso_yUn4xxEsRechazoDelServidor() {
        assertEquals(DestinoDeEnvio.ErrorTecnico, destinoDeFallaDeEnvio(ApiException(429, "Muy rápido"), 1L))
        assertNull(destinoDeFallaDeEnvio(ApiException(400, "Datos inválidos"), 1L))
        assertNull(destinoDeFallaDeEnvio(ApiException(409, "Conflicto"), 1L))
    }

    @Test
    fun sinConfirmar_seQuedaEnLaCola_yNoSeResuelveAMano() {
        val cola = ColaOffline(AlmacenEnMemoria())
        cola.agregar(venta("a"))
        val d = destinoDeFallaDeEnvio(ApiException(504, "Gateway timeout"), 1_000L) as DestinoDeEnvio.EnProceso
        cola.marcarEnProceso("a", d.revision, 1_000L)
        val v = cola.todas().single()
        assertEquals("a", v.clientSaleId)
        assertTrue(v.enProceso)
        val fila = filaPorRevisar(v)
        assertEquals(AccionPorRevisar.REINTENTAR_AHORA, fila.accion)
        assertFalse(puedeResolverseAMano(fila.conflicto))
        assertEquals("a", cola.paraEnviar(20_000L).single().clientSaleId)
    }

    @Test
    fun un409ConOrderPending_esEnProceso_yOtro4xxPorRevisar() {
        assertTrue(destinoDeRechazoHttp("""{"code":"ORDER_PENDING","message":"La venta BT-9 sigue en proceso"}""", "x", 1L) is DestinoDeEnvio.EnProceso)
        assertTrue(destinoDeRechazoHttp("""{"code":"ORDER_FAILED","message":"Falló"}""", "x", 1L) is DestinoDeEnvio.PorRevisar)
    }

    // ───────────── La venta en proceso se queda y se reintenta con la misma clave ─────────────

    @Test
    fun enProceso_seQuedaEnLaCola_conSuMismaClave() {
        val cola = ColaOffline(AlmacenEnMemoria())
        cola.agregar(venta("a"))
        enProceso(cola, "a", 1_000L)
        val v = cola.todas().single()
        assertEquals("a", v.clientSaleId)
        assertTrue(v.enProceso)
        assertFalse(v.porRevisarConAccion)
        assertNotNull(v.seguimiento)
        // No es «en camino» (no se manda en cada pasada) pero sí sale sola cuando le toca.
        assertTrue(cola.enCamino().isEmpty())
        assertTrue(cola.hayQueEnviar())
    }

    @Test
    fun elReintentoAutomatico_esperaSuTurno_yLuegoVaConLaMismaClave() {
        val cola = ColaOffline(AlmacenEnMemoria())
        cola.agregar(venta("a"))
        enProceso(cola, "a", 1_000L)
        // Primera espera: 15 s.
        assertTrue(cola.paraEnviar(10_000L).isEmpty())
        val sale = cola.paraEnviar(16_000L).single()
        assertEquals("a", sale.clientSaleId)
        // Vuelve a contestar «en proceso»: la espera crece (30 s) y sigue siendo la misma venta.
        cola.anotarEnvio("a", 16_000L)
        enProceso(cola, "a", 16_500L)
        assertEquals(1, cola.todas().single().seguimiento!!.reintentos)
        assertTrue(cola.paraEnviar(40_000L).isEmpty())
        assertEquals("a", cola.paraEnviar(47_000L).single().clientSaleId)
    }

    @Test
    fun reintentarAhora_noEsperaElTurno_peroNoMandaDosSeguidas() {
        val cola = ColaOffline(AlmacenEnMemoria())
        cola.agregar(venta("a"))
        enProceso(cola, "a", 1_000L)
        // A los 2 s del último envío: un doble toque no manda otra.
        assertTrue(cola.paraEnviar(3_000L, soloId = "a", manual = true).isEmpty())
        // A los 6 s sí, aunque el turno automático (15 s) no haya llegado.
        assertEquals("a", cola.paraEnviar(7_000L, soloId = "a", manual = true).single().clientSaleId)
        cola.anotarEnvio("a", 7_000L)
        assertTrue(cola.paraEnviar(8_000L, soloId = "a", manual = true).isEmpty())
        // Mandarla no la quita: sigue en la cola con la misma clave.
        assertEquals(listOf("a"), cola.todas().map { it.clientSaleId })
    }

    @Test
    fun laTarjeta_soloOfreceReintentar_nuncaYaLaResolvi() {
        val cola = ColaOffline(AlmacenEnMemoria())
        cola.agregar(venta("a"))
        enProceso(cola, "a", 1_000L)
        val fila = filaPorRevisar(cola.todas().single())
        assertEquals(AccionPorRevisar.REINTENTAR_AHORA, fila.accion)
        assertNull(fila.pregunta)
        assertTrue(fila.enProceso)
        assertEquals("BT-12", fila.folio)
        assertFalse(puedeResolverseAMano(fila.conflicto))
    }

    @Test
    fun conElTotalConfirmado_losReintentosLlevanElTotalNuevo_yLaMismaClave() {
        val cola = ColaOffline(AlmacenEnMemoria())
        cola.agregar(venta("a", total = 500.0))
        val d = destinoDeEnvio(pendiente, "a", 1_000L) as DestinoDeEnvio.EnProceso
        cola.marcarEnProceso("a", d.revision, 1_000L, reemplazo = venta("a", total = 575.0))
        val v = cola.todas().single()
        assertEquals("a", v.clientSaleId)
        assertEquals(575.0, v.total, 0.001)
        assertTrue(v.enProceso)
    }

    @Test
    fun unRechazoDeNegocioDespues_dejaDeEstarEnProceso() {
        val cola = ColaOffline(AlmacenEnMemoria())
        cola.agregar(venta("a"))
        enProceso(cola, "a", 1_000L)
        cola.marcarPorRevisar("a", RevisionDeVenta(codigo = "ORDER_FAILED", mensaje = "Falló", marcadaMs = 2_000L), 2_000L)
        val v = cola.todas().single()
        assertFalse(v.enProceso)
        assertNull(v.seguimiento)
        assertTrue(v.porRevisarConAccion)
        // Una «por revisar» con acción nunca sale sola.
        assertTrue(cola.paraEnviar(10_000_000L).isEmpty())
    }

    @Test
    fun elEstadoEnProceso_sobreviveAReabrirLaApp() {
        val almacen = AlmacenEnMemoria()
        val cola = ColaOffline(almacen)
        cola.agregar(venta("a"))
        enProceso(cola, "a", 1_000L)
        val reabierta = ColaOffline(almacen).todas().single()
        assertTrue(reabierta.enProceso)
        assertEquals(cola.todas().single().seguimiento, reabierta.seguimiento)
    }

    @Test
    fun cerrarConSupervisor_soloConPlazosCumplidos() {
        val cola = ColaOffline(AlmacenEnMemoria())
        cola.agregar(venta("a"))
        enProceso(cola, "a", 0L)
        assertFalse(puedeCerrarConSupervisor(cola.todas(), 20 * 60_000L))
        repeat(3) { i -> enProceso(cola, "a", (i + 1) * 60_000L) }
        assertTrue(puedeCerrarConSupervisor(cola.todas(), 20 * 60_000L))
    }
}
