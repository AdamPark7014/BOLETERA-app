package mx.boletera.mobile.data

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.util.TimeZone

/**
 * Una sola hora en toda la app del equipo: la de México. «Actualizado» y las horas de la puerta ya no salen en la zona del
 * teléfono mientras las órdenes salen en la de México (en el iPhone de pruebas la cabecera y las órdenes no coincidían).
 */
class HoraDeEquipoTest {
    private val original = TimeZone.getDefault()

    // 2026-12-20 20:32 UTC = 2:32 p. m. en Ciudad de México (UTC-6, sin horario de verano en diciembre).
    private val instante = 1_797_798_720_000L

    @Before
    fun fijarTelefonoEnTokio() {
        TimeZone.setDefault(TimeZone.getTimeZone("Asia/Tokyo"))
    }

    @After
    fun devolverZona() {
        TimeZone.setDefault(original)
    }

    @Test
    fun conElTelefonoEnOtraZona_laHoraSigueSiendoLaDeMexico_yLoDice() {
        val hora = FormatoEquipo.horaLocal(instante)
        assertTrue(hora, hora.startsWith(FormatoEquipo.horaMx(instante)))
        assertTrue(hora, hora.endsWith("(hora de CDMX)"))
    }

    @Test
    fun conElTelefonoEnMexico_noSeAgregaNada() {
        TimeZone.setDefault(TimeZone.getTimeZone("America/Mexico_City"))
        assertEquals(FormatoEquipo.horaMx(instante), FormatoEquipo.horaLocal(instante))
        assertFalse(FormatoEquipo.horaLocal(instante).contains("CDMX"))
    }

    @Test
    fun laPuerta_porOmision_usaHoraDeMexico_noLaDelTelefono() {
        assertEquals(FormatoEquipo.horaMx24(instante), horaDelDia(instante))
        assertEquals(FormatoEquipo.horaMx24(instante), horaDeHistorial(instante, ahoraMs = instante + 60_000))
    }
}
