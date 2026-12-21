package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class Caida3DTest {
    @Test
    fun sinWebGLNoOfreceReintentar() {
        val a = avisoDeCaida3D("sin-webgl")
        assertFalse(a.puedeReintentar)
        assertTrue(a.detalle.contains("plano"))
    }

    @Test
    fun lentitudYFallosSiOfrecenReintentar() {
        for (c in listOf("tiempo", "sin-puente", "carga-lenta", "proceso-perdido", "contexto-perdido", "render", "datos", "json", "algo-nuevo", null)) {
            assertTrue("reintentar con $c", avisoDeCaida3D(c).puedeReintentar)
        }
    }

    @Test
    fun todosLosAvisosDicenQueElPlanoSigueDisponible() {
        for (c in listOf("sin-webgl", "tiempo", "proceso-perdido", "render", null)) {
            val a = avisoDeCaida3D(c)
            assertTrue("plano en $c", a.detalle.contains("plano"))
            assertTrue(a.titulo.isNotBlank())
            // Nada técnico para la persona.
            assertFalse(a.detalle.contains("WebView", ignoreCase = true))
            assertFalse(a.detalle.contains("WebGL", ignoreCase = true))
        }
    }

    @Test
    fun elTopeDeCargaSoloCuentaConLaEscenaCargandoYVisible() {
        assertFalse(cargaDel3DSeAlargo(SEGUNDOS_MAXIMOS_DE_CARGA_3D - 1L, cargando = true, pausado = false))
        assertTrue(cargaDel3DSeAlargo(SEGUNDOS_MAXIMOS_DE_CARGA_3D.toLong(), cargando = true, pausado = false))
        // Ya dibujó: no hay nada que cortar.
        assertFalse(cargaDel3DSeAlargo(60, cargando = false, pausado = false))
        // Pausado (fuera de pantalla): el WebView no avanza, no es culpa del 3D.
        assertFalse(cargaDel3DSeAlargo(60, cargando = true, pausado = true))
        assertEquals(12, SEGUNDOS_MAXIMOS_DE_CARGA_3D)
    }
}
