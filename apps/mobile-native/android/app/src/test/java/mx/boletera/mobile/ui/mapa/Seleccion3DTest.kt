package mx.boletera.mobile.ui.mapa

import mx.boletera.mobile.data.MapaDePrueba
import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.data.parseOfferCard
import mx.boletera.mobile.ui.comprador.lineasDesglose
import mx.boletera.mobile.ui.comprador.precio
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** El visor 3D y la compra: qué se queda cuando tocan un asiento en la escena y qué se le corrige. */
class Seleccion3DTest {

    private fun oferta(zona: String, nombre: String, precio: Double, quedan: Int?) =
        OfferCard(id = "of-$zona", name = nombre, zone = zona, basePrice = precio * 0.8, allInPrice = precio, remainingQuantity = quedan, isAvailable = true)

    private val ofertas = listOf(
        oferta("platea-1", "Platea 1", 1800.0, 12),
        oferta("palco-1", "Palco 1", 3200.0, 0),
        oferta("pista", "Pista general", 450.0, 300),
    )
    private val zonas = construirZonas(MapaDePrueba.mapa(), ofertas)

    private fun toque(
        elegidos: List<AsientoElegido>,
        id: String,
        oferta: String? = "of-platea-1",
        seleccionado: Boolean = true,
        maximo: Int = 4,
    ) = resolverToque3D(zonas, elegidos, maximo, id, oferta, seleccionado)

    private fun elegir(vararg ids: String): List<AsientoElegido> {
        var lista = emptyList<AsientoElegido>()
        for (id in ids) lista = (toque(lista, id) as Toque3D.Cambio).lista
        return lista
    }

    @Test
    fun `tocar un asiento libre lo agrega con su fila y su numero`() {
        val r = toque(emptyList(), "p1-A-3") as Toque3D.Cambio
        assertEquals(listOf("p1-A-3"), r.lista.map { it.id })
        assertEquals("A", r.lista[0].fila)
        assertEquals("3", r.lista[0].numero)
        assertEquals("of-platea-1", r.lista[0].ofertaId)
        assertEquals("platea-1", r.zona.seccion.slug)
    }

    @Test
    fun `tocarlo otra vez lo quita`() {
        val antes = elegir("p1-A-3", "p1-A-4")
        val r = toque(antes, "p1-A-3", seleccionado = false) as Toque3D.Cambio
        assertEquals(listOf("p1-A-4"), r.lista.map { it.id })
    }

    @Test
    fun `pasado el maximo se rechaza con su aviso y se devuelven los que si estaban`() {
        val antes = elegir("p1-A-1", "p1-A-2")
        val r = toque(antes, "p1-A-3", maximo = 2) as Toque3D.Rechazo
        assertEquals("Máximo 2 asientos por compra.", r.mensaje)
        assertEquals(listOf("p1-A-1", "p1-A-2"), r.ids)
    }

    @Test
    fun `un asiento de otra zona empieza una seleccion nueva en esa zona`() {
        val antes = elegir("p1-A-1", "p1-A-2")
        // La zona de pista no tiene asientos; el palco está agotado: se elige otra platea con una oferta distinta.
        val otras = construirZonas(MapaDePrueba.mapa(), ofertas.map { if (it.zone == "palco-1") it.copy(remainingQuantity = 5) else it })
        val r = resolverToque3D(otras, antes, 4, "pa-P-2", "of-palco-1", true) as Toque3D.Cambio
        assertEquals(listOf("pa-P-2"), r.lista.map { it.id })
        assertEquals("of-palco-1", r.lista[0].ofertaId)
        assertEquals(1, r.lista[0].palco)
    }

    @Test
    fun `una zona agotada no se elige y se dice`() {
        val r = toque(emptyList(), "pa-P-2", oferta = "of-palco-1") as Toque3D.Rechazo
        assertEquals("Esa zona ya no tiene lugares.", r.mensaje)
        assertTrue(r.ids.isEmpty())
    }

    @Test
    fun `una zona sin oferta no esta a la venta`() {
        val sinOferta = construirZonas(MapaDePrueba.mapa(), ofertas.filter { it.zone != "platea-1" })
        val r = resolverToque3D(sinOferta, emptyList(), 4, "p1-A-1", "of-platea-1", true) as Toque3D.Rechazo
        assertEquals("Esa zona no está a la venta.", r.mensaje)
    }

    @Test
    fun `un asiento que el mapa no conoce se ignora sin aviso`() {
        val r = toque(elegir("p1-A-1"), "no-existe") as Toque3D.Rechazo
        assertNull(r.mensaje)
        assertEquals(listOf("p1-A-1"), r.ids)
    }

    @Test
    fun `si la escena dice la zona equivocada el asiento se busca en todo el mapa`() {
        val r = toque(emptyList(), "p1-B-2", oferta = "of-pista") as Toque3D.Cambio
        assertEquals("of-platea-1", r.lista[0].ofertaId)
        val sinZona = toque(emptyList(), "p1-B-2", oferta = null) as Toque3D.Cambio
        assertEquals(listOf("p1-B-2"), sinZona.lista.map { it.id })
    }

    @Test
    fun `si la compra ya lo tenia como lo pide la escena no hay nada que cambiar`() {
        val antes = elegir("p1-A-1")
        val r = toque(antes, "p1-A-1", seleccionado = true) as Toque3D.Rechazo
        assertNull(r.mensaje)
        assertEquals(listOf("p1-A-1"), r.ids)
        val quitar = toque(antes, "p1-A-2", seleccionado = false) as Toque3D.Rechazo
        assertNull(quitar.mensaje)
    }

    @Test
    fun `la zona de piso se encuentra por seccion, por oferta o por clave`() {
        assertEquals("pista", zonaDePiso3D(zonas, "sec-pista")?.seccion?.slug)
        assertEquals("pista", zonaDePiso3D(zonas, "of-pista")?.seccion?.slug)
        assertEquals("pista", zonaDePiso3D(zonas, "pista")?.seccion?.slug)
        assertNull(zonaDePiso3D(zonas, "nada"))
    }

    @Test
    fun `las zonas del visor llevan el color del plano y 0 lugares si estan agotadas`() {
        val z = zonasDeVisor3D(ofertas, zonas)
        assertEquals(3, z.size)
        val platea = z.first { it.id == "of-platea-1" }
        assertEquals("platea-1", platea.zona)
        assertEquals(1800.0, platea.precio, 0.001)
        assertEquals(12, platea.disponibles)
        assertTrue(Regex("#[0-9A-F]{6}").matches(platea.color!!))
        val pista = z.first { it.id == "of-pista" }
        assertTrue(pista.color != platea.color)
        // Agotada: sin color de tramo (no se pinta como a la venta) y sin lugares.
        val palco = z.first { it.id == "of-palco-1" }
        assertEquals(0, palco.disponibles)
        assertNull(palco.color)
    }

    @Test
    fun `la escena dice el mismo precio con cargos e IVA que el resumen de la compra`() {
        val conDesglose = parseOfferCard(
            JSONObject(
                """{"id":"of-platea-1","name":"Platea 1","zone":"platea-1","basePrice":"950.00","allInPrice":1212.2,
                    "priceBreakdown":{"base":950,"fees":95,"taxes":167.2,"total":1212.2}}""",
            ),
        )
        val sinDesglose = parseOfferCard(
            JSONObject("""{"id":"of-pista","name":"Pista","zone":"pista","basePrice":400,"allInPrice":498.8}"""),
        )

        val escena = zonasDeVisor3D(listOf(conDesglose, sinDesglose), null)

        assertEquals(lineasDesglose(conDesglose, 1).last().second, precio(escena[0].precio))
        assertEquals(lineasDesglose(sinDesglose, 1).last().second, precio(escena[1].precio))
    }

    @Test
    fun `sin mapa de zonas las ofertas pasan sin color`() {
        val z = zonasDeVisor3D(ofertas, null)
        assertTrue(z.all { it.color == null })
        assertEquals(3, z.size)
    }
}
