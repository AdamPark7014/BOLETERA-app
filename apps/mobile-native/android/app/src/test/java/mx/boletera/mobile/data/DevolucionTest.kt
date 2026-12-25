package mx.boletera.mobile.data

import mx.boletera.mobile.ui.v4.V4MisComprasLogica
import mx.boletera.mobile.ui.v4.V4Tono
import mx.boletera.mobile.ui.v4.v4TonoDeOrden
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** «Cancelada · dinero devuelto»: solo cuando el API manda `devolucion`; si no, la etiqueta de siempre. */
class DevolucionTest {

    private val delComprador = """{"publicId":"ORD-1","status":"CANCELLED","totalAmount":"500.00",
        "devolucion":{"monto":500,"moneda":"MXN","fecha":"2026-12-24T18:00:00.000Z"}}"""

    @Test
    fun elCompradorVeQueElDineroYaVolvioSinNombres() {
        val c = parseCompra(JSONObject(delComprador))!!
        assertEquals(Devolucion(500.0, "MXN", "2026-12-24T18:00:00.000Z", null), c.devolucion)
        val ahora = 1_798_200_000_000L
        val fila = V4MisComprasLogica.fila(c, ahora)
        assertEquals("Cancelada · dinero devuelto", fila.estado)
        assertEquals(V4Tono.Neutro, fila.tono)
        val frase = V4MisComprasLogica.fraseDeDevolucion(c, ahora)!!
        assertTrue(frase, frase.startsWith("Devueltos ") && frase.endsWith(" por el organizador."))
        assertTrue(frase, frase.contains("500") && frase.contains("24 dic"))
        assertTrue(fila.detalle, fila.detalle.contains(frase))
    }

    @Test
    fun sinDevolucionSeQuedaLaEtiquetaDeSiempre() {
        for (json in listOf(
            """{"publicId":"ORD-2","status":"CANCELLED","totalAmount":"500.00","devolucion":null}""",
            """{"publicId":"ORD-3","status":"CANCELLED","totalAmount":"500.00"}""",
        )) {
            val c = parseCompra(JSONObject(json))!!
            assertNull(c.devolucion)
            assertEquals("Cancelada", V4MisComprasLogica.fila(c, 1_798_200_000_000L).estado)
            assertNull(V4MisComprasLogica.fraseDeDevolucion(c, 1_798_200_000_000L))
        }
        assertEquals("Cancelada", etiquetaDeOrden("CANCELLED", null))
    }

    @Test
    fun elPersonalVeQuienLaCerro() {
        val devolucion = """"devolucion":{"monto":1250.5,"moneda":"MXN","fecha":"2026-12-24T18:00:00.000Z","por":"caja@prueba.test"}"""
        val lista = parsePaginaOrdenes("""{"data":[{"id":"a","publicId":"ORD-1","status":"CANCELLED",$devolucion}]}""")
        val detalle = parseOrdenDetalle("""{"id":"a","publicId":"ORD-1","status":"CANCELLED",$devolucion}""")
        for (d in listOf(lista.ordenes.single().devolucion, detalle.devolucion)) {
            assertEquals("caja@prueba.test", d!!.por)
            assertEquals(1250.5, d.monto, 0.001)
        }
        assertEquals("Cancelada · dinero devuelto", etiquetaDeOrden("CANCELLED", detalle.devolucion))
        // Neutro, como la web: no es una cancelación cualquiera en rojo.
        assertEquals(V4Tono.Neutro, v4TonoDeOrden("CANCELLED", devuelta = true))
        assertEquals(V4Tono.Error, v4TonoDeOrden("CANCELLED"))
        assertEquals(
            "Devueltos $1,250.50 el 24/12 por caja@prueba.test.",
            fraseDevolucionDelPersonal("$1,250.50", "24/12", "caja@prueba.test"),
        )
        assertEquals("Devueltos $1.00 el 24/12.", fraseDevolucionDelPersonal("$1.00", "24/12", null))
    }
}
