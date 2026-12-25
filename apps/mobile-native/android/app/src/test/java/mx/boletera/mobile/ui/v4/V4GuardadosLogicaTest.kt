package mx.boletera.mobile.ui.v4

import java.time.Instant
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.data.Guardado
import mx.boletera.mobile.data.parseCatalogEvent
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Guardados (láminas 147 y 148): qué chip lleva cada tarjeta y qué fichas se piden. */
class V4GuardadosLogicaTest {
    private fun ms(iso: String): Long = Instant.parse(iso).toEpochMilli()

    // 24 de diciembre de 2026, 12:00 en México.
    private val ahora = ms("2026-12-24T18:00:00Z")

    private fun guardado(
        id: String = "e1",
        inicio: String? = "2027-02-28T03:00:00Z",
        estado: String? = "PUBLISHED",
        zona: String? = null,
    ) = Guardado(id, "slug-$id", "Sinfónica Nocturna", null, inicio, estado, "Auditorio", "Puebla", null, zona)

    private fun ficha(abre: String? = null, desde: Double = 812.0, agotadas: List<Boolean> = listOf(false), zona: String? = null): CatalogEvent {
        val ofertas = agotadas.mapIndexed { i, agotada -> """{"id":"o$i","name":"Zona $i","isAvailable":${!agotada}}""" }.joinToString(",")
        val extra = listOfNotNull(abre?.let { "\"salesStartAt\":\"$it\"" }, zona?.let { "\"timezone\":\"$it\"" }).joinToString("") { ",$it" }
        return parseCatalogEvent(JSONObject("""{"id":"e1","title":"Sinfónica Nocturna","minPriceAllIn":$desde,"offers":[$ofertas]$extra}"""))
    }

    private fun chip(g: Guardado = guardado(), f: CatalogEvent? = ficha(), enLista: Boolean = false) =
        V4GuardadosLogica.chip(g, f, ahora, enLista)

    @Test
    fun conPrecioDiceDesde() {
        assertEquals(V4ChipDeGuardado("Desde $812.00", V4TonoDeChip.PRECIO), chip())
    }

    @Test
    fun sinFichaONiPrecioNoSeInventaNada() {
        assertNull(chip(f = null))
        assertNull(chip(f = ficha(desde = 0.0)))
    }

    @Test
    fun ventaPorAbrirDiceDiaYHoraDelRecinto() {
        // Lunes 22 de febrero de 2027 a las 10:00 de México.
        val c = chip(f = ficha(abre = "2027-02-22T16:00:00Z"))
        assertEquals(V4ChipDeGuardado("Abre lun 22 feb · 10:00", V4TonoDeChip.ORO), c)
    }

    @Test
    fun ventaQueAbreHoyOMananaLoDiceAsi() {
        assertEquals("Abre hoy · 16:00", chip(f = ficha(abre = "2026-12-24T22:00:00Z"))?.texto)
        assertEquals("Abre mañana · 10:00", chip(f = ficha(abre = "2026-12-25T16:00:00Z"))?.texto)
    }

    @Test
    fun enOtraZonaLoDice() {
        val c = chip(f = ficha(abre = "2027-02-22T16:00:00Z", zona = "America/Cancun"))
        assertEquals("Abre lun 22 feb · 11:00 · hora de Cancún", c?.texto)
    }

    @Test
    fun ventaYaAbiertaVuelveAlPrecio() {
        assertEquals("Desde $812.00", chip(f = ficha(abre = "2026-12-01T16:00:00Z"))?.texto)
    }

    @Test
    fun agotadoSoloSiTodasLasZonasLoEstan() {
        assertEquals(V4ChipDeGuardado("Agotado", V4TonoDeChip.GRIS), chip(f = ficha(agotadas = listOf(true, true))))
        assertEquals("Agotado · en lista", chip(f = ficha(agotadas = listOf(true)), enLista = true)?.texto)
        assertEquals("Desde $812.00", chip(f = ficha(agotadas = listOf(true, false)), enLista = true)?.texto)
        // Sin ofertas no se puede afirmar que esté agotado.
        assertEquals("Desde $812.00", chip(f = ficha(agotadas = emptyList()))?.texto)
    }

    @Test
    fun canceladoYPasadoMandanSobreLaFicha() {
        assertEquals(V4ChipDeGuardado("Cancelado", V4TonoDeChip.ERROR), chip(g = guardado(estado = "CANCELLED")))
        assertEquals(V4ChipDeGuardado("Ya pasó", V4TonoDeChip.GRIS), chip(g = guardado(inicio = "2026-11-01T03:00:00Z")))
    }

    @Test
    fun fichasSoloDeLoQueSigueEnPieYConTope() {
        val muchos = (1..20).map { guardado(id = "e$it") }
        val lista = listOf(guardado(id = "cancelado", estado = "CANCELLED"), guardado(id = "pasado", inicio = "2026-01-01T03:00:00Z")) + muchos
        val pedir = V4GuardadosLogica.fichasPorPedir(lista, ahora)
        assertEquals(V4GuardadosLogica.TOPE_DE_FICHAS, pedir.size)
        assertEquals("e1", pedir.first().eventId)
    }

    @Test
    fun conLoQueMandaElApiNoHaceFaltaLaFicha() {
        val g = mx.boletera.mobile.data.parseGuardados(
            """{"items":[{"eventId":"e1","event":{"id":"e1","slug":"s","title":"Sinfónica","startsAt":"2027-02-28T03:00:00Z","status":"SCHEDULED","minPriceAllIn":812,"soldOut":false,"salesStartAt":null}}]}""",
        ).single()
        assertEquals(V4ChipDeGuardado("Desde $812.00", V4TonoDeChip.PRECIO), V4GuardadosLogica.chip(g, null, ahora))
        assertEquals(emptyList<Guardado>(), V4GuardadosLogica.fichasPorPedir(listOf(g), ahora))
        val agotado = g.copy(agotado = true)
        assertEquals(V4ChipDeGuardado("Agotado", V4TonoDeChip.GRIS), V4GuardadosLogica.chip(agotado, null, ahora))
        val abre = g.copy(ventaAbre = "2027-01-11T16:00:00Z")
        assertEquals(V4TonoDeChip.ORO, V4GuardadosLogica.chip(abre, null, ahora)?.tono)
    }

    @Test
    fun unServidorViejoSinDecisionSiguePidiendoLaFicha() {
        assertEquals(listOf(guardado()), V4GuardadosLogica.fichasPorPedir(listOf(guardado()), ahora))
    }
}
