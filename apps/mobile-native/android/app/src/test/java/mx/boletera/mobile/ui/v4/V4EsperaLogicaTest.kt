package mx.boletera.mobile.ui.v4

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class V4EsperaLogicaTest {

    @Test
    fun elAnilloSeVaciaEnUnaHoraYNuncaSale() {
        assertEquals(1f, V4EsperaLogica.fraccion(3600), 0f)
        assertEquals(0.5f, V4EsperaLogica.fraccion(1800), 0f)
        assertEquals(0f, V4EsperaLogica.fraccion(0), 0f)
        assertEquals(1f, V4EsperaLogica.fraccion(99_999), 0f)
        assertEquals(0f, V4EsperaLogica.fraccion(-5), 0f)
        assertEquals(0f, V4EsperaLogica.fraccion(null), 0f)
    }

    @Test
    fun conMenosDeDosMinutosPasaARojo() {
        assertFalse(V4EsperaLogica.enRojo(120))
        assertTrue(V4EsperaLogica.enRojo(119))
        assertTrue(V4EsperaLogica.enRojo(0))
        assertFalse(V4EsperaLogica.enRojo(null))
    }

    @Test
    fun laLineaDeBoletosDiceCuantosYAQuePrecio() {
        assertEquals("1 boleto · Precio original \$502.20", V4EsperaLogica.lineaDeBoletos(1, "\$502.20"))
        assertEquals("2 boletos · Al precio original del evento", V4EsperaLogica.lineaDeBoletos(2, null))
        assertEquals("1 boleto · Al precio original del evento", V4EsperaLogica.lineaDeBoletos(0, null))
    }
}
