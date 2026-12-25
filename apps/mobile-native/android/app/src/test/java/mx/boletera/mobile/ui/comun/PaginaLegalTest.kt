package mx.boletera.mobile.ui.comun

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PaginaLegalTest {
    private val base = "https://boletos.ejemplo.mx"

    @Test
    fun `abre terminos y privacidad de la tienda`() {
        assertEquals("Términos de uso", PaginaLegal.titulo("$base/terminos", "$base/"))
        assertEquals("Aviso de privacidad", PaginaLegal.titulo("$base/privacidad/#arco", base))
    }

    @Test
    fun `lo demas no se abre`() {
        listOf(
            "$base/", "$base/cuenta", "$base/terminos/otra", "http://boletos.ejemplo.mx/terminos", "$base:8443/terminos",
            "https://otro.mx/terminos", "https://boletos.ejemplo.mx@otro.mx/terminos", "https://x@boletos.ejemplo.mx/terminos",
            "javascript:alert(1)", "", null,
        ).forEach { assertNull(it, PaginaLegal.titulo(it, base)) }
    }
}
