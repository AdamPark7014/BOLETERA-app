package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.WalletEvent
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.ui.comprador.EventoCard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Lógica pura de Inicio v4: la misma que `V4InicioLogica.swift`, para que iPhone y Android digan lo mismo. */
class V4InicioLogicaTest {
    // 20 de febrero de 2027, 12:00 en México (UTC-6 en invierno).
    private val ahora = FormatoEquipo.parseInstante("2027-02-20T18:00:00Z")!!

    private fun boleto(id: String, zona: String? = "Platea baja", fila: String? = "F", estado: String = "SOLD") =
        WalletTicket(id = id, code = "C$id", section = zona, row = fila, seatNumber = "1", status = estado, signingKey = "k$id")

    private fun cartera(id: String, inicio: String?, vararg t: WalletTicket, notice: String? = null) =
        Wallet("P-$id", WalletEvent(id, "Evento $id", inicio, "Auditorio Ciudad de México", notice = notice), 15, t.toList())

    private fun card(id: String, inicio: String?, categoria: String? = "MUSIC") =
        EventoCard(id, "s-$id", "Evento $id", inicio, "Recinto", "Puebla", null, categoria, 500.0)

    @Test
    fun elProximoEventoEsElMasCercanoConBoletosVigentes() {
        val carteras = listOf(
            cartera("lejos", "2027-04-10T03:00:00Z", boleto("a")),
            cartera("cerca", "2027-02-28T03:00:00Z", boleto("b"), boleto("c")),
        )
        val p = V4InicioLogica.proximoEvento(carteras, ahora)
        assertNotNull(p)
        assertEquals("cerca", p!!.eventoId)
        assertEquals(2, p.boletos)
        assertEquals("b", p.ticketId)
        assertEquals("Platea baja · Fila F", p.ubicacion)
        assertEquals("Auditorio CDMX", p.recinto)
    }

    @Test
    fun noEnsenaEventosPasadosCanceladosNiBoletosYaUsados() {
        val carteras = listOf(
            cartera("pasado", "2027-01-10T03:00:00Z", boleto("a")),
            cartera("cancelado", "2027-03-01T03:00:00Z", boleto("b"), notice = "CANCELLED"),
            cartera("usado", "2027-03-02T03:00:00Z", boleto("c", estado = "USED")),
        )
        assertNull(V4InicioLogica.proximoEvento(carteras, ahora))
        assertNull(V4InicioLogica.proximoEvento(emptyList(), ahora))
    }

    @Test
    fun laUbicacionNoInventaFilasNiZonas() {
        assertEquals("3 zonas", V4InicioLogica.ubicacion(listOf(boleto("a", "VIP"), boleto("b", "Palco"), boleto("c", "Balcón"))))
        assertEquals("Pista · Admisión general", V4InicioLogica.ubicacion(listOf(boleto("a", "Pista", fila = null))))
        assertEquals("Pista · Admisión general", V4InicioLogica.ubicacion(listOf(boleto("a", "Pista", fila = "GA"))))
        // «General» + «Admisión general» no se dice dos veces.
        assertEquals("Admisión general", V4InicioLogica.ubicacion(listOf(boleto("a", "General", fila = "GENERAL"))))
        assertEquals("Platea · Varias filas", V4InicioLogica.ubicacion(listOf(boleto("a", "Platea", "A"), boleto("b", "Platea", "B"))))
        assertEquals("Admisión general", V4InicioLogica.ubicacion(listOf(boleto("a", null, null))))
        assertEquals("", V4InicioLogica.ubicacion(emptyList()))
    }

    @Test
    fun elAnilloSeLlenaConformeSeAcercaElEvento() {
        assertEquals(0.06f, V4InicioLogica.progresoDelAnillo(60), 0.001f)
        assertEquals(0.5f, V4InicioLogica.progresoDelAnillo(15), 0.001f)
        assertEquals(1f, V4InicioLogica.progresoDelAnillo(0), 0.001f)
        assertEquals(0f, V4InicioLogica.progresoDelAnillo(null), 0.001f)
        assertEquals("7" to "días", V4InicioLogica.textoDelAnillo(7, "9:00 p. m."))
        assertEquals("1" to "día", V4InicioLogica.textoDelAnillo(1, "9:00 p. m."))
        assertEquals("Hoy" to "9:00 p. m.", V4InicioLogica.textoDelAnillo(0, "9:00 p. m."))
        assertEquals("" to "", V4InicioLogica.textoDelAnillo(null, ""))
    }

    @Test
    fun lasFechasSalenEnElFormatoDelDiseno() {
        assertEquals("sábado 20 de febrero", V4InicioLogica.fechaDeHoy(ahora))
        assertTrue(V4InicioLogica.fechaDelEvento("2027-02-28T03:00:00Z").startsWith("sáb 27 feb"))
        assertEquals("", V4InicioLogica.fechaDelEvento(null))
    }

    @Test
    fun laFranjaEsEstaSemanaOProximosEventos() {
        val semana = card("a", "2027-02-23T03:00:00Z")
        val lejos = card("b", "2027-05-23T03:00:00Z")
        val con = V4InicioLogica.secciones(listOf(semana, lejos), ahora)
        assertEquals("Esta semana", con.tituloFranja)
        assertTrue(con.esSemana)
        assertEquals(listOf("a"), con.franja.map { it.id })
        assertEquals(listOf("b"), con.resto.map { it.id })

        val sin = V4InicioLogica.secciones(listOf(lejos, card("c", "2027-06-01T03:00:00Z")), ahora)
        assertEquals("Próximos eventos", sin.tituloFranja)
        assertEquals(listOf("b", "c"), sin.franja.map { it.id })
        assertTrue(sin.resto.isEmpty())
    }

    @Test
    fun lasCategoriasSalenEnElOrdenDelDisenoYSinRepetirModulos() {
        val eventos = listOf(
            card("1", null, "THEATER"), card("2", null, "MUSIC"), card("3", null, "STANDUP"), card("4", null, "COMEDY"),
            card("5", null, "CINEMA"), card("6", null, null),
        )
        assertEquals(listOf("musica", "teatro", "comedia", "otros"), V4InicioLogica.modulosPresentes(eventos))
        assertEquals(listOf("3", "4"), V4InicioLogica.delModulo(eventos, "comedia").map { it.id })
        assertEquals(listOf("5", "6"), V4InicioLogica.delModulo(eventos, "otros").map { it.id })
        assertTrue(V4InicioLogica.modulosPresentes(emptyList()).isEmpty())
    }

    @Test
    fun enLaPortadaElDiaNoRepiteLaHoraPeroUnaVentaSiLaConserva() {
        assertEquals("Mañana", V4InicioLogica.urgenciaSinHora("Mañana 02:41"))
        assertEquals("Hoy", V4InicioLogica.urgenciaSinHora("Hoy 20:00"))
        assertEquals("Venta mañana 10:00", V4InicioLogica.urgenciaSinHora("Venta mañana 10:00"))
        assertEquals("Agotado", V4InicioLogica.urgenciaSinHora("Agotado"))
    }
}
