package mx.boletera.mobile.data

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** `promoter/events/:id/buyer-types` y el `door` del resumen (promoter-portal.service.ts). */
class PromotorTiposYPuertaTest {

    private val tipos = """
        {"eventId":"e1","totalTickets":120,"totalRevenue":54000.5,
         "types":[
           {"type":"General","tickets":80,"revenue":44000,"share":66.7,
            "zones":[{"zone":"Platino","tickets":50,"revenue":30000},{"zone":"Oro","tickets":30,"revenue":14000}]},
           {"type":"Niño","tickets":30,"revenue":7500.5,"share":25,"zones":[{"zone":"Oro","tickets":30,"revenue":7500.5}]},
           {"type":"INAPAM","tickets":10,"revenue":2500,"share":8.3,"zones":[]}
         ]}
    """.trimIndent()

    @Test
    fun leeLosTiposConSusZonas() {
        val v = parseVentasPorTipo(tipos)
        assertEquals(120, v.boletosTotales)
        assertEquals(54000.5, v.ingresoTotal, 0.0)
        assertEquals(listOf("General", "Niño", "INAPAM"), v.tipos.map { it.tipo })
        assertEquals(66.7, v.tipos[0].porcentaje, 0.0)
        assertEquals(2, v.tipos[0].zonas.size)
        assertEquals("Platino", v.tipos[0].zonas[0].zona)
        assertEquals(30000.0, v.tipos[0].zonas[0].ingreso, 0.0)
        assertTrue(v.tipos[2].zonas.isEmpty())
    }

    @Test
    fun soloSeMuestraConDosTiposOMasYConVentas() {
        assertTrue(parseVentasPorTipo(tipos).seMuestra)
        // Un solo tipo (todo «General»): nada que comparar.
        assertFalse(
            parseVentasPorTipo("""{"totalTickets":50,"totalRevenue":1,"types":[{"type":"General","tickets":50,"revenue":1,"share":100,"zones":[]}]}""").seMuestra,
        )
        // Dos tipos pero sin una sola venta.
        assertFalse(
            parseVentasPorTipo("""{"totalTickets":0,"totalRevenue":0,"types":[{"type":"General","tickets":0,"revenue":0,"share":0},{"type":"Niño","tickets":0,"revenue":0,"share":0}]}""").seMuestra,
        )
        assertFalse(parseVentasPorTipo("""{"totalTickets":0,"totalRevenue":0,"types":[]}""").seMuestra)
        assertFalse(parseVentasPorTipo("{}").seMuestra)
    }

    @Test
    fun unTipoSinNombreEsGeneral() {
        val v = parseVentasPorTipo("""{"totalTickets":2,"totalRevenue":1,"types":[{"tickets":2,"revenue":1,"share":100}]}""")
        assertEquals("General", v.tipos[0].tipo)
        assertEquals(emptyList<ZonaDeTipo>(), v.tipos[0].zonas)
    }

    @Test
    fun laBarraNuncaSePasaDelAncho() {
        assertEquals(0.667f, avanceDeTipo(66.7), 0.001f)
        assertEquals(1f, avanceDeTipo(140.0), 0f)
        assertEquals(0f, avanceDeTipo(-3.0), 0f)
        assertEquals(0f, avanceDeTipo(0.0), 0f)
    }

    @Test
    fun laPuertaLeeEntradasYSalidasPorDia() {
        val p = parsePuerta(
            JSONArray(
                """[{"day":"2026-12-13","entries":300,"exits":20},{"day":"2026-12-12","entries":120,"exits":120},{"day":"2026-12-14","entries":5,"exits":9}]""",
            ),
        )
        // Del día más viejo al más nuevo, aunque el API los mande desordenados.
        assertEquals(listOf("2026-12-12", "2026-12-13", "2026-12-14"), p.map { it.dia })
        assertEquals(280, p[1].adentro)
        assertEquals(0, p[0].adentro)
        // Más salidas que entradas (lecturas de otro día): nunca baja de cero.
        assertEquals(0, p[2].adentro)
        assertEquals(emptyList<DiaPuerta>(), parsePuerta(null))
        assertEquals(emptyList<DiaPuerta>(), parsePuerta(JSONArray("[]")))
    }

    @Test
    fun elResumenTraeLaPuertaSiElApiLaManda() {
        val base = """
            {"event":{"id":"e1","title":"Rock","slug":"rock","status":"LIVE","startsAt":"2026-12-12T02:00:00.000Z","venue":{"name":"Foro","city":"CDMX"}},
             "totals":{"capacity":100,"sold":50,"held":0,"available":50,"orders":10,"ticketRevenue":1000,"soldValue":1000,"checkedIn":20,"checkedInLastHour":5},
             "zones":[],"daily":[]
        """.trimIndent()
        val con = parseResumen(base + ""","door":[{"day":"2026-12-12","entries":20,"exits":3}]}""")
        assertEquals(1, con.puerta.size)
        assertEquals(17, con.puerta[0].adentro)
        // Un API anterior no manda `door`: la sección simplemente no aparece.
        assertTrue(parseResumen("$base}").puerta.isEmpty())
    }
}
