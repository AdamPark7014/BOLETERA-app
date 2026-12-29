package mx.boletera.mobile.ui.v4

import org.junit.Assert.assertEquals
import org.junit.Test

class V4RenglonesTest {
    @Test
    fun `la hora baja con su dia y el recinto va aparte`() {
        assertEquals(listOf("Mar 29 dic · 05:24", "Arena Ciudad"), v4GruposDeRenglon("Mar 29 dic · 05:24 · Arena Ciudad"))
        assertEquals(listOf("Gala en el Foro", "Lun 18 ene · 20:00"), v4GruposDeRenglon("Gala en el Foro · Lun 18 ene · 20:00"))
        assertEquals(listOf("Vie 12 feb", "Arena Ciudad"), v4GruposDeRenglon("Vie 12 feb · Arena Ciudad"))
        assertEquals(listOf("Arena Ciudad", "Ciudad de México"), v4GruposDeRenglon("Arena Ciudad\u00A0· Ciudad de México"))
        assertEquals(listOf("20:00"), v4GruposDeRenglon("20:00"))
        assertEquals(emptyList<String>(), v4GruposDeRenglon(""))
    }

    @Test
    fun `el correo se parte antes de la arroba y el codigo despues del guion`() {
        assertEquals("ana\u2060.\u2060perez\u200B@\u2060correo\u2060.\u2060com", "ana.perez@correo.com".v4CorreoAlPintar())
        assertEquals("CI-\u200BGENERAL-\u200B009", "CI-GENERAL-009".v4CodigoAlPintar())
    }
}
