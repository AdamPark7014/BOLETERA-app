package mx.boletera.mobile.ui.admin

import mx.boletera.mobile.data.FiltroOrdenes
import mx.boletera.mobile.data.ZonaResumen
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Capataz r4, ronda 5 de Android: administrador (ADM-A4-06 y ADM-A4-15). */
class AdminRonda5Test {
    private fun zona(n: String, vendidos: Int, capacidad: Int = 100) =
        ZonaResumen(n, n, 100.0, capacidad, vendidos, 0, capacidad - vendidos, vendidos * 100.0)

    @Test fun elRankingNoMencionaZonasSinVentas() {
        val zonas = (1..10).map { zona("Z$it", if (it <= 4) it * 10 else 0) }
        val r = rankingDeZonas(zonas)
        assertTrue(r.masVendidas.all { it.vendidos > 0 })
        assertTrue(r.menosVendidas.all { it.vendidos > 0 })
        assertEquals(listOf("Z4", "Z3", "Z2"), r.masVendidas.map { it.nombre })
        assertEquals(listOf("Z1"), r.menosVendidas.map { it.nombre })
        // Una zona no sale en las dos listas.
        assertTrue(r.masVendidas.intersect(r.menosVendidas.toSet()).isEmpty())
    }

    @Test fun conUnaSolaZonaVendidaNoHayRanking() {
        val zonas = (1..8).map { zona("Z$it", if (it == 1) 5 else 0) }
        val r = rankingDeZonas(zonas)
        assertTrue(r.masVendidas.isEmpty() && r.menosVendidas.isEmpty())
        assertTrue(rankingDeZonas(emptyList()).masVendidas.isEmpty())
    }

    @Test fun elBotonDelVacioDiceBorrarBusquedaSoloConTexto() {
        assertEquals("Borrar búsqueda", textoParaQuitarFiltros(FiltroOrdenes(texto = "ana")))
        assertEquals("Quitar filtros", textoParaQuitarFiltros(FiltroOrdenes(texto = "ana", estado = "PAID")))
        assertEquals("Quitar filtros", textoParaQuitarFiltros(FiltroOrdenes(estado = "PAID")))
    }
}
