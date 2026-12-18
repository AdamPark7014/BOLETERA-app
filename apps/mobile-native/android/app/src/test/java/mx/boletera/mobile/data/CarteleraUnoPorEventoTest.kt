package mx.boletera.mobile.data

import mx.boletera.mobile.ui.comprador.aCard
import mx.boletera.mobile.ui.comprador.lugarYPrecio
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** La cartelera junta las fechas de un mismo evento en una tarjeta «N fechas», como la web. */
class CarteleraUnoPorEventoTest {
    private fun evento(id: String, serie: String?, agotado: Boolean = false, dateCount: Int? = null): String {
        val series = if (serie == null) "null" else "{\"id\":\"$serie\"" + (dateCount?.let { ",\"dateCount\":$it" } ?: "") + "}"
        return "{\"id\":\"$id\",\"slug\":\"$id\",\"title\":\"Mijares\",\"startsAt\":\"2099-01-0${id.last()}T02:00:00Z\"," +
            "\"venue\":{\"name\":\"Auditorio\",\"city\":\"Puebla\"},\"minPriceAllIn\":500,\"currency\":\"MXN\",\"series\":$series," +
            "\"offers\":[{\"id\":\"o$id\",\"name\":\"General\",\"basePrice\":450,\"allInPrice\":500," +
            "\"remainingQuantity\":${if (agotado) 0 else 10},\"isAvailable\":true}]}"
    }

    private fun lista(vararg e: String) =
        JSONArray("[${e.joinToString(",")}]").let { arr -> (0 until arr.length()).map { parseCatalogEvent(arr.getJSONObject(it)) } }

    @Test
    fun juntaLasFechasEnUnaTarjeta() {
        val r = unoPorEvento(lista(evento("e1", "s1"), evento("e2", null), evento("e3", "s1"), evento("e4", "s1")))
        assertEquals(listOf("e1", "e2"), r.map { it.id })
        assertEquals(3, r[0].fechasTotal)
        assertEquals(1, r[1].fechasTotal)
        assertTrue(lugarYPrecio(r[0].aCard()).startsWith("3 fechas · desde"))
        assertTrue(lugarYPrecio(r[1].aCard()).startsWith("Auditorio"))
    }

    @Test
    fun siLaPrimeraSeAgotoEnsenaLaSiguiente() {
        val r = unoPorEvento(lista(evento("e1", "s1", agotado = true), evento("e2", "s1")))
        assertEquals(listOf("e2"), r.map { it.id })
        assertEquals(2, r[0].fechasTotal)
    }

    @Test
    fun usaElTotalDelApiSiLaPaginaTraeMenos() {
        val r = unoPorEvento(lista(evento("e1", "s1", dateCount = 10)))
        assertEquals(10, r[0].fechasTotal)
    }
}
