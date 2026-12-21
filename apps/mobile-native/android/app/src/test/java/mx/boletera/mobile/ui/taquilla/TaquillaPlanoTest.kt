package mx.boletera.mobile.ui.taquilla

import androidx.compose.ui.graphics.luminance
import mx.boletera.mobile.data.PosFuncion
import mx.boletera.mobile.data.PosOferta
import mx.boletera.mobile.data.milisDeIso
import mx.boletera.mobile.ui.BtMapa
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Rediseño de la taquilla (20-12-2026): lo puro de la cabecera, las zonas planas y la línea de la función. */
class TaquillaPlanoTest {

    // 20 dic 2026, 14:00 en México (UTC-6)
    private val ahora = milisDeIso("2026-12-20T20:00:00Z")!!

    private fun zona(id: String, precio: Double) = PosOferta(id, "Zona $id", precio, libres = 10, disponible = true)

    @Test
    fun laBarritaDeCadaZonaSaleDelPrecioYSubeConEl() {
        val todas = listOf(zona("a", 500.0), zona("b", 1200.0), zona("c", 2500.0), zona("d", 3490.0), zona("e", 500.0))
        val colores = todas.map { colorDeBarra(todas, it) }
        assertEquals(BtMapa.Nivel1, colores[0])
        assertEquals(BtMapa.Nivel5, colores[3])
        // Mismo precio, mismo tono.
        assertEquals(colores[0], colores[4])
        // De la más barata a la más cara, cada tono es más claro (rampa del mapa).
        val porPrecio = todas.sortedBy { it.precio }.distinct().map { colorDeBarra(todas, it).luminance() }
        assertEquals(porPrecio.sorted(), porPrecio)
    }

    @Test
    fun conUnSoloPrecioLaBarritaEsElTonoMedio() {
        val todas = listOf(zona("a", 800.0), zona("b", 800.0))
        assertEquals(BtMapa.Nivel3, colorDeBarra(todas, todas[0]))
        assertEquals(BtMapa.Nivel3, colorDeBarra(listOf(todas[0]), todas[0]))
    }

    @Test
    fun laCabeceraDiceLaCajaYDesdeCuandoEstaAbierta() {
        assertEquals("Caja 1 · abierta desde las 11:22 a. m.", subtituloDeCaja("TAQ-01", "2026-12-20T17:22:00Z", true, ahora))
        val deAyer = subtituloDeCaja("TAQ-01", "2026-12-19T17:22:00Z", true, ahora)
        assertTrue(deAyer, deAyer.startsWith("Caja 1 · abierta desde ") && !deAyer.contains("desde las") && deAyer.contains("11:22"))
        // Sin hora del servidor no se inventa una.
        assertEquals("Caja 1 · turno abierto", subtituloDeCaja("TAQ-01", null, true, ahora))
        // Un nombre propio de caja se respeta; sin turno solo la caja.
        assertEquals("Puerta norte · turno abierto", subtituloDeCaja("Puerta norte", null, true, ahora))
        assertEquals("Caja 1", subtituloDeCaja("TAQ-01", "2026-12-20T17:22:00Z", false, ahora))
    }

    @Test
    fun laFuncionDiceHoyYLaHoraSiEsDeHoyYLaFechaSiNo() {
        fun f(inicio: String?, recinto: String?) = PosFuncion("f", "Clásico Regio", inicio, recinto, emptyList(), emptyList())
        // La función empieza a las 8:00 p. m. de hoy (02:00Z del 21): aún no empieza.
        val noche = detalleDeFuncion(f("2026-12-21T02:00:00Z", "Arena"))
        assertTrue(noche, noche.startsWith("Hoy") || noche.startsWith("En curso") || noche.contains("20 dic"))
        assertTrue(noche, noche.endsWith("Arena"))
        assertEquals("", detalleDeFuncion(f(null, null)))
        assertEquals("Arena", detalleDeFuncion(f(null, "Arena")))
        assertEquals("", detalleDeFuncion(f(null, "  ")))
    }
}
