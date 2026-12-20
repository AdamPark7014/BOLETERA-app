package mx.boletera.mobile.data

import mx.boletera.mobile.ui.admin.textoDeReembolso
import mx.boletera.mobile.ui.comprador.EstadoProximos
import mx.boletera.mobile.ui.comprador.estadoDeProximos
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ronda 7 del capataz (Android), común, comprador y admin: dinero de la orden, textos que no mienten y estados de Buscar. */
class ComunAdminRonda7Test {

    // ── A6-ADM-02: la orden corporativa suma a la vista ──

    @Test
    fun ordenCorporativaMuestraImpuestosQueFaltan() {
        // Subtotal $1,920,000 + cargos $192,000 ≠ total $2,419,200: faltan $307,200 (el 16 % del subtotal).
        val raw = """
            {"id":"o9","publicId":"ORD-9","status":"COMPLETED","channel":"CORPORATE","paymentMethod":"BANK_TRANSFER",
             "subtotal":"1920000.00","fees":"192000.00","discountAmount":"0.00","totalAmount":"2419200.00",
             "event":{"title":"Corporativo"},"items":[]}
        """.trimIndent()
        val d = parseOrdenDetalle(raw)
        assertEquals(307_200.0, d.impuestos, 0.001)
        assertEquals(d.total, d.subtotal + d.cargos + d.impuestos - d.descuento, 0.01)
    }

    @Test
    fun impuestosDelServidorSeUsanTalCual() {
        val raw = """
            {"id":"o8","publicId":"ORD-8","status":"COMPLETED","channel":"WEB","paymentMethod":"CARD",
             "subtotal":"1000.00","fees":"100.00","discountAmount":"50.00","taxAmount":"160.00","totalAmount":"1210.00",
             "event":{"title":"X"},"items":[]}
        """.trimIndent()
        val d = parseOrdenDetalle(raw)
        assertEquals(160.0, d.impuestos, 0.001)
        assertEquals(d.total, d.subtotal + d.cargos + d.impuestos - d.descuento, 0.01)
    }

    @Test
    fun siYaSumaNoSeInventanImpuestos() {
        assertEquals(0.0, impuestosDeOrden(1200.0, 180.0, 20.0, 1360.0, null), 0.0)
        assertEquals(0.0, impuestosDeOrden(1200.0, 180.0, 20.0, 1360.0, 0.0), 0.0)
        // Un total menor que la suma (redondeos o descuentos mal cargados) nunca da impuestos negativos.
        assertEquals(0.0, impuestosDeOrden(100.0, 10.0, 0.0, 99.0, null), 0.0)
    }

    @Test
    fun impuestosDeclaradosEnCeroPeroLaSumaNoCuadraSeDeduce() {
        assertEquals(16.0, impuestosDeOrden(100.0, 0.0, 0.0, 116.0, 0.0), 0.001)
    }

    // ── A6-ADM-09: la hoja de reembolso no miente sobre el efectivo ──

    @Test
    fun reembolsoDeEfectivoNoHablaDelPortalDePagos() {
        val efectivo = textoDeReembolso("ORD-1", "CASH", deTaquilla = true)
        assertTrue(efectivo.contains("efectivo en taquilla"))
        assertFalse(efectivo.contains("portal de pagos"))
        val tarjeta = textoDeReembolso("ORD-2", "CARD", deTaquilla = false)
        assertTrue(tarjeta.contains("portal de pagos"))
    }

    // ── A6-ADM-10: el correo técnico de Taquilla no se muestra ──

    @Test
    fun correoInternoDeTaquillaSeReconoce() {
        assertTrue(esCorreoInterno("taquilla+cmxj97m7v0001bf1g0qs7j1gw@pos.boletera.local"))
        assertTrue(esCorreoInterno("alguien@algo.LOCAL"))
        assertFalse(esCorreoInterno("ana@correo.com"))
        assertFalse(esCorreoInterno(null))
        assertFalse(esCorreoInterno("sin-arroba"))
    }

    // ── A6-COMP-01: Buscar dice la verdad cuando no hay próximos eventos ──

    @Test
    fun proximosDistinguenCargaFallaYVacio() {
        assertEquals(EstadoProximos.CARGANDO, estadoDeProximos(cargando = true, error = null))
        assertEquals(EstadoProximos.FALLA, estadoDeProximos(cargando = false, error = "Sin señal."))
        assertEquals(EstadoProximos.VACIO, estadoDeProximos(cargando = false, error = null))
    }

    // ── A6-COMP-09: el cuerpo no repite el título ──

    @Test
    fun detalleNoRepiteElTitulo() {
        assertEquals(
            "Revisa tu conexión e inténtalo de nuevo.",
            detalleSinRepetirTitulo("Sin señal", "Sin señal. Revisa tu conexión e inténtalo de nuevo."),
        )
        assertEquals("No pudimos cargar: el servidor no responde.", detalleSinRepetirTitulo("Sin señal", "No pudimos cargar: el servidor no responde."))
        // Si solo quedaba el título, se deja el texto como estaba.
        assertEquals("Sin señal.", detalleSinRepetirTitulo("Sin señal", "Sin señal."))
    }
}
