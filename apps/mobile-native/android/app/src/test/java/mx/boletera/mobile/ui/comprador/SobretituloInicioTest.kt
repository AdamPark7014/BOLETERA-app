package mx.boletera.mobile.ui.comprador

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/** El renglón dorado del evento principal de Inicio (maqueta 01): «HOY · 8:00 P. M.» y compañía. */
class SobretituloInicioTest {

    private fun ms(iso: String): Long =
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssX", Locale.US).also { it.timeZone = TimeZone.getTimeZone("UTC") }
            .parse(iso)!!.time

    private val ahora = ms("2026-12-12T18:00:00Z")

    private fun card(inicio: String?, agotado: Boolean = false) =
        EventoCard("a", "slug-a", "Evento a", inicio, "Recinto", "Puebla", "https://x/y.jpg", "MUSIC", 500.0, agotado)

    @Test
    fun hoyYMananaVanSinFechaLarga() {
        assertEquals("HOY · 8:00 P. M.", sobretituloDeEvento(card("2026-12-13T02:00:00Z"), ahora))
        assertEquals("MAÑANA · 8:00 P. M.", sobretituloDeEvento(card("2026-12-14T02:00:00Z"), ahora))
    }

    @Test
    fun lejosLlevaDiaYHoraSinPalabraDeSemana() {
        // «Esta semana» no se repite en el renglón: el día ya lo dice. (El nombre del día depende de los datos de idioma del JDK.)
        val estaSemana = sobretituloDeEvento(card("2026-12-17T02:00:00Z"), ahora)
        assertTrue(estaSemana, estaSemana.endsWith("16 DIC · 8:00 P. M."))
        assertFalse(estaSemana, estaSemana.contains("SEMANA"))
        val lejos = sobretituloDeEvento(card("2027-02-02T02:00:00Z"), ahora)
        assertTrue(lejos, lejos.endsWith("1 FEB · 8:00 P. M."))
    }

    @Test
    fun agotadoVaDelante() {
        val txt = sobretituloDeEvento(card("2027-02-02T02:00:00Z", agotado = true), ahora)
        assertTrue(txt, txt.startsWith("AGOTADO · "))
        assertTrue(txt, txt.endsWith("1 FEB · 8:00 P. M."))
    }

    @Test
    fun sinFechaNoInventaNada() {
        assertEquals("", sobretituloDeEvento(card(null), ahora))
    }
}
