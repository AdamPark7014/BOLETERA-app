package mx.boletera.mobile.ui.mapa

import mx.boletera.mobile.data.EstadoAsiento
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Asientos elegidos en el mapa: quitar, poner, tope por compra y cambio de zona. */
class SeleccionAsientosTest {

    private fun asiento(n: Int, fila: String = "A", oferta: String = "of-1", palco: Int = 0) =
        AsientoElegido("s-$fila-$n", oferta, "Platea 1", fila, n.toString(), palco, n * 22f, 0f)

    @Test
    fun `tocar un asiento libre lo agrega y tocarlo otra vez lo quita`() {
        val a = asiento(1)
        val r1 = alternarAsiento(emptyList(), a, 8) as ResultadoAlternar.Cambio
        assertEquals(listOf(a), r1.lista)
        val r2 = alternarAsiento(r1.lista, a, 8) as ResultadoAlternar.Cambio
        assertTrue(r2.lista.isEmpty())
    }

    @Test
    fun `no deja pasar del maximo por compra, pero si deja quitar`() {
        val ocho = (1..8).map { asiento(it) }
        val lleno = alternarAsiento(ocho, asiento(9), 8)
        assertEquals(ResultadoAlternar.Lleno(8), lleno)
        val quita = alternarAsiento(ocho, ocho[3], 8) as ResultadoAlternar.Cambio
        assertEquals(7, quita.lista.size)
    }

    @Test
    fun `un asiento de otra zona empieza una seleccion nueva en esa zona`() {
        val actuales = listOf(asiento(1), asiento(2))
        val otra = asiento(5, oferta = "of-2")
        val r = alternarAsiento(actuales, otra, 8) as ResultadoAlternar.Cambio
        assertEquals(listOf(otra), r.lista)
        assertTrue(r.cambioDeZona)
    }

    @Test
    fun `al cambiar de zona desde la lista solo quedan los asientos de la zona elegida`() {
        val mezcla = listOf(asiento(1), asiento(2, oferta = "of-2"))
        assertEquals(listOf(mezcla[0]), asientosDeZona(mezcla, "of-1"))
        assertTrue(asientosDeZona(mezcla, "of-9").isEmpty())
        assertTrue(asientosDeZona(mezcla, null).isEmpty())
    }

    @Test
    fun `los numeros seguidos se juntan en tramos`() {
        assertEquals("1–3, 5", compactarNumeros(listOf("1", "2", "3", "5")))
        assertEquals("1, 2", compactarNumeros(listOf("2", "1")))
        assertEquals("4", compactarNumeros(listOf("4")))
        assertEquals("7–9, 12, 14–16", compactarNumeros(listOf("14", "7", "8", "9", "12", "15", "16")))
        assertEquals("", compactarNumeros(emptyList()))
        // Si alguno no es numero, se dejan tal cual.
        assertEquals("1, B", compactarNumeros(listOf("1", "B")))
    }

    @Test
    fun `el resumen de la barra de compra dice fila y numeros completos`() {
        val lista = listOf(asiento(1), asiento(2), asiento(3), asiento(5), asiento(7, fila = "B"))
        assertEquals("Fila A: 1–3, 5 · Fila B: 7", resumenDeAsientos(lista))
        assertEquals("", resumenDeAsientos(emptyList()))
    }

    @Test
    fun `los palcos se nombran en el resumen`() {
        val lista = listOf(asiento(1, fila = "P", palco = 2), asiento(2, fila = "P", palco = 2))
        assertEquals("Palco 2, fila P: 1, 2", resumenDeAsientos(lista))
    }

    @Test
    fun `cada asiento se lee como fila y numero`() {
        assertEquals("Fila A · Asiento 12", asiento(12).descripcion)
        assertEquals("Palco 3 · Fila P · Asiento 1", asiento(1, fila = "P", palco = 3).descripcion)
    }

    @Test
    fun `la pastilla dice el estado del asiento con palabras, no solo con color`() {
        assertEquals("Elegido", textoDeEstadoAsiento(EstadoAsiento.DISPONIBLE, elegido = true))
        assertEquals("Libre", textoDeEstadoAsiento(EstadoAsiento.DISPONIBLE, elegido = false))
        assertEquals("Ocupado", textoDeEstadoAsiento(EstadoAsiento.VENDIDO, elegido = false))
        assertEquals("Apartado por otra persona", textoDeEstadoAsiento(EstadoAsiento.APARTADO, elegido = false))
        assertEquals("Verificando…", textoDeEstadoAsiento(null, elegido = false))
    }
}
