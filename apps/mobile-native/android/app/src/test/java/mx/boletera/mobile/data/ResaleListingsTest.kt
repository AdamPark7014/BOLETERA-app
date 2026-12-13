package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ResaleListingsTest {

    @Test
    fun arregloVacioNoTrunca() {
        // Era el caso real: el API manda `[]` y la pantalla decía «No se pudo cargar la reventa».
        assertTrue(parseResaleListings("[]").isEmpty())
        assertTrue(parseResaleListings("  []\n").isEmpty())
    }

    @Test
    fun leeArregloPeloneYObjetosConItems() {
        val uno = """{"id":"l1","askingPrice":950.5,"status":"ACTIVE","event":{"title":"Noche Indie"},
            "ticket":{"section":"Platea","row":"B","seatNumber":"12"}}"""
        val delArreglo = parseResaleListings("[$uno]")
        assertEquals(1, delArreglo.size)
        assertEquals("Noche Indie", delArreglo[0].eventTitle)
        assertEquals("Platea · Fila B · Asiento 12", delArreglo[0].seatLabel)
        assertEquals(950.5, delArreglo[0].askingPrice, 0.0)
        assertEquals("MXN", delArreglo[0].currency)

        assertEquals(1, parseResaleListings("""{"items":[$uno]}""").size)
        assertEquals(1, parseResaleListings("""{"listings":[$uno]}""").size)
        assertTrue(parseResaleListings("{}").isEmpty())
    }

    @Test
    fun tomaElIdDelEventoDelBoleto() {
        // El API de reventa no manda el título: solo ticket.eventId.
        val uno = """{"id":"l1","askingPrice":"2000","status":"ACTIVE","ticket":{"eventId":"ev9","section":"Pista General"}}"""
        val l = parseResaleListings("[$uno]").single()
        assertEquals("ev9", l.eventId)
        assertEquals(null, l.eventTitle)
        assertEquals(2000.0, l.askingPrice, 0.0)
    }
}
