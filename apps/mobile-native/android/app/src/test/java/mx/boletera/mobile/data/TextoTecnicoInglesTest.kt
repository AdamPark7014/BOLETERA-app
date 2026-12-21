package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Lo que el servidor manda en inglés («Tenant not found.») nunca llega a Inicio, Buscar ni Boletos. */
class TextoTecnicoInglesTest {
    @Test
    fun lasFrasesEnInglesDelServidorSonTecnicas() {
        for (t in listOf("Tenant not found.", "Tenant not found", "Invalid or expired holds", "User not found", "Request failed", "Token expired", "Rate limit exceeded")) {
            assertTrue("técnico: $t", esTextoTecnico(t))
        }
    }

    @Test
    fun unaFraseEnEspanolNuncaSeTomaPorTecnica() {
        for (t in listOf(
            "Los lugares ya no están disponibles.",
            "Tu sesión venció. Vuelve a entrar.",
            "Sin señal. Revisa tu conexión e inténtalo de nuevo.",
            "No encontramos ese evento.",
            "El evento fue cancelado por el organizador.",
            "Error al cargar la cartelera",
            "Hay mucha demanda. Espera un momento e inténtalo de nuevo.",
        )) {
            assertFalse("español: $t", esTextoTecnico(t))
        }
    }

    @Test
    fun elDetalleDeUnErrorNuncaEnseñaIngles() {
        assertEquals("Inténtalo de nuevo en un momento.", detalleDeError("Tenant not found."))
        assertEquals("Inténtalo de nuevo en un momento.", detalleDeError("Internal Server Error"))
        assertEquals("Inténtalo de nuevo en un momento.", detalleDeError(null))
        assertEquals("Inténtalo de nuevo en un momento.", detalleDeError("""[{"field":"q"}]"""))
        assertEquals("No hay conexión.", detalleDeError("No hay conexión"))
        assertEquals("Sin señal. Revisa tu conexión.", detalleDeError("Sin señal. Revisa tu conexión."))
        assertEquals("Prueba otra vez.", detalleDeError("Tenant not found", porOmision = "Prueba otra vez."))
    }

    @Test
    fun elDetalleDeInicioConBoletosGuardadosNoRepiteNiMezclaIngles() {
        val d = detalleDeError("Tenant not found.") + " Tus boletos guardados siguen funcionando."
        assertEquals("Inténtalo de nuevo en un momento. Tus boletos guardados siguen funcionando.", d)
        assertFalse(d.contains("Tenant"))
    }
}
