package mx.boletera.mobile.ui.comprador

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LicenciasTest {
    @Test
    fun unePorParrafoYAcortaLasRayas() {
        val crudo = "Copyright 2020 The Archivo\nProject Authors\n\n----------------------------------------\nSIL OPEN FONT LICENSE\n----------------------------------------\n\nPREAMBLE\nThe goals of the\nOpen Font License\n"
        val r = reflujoDeLicencia(crudo)
        assertTrue(r.startsWith("Copyright 2020 The Archivo Project Authors\n\n"))
        assertTrue(r.contains("PREAMBLE The goals of the Open Font License"))
        assertFalse(r.contains("----------------"))
    }

    @Test
    fun respetaLosParrafosConSangria() {
        val crudo = "Permission is hereby granted:\n  (1) uno\n  (2) dos"
        assertEquals(crudo, reflujoDeLicencia(crudo))
    }

    @Test
    fun aceptaFinDeLineaDeWindows() {
        assertEquals("a b\n\nc", reflujoDeLicencia("a\r\nb\r\n\r\nc"))
    }
}
