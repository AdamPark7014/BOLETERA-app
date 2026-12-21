package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LugaresJuntosTest {
    @Test
    fun soloSeAvisaConMejorLugarVariosBoletosYTogetherEnFalse() {
        assertTrue(pedirAvisoSinJuntos(together = false, cantidad = 2, mejorLugar = true))
        assertFalse(pedirAvisoSinJuntos(together = true, cantidad = 2, mejorLugar = true))
        assertFalse(pedirAvisoSinJuntos(together = null, cantidad = 2, mejorLugar = true)) // el servidor no dijo nada
        assertFalse(pedirAvisoSinJuntos(together = false, cantidad = 1, mejorLugar = true)) // un solo boleto no tiene «juntos»
        assertFalse(pedirAvisoSinJuntos(together = false, cantidad = 3, mejorLugar = false)) // lugar libre en la zona
    }

    @Test
    fun unMismoIntentoDeApartarLlevaLaMismaLlaveHastaQueSeLogra() {
        var n = 0
        val llaves = LlavesDeApartado { "k${++n}" }
        val h = huellaDeApartado("ev", "gral", 2, true, emptyList(), "")
        val primera = llaves.para(h)
        // Sin señal a medio apartado: reintentar es el mismo intento.
        assertEquals(primera, llaves.para(h))
        // Cambió lo pedido (otra cantidad): otro cuerpo, otra llave (el servidor rechaza una llave con otro cuerpo).
        assertFalse(primera == llaves.para(huellaDeApartado("ev", "gral", 3, true, emptyList(), "")))
    }

    @Test
    fun otrosDosGeneralesIgualesTrasApartarLosPrimerosSonOtroApartado() {
        var n = 0
        val llaves = LlavesDeApartado { "k${++n}" }
        val h = huellaDeApartado("ev", "gral", 2, false, emptyList(), "")
        val primera = llaves.para(h)
        llaves.cerrar() // el apartado de los primeros 2 se logró
        val segunda = llaves.para(h) // misma zona y cantidad
        assertFalse(primera == segunda)
    }

    @Test
    fun laHuellaDeApartarNoDependeDelOrdenDeLosAsientosNiDeMayusculasDelCodigo() {
        assertEquals(
            huellaDeApartado("ev", "o", 2, true, listOf("a", "b"), " vip"),
            huellaDeApartado("ev", "o", 2, true, listOf("b", "a"), "VIP"),
        )
    }

    @Test
    fun elTextoEsElDeLaWeb() {
        assertEquals("No hay lugares juntos. Estos son los más cercanos.", AVISO_SIN_JUNTOS)
    }

    @Test
    fun elApartadoVencidoNoSeManda_aPagar() {
        val ahora = java.time.Instant.parse("2026-12-21T12:00:00Z").toEpochMilli()
        assertTrue(apartadoVencido("2026-12-21T11:59:59Z", ahora))
        assertTrue(apartadoVencido("2026-12-21T12:00:00Z", ahora))
        assertFalse(apartadoVencido("2026-12-21T12:00:01Z", ahora))
        assertFalse(apartadoVencido(null, ahora))
        assertFalse(apartadoVencido("mañana", ahora))
    }
}
