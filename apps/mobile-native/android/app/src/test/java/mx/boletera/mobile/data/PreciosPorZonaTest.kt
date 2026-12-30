package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Un precio por zona del plano al crear un evento: de dónde salen las zonas, qué precio se conserva y qué falta. */
class PreciosPorZonaTest {
    private val ahora = "2027-01-01T10:00"
    private val recintos = listOf(
        RecintoOpcion("v1", "Foro", "CDMX", 100, "America/Mexico_City", 4, "PUBLISHED"),
        RecintoOpcion("v2", "Arena", "MTY", 500, "America/Mexico_City", 0, null),
    )
    private val plano = PlanoParaPrecios(
        "v1",
        listOf(
            SeccionDelPlano("vip", "VIP", 40),
            SeccionDelPlano("g-104", "Gradería · 104", 100),
            SeccionDelPlano("g-105", "Gradería · 105", 120),
            SeccionDelPlano("balcon", "Balcón", 60),
        ),
    )

    private fun borrador(vararg zonas: ZonaDeBorrador) =
        BorradorDeEvento(titulo = "Concierto", inicio = "2027-03-14T20:00", recintoId = "v1", zonas = zonas.toList())

    private fun enElPlano() = conZonasDelPlano(borrador(ZonaDeBorrador("General", 0.0, null)), plano)

    @Test fun `el plano se lee de la vista corta`() {
        val raw = """{"venue":{},"layout":{"summary":{"sections":[
            {"slug":"vip","name":"VIP","capacity":40},{"name":"Pista","capacity":300},{"slug":"x","name":""}]}}}"""
        assertEquals(
            listOf(SeccionDelPlano("vip", "VIP", 40), SeccionDelPlano("", "Pista", 300)),
            parsePlanoParaPrecios(raw, "v1").secciones,
        )
    }

    @Test fun `las zonas del plano entran sin precio y con sus lugares`() {
        val b = enElPlano()
        assertTrue(b.preciosPorPlano)
        assertEquals(320, b.cupoTotal)
        assertTrue(b.zonas.all { it.precio == 0.0 })
        assertEquals(b, conZonasDelPlano(b, plano))
    }

    @Test fun `conserva el precio leido por nombre y dice el que no es de ninguna zona`() {
        val b = conZonasDelPlano(borrador(ZonaDeBorrador("vip", 1800.0, null), ZonaDeBorrador("balcon", 400.0, 9), ZonaDeBorrador("Oro", 900.0, null)), plano)
        assertEquals(listOf(1800.0, 0.0, 0.0, 400.0), b.zonas.map { it.precio })
        assertTrue(b.notaDePrecios.contains("Oro"))
    }

    @Test fun `un solo precio general vale para todo el plano`() {
        val b = conZonasDelPlano(borrador(ZonaDeBorrador("General", 650.0, null)), plano)
        assertTrue(b.zonas.all { it.precio == 650.0 })
        assertEquals("", b.notaDePrecios)
    }

    @Test fun `un recinto sin plano vuelve a la zona escrita a mano`() {
        val b = conZonasDelPlano(enElPlano().copy(recintoId = "v2"), null)
        assertFalse(b.preciosPorPlano)
        assertEquals("General", b.zonas.single().nombre)
        val aMano = borrador(ZonaDeBorrador("VIP", 5.0, 5))
        assertEquals(aMano, conZonasDelPlano(aMano, null))
    }

    @Test fun `una gira conserva sus zonas y en el plano no se mezclan recintos`() {
        val otra = FuncionDeBorrador("2027-03-20T20:00", "", "Arena", "MTY", "v2")
        val gira = borrador(ZonaDeBorrador("VIP", 5.0, 5)).copy(funciones = listOf(otra))
        assertEquals(gira, conZonasDelPlano(gira, plano))
        val b = ponerEnLasQueFaltan(enElPlano(), 100.0).copy(funciones = listOf(otra))
        assertEquals(CampoDelBorrador.FUNCIONES, revisarBorrador(b, recintos, ahora, LecturaDelPlano.LISTO).single().campo)
    }

    @Test fun `una graderia es un solo campo hasta que se separa`() {
        val b = enElPlano()
        val g = gruposDePrecio(b.zonas, separadas = false)
        assertEquals(listOf("VIP", "Gradería (2 secciones)", "Balcón"), g.map { it.etiqueta })
        assertEquals(220, g[1].lugares)
        assertEquals(4, gruposDePrecio(b.zonas, separadas = true).size)
        assertTrue(sePuedenSeparar(b.zonas, false))
        val distintos = ponerPrecio(b, listOf(1), 300.0)
        assertEquals(4, gruposDePrecio(distintos.zonas, separadas = false).size)
    }

    @Test fun `el precio escrito se copia a las que faltan`() {
        val b = ponerPrecio(enElPlano(), listOf(0), 1200.0)
        assertEquals(1200.0, precioParaLasDemas(gruposDePrecio(b.zonas, false))!!, 0.0)
        val lleno = ponerEnLasQueFaltan(b, 1200.0)
        assertTrue(lleno.zonas.all { it.precio == 1200.0 })
        assertNull(precioParaLasDemas(gruposDePrecio(lleno.zonas, false)))
    }

    @Test fun `falta un precio por campo y con todos se puede crear aunque el plano pase el aforo escrito`() {
        val b = enElPlano()
        val f = revisarBorrador(b, recintos, ahora, LecturaDelPlano.LISTO)
        assertEquals(listOf(0, 1, 3), f.map { it.indice })
        assertTrue(revisarBorrador(ponerEnLasQueFaltan(b, 500.0), recintos, ahora, LecturaDelPlano.LISTO).isEmpty())
        assertEquals(1, revisarBorrador(b, recintos, ahora, LecturaDelPlano.LEYENDO).size)
        assertEquals(1, revisarBorrador(b, recintos, ahora, LecturaDelPlano.FALLO).size)
    }

    @Test fun `la seccion viaja al servidor y sobrevive a girar el telefono`() {
        val b = ponerEnLasQueFaltan(enElPlano(), 500.0)
        val json = cuerpoParaCrear(b)
        assertEquals("vip", json.getJSONArray("zones").getJSONObject(0).getString("zone"))
        assertEquals(b.zonas, parseBorrador(json.toString()).zonas)
        assertFalse(cuerpoParaCrear(borrador(ZonaDeBorrador("VIP", 5.0, 5))).getJSONArray("zones").getJSONObject(0).has("zone"))
    }
}
