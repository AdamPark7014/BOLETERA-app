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

    @Test
    fun leeElCargoDelApiSeaNumeroOTexto() {
        val numero = parseResaleListings("""[{"id":"a","askingPrice":1000,"fee":150.5}]""").single()
        assertEquals(150.5, numero.fee!!, 0.0)
        val texto = parseResaleListings("""[{"id":"b","askingPrice":1000,"fee":"87.25"}]""").single()
        assertEquals(87.25, texto.fee!!, 0.0)
        // Sin cargo, o con algo que no es número, queda vacío: el teléfono no inventa ni calcula el total.
        assertEquals(null, parseResaleListings("""[{"id":"c","askingPrice":1000}]""").single().fee)
        assertEquals(null, parseResaleListings("""[{"id":"d","askingPrice":1000,"fee":null}]""").single().fee)
        assertEquals(null, parseResaleListings("""[{"id":"e","askingPrice":1000,"fee":"abc"}]""").single().fee)
    }

    @Test
    fun elPagoLlegaEnPaymentActionOEnPaymentConCargoYMonto() {
        val a = parseResaleCheckout("""{"publicId":"p1","status":"PENDING","fee":"10.00","amount":1010,
            "paymentAction":{"redirectUrl":"https://pago/x","reference":"R1"}}""")
        assertEquals("p1", a.publicId)
        assertEquals("https://pago/x", a.redirectUrl)
        assertEquals("R1", a.reference)
        assertEquals(10.0, a.fee!!, 0.0)
        assertEquals(1010.0, a.amount!!, 0.0)

        val b = parseResaleCheckout("""{"id":"i2","payment":{"redirectUrl":"https://pago/y"}}""")
        assertEquals("i2", b.publicId)
        assertEquals("PENDING", b.status)
        assertEquals("https://pago/y", b.redirectUrl)
        assertEquals(null, b.fee)
        assertEquals(null, b.amount)

        // Al consultar el pago manda el publicId que se pidió.
        assertEquals("pedido", parseResaleCheckout("""{"status":"PAID"}""", publicIdPorOmision = "pedido").publicId)
    }
}
