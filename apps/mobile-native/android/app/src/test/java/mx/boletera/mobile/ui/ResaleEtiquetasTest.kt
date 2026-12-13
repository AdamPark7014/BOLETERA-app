package mx.boletera.mobile.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class ResaleEtiquetasTest {

    @Test
    fun anuncioEnEspanol() {
        assertEquals("Publicado", etiquetaAnuncio("ACTIVE"))
        assertEquals("Vendido", etiquetaAnuncio("sold"))
        assertEquals("Cancelado", etiquetaAnuncio("CANCELLED"))
        assertEquals("Publicado", etiquetaAnuncio(null))
        assertEquals("Raro", etiquetaAnuncio("RARO"))
    }

    @Test
    fun pagoNuncaMuestraElEstadoCrudoDelAnuncio() {
        // Caso real: anuncio recién publicado, sin payout → antes decía «Pago: ACTIVE».
        assertEquals("Aún sin comprador: no hay depósito", etiquetaPagoVenta(null, "ACTIVE"))
        assertEquals("Aún sin comprador: no hay depósito", etiquetaPagoVenta("", "ACTIVE"))
        assertEquals("Depositado", etiquetaPagoVenta("PAID", "SOLD"))
        assertEquals("Depósito en proceso", etiquetaPagoVenta("PENDING", "SOLD"))
        assertEquals("Depósito en proceso", etiquetaPagoVenta(null, "SOLD"))
        assertEquals("Sin depósito", etiquetaPagoVenta(null, "EXPIRED"))
    }
}
