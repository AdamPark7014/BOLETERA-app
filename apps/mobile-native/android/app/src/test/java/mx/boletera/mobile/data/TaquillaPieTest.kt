package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TaquillaPieTest {
    private fun pie(
        hayZona: Boolean = true,
        avisoDeTipos: Boolean = false,
        cotizando: Boolean = false,
        fallo: Boolean = false,
        cortesia: Boolean = false,
        total: Double? = 502.2,
        enLinea: Boolean = true,
        estimado: Boolean = false,
        sinSenalOk: Boolean = false,
    ) = pieDeVender(hayZona, avisoDeTipos, cotizando, fallo, cortesia, total, enLinea, estimado, sinSenalOk)

    @Test
    fun conTotalListoSonDosBotones() {
        val p = pie()
        assertTrue(p is PieDeVender.Metodos)
        p as PieDeVender.Metodos
        assertEquals(502.2, p.total, 0.001)
        assertTrue(p.tarjetaDisponible)
    }

    @Test
    fun sinZonaUnSoloBotonApagado() {
        val p = pie(hayZona = false, total = null) as PieDeVender.Unica
        assertEquals("Elige una zona", p.texto)
        assertFalse(p.habilitado)
    }

    @Test
    fun calculandoYDescuentosEsperan() {
        assertEquals("Calculando…", (pie(cotizando = true, total = null) as PieDeVender.Unica).texto)
        assertEquals("Revisa los descuentos", (pie(avisoDeTipos = true) as PieDeVender.Unica).texto)
    }

    @Test
    fun siFallaElCalculoSeReintenta() {
        val p = pie(fallo = true, total = null) as PieDeVender.Unica
        assertTrue(p.habilitado)
        assertTrue(p.reintentar)
    }

    @Test
    fun cortesiaEsUnSoloBotonQueRegistra() {
        val p = pie(cortesia = true) as PieDeVender.Unica
        assertEquals("Registrar cortesía", p.texto)
        assertTrue(p.cortesia)
        assertTrue(p.habilitado)
    }

    @Test
    fun sinSenalNoOfreceTarjetaYDiceQueReintenta() {
        assertEquals(VentaSinSenal.PIE_REINTENTANDO, (pie(enLinea = false) as PieDeVender.Unica).texto)
        // Con el total ya calculado y una venta que puede guardarse, sí se cobra, pero solo en efectivo.
        val p = pie(enLinea = false, sinSenalOk = true) as PieDeVender.Metodos
        assertFalse(p.tarjetaDisponible)
        // Un total estimado (nunca se cotizó) también es solo efectivo.
        val e = pie(enLinea = false, estimado = true) as PieDeVender.Metodos
        assertFalse(e.tarjetaDisponible)
    }

    @Test
    fun resumenDelPieConcuerdaEnNumero() {
        assertEquals("1 boleto · General", resumenDelPie(1, "General"))
        assertEquals("3 boletos · VIP", resumenDelPie(3, " VIP "))
        assertEquals("2 boletos", resumenDelPie(2, null))
    }
}
