package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.ui.v4.V4CartelLogica.Medida
import mx.boletera.mobile.ui.v4.V4CartelLogica.Plan
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * El cartel de un evento sin imagen nunca parte una palabra y nunca pasa de 4 renglones: se prueba con una regla fija (cada letra
 * mide 0,62 del tamaño; el renglón, 1,18) y el acomodo por palabras de siempre, sin pantalla.
 */
class V4CartelLogicaTest {
    /** Mide `titulo` a un tamaño en un ancho dado, igual que el `TextMeasurer`: palabras enteras por renglón. */
    private fun regla(titulo: String, ancho: Float): (Float) -> Medida = { tamano ->
        val letra = tamano * 0.62f
        val palabras = titulo.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        val partida = palabras.any { it.length * letra > ancho }
        var renglones = 1
        var usado = 0f
        for (p in palabras) {
            val w = p.length * letra
            val conEspacio = if (usado == 0f) w else usado + letra + w
            if (conEspacio <= ancho || usado == 0f) usado = conEspacio else { renglones++; usado = w }
        }
        Medida(renglones, renglones * tamano * 1.18f, partida)
    }

    private fun plan(titulo: String, ancho: Float, alto: Float) = V4CartelLogica.plan(titulo, alto, regla(titulo, ancho))

    @Test
    fun unTituloCortoVaEnGrandeSinRecortes() {
        val p = plan("Gala en el Foro", ancho = 300f, alto = 300f)
        assertTrue(p is Plan.Nombre)
        p as Plan.Nombre
        assertEquals(V4CartelLogica.TAMANO_MAX, p.tamano, 0.01f)
        assertEquals(false, p.recortado)
    }

    @Test
    fun laPalabraMasLargaBajaLaLetraHastaQueQuepaEnteraEnUnRenglon() {
        // «Extraordinariamente» (19 letras) en 130 px: a 22 sp mide 259 px; hay que bajar hasta ~11 sp (130 / (19 × 0,62)).
        val p = plan("Extraordinariamente", ancho = 130f, alto = 200f)
        assertTrue("$p", p is Plan.Nombre)
        p as Plan.Nombre
        assertTrue(p.tamano < V4CartelLogica.TAMANO_MAX)
        assertTrue(19 * p.tamano * 0.62f <= 130f)
        assertEquals(false, p.recortado)
    }

    @Test
    fun enUnaMiniaturaMuyAngostaSoloVanLasIniciales() {
        // 48 px de ancho: ni a 10 sp cabe «Extraordinariamente» en un renglón.
        val p = plan("Extraordinariamente", ancho = 48f, alto = 48f)
        assertEquals(Plan.Iniciales("E"), p)
        assertEquals(Plan.Iniciales("CP"), plan("Concierto de prueba", ancho = 20f, alto = 20f))
    }

    @Test
    fun unTituloDeOchentaLetrasNuncaPasaDeCuatroRenglonesNiPartePalabras() {
        val titulo = "Festival internacional de música contemporánea y artes escénicas del bajío mexicano 2027"
        assertTrue(titulo.length >= 80)
        for (ancho in listOf(90f, 120f, 160f, 220f, 300f)) {
            for (alto in listOf(70f, 110f, 160f, 260f)) {
                val p = plan(titulo, ancho, alto)
                if (p is Plan.Nombre) {
                    val m = regla(titulo, ancho)(p.tamano)
                    assertTrue("palabra partida a ${p.tamano} en $ancho×$alto", !m.palabraPartida)
                    assertTrue("renglones ${m.renglones} > ${p.maxRenglones} sin recortar", p.recortado || m.renglones <= V4CartelLogica.MAX_RENGLONES)
                    assertTrue(p.maxRenglones in 1..V4CartelLogica.MAX_RENGLONES)
                    if (!p.recortado) assertTrue("alto ${m.alto} > $alto", m.alto <= alto)
                    // Con renglones recortados, los que se pintan caben en el alto.
                    if (p.recortado) assertTrue(p.maxRenglones * p.tamano * 1.18f <= alto + 0.01f)
                } else {
                    assertTrue(p is Plan.Iniciales)
                }
            }
        }
    }

    @Test
    fun siFaltanRenglonesSeRecortaAlFinalConLaLetraMinima() {
        // Palabras cortas pero demasiado texto para 4 renglones de 10 sp en un cuadro de 100 px.
        val titulo = List(30) { "evento" }.joinToString(" ")
        val p = plan(titulo, ancho = 100f, alto = 4 * V4CartelLogica.TAMANO_MIN * 1.18f + 1f)
        assertTrue("$p", p is Plan.Nombre)
        p as Plan.Nombre
        assertEquals(V4CartelLogica.TAMANO_MIN, p.tamano, 0.01f)
        assertEquals(true, p.recortado)
        assertEquals(4, p.maxRenglones)
    }

    @Test
    fun sinAltoOSinTituloNoHayNombre() {
        assertEquals(Plan.Iniciales("G"), plan("Gala", ancho = 100f, alto = 0f))
        assertEquals(Plan.Iniciales(""), plan("   ", ancho = 100f, alto = 100f))
    }

    @Test
    fun lasInicialesSaltanLosConectores() {
        assertEquals("CP", V4CartelLogica.iniciales("Concierto de Prueba 2026"))
        assertEquals("GF", V4CartelLogica.iniciales("Gala en el Foro"))
        assertEquals("E", V4CartelLogica.iniciales("Extraordinariamente"))
        assertEquals("NI", V4CartelLogica.iniciales("  noche   indie "))
        assertEquals("DL", V4CartelLogica.iniciales("de la"))
        assertEquals("", V4CartelLogica.iniciales("… —"))
    }
}
