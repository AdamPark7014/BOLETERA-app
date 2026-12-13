package mx.boletera.mobile.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Entrar y Crear cuenta (ronda 2 del capataz, A-m4 y A-m6): validación y un error a la vez. */
class AccesoTest {

    @Test
    fun continuarMarcaSoloElPrimerCampoConFalta() {
        // Todo vacío: el primero es el nombre.
        assertEquals(0, ReglasRegistro.primerCampoConFalta("", "", "", ""))
        // Con nombre, falta el apellido aunque el correo y el celular también falten.
        assertEquals(1, ReglasRegistro.primerCampoConFalta("Ana", "", "", ""))
        assertEquals(2, ReglasRegistro.primerCampoConFalta("Ana", "Pérez", "ana@", ""))
        assertEquals(3, ReglasRegistro.primerCampoConFalta("Ana", "Pérez", "ana@correo.mx", "55512"))
        // Todo bien: pasa al paso 2.
        assertEquals(-1, ReglasRegistro.primerCampoConFalta("Ana", "Pérez", "ana@correo.mx", "5551234567"))
        // Un espacio no es un nombre.
        assertEquals(0, ReglasRegistro.primerCampoConFalta("  ", "Pérez", "ana@correo.mx", "5551234567"))
    }

    @Test
    fun laContrasenaNuevaPideOchoCaracteres() {
        assertEquals("Escribe una contraseña.", ReglasRegistro.errorClaveNueva(""))
        assertEquals("Necesita 8 caracteres o más.", ReglasRegistro.errorClaveNueva("1234567"))
        assertNull(ReglasRegistro.errorClaveNueva("12345678"))
    }

    @Test
    fun elCelularAceptaDiezDigitosOElPrefijoCincuentaYDos() {
        assertNull(ReglasRegistro.errorCelular("5551234567"))
        assertNull(ReglasRegistro.errorCelular("525551234567"))
        assertEquals("El celular lleva 10 dígitos.", ReglasRegistro.errorCelular("555123"))
        assertEquals("Escribe tu celular.", ReglasRegistro.errorCelular(""))
    }
}
