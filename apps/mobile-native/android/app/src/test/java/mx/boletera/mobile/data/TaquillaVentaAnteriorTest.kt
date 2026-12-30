package mx.boletera.mobile.data

import android.app.Application
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class TaquillaVentaAnteriorTest {
    private class EnMemoria(var claves: Set<String> = emptySet()) : AlmacenDeAnteriores {
        override fun leer() = claves
        override fun escribir(claves: Set<String>) {
            this.claves = claves
        }
    }

    private fun conflicto(code: String, status: Int = 409) =
        ApiException(status, "La venta anterior sí quedó.", body = """{"code":"$code","clientSaleId":"v1"}""")

    @Test
    fun laQueNoContestoSobreviveACerrarLaAppHastaQueSeAclara() {
        val disco = EnMemoria()
        VentasSinRespuesta(disco).enviar("v1")
        val despues = VentasSinRespuesta(disco)
        assertEquals(listOf("v1"), despues.menos("v2"))
        assertEquals("la de esta venta no se pregunta", emptyList<String>(), despues.menos("v1"))
        despues.aclarar(listOf("v1"))
        assertEquals(emptySet<String>(), disco.claves)
    }

    @Test
    fun laDichaSeOlvidaAlCerrarElCobroYNoAntes() {
        val ventas = VentasSinRespuesta(EnMemoria(setOf("v1", "v2")))
        ventas.decir("v1")
        assertEquals(setOf("v1", "v2"), ventas.menos(null).toSet())
        assertEquals(setOf("v1"), ventas.olvidarDichas())
        assertEquals(listOf("v2"), ventas.menos(null))
        assertEquals(emptySet<String>(), ventas.olvidarDichas())
    }

    @Test
    fun soloSeOlvidaLaQueYaTieneRespuesta() {
        assertEquals("v1", ventaAnteriorDe(conflicto("VENTA_ANTERIOR_REGISTRADA"))?.clave)
        assertEquals("v1", ventaAnteriorDe(conflicto("VENTA_ANTERIOR_POR_DEVOLVER"))?.clave)
        assertTrue(ventaAnteriorDe(conflicto("VENTA_ANTERIOR_REGISTRADA"))!!.aviso.endsWith(CIERRA_ESTE_COBRO))
        assertNull(ventaAnteriorDe(conflicto("VENTA_ANTERIOR_EN_PROCESO"))!!.clave)
        assertNull(ventaAnteriorDe(conflicto("ORDER_PENDING")))
        assertNull(ventaAnteriorDe(conflicto("VENTA_ANTERIOR_REGISTRADA", 500)))
    }

    @Test
    fun viajanEnElCobroYEnElEnsayoSoloSiHay() {
        val venta = PosVenta(eventId = "e1", offerId = "z1", cantidad = 1, metodo = MetodoPago.EFECTIVO, tipos = emptyMap())
        fun datos(claves: List<String>) =
            EnsayoDeCobro.cuerpo("t1", "s1", "c1", venta, listOf("h1"), ventasSinRespuesta = claves).getJSONObject("checkoutData")
        assertEquals("v1", datos(listOf("v1")).getJSONArray("ventasSinRespuesta").getString(0))
        assertFalse(datos(emptyList()).has("ventasSinRespuesta"))
        val cobro = cuerpoDeCobro("t1", "s1", "c1", venta, "v2", 500.0, 0.0, ventasSinRespuesta = listOf("v1"))
        assertEquals(1, cobro.getJSONObject("checkoutData").getJSONArray("ventasSinRespuesta").length())
    }
}
