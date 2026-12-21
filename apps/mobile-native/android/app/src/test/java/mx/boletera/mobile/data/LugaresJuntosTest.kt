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
