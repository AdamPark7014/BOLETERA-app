package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Corte de caja (21-12-2026): cada venta reciente dice su zona («2 × Platea baja»); sin ella, la fila queda como siempre. */
class TaquillaCorteZonasTest {

    private fun resumen(venta: String) = parsePosResumen(
        """{"totalTransactions":1,"totalRevenue":3000,"cashSales":3000,"cardSales":0,"compCount":0,"openingCash":0,
            "dropsTotal":0,"expectedCash":3000,"cashVariancePinThreshold":50,"startTime":"2026-12-21T00:00:00.000Z",
            "recentSales":[$venta]}""",
    ).recientes.single()

    private val comun = """"orderId":"o1","publicId":"BT-1","eventTitle":"Daniel Boaventura","total":3000,"paymentMethod":"CASH","createdAt":"2026-12-21T03:36:00.000Z","isComp":false"""

    @Test
    fun unaZonaDiceCuantosBoletosDeCual() {
        val v = resumen("""{$comun,"quantity":2,"zoneName":"Platea baja","zones":[{"offerId":"pb","name":"Platea baja","quantity":2}]}""")
        assertEquals(listOf("Platea baja" to 2), v.zonas)
        assertEquals("2 × Platea baja", tituloDeVentaReciente(v))
        assertNull(zonasDeVenta(v))
    }

    @Test
    fun conVariasZonasElTituloSigueSiendoLosBoletosYLosNombresVanEnElDetalle() {
        val v = resumen(
            """{$comun,"quantity":3,"zoneName":"Platea baja + Luneta",
                "zones":[{"offerId":"pb","name":"Platea baja","quantity":2},{"offerId":"lu","name":"Luneta","quantity":1}]}""",
        )
        assertEquals("3 boletos", tituloDeVentaReciente(v))
        assertEquals("Platea baja + Luneta", zonasDeVenta(v))
    }

    @Test
    fun sinZonasEnElApiLaFilaEsComoSiempre() {
        val v = resumen("""{$comun,"quantity":1}""")
        assertEquals(emptyList<Pair<String, Int>>(), v.zonas)
        assertEquals("1 boleto", tituloDeVentaReciente(v))
        assertNull(zonasDeVenta(v))
        // `zones` vacío o `zoneName` null (la venta no trae nombre): igual.
        assertEquals("2 boletos", tituloDeVentaReciente(resumen("""{$comun,"quantity":2,"zoneName":null,"zones":[]}""")))
    }

    @Test
    fun conSoloZoneNameDeUnaZonaTambienSeEntiende() {
        val v = resumen("""{$comun,"quantity":4,"zoneName":"Balcón"}""")
        assertEquals("4 × Balcón", tituloDeVentaReciente(v))
        // Varias zonas sin el desglose: no se adivina cuántos boletos son de cada una.
        assertEquals(emptyList<Pair<String, Int>>(), resumen("""{$comun,"quantity":4,"zoneName":"A + B"}""").zonas)
    }
}
