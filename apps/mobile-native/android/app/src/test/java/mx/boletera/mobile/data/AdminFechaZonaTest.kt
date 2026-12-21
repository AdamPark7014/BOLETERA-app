package mx.boletera.mobile.data

import java.util.TimeZone
import mx.boletera.mobile.ui.admin.EventoVista
import mx.boletera.mobile.ui.admin.agruparProximos
import mx.boletera.mobile.ui.admin.cuandoDeEvento
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * La hora de un evento en Administración es la de la zona del EVENTO: ni la del teléfono ni, por costumbre, la de Ciudad de México.
 * Cada prueba corre con el teléfono en Madrid y en Tijuana (las dos zonas que pidió la coordinación) y comprueba que lo que se
 * lee y lo que se guarda al crear o editar un evento de Cancún no cambia con la zona del aparato.
 */
class AdminFechaZonaTest {
    private lateinit var original: TimeZone

    @Before
    fun guardarZonaDelTelefono() {
        original = TimeZone.getDefault()
    }

    @After
    fun devolverZona() {
        TimeZone.setDefault(original)
    }

    /** Corre `bloque` una vez por cada zona de teléfono. */
    private fun enCadaTelefono(bloque: (String) -> Unit) {
        for (id in listOf("Europe/Madrid", "America/Tijuana", "America/Mexico_City")) {
            TimeZone.setDefault(TimeZone.getTimeZone(id))
            bloque(id)
        }
    }

    private fun hub(timezone: String?, recinto: String?, inicio: String = "2027-03-15T02:00:00.000Z", estado: String = "DRAFT"): String {
        val tz = timezone?.let { """"timezone":"$it",""" }.orEmpty()
        val zonaDelRecinto = recinto?.let { ""","timezone":"$it"""" }.orEmpty()
        return """{"event":{"id":"e1","venueId":"v1","title":"Concierto","status":"$estado","startsAt":"$inicio",$tz"endsAt":null,
            "venue":{"id":"v1","name":"Foro Cancún"$zonaDelRecinto},"_count":{"orders":0}},"inventory":{"sold":0}}"""
    }

    // ── Cuál es la zona del evento ──

    @Test
    fun `la zona es la del evento y solo si falta o no existe la del recinto y al final Ciudad de Mexico`() {
        assertEquals("America/Cancun", AdminFechaZona.idDelEvento("America/Cancun", "America/Tijuana"))
        assertEquals("America/Tijuana", AdminFechaZona.idDelEvento(null, "America/Tijuana"))
        assertEquals("America/Tijuana", AdminFechaZona.idDelEvento("  ", "America/Tijuana"))
        assertEquals("America/Tijuana", AdminFechaZona.idDelEvento("Mundo/Inexistente", "America/Tijuana"))
        assertEquals("America/Mexico_City", AdminFechaZona.idDelEvento("Mundo/Inexistente", "Otro/Falso"))
        assertEquals("America/Mexico_City", AdminFechaZona.idDelEvento(null, null))
    }

    @Test
    fun `el evento editable toma la zona del evento, luego la del recinto y luego Ciudad de Mexico`() {
        assertEquals("America/Cancun", parseEventoEditable(hub("America/Cancun", "America/Tijuana")).zonaHoraria)
        assertEquals("America/Tijuana", parseEventoEditable(hub(null, "America/Tijuana")).zonaHoraria)
        assertEquals("America/Tijuana", parseEventoEditable(hub("Mundo/Inexistente", "America/Tijuana")).zonaHoraria)
        assertEquals("America/Mexico_City", parseEventoEditable(hub(null, null)).zonaHoraria)
        assertEquals("America/Tijuana", parseEventoEditable(hub("America/Cancun", "America/Tijuana")).zonaDelRecinto)
    }

    // ── «Hora de Cancún» solo cuando difiere de Ciudad de México ──

    @Test
    fun `la nota solo sale cuando la zona no marca lo mismo que Ciudad de Mexico`() = enCadaTelefono {
        val inicio = FormatoEquipo.parseInstante("2027-03-15T02:00:00.000Z")!!
        assertEquals("Hora de Cancún", AdminFechaZona.nota("America/Cancun", inicio))
        assertEquals("Hora de Tijuana", AdminFechaZona.nota("America/Tijuana", inicio))
        assertNull(AdminFechaZona.nota("America/Mexico_City", inicio))
        assertNull(AdminFechaZona.nota("America/Monterrey", inicio))
        assertNull(AdminFechaZona.nota("America/Merida", inicio))
        assertNull(AdminFechaZona.nota(null, inicio))
        assertNull(AdminFechaZona.nota("Mundo/Inexistente", inicio))
    }

    // ── Mostrar: la hora del evento es la de su zona, sin importar el teléfono ──

    @Test
    fun `una fecha de Cancun se dice en la hora de Cancun con el telefono en Madrid o en Tijuana`() = enCadaTelefono { telefono ->
        // 21:00 del domingo 14 de marzo en Cancún (UTC-5) = 02:00Z del lunes.
        assertEquals(telefono, "dom 14 mar · 21:00 · Hora de Cancún", AdminFechaZona.fechaConNota("2027-03-15T02:00:00.000Z", "America/Cancun"))
        // Sin zona (o en Ciudad de México) no se agrega nada de más: 20:00 en la Ciudad de México.
        assertEquals("dom 14 mar · 20:00", AdminFechaZona.fechaConNota("2027-03-15T02:00:00.000Z", null))
        assertEquals("dom 14 mar · 20:00", AdminFechaZona.fechaConNota("2027-03-15T02:00:00.000Z", "America/Monterrey"))
        assertEquals("", AdminFechaZona.fechaConNota(null, "America/Cancun"))
    }

    @Test
    fun `hoy y manana se cuentan por el calendario del evento, no por el del telefono ni por el de Ciudad de Mexico`() = enCadaTelefono { telefono ->
        // 23:00 del domingo 14 de marzo en Tijuana (PDT, UTC-7) = 06:00Z del lunes = 00:00 del lunes en Ciudad de México.
        val inicio = "2027-03-15T06:00:00.000Z"
        // Ahora: 13:00 del domingo en Tijuana (20:00Z).
        val ahora = FormatoEquipo.parseInstante("2027-03-14T20:00:00.000Z")!!
        assertEquals(telefono, "hoy", AdminFechaZona.cuandoEs(inicio, ahora, "America/Tijuana"))
        assertEquals(telefono, "mañana", AdminFechaZona.cuandoEs(inicio, ahora, null))
        assertEquals("dom 14 mar · 23:00 · Hora de Tijuana", AdminFechaZona.fechaConNota(inicio, "America/Tijuana"))
    }

    @Test
    fun `la lista rotula y agrupa con la zona de cada evento`() = enCadaTelefono { telefono ->
        val ahora = FormatoEquipo.parseInstante("2027-03-14T20:00:00.000Z")!!
        // 21:00 del domingo en Cancún; allá todavía es el mismo día (15:00), así que es «hoy».
        assertEquals(telefono, "dom 14 mar · 21:00 · Hora de Cancún · hoy", cuandoDeEvento("2027-03-15T02:00:00.000Z", ahora, "America/Cancun"))
        assertEquals(telefono, "dom 14 mar · 20:00 · hoy", cuandoDeEvento("2027-03-15T02:00:00.000Z", ahora, null))
        // 05:30Z del 1 de abril: ya es abril en Cancún (00:30) y sigue siendo marzo en Ciudad de México (23:30) y en Tijuana (22:30).
        val limite = "2027-04-01T05:30:00.000Z"
        assertEquals(telefono, "Abril 2027", FormatoEquipo.mesYAnio(limite, "America/Cancun"))
        assertEquals(telefono, "Marzo 2027", FormatoEquipo.mesYAnio(limite, "America/Tijuana"))
        assertEquals(telefono, "Marzo 2027", FormatoEquipo.mesYAnio(limite))
        val cancun = EventoVista("c", "Cancún", null, limite, "SCHEDULED", "Foro", 0, 100, null, "America/Cancun")
        val tijuana = cancun.copy(id = "t", zona = "America/Tijuana")
        val grupos = agruparProximos(listOf(cancun, tijuana) + List(6) { cancun.copy(id = "x$it") }, ahora)
        assertEquals(telefono, setOf("Abril 2027", "Marzo 2027"), grupos.map { it.titulo }.toSet())
        assertEquals(telefono, "Marzo 2027", grupos.first { g -> g.eventos.any { it.id == "t" } }.titulo)
    }

    // ── Editar: ida y vuelta sin que cambie la hora guardada ──

    @Test
    fun `leer un evento de Cancun y guardarlo sin tocar la hora no cambia nada con el telefono en Madrid ni en Tijuana`() = enCadaTelefono { telefono ->
        val e = parseEventoEditable(hub("America/Cancun", "America/Cancun", inicio = "2027-03-15T02:00:00.000Z"))
        assertEquals(telefono, "2027-03-14T21:00", e.inicioLocal)
        assertEquals("2027-03-15T02:00:00.000Z", FechaLocal.aIsoUtc(e.inicioLocal, e.zonaHoraria))
        val h = HorariosParaGuardar(e.inicioLocal, e.finLocal, e.puertasLocal, e.abreVentaLocal, e.cierraVentaLocal)
        assertEquals(telefono, 0, cuerpoDeHorarios(e, h).length())
        assertEquals("Hora de Cancún", e.notaDeZona)
    }

    @Test
    fun `editar solo el titulo no manda ninguna hora`() = enCadaTelefono { telefono ->
        val e = parseEventoEditable(hub("America/Cancun", "America/Cancun"))
        val d = DatosParaGuardar(" Otro título ", e.descripcion, e.categoria, e.clasificacion, e.recintoId, e.aforo.toString(), e.explicacionDelAforo)
        val o = cuerpoDeDatos(e, d)
        assertEquals(telefono, setOf("title"), o.keys().asSequence().toSet())
        for (campo in listOf("startDate", "endDate", "doorsAt", "salesStartAt", "salesEndAt", "timezone")) assertFalse(o.has(campo))
    }

    @Test
    fun `mover la hora de un evento de Cancun la guarda en UTC con la zona de Cancun, no con la del telefono`() = enCadaTelefono { telefono ->
        val e = parseEventoEditable(hub("America/Cancun", "America/Cancun"))
        val h = HorariosParaGuardar("2027-03-14T22:00", "", "2027-03-14T20:30", "", "")
        val o = cuerpoDeHorarios(e, h)
        assertEquals(telefono, "2027-03-15T03:00:00.000Z", o.getString("startDate"))
        assertEquals(telefono, "2027-03-15T01:30:00.000Z", o.getString("doorsAt"))
        assertEquals(setOf("startDate", "doorsAt"), o.keys().asSequence().toSet())
    }

    @Test
    fun `una hora de Tijuana es la misma a ambos lados del cambio de horario`() = enCadaTelefono { telefono ->
        // El cambio de horario de Estados Unidos y Tijuana fue el domingo 14 de marzo de 2027 a las 2:00 (10:00Z).
        val antes = "2027-03-14T09:30:00.000Z" // 01:30 PST (UTC-8)
        val despues = "2027-03-14T10:30:00.000Z" // 03:30 PDT (UTC-7)
        val noche = "2027-03-15T03:00:00.000Z" // 20:00 PDT
        assertEquals(telefono, "2027-03-14T01:30", FechaLocal.deIsoUtc(antes, "America/Tijuana"))
        assertEquals(telefono, "2027-03-14T03:30", FechaLocal.deIsoUtc(despues, "America/Tijuana"))
        assertEquals(telefono, "2027-03-14T20:00", FechaLocal.deIsoUtc(noche, "America/Tijuana"))
        for (iso in listOf(antes, despues, noche)) {
            val local = FechaLocal.deIsoUtc(iso, "America/Tijuana")
            assertEquals(telefono, iso, FechaLocal.aIsoUtc(local, "America/Tijuana"))
        }
        // El evento sigue diciendo «Hora de Tijuana» antes y después del cambio.
        assertEquals("Hora de Tijuana", AdminFechaZona.notaDeIso("America/Tijuana", antes))
        assertEquals("Hora de Tijuana", AdminFechaZona.notaDeIso("America/Tijuana", noche))
        // Editar solo el fin de un evento que cruza el cambio de horario no vuelve a mandar el inicio.
        val e = parseEventoEditable(hub("America/Tijuana", "America/Tijuana", inicio = antes))
        val h = HorariosParaGuardar(e.inicioLocal, "2027-03-14T04:30", "", "", "")
        val o = cuerpoDeHorarios(e, h)
        assertEquals(telefono, setOf("endDate"), o.keys().asSequence().toSet())
        assertEquals(telefono, "2027-03-14T11:30:00.000Z", o.getString("endDate"))
    }

    // ── Crear: la hora del borrador es la del recinto ──

    @Test
    fun `crear un evento en Cancun sugiere y guarda la hora de Cancun con el telefono en otra zona`() = enCadaTelefono { telefono ->
        // 23:00 del 20 de diciembre en Madrid (UTC+1) = 22:00Z = 17:00 en Cancún: el día de allá es el mismo, la hora sugerida son las 20:00.
        val ahora = FormatoEquipo.parseInstante("2026-12-20T22:00:00.000Z")!!
        assertEquals(telefono, "2026-12-20T17:00", FechaLocal.ahoraEn(ahora, "America/Cancun"))
        assertEquals(telefono, "2027-01-19T20:00", FechaLocal.sugerida(ahora, "America/Cancun"))
        // Pasada la medianoche en Madrid todavía es el día anterior en Cancún.
        val tarde = FormatoEquipo.parseInstante("2026-12-21T04:30:00.000Z")!!
        assertEquals(telefono, "2026-12-20T23:30", FechaLocal.ahoraEn(tarde, "America/Cancun"))
        assertEquals(telefono, "2027-01-19T20:00", FechaLocal.sugerida(tarde, "America/Cancun"))
        // La fecha local del borrador viaja sin zona y se convierte con la del recinto: 20:00 de Cancún = 01:00Z.
        assertEquals(telefono, "2027-03-15T01:00:00.000Z", FechaLocal.aIsoUtc("2027-03-14T20:00", "America/Cancun"))
        assertEquals("Hora de Cancún", AdminFechaZona.notaDeLocal("America/Cancun", "2027-03-14T20:00"))
        assertNull(AdminFechaZona.notaDeLocal("America/Mexico_City", "2027-03-14T20:00"))
    }

    // ── Sumar tiempo a una fecha del recinto no depende del horario de verano del teléfono ──

    @Test
    fun `sumar dias o minutos a una hora del recinto no se mueve con el horario de verano del telefono`() = enCadaTelefono { telefono ->
        // 20:00 del 1 de marzo + 30 días: 20:00 del 31 (Madrid cambia de horario el 28 de marzo, Tijuana el 14).
        assertEquals(telefono, "2027-03-31T20:00", FechaLocal.sumarDias("2027-03-01T20:00", 30))
        assertEquals(telefono, "2027-03-08T20:00", FechaLocal.sumarDias("2027-03-01T20:00", 7))
        // Una hora que no existe en el teléfono (2:30 del cambio de Madrid o de Tijuana) no se corre a las 3:30.
        assertEquals(telefono, "2027-03-28T02:30", FechaLocal.sumarMinutos("2027-03-28T02:30", 0))
        assertEquals(telefono, "2027-03-14T02:30", FechaLocal.sumarMinutos("2027-03-14T02:30", 0))
        assertEquals(telefono, "2026-12-21T23:30", FechaLocal.sumarMinutos("2026-12-21T20:30", 180))
        assertEquals(telefono, 0, FechaLocal.diaDeLaSemana(FechaLocal.partes("2027-03-14T20:00")!!)) // domingo
    }

    // ── El aviso de zona distinta ──

    @Test
    fun `el aviso sale solo cuando la zona del evento no equivale a la de su recinto`() {
        val inicio = FormatoEquipo.parseInstante("2027-03-15T02:00:00.000Z")
        assertEquals(
            "La hora está en zona de México y el recinto es de Cancún. Revísala.",
            AdminFechaZona.aviso("America/Mexico_City", "America/Cancun", inicio),
        )
        assertEquals(
            "La hora está en zona de Tijuana y el recinto es de México. Revísala.",
            AdminFechaZona.aviso("America/Tijuana", "America/Mexico_City", inicio),
        )
        // Dos nombres que marcan lo mismo todo el año no cuentan.
        assertNull(AdminFechaZona.aviso("America/Mexico_City", "America/Monterrey", inicio))
        assertNull(AdminFechaZona.aviso("America/Cancun", "America/Cancun", inicio))
        // Sin una de las dos zonas, o con una que no existe, no hay con qué comparar.
        assertNull(AdminFechaZona.aviso("America/Cancun", "", inicio))
        assertNull(AdminFechaZona.aviso("", "America/Cancun", inicio))
        assertNull(AdminFechaZona.aviso("Mundo/Inexistente", "America/Cancun", inicio))
    }

    @Test
    fun `el evento editable trae el aviso cuando su zona difiere de la del recinto`() {
        val distinto = parseEventoEditable(hub("America/Mexico_City", "America/Cancun"))
        assertEquals("La hora está en zona de México y el recinto es de Cancún. Revísala.", distinto.avisoDeZona)
        assertNull(parseEventoEditable(hub("America/Cancun", "America/Cancun")).avisoDeZona)
        assertNull(parseEventoEditable(hub(null, "America/Cancun")).avisoDeZona)
        assertNull(parseEventoEditable(hub("America/Mexico_City", null)).avisoDeZona)
    }
}
