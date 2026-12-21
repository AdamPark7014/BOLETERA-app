package mx.boletera.mobile.ui.taquilla

import mx.boletera.mobile.data.duracionDeTurno
import mx.boletera.mobile.data.duracionDeTurnoLargo
import mx.boletera.mobile.data.horaDeMs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ronda 5: «Abrir turno» que comprueba el servidor (TQ-A4-08), turnos largos con su duración real (TQ-A4-15) y la disposición. */
class TaquillaRonda5UiTest {
    @Test
    fun servidorLentoOProbandoNoDejaAbrirTurno() {
        assertEquals(EstadoApertura.COMPROBANDO, estadoDeApertura(false, true, null, EstadoServidor.Probando))
        assertEquals(EstadoApertura.COMPROBANDO, estadoDeApertura(false, true, null, EstadoServidor.Lento))
    }

    @Test
    fun servidorQueFallaSeDiceYNoSeDejaMudo() {
        val falla = EstadoServidor.Falla("El servidor no contesta.", sinSenal = false)
        assertEquals(EstadoApertura.SERVIDOR_FALLA, estadoDeApertura(false, true, null, falla))
    }

    @Test
    fun servidorListoDejaAbrirYSinSenalManda() {
        assertEquals(EstadoApertura.LISTO, estadoDeApertura(false, true, null, EstadoServidor.Listo))
        // Sin línea gana el aviso de «sin señal» sobre cualquier estado del servidor.
        assertEquals(EstadoApertura.SIN_SENAL, estadoDeApertura(false, false, null, EstadoServidor.Probando))
        // Abriendo gana sobre todo.
        assertEquals(EstadoApertura.ABRIENDO, estadoDeApertura(true, true, null, EstadoServidor.Falla("x", false)))
    }

    @Test
    fun duracionRealDeUnTurnoLargo() {
        val ahora = 1_800_000_000_000L
        fun iso(msAtras: Long) = java.time.Instant.ofEpochMilli(ahora - msAtras).toString()
        val hora = 3_600_000L
        assertNull(duracionDeTurnoLargo(iso(5 * hora), ahora))
        assertEquals("14 horas", duracionDeTurnoLargo(iso(14 * hora), ahora))
        assertEquals("7 días", duracionDeTurnoLargo(iso(7 * 24 * hora + hora), ahora))
        assertNull(duracionDeTurnoLargo(null, ahora))
    }

    @Test
    fun duracionDelTurnoParaElChipDelCorte() {
        val ahora = 1_800_000_000_000L
        fun iso(msAtras: Long) = java.time.Instant.ofEpochMilli(ahora - msAtras).toString()
        val min = 60_000L
        assertEquals("45 min", duracionDeTurno(iso(45 * min), ahora))
        assertEquals("3 h 41 min", duracionDeTurno(iso(221 * min), ahora))
        assertEquals("5 h", duracionDeTurno(iso(300 * min), ahora))
        assertEquals("1 día", duracionDeTurno(iso(30 * 60 * min), ahora))
        assertEquals("7 días", duracionDeTurno(iso(7 * 24 * 60 * min + 60 * min), ahora))
        assertNull(duracionDeTurno(null, ahora))
        // Reloj del teléfono atrasado: no se inventa una duración negativa.
        assertNull(duracionDeTurno(iso(-5 * min), ahora))
    }

    @Test
    fun horaDeMilisecondosEsHoraDeMexico() {
        val s = horaDeMs(1_800_000_000_000L)
        assertTrue("h:mm a. m./p. m.", Regex("^\\d{1,2}:\\d{2} [ap]\\. m\\.$").matches(s))
    }

    @Test
    fun tabletaVerticalYTelefonoAcostadoUsanDosPaneles() {
        assertTrue(Disposicion(800, 1280, false).dosPaneles)
        assertTrue(Disposicion(800, 360, false).dosPaneles)
        assertEquals(340, Disposicion(800, 360, false).anchoCarritoDp)
        assertEquals(400, Disposicion(1280, 800, false).anchoCarritoDp)
        assertEquals(false, Disposicion(390, 844, false).dosPaneles)
    }
}
