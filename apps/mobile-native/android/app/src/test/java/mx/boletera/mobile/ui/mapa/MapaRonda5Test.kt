package mx.boletera.mobile.ui.mapa

import mx.boletera.mobile.data.MapaDePrueba
import mx.boletera.mobile.data.OfferCard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ronda 5 del mapa: la leyenda trae nombres, la tarjeta lista los asientos elegidos y la lupa acerca antes de elegir. */
class MapaRonda5Test {
    private fun oferta(zona: String, nombre: String, precio: Double, quedan: Int?) =
        OfferCard(id = "of-$zona", name = nombre, zone = zona, basePrice = precio * 0.8, allInPrice = precio, remainingQuantity = quedan, isAvailable = true)

    private val zonas = construirZonas(
        MapaDePrueba.mapa(),
        listOf(oferta("platea-1", "Platea 1", 1800.0, 12), oferta("palco-1", "Palco 1", 3200.0, 4), oferta("pista", "Pista general", 450.0, 300)),
    )

    @Test
    fun `la leyenda da un texto de nombres por cada tramo de precio`() {
        val nombres = nombresDeTramos(zonas)
        assertEquals(zonas.tramos.size, nombres.size)
        // Todos los tramos con zonas a la venta traen al menos un nombre; ninguno queda con solo el color.
        assertTrue(nombres.all { it.isNotBlank() })
    }

    private fun asiento(fila: String, n: String, palco: Int = 0) =
        AsientoElegido("id-$fila-$n", "of-x", "Platea", fila, n, palco, 0f, 0f)

    @Test
    fun `los asientos elegidos se nombran como lista`() {
        val lista = listaDeAsientos(listOf(asiento("K", "10"), asiento("K", "8"), asiento("K", "9")))
        assertEquals("Fila K · 8, 9, 10", lista)
    }

    @Test
    fun `con varias filas cada una lleva sus numeros y un palco se dice`() {
        assertEquals("Fila K · 8, 9 · Fila L · 3", listaDeAsientos(listOf(asiento("K", "8"), asiento("K", "9"), asiento("L", "3"))))
        assertEquals("Palco 2 · Fila P · 1", listaDeAsientos(listOf(asiento("P", "1", palco = 2))))
        assertEquals("", listaDeAsientos(emptyList()))
    }

    @Test
    fun `un toque sobre asientos de menos de 36 dp acerca y desde 36 dp elige`() {
        val d = 2.625f
        assertTrue(debeAcercarAntesDeElegir(22f * d, d))
        assertTrue(!debeAcercarAntesDeElegir(36f * d, d))
        assertTrue(ReglasCamara.ASIENTO_COMODO_DP >= 36f)
    }

    // Paridad con iOS 2845c6e (MAPA-R5-02): en una tableta grande los asientos del recinto completo ya miden más de 40 dp,
    // el destino de «Elegir asientos» salía igual al encuadre y el mapa no se movía.
    @Test
    fun `elegir asientos acerca al menos 1_6 veces el recinto completo`() {
        val d = 2f
        val encuadre = 1f
        // Paso de 60 px en el mapa: a la escala del encuadre ya son 60 px = 30 dp; el paso cómodo (40 dp) pide 1.33×.
        val chico = escalaParaElegirAsientos(pasoAsiento = 60f, densidad = d, escalaEncuadre = encuadre)
        assertEquals(1.6f, chico, 0.0001f)
        // Con asientos de 150 px el paso cómodo pediría 0.53×: acerca igual 1.6× y no se queda quieto.
        val grande = escalaParaElegirAsientos(pasoAsiento = 150f, densidad = d, escalaEncuadre = encuadre)
        assertEquals(1.6f, grande, 0.0001f)
        // Con asientos diminutos manda el paso cómodo.
        val diminuto = escalaParaElegirAsientos(pasoAsiento = 10f, densidad = d, escalaEncuadre = encuadre)
        assertEquals(40f * d / 10f, diminuto, 0.0001f)
    }
}
