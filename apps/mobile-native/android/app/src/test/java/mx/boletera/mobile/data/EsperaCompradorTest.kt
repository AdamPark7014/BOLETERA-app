package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

/** `GET waitlist/claim/:token` (waitlist.service.ts) y lo que la app hace con él. */
class EsperaCompradorTest {

    private val aviso = """
        {"id":"w1","status":"NOTIFIED","quantity":3,"offerId":"o-gen","reservedTicketId":null,"facePrice":650,
         "claimExpiresAt":"2026-12-14T19:00:00.000Z","email":"a***@mail.com",
         "event":{"id":"e1","title":"Noche Indie CDMX","slug":"noche-indie-cdmx","startsAt":"2026-12-15T02:00:00.000Z","organizationId":"org","image":"/demo/portadas/noche-indie.jpg"}}
    """.trimIndent()

    @Test
    fun leeElAvisoComoLoManda_elApi() {
        val c = parseWaitlistClaim("tok", aviso)
        assertEquals("tok", c.token)
        assertEquals("Noche Indie CDMX", c.eventTitle)
        assertEquals("noche-indie-cdmx", c.eventSlug)
        assertEquals("e1", c.eventId)
        assertEquals("o-gen", c.offerId)
        assertEquals(3, c.quantity)
        assertEquals(650.0, c.facePrice!!, 0.0)
        assertEquals("2026-12-14T19:00:00.000Z", c.expiresAt)
        assertEquals("2026-12-15T02:00:00.000Z", c.eventStartsAt)
        // El API no manda apartados: el aviso no cobra por su cuenta.
        assertTrue(c.holdIds.isEmpty())
    }

    @Test
    fun faltantesNoTruenan() {
        val c = parseWaitlistClaim("t", """{"id":"w","event":{"id":"e","title":"X"}}""")
        assertEquals(1, c.quantity)
        assertNull(c.facePrice)
        assertNull(c.offerId)
        assertNull(c.eventSlug)
        // Sin slug se abre con el id del evento.
        assertEquals("e", destinoDeEspera(c))
        assertEquals("noche-indie-cdmx", destinoDeEspera(parseWaitlistClaim("t", aviso)))
        assertNull(destinoDeEspera(WaitlistClaim("t", null, null, null, emptyList(), null, null)))
    }

    @Test
    fun cadaFallaSeEntiendeDistinto() {
        assertEquals(FallaEspera.NoEncontrada, fallaDeEspera(ApiException(404, "No encontramos eso")))
        assertEquals(FallaEspera.Vencida, fallaDeEspera(ApiException(400, "El turno venció")))
        assertEquals(FallaEspera.SinSenal, fallaDeEspera(IOException("sin red")))
        assertEquals(FallaEspera.SinSenal, fallaDeEspera(ApiException(0, "Sin conexión")))
        assertEquals(FallaEspera.Otra, fallaDeEspera(ApiException(500, "boom")))
        assertEquals(FallaEspera.Otra, fallaDeEspera(IllegalStateException("x")))
    }

    private fun oferta(id: String, disponible: Boolean = true, quedan: Int? = null) =
        OfferCard(id, "Zona $id", null, 100.0, 120.0, quedan, disponible)

    @Test
    fun laZonaOfrecidaQuedaElegidaSiAunSePuedeComprar() {
        val ofertas = listOf(oferta("a"), oferta("o-gen"), oferta("c"))
        assertEquals("o-gen", ofertaDeEspera(ofertas, "o-gen")?.id)
        // Agotada (no disponible o sin lugares): la ficha deja la de siempre.
        assertNull(ofertaDeEspera(listOf(oferta("o-gen", disponible = false)), "o-gen"))
        assertNull(ofertaDeEspera(listOf(oferta("o-gen", quedan = 0)), "o-gen"))
        assertNull(ofertaDeEspera(ofertas, "no-existe"))
        assertNull(ofertaDeEspera(ofertas, null))
        assertNull(ofertaDeEspera(ofertas, " "))
    }

    @Test
    fun losBoletosOfrecidosNuncaSonMenosDeUno() {
        assertEquals(3, cantidadDeEspera(3))
        assertEquals(1, cantidadDeEspera(0))
        assertEquals(1, cantidadDeEspera(-2))
        assertEquals(1, cantidadDeEspera(null))
    }

    @Test
    fun elRelojCuentaDesdeLaHoraDelApi() {
        val vence = "2026-12-14T19:00:00.000Z"
        val ahora = FormatoEquipo.parseInstante("2026-12-14T18:00:30.000Z")!!
        assertEquals(3570, segundosRestantes(vence, ahora))
        // Ya pasó: cero, nunca negativo.
        assertEquals(0, segundosRestantes(vence, FormatoEquipo.parseInstante("2026-12-14T20:00:00.000Z")!!))
        assertNull(segundosRestantes(null, ahora))
        assertNull(segundosRestantes("basura", ahora))
    }

    @Test
    fun elTiempoSeEscribeComoReloj() {
        assertEquals("59:30", tiempoRestanteTexto(3570))
        assertEquals("0:45", tiempoRestanteTexto(45))
        assertEquals("0:00", tiempoRestanteTexto(0))
        assertEquals("0:00", tiempoRestanteTexto(-5))
        assertEquals("1:02:03", tiempoRestanteTexto(3723))
    }
}
