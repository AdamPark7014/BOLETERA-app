package mx.boletera.mobile.ui.mapa

import mx.boletera.mobile.data.LimitesMapa
import mx.boletera.mobile.data.MapaDePrueba
import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.data.SeccionMapa
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** Zonas del mapa: unión con la oferta, colores por precio, texto del lector de pantalla y «¿qué toqué?». */
class MapaZonasTest {

    private fun oferta(zona: String, nombre: String, precio: Double, quedan: Int?, disponible: Boolean = true) =
        OfferCard(id = "of-$zona", name = nombre, zone = zona, basePrice = precio * 0.8, allInPrice = precio, remainingQuantity = quedan, isAvailable = disponible)

    private val ofertas = listOf(
        oferta("platea-1", "Platea 1", 1800.0, 12),
        oferta("palco-1", "Palco 1", 3200.0, 0),
        oferta("pista", "Pista general", 450.0, 300),
    )

    private val mapa = MapaDePrueba.mapa()
    private val zonas = construirZonas(mapa, ofertas)

    private fun zona(slug: String) = zonas.zonas.first { it.seccion.slug == slug }

    // ── Unión con las ofertas y colores ──

    @Test
    fun `cada seccion se une con la oferta de su slug`() {
        assertEquals("of-platea-1", zona("platea-1").ofertaId)
        assertEquals("of-pista", zona("pista").ofertaId)
        assertSame(zona("pista"), zonas.deOferta("of-pista"))
        assertNull(zonas.deOferta("no-existe"))
    }

    @Test
    fun `la zona agotada no se elige y la que tiene lugares si`() {
        assertTrue(zona("palco-1").agotada)
        assertFalse(zona("palco-1").elegible)
        assertTrue(zona("platea-1").elegible)
        assertTrue(zonas.hayAgotadas)
    }

    @Test
    fun `una seccion sin oferta se dibuja pero no se vende`() {
        val sinPista = construirZonas(mapa, ofertas.filter { it.zone != "pista" })
        val pista = sinPista.zonas.first { it.seccion.slug == "pista" }
        assertTrue(pista.sinVenta)
        assertFalse(pista.elegible)
        assertEquals(-1, pista.tramo)
        assertEquals("Pista general", pista.nombre)
    }

    @Test
    fun `los colores van del mas barato al mas caro y las agotadas no cuentan`() {
        // Solo cuentan las que se venden: pista 450 y platea 1,800 (el palco agotado no pinta su precio).
        assertEquals(2, zonas.tramos.size)
        assertEquals(0, zona("pista").tramo)
        assertEquals(1, zona("platea-1").tramo)
        assertEquals(-1, zona("palco-1").tramo)
        assertTrue(zonas.tramos[0].color != zonas.tramos[1].color)
    }

    @Test
    fun `hasta cinco tramos de precio (la rampa dorada), repartidos parejo`() {
        assertTrue(tramosDePrecio(emptyList()).isEmpty())
        assertEquals(1, tramosDePrecio(listOf(450.0, 450.0)).size)
        val tres = tramosDePrecio(listOf(300.0, 500.0, 900.0))
        assertEquals(3, tres.size)
        assertEquals(PaletaMapa.NIVELES.first(), tres.first().color)
        assertEquals(PaletaMapa.NIVELES.last(), tres.last().color)
        val diez = tramosDePrecio((1..10).map { it * 100.0 })
        // Cinco niveles dorados (SISTEMA-V2 §5.3): el color solo ordena el precio, más claro = más caro.
        assertEquals(5, PaletaMapa.NIVELES.size)
        assertEquals(5, diez.size)
        assertEquals(5, diez.map { it.color }.distinct().size)
        assertEquals(PaletaMapa.NIVELES.toList(), diez.map { it.color })
        for (i in 1 until PaletaMapa.NIVELES.size) assertTrue(luminancia(PaletaMapa.NIVELES[i]) > luminancia(PaletaMapa.NIVELES[i - 1]))
        // Ordenados y sin huecos: cada precio cae en algun tramo y el tramo crece con el precio.
        var anterior = -1
        for (p in (1..10).map { it * 100.0 }) {
            val t = tramoDe(diez, p)
            assertTrue(t >= anterior)
            anterior = t
        }
        assertEquals(0, tramoDe(diez, 100.0))
        assertEquals(4, tramoDe(diez, 1000.0))
    }

    @Test
    fun `el texto de cada zona se lee con contraste de 4_5 a 1 sobre su relleno`() {
        for (color in PaletaMapa.NIVELES) {
            val relleno = mezclar(color, 0.86f, PaletaMapa.FONDO)
            val c = contraste(tintaSobre(relleno), relleno)
            assertTrue("relleno ${java.lang.Long.toHexString(relleno)} contraste $c", c >= 4.5)
        }
        assertTrue(contraste(tintaSobre(PaletaMapa.AGOTADA), PaletaMapa.AGOTADA) >= 4.5)
        assertTrue(contraste(tintaSobre(PaletaMapa.SIN_VENTA), PaletaMapa.SIN_VENTA) >= 4.5)
    }

    @Test
    fun `el contorno de cada color se separa del fondo al menos 3 a 1`() {
        for (color in PaletaMapa.NIVELES) {
            val borde = aclarar(color, 0.28f)
            assertTrue(contraste(borde, PaletaMapa.FONDO) >= 3.0)
        }
        // La zona elegida se distingue de todas: su contorno dorado claro es el color mas claro del mapa.
        assertTrue(contraste(PaletaMapa.ELEGIDA, PaletaMapa.FONDO) >= 12.0)
    }

    // ── Lector de pantalla ──

    @Test
    fun `el lector de pantalla dice zona, precio y cuantos quedan`() {
        val vip = construirZonas(mapa, listOf(oferta("platea-1", "VIP", 1800.0, 12))).zonas.first { it.seccion.slug == "platea-1" }
        assertEquals("Zona VIP, 1,800 pesos, 12 disponibles", textoAccesibleZona(vip))
        assertEquals("Zona VIP, 1,800 pesos, 12 disponibles, elegida", textoAccesibleZona(vip, elegida = true))
    }

    @Test
    fun `el texto accesible cubre agotada, sin venta y un solo lugar`() {
        assertEquals("Zona Palco 1, agotada", textoAccesibleZona(zona("palco-1")))
        val sin = construirZonas(mapa, emptyList()).zonas.first { it.seccion.slug == "pista" }
        assertEquals("Zona Pista general, sin boletos a la venta", textoAccesibleZona(sin))
        val uno = construirZonas(mapa, listOf(oferta("pista", "Zona Pista", 982.8, 1))).zonas.first { it.seccion.slug == "pista" }
        assertEquals("Zona Pista, 982.80 pesos, 1 disponible", textoAccesibleZona(uno))
    }

    @Test
    fun `la pastilla resume precio y lugares en una linea`() {
        assertTrue(resumenDePastilla(zona("platea-1")).contains("12 disponibles"))
        assertTrue(resumenDePastilla(zona("platea-1")).contains("1,800"))
        assertEquals("Agotada", resumenDePastilla(zona("palco-1")))
        assertEquals("Sin boletos a la venta", resumenDePastilla(construirZonas(mapa, emptyList()).zonas[0]))
    }

    @Test
    fun `los pesos se dicen como se hablan`() {
        assertEquals("1,800 pesos", pesosHablados(1800.0))
        assertEquals("982.80 pesos", pesosHablados(982.8))
        assertEquals("450 pesos", pesosHablados(450.0))
    }

    // ── ¿Qué tocó el dedo? ──

    private val densidad = 2f
    private val marco = 1000f
    private val camara = encuadre(mapa.limites, marco, marco)

    private fun pantallaX(x: Float) = mundoAPantallaX(camara, x, marco)
    private fun pantallaY(y: Float) = mundoAPantallaY(camara, y, marco)
    private val radio = ReglasCamara.TOQUE_MIN_DP / 2f * densidad

    @Test
    fun `tocar dentro de una zona la elige`() {
        val s = zona("platea-1").seccion
        val z = zonaEnPunto(zonas.zonas, camara, marco, marco, pantallaX(s.cx), pantallaY(s.cy), radio)
        assertSame(zona("platea-1"), z)
    }

    @Test
    fun `tocar la zona agotada la devuelve para decir que esta agotada, pero no es elegible`() {
        val s = zona("palco-1").seccion
        val z = zonaEnPunto(zonas.zonas, camara, marco, marco, pantallaX(s.cx), pantallaY(s.cy), radio)
        assertSame(zona("palco-1"), z)
        assertFalse(z!!.elegible)
    }

    @Test
    fun `tocar el vacio no elige nada`() {
        assertNull(zonaEnPunto(zonas.zonas, camara, marco, marco, 2f, 2f, radio))
    }

    private fun zonaChica(): ZonaMapa {
        val poligono = floatArrayOf(0f, 0f, 4f, 0f, 4f, 4f, 0f, 4f)
        val sec = SeccionMapa("chica", "chica", "Chica", null, 0, poligono, LimitesMapa(0f, 0f, 4f, 4f), 2f, 2f, null, null)
        return ZonaMapa(sec, oferta("chica", "Chica", 100.0, 5), "Chica", "Chica", 0, false, false, false, 0xFF224466, 0xFF88AACC, 0xFFFFFFFF)
    }

    @Test
    fun `una zona diminuta responde dentro de un circulo de 48 dp`() {
        val z = zonaChica()
        val c = Camara(2f, 2f, 2f) // la zona mide 8 px en pantalla
        val w = 400f
        // Centro de la zona en pantalla: (200, 200). Dedo a 30 px del borde (dentro de 48 px de radio).
        assertSame(z, zonaEnPunto(listOf(z), c, w, w, 200f + 4f + 30f, 200f, radio))
        // A 70 px del borde ya queda fuera del circulo.
        assertNull(zonaEnPunto(listOf(z), c, w, w, 200f + 4f + 70f, 200f, radio))
    }

    @Test
    fun `entre dos zonas gana la que tiene el dedo adentro y entre dos adentro la mas chica`() {
        val chica = zonaChica()
        val granPoligono = floatArrayOf(-20f, -20f, 24f, -20f, 24f, 24f, -20f, 24f)
        val sec = SeccionMapa("grande", "grande", "Grande", null, 0, granPoligono, LimitesMapa(-20f, -20f, 24f, 24f), 2f, 2f, null, null)
        val grande = ZonaMapa(sec, oferta("grande", "Grande", 100.0, 5), "Grande", "Grande", 0, false, false, false, 0xFF224466, 0xFF88AACC, 0xFFFFFFFF)
        val c = Camara(4f, 2f, 2f)
        assertSame(chica, zonaEnPunto(listOf(grande, chica), c, 400f, 400f, 200f, 200f, radio))
        // Fuera de la chica pero dentro de la grande: la grande.
        assertSame(grande, zonaEnPunto(listOf(grande, chica), c, 400f, 400f, 200f + 4f * 8f, 200f, radio))
    }

    @Test
    fun `el asiento mas cercano al dedo se elige dentro del radio`() {
        val platea = zona("platea-1")
        val c = Camara(2f, 144f, 338f)
        val w = 600f
        val a = platea.seccion.asientos!!
        val radioAsiento = radioDeToqueAsiento(22f * c.escala, densidad)
        // Justo encima del asiento A-1 (100, 300).
        val px = mundoAPantallaX(c, a.xs[0], w)
        val py = mundoAPantallaY(c, a.ys[0], w)
        val t = asientoEnPunto(zonas.zonas, c, w, w, px + 3f, py - 2f, radioAsiento)
        assertNotNull(t)
        assertEquals(0, t!!.indice)
        assertSame(platea, t.zona)
        // Lejos de todo asiento: nada.
        assertNull(asientoEnPunto(zonas.zonas, c, w, w, px - 200f, py - 200f, radioAsiento))
    }

    @Test
    fun `el radio de toque de un asiento se adapta a la separacion`() {
        // Asientos lejos: 24 dp. Juntos: 60 % de la separacion, nunca menos de 10 dp.
        assertEquals(24f * densidad, radioDeToqueAsiento(200f, densidad), 0.001f)
        assertEquals(0.6f * 30f, radioDeToqueAsiento(30f, 1f).coerceAtLeast(0f), 0.001f)
        assertEquals(10f * densidad, radioDeToqueAsiento(5f, densidad), 0.001f)
    }

    @Test
    fun `punto en poligono y distancia al contorno`() {
        val cuadro = floatArrayOf(0f, 0f, 10f, 0f, 10f, 10f, 0f, 10f)
        assertTrue(puntoEnPoligono(5f, 5f, cuadro))
        assertFalse(puntoEnPoligono(15f, 5f, cuadro))
        assertEquals(0f, distanciaAPoligono(5f, 5f, cuadro), 0.0001f)
        assertEquals(5f, distanciaAPoligono(15f, 5f, cuadro), 0.0001f)
    }
}
