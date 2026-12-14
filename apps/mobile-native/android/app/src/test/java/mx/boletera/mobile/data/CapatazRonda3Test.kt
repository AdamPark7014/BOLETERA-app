package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ronda 3 del capataz: dinero único, éxito de venta, entrega, retomado y etiquetas del Corte (Taquilla). */
class CapatazRonda3Test {

    // ── Dinero: una sola función, coma de miles y punto decimal (TQ-G1, TQ-M4) ──

    @Test
    fun milesConComaYNuncaConPunto() {
        assertEquals("$1,000", Dinero.pesos(1000.0, 0))
        assertEquals("$1,000.00", Dinero.pesos(1000.0, 2))
        assertEquals("$1,234.50", Dinero.pesos(1234.5, 2))
        assertEquals("$12,345,678.90", Dinero.pesos(12345678.9, 2))
    }

    @Test
    fun pesosAutoOmiteCentavosSoloSiSonExactos() {
        assertEquals("$500", Dinero.pesosAuto(500.0))
        assertEquals("$1,000", Dinero.pesosAuto(1000.0))
        assertEquals("$1,234.50", Dinero.pesosAuto(1234.5))
        assertEquals("$0.01", Dinero.pesosAuto(0.01))
    }

    @Test
    fun numerosRotosNoEnsucianLaPantalla() {
        assertEquals("$0", Dinero.pesos(Double.NaN, 0))
        assertEquals("$0.00", Dinero.pesos(Double.POSITIVE_INFINITY, 2))
        assertEquals(0, Dinero.decimalesNecesarios(Double.NaN))
    }

    @Test
    fun redondeaALaMitadHaciaArribaSinErrorDeBinario() {
        assertEquals("$0.13", Dinero.pesos(0.125, 2))
        assertEquals("$2", Dinero.pesos(1.5, 0))
        assertEquals("$467.00", dinero(467.0))
        assertEquals("$1,000", billete(1000.0))
    }

    // ── Opciones de efectivo del pago mixto: nunca igual o mayor que el total (TQ-G2) ──

    @Test
    fun mixtoOfreceSoloBilletesMenoresAlTotal() {
        assertEquals(listOf(100.0, 200.0), opcionesEfectivoMixto(467.0).take(2))
        assertEquals(listOf(100.0, 200.0, 500.0), opcionesEfectivoMixto(567.0))
        assertEquals(listOf(100.0), opcionesEfectivoMixto(200.0))
        assertTrue(opcionesEfectivoMixto(100.0).isEmpty())
        assertEquals(4, opcionesEfectivoMixto(5000.0).size)
    }

    // ── Pantalla de venta cobrada: UN solo héroe para los tres métodos (TQ-B1) ──

    @Test
    fun conCambioElHeroeEsElCambio() {
        val h = heroDeExito(MetodoPago.EFECTIVO, cortesia = false, cambio = 33.0, total = 467.0)
        assertEquals("Entrega de cambio", h.etiqueta)
        assertEquals(33.0, h.monto, 0.001)
        assertTrue(h.esCambio)
    }

    @Test
    fun pagoExactoDiceQueNoHayCambio() {
        val h = heroDeExito(MetodoPago.EFECTIVO, cortesia = false, cambio = 0.0, total = 467.0)
        assertEquals("Pago exacto, sin cambio", h.etiqueta)
        assertEquals(467.0, h.monto, 0.001)
        assertFalse(h.esCambio)
    }

    @Test
    fun tarjetaYCortesiaTienenSuHeroePropio() {
        val t = heroDeExito(MetodoPago.TARJETA, cortesia = false, cambio = null, total = 1200.0)
        assertEquals("Total cobrado", t.etiqueta)
        assertEquals(1200.0, t.monto, 0.001)
        assertFalse(t.esCambio)
        val c = heroDeExito(MetodoPago.EFECTIVO, cortesia = true, cambio = null, total = 500.0)
        assertEquals("Se cobró", c.etiqueta)
        assertEquals(0.0, c.monto, 0.001)
    }

    // ── Botón de cobrar: una sola regla ──

    @Test
    fun elBotonDeCobrarSigueElEstadoDeLaVenta() {
        fun t(zona: Boolean = true, tipos: Boolean = false, cot: Boolean = false, fallo: Boolean = false, cort: Boolean = false, total: Double? = 467.0) =
            textoDeCobrar(zona, tipos, cot, fallo, cort, total)
        assertEquals("Elige una zona", t(zona = false))
        assertEquals("Revisa los descuentos", t(tipos = true))
        assertEquals("Calculando…", t(cot = true))
        assertEquals("Calcular el total otra vez", t(fallo = true))
        assertEquals("Registrar cortesía", t(cort = true))
        assertEquals("Cobrar $467.00", t())
        assertEquals("Cobrar", t(total = null))
    }

    // ── Entregar: nunca «entregar» una orden sin boletos (TQ-G5) ──

    private fun orden(boletos: List<PosBoletoOrden>, entregadaEn: String? = null) =
        PosOrden("o1", "F-1", "Ana", null, 100.0, "Hoy", entregadaEn, null, boletos)

    @Test
    fun soloSeEntregaLoQueTieneBoletosYNoSeEntregoYa() {
        val b = listOf(PosBoletoOrden("BLT-591E3E3D19A1159E", "VALID", "Zona 1"))
        assertTrue(puedeEntregarse(orden(b)))
        assertFalse(puedeEntregarse(orden(emptyList())))
        assertFalse(puedeEntregarse(orden(b, entregadaEn = "2026-12-13T21:00:00Z")))
    }

    @Test
    fun elCodigoCortoSeDistingueSinDictarUnIdentificadorTecnico() {
        assertEquals("••••1159", codigoCorto("BLT-591E3E3D19A1159E".replace("159E", "1159")))
        assertEquals("AB", codigoCorto("AB"))
        assertEquals("ABCD", codigoCorto("ABCD"))
    }

    // ── Turno retomado: el fondo tecleado no se aplica y se dice (TQ-G8) ──

    @Test
    fun elFondoQueNoSeAplicoSeDiceConLasDosCifras() {
        assertEquals("Tu fondo de $500 no se aplicó: el turno ya tenía $0.", textoFondoNoAplicado(500.0, 0.0))
        assertEquals("Tu fondo de $1,000 no se aplicó: el turno ya tenía $250.50.", textoFondoNoAplicado(1000.0, 250.5))
        assertNull(textoFondoNoAplicado(500.0, 500.0))
    }

    // ── Corte: cada venta con su método real, el mixto como mixto (TQ-G4) ──

    private fun venta(metodo: String, partes: List<Pair<String, Double>> = emptyList(), cortesia: Boolean = false) =
        PosVentaReciente("o1", "F-1", "Hoy", 567.0, metodo, 1, null, cortesia, partes)

    @Test
    fun elMixtoSeEtiquetaComoMixtoSiElApiMandaLasPartes() {
        val v = venta("CASH", listOf("CASH" to 100.0, "CARD" to 467.0))
        assertEquals("Mixto · $100 ef. + $467 tj.", etiquetaDeMetodoDeVenta(v))
    }

    @Test
    fun sinPartesDelApiSeUsaLoRecordadoEnElTeléfono() {
        val v = venta("CASH")
        assertEquals("Mixto · $200 ef. + $367 tj.", etiquetaDeMetodoDeVenta(v, 200.0 to 367.0))
        assertEquals("Efectivo", etiquetaDeMetodoDeVenta(v))
    }

    @Test
    fun tarjetaEfectivoYCortesia() {
        assertEquals("Tarjeta", etiquetaDeMetodoDeVenta(venta("CARD")))
        assertEquals("Efectivo", etiquetaDeMetodoDeVenta(venta("CASH")))
        assertEquals("Cortesía", etiquetaDeMetodoDeVenta(venta("CASH", cortesia = true)))
        assertNull(etiquetaDeMetodoDeVenta(venta("OTRO")))
    }
}
