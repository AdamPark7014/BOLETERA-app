package mx.boletera.mobile.ui.taquilla

import org.junit.Assert.assertEquals
import org.junit.Test

/** Abrir turno: lo que se escribe en el campo y qué se le dice a quien abre (G5, G6). */
class AbrirTurnoTest {

    // ── Campo de respaldo: mismas reglas que el teclado de la caja ──

    @Test
    fun elCampoSoloDejaNumerosYUnPunto() {
        assertEquals("1500", filtrarMonto("1500"))
        assertEquals("1500.5", filtrarMonto("1500.5"))
        assertEquals("1500", filtrarMonto("$1500"))
    }

    @Test
    fun laComaCuentaComoPunto() {
        assertEquals("1.5", filtrarMonto("1,5"))
        assertEquals("0.5", filtrarMonto(",5"))
    }

    @Test
    fun elCampoNoDejaDosPuntosNiMasDeDosDecimales() {
        assertEquals("1.25", filtrarMonto("1.2.5"))
        assertEquals("10.55", filtrarMonto("10.5599"))
    }

    @Test
    fun elCampoNoDejaMasDeSieteEnterosNiCerosALaIzquierda() {
        assertEquals("1234567", filtrarMonto("123456789"))
        assertEquals("5", filtrarMonto("005"))
    }

    @Test
    fun elCampoIgnoraLetrasYSimbolos() {
        assertEquals("120", filtrarMonto("1a2b0 $"))
        assertEquals("", filtrarMonto("abc"))
        assertEquals("", filtrarMonto(""))
    }

    // ── Qué se le dice a quien abre el turno ──

    @Test
    fun conSenalYSinErrorElBotonEstaListo() {
        assertEquals(EstadoApertura.LISTO, estadoDeApertura(abriendo = false, enLinea = true, error = null))
    }

    @Test
    fun mientrasAbreSoloDiceQueEstaAbriendo() {
        assertEquals(EstadoApertura.ABRIENDO, estadoDeApertura(abriendo = true, enLinea = true, error = null))
        assertEquals(EstadoApertura.ABRIENDO, estadoDeApertura(abriendo = true, enLinea = false, error = "x"))
    }

    @Test
    fun sinSenalSeExplicaYElBotonNoSePuedeTocar() {
        assertEquals(EstadoApertura.SIN_SENAL, estadoDeApertura(abriendo = false, enLinea = false, error = null))
        assertEquals(EstadoApertura.SIN_SENAL, estadoDeApertura(abriendo = false, enLinea = false, error = "Falló"))
    }

    @Test
    fun conSenalYConErrorSeOfreceReintentar() {
        assertEquals(EstadoApertura.ERROR, estadoDeApertura(abriendo = false, enLinea = true, error = "No se pudo abrir"))
    }
}
