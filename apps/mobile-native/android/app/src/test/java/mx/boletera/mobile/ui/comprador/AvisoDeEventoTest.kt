package mx.boletera.mobile.ui.comprador

import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.WalletEvent
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.data.parseWalletEvent
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AvisoDeEventoTest {
    private fun evento(extra: String = "") = parseWalletEvent(
        JSONObject("""{"id":"e1","title":"Open Air","startsAt":"2027-01-03T02:00:00Z","venue":"Foro"$extra}"""),
    )

    private fun cartera(e: WalletEvent) = Wallet(
        "mine:${e.id}", e, 15,
        listOf(WalletTicket("t1", "BLT-1", null, null, null, "SOLD", "k")),
    )

    @Test
    fun copiasViejasSinCamposNuevosNoAvisanNada() {
        val e = evento()
        assertFalse(e.cancelado)
        assertFalse(e.reprogramado)
        assertNull(avisoDeEvento(e))
    }

    @Test
    fun canceladoSeTomaDelAvisoYDelEstado() {
        assertTrue(evento(""","notice":"CANCELLED"""").cancelado)
        assertTrue(evento(""","status":"CANCELLED"""").cancelado)
        assertFalse(evento(""","status":"PUBLISHED","notice":null""").cancelado)
    }

    @Test
    fun canceladoDiceElMotivoYQueNoHayQr() {
        val a = avisoDeEvento(evento(""","notice":"CANCELLED","cancellationReason":"Clima extremo""""))!!
        assertTrue(a.cancelado)
        assertEquals("Evento cancelado", a.titulo)
        assertTrue(a.detalle.startsWith("Clima extremo."))
        assertTrue(a.detalle.contains("ya no sirve para entrar"))
    }

    @Test
    fun canceladoSinMotivoNoInventaNada() {
        val a = avisoDeEvento(evento(""","notice":"CANCELLED","cancellationReason":"  """"))!!
        assertTrue(a.detalle.startsWith("Tu boleto ya no sirve"))
    }

    @Test
    fun reprogramadoDiceLaFechaDeAntesYSigueValiendo() {
        val e = evento(""","notice":"RESCHEDULED","rescheduledFrom":"2026-12-20T02:00:00Z"""")
        assertTrue(e.reprogramado)
        assertFalse(e.cancelado)
        val a = avisoDeEvento(e)!!
        assertEquals("Nueva fecha", a.titulo)
        assertTrue(a.detalle.startsWith("Ahora: "))
        assertTrue(a.detalle.contains("Antes: "))
        assertFalse(a.detalle.contains(".."))
        assertTrue(a.detalle.endsWith("Tu boleto sigue valiendo."))
    }

    @Test
    fun laCopiaGuardadaConservaElAviso() {
        val w = cartera(evento(""","notice":"CANCELLED","cancellationReason":"Clima","doorsAt":"2027-01-03T00:00:00Z""""))
        val vuelta = Wallet.fromJson(w.toJson())
        assertTrue(vuelta.event.cancelado)
        assertEquals("Clima", vuelta.event.cancellationReason)
        assertEquals("2027-01-03T00:00:00Z", vuelta.event.doorsAt)
        assertNotNull(avisoDeEvento(vuelta.event))
    }

    @Test
    fun unEventoCanceladoNoCuentaComoBoletoDeHoyNiProximo() {
        val ahora = 1_798_900_000_000L // ene 2027, antes del evento
        val bueno = cartera(evento())
        val malo = cartera(evento(""","notice":"CANCELLED"""").copy(id = "e2"))
        assertEquals(1, boletosProximos(listOf(bueno, malo), ahora))
        assertEquals(0, boletosEnHoras(listOf(malo), ahora, 24 * 365))
    }
}
