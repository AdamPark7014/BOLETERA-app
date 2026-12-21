package mx.boletera.mobile.ui.mapa

import mx.boletera.mobile.data.LimitesMapa
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

/** La cámara del mapa: encuadre de 70 a 90 %, centrado, zoom con límites y un punto fijo bajo el dedo. */
class CamaraTest {

    private val densidad = 2.75f
    private val recintos = listOf(
        LimitesMapa(0f, 0f, 1000f, 500f),     // ancho, como un estadio visto de frente
        LimitesMapa(0f, 0f, 400f, 900f),      // alto y angosto
        LimitesMapa(-300f, -100f, 700f, 900f), // cuadrado, con origen negativo
    )
    // Teléfono vertical, teléfono horizontal, tableta vertical y tableta horizontal (en píxeles).
    private val marcos = listOf(990f to 1155f, 2320f to 860f, 2200f to 1900f, 3300f to 2000f)

    @Test
    fun `el recinto ocupa entre 70 y 90 por ciento del marco en todos los tamanos`() {
        for (r in recintos) for ((w, h) in marcos) {
            val c = encuadre(r, w, h)
            val o = ocupacion(c, r, w, h)
            assertTrue("ocupacion $o en $w x $h", o >= ReglasCamara.OCUPACION_MIN && o <= ReglasCamara.OCUPACION_MAX)
        }
    }

    @Test
    fun `el recinto queda centrado en el marco`() {
        for (r in recintos) for ((w, h) in marcos) {
            val c = encuadre(r, w, h)
            assertEquals(w / 2f, mundoAPantallaX(c, r.cx, w), 0.01f)
            assertEquals(h / 2f, mundoAPantallaY(c, r.cy, h), 0.01f)
            // Cabe entero dentro del marco.
            assertTrue(mundoAPantallaX(c, r.minX, w) >= 0f && mundoAPantallaX(c, r.maxX, w) <= w)
            assertTrue(mundoAPantallaY(c, r.minY, h) >= 0f && mundoAPantallaY(c, r.maxY, h) <= h)
        }
    }

    @Test
    fun `mundo y pantalla se ida y vuelven sin perder el punto`() {
        val c = Camara(3.2f, 120f, -40f)
        val px = mundoAPantallaX(c, 77f, 800f)
        val py = mundoAPantallaY(c, -12f, 600f)
        assertEquals(77f, pantallaAMundoX(c, px, 800f), 0.001f)
        assertEquals(-12f, pantallaAMundoY(c, py, 600f), 0.001f)
    }

    @Test
    fun `el zoom deja fijo el punto que esta bajo el dedo`() {
        val r = recintos[0]
        val (w, h) = marcos[0]
        val enc = encuadre(r, w, h)
        val min = escalaMinima(enc)
        val max = escalaMaxima(enc, 22f, densidad, true)
        val c = enc
        val fx = 300f; val fy = 700f
        val antesX = pantallaAMundoX(c, fx, w); val antesY = pantallaAMundoY(c, fy, h)
        val z = zoomAlrededor(c, 2.5f, fx, fy, w, h, min, max)
        assertTrue(z.escala > c.escala)
        assertEquals(antesX, pantallaAMundoX(z, fx, w), 0.01f)
        assertEquals(antesY, pantallaAMundoY(z, fy, h), 0.01f)
    }

    @Test
    fun `el zoom respeta el minimo y el maximo`() {
        val r = recintos[1]
        val (w, h) = marcos[0]
        val enc = encuadre(r, w, h)
        val min = escalaMinima(enc)
        val max = escalaMaxima(enc, 22f, densidad, true)
        assertEquals(min, zoomAlrededor(enc, 0.2f, 10f, 10f, w, h, min, max).escala, 0.0001f)
        val cerca = zoomAlrededor(enc, 1000f, 10f, 10f, w, h, min, max)
        assertEquals(max, cerca.escala, 0.0001f)
    }

    @Test
    fun `con asientos el maximo deja 48 dp entre asientos y con zonas ocho veces el encuadre`() {
        val enc = encuadre(recintos[0], 990f, 1155f)
        val conAsientos = escalaMaxima(enc, 22f, densidad, true)
        assertEquals(ReglasCamara.ASIENTO_TOPE_DP, 22f * conAsientos / densidad, 0.5f)
        // Nunca menos de cuatro veces el encuadre.
        assertTrue(conAsientos >= enc.escala * ReglasCamara.ACERCAMIENTO_MIN)
        assertEquals(enc.escala * ReglasCamara.ACERCAMIENTO_ZONAS, escalaMaxima(enc, 22f, densidad, false), 0.0001f)
    }

    @Test
    fun `los asientos quedan comodos para el dedo a 40 dp`() {
        val e = escalaParaAsientos(ReglasCamara.ASIENTO_COMODO_DP, 22f, densidad)
        assertEquals(40f, 22f * e / densidad, 0.001f)
        // Un toque sobre asientos a menos de 36 dp acerca; desde 36 dp elige (MAPA-A4-04).
        assertTrue(debeAcercarAntesDeElegir(16f * densidad, densidad))
        assertTrue(debeAcercarAntesDeElegir(35f * densidad, densidad))
        assertTrue(!debeAcercarAntesDeElegir(36f * densidad, densidad))
        assertTrue(!debeAcercarAntesDeElegir(40f * densidad, densidad))
    }

    @Test
    fun `el recinto nunca se pierde al arrastrar ni al alejar`() {
        val r = recintos[0]
        val (w, h) = marcos[0]
        val enc = encuadre(r, w, h)
        val margen = ReglasCamara.MARGEN_DP * densidad
        val min = escalaMinima(enc)
        val max = escalaMaxima(enc, 22f, densidad, true)
        val locas = listOf(
            Camara(max, -5000f, -5000f), Camara(max, 9000f, 9000f), Camara(min * 0.1f, 400f, 4000f),
            Camara(min * 2f, 2000f, 250f), Camara(max * 3f, 500f, 250f),
        )
        for (loca in locas) {
            val c = limitar(loca, r, w, h, min, max, margen)
            assertTrue("escala ${c.escala}", c.escala >= min - 0.0001f && c.escala <= max + 0.0001f)
            val v = rectVisible(c, w, h)
            assertTrue("el recinto se perdio con $loca", seCruzan(v, r))
            // Algo del recinto siempre se ve en el marco: al menos el margen en cada eje.
            val px = (minOf(v.maxX, r.maxX) - maxOf(v.minX, r.minX)) * c.escala
            val py = (minOf(v.maxY, r.maxY) - maxOf(v.minY, r.minY)) * c.escala
            assertTrue("lo visible en x: $px", px >= margen - 1f || r.ancho * c.escala <= w)
            assertTrue("lo visible en y: $py", py >= margen - 1f || r.alto * c.escala <= h)
        }
    }

    @Test
    fun `en el encuadre completo el recinto se centra solo`() {
        val r = recintos[0]
        val (w, h) = marcos[0]
        val enc = encuadre(r, w, h)
        val c = limitar(Camara(enc.escala, 50f, 10f), r, w, h, enc.escala, enc.escala * 4, ReglasCamara.MARGEN_DP * densidad)
        assertEquals(r.cx, c.cx, 0.01f)
        assertEquals(r.cy, c.cy, 0.01f)
    }

    @Test
    fun `arrastrar mueve el contenido con el dedo`() {
        val c = Camara(2f, 100f, 100f)
        val m = moverPantalla(c, 40f, -20f)
        assertEquals(80f, m.cx, 0.001f)
        assertEquals(110f, m.cy, 0.001f)
        assertEquals(c.escala, m.escala, 0f)
    }

    @Test
    fun `interpolar llega a los extremos y sube el zoom parejo`() {
        val a = Camara(1f, 0f, 0f)
        val b = Camara(4f, 100f, 50f)
        assertEquals(a, interpolar(a, b, 0f))
        val fin = interpolar(a, b, 1f)
        assertEquals(4f, fin.escala, 0.0001f)
        assertEquals(100f, fin.cx, 0.0001f)
        val medio = interpolar(a, b, 0.5f)
        assertEquals(2f, medio.escala, 0.0001f) // media geometrica de 1 y 4
        assertEquals(50f, medio.cx, 0.0001f)
    }

    @Test
    fun `centrar una zona la deja ocupando cerca de dos tercios del marco`() {
        val zona = LimitesMapa(400f, 100f, 500f, 160f)
        val (w, h) = marcos[0]
        val enc = encuadre(recintos[0], w, h)
        val c = camaraParaRect(zona, w, h, 0.62f, escalaMinima(enc), escalaMaxima(enc, 22f, densidad, true))
        assertEquals(zona.cx, c.cx, 0.001f)
        assertEquals(zona.cy, c.cy, 0.001f)
        assertTrue(abs(ocupacion(c, zona, w, h) - 0.62f) < 0.02f || c.escala >= escalaMaxima(enc, 22f, densidad, true) - 0.001f)
    }

    @Test
    fun `solo el encuadre completo cuenta como ver todo`() {
        val enc = encuadre(recintos[0], 990f, 1155f)
        assertTrue(estaEnEncuadre(enc, enc))
        assertTrue(!estaEnEncuadre(Camara(enc.escala * 1.5f, enc.cx, enc.cy), enc))
    }

    @Test
    fun `la vista general llega hasta 1_3 veces el encuadre y de ahi ya se ven los asientos`() {
        val enc = Camara(2f, 500f, 250f)
        assertTrue(esVistaGeneral(enc, enc))
        assertTrue(esVistaGeneral(Camara(2.5f, 500f, 250f), enc))
        assertTrue(!esVistaGeneral(Camara(2.7f, 500f, 250f), enc))
        assertTrue(!esVistaGeneral(Camara(3.6f, 500f, 250f), enc))
    }

    @Test
    fun `un asiento en la parte de en medio no mueve el mapa y uno cerca del borde si`() {
        // Marco de 1000 x 800: «en medio» es 280 px a cada lado en horizontal y 224 px en vertical.
        assertTrue(estaEnElCentro(500f, 400f, 1000f, 800f))
        assertTrue(estaEnElCentro(760f, 600f, 1000f, 800f))
        assertTrue(!estaEnElCentro(790f, 400f, 1000f, 800f))
        assertTrue(!estaEnElCentro(500f, 640f, 1000f, 800f))
        assertTrue(!estaEnElCentro(40f, 60f, 1000f, 800f))
    }
}
