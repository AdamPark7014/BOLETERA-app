package mx.boletera.mobile.ui.v4

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class V4CompraLogicaTest {

    @Test
    fun losLugaresNumeradosSeMuestranTalCualLlegan() {
        assertEquals("F 11, F 12", V4CompraLogica.lugares("F 11, F 12"))
        assertEquals("Fila F · Asiento 11", V4CompraLogica.lugares("  Fila F · Asiento 11 "))
    }

    @Test
    fun enAdmisionGeneralNoHayLugaresQueEnsenar() {
        assertNull(V4CompraLogica.lugares("2 lugares"))
        assertNull(V4CompraLogica.lugares("1 lugar"))
        assertNull(V4CompraLogica.lugares("12 LUGARES"))
        assertNull(V4CompraLogica.lugares("Tus boletos"))
        assertNull(V4CompraLogica.lugares("   "))
        assertNull(V4CompraLogica.lugares(""))
    }

    @Test
    fun elTitularEsQuienPagaOSuCorreo() {
        assertEquals("Ana López Pérez", V4CompraLogica.titular(" Ana López Pérez ", "ana@correo.com"))
        assertEquals("ana@correo.com", V4CompraLogica.titular("  ", " ana@correo.com "))
        assertEquals("ana@correo.com", V4CompraLogica.titular(null, "ana@correo.com"))
        assertEquals("", V4CompraLogica.titular(null, null))
    }

    @Test
    fun laCantidadDeBoletos() {
        assertEquals("1 boleto", V4CompraLogica.cantidad(1))
        assertEquals("2 boletos", V4CompraLogica.cantidad(2))
        assertNull(V4CompraLogica.cantidad(0))
        assertNull(V4CompraLogica.cantidad(-1))
    }

    @Test
    fun elReciboSoloConCorreo() {
        assertEquals("Te mandamos el recibo a ana@correo.com.", V4CompraLogica.recibo(" ana@correo.com "))
        assertNull(V4CompraLogica.recibo(null))
        assertNull(V4CompraLogica.recibo("  "))
    }
}
