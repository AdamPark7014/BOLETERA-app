package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Entregar abre con lo que falta por entregar; un servidor anterior (400) deja el buscador de siempre. */
class TaquillaPorEntregarTest {

    private fun orden(id: String, entregada: Boolean = false) = PosOrden(
        orderId = id, folio = "ORD-$id", comprador = "Ana", correo = null, total = 100.0, funcion = "Concierto",
        entregadaEn = if (entregada) "2026-12-20T20:00:00Z" else null, entregadaPor = null, boletos = emptyList(),
    )

    @Test
    fun unServidorAnteriorQueExigeTextoResponde400YSeCaeAlBuscador() {
        assertTrue(PorEntregar.servidorSinLista(ApiException(400, "Query required")))
    }

    @Test
    fun otrasFallasNoSonUnServidorViejo() {
        assertFalse(PorEntregar.servidorSinLista(ApiException(0, "Sin señal")))
        assertFalse(PorEntregar.servidorSinLista(ApiException(401, "x")))
        assertFalse(PorEntregar.servidorSinLista(ApiException(403, "x")))
        assertFalse(PorEntregar.servidorSinLista(ApiException(500, "x")))
        assertFalse(PorEntregar.servidorSinLista(java.io.IOException("sin red")))
    }

    @Test
    fun elEncabezadoCuentaSoloLoQueFalta() {
        assertEquals("Por entregar", PorEntregar.encabezado(emptyList()))
        assertEquals("Por entregar · 2", PorEntregar.encabezado(listOf(orden("1"), orden("2"), orden("3", entregada = true))))
        assertEquals("Por entregar", PorEntregar.encabezado(listOf(orden("1", entregada = true))))
        assertEquals(0, PorEntregar.cuantasFaltan(listOf(orden("1", entregada = true))))
    }
}
