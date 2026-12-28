package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FavoritosDeModulosTest {
    private val todos = listOf("clientes", "recintos", "equipo", "cuentas", "pagos")

    @Test fun `sin elegir van los primeros`() =
        assertEquals(todos.take(4), FavoritosDeModulos.elegidos(null, todos))

    @Test fun `quitar todos no regresa los de omision`() =
        assertEquals(emptyList<String>(), FavoritosDeModulos.elegidos(emptyList(), todos))

    @Test fun `lo que el rol ya no puede abrir no sale`() =
        assertEquals(listOf("pagos", "equipo"), FavoritosDeModulos.elegidos(listOf("pagos", "marca", "pagos", "equipo"), todos))

    @Test fun `alternar respeta el tope`() {
        val cuatro = todos.take(4)
        assertEquals(cuatro, FavoritosDeModulos.alternar("pagos", cuatro))
        assertEquals(listOf("clientes", "recintos", "cuentas"), FavoritosDeModulos.alternar("equipo", cuatro))
        assertEquals(listOf("equipo", "pagos"), FavoritosDeModulos.alternar("pagos", listOf("equipo")))
    }

    @Test fun `busca sin acentos ni mayusculas`() {
        assertTrue(FavoritosDeModulos.coincide("Facturación", " FACTURACION "))
        assertTrue(FavoritosDeModulos.coincide("Comisiones e IVA", "iva"))
        assertFalse(FavoritosDeModulos.coincide("Pagos", "caja"))
    }
}
