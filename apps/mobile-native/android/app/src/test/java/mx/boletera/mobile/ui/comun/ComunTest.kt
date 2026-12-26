package mx.boletera.mobile.ui.comun

import androidx.compose.ui.text.AnnotatedString
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.ui.BtTemas
import mx.boletera.mobile.ui.Pieles
import mx.boletera.mobile.ui.ReglasRegistro
import mx.boletera.mobile.ui.formatoCelular
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ComunTest {

    @Test
    fun `celular se queda en diez digitos y quita el 52 pegado`() {
        assertEquals("5512345678", soloDigitosCelular("+52 55 1234 5678"))
        assertEquals("5512345678", soloDigitosCelular("55 1234-5678"))
        assertEquals("5512345678", soloDigitosCelular("55123456789999"))
        assertEquals("", soloDigitosCelular("abc"))
    }

    @Test
    fun `celular se agrupa en 3-3-4 mientras se escribe`() {
        assertEquals("", formatearCelular(""))
        assertEquals("55", formatearCelular("55"))
        assertEquals("551", formatearCelular("551"))
        assertEquals("551 2", formatearCelular("5512"))
        assertEquals("551 234 5", formatearCelular("5512345"))
        assertEquals("551 234 5678", formatearCelular("5512345678"))
    }

    @Test
    fun `el cursor del celular cae en el lugar correcto`() {
        val t = TransformacionCelular.filter(AnnotatedString("5512345678"))
        assertEquals("551 234 5678", t.text.text)
        assertEquals(0, t.offsetMapping.originalToTransformed(0))
        assertEquals(3, t.offsetMapping.originalToTransformed(3))
        assertEquals(5, t.offsetMapping.originalToTransformed(4))
        assertEquals(9, t.offsetMapping.originalToTransformed(7))
        assertEquals(12, t.offsetMapping.originalToTransformed(10))
        assertEquals(3, t.offsetMapping.transformedToOriginal(4))
        assertEquals(6, t.offsetMapping.transformedToOriginal(8))
        assertEquals(10, t.offsetMapping.transformedToOriginal(12))
    }

    @Test
    fun `las iniciales salen del nombre y no del correo`() {
        assertEquals("AP", inicialesDe("Ana Prueba", "ana@example.com"))
        assertEquals("AL", inicialesDe("  ana   lopez  garcia ", null))
        assertEquals("A", inicialesDe("ana"))
        assertEquals("CP", inicialesDe("Comprador de Prueba"))
        assertEquals("AC", inicialesDe("Ana de la Cruz"))
        assertEquals("DL", inicialesDe("de la"))
        assertEquals("A", inicialesDe(null, "ana@example.com"))
        assertEquals("?", inicialesDe("", ""))
    }

    @Test
    fun `los mensajes de que falta se dicen en claro`() {
        assertEquals("Escribe tu correo.", ReglasRegistro.errorCorreo("  "))
        assertNotNull(ReglasRegistro.errorCorreo("ana@"))
        assertNull(ReglasRegistro.errorCorreo("ana@correo.mx"))
        assertEquals("Escribe tu celular.", ReglasRegistro.errorCelular(""))
        assertEquals("El celular lleva 10 dígitos.", ReglasRegistro.errorCelular("55123"))
        assertNull(ReglasRegistro.errorCelular("5512345678"))
        assertEquals("Escribe una contraseña.", ReglasRegistro.errorClaveNueva(""))
        assertEquals("Necesita 8 caracteres o más.", ReglasRegistro.errorClaveNueva("corta"))
        assertNull(ReglasRegistro.errorClaveNueva("12345678"))
    }

    @Test
    fun `una sola marca con Noche y Marfil, la puerta siempre en Noche y la taquilla en Marfil por omision`() {
        // SISTEMA-V2: ya no hay pieles por perfil. Comprador, Admin, Promotor y Taquilla admiten Marfil; solo la Puerta es quiosco.
        listOf(Perfil.COMPRADOR, Perfil.ADMIN, Perfil.PROMOTOR, Perfil.TAQUILLA).forEach {
            assertTrue(Pieles.tieneVariantes(it))
            assertTrue(Pieles.de(it, oscuro = true).oscura)
            assertFalse(Pieles.de(it, oscuro = false).oscura)
        }
        listOf(Perfil.PUERTA).forEach {
            assertFalse(Pieles.tieneVariantes(it))
            assertEquals(Pieles.de(it, oscuro = false), Pieles.de(it, oscuro = true))
            assertTrue(Pieles.de(it, oscuro = false).oscura)
        }
        // Noche es el de omisión; la Taquilla, Marfil (rediseño aprobado el 20-12-2026).
        assertEquals(Pieles.Noche, Pieles.de(Perfil.ADMIN))
        assertEquals(Pieles.Noche, Pieles.de(Perfil.COMPRADOR))
        assertEquals(Pieles.Marfil, Pieles.de(Perfil.TAQUILLA))
        // Taquilla y Promotor (diseño v4, 21-12-2026) también arrancan en Marfil.
        assertEquals(setOf(Perfil.TAQUILLA, Perfil.ADMIN, Perfil.PROMOTOR), Perfil.entries.filter { Pieles.claroPorOmision(it) }.toSet())
        // El Comprador, sin elección, sigue la apariencia del teléfono (la maqueta del Perfil dice «Automática»).
        assertEquals(setOf(Perfil.COMPRADOR), Perfil.entries.filter { Pieles.automaticoPorOmision(it) }.toSet())
        assertTrue(Apariencia.resolverOscuro(sistemaOscuro = true, claroPorOmision = false, automaticoPorOmision = true))
        assertFalse(Apariencia.resolverOscuro(sistemaOscuro = false, claroPorOmision = false, automaticoPorOmision = true))
        assertEquals(ModoApariencia.AUTOMATICO, Apariencia.modoVisible(claroPorOmision = false, automaticoPorOmision = true))
        // Sin apariencia elegida a mano la Taquilla se ve clara aunque el teléfono esté en oscuro; los demás perfiles, no.
        assertFalse(Apariencia.eligioAMano)
        assertFalse(Apariencia.resolverOscuro(sistemaOscuro = true, claroPorOmision = true))
        assertTrue(Apariencia.resolverOscuro(sistemaOscuro = false, claroPorOmision = false))
        assertEquals(ModoApariencia.CLARO, Apariencia.modoVisible(claroPorOmision = true))
        // Los cinco perfiles comparten fondo y color de acción: lo único propio de cada uno es el matiz del avatar.
        val fondos = Perfil.entries.map { Pieles.de(it, oscuro = true).fondo }.toSet()
        assertEquals(1, fondos.size)
        assertEquals(BtTemas.Noche.canvas, Pieles.Noche.fondo)
        assertEquals(BtTemas.Marfil.canvas, Pieles.Marfil.fondo)
    }

    @Test
    fun `el modo de apariencia se lee de su clave y Noche es el de omision de la app`() {
        assertEquals(ModoApariencia.OSCURO, ModoApariencia.deClave("oscuro"))
        assertEquals(ModoApariencia.CLARO, ModoApariencia.deClave("claro"))
        assertEquals(ModoApariencia.AUTOMATICO, ModoApariencia.deClave("auto"))
        assertEquals(ModoApariencia.AUTOMATICO, ModoApariencia.deClave(null))
        assertEquals(ModoApariencia.AUTOMATICO, ModoApariencia.deClave("otra cosa"))
        // La app arranca en Noche: sin preferencia guardada, el modo es Oscura.
        assertEquals(ModoApariencia.OSCURO, ModoApariencia.deClave(null, porOmision = ModoApariencia.OSCURO))
    }

    @Test
    fun `el celular de la cuenta se muestra con lada y grupos`() {
        assertEquals("+52 551 234 5678", formatoCelular("+525512345678"))
        assertEquals("+52 551 234 5678", formatoCelular("5512345678"))
        assertEquals("123", formatoCelular("123"))
    }
}
