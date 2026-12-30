package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AvisoDeFallasTest {

    @Test
    fun elCierreLlevaClaseLugarYPantallaPeroNuncaElMensaje() {
        val error = RuntimeException("envoltura", IllegalStateException("ana@correo.mx orden BT-123"))
        val o = AvisoDeFallas.cuerpo(AvisoDeFallas.Tipo.CIERRE, error, "/comprador/event/{slug}")
        assertEquals("app-android", o.getString("origen"))
        assertEquals("cierre", o.getString("tipo"))
        assertEquals("java.lang.IllegalStateException", o.getString("nombre"))
        assertEquals("AvisoDeFallasTest.kt", o.getString("archivo"))
        assertTrue(o.getInt("linea") > 0)
        assertEquals("/comprador/event/{slug}", o.getString("ruta"))
        assertFalse(o.toString().contains("ana@correo.mx"))
        assertFalse(o.toString().contains("BT-123"))
        assertEquals(setOf("origen", "tipo", "nombre", "archivo", "linea", "ruta", "version"), o.keySet())
    }

    @Test
    fun elCodigoDelVisorQuedaConLosSignosQueAceptaElServidor() {
        assertEquals("sin_primer_cuadro", AvisoDeFallas.nombreDe("sin-primer-cuadro"))
        assertTrue(Regex("^[\\w.\\-+]{1,24}$").matches(AvisoDeFallas.cuerpo(AvisoDeFallas.Tipo.GPU, "x", null, null, "/").getString("version")))
    }
}
