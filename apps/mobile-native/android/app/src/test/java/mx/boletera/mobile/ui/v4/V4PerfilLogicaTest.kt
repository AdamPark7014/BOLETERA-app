package mx.boletera.mobile.ui.v4

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class V4PerfilLogicaTest {

    @Test
    fun losCartelesSonLosPrimerosConImagenHastaCuatro() {
        assertEquals(listOf(1, 2, 4, 5), V4PerfilLogica.indicesDeCarteles(listOf(false, true, true, false, true, true, true, true)))
        assertEquals(listOf(0), V4PerfilLogica.indicesDeCarteles(listOf(true, false)))
        assertEquals(emptyList<Int>(), V4PerfilLogica.indicesDeCarteles(emptyList()))
        assertEquals(emptyList<Int>(), V4PerfilLogica.indicesDeCarteles(listOf(false, false)))
    }

    @Test
    fun laCabeceraSoloPideBarrasClarasMientrasSigueBajoLaBarraDeEstado() {
        assertTrue(V4PerfilLogica.cabeceraALaVista(bajoDeLaCabeceraPx = 900f, umbralPx = 160f))
        assertFalse(V4PerfilLogica.cabeceraALaVista(bajoDeLaCabeceraPx = 160f, umbralPx = 160f))
        assertFalse(V4PerfilLogica.cabeceraALaVista(bajoDeLaCabeceraPx = -40f, umbralPx = 160f))
    }

    @Test
    fun elSubtituloDeGuardados() {
        assertEquals("Los eventos que te interesan", V4PerfilLogica.subtituloDeGuardados(null))
        assertEquals("Los eventos que te interesan", V4PerfilLogica.subtituloDeGuardados(0))
        assertEquals("1 evento con corazón", V4PerfilLogica.subtituloDeGuardados(1))
        assertEquals("3 eventos con corazón", V4PerfilLogica.subtituloDeGuardados(3))
    }

    @Test
    fun elSubtituloDeVentas() {
        assertEquals("Boletos que pusiste a la venta", V4PerfilLogica.subtituloDeVentas(0))
        assertEquals("1 anuncio activo", V4PerfilLogica.subtituloDeVentas(1))
        assertEquals("2 anuncios activos", V4PerfilLogica.subtituloDeVentas(2))
    }

    @Test
    fun elSubtituloDeRecordatorios() {
        assertEquals("Un día y dos horas antes de tus eventos", V4PerfilLogica.subtituloDeRecordatorios(true))
        assertEquals("Apagados", V4PerfilLogica.subtituloDeRecordatorios(false))
    }

    @Test
    fun elCelularSeEnsenaConLada() {
        assertEquals("+52 222 555 0148", V4PerfilLogica.celular("2225550148"))
        assertEquals("+52 222 555 0148", V4PerfilLogica.celular("+52 (222) 555-0148"))
        assertEquals("12345", V4PerfilLogica.celular(" 12345 "))
        assertNull(V4PerfilLogica.celular(null))
        assertNull(V4PerfilLogica.celular("   "))
    }
}
