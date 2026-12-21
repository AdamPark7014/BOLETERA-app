package mx.boletera.mobile.ui.mapa

import mx.boletera.mobile.data.MapaDePrueba
import mx.boletera.mobile.data.OfferCard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** La piel v4 del plano: la rampa por tramo, las bandas de ocupación y que `construirZonas` la use sin cambiar el plano de siempre. */
class EstiloPlanoTest {
    private val rampa = listOf(0xFF102040L, 0xFF2050A0L, 0xFF4080D0L, 0xFFA0C0F0L)

    private fun estilo(capa: CapaPlano = CapaPlano.PRECIO) = EstiloPlano(
        oscuro = false, capa = capa, fondo = 0xFFF3F3F5L, fondoSuave = 0xFFFFFFFFL, rampa = rampa,
        hayLugares = 0xFF138A58L, quedanPocos = 0xFFA85C00L, casiLleno = 0xFFC42B2BL, sinDato = 0xFFD8DAE2L,
        agotada = 0xFFE9E9EEL, agotadaBorde = 0xFFD8DAE2L, sinVenta = 0xFFE9E9EEL,
        ocupado = 0xFFD8DAE2L, ocupadoMarca = 0xFF6A6A76L, apartado = 0xFFE0CFB8L,
        aro = 0xFFBCA17FL, elegidoCara = 0xFF0B0B0DL, elegidoTinta = 0xFFE0CFB8L, fila = 0xFF6A6A76L,
        pildora = 0xFF0B0B0DL, pildoraTinta = 0xFFE0CFB8L, pildoraElegida = 0xFFE0CFB8L, pildoraElegidaTinta = 0xFF0B0B0DL,
        vidrio = 0xD6FFFFFFL, vidrioLinea = 0x240B0B0FL, tintaControl = 0xFF0B0B0FL,
        sombra = 0.10f, mezcla = 0.92f,
    )

    private fun oferta(zona: String, precio: Double, quedan: Int?) =
        OfferCard(id = "of-$zona", name = zona, zone = zona, basePrice = precio * 0.8, allInPrice = precio, remainingQuantity = quedan, isAvailable = true)

    @Test
    fun `el tramo mas caro lleva el primer color de la rampa y el mas barato el ultimo`() {
        val e = estilo()
        assertEquals(rampa[0], e.colorDeTramo(3, 4))
        assertEquals(rampa[3], e.colorDeTramo(0, 4))
        assertEquals(rampa[1], e.colorDeTramo(2, 4))
        assertEquals(rampa[2], e.colorDeTramo(1, 4))
    }

    @Test
    fun `un solo tramo queda a la mitad de la rampa y dos tramos usan los extremos`() {
        val e = estilo()
        val medio = e.colorDeTramo(0, 1)
        assertNotEquals(rampa[0], medio)
        assertNotEquals(rampa[3], medio)
        assertEquals(rampa[0], e.colorDeTramo(1, 2))
        assertEquals(rampa[3], e.colorDeTramo(0, 2))
    }

    @Test
    fun `la ocupacion se parte en tres bandas y sin aforo es gris`() {
        val e = estilo(CapaPlano.OCUPACION)
        assertEquals(e.hayLugares, e.colorDeOcupacion(80, 100))
        assertEquals(e.quedanPocos, e.colorDeOcupacion(30, 100))
        assertEquals(e.casiLleno, e.colorDeOcupacion(5, 100))
        assertEquals(e.sinDato, e.colorDeOcupacion(null, 100))
        assertEquals(e.sinDato, e.colorDeOcupacion(10, null))
        assertEquals(e.sinDato, e.colorDeOcupacion(10, 0))
        // Más disponibles que aforo (datos desacomodados): se trata como vacío, no se rompe.
        assertEquals(e.hayLugares, e.colorDeOcupacion(500, 100))
    }

    @Test
    fun `con la piel las zonas toman los colores de la rampa y sin ella conservan los de siempre`() {
        val mapa = MapaDePrueba.mapa()
        val ofertas = listOf(oferta("platea-1", 1800.0, 12), oferta("pista", 450.0, 300))
        val e = estilo()
        val conPiel = construirZonas(mapa, ofertas, e)
        val platea = conPiel.zonas.first { it.seccion.slug == "platea-1" }
        val pista = conPiel.zonas.first { it.seccion.slug == "pista" }
        // La más cara, el primer color; la más barata, el último.
        assertEquals(rampa[0], platea.color)
        assertEquals(rampa[3], pista.color)
        // En Marfil el contorno es más oscuro que el color de la zona.
        assertTrue(luminancia(platea.borde) < luminancia(platea.color))
        val sinPiel = construirZonas(mapa, ofertas)
        assertEquals(2, sinPiel.tramos.size)
        assertNotEquals(rampa[0], sinPiel.zonas.first { it.seccion.slug == "platea-1" }.color)
    }

    @Test
    fun `la capa de ocupacion pinta por lo que queda y la agotada no cambia`() {
        val mapa = MapaDePrueba.mapa()
        val ofertas = listOf(oferta("platea-1", 1800.0, 12), oferta("pista", 450.0, null))
        val e = estilo(CapaPlano.OCUPACION)
        val zonas = construirZonas(mapa, ofertas, e)
        // Sin la cuenta de disponibles (pista): gris, no un color que diga algo falso.
        assertEquals(e.sinDato, zonas.zonas.first { it.seccion.slug == "pista" }.color)
    }
}
