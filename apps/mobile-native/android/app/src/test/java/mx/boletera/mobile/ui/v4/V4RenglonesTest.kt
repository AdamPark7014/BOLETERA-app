package mx.boletera.mobile.ui.v4

import org.junit.Assert.assertEquals
import org.junit.Test

class V4RenglonesTest {
    @Test
    fun `la hora baja con su dia y el recinto va aparte`() {
        assertEquals(listOf("Mar 29 dic · 05:24", "Arena Ciudad"), v4GruposDeRenglon("Mar 29 dic · 05:24 · Arena Ciudad"))
        assertEquals(listOf("Gala en el Foro", "Lun 18 ene · 20:00"), v4GruposDeRenglon("Gala en el Foro · Lun 18 ene · 20:00"))
        assertEquals(listOf("Vie 12 feb", "Arena Ciudad"), v4GruposDeRenglon("Vie 12 feb · Arena Ciudad"))
        assertEquals(listOf("20:00"), v4GruposDeRenglon("20:00"))
        assertEquals(emptyList<String>(), v4GruposDeRenglon(""))
    }
}
