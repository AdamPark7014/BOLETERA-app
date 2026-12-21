package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MisMembresiasTest {
    private val respuesta = """
        {"memberships":[
          {"id":"m1","status":"ACTIVE","organizationName":"Club Arena","plan":{"id":"p1","name":"Black","tier":"BLACK","price":"1200.00","currency":"MXN","billingPeriod":"ANNUAL"},
           "startedAt":"2026-12-01T00:00:00.000Z","expiresAt":"2027-12-01T06:00:00.000Z","canRenew":false,
           "benefits":[{"id":"b1","name":"Preventa","type":"PRESALE","description":null,"redemptionLimit":null},{"id":"b2","name":"Fila rápida","type":"FAST","description":"x","redemptionLimit":2}],
           "redemptionsUsed":1},
          {"id":"m2","status":"EXPIRED","organizationName":"Club Arena","plan":{"id":"p2","name":"Mensual","tier":"BASIC","price":"150","currency":"MXN","billingPeriod":"MONTHLY"},
           "startedAt":"2026-01-01T00:00:00.000Z","expiresAt":"2026-02-01T06:00:00.000Z","canRenew":false,"benefits":[],"redemptionsUsed":0},
          {"id":"m3","status":"CANCELLED","organizationName":"","plan":{"name":"Temporada","billingPeriod":"SEASON"},"expiresAt":"2026-06-01T06:00:00.000Z","canRenew":true}
        ],
        "pending":[{"publicId":"mc_1","planName":"Black","amount":"1200.00","currency":"MXN","paymentMethod":"CARD","expiresAt":"2026-12-21T12:00:00.000Z"}]}
    """.trimIndent()

    /** 20-dic-2026 18:00 en México (00:00 UTC del 21). */
    private val ahora = java.time.Instant.parse("2026-12-21T00:00:00Z").toEpochMilli()

    @Test
    fun leeMembresiasYPendientes() {
        val d = parseMisMembresias(respuesta)
        assertEquals(3, d.membresias.size)
        assertEquals(1, d.pendientes.size)
        val m = d.membresias[0]
        assertTrue(m.activa)
        assertEquals("Black", m.plan)
        assertEquals(1200.0, m.precio!!, 0.001)
        assertEquals(listOf("Preventa", "Fila rápida"), m.beneficios.map { it.nombre })
        assertNull(m.beneficios[0].limite)
        assertEquals(2, m.beneficios[1].limite)
        assertEquals(1, m.usos)
        assertEquals("mc_1", d.pendientes[0].publicId)
    }

    @Test
    fun conCuerpoRotoOVacioNoHayNada() {
        assertTrue(parseMisMembresias("").vacio)
        assertTrue(parseMisMembresias("no es json").vacio)
        assertTrue(parseMisMembresias("""{"memberships":[],"pending":[]}""").vacio)
        // Una membresía sin plan no se inventa.
        assertTrue(parseMisMembresias("""{"memberships":[{"id":"x","status":"ACTIVE"}]}""").vacio)
    }

    @Test
    fun laPalabraDelPeriodoYDelEstado() {
        assertEquals("Mensual", etiquetaDePeriodoDeMembresia("MONTHLY"))
        assertEquals("Temporada", etiquetaDePeriodoDeMembresia("SEASON"))
        assertEquals("Anual", etiquetaDePeriodoDeMembresia("ANNUAL"))
        assertEquals("Activa", etiquetaDeEstadoDeMembresia("ACTIVE"))
        assertEquals("Cancelada", etiquetaDeEstadoDeMembresia("CANCELLED"))
        assertEquals("Vencida", etiquetaDeEstadoDeMembresia("EXPIRED"))
    }

    @Test
    fun laVigenciaSeDiceEnPalabras() {
        val d = parseMisMembresias(respuesta)
        assertEquals("Vence el 1 dic 2027", lineaDeVigencia(d.membresias[0], ahora))
        assertEquals("Venció el 1 feb 2026", lineaDeVigencia(d.membresias[1], ahora))
        assertEquals("Cancelada · 1 jun 2026", lineaDeVigencia(d.membresias[2], ahora))
        val pronto = d.membresias[0].copy(vence = "2027-01-04T06:00:00.000Z")
        assertEquals("Vence el 4 ene 2027 · faltan 14 días", lineaDeVigencia(pronto, ahora))
        val manana = d.membresias[0].copy(vence = "2026-12-21T06:00:00.000Z")
        assertEquals("Vence en menos de un día", lineaDeVigencia(manana, ahora))
        assertEquals("", lineaDeVigencia(d.membresias[0].copy(vence = null), ahora))
    }

    @Test
    fun renovarSoloSiElApiLoPermiteOYaVencio() {
        val d = parseMisMembresias(respuesta)
        assertFalse(ofreceRenovar(d.membresias[0]))
        assertTrue(ofreceRenovar(d.membresias[1]))
        // Cancelada: no se ofrece, aunque el API diga que se puede.
        assertFalse(ofreceRenovar(d.membresias[2]))
        assertTrue(ofreceRenovar(d.membresias[0].copy(puedeRenovar = true)))
    }

    @Test
    fun hastaTresBeneficiosYElResto() {
        val b = (1..5).map { BeneficioDeMembresia("B$it", null, null) }
        assertEquals(listOf("B1", "B2", "B3") to 2, resumenDeBeneficios(b))
        assertEquals(listOf("B1") to 0, resumenDeBeneficios(b.take(1)))
        assertEquals(emptyList<String>() to 0, resumenDeBeneficios(emptyList()))
    }
}
