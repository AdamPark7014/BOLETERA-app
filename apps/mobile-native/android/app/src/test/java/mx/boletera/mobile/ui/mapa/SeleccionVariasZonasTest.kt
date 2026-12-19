package mx.boletera.mobile.ui.mapa

import org.junit.Assert.assertEquals
import org.junit.Test

/** Paridad con iOS r7: UNA tarjeta nombra todos los asientos elegidos, aunque sean de varias zonas y filas. */
class SeleccionVariasZonasTest {
    private fun asiento(id: String, oferta: String, fila: String, numero: String) =
        AsientoElegido(id, oferta, "Zona", fila, numero, palco = 0, x = 0f, y = 0f)

    @Test fun variasZonasYFilasVanEnUnaSolaLista() {
        val elegidos = listOf(
            asiento("1", "of-a", "K", "8"),
            asiento("2", "of-a", "K", "10"),
            asiento("3", "of-a", "K", "9"),
            asiento("4", "of-b", "C", "3"),
        )
        assertEquals("Fila K · 8, 9, 10 · Fila C · 3", listaDeAsientos(elegidos))
    }

    @Test fun conUnSoloAsientoNoHayListaVacia() {
        assertEquals("Fila K · 8", listaDeAsientos(listOf(asiento("1", "of-a", "K", "8"))))
        assertEquals("", listaDeAsientos(emptyList()))
    }
}
