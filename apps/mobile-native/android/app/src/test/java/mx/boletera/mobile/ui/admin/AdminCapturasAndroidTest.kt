package mx.boletera.mobile.ui.admin

import mx.boletera.mobile.data.CAMBIO_SIN_SENTIDO_PCT
import mx.boletera.mobile.data.Dinero
import mx.boletera.mobile.data.ritmoSeDice
import mx.boletera.mobile.data.textoDeCambio
import mx.boletera.mobile.ui.taquilla.Cotizacion
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Lo que salió de las primeras capturas reales de Android (ronda 1): cifras repetidas, ceros con signo, ritmo de relleno e inglés a medias. */
class AdminCapturasAndroidTest {

    // ── «Esperado 0 %» y «Al corriente» de relleno ──

    @Test
    fun elRitmoSoloSeDiceSiCompara() {
        assertTrue(ritmoSeDice(esperado = 0.55, terminado = false, vendidos = 30, capacidad = 100))
        assertFalse("sin meta de fecha (esperado 0 %)", ritmoSeDice(0.0, false, 0, 100))
        assertFalse("menos de 0.5 % se lee «0 %»", ritmoSeDice(0.003, false, 10, 100))
        assertFalse("agotado: ya no hay con qué comparar", ritmoSeDice(0.5, false, 100, 100))
        assertFalse("terminado", ritmoSeDice(0.5, true, 40, 100))
        assertFalse("sin aforo", ritmoSeDice(0.5, false, 0, 0))
    }

    // ── «▲ más de 999 %» y «836 %» sobre una base mínima ──

    @Test
    fun elCambioNormalSigueConPorcentaje() {
        assertEquals("▲ 12 %", textoDeCambio(12.0, 100.0, "mxn"))
        assertEquals("▼ 8 %", textoDeCambio(-8.0, 100.0, "mxn"))
        assertNull(textoDeCambio(null, 0.0))
    }

    @Test
    fun conBaseMinimaSeDiceLoQueHabiaAntes() {
        assertEquals("Antes: $60", textoDeCambio(836.0, 60.0, "mxn"))
        assertEquals("Antes: 3", textoDeCambio(1500.0, 3.0, "count"))
        assertEquals("Sin ventas antes", textoDeCambio(5000.0, 0.0, "mxn"))
        assertTrue(CAMBIO_SIN_SENTIDO_PCT > 100.0)
    }

    // ── «-$0» no existe ──

    @Test
    fun unCeroNuncaLlevaSigno() {
        assertEquals("$0", Dinero.pesos(-0.0, 0))
        assertEquals("$0.00", Dinero.pesos(-0.004, 2))
        assertEquals("$0", Dinero.pesosAuto(-0.0))
        assertEquals("-$1,200.50", Dinero.pesos(-1200.5, 2))
        assertEquals("$1,200", Dinero.pesos(1200.0, 0))
    }

    // ── Conciliación: inglés a medias y siguiente paso ──

    @Test
    fun losMotivosDeConciliacionSeDicenEnEspanol() {
        assertEquals("La orden no tiene un pago registrado.", textoDeDescuadre("orden sin Payment asociado"))
        assertEquals("El importe cobrado no coincide con el total de la orden.", textoDeDescuadre("importe liquidado ≠ total de la orden"))
        assertEquals("El pago está en USD y la orden en MXN.", textoDeDescuadre("moneda liquidada USD ≠ moneda de la orden MXN"))
        assertEquals("Algo raro con el pago.", textoDeDescuadre("algo raro con el Payment"))
        assertEquals("Se marcaron como completadas, pero no tienen un pago confirmado.", explicacionDeRevision("orders_without_payment"))
        assertEquals(null, explicacionDeRevision("una_revision_nueva"))
    }

    // ── El total no sale dos veces ──

    @Test
    fun elDesgloseSoloSeEnseñaSiAportaAlgo() {
        assertNull(Cotizacion.Lista(total = 500.0, descuento = 0.0).desgloseSiAporta())
        val conCargo = Cotizacion.Lista(total = 620.0, descuento = 0.0, subtotal = 500.0, cargos = 120.0).desgloseSiAporta()
        assertTrue(conCargo!!.contains("cargo por servicio"))
        assertTrue(Cotizacion.Lista(total = 450.0, descuento = 50.0, subtotal = 500.0).desgloseSiAporta()!!.contains("descuento"))
    }
}
