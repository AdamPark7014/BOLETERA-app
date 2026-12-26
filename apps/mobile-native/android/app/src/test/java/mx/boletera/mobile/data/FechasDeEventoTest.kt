package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Varias fechas de un evento: formas de `event-series.service.ts` y reglas de `event-dates.service.ts` y del panel. */
class FechasDeEventoTest {

    private fun fecha(
        id: String, inicio: String, estado: String = "SCHEDULED", vendidos: Int = 0, ordenes: Int = 0, venta: String = "ON_SALE",
        compra: Boolean = true, oculta: Boolean = false, puertas: String = "null", libres: Int = 10, antes: String = "null",
    ) = """{"id":"$id","title":"Gala","slug":"gala-$id","status":"$estado","startsAt":"$inicio","endsAt":null,"doorsAt":$puertas,
        "localDate":"2027-02-27","totalCapacity":100,"sale":{"state":"$venta","canPurchase":$compra},
        "counts":{"tickets":100,"orders":$ordenes,"sold":$vendidos},"timezone":"America/Mexico_City","salesStartAt":null,"salesEndAt":null,
        "rescheduledFrom":$antes,"venue":{"id":"v1","name":"Foro Central","city":"Puebla","timezone":"America/Mexico_City"},
        "hasSeatMap":true,"mark":null,"hidden":$oculta,"artists":[],"zones":[{"id":"z1","name":"General","basePrice":500,"total":100,"remaining":$libres}]}"""

    private fun serie(vararg fechas: String) =
        parseSerieDeFechas("""{"id":"s1","name":"Gala en el Foro","status":"ACTIVE","timezone":"America/Mexico_City","venue":null,"events":[${fechas.joinToString(",")}]}""")

    private val ahora = FormatoEquipo.parseInstante("2027-02-01T18:00:00.000Z")!!

    // 27 de febrero de 2027, 20:30 en la Ciudad de México.
    private val sabado = "2027-02-28T02:30:00.000Z"

    private fun conCompras() = serie(fecha("a", sabado, vendidos = 40, ordenes = 12, puertas = "\"2027-02-28T01:00:00.000Z\"")).fechas[0]
    private fun sinCompras() = serie(fecha("a", sabado, puertas = "\"2027-02-28T01:00:00.000Z\"")).fechas[0]

    @Test fun `la serie se lee en orden y suma solo las fechas vivas`() {
        val s = serie(
            fecha("c", "2027-03-07T02:30:00.000Z", estado = "CANCELLED", vendidos = 90, ordenes = 9),
            fecha("a", "2027-01-10T02:30:00.000Z", vendidos = 60, ordenes = 5),
            fecha("b", sabado, vendidos = 40, ordenes = 12),
        )
        assertEquals("s1", s.id)
        assertEquals(listOf("a", "b", "c"), s.fechas.map { it.id })
        assertEquals(100, s.vendidos)
        assertEquals(200, s.aforo)
        assertEquals(2, s.cuantas)
        assertEquals(listOf("b", "c"), s.porVenir(ahora).map { it.id })
        assertEquals(listOf("a"), s.anteriores(ahora).map { it.id })
        assertEquals("b", s.paraCopiar?.id)
        assertEquals("2027-02-27T20:30", s.fechas[1].inicioLocal)
    }

    @Test fun `el estado de cada fecha usa las reglas del panel`() {
        fun estado(f: String) = serie(f).fechas[0].estadoVisible(ahora).texto
        assertEquals("En venta", estado(fecha("a", sabado)))
        assertEquals("Borrador", estado(fecha("a", sabado, estado = "DRAFT", venta = "DRAFT", compra = false)))
        assertEquals("Oculta", estado(fecha("a", sabado, oculta = true)))
        assertEquals("Agotada", estado(fecha("a", sabado, libres = 0)))
        assertEquals("Cancelada", estado(fecha("a", sabado, estado = "CANCELLED")))
        assertEquals("Ya pasó", estado(fecha("a", "2027-01-10T02:30:00.000Z")))
        assertTrue(serie(fecha("a", sabado, antes = "\"2027-02-20T02:30:00.000Z\"")).fechas[0].reprogramada)
    }

    @Test fun `solo se quita un borrador sin compras`() {
        assertTrue(serie(fecha("a", sabado, estado = "DRAFT")).fechas[0].seQuita)
        assertFalse(serie(fecha("a", sabado, estado = "DRAFT", ordenes = 1)).fechas[0].seQuita)
        assertFalse(sinCompras().seQuita)
    }

    @Test fun `sin compras se manda solo la hora y el servidor recorre las puertas`() {
        val f = sinCompras()
        val g = conInicio(fechaParaEditar(f), "2027-02-28T19:00")
        assertEquals("2027-02-28T17:30", g.puertas)
        assertFalse(esReprogramar(f, g))
        val o = cuerpoDeFecha(f, g)
        assertEquals("2027-02-28T19:00", o.getString("startLocal"))
        assertEquals(1, o.length())
        assertEquals(0, cuerpoDeFecha(f, fechaParaEditar(f)).length())
    }

    @Test fun `quitar las puertas y ocultar se mandan`() {
        val f = sinCompras()
        val o = cuerpoDeFecha(f, fechaParaEditar(f).copy(puertas = "", oculta = true))
        assertTrue(o.has("doorsLocal") && o.isNull("doorsLocal"))
        assertTrue(o.getBoolean("hidden"))
    }

    @Test fun `con compras se reprograma con motivo y la hora no va en el cambio`() {
        val f = conCompras()
        val g = conInicio(fechaParaEditar(f), "2027-03-06T20:30")
        assertTrue(esReprogramar(f, g))
        assertEquals(setOf("motivo"), faltasDeFecha(f, g, ahora).keys)
        val listo = g.copy(motivo = "  Cambio de sede del artista  ")
        assertTrue(faltasDeFecha(f, listo, ahora).isEmpty())
        assertEquals(0, cuerpoDeFecha(f, listo).length())
        val r = cuerpoDeReprogramar(f, listo)
        assertEquals("2027-03-07T02:30:00.000Z", r.getString("newStartsAt"))
        assertEquals("Cambio de sede del artista", r.getString("reason"))
    }

    @Test fun `al reprogramar unas puertas elegidas a mano quedan en su hora`() {
        val f = conCompras()
        val g = conInicio(fechaParaEditar(f), "2027-03-06T20:30").copy(puertas = "2027-03-06T18:00")
        // Se guardan descontadas (el servidor les suma los 7 días al reprogramar).
        assertEquals("2027-02-27T18:00", cuerpoDeFecha(f, g).getString("doorsLocal"))
    }

    @Test fun `no se mueve al pasado ni se abren puertas despues de empezar`() {
        val f = sinCompras()
        assertTrue("inicio" in faltasDeFecha(f, conInicio(fechaParaEditar(f), "2027-01-20T20:00"), ahora))
        assertTrue("puertas" in faltasDeFecha(f, fechaParaEditar(f).copy(puertas = "2027-02-27T21:00"), ahora))
        assertTrue("inicio" in faltasDeFecha(f, fechaParaEditar(f).copy(inicio = ""), ahora))
    }

    @Test fun `agregar fechas propone la semana siguiente y revisa cada renglon`() {
        assertEquals("2027-03-06T20:30", fechaSugerida(sinCompras(), ahora))
        assertEquals("", fechaSugerida(serie(fecha("a", "2026-01-10T02:30:00.000Z")).fechas[0], ahora))
        val zona = "America/Mexico_City"
        assertTrue(faltasDeFechasNuevas(listOf("2027-03-06T20:30", "2027-03-13T20:30"), zona, ahora).isEmpty())
        assertEquals(setOf(1, 2, 3), faltasDeFechasNuevas(listOf("2027-03-06T20:30", "2027-03-06T20:30", "", "2027-01-01T20:00"), zona, ahora).keys)
        val o = cuerpoDeFechasNuevas("a", listOf("2027-03-06T20:30"), deTodosModos = true)
        assertEquals("a", o.getString("sourceEventId"))
        assertEquals("2027-03-06T20:30", o.getJSONArray("dates").getJSONObject(0).getString("startLocal"))
        assertTrue(o.getBoolean("force"))
        assertFalse(cuerpoDeFechasNuevas(null, listOf("2027-03-06T20:30"), false).has("force"))
    }

    @Test fun `las respuestas sueltas se leen`() {
        assertEquals("s1", parseIdDeSerie("""{"seriesId":"s1","created":true}"""))
        assertEquals(12, parseAvisados("""{"ordersNotified":12}"""))
        assertEquals(1, parseFechasAgregadas("""{"added":1,"eventIds":["a"],"series":{"id":"s1","name":"x","events":[${fecha("a", sabado)}]}}""").fechas.size)
        assertTrue(esChoqueDeRecinto("El 6 de marzo a las 20:30, Foro Central ya está ocupado."))
        assertFalse(esChoqueDeRecinto(null))
        assertNull(parseEventoEditable("""{"event":{"id":"e1","title":"x","seriesId":null}}""").serieId)
        assertEquals("s1", parseEventoEditable("""{"event":{"id":"e1","title":"x","seriesId":"s1"}}""").serieId)
    }
}
