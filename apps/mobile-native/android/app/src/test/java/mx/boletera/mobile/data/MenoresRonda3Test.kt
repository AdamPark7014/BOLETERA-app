package mx.boletera.mobile.data

import mx.boletera.mobile.ui.taquilla.nombreLegibleDeCaja
import mx.boletera.mobile.ui.taquilla.tituloDeCaja
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Menores baratos de la ronda 3 del capataz. */
class MenoresRonda3Test {

    @Test
    fun `una variacion absurda se dice mas de 999 y no un numero de seis cifras`() {
        assertEquals("▲ más de 999 %", FormatoEquipo.variacion(606153.0))
        assertEquals("▼ más de 999 %", FormatoEquipo.variacion(-5000.0))
        assertEquals("▲ 25 %", FormatoEquipo.variacion(25.0))
        assertEquals("▼ 50 %", FormatoEquipo.variacion(-50.0))
        assertNull(FormatoEquipo.variacion(null))
    }

    @Test
    fun `el codigo de la caja se lee como caja y un nombre propio se respeta`() {
        assertEquals("Caja 1", nombreLegibleDeCaja("TAQ-01"))
        assertEquals("Caja 12", nombreLegibleDeCaja("TAQ-12"))
        assertEquals("Puerta norte", nombreLegibleDeCaja("Puerta norte"))
        assertEquals("Caja", nombreLegibleDeCaja(null))
        assertEquals("Caja", nombreLegibleDeCaja("  "))
        assertEquals("Caja 1 · Turno de Ana", tituloDeCaja("TAQ-01", "Ana López", true))
    }
}
