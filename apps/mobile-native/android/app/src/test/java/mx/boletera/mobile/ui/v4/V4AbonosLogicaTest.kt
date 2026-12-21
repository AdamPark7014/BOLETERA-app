package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.EstadoCompraAbono
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class V4AbonosLogicaTest {

    @Test
    fun incluyeDiceCuantosEventosYCallaSiNoSabe() {
        assertEquals("Incluye 1 evento", V4AbonosLogica.incluye(1))
        assertEquals("Incluye 4 eventos", V4AbonosLogica.incluye(4))
        assertNull(V4AbonosLogica.incluye(0))
    }

    @Test
    fun eventosQueFaltanSoloSeDiceCuandoFaltan() {
        assertNull(V4AbonosLogica.eventosQueFaltan(4, 4))
        assertNull(V4AbonosLogica.eventosQueFaltan(3, 4))
        assertEquals("y 1 evento más", V4AbonosLogica.eventosQueFaltan(5, 4))
        assertEquals("y 3 eventos más", V4AbonosLogica.eventosQueFaltan(7, 4))
    }

    @Test
    fun laTemporadaNoSeRepiteSiElNombreYaLaDice() {
        assertEquals("Temporada 2027", V4AbonosLogica.lineaDeTemporada("Abono Escenario", "Temporada 2027"))
        assertNull(V4AbonosLogica.lineaDeTemporada("Abono Temporada 2027", "temporada 2027"))
        assertNull(V4AbonosLogica.lineaDeTemporada("Abono", null))
        assertNull(V4AbonosLogica.lineaDeTemporada("Abono", "  "))
    }

    @Test
    fun laSedeSeEscribeUnaSolaVez() {
        assertEquals("Puebla", V4AbonosLogica.lineaDeFechas(null, null, "Puebla", "Abono Escenario"))
        assertNull(V4AbonosLogica.lineaDeFechas(null, null, "Puebla", "Abono Puebla"))
        assertNull(V4AbonosLogica.lineaDeFechas(null, null, null, "Abono"))
    }

    @Test
    fun laLineaDeUnAbonoCompradoJuntaLoQueSeSabe() {
        assertEquals("2 abonos · Temporada 2027 · Puebla", V4AbonosLogica.lineaDeAbonoComprado(2, "Temporada 2027", "Puebla"))
        assertEquals("1 abono", V4AbonosLogica.lineaDeAbonoComprado(1, null, ""))
        assertEquals("Recibo", V4AbonosLogica.recibo(null))
    }

    @Test
    fun cadaEstadoDeLaCompraTieneSuTono() {
        assertEquals(V4Tono.Ok, V4AbonosLogica.tono(EstadoCompraAbono.Pagada))
        assertEquals(V4Tono.Atencion, V4AbonosLogica.tono(EstadoCompraAbono.Pendiente))
        assertEquals(V4Tono.Atencion, V4AbonosLogica.tono(EstadoCompraAbono.EnDevolucion))
        assertEquals(V4Tono.Error, V4AbonosLogica.tono(EstadoCompraAbono.Rechazada))
        assertEquals(V4Tono.Neutro, V4AbonosLogica.tono(EstadoCompraAbono.Cerrada))
    }
}
