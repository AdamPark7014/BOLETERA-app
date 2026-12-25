package mx.boletera.mobile.ui.v4

import java.time.Instant
import mx.boletera.mobile.data.Compra
import mx.boletera.mobile.data.parseCompras
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Mis compras (láminas 149 y 150): qué va arriba, en qué sección cae cada compra, qué dice su fila y el recibo. */
class V4MisComprasLogicaTest {
    private val ahora = Instant.parse("2026-12-24T18:00:00Z").toEpochMilli()

    private val futuro = "2027-02-28T03:00:00Z"
    private val pasado = "2026-10-01T03:00:00Z"

    private fun orden(
        folio: String = "BT-1",
        status: String = "COMPLETED",
        metodo: String = "CARD",
        total: String = "812.00",
        inicio: String = futuro,
        estadoDelEvento: String = "PUBLISHED",
        eventoId: String = "e1",
        creada: String = "2026-12-18T16:00:00Z",
        vence: String? = null,
        reembolsos: String = "",
        extra: String = "",
        boletos: Int = 2,
    ): String = """{"publicId":"$folio","status":"$status","paymentMethod":"$metodo","totalAmount":"$total","createdAt":"$creada",
        ${vence?.let { "\"expiresAt\":\"$it\"," } ?: ""}
        "items":[{"quantity":$boletos}],"refunds":[$reembolsos],$extra
        "event":{"id":"$eventoId","title":"Noche de Stand Up","startsAt":"$inicio","status":"$estadoDelEvento"}}"""

    private fun compras(vararg ordenes: String): List<Compra> = parseCompras("[${ordenes.joinToString(",")}]")
    private fun compra(orden: String): Compra = compras(orden).single()

    private val reembolsoPendiente = """{"id":"r1","amount":"1160.00","status":"PENDING"}"""

    /* ── Secciones ── */

    @Test
    fun pagadaDeEventoPorVenirEstaEnCursoYLaPasadaEnHistorial() {
        assertEquals(V4SeccionDeCompra.EN_CURSO, V4MisComprasLogica.seccion(compra(orden()), ahora))
        assertEquals(V4SeccionDeCompra.HISTORIAL, V4MisComprasLogica.seccion(compra(orden(inicio = pasado)), ahora))
    }

    @Test
    fun eventoCanceladoOApartadoVencidoVanAlHistorial() {
        assertEquals(V4SeccionDeCompra.HISTORIAL, V4MisComprasLogica.seccion(compra(orden(estadoDelEvento = "CANCELLED")), ahora))
        val vencida = compra(orden(status = "PENDING", vence = "2026-12-20T00:00:00Z"))
        assertEquals(V4SeccionDeCompra.HISTORIAL, V4MisComprasLogica.seccion(vencida, ahora))
    }

    @Test
    fun porPagarATiempoEstaEnCurso() {
        val c = compra(orden(status = "PENDING", vence = "2026-12-25T00:00:00Z"))
        assertEquals(V4SeccionDeCompra.EN_CURSO, V4MisComprasLogica.seccion(c, ahora))
    }

    @Test
    fun laQueEsperaLaCuentaSeAvisaArribaYSeListaEnHistorial() {
        val c = compra(orden(status = "PENDING_REFUND", metodo = "OXXO", estadoDelEvento = "CANCELLED", reembolsos = reembolsoPendiente))
        assertEquals(V4SeccionDeCompra.HISTORIAL, V4MisComprasLogica.seccion(c, ahora))
        val aviso = V4MisComprasLogica.pendientes(listOf(c), ahora).single()
        assertEquals(V4TipoDePendiente.DAR_CUENTA, aviso.tipo)
        assertEquals("Falta tu cuenta para devolverte el dinero", aviso.titulo)
        assertEquals("«Noche de Stand Up» se canceló. Danos una CLABE a tu nombre y te devolvemos $1,160.00.", aviso.detalle)
        assertEquals("Dar mi cuenta", aviso.boton)
    }

    @Test
    fun sinEventoCanceladoElAvisoNoDiceQueSeCancelo() {
        val c = compra(orden(status = "PENDING_REFUND", metodo = "OXXO", reembolsos = reembolsoPendiente))
        val aviso = V4MisComprasLogica.pendientes(listOf(c), ahora).single()
        assertEquals("«Noche de Stand Up»: danos una CLABE a tu nombre y te devolvemos $1,160.00.", aviso.detalle)
    }

    /* ── Avisos de pago ── */

    @Test
    fun soloAvisaElUltimoIntentoConTarjetaQueSePuedeTerminar() {
        val lista = compras(
            orden(folio = "BT-1", status = "PENDING", creada = "2026-12-24T16:00:00Z", vence = "2026-12-24T19:00:00Z"),
            orden(folio = "BT-2", status = "PENDING", creada = "2026-12-24T17:00:00Z", vence = "2026-12-24T19:00:00Z"),
            orden(folio = "BT-3", status = "PENDING", metodo = "OXXO", eventoId = "e2", vence = "2026-12-25T19:00:00Z"),
            orden(folio = "BT-4", eventoId = "e3"),
        )
        val avisos = V4MisComprasLogica.pendientes(lista, ahora)
        assertEquals(listOf("BT-2"), avisos.map { it.compra.folio })
        assertEquals(V4TipoDePendiente.TERMINAR_PAGO, avisos.single().tipo)
    }

    @Test
    fun nadaQuePedirSinPendientes() {
        assertTrue(V4MisComprasLogica.pendientes(compras(orden(), orden(folio = "BT-2", inicio = pasado)), ahora).isEmpty())
    }

    /* ── Filas ── */

    @Test
    fun filaPagadaDiceBoletosYDia() {
        val f = V4MisComprasLogica.fila(compra(orden()), ahora)
        assertEquals("2 boletos · sáb 27 feb", f.detalle)
        assertEquals("Pagada", f.estado)
        assertEquals(V4Tono.Ok, f.tono)
        assertEquals(812.0, f.importe, 0.001)
    }

    @Test
    fun filaDeEventoCanceladoSinCuenta() {
        val f = V4MisComprasLogica.fila(
            compra(orden(status = "PENDING_REFUND", metodo = "OXXO", estadoDelEvento = "CANCELLED", reembolsos = reembolsoPendiente)),
            ahora,
        )
        assertEquals("2 boletos · El evento se canceló", f.detalle)
        assertEquals("Falta tu cuenta", f.estado)
    }

    @Test
    fun rechazadaYLiberadaNoSeCobro() {
        val f = V4MisComprasLogica.fila(compra(orden(status = "FAILED", vence = "2026-12-20T00:00:00Z", boletos = 1)), ahora)
        assertEquals("1 boleto · El banco rechazó el pago", f.detalle)
        assertEquals("No te cobramos", f.estado)
        assertEquals(0.0, f.importe, 0.001)
    }

    @Test
    fun vencidaNoAfirmaQueNoSeCobro() {
        val f = V4MisComprasLogica.fila(compra(orden(status = "PENDING", vence = "2026-12-20T00:00:00Z")), ahora)
        assertEquals("Venció", f.estado)
        assertEquals(812.0, f.importe, 0.001)
    }

    /* ── Recibo ── */

    private val boletosNumerados = """"subtotal":"600.00","fees":"100.00","taxAmount":"112.00","discountAmount":"0",
        "items":[{"quantity":2,"tickets":[{"section":"Platea baja","row":"F","seatNumber":"12"},{"section":"Platea baja","row":"F","seatNumber":"11"}]}]"""

    private fun conDesglose(json: String): String =
        """[{"publicId":"BT-1","status":"COMPLETED","totalAmount":"812.00",$json,"event":{"id":"e1","title":"T","image":"/a.jpg"}}]"""

    @Test
    fun elReciboUsaLosImportesDelServidorYDiceLosLugares() {
        val raw = conDesglose(boletosNumerados)
        val extra = V4MisComprasLogica.extras(raw).getValue("BT-1")
        assertEquals("/a.jpg", extra.imagen)
        assertEquals("2 × Platea baja · Fila F · 11 y 12", extra.lugares)
        val lineas = V4MisComprasLogica.lineasDelRecibo(parseCompras(raw).single(), extra)
        assertEquals(
            listOf(
                V4LineaDeRecibo("2 × Platea baja · Fila F · 11 y 12", "$600.00"),
                V4LineaDeRecibo("Cargo por servicio", "$100.00"),
                V4LineaDeRecibo("IVA", "$112.00"),
            ),
            lineas,
        )
    }

    @Test
    fun sinDesgloseDelServidorNoSeCalculaNada() {
        val c = compra(orden())
        assertEquals(listOf(V4LineaDeRecibo("Boletos", "2"), V4LineaDeRecibo("Pago", "Tarjeta")), V4MisComprasLogica.lineasDelRecibo(c, null))
        assertNull(V4MisComprasLogica.extras("[${orden()}]").getValue("BT-1").desglose)
    }

    @Test
    fun rotulosYSubtitulos() {
        assertEquals("Total pagado", V4MisComprasLogica.rotuloDelTotal(compra(orden()), ahora))
        assertEquals("Total a pagar", V4MisComprasLogica.rotuloDelTotal(compra(orden(status = "PENDING", vence = "2026-12-25T00:00:00Z")), ahora))
        assertEquals("Comprada el vie 18 dic · Tarjeta", V4MisComprasLogica.subtituloDelDetalle(compra(orden()), ahora))
    }

    @Test
    fun laFechaDeOtroAnioLoDice() {
        assertEquals("sáb 27 feb", V4MisComprasLogica.fechaCorta(futuro, null, ahora))
        assertEquals("jue 27 feb 2025", V4MisComprasLogica.fechaCorta("2025-02-28T03:00:00Z", null, ahora))
        assertEquals("", V4MisComprasLogica.fechaCorta(null, null, ahora))
    }
}
