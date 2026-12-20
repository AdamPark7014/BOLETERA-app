package mx.boletera.mobile.ui.admin

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** El póster del evento en las listas y la cabecera: relación, tamaño pedido y la etiqueta de fecha. */
class AdminPosterTest {
    @Test
    fun elPosterEsVerticalTresPorCuatro() {
        assertEquals(0.75f, RELACION_DEL_POSTER, 0.0001f)
        // 72 dp de ancho dan 96 dp de alto: una tarjeta de evento no crece más de lo que ya medía con foto.
        assertEquals(96f, 72f / RELACION_DEL_POSTER, 0.001f)
    }

    @Test
    fun laImagenSePideAlDobleDeLoQueSePintaSinPasarseNiQuedarCorta() {
        assertEquals(432, anchoPedidoDelPoster(216f))
        assertEquals(240, anchoPedidoDelPoster(60f))
        assertEquals(720, anchoPedidoDelPoster(2000f))
    }

    @Test
    fun laFechaDelPosterEsDiaYMesEnHoraDeMexico() {
        // 02:00 UTC del 14 son las 8:00 p. m. del 13 en México.
        assertEquals("13 DIC", etiquetaDeFechaDelPoster("2026-12-14T02:00:00.000Z"))
        assertEquals("1 ENE", etiquetaDeFechaDelPoster("2027-01-01T18:00:00.000Z"))
    }

    @Test
    fun sinFechaOConFechaRotaNoHayEtiqueta() {
        assertNull(etiquetaDeFechaDelPoster(null))
        assertNull(etiquetaDeFechaDelPoster(""))
        assertNull(etiquetaDeFechaDelPoster("no es una fecha"))
        assertTrue(etiquetaDeFechaDelPoster("2026-12-14T02:00:00.000Z")!!.length <= 6)
    }
}
