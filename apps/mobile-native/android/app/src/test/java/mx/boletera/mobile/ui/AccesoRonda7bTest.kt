package mx.boletera.mobile.ui

import mx.boletera.mobile.ui.comprador.Adaptable
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Entrar y Crear cuenta, ronda 7b (A6-COMUN-01..06): teléfono acostado con campos de dos en dos, tarjeta en tableta,
 * botón que fluye con letra mayor de 1.3 y todos los campos con falta marcados a la vez.
 */
class AccesoRonda7bTest {

    @Test
    fun unTelefonoAcostadoEsTelefonoAcostadoYNoTableta() {
        // Un teléfono de 731 × 411 dp acostado y uno de 844 × 390.
        assertTrue(ReglasAcceso.telefonoAcostado(731f, 411f))
        assertTrue(ReglasAcceso.telefonoAcostado(844f, 390f))
        assertFalse(ReglasAcceso.tabletaConTarjeta(731f, 411f))
        assertFalse(ReglasAcceso.tabletaConTarjeta(844f, 390f))
    }

    @Test
    fun enTelefonoVerticalNiAcostadoNiTarjeta() {
        assertFalse(ReglasAcceso.telefonoAcostado(411f, 731f))
        assertFalse(ReglasAcceso.tabletaConTarjeta(411f, 731f))
        assertFalse(ReglasAcceso.camposEnPares(411f, 731f))
        assertTrue(ReglasAcceso.verAyuda(411f, 731f))
    }

    @Test
    fun laTabletaLlevaTarjetaEnLasDosOrientacionesYNuncaEsTelefonoAcostado() {
        assertTrue(ReglasAcceso.tabletaConTarjeta(800f, 1280f))
        assertTrue(ReglasAcceso.tabletaConTarjeta(1280f, 800f))
        assertFalse(ReglasAcceso.telefonoAcostado(1280f, 800f))
        assertFalse(ReglasAcceso.camposEnPares(1280f, 800f))
        // 600 dp de lado menor ya es tableta (corte de Material).
        assertTrue(ReglasAcceso.tabletaConTarjeta(600f, 960f))
        assertFalse(ReglasAcceso.tabletaConTarjeta(599f, 960f))
    }

    @Test
    fun acostadoLosCamposVanDeDosEnDosYLaAyudaSeCalla() {
        assertTrue(ReglasAcceso.camposEnPares(731f, 411f))
        assertFalse(ReglasAcceso.verAyuda(731f, 411f))
    }

    @Test
    fun conLetraMayorDe13ElBotonFluyeConLosCampos() {
        // Antes, a 2.0 la barra fija se comía ≈250 dp y tapaba la ayuda y el celular.
        assertTrue(Adaptable.botonDeFormularioFijo(800f, 1.3f, conEnlace = true))
        assertFalse(Adaptable.botonDeFormularioFijo(800f, 1.31f, conEnlace = true))
        assertFalse(Adaptable.botonDeFormularioFijo(800f, 2.0f, conEnlace = true))
        assertFalse(Adaptable.botonDeFormularioFijo(1000f, 2.0f, conEnlace = false))
    }

    @Test
    fun continuarMarcaTodosLosCamposConFaltaYElFocoVaAlPrimero() {
        assertEquals(listOf(true, true, true, true), ReglasRegistro.camposConFalta("", "", "", ""))
        assertEquals(listOf(false, true, true, true), ReglasRegistro.camposConFalta("Ana", "", "", ""))
        assertEquals(listOf(false, false, true, false), ReglasRegistro.camposConFalta("Ana", "Pérez", "ana@", "5551234567"))
        assertEquals(listOf(false, false, false, false), ReglasRegistro.camposConFalta("Ana", "Pérez", "ana@correo.mx", "5551234567"))
        // El primero con falta sigue siendo el que recibe el foco.
        assertEquals(0, ReglasRegistro.primerCampoConFalta("", "", "", ""))
        assertEquals(2, ReglasRegistro.primerCampoConFalta("Ana", "Pérez", "ana@", ""))
    }

    @Test
    fun mezclarLetrasYNumerosEsRecomendacionNoRequisito() {
        assertTrue(ReglasRegistro.mezclaLetrasYNumeros("abc12345"))
        assertFalse(ReglasRegistro.mezclaLetrasYNumeros("abcdefgh"))
        assertFalse(ReglasRegistro.mezclaLetrasYNumeros("12345678"))
        // El servidor solo exige de 8 a 128 caracteres: una clave sin números sigue siendo válida.
        assertTrue(ReglasRegistro.contrasenaValida("abcdefgh"))
        assertFalse(ReglasRegistro.contrasenaValida("abc123"))
    }
}
