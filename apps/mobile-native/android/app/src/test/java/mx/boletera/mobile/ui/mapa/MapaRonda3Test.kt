package mx.boletera.mobile.ui.mapa

import mx.boletera.mobile.data.MapaDePrueba
import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.ui.comprador.textoDisponibles
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Capataz de la ronda 3 (M-03, M-07, B-02): rótulos que caben, nombres de negocio y disponibles en cada fila. */
class MapaRonda3Test {

    private fun oferta(id: String, zona: String, nombre: String, precio: Double, quedan: Int?) =
        OfferCard(id = id, name = nombre, zone = zona, basePrice = precio * 0.8, allInPrice = precio, remainingQuantity = quedan, isAvailable = true)

    // ── M-03: un rótulo solo se pone si cabe entero dentro de su zona ──

    @Test
    fun `un rotulo que cruza la frontera de la figura no cabe`() {
        // Cuadrado de 0 a 100.
        val dentro: (Float, Float) -> Boolean = { x, y -> x in 0f..100f && y in 0f..100f }
        assertTrue(rectanguloDentro(50f, 50f, 60f, 20f, dentro))
        assertFalse(rectanguloDentro(50f, 50f, 120f, 20f, dentro))
        assertFalse(rectanguloDentro(95f, 50f, 30f, 10f, dentro))
    }

    @Test
    fun `con tolerancia uno el rotulo solo entra si cabe completo`() {
        val v = VarianteLetrero(listOf("Platea 103"), ancho = 80f, alto = 20f)
        val c = CandidatoLetrero("a", 100f, 100f, 1f, cajaAncho = 75f, cajaAlto = 40f, variantes = listOf(v))
        assertTrue(colocarLetreros(listOf(c), 300f, 300f, tolerancia = 1.0f).isEmpty())
        assertEquals(1, colocarLetreros(listOf(c), 300f, 300f, tolerancia = 1.1f).size)
    }

    // ── B-02 y M-07: nombres de negocio y disponibles en cada fila ──

    @Test
    fun `la hoja usa el nombre de negocio y no repite la visibilidad limitada`() {
        val mapa = MapaDePrueba.mapa()
        val zonas = construirZonas(mapa, listOf(oferta("of-p", "platea-1", "Nivel 300 · 301 · Visibilidad limitada", 982.8, 20)))
        val z = zonas.zonas.first { it.seccion.slug == "platea-1" }
        assertEquals("Nivel 300 · Sección 301", nombreDeNegocio(z))
        val t = textoDeHoja(z, EstadoPastilla(zonas.zonas.indexOf(z)), MapaUi(), emptyList())
        assertEquals("Nivel 300 · Sección 301", t.titulo)
        assertEquals("Visibilidad limitada", t.linea3)
        assertTrue(t.linea2.contains("20 disponibles"))
    }

    @Test
    fun `una zona sin detalle se llama por su nivel`() {
        val mapa = MapaDePrueba.mapa()
        val zonas = construirZonas(mapa, listOf(oferta("of-pista", "pista", "Pista General", 450.0, 300)))
        assertEquals("Pista General", nombreDeNegocio(zonas.zonas.first { it.seccion.slug == "pista" }))
    }

    @Test
    fun `cada fila dice cuantos quedan`() {
        assertEquals("96 disponibles", textoDisponibles(oferta("a", "z", "Zona", 100.0, 96)))
        assertEquals("1 disponible", textoDisponibles(oferta("a", "z", "Zona", 100.0, 1)))
        assertEquals("1,200 disponibles", textoDisponibles(oferta("a", "z", "Zona", 100.0, 1200)))
        assertNull(textoDisponibles(oferta("a", "z", "Zona", 100.0, null)))
        assertNull(textoDisponibles(oferta("a", "z", "Zona", 100.0, 0).copy(isAvailable = false)))
    }
}
