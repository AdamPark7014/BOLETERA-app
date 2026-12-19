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

/** PR-A4-12: el borde de un botón secundario llega a 3:1 en cualquier piel. */
class BordeLegibleTest {
    private fun contraste(a: androidx.compose.ui.graphics.Color, b: androidx.compose.ui.graphics.Color) =
        mx.boletera.mobile.ui.comprador.contrasteRelativo(a, b)

    @Test fun elGrisSuaveSobreClaroSeOscureceHastaTresAUno() {
        val fondo = androidx.compose.ui.graphics.Color(0xFFF3F6F2)
        val gris = androidx.compose.ui.graphics.Color(0xFFA1AAA4)
        assertTrue(contraste(gris, fondo) < 3.0)
        val borde = bordeLegible(gris, fondo)
        assertTrue("${contraste(borde, fondo)}", contraste(borde, fondo) >= 3.0)
    }

    @Test fun enOscuroSeAclara() {
        val fondo = androidx.compose.ui.graphics.Color(0xFF0B0B0B)
        val gris = androidx.compose.ui.graphics.Color(0xFF2A2A2A)
        val borde = bordeLegible(gris, fondo)
        assertTrue(contraste(borde, fondo) >= 3.0)
    }

    @Test fun conDosFondosCumpleConAmbos() {
        val a = androidx.compose.ui.graphics.Color(0xFFF3F6F2)
        val b = androidx.compose.ui.graphics.Color(0xFFFFFFFF)
        val borde = bordeLegible(androidx.compose.ui.graphics.Color(0xFFB0B0B0), listOf(a, b))
        assertTrue(contraste(borde, a) >= 3.0 && contraste(borde, b) >= 3.0)
    }
}
