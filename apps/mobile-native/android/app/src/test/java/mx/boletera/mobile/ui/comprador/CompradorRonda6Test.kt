package mx.boletera.mobile.ui.comprador

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ronda 6 del capataz en el comprador: «Transferir» nunca se parte y la forma es más angosta en tableta. */
class CompradorRonda6Test {
    @Test fun transferirNoSeParteEnUnaColumnaDeTeléfonoAcostado() {
        // 844 × 390 con dos paneles: la columna del boleto mide ~400 dp. Con letra normal caben los tres en un renglón.
        assertEquals(1, Adaptable.renglonesDeAcciones(1.0f, 400f))
        // Con ~300 dp dos renglones; nunca un botón de menos de lo que ocupa su palabra.
        assertEquals(2, Adaptable.renglonesDeAcciones(1.0f, 300f))
    }

    @Test fun cadaBotonTieneAnchoParaSuPalabraConLetraGrande() {
        for ((letra, ancho) in listOf(1.0f to 330f, 1.15f to 360f, 1.3f to 420f)) {
            val renglones = Adaptable.renglonesDeAcciones(letra, ancho)
            val porBoton = when (renglones) { 1 -> (ancho - 20f) / 3f; 2 -> (ancho - 10f) / 2f; else -> ancho }
            assertTrue("$letra a $ancho dp: $porBoton dp por botón", porBoton >= 40f + 62f * letra)
        }
    }

    @Test fun laFormaEnTabletaEsMasAngostaQueEnTelefono() {
        assertTrue(Adaptable.AnchoFormaTableta < Adaptable.AnchoForma)
        assertEquals(520f, Adaptable.AnchoFormaTableta.value, 0.001f)
    }
}
