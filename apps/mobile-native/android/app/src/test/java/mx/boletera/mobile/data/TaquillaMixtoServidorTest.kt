package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * «Últimas ventas» del Corte (21-12-2026): el API ya manda `paymentParts` en cada venta (la mixta con efectivo y tarjeta). Manda
 * el servidor, también en otro aparato; la marca que anota este teléfono al cobrar solo vale cuando el servidor no manda partes.
 */
class TaquillaMixtoServidorTest {

    private fun resumen(vararg ventas: String) = parsePosResumen(
        """{"totalTransactions":${ventas.size},"totalRevenue":500,"cashSales":50,"cardSales":450,"compCount":0,"openingCash":0,
            "dropsTotal":0,"expectedCash":50,"cashVariancePinThreshold":50,"startTime":"2026-12-21T00:00:00.000Z",
            "recentSales":[${ventas.joinToString(",")}]}""",
    ).recientes

    private fun venta(id: String, metodo: String, partes: String?, total: Double = 500.0, extra: String = "") =
        """{"orderId":"$id","publicId":"BT-$id","eventTitle":"Daniel Boaventura","total":$total,"paymentMethod":"$metodo",
            "quantity":2,"createdAt":"2026-12-21T03:36:00.000Z","isComp":false${partes?.let { ""","paymentParts":$it""" } ?: ""}$extra}"""

    private val mixta = """[{"method":"CASH","amount":50},{"method":"CARD","amount":450}]"""

    @Test
    fun laMixtaDelServidorDiceMixtoAunqueElMetodoDigaEfectivo() {
        val v = resumen(venta("1", "CASH", mixta)).single()
        assertEquals("CASH", v.metodo)
        assertEquals(listOf("CASH" to 50.0, "CARD" to 450.0), v.partes)
        assertEquals("Mixto · $50 ef. + $450 tj.", etiquetaDeMetodoDeVenta(v))
        assertEquals(50.0 to 450.0, mixtoDeVenta(v))
    }

    @Test
    fun unaVentaNormalTraeUnaSolaParteYNoEsMixta() {
        val v = resumen(venta("2", "CASH", """[{"method":"CASH","amount":500}]""")).single()
        assertEquals(listOf("CASH" to 500.0), v.partes)
        assertNull(mixtoDeVenta(v))
        assertEquals("Efectivo", etiquetaDeMetodoDeVenta(v))
        val t = resumen(venta("3", "CARD", """[{"method":"CARD","amount":500}]""")).single()
        assertEquals("Tarjeta", etiquetaDeMetodoDeVenta(t))
    }

    @Test
    fun conPartesDelServidorLaMarcaLocalSeIgnora() {
        // Esta caja anotó «mixto» para esa orden, pero el servidor dice que fue todo en efectivo: manda el servidor.
        val v = resumen(venta("4", "CASH", """[{"method":"CASH","amount":500}]""")).single()
        assertNull(mixtoDeVenta(v, 200.0 to 300.0))
        assertEquals("Efectivo", etiquetaDeMetodoDeVenta(v, 200.0 to 300.0))
        // Y al revés: el servidor dice mixta con otras cifras que la marca local; valen las del servidor.
        val m = resumen(venta("5", "CASH", mixta)).single()
        assertEquals("Mixto · $50 ef. + $450 tj.", etiquetaDeMetodoDeVenta(m, 200.0 to 300.0))
    }

    @Test
    fun sinPartesDelServidorSeUsaLaMarcaLocal() {
        // Un API anterior (o sin señal) no manda `paymentParts`: la marca local evita rotularla «Efectivo».
        val v = resumen(venta("6", "CASH", null)).single()
        assertEquals(emptyList<Pair<String, Double>>(), v.partes)
        assertEquals("Mixto · $200 ef. + $300 tj.", etiquetaDeMetodoDeVenta(v, 200.0 to 300.0))
        assertEquals("Efectivo", etiquetaDeMetodoDeVenta(v))
    }

    @Test
    fun laCortesiaNoEsMixtaNiConMarcaLocalNiConPartes() {
        val c = resumen(venta("7", "CASH", "[]", total = 0.0).replace(""""isComp":false""", """"isComp":true""")).single()
        assertEquals(emptyList<Pair<String, Double>>(), c.partes)
        assertNull(mixtoDeVenta(c, 200.0 to 300.0))
        assertEquals("Cortesía", etiquetaDeMetodoDeVenta(c, 200.0 to 300.0))
    }

    @Test
    fun partesConMontoCeroOSinMetodoNoCuentan() {
        val v = resumen(venta("8", "CASH", """[{"method":"cash","amount":500},{"method":"CARD","amount":0}]""")).single()
        assertEquals(listOf("CASH" to 500.0), v.partes)
        assertNull(mixtoDeVenta(v))
    }
}
