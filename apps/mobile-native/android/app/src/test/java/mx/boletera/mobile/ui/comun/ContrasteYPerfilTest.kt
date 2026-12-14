package mx.boletera.mobile.ui.comun

import androidx.compose.ui.graphics.Color
import mx.boletera.mobile.ui.Pieles
import mx.boletera.mobile.ui.cifrasApiladas
import mx.boletera.mobile.ui.comprador.contrasteRelativo
import mx.boletera.mobile.ui.perfilEnDosColumnas
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Un solo rojo destructivo legible en todas las pieles y las reglas del Perfil (capataz r3: PU-G6, TQ-G7, P3-G5). */
class ContrasteYPerfilTest {

    @Test
    fun elRojoDeLaPuertaSobreSuTarjetaNoLlegabaYAhoraSi() {
        val rojoPuerta = Color(0xFFB91C1C)
        val tarjeta = Color(0xFF151C24)
        assertTrue(contrasteRelativo(rojoPuerta, tarjeta) < 4.5) // 2.65:1, el defecto original
        assertTrue(contrasteRelativo(peligroLegible(rojoPuerta, tarjeta), tarjeta) >= 4.5)
    }

    @Test
    fun unRojoQueYaLlegaNoSeToca() {
        val taquilla = Color(0xFFFF8A80)
        val fondo = Color(0xFF221D16)
        assertEquals(taquilla, peligroLegible(taquilla, fondo))
    }

    @Test
    fun sobreFondoClaroSeOscurece() {
        val rojoClaro = Color(0xFFFF6B6B)
        val blanco = Color(0xFFFFFFFF)
        assertTrue(contrasteRelativo(peligroLegible(rojoClaro, blanco), blanco) >= 4.5)
    }

    @Test
    fun enLasCincoPielesElDestructivoPasaDeCuatroPuntoCinco() {
        listOf(Pieles.Comprador, Pieles.Admin, Pieles.AdminOscuro, Pieles.Promotor, Pieles.Taquilla, Pieles.Puerta).forEach { p ->
            listOf(p.superficie, p.fondo).forEach { fondo ->
                val c = contrasteRelativo(peligroLegible(p.peligro, fondo), fondo)
                assertTrue("contraste $c", c >= 4.5)
            }
        }
    }

    // ── Perfil ──

    @Test
    fun elPerfilVaEnDosColumnasSoloConElTelefonoAcostado() {
        assertTrue(perfilEnDosColumnas(844, 390))
        assertTrue(perfilEnDosColumnas(1180, 820))
        assertFalse(perfilEnDosColumnas(390, 844))
        assertFalse(perfilEnDosColumnas(820, 1180))
        assertFalse(perfilEnDosColumnas(540, 400)) // muy angosto
    }

    @Test
    fun lasCifrasSeApilanConLetraGrandeOValorLargo() {
        assertFalse(cifrasApiladas(1.0f, listOf("16", "8", "0")))
        assertTrue(cifrasApiladas(1.3f, listOf("16", "8", "0")))
        assertTrue(cifrasApiladas(2.0f, listOf("10,933", "5", "1")))
        assertTrue(cifrasApiladas(1.0f, listOf("1,234,567", "5", "1")))
    }
}
