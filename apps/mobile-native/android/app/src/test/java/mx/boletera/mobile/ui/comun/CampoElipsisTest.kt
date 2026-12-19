package mx.boletera.mobile.ui.comun

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Un valor largo sin foco se enseña desde el INICIO y con «…» (nunca cortado a media letra sin aviso): el correo
 * «comprador@demo.boletera.» del capataz (AUTH-A4-04, COMP-A4-07, PR-A4-10).
 */
class CampoElipsisTest {
    /** Cada carácter mide 10 px: la medida es predecible. */
    private val medir: (String) -> Float = { it.length * 10f }

    @Test fun siCabeEntero() {
        assertEquals("comprador@demo.boletera.com", textoConElipsis("comprador@demo.boletera.com", 400f, medir))
        assertEquals("ab", textoConElipsis("ab", 20f, medir))
    }

    @Test fun siNoCabeSeCortaAlFinalConPuntos() {
        // 12 caracteres de ancho: 11 de texto + «…».
        val r = textoConElipsis("comprador@demo.boletera.com", 120f, medir)
        assertEquals("comprador@d…", r)
        assertTrue(medir(r) <= 120f)
    }

    @Test fun nuncaPasaDelAnchoYAprovechaTodoElEspacio() {
        val texto = "comprador@demo.boletera.com"
        for (ancho in listOf(60f, 90f, 130f, 200f, 260f)) {
            val r = textoConElipsis(texto, ancho, medir)
            assertTrue("«$r» pasa de $ancho", medir(r) <= ancho)
            assertTrue(r.endsWith("…"))
            // Con un carácter más ya no cabría: se aprovechó todo el ancho.
            val uno = texto.take(r.length) + "…"
            assertTrue(medir(uno) > ancho || r.length >= texto.length)
        }
    }

    @Test fun conMuyPocoAnchoDejaAlMenosUnaLetraYLosPuntos() {
        assertEquals("c…", textoConElipsis("comprador@demo.boletera.com", 5f, medir))
    }

    @Test fun elTextoVacioSeQuedaVacio() {
        assertEquals("", textoConElipsis("", 100f, medir))
    }

    @Test fun noDejaUnEspacioAntesDeLosPuntos() {
        assertEquals("Ana…", textoConElipsis("Ana Maria Lopez", 40f, medir))
    }
}
