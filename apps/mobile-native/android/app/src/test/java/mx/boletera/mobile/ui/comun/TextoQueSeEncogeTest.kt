package mx.boletera.mobile.ui.comun

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Paridad con iOS 9891a43: un título que no cabe se encoge hasta 60 % y no se corta con «…». */
class TextoQueSeEncogeTest {
    @Test fun cadaPasoAchicaUnPoco() {
        val s = siguienteEscalaDeTitulo(1f)
        assertNotNull(s)
        assertTrue(s!! < 1f && s > ESCALA_MINIMA_TITULO)
    }

    @Test fun nuncaBajaDelSesentaPorCiento() {
        var e = 1f
        var pasos = 0
        while (true) {
            e = siguienteEscalaDeTitulo(e) ?: break
            assertTrue(e >= ESCALA_MINIMA_TITULO - 0.0001f)
            pasos++
            assertTrue("no termina", pasos < 50)
        }
        assertEquals(ESCALA_MINIMA_TITULO, e, 0.0001f)
        assertNull(siguienteEscalaDeTitulo(ESCALA_MINIMA_TITULO))
    }
}
