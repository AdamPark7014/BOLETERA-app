package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Formas copiadas de `admin.service.ts listPayouts` y de `resale-seller-payout.service.ts list`. */
class PagosAdminTest {

    @Test
    fun `finanzas ve los pagos y solo administracion liquida`() {
        assertTrue(puedeVerPagos("finance"))
        assertTrue(puedeVerPagos("ADMIN"))
        assertFalse(puedeVerPagos("VENUE_MANAGER"))
        assertFalse(puedeVerPagos(null))
        assertTrue(puedeLiquidar("SUPER_ADMIN"))
        assertFalse(puedeLiquidar("FINANCE"))
    }

    @Test
    fun `lee los pagos a organizadores y la moneda que no se sabe`() {
        val l = parsePagosAOrganizadores(
            """{"byChannel":[],"payouts":[
            {"id":"a","grossRevenue":"18400","commission":"2760","netAmount":"15640","currency":"MXN","status":"PENDING","referenceId":null,
             "periodStart":"2026-12-01T18:00:00.000Z","periodEnd":"2026-12-08T18:00:00.000Z","currencyAmbiguous":false},
            {"id":"b","grossRevenue":"10","commission":"1","netAmount":"9.5","currency":"MXN","status":"COMPLETED","referenceId":"SPEI 9",
             "periodStart":null,"periodEnd":null,"currencyAmbiguous":true}],"currencies":["MXN"]}""",
        )
        assertEquals(listOf("a", "b"), l.map { it.id })
        assertTrue(l[0].abierto && l[0].pendiente)
        assertNull(l[0].referencia)
        assertEquals("$15,640", importeDePago(l[0].neto, l[0].moneda))
        assertEquals("1 dic – 8 dic", periodoDePago(l[0].desde, l[0].hasta))
        assertTrue(l[1].pagado)
        assertNull(l[1].moneda)
        assertEquals("9.50", importeDePago(l[1].neto, l[1].moneda))
        assertEquals("Periodo sin fechas", periodoDePago(l[1].desde, l[1].hasta))
    }

    @Test
    fun `lee los pagos de reventa que llegan como arreglo`() {
        val l = parsePagosAVendedores(
            """[{"id":"r1","publicId":"REV-1","sellerPayout":"700","fee":"70","currency":"MXN","payoutStatus":"PENDING","sellerClabe":"••••1234",
            "payoutReference":null,"payoutPaidAt":null,"completedAt":"2026-12-20T18:00:00.000Z","event":{"id":"e","title":"Clásico","slug":"c"}},
            {"id":"r2","publicId":null,"payoutStatus":"PAID"}]""",
        )
        assertEquals("Clásico", l[0].evento)
        assertFalse(l[0].pagado)
        assertEquals("••••1234", l[0].clabe)
        assertTrue(l[1].pagado)
        assertEquals("Evento", l[1].evento)
        assertTrue(parsePagosAVendedores("[]").isEmpty())
    }

    @Test
    fun `no suma monedas distintas y limpia la referencia`() {
        assertEquals("$300", totalDePagos(listOf(100.0 to "MXN", 200.0 to "MXN")))
        assertEquals("Varias monedas", totalDePagos(listOf(100.0 to "MXN", 200.0 to "USD")))
        assertEquals("$0", totalDePagos(emptyList()))
        assertEquals("200 USD", importeDePago(200.0, "usd"))
        assertEquals("SPEI 9", referenciaDePago("  SPEI 9 "))
        assertNull(referenciaDePago("   "))
        assertEquals(120, referenciaDePago("9".repeat(200))?.length)
    }

    @Test
    fun `los codigos de preventa salen uno por renglon`() {
        val c = Cupon(
            id = "x", nombre = "Preventa", tipo = "presale", estado = EstadoCupon.ACTIVO, empieza = null, termina = null, usosMaximos = 2, usados = 0,
            porPersona = 1, porcentaje = true, valor = 10.0, codigos = listOf("AB12", "CD34"),
        )
        assertEquals("codigo\nAB12\nCD34\n", c.csvDeCodigos)
    }
}
