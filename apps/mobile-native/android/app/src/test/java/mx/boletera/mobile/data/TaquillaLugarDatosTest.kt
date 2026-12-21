package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Lugar exacto en la taquilla: lo que se manda al apartar y al cobrar (mismo contrato que iPhone y la taquilla web). */
class TaquillaLugarDatosTest {

    private fun venta(asientos: List<String> = emptyList(), cantidad: Int = asientos.size.coerceAtLeast(1)) = PosVenta(
        eventId = "e1", offerId = "o1", cantidad = cantidad, metodo = MetodoPago.EFECTIVO, tipos = emptyMap(), asientos = asientos,
    )

    @Test
    fun apartarConAsientosManda_seatIds_y_noManda_quantity() {
        val c = TaquillaApartados.cuerpoApartar("t1", "s1", "e1", "o1", 2, listOf("A-1", "A-2"))
        assertEquals(2, c.getJSONArray("seatIds").length())
        assertEquals("A-1", c.getJSONArray("seatIds").getString(0))
        assertFalse(c.has("quantity"))
        assertEquals("o1", c.getString("offerId"))
        assertEquals("t1", c.getString("terminalId"))
        assertEquals("s1", c.getString("sessionId"))
    }

    @Test
    fun apartarSinAsientosSigueSiendoPorZonaYCantidad() {
        val c = TaquillaApartados.cuerpoApartar("t1", "s1", "e1", "o1", 3)
        assertEquals(3, c.getInt("quantity"))
        assertFalse(c.has("seatIds"))
    }

    @Test
    fun elCobroManda_seatIds_junto_a_los_apartados() {
        val d = cuerpoDeCobro("t1", "s1", "u1", venta(listOf("A-1", "A-2")), "id-1", 500.0, 0.0, holdIds = listOf("h1", "h2"))
            .getJSONObject("checkoutData")
        assertEquals(2, d.getJSONArray("seatIds").length())
        assertEquals("A-2", d.getJSONArray("seatIds").getString(1))
        assertEquals(2, d.getJSONArray("holdIds").length())
        // La cantidad de la orden es la de asientos.
        assertEquals(2, d.getInt("quantity"))
    }

    @Test
    fun elCobroSinAsientosNoManda_seatIds() {
        val d = cuerpoDeCobro("t1", "s1", "u1", venta(), "id-1", 500.0, 0.0).getJSONObject("checkoutData")
        assertFalse(d.has("seatIds"))
    }

    @Test
    fun otrosAsientosSonOtraVentaYElOrdenNoImporta() {
        assertNotEquals(venta(listOf("A-1", "A-2")).firma(), venta(listOf("A-1", "A-3")).firma())
        assertEquals(venta(listOf("A-1", "A-2")).firma(), venta(listOf("A-2", "A-1")).firma())
        // Por zona y cantidad, la firma de siempre.
        assertNotEquals(venta().firma(), venta(listOf("A-1")).firma())
        assertTrue(!venta().firma().contains("|s="))
    }

    @Test
    fun conAsientosExactosNoSeVendeSinSenal() {
        assertNull(VentaSinSenal.razonQueNoPuede(venta()))
        val razon = VentaSinSenal.razonQueNoPuede(venta(listOf("A-1")))
        assertNotNull(razon)
        assertTrue(razon!!.contains("señal"))
    }

    @Test
    fun elAvisoDeOcupadoDiceQueVolverAlPlanoSiHayAsientos() {
        assertTrue(TaquillaApartados.textoOcupado(1, conAsientos = true).contains("elige otro"))
        assertTrue(TaquillaApartados.textoOcupado(3, conAsientos = true).contains("uno de esos asientos"))
        // Sin asientos, el texto de siempre.
        assertTrue(TaquillaApartados.textoOcupado(1).contains("ese lugar"))
    }

    @Test
    fun laZonaDelServidorLlegaALaOferta() {
        val raw = """[{"id":"ev1","title":"Concierto","offers":[
            {"id":"o1","name":"Platea 102","zone":"platea-102","basePrice":850,"remainingQuantity":40,"isAvailable":true},
            {"id":"o2","name":"General","basePrice":300,"remainingQuantity":10}]}]"""
        val f = parsePosFunciones(raw).single()
        assertEquals("platea-102", f.ofertas.first { it.id == "o1" }.zona)
        assertNull(f.ofertas.first { it.id == "o2" }.zona)
    }
}
