package mx.boletera.mobile.ui.mapa

import mx.boletera.mobile.data.MapaDePrueba
import mx.boletera.mobile.data.OfferCard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ronda 7 (Android), mapa: los asientos a la vista que lee el lector de pantalla (A6-MAPA-02). */
class MapaRonda7Test {

    private fun oferta(zona: String, nombre: String, precio: Double, quedan: Int?) =
        OfferCard(id = "of-$zona", name = nombre, zone = zona, basePrice = precio * 0.8, allInPrice = precio, remainingQuantity = quedan, isAvailable = true)

    private val zonas = construirZonas(
        MapaDePrueba.mapa(),
        listOf(oferta("platea-1", "Platea 1", 1800.0, 12), oferta("palco-1", "Palco 1", 3200.0, 0), oferta("pista", "Pista general", 450.0, 300)),
    ).zonas

    @Test
    fun `sin zonas no hay asientos que leer`() {
        assertTrue(asientosALaVista(emptyList(), Camara(1f, 0f, 0f), 400f, 300f).isEmpty())
    }

    @Test
    fun `solo entran los asientos del cuadro y nunca mas del tope`() {
        val a = zonas.first { it.seccion.slug == "platea-1" }.seccion.asientos!!
        // Una cámara acercada a un asiento: el cuadro de 600 px muestra solo los vecinos.
        val cam = Camara(2f, a.xs[0], a.ys[0])
        val vistos = asientosALaVista(zonas, cam, 600f, 600f, tope = 3)
        assertTrue(vistos.size <= 3)
        assertTrue(vistos.isNotEmpty())
        vistos.forEach { v ->
            assertTrue(v.x in 0f..600f)
            assertTrue(v.y in 0f..600f)
        }
        // Mucho más lejos que el cuadro: ninguno.
        val lejos = Camara(2f, a.xs[0] + 100_000f, a.ys[0] + 100_000f)
        assertTrue(asientosALaVista(zonas, lejos, 600f, 600f).isEmpty())
    }

    @Test
    fun `el primero es el mas cercano al centro del cuadro`() {
        val a = zonas.first { it.seccion.slug == "platea-1" }.seccion.asientos!!
        val cam = Camara(2f, a.xs[0], a.ys[0])
        val vistos = asientosALaVista(zonas, cam, 600f, 600f, tope = 10)
        assertEquals(a.ids[0], vistos.first().zona.seccion.asientos!!.ids[vistos.first().indice])
        val dist = vistos.map { (it.x - 300f) * (it.x - 300f) + (it.y - 300f) * (it.y - 300f) }
        assertEquals(dist.sorted(), dist)
    }
}
