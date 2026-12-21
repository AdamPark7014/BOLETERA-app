package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.EstadoDeTransferencia
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class V4TransferenciasLogicaTest {

    @Test
    fun elTonoDependeDelEstadoYDeQuienLaMando() {
        assertEquals(V4TonoDeTransferencia.Enviada, V4TransferenciasLogica.tono(EstadoDeTransferencia.Pendiente, enviada = true))
        assertEquals(V4TonoDeTransferencia.PorAceptar, V4TransferenciasLogica.tono(EstadoDeTransferencia.Pendiente, enviada = false))
        assertEquals(V4TonoDeTransferencia.Aceptada, V4TransferenciasLogica.tono(EstadoDeTransferencia.Aceptada, enviada = true))
        assertEquals(V4TonoDeTransferencia.Cancelada, V4TransferenciasLogica.tono(EstadoDeTransferencia.Cancelada, enviada = false))
        assertEquals(V4TonoDeTransferencia.Vencida, V4TransferenciasLogica.tono(EstadoDeTransferencia.Vencida, enviada = false))
    }

    @Test
    fun elDetalleJuntaFechaYLugarEnHoraDe24() {
        // 28 feb 2027 03:00 UTC = 27 feb 21:00 en la Ciudad de México.
        val detalle = V4TransferenciasLogica.detalle("2027-02-28T03:00:00Z", "Platea baja")
        assertTrue(detalle, detalle.endsWith("21:00 · Platea baja"))
        assertEquals("Platea baja", V4TransferenciasLogica.detalle(null, "Platea baja"))
        assertEquals("", V4TransferenciasLogica.detalle(null, "  "))
        assertEquals("", V4TransferenciasLogica.detalle(null, null))
    }

    @Test
    fun elAvisoDeEnviadaDiceAQuienYQueSigue() {
        val t = V4TransferenciasLogica.textoDeEnviada("  paola@correo.mx ")
        assertTrue(t.startsWith("Le mandamos un correo a paola@correo.mx con la liga"))
        assertTrue(t.contains("el boleto sigue siendo tuyo y su QR funciona"))
    }
}
