package mx.boletera.mobile.data

import mx.boletera.mobile.ui.taquilla.detalleDeFuncion
import mx.boletera.mobile.ui.v4.fechaCorta24ConNota
import mx.boletera.mobile.ui.v4.horaCorta24
import mx.boletera.mobile.ui.v4.notaDeZonaDeFuncion
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Taquilla, puerta y promotor (21-12-2026): la hora de una función se dice en la hora de SU recinto, y «Hoy» es el día de ese recinto.
 * `taquilla/events` y `promoter/events` mandan `timezone` (la del evento; si no, la del recinto). «hora de Cancún» solo se escribe
 * cuando el reloj del recinto no es el de Ciudad de México. Sin zona (API anterior) todo se dice como siempre, en hora de México.
 */
class ZonaDeFuncionTest {

    private fun ms(iso: String) = milisDeIso(iso)!!

    // 21 dic 2026: Ciudad de México UTC-6, Cancún UTC-5 (sin horario de verano), Tijuana UTC-8.
    private val ahora = ms("2026-12-21T20:00:00Z") // 14:00 CDMX, 15:00 Cancún, 12:00 Tijuana

    // ── Lectura del API ──

    @Test
    fun laListaDeFuncionesLeeLaZonaDelEventoYSiNoLaDelRecinto() {
        val lista = parsePosFunciones(
            """[{"id":"a","title":"A","startsAt":"2026-12-22T02:00:00.000Z","timezone":"America/Cancun","venue":{"name":"Arena","timezone":"America/Tijuana"},"offers":[]},
                {"id":"b","title":"B","startsAt":"2026-12-22T03:00:00.000Z","venue":{"name":"Arena","timezone":"America/Tijuana"},"offers":[]},
                {"id":"c","title":"C","startsAt":"2026-12-22T04:00:00.000Z","venue":{"name":"Arena"},"offers":[]}]""",
        )
        assertEquals(listOf("America/Cancun", "America/Tijuana", null), lista.map { it.zona })
    }

    @Test
    fun elEventoDelPromotorLeeSuZonaEnLaListaYEnElResumen() {
        val lista = parseEventos(
            """[{"id":"e1","title":"E","status":"SCHEDULED","startsAt":"2026-12-22T02:00:00.000Z","timezone":"America/Cancun",
                 "venue":{"name":"Arena","city":"Cancún","timezone":"America/Cancun"},"capacity":10,"sold":4},
                {"id":"e2","title":"F","status":"SCHEDULED","startsAt":"2026-12-22T02:00:00.000Z",
                 "venue":{"name":"Arena","city":"Tijuana","timezone":"America/Tijuana"},"capacity":10,"sold":4},
                {"id":"e3","title":"G","status":"SCHEDULED","startsAt":"2026-12-22T02:00:00.000Z","venue":{"name":"Arena"},"capacity":0,"sold":0}]""",
        )
        assertEquals(listOf("America/Cancun", "America/Tijuana", null), lista.map { it.zona })
        val resumen = parseResumen(
            """{"event":{"id":"e1","title":"E","status":"SCHEDULED","startsAt":"2026-12-22T02:00:00.000Z","timezone":"America/Cancun",
                "venue":{"name":"Arena","city":"Cancún","timezone":"America/Cancun"}},"totals":{},"zones":[],"daily":[]}""",
        )
        assertEquals("America/Cancun", resumen.zona)
    }

    // ── «Hoy» y «En curso» en el día del recinto ──

    private fun funcion(inicio: String, zona: String?) = PosFuncion("f", "Función", inicio, "Arena", emptyList(), emptyList(), zona = zona)

    @Test
    fun lasOnceDeLaNocheEnTijuanaSiguenSiendoHoyAunqueEnCdmxYaSeaManana() {
        val inicio = "2026-12-22T07:00:00.000Z" // 23:00 del 21 en Tijuana; 01:00 del 22 en Ciudad de México
        assertEquals(MomentoFuncion.HOY, momentoDeFuncion(inicio, ahora, "America/Tijuana"))
        assertEquals(MomentoFuncion.PROXIMA, momentoDeFuncion(inicio, ahora))
    }

    @Test
    fun unaFuncionDeMadrugadaEnCancunEsDelDiaDeCancun() {
        val inicio = "2026-12-22T05:30:00.000Z" // 00:30 del 22 en Cancún; 23:30 del 21 en Ciudad de México
        val casiMedianoche = ms("2026-12-22T04:50:00Z") // 23:50 del 21 en Cancún; 22:50 del 21 en Ciudad de México
        assertEquals(MomentoFuncion.PROXIMA, momentoDeFuncion(inicio, casiMedianoche, "America/Cancun"))
        assertEquals(MomentoFuncion.HOY, momentoDeFuncion(inicio, casiMedianoche))
    }

    @Test
    fun enCursoSigueSiendoEnCursoEnCualquierZona() {
        val inicio = "2026-12-21T18:00:00.000Z" // empezó hace 2 h
        assertEquals(MomentoFuncion.EN_CURSO, momentoDeFuncion(inicio, ahora, "America/Cancun"))
        assertEquals(MomentoFuncion.EN_CURSO, momentoDeFuncion(inicio, ahora))
    }

    @Test
    fun elOrdenParaElegirUsaElDiaDeCadaRecinto() {
        val tijuana = funcion("2026-12-22T07:00:00.000Z", "America/Tijuana").copy(id = "tj") // hoy en su recinto
        val cdmx = funcion("2026-12-22T01:30:00.000Z", null).copy(id = "mx") // 19:30 de hoy en CDMX
        val manana = funcion("2026-12-23T02:00:00.000Z", null).copy(id = "ma")
        val orden = ordenarFuncionesParaElegir(listOf(manana, tijuana, cdmx), ahora).map { it.id }
        assertEquals(listOf("mx", "tj", "ma"), orden)
    }

    // ── Cómo se dice ──

    @Test
    fun laHoraEsLaDelRecintoYLaNotaSoloAparecePorFueraDeLaHoraDeCdmx() {
        val inicio = "2030-12-15T03:00:00.000Z" // 21:00 del 14 en Ciudad de México; 22:00 en Cancún; 19:00 en Tijuana
        assertEquals("21:00", horaCorta24(inicio))
        assertEquals("22:00", horaCorta24(inicio, "America/Cancun"))
        assertEquals("19:00", horaCorta24(inicio, "America/Tijuana"))
        assertNull(notaDeZonaDeFuncion(inicio, null))
        assertNull(notaDeZonaDeFuncion(inicio, "America/Mexico_City"))
        assertNull(notaDeZonaDeFuncion(inicio, "America/Monterrey"))
        assertEquals("hora de Cancún", notaDeZonaDeFuncion(inicio, "America/Cancun"))
        assertEquals("hora de Tijuana", notaDeZonaDeFuncion(inicio, "America/Tijuana"))
        assertTrue(fechaCorta24ConNota(inicio, "America/Cancun").endsWith("22:00 · hora de Cancún"))
        assertTrue(fechaCorta24ConNota(inicio, null).endsWith("21:00"))
        assertEquals("", fechaCorta24ConNota(null, "America/Cancun"))
    }

    @Test
    fun elDetalleDeLaFuncionDiceLaHoraDelRecintoYSuNota() {
        val inicio = "2030-12-15T03:00:00.000Z"
        val cancun = detalleDeFuncion(funcion(inicio, "America/Cancun"))
        assertTrue(cancun, cancun.endsWith("22:00 · hora de Cancún · Arena"))
        val cdmx = detalleDeFuncion(funcion(inicio, null))
        assertTrue(cdmx, cdmx.endsWith("21:00 · Arena"))
        assertFalse(cdmx, cdmx.contains("hora de"))
    }

    @Test
    fun laFechaDelEventoDelPromotorSeDiceEnSuZona() {
        val inicio = "2030-12-15T03:00:00.000Z"
        assertTrue(FormatoEquipo.fechaEvento24(inicio).endsWith("21:00"))
        assertTrue(FormatoEquipo.fechaEvento24(inicio, "America/Cancun").endsWith("22:00"))
        assertTrue(FormatoEquipo.fechaEvento24ConZona(inicio, "America/Cancun").endsWith("22:00 · hora de Cancún"))
        assertTrue(FormatoEquipo.fechaEvento24ConZona(inicio, "America/Monterrey").endsWith("21:00"))
        assertEquals("", FormatoEquipo.fechaEvento24ConZona(null, "America/Cancun"))
    }

    @Test
    fun elEventoDeTijuanaDeEstaNocheEsHoyParaElPromotor() {
        val inicio = "2026-12-22T07:00:00.000Z" // 23:00 del 21 en Tijuana
        assertEquals("hoy", FormatoEquipo.cuandoEmpieza(inicio, ahora, "America/Tijuana"))
        assertEquals("mañana", FormatoEquipo.cuandoEmpieza(inicio, ahora))
    }

    // ── Puerta ──

    @Test
    fun laPuertaDiceCuandoEntroEnLaHoraDelRecinto() {
        val iso = "2026-12-21T01:42:00.000Z" // 19:42 en Ciudad de México; 20:42 en Cancún
        assertEquals("Entró a las 19:42 por Puerta Norte", textoDeMovimiento("USED", iso, "Puerta Norte", null))
        assertEquals("Entró a las 20:42 por Puerta Norte", textoDeMovimiento("USED", iso, "Puerta Norte", null, "America/Cancun"))
        val salida = MovimientoDeBoleto("EXIT", "2026-12-21T04:10:00.000Z", "Puerta Sur")
        assertEquals("Salió a las 23:10 por Puerta Sur", textoDeMovimiento("USED", iso, null, salida, "America/Cancun"))
    }

    @Test
    fun sinSenalLaFuncionRecordadaConservaSuZona() {
        val f = FuncionRecordada("ev1", "Concierto", "2026-12-22T02:00:00.000Z", "Arena", "America/Cancun")
        assertEquals(f, FuncionRecordada.deLinea(f.enLinea()))
        // Una línea guardada antes de la zona (cuatro campos) se sigue leyendo, sin zona.
        val vieja = listOf("ev1", "Concierto", "2026-12-22T02:00:00.000Z", "Arena").joinToString("\u001F")
        assertEquals(FuncionRecordada("ev1", "Concierto", "2026-12-22T02:00:00.000Z", "Arena", null), FuncionRecordada.deLinea(vieja))
    }

    @Test
    fun sinZonaTodoSigueComoAntes() {
        val inicio = "2030-12-15T03:00:00.000Z"
        val f = funcion(inicio, null)
        assertEquals(momentoDeFuncion(inicio, ahora), momentoDeFuncion(inicio, ahora, f.zona))
        assertEquals(FormatoEquipo.fechaEvento24(inicio), FormatoEquipo.fechaEvento24ConZona(inicio, null))
        assertEquals("21:00", horaCorta24(inicio, ""))
    }
}
