package mx.boletera.mobile.data

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Lo que se le dice a una persona del equipo cuando su sesión venció (taquilla G4). */
class SesionVencidaTest {

    @Test
    fun laTaquillaSabeQueSuTurnoSigueEnElTelefono() {
        val texto = textoDeSesionVencida(Perfil.TAQUILLA)
        assertTrue(texto, texto.contains("turno"))
        assertTrue(texto, texto.contains("guardados"))
    }

    @Test
    fun laPuertaSabeQueLoEscaneadoSeEnviaAlEntrar() {
        val texto = textoDeSesionVencida(Perfil.PUERTA)
        assertTrue(texto, texto.contains("sin señal"))
        assertTrue(texto, texto.contains("se envía"))
    }

    @Test
    fun losDemasPerfilesTienenUnTextoCorto() {
        for (p in listOf(Perfil.PROMOTOR, Perfil.ADMIN)) {
            val texto = textoDeSesionVencida(p)
            assertTrue(texto.isNotBlank())
            assertFalse("no habla de turno ni de cola", texto.contains("turno") || texto.contains("escane"))
        }
    }

    @Test
    fun ningunTextoUsaJergaTecnica() {
        for (p in Perfil.entries) {
            val texto = textoDeSesionVencida(p).lowercase()
            assertFalse(texto, texto.contains("token") || texto.contains("401") || texto.contains("jwt"))
        }
    }

    // AUTH-A4-02: el comprador también lo sabe; antes Entrar era idéntica a la pantalla vacía.
    @Test
    fun elCompradorSabeQueSusBoletosGuardadosSiguenEnElTelefono() {
        val texto = textoDeSesionVencida(Perfil.COMPRADOR)
        assertTrue(texto, texto.contains("boletos"))
        assertTrue(texto, texto.contains("teléfono"))
    }
}
