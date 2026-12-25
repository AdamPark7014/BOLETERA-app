package mx.boletera.mobile.data

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Quitar un lugar apartado: si el servidor no puede, el cajero lo sabe y el lugar sigue en la venta. */
class SoltarApartadoTest {

    @Test
    fun siElServidorNoPuedeSeAvisaQueSigueApartado() = runBlocking {
        val pedidos = mutableListOf<List<String>>()
        val aviso = TaquillaApartados.devolver(listOf("h1", "h2")) {
            pedidos.add(it)
            throw ApiException(500, "HTTP 500")
        }
        assertEquals("El servidor no responde. Inténtalo en un momento. Sigue apartado en esta venta.", aviso)
        assertEquals(listOf(listOf("h1", "h2")), pedidos)
    }

    @Test
    fun elMotivoDelServidorSeEnsenaTalCual() = runBlocking {
        val aviso = TaquillaApartados.devolver(listOf("h1")) {
            throw ApiException(409, "No se soltó nada: VIP 2 se está pagando.")
        }
        assertEquals("No se soltó nada: VIP 2 se está pagando. Sigue apartado en esta venta.", aviso)
    }

    @Test
    fun devueltoNoAvisaYSinLugaresNoSeLlama() = runBlocking {
        assertNull(TaquillaApartados.devolver(listOf("h1")) { })
        assertNull(TaquillaApartados.devolver(emptyList()) { throw AssertionError("no debe llamar") })
    }

    @Test
    fun loQueNoSeDevolvioSirveSoloParaLaMismaVentaYMientrasNoVenza() {
        val guardado = SinDevolver("turno|fecha|zona|2|[]", PosApartado(listOf("h1"), venceMs = 10_000))
        assertTrue(guardado.sirve("turno|fecha|zona|2|[]", ahoraMs = 9_999))
        assertFalse(guardado.sirve("turno|fecha|zona|3|[]", ahoraMs = 9_999))
        assertFalse(guardado.sirve("turno|fecha|zona|2|[]", ahoraMs = 10_000))
    }

    @Test
    fun laPeticionNoMandaMotivo() {
        assertEquals("""{"holdIds":["h1"]}""", TaquillaApartados.cuerpoLiberar(listOf("h1")).toString())
    }
}
