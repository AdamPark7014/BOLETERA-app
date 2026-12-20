package mx.boletera.mobile.ui.comprador

import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.WalletEvent
import mx.boletera.mobile.data.WalletTicket
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Boletos v2: el chip del héroe, el resumen de «2 boletos · Pista General» y el estado de los pasados. */
class BoletosListaTest {

    private fun ms(iso: String): Long = FormatoEquipo.parseInstante(iso)!!

    private fun boleto(id: String, zona: String?, estado: String = "SOLD") =
        WalletTicket(id = id, code = "BLT-$id", section = zona, row = null, seatNumber = null, status = estado, signingKey = "k")

    private fun grupo(vararg b: WalletTicket, inicio: String = "2026-12-21T02:00:00Z"): GrupoBoletos {
        val ev = WalletEvent("e1", "Gira 2026", inicio, "Arena CDMX")
        val w = Wallet("mine:e1", ev, 15, b.toList())
        return GrupoBoletos(ev, b.map { BoletoDeEvento(w, it) }, pasado = false)
    }

    // 2026-12-20 14:00 en México (UTC-6) = 20:00 UTC.
    private val ahora = ms("2026-12-20T20:00:00Z")

    @Test
    fun elChipDiceHoyConLaHoraDeMexico() {
        // 2026-12-21T02:00Z = 20 dic 8:00 p. m. en México.
        assertEquals("HOY · 8:00 P. M.", etiquetaProximidad("2026-12-21T02:00:00Z", ahora))
    }

    @Test
    fun elChipDiceMananaYLuegoCuantosDias() {
        assertEquals("MAÑANA · 8:00 P. M.", etiquetaProximidad("2026-12-22T02:00:00Z", ahora))
        assertEquals("EN 12 DÍAS", etiquetaProximidad("2027-01-02T02:00:00Z", ahora))
        assertEquals("EN 2 DÍAS", etiquetaProximidad("2026-12-23T02:00:00Z", ahora))
    }

    @Test
    fun elDiaEsElDeMexicoNoElDeUtc() {
        // 03:00Z del 21 es todavía 20 dic 9:00 p. m. en México: sigue siendo HOY.
        assertEquals(0, diasParaEvento("2026-12-21T03:00:00Z", ahora))
        // 07:00Z del 21 ya es 21 dic 1:00 a. m. en México: MAÑANA.
        assertEquals(1, diasParaEvento("2026-12-21T07:00:00Z", ahora))
    }

    @Test
    fun sinFechaNoHayChip() {
        assertNull(etiquetaProximidad(null, ahora))
        assertNull(diasParaEvento("", ahora))
    }

    @Test
    fun elResumenDiceCuantosBoletosYDeQueZona() {
        assertEquals("2 boletos · Pista General", resumenDeGrupo(grupo(boleto("1", "Pista General"), boleto("2", "Pista General"))))
        assertEquals("1 boleto · Platea", resumenDeGrupo(grupo(boleto("1", "Platea"))))
        assertEquals("2 boletos · 2 zonas", resumenDeGrupo(grupo(boleto("1", "Platea"), boleto("2", "Pista"))))
        assertEquals("3 boletos", resumenDeGrupo(grupo(boleto("1", null), boleto("2", " "), boleto("3", null))))
    }

    @Test
    fun unPasadoDiceAsististeSoloSiAlgunBoletoSeUso() {
        assertEquals("Asististe", estadoDePasado(grupo(boleto("1", "Pista", "USED"), boleto("2", "Pista", "SOLD"))))
        assertEquals("No usado", estadoDePasado(grupo(boleto("1", "Pista", "SOLD"))))
    }

    @Test
    fun elBotonDelHeroeAbreElPrimerBoletoQueSirve() {
        val g = grupo(boleto("1", "Pista", "USED"), boleto("2", "Pista", "SOLD"))
        assertEquals("2", boletoParaMostrar(g).boleto.id)
        assertTrue(hayBoletoUtilizable(g))
        val usado = grupo(boleto("1", "Pista", "USED"))
        assertFalse(hayBoletoUtilizable(usado))
        assertEquals("1", boletoParaMostrar(usado).boleto.id)
    }

    @Test
    fun laCantidadSeEscribeEnSingularYPlural() {
        assertEquals("1 boleto", textoCantidadBoletos(1))
        assertEquals("4 boletos", textoCantidadBoletos(4))
    }
}

class PerfilCompradorTest {
    @org.junit.Test
    fun miembroDesdeUsaElMesDeMexico() {
        org.junit.Assert.assertEquals("dic 2026", miembroDesde("2026-12-03T10:00:00Z"))
        // 1 de enero 03:00 UTC sigue siendo 31 de diciembre en México.
        org.junit.Assert.assertEquals("dic 2026", miembroDesde("2027-01-01T03:00:00Z"))
        org.junit.Assert.assertNull(miembroDesde(null))
        org.junit.Assert.assertNull(miembroDesde("no es fecha"))
    }

    @org.junit.Test
    fun elAccesoSeDiceConPalabras() {
        org.junit.Assert.assertEquals("Código por correo", descripcionDeAcceso("code"))
        org.junit.Assert.assertEquals("Google", descripcionDeAcceso("google"))
        org.junit.Assert.assertEquals("Contraseña", descripcionDeAcceso("password"))
        org.junit.Assert.assertEquals("Correo", descripcionDeAcceso(null))
    }

    @org.junit.Test
    fun elColorDelAvatarEsEstableYEstaEnRango() {
        val a = semillaDeAvatar("Comprador Demo", "x@y.com")
        org.junit.Assert.assertEquals(a, semillaDeAvatar("  comprador demo ", null))
        org.junit.Assert.assertTrue(a in 0..5)
        org.junit.Assert.assertEquals(0, semillaDeAvatar(null, null))
        org.junit.Assert.assertEquals(semillaDeAvatar(null, "ana@x.com"), semillaDeAvatar("", "ANA@x.com"))
    }
}
