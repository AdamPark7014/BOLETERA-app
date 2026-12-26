package mx.boletera.mobile.ui.v4

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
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
    fun laReventaDiceCuantosAnunciosSiguenActivos() {
        assertNull(V4PerfilLogica.anuncios(0))
        assertEquals("1 publicado", V4PerfilLogica.anuncios(1))
        assertEquals("2 publicados", V4PerfilLogica.anuncios(2))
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
