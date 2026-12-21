package mx.boletera.mobile.data

import java.util.TimeZone
import mx.boletera.mobile.ui.comprador.diaLargo
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.diasParaEvento
import mx.boletera.mobile.ui.comprador.etiquetaProximidad
import mx.boletera.mobile.ui.v4.V4EventoLogica
import mx.boletera.mobile.ui.v4.V4InicioBoletoLogica
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class ZonaDelEventoTest {
    private lateinit var original: TimeZone

    /** El teléfono de quien compra está en Madrid: ninguna hora de un evento puede salir en la hora del teléfono. */
    @Before
    fun telefonoEnMadrid() {
        original = TimeZone.getDefault()
        TimeZone.setDefault(TimeZone.getTimeZone("Europe/Madrid"))
    }

    @After
    fun devolverZona() {
        TimeZone.setDefault(original)
    }

    private fun ms(iso: String) = FormatoEquipo.parseInstante(iso)!!

    @Test
    fun cancunDiceLaHoraDeCancunYEtiqueta() {
        // 20:30 en Cancún (UTC-5) = 02:30 del día siguiente en Madrid.
        val inicio = ms("2026-12-21T01:30:00Z")
        assertEquals("8:30 p. m.", Hora12.formato(inicio, ZonaDelEvento.zona("America/Cancun")))
        assertEquals("hora de Cancún", ZonaDelEvento.etiqueta("America/Cancun", inicio))
        assertFalse(ZonaDelEvento.esComoCdmx("America/Cancun", inicio))
    }

    @Test
    fun tijuanaDiceLaHoraDeTijuanaYEtiqueta() {
        val inicio = ms("2026-12-21T04:30:00Z")
        assertEquals("8:30 p. m.", Hora12.formato(inicio, ZonaDelEvento.zona("America/Tijuana")))
        assertEquals("hora de Tijuana", ZonaDelEvento.etiqueta("America/Tijuana", inicio))
        // En verano Tijuana adelanta una hora y sigue sin ser Ciudad de México.
        val verano = ms("2026-07-19T03:30:00Z")
        assertEquals("8:30 p. m.", Hora12.formato(verano, ZonaDelEvento.zona("America/Tijuana")))
        assertEquals("hora de Tijuana", ZonaDelEvento.etiqueta("America/Tijuana", verano))
    }

    @Test
    fun ciudadDeMexicoNoLlevaEtiquetaAunqueElTelefonoEsteEnMadrid() {
        val inicio = ms("2026-12-21T02:30:00Z")
        assertEquals("8:30 p. m.", Hora12.formato(inicio, ZonaDelEvento.zona("America/Mexico_City")))
        assertNull(ZonaDelEvento.etiqueta("America/Mexico_City", inicio))
        // Sin zona (evento viejo) o con una que no existe: Ciudad de México, sin etiqueta.
        assertNull(ZonaDelEvento.etiqueta(null, inicio))
        assertNull(ZonaDelEvento.etiqueta("", inicio))
        assertNull(ZonaDelEvento.etiqueta("Marte/Olympus", inicio))
        assertEquals("8:30 p. m.", Hora12.formato(inicio, ZonaDelEvento.zona("Marte/Olympus")))
    }

    @Test
    fun zonasConLaMismaHoraQueCiudadDeMexicoNoNecesitanEtiqueta() {
        val inicio = ms("2026-12-21T02:30:00Z")
        assertNull(ZonaDelEvento.etiqueta("America/Monterrey", inicio))
        assertNull(ZonaDelEvento.etiqueta("America/Merida", inicio))
        assertTrue(ZonaDelEvento.esComoCdmx("America/Monterrey", inicio))
    }

    @Test
    fun losNombresDeLasCiudadesLlevanAcento() {
        assertEquals("Cancún", ZonaDelEvento.ciudad("America/Cancun"))
        assertEquals("Mazatlán", ZonaDelEvento.ciudad("America/Mazatlan"))
        assertEquals("Ciudad Juárez", ZonaDelEvento.ciudad("America/Ciudad_Juarez"))
        assertEquals("Hermosillo", ZonaDelEvento.ciudad("America/Hermosillo"))
        assertEquals("Los Angeles", ZonaDelEvento.ciudad("America/Los_Angeles"))
    }

    // ── Lo que ve la persona: la hora y el día del recinto, con el teléfono en Madrid ──

    @Test
    fun laCarteleraDiceElDiaYLaHoraDelRecintoYLaZonaSoloSiDifiere() {
        val cancun = "2026-12-21T01:30:00Z" // 20:30 del domingo 20 en Cancún
        assertEquals("Dom 20 dic · 8:30 p. m. · hora de Cancún", diaYHora(cancun, "America/Cancun"))
        // Ciudad de México (o sin zona): 19:30 y sin etiqueta.
        assertEquals("Dom 20 dic · 7:30 p. m.", diaYHora(cancun, "America/Mexico_City"))
        assertEquals("Dom 20 dic · 7:30 p. m.", diaYHora(cancun))
        assertEquals("", diaYHora(null, "America/Cancun"))
    }

    @Test
    fun unEventoDeTijuanaALaMedianocheSigueSiendoDeSuDia() {
        val tijuana = "2026-12-21T07:30:00Z" // 23:30 del domingo 20 en Tijuana; ya es lunes 21 en Ciudad de México
        assertEquals("Dom 20", diaLargo(tijuana, "America/Tijuana").substringBeforeLast(' '))
        assertEquals("Lun 21", diaLargo(tijuana).substringBeforeLast(' '))
        assertEquals("Dom 20 dic · 23:30 · hora de Tijuana", V4EventoLogica.diaYHora24(tijuana, "America/Tijuana"))
        assertEquals("23:30 h", V4EventoLogica.hora24h(tijuana, "America/Tijuana"))
        assertEquals("dom 20 dic · 23:30 · hora de Tijuana", V4InicioBoletoLogica.fechaYHoraEn(tijuana, "America/Tijuana"))
        assertEquals("lun 21 dic · 01:30", V4InicioBoletoLogica.fechaYHoraEn(tijuana, null))
    }

    @Test
    fun hoyYMananaSeCuentanEnElRecinto() {
        val tijuana = "2026-12-21T07:30:00Z"
        val ahora = ms("2026-12-20T18:00:00Z") // 10:00 del 20 en Tijuana, 12:00 del 20 en Ciudad de México
        assertEquals(0, diasParaEvento(tijuana, ahora, "America/Tijuana"))
        assertEquals(1, diasParaEvento(tijuana, ahora))
        assertEquals("HOY · 11:30 P. M.", etiquetaProximidad(tijuana, ahora, "America/Tijuana"))
        assertEquals("MAÑANA · 1:30 A. M.", etiquetaProximidad(tijuana, ahora))
        assertEquals(0, FormatoEquipo.diasDeCalendarioHasta(tijuana, ahora, "America/Tijuana"))
        assertEquals(1, FormatoEquipo.diasDeCalendarioHasta(tijuana, ahora))
        assertEquals("20" to "DIC", FormatoEquipo.diaYMes(tijuana, "America/Tijuana"))
    }

    @Test
    fun elRecordatorioDiceLaHoraDelRecintoYNoLaDelTelefono() {
        assertEquals("8:30 p. m. (hora de Cancún)", horaDelAviso(ms("2026-12-21T01:30:00Z"), "America/Cancun"))
        assertEquals("11:30 p. m. (hora de Tijuana)", horaDelAviso(ms("2026-12-21T07:30:00Z"), "America/Tijuana"))
        assertEquals("8:30 p. m.", horaDelAviso(ms("2026-12-21T02:30:00Z"), "America/Mexico_City"))
        assertEquals("8:30 p. m.", horaDelAviso(ms("2026-12-21T02:30:00Z"), null))
        // La zona viaja con el evento guardado en el teléfono (reprogramar al reiniciar sin abrir la app).
        val guardados = eventosDeJson(eventosAJson(listOf(EventoRecordable("e1", "Concierto", 5L, "Foro", "America/Cancun"), EventoRecordable("e2", "Gala", 6L, null))))
        assertEquals("America/Cancun", guardados[0].zona)
        assertNull(guardados[1].zona)
    }

    // ── Lo que manda el API: la zona del EVENTO primero y la del recinto solo si falta ──

    @Test
    fun laZonaDelEventoMandaSobreLaDelRecinto() {
        val conAmbas = parseCatalogEvent(JSONObject("""{"id":"e","title":"X","timezone":"America/Cancun","venue":{"timezone":"America/Tijuana"}}"""))
        assertEquals("America/Cancun", conAmbas.timezone)
        val soloRecinto = parseCatalogEvent(JSONObject("""{"id":"e","title":"X","venue":{"timezone":"America/Tijuana"}}"""))
        assertEquals("America/Tijuana", soloRecinto.timezone)
        assertNull(parseCatalogEvent(JSONObject("""{"id":"e","title":"X"}""")).timezone)
        val cartera = parseWalletEvent(JSONObject("""{"id":"e","title":"X","startsAt":"2026-12-21T01:30:00Z","timezone":"America/Cancun"}"""))
        assertEquals("America/Cancun", cartera.timezone)
        assertNull(parseWalletEvent(JSONObject("""{"id":"e","title":"X"}""")).timezone)
    }
}
