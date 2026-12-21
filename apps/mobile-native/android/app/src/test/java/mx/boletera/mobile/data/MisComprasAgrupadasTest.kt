package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MisComprasAgrupadasTest {
    private val ahora = FormatoEquipo.parseInstante("2026-12-20T18:00:00Z")!!

    private fun compra(
        folio: String,
        estado: String = "PENDING",
        evento: String? = "ev1",
        creada: String = "2026-12-20T17:00:00Z",
        vence: String? = "2026-12-20T19:00:00Z",
    ) = parseCompra(
        org.json.JSONObject()
            .put("publicId", folio)
            .put("status", estado)
            .put("totalAmount", "1841.40")
            .put("createdAt", creada)
            .also { if (vence != null) it.put("expiresAt", vence) }
            .also { if (evento != null) it.put("event", org.json.JSONObject().put("id", evento).put("title", "Clásico Regio")) },
    )!!

    @Test
    fun tresIntentosDelMismoEventoSeVuelvenUnaFilaConLosDemasDebajo() {
        val lista = listOf(
            compra("a", creada = "2026-12-20T16:00:00Z"),
            compra("b", creada = "2026-12-20T17:30:00Z"),
            compra("c", creada = "2026-12-20T17:00:00Z"),
        )
        val g = agruparIntentos(lista, ahora)
        assertEquals(1, g.size)
        assertEquals("b", g[0].principal.folio) // la más reciente es la que se paga
        assertEquals(listOf("c", "a"), g[0].anteriores.map { it.folio })
    }

    @Test
    fun unaSolaCompraNoSeAgrupaNiCambiaDeLugar() {
        val lista = listOf(compra("a"), compra("p", estado = "COMPLETED"), compra("x", evento = "ev2"))
        val g = agruparIntentos(lista, ahora)
        assertEquals(listOf("a", "p", "x"), g.map { it.principal.folio })
        assertTrue(g.all { it.anteriores.isEmpty() })
    }

    @Test
    fun lasPagadasYReembolsadasNuncaSeJuntan() {
        val lista = listOf(compra("a", estado = "COMPLETED"), compra("b", estado = "COMPLETED"), compra("c", estado = "REFUNDED"))
        assertEquals(3, agruparIntentos(lista, ahora).size)
    }

    @Test
    fun losApartadosVigentesYLosVencidosNoSeMezclan() {
        val lista = listOf(
            compra("vivo1", creada = "2026-12-20T17:50:00Z"),
            compra("vivo2", creada = "2026-12-20T17:40:00Z"),
            compra("vencido1", creada = "2026-12-19T10:00:00Z", vence = "2026-12-19T11:00:00Z"),
            compra("vencido2", creada = "2026-12-19T09:00:00Z", vence = "2026-12-19T10:00:00Z"),
        )
        val g = agruparIntentos(lista, ahora)
        assertEquals(listOf("vivo1", "vencido1"), g.map { it.principal.folio })
        assertEquals(listOf("vivo2"), g[0].anteriores.map { it.folio })
        assertEquals(listOf("vencido2"), g[1].anteriores.map { it.folio })
    }

    @Test
    fun sinEventoNoSeAgrupa() {
        val lista = listOf(compra("a", evento = null), compra("b", evento = null))
        assertEquals(2, agruparIntentos(lista, ahora).size)
    }

    @Test
    fun unPagoRechazadoDelMismoEventoTambienEntraEnElGrupo() {
        val lista = listOf(compra("a", estado = "FAILED", creada = "2026-12-20T17:55:00Z"), compra("b", creada = "2026-12-20T17:00:00Z"))
        val g = agruparIntentos(lista, ahora)
        assertEquals(1, g.size)
        assertEquals("a", g[0].principal.folio)
        assertEquals(listOf("b"), g[0].anteriores.map { it.folio })
    }
}
