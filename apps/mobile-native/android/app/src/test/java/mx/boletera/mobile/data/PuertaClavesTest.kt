package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Las claves de firma de la puerta (`?keys=1`): cómo se leen, cuándo se guardan, cuándo se descartan y qué se
 * le dice a la persona. La clave de un boleto es una credencial: nunca sale en un texto de depuración.
 */
class PuertaClavesTest {

    private val ahora = 1_800_000_000_000L
    private val manana = "2027-01-15T06:00:00.000Z"

    private fun pagina(keys: String?, entradas: String = """{"id":"t1","st":"S","h":"aa","k":"CLAVE-SECRETA-1"},{"id":"t2","st":"U","h":"bb","k":"CLAVE-SECRETA-2"}""") =
        """{"v":1,"eventId":"ev1","issuedAt":"2026-12-12T20:00:00.000Z","count":2,"nextCursor":null,
            "entries":[$entradas],"signature":"sig"${if (keys != null) ""","keys":$keys""" else ""}}"""

    // ── Leer `keys` ──

    @Test
    fun leeLasClavesYSuVencimiento() {
        val p = parsePaginaManifiesto(pagina("""{"included":true,"expiresAt":"$manana"}"""))
        val k = p.claves!!
        assertTrue(k.incluidas)
        assertEquals(milisDeIso(manana), k.vencenMs)
        assertNull(k.motivo)
        assertEquals("CLAVE-SECRETA-1", p.entradas[0].claveFirma)
        assertEquals("CLAVE-SECRETA-2", p.entradas[1].claveFirma)
    }

    @Test
    fun sinClavesLeeElMotivo() {
        val p = parsePaginaManifiesto(
            pagina("""{"included":false,"expiresAt":null,"reason":"NOT_EVENT_DAY"}""", """{"id":"t1","st":"S","h":"aa"}"""),
        )
        val k = p.claves!!
        assertFalse(k.incluidas)
        assertNull(k.vencenMs)
        assertEquals("NOT_EVENT_DAY", k.motivo)
        assertNull(p.entradas[0].claveFirma)
    }

    @Test
    fun unApiViejoSinKeysSeLeeComoSinInformacion() {
        val p = parsePaginaManifiesto(pagina(null, """{"id":"t1","st":"S","h":"aa"}"""))
        assertNull(p.claves)
    }

    @Test
    fun unaFechaQueNoEntendemosNoDaVencimiento() {
        val p = parsePaginaManifiesto(pagina("""{"included":true,"expiresAt":"mañana"}"""))
        assertNull(p.claves!!.vencenMs)
    }

    // ── Cuándo se guardan ──

    private fun clave(incluidas: Boolean, vence: Long? = ahora + 3_600_000L, motivo: String? = null) =
        ClavesManifiesto(incluidas, vence, motivo)

    @Test
    fun seGuardanSiLaPrimeraPaginaLasTraeYAunNoVencen() {
        val d = decidirClaves(listOf(clave(true), clave(true)), ahora)
        assertTrue(d.guardar)
        assertEquals(ahora + 3_600_000L, d.vencenMs)
        assertNull(d.motivo)
    }

    @Test
    fun noSeGuardanSiElServidorDiceQueNo() {
        val d = decidirClaves(listOf(clave(false, null, "NOT_EVENT_DAY")), ahora)
        assertFalse(d.guardar)
        assertNull(d.vencenMs)
        assertEquals("NOT_EVENT_DAY", d.motivo)
    }

    @Test
    fun noSeGuardanSiElApiNoDijoNada() {
        val d = decidirClaves(listOf(null), ahora)
        assertFalse(d.guardar)
        assertNull(d.motivo)
        assertFalse(decidirClaves(emptyList(), ahora).guardar)
    }

    @Test
    fun noSeGuardanSiYaVencieron() {
        assertFalse(decidirClaves(listOf(clave(true, ahora)), ahora).guardar)
        assertFalse(decidirClaves(listOf(clave(true, ahora - 1)), ahora).guardar)
    }

    @Test
    fun noSeGuardanSinHoraDeVencimiento() {
        // Una clave sin hora de borrado no se queda en el teléfono.
        assertFalse(decidirClaves(listOf(clave(true, null)), ahora).guardar)
    }

    @Test
    fun siUnaPaginaPosteriorLasNiegaNoSeGuarda() {
        // El evento se canceló o cambió el día a media descarga: se descarta todo.
        val d = decidirClaves(listOf(clave(true), clave(false, null, "EVENT_CANCELLED")), ahora)
        assertFalse(d.guardar)
        assertEquals("EVENT_CANCELLED", d.motivo)
        assertFalse(decidirClaves(listOf(clave(true), null), ahora).guardar)
    }

    // ── Avisos ──

    @Test
    fun cadaMotivoTieneSuAvisoYLoDemasNoDiceNada() {
        assertEquals("Las claves se descargan el día del evento.", avisoDeClaves("NOT_EVENT_DAY"))
        assertNotNull(avisoDeClaves("EVENT_CANCELLED"))
        assertTrue(avisoDeClaves("OTHER_ORGANIZATION")!!.contains("otra organización"))
        assertNull(avisoDeClaves(null))
        assertNull(avisoDeClaves("ALGO_NUEVO"))
    }

    // ── La clave no se imprime ──

    @Test
    fun laClaveNoSaleEnToString() {
        val e = EntradaManifiesto("t1", usado = false, huella = "aa", claveFirma = "CLAVE-SECRETA-1")
        assertFalse(e.toString().contains("CLAVE-SECRETA-1"))
        assertFalse(parsePaginaManifiesto(pagina("""{"included":true,"expiresAt":"$manana"}""")).toString().contains("CLAVE-SECRETA"))
    }

    // ── meta.json ──

    @Test
    fun laMetaGuardaElVencimientoYElMotivo() {
        val m = MetaManifiesto("ev1", "2026-12-12T20:00:00Z", ahora, 2, true, ahora + 5, "NOT_EVENT_DAY")
        val de = MetaManifiesto.deJson(m.toJson())!!
        assertEquals(ahora + 5, de.clavesVencenMs)
        assertEquals("NOT_EVENT_DAY", de.sinClavesMotivo)
        assertTrue(de.conClaves)
    }

    @Test
    fun unaMetaViejaSinCamposNuevosEsListaSinClaves() {
        val de = MetaManifiesto.deJson("""{"eventId":"ev1","emitido":null,"descargadoMs":5,"total":3,"completo":true}""")!!
        assertNull(de.clavesVencenMs)
        assertNull(de.sinClavesMotivo)
        assertFalse(de.conClaves)
        assertFalse(de.clavesVencidas(ahora))
    }

    @Test
    fun lasClavesVencenEnPuntoNoDespues() {
        val m = MetaManifiesto("ev1", null, 0, 1, true, clavesVencenMs = ahora)
        assertFalse(m.clavesVencidas(ahora - 1))
        assertTrue(m.clavesVencidas(ahora))
        assertTrue(m.clavesVencidas(ahora + 1))
    }

    @Test
    fun elRelojSeRevisaEnTramosDeUnMinutoComoMucho() {
        assertEquals(60_000L, esperaHastaVencer(ahora, ahora + 3_600_000L))
        assertEquals(30_000L, esperaHastaVencer(ahora, ahora + 30_000L))
        assertEquals(0L, esperaHastaVencer(ahora, ahora - 5))
        assertEquals(0L, esperaHastaVencer(ahora, ahora))
    }
}
