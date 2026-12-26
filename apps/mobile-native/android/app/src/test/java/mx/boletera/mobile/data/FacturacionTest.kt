package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Facturación: formas de `billing.controller.ts` (los `Decimal` llegan como texto) y las mismas reglas que prueba iPhone. */
class FacturacionTest {

    private fun factura(id: String = "f1", estado: String = "STAMPED", folio: Int = 148, sinValidez: Boolean = false, tipo: String = "I", orden: String? = "o1") =
        JSONObject()
            .put("id", id).put("serie", "A").put("folio", folio).put("tipo", tipo).put("status", estado)
            .put("receptorRfc", "CAN010101AB1").put("receptorNombre", "Comercializadora Angelópolis").put("receptorUsoCfdi", "G03")
            .put("subtotal", "2308.97").put("iva", "369.43").put("total", "2678.40").put("uuid", "u-1")
            .put("orderId", orden ?: JSONObject.NULL).put("stampedAt", "2026-12-24T18:00:00.000Z").put("errorMessage", JSONObject.NULL)
            .put("pacRaw", JSONObject().put("withoutFiscalValidity", sinValidez))

    @Test
    fun `solo entra quien el API deja facturar`() {
        assertTrue(puedeVerFacturacion("ADMIN"))
        assertTrue(puedeVerFacturacion("PROMOTER"))
        assertTrue(puedeVerFacturacion("FINANCE"))
        assertFalse(puedeFacturar("FINANCE"))
        assertFalse(puedeVerFacturacion("TAQUILLA"))
        assertFalse(puedeVerFacturacion(null))
    }

    @Test
    fun `sin datos fiscales no hay perfil`() {
        assertNull(parsePerfilFiscal("null"))
        assertNull(parsePerfilFiscal(""))
    }

    @Test
    fun `la clave del proveedor solo dice si existe`() {
        val p = parsePerfilFiscal(
            """{"id":"p","rfc":"EJE010101AB1","legalName":"Promotora de Ejemplo","regimenFiscal":"601","codigoPostal":"72190","serie":"A",
            "nextFolio":149,"pacMode":"production","pacProvider":null,"pacApiKey":"no-se-ensena"}""",
        )!!
        assertTrue(p.conClave)
        assertTrue(p.real)
        assertEquals("", p.proveedor)
        assertFalse(p.toString().contains("no-se-ensena"))
        assertEquals("", datosParaEditar(p).claveNueva)
    }

    @Test
    fun `el comprobante lee importes en texto`() {
        val c = parseComprobantes(JSONArray().put(factura()).toString()).single()
        assertEquals("A-0148", c.nombre)
        assertEquals(2678.40, c.total, 0.001)
        assertEquals("o1", c.ordenId)
        assertNull(c.error)
        assertEquals(EstadoDeComprobante.TIMBRADA, estadoDe(c))
    }

    @Test
    fun `una factura de prueba nunca se ve como timbrada`() {
        assertEquals(EstadoDeComprobante.PRUEBA, estadoDe(parseComprobante(factura(sinValidez = true))!!))
        assertEquals(EstadoDeComprobante.ERROR, estadoDe(parseComprobante(factura(estado = "ERROR"))!!))
        assertEquals(EstadoDeComprobante.CANCELADA, estadoDe(parseComprobante(factura(estado = "CANCELLED"))!!))
    }

    @Test
    fun `la cuenta no presume un total que no se sabe`() {
        assertNull(cuentaDeComprobantes(0))
        assertEquals("3 en total", cuentaDeComprobantes(3))
        assertEquals("Últimos 100", cuentaDeComprobantes(100))
    }

    @Test
    fun `solo cuenta como facturada la orden con factura vigente`() {
        val lista = listOf(factura("a", orden = "o1"), factura("b", estado = "ERROR", orden = "o2"), factura("c", tipo = "E", orden = "o3"), factura("d", orden = null))
        assertEquals(setOf("o1"), ordenesFacturadas(lista.map { parseComprobante(it)!! }))
    }

    @Test
    fun `los datos fiscales se revisan antes de guardar`() {
        assertEquals(setOf("razonSocial", "rfc", "codigoPostal"), faltasDeDatosFiscales(DatosFiscalesEscritos()).keys)
        val bien = DatosFiscalesEscritos("Promotora", "EJE010101AB1", "72190")
        assertTrue(faltasDeDatosFiscales(bien).isEmpty())
        assertEquals(setOf("regimen"), faltasDeDatosFiscales(bien.copy(regimen = "60")).keys)
    }

    @Test
    fun `la clave solo viaja si se escribio una nueva`() {
        val bien = DatosFiscalesEscritos(" Promotora ", "eje010101ab1", "72190")
        val sin = cuerpoDeDatosFiscales(bien)
        assertFalse(sin.has("pacApiKey"))
        assertEquals("EJE010101AB1", sin.getString("rfc"))
        assertEquals("Promotora", sin.getString("legalName"))
        assertEquals("sandbox", sin.getString("pacMode"))
        assertTrue(sin.isNull("pacProvider"))
        assertEquals("nueva", cuerpoDeDatosFiscales(bien.copy(claveNueva = " nueva ")).getString("pacApiKey"))
    }

    @Test
    fun `el receptor`() {
        assertEquals(setOf("rfc", "nombre"), faltasDeReceptor(ReceptorEscrito()).keys)
        assertTrue(faltasDeReceptor(PUBLICO_EN_GENERAL).isEmpty())
        val cuerpo = cuerpoDeTimbrado("o1", PUBLICO_EN_GENERAL)
        assertEquals("S01", cuerpo.getString("receptorUsoCfdi"))
        assertEquals("o1", cuerpo.getString("orderId"))
    }

    @Test
    fun `que se dice al terminar`() {
        val real = parseComprobante(factura())!!
        assertEquals("Factura A-0148 timbrada.", avisoDeTimbrado(real, emptySet()))
        assertEquals("Esa orden ya tenía la factura A-0148.", avisoDeTimbrado(real, setOf("f1")))
        assertEquals("Factura A-0148 de prueba, sin validez fiscal.", avisoDeTimbrado(real.copy(sinValidez = true), emptySet()))
    }

    @Test
    fun `los errores del servidor se dicen en espanol`() {
        assertEquals("Las compras de muestra no se facturan.", motivoDeTimbrado(403, "Las compras de muestra no se facturan."))
        assertEquals("Primero guarda los datos fiscales.", motivoDeTimbrado(400, "Configure fiscal profile before stamping CFDI"))
        assertNull(motivoDeTimbrado(0, ""))
        assertNull(motivoDeTimbrado(401, ""))
        assertNull(motivoDeTimbrado(403, "Forbidden"))
    }
}
