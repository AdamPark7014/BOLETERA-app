package mx.boletera.mobile.ui.taquilla

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SonidoYMontoTest {

    @Test
    fun elMontoTecleadoLlevaComasDeMillar() {
        assertEquals("$0", montoTecleado(""))
        assertEquals("$500", montoTecleado("500"))
        assertEquals("$1,000", montoTecleado("1000"))
        assertEquals("$1,234,567.5", montoTecleado("1234567.5"))
    }

    @Test
    fun cadaTonoTieneSuForma_yElRechazoEsMasLargoYGrave() {
        val pase = trozosDe(Tono.PASE).filter { it.hz > 0 }
        val rechazo = trozosDe(Tono.RECHAZO).filter { it.hz > 0 }
        assertTrue("el pase es agudo", pase.all { it.hz > 1000 })
        assertTrue("el rechazo es grave y áspero", rechazo.all { it.hz < 300 && it.cuadrada })
        assertTrue(trozosDe(Tono.RECHAZO).sumOf { it.ms } > trozosDe(Tono.PASE).sumOf { it.ms })
        Tono.entries.forEach { assertTrue(trozosDe(it).isNotEmpty()) }
    }

    @Test
    fun lasMuestrasTienenLaDuracionPedida_ySinTronido() {
        val muestras = generarMuestras(listOf(TrozoDeTono(1000, 100)), hzMuestreo = 8000)
        assertEquals(800, muestras.size)
        // Entra y sale con rampa: la primera y la última muestra casi en cero.
        assertTrue(kotlin.math.abs(muestras.first().toInt()) < 2000)
        assertTrue(kotlin.math.abs(muestras.last().toInt()) < 2000)
        assertTrue("suena de verdad", muestras.any { kotlin.math.abs(it.toInt()) > 5000 })
    }

    @Test
    fun elSilencioSonMuestrasEnCero() {
        val m = generarMuestras(listOf(TrozoDeTono(0, 50)), hzMuestreo = 8000)
        assertEquals(400, m.size)
        assertTrue(m.all { it.toInt() == 0 })
    }
}
