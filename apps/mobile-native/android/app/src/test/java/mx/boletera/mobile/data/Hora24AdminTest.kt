package mx.boletera.mobile.data

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.util.TimeZone

/** El admin escribe la hora en 24 h («21:41», «sáb 19 dic · 20:00»), siempre en la hora de México. */
class Hora24AdminTest {
    private val original = TimeZone.getDefault()

    // 2026-12-20 20:32 UTC = 14:32 en Ciudad de México (UTC-6, sin horario de verano en diciembre).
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
    fun laHoraVaEn24HorasYEnHoraDeMexico() {
        assertEquals("14:32", FormatoEquipo.horaMx24(instante))
        assertTrue(FormatoEquipo.horaLocal24(instante).startsWith("14:32"))
        assertTrue(FormatoEquipo.horaLocal24(instante).endsWith("(hora de CDMX)"))
    }

    @Test
    fun laMadrugadaLlevaCeroALaIzquierda() {
        // 07:05 UTC = 01:05 en México.
        assertEquals("01:05", FormatoEquipo.horaMx24(instante - 13 * 3_600_000L - 27 * 60_000L))
    }

    @Test
    fun laFechaDeUnEventoDiceLaHoraEn24Horas() {
        assertEquals("sáb 19 dic · 20:00", FormatoEquipo.fechaEvento24("2026-12-20T02:00:00.000Z"))
        assertEquals("", FormatoEquipo.fechaEvento24(null))
        assertEquals(FormatoEquipo.fechaEvento24("2026-12-20T02:00:00.000Z"), FormatoEquipo.fechaHora24("2026-12-20T02:00:00.000Z"))
    }

    @Test
    fun sinVentasAyerLaPildoraLoDiceSinCifraSuelta() {
        val d = DeltaHoy(SentidoDelta.SUBE, "", "Ayer a esta hora no había ventas")
        assertEquals("Ayer a esta hora no había ventas", d.texto)
        assertEquals("+\$1,500 vs. ayer a esta hora", DeltaHoy(SentidoDelta.SUBE, "+\$1,500", "vs. ayer a esta hora").texto)
    }

    @Test
    fun elRolDeComprador_sedicEnEspanol() {
        assertEquals("Comprador", etiquetaRolDeEquipo("CUSTOMER"))
    }
}
