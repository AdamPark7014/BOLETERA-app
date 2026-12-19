package mx.boletera.mobile.ui.taquilla

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ronda 6 del capataz en la taquilla: Corte a letra 2.0 (TQ-A4-18). */
class TaquillaRonda6Test {
    @Test fun conLetra20UnaEtiquetaLargaConImporteGrandeSube() {
        assertTrue(filaMontoNumericaApilada("Ventas con tarjeta", "\$10,714.80", 2.0f))
        assertTrue(filaMontoNumericaApilada("Efectivo que debe haber en caja", "\$10,714.80", 1.5f))
    }

    @Test fun conEtiquetaCortaOImporteChicoSeQuedaEnSuFila() {
        assertFalse(filaMontoNumericaApilada("Ventas", "12", 2.0f))
        assertFalse(filaMontoNumericaApilada("Retiros", "−\$500.00", 2.0f))
    }

    @Test fun conLetraNormalNuncaSeApila() {
        assertFalse(filaMontoNumericaApilada("Efectivo que debe haber en caja", "\$10,714.80", 1.0f))
        assertFalse(filaMontoNumericaApilada("Ventas con tarjeta", "\$10,714.80", 1.3f))
    }
}
