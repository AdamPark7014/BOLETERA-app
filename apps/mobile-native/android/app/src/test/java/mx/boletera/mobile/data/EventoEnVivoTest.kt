package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Formas de respuesta copiadas de metrics.service.ts (`access`, `inventory`) y de resale (`stats`, `listings`). */
class EventoEnVivoTest {

    @Test
    fun elAccesoDiceCuantosEntraronYPorDonde() {
        val a = parseAccesoEnVivo(
            """{"ticketsSold":200,"ticketsCheckedIn":50,"ticketsNoShow":150,"trafficByAccessPoint":{"rows":[
                {"key":"GEN","label":"General","value":10,"percentOfTotal":20},{"key":"VIP","label":"VIP","value":40,"percentOfTotal":80}]}}""",
        )
        assertEquals("VIP", a.puntos.first().nombre)
        assertEquals(80, a.puntos.first().porcentaje)
        assertEquals("Ha entrado el 25 % de lo vendido.", a.resumen)
        assertEquals("Todavía no hay boletos vendidos.", parseAccesoEnVivo("{}").resumen)
        assertEquals("Aún no entra nadie.", parseAccesoEnVivo("""{"ticketsSold":3}""").resumen)
        assertEquals(3, parseAccesoEnVivo("""{"ticketsSold":3}""").sinEntrar)
    }

    @Test
    fun elAccesoPideLasUltimas48HorasDeEseEvento() {
        val r = rutaDeAcceso("ev 1", 1_798_329_600_000L)
        assertTrue(r.startsWith("metrics/access?from="))
        assertTrue(r.endsWith("eventId=ev+1"))
    }

    @Test
    fun losApartadosSonSoloDeEseEvento() {
        val d = parseLugaresDelEvento(
            """{"summary":{"totalCapacity":100,"sold":40,"held":3,"blocked":2,"available":55},"byZone":[
                {"eventId":"e1","tierName":"VIP","totalQuantity":50,"soldQuantity":20,"holdQuantity":3,"remainingQuantity":27},
                {"eventId":"e1","tierName":"General","totalQuantity":50,"holdQuantity":0},
                {"eventId":"e2","tierName":"Otra","totalQuantity":9,"holdQuantity":9}]}""",
            "e1", null,
        )
        assertEquals(listOf("VIP" to 3), d.zonas)
        assertEquals(3, d.apartados)
        assertNull(d.cortesias)
        assertEquals("1 boleto", boletosEnPalabras(1))
    }

    @Test
    fun laReventaPoneArribaLoMasCaroYAvisaDelSobreprecio() {
        val r = parseReventaDelEvento(
            """{"activeListings":2,"soldListings":1,"totalVolume":"900","markup":{"avg":15,"max":50}}""",
            """{"listings":[
                {"id":"a","askingPrice":"500","ticket":{"offer":{"name":"General","basePrice":"500"}}},
                {"id":"b","askingPrice":900,"pendingOffers":2,"priceComparison":{"originalPrice":600},"ticket":{"row":"C","seatNumber":"12","offer":{"name":"VIP"}}},
                {"askingPrice":1}]}""",
        )
        assertEquals(listOf("b", "a"), r.anuncios.map { it.id })
        assertEquals("Fila C · asiento 12", r.anuncios.first().lugar)
        assertEquals("+50 %", textoDeSobreprecio(r.anuncios.first().sobreprecio))
        assertEquals("Igual al original", textoDeSobreprecio(r.anuncios.last().sobreprecio))
        assertEquals(1, r.enAlerta)
        assertFalse(r.anuncios.last().enAlerta)
        assertEquals(900.0, r.volumen, 0.001)
        assertEquals("Sin dato", textoDeSobreprecio(null))
    }
}
