package mx.boletera.mobile.ui.comprador

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Capataz r3, C-01 y C-04: el botón de un formulario solo va fijo si deja sitio a los campos. */
class FormularioFijoTest {

    @Test
    fun enUnTelefonoNormalElBotonVaFijo() {
        assertTrue(Adaptable.botonDeFormularioFijo(800f, 1.0f, conEnlace = true))
        assertTrue(Adaptable.botonDeFormularioFijo(640f, 1.0f, conEnlace = true))
        assertTrue(Adaptable.botonDeFormularioFijo(800f, 1.3f, conEnlace = true))
    }

    @Test
    fun conLetraMuyGrandeEnUnTelefonoChicoElBotonFluye() {
        assertFalse(Adaptable.botonDeFormularioFijo(640f, 2.0f, conEnlace = true))
    }

    @Test
    fun acostadoElBotonFluyeConLosCampos() {
        assertFalse(Adaptable.botonDeFormularioFijo(360f, 1.0f, conEnlace = true))
        assertFalse(Adaptable.botonDeFormularioFijo(390f, 1.0f, conEnlace = false))
    }

    @Test
    fun sinEnlaceLaBarraEsMasBajaYCabeEnMenosAlto() {
        assertFalse(Adaptable.botonDeFormularioFijo(430f, 1.0f, conEnlace = true))
        assertTrue(Adaptable.botonDeFormularioFijo(440f, 1.0f, conEnlace = false))
    }
}
