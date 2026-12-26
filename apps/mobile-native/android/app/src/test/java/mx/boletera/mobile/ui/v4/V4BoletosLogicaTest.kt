package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.WalletEvent
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.ui.comprador.agruparBoletos
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Los chips y los textos de Boletos v4: la cuenta de días es de calendario de México y lo que cambió manda sobre ella. */
class V4BoletosLogicaTest {
    private val ahora = FormatoEquipo.parseInstante("2027-02-20T18:00:00.000Z")!!

    private fun evento(inicio: String?, status: String? = "PUBLISHED", notice: String? = null) =
        WalletEvent("ev", "Daniel Boaventura", inicio, "Auditorio Metropolitano", status = status, notice = notice)

    private fun boleto(id: String, zona: String? = "Platea baja") =
        WalletTicket(id, "c-$id", zona, null, null, "SOLD", "k")

    private fun cartera(e: WalletEvent, vararg b: WalletTicket) = Wallet("P-1", e, 15, b.toList())

    @Test
    fun laCuentaDeDiasEsDeCalendarioYDiceHoyYMananaConPalabras() {
        assertEquals("Hoy", V4BoletosLogica.etiquetaDeDias("2027-02-21T02:00:00.000Z", ahora))
        assertEquals("Mañana", V4BoletosLogica.etiquetaDeDias("2027-02-22T02:00:00.000Z", ahora))
        assertEquals("En 7 días", V4BoletosLogica.etiquetaDeDias("2027-02-28T03:00:00.000Z", ahora))
    }

    /** 22 feb, 21:00 en Ciudad de México. Un minuto antes y uno después de la medianoche del recinto. */
    @Test
    fun laListaYElBoletoCuentanLosMismosDiasCercaDeLaMedianoche() {
        val inicio = "2027-02-23T03:00:00.000Z"
        val antes = FormatoEquipo.parseInstante("2027-02-21T05:59:00.000Z")!!
        val despues = FormatoEquipo.parseInstante("2027-02-21T06:01:00.000Z")!!
        val mexico = "America/Mexico_City"
        assertEquals("En 2 días", V4BoletosLogica.etiquetaDeDias(inicio, antes, mexico))
        assertEquals("Faltan 2 días", V4BoletosLogica.cuentaDelBoleto(inicio, antes, mexico))
        assertEquals("Mañana", V4BoletosLogica.etiquetaDeDias(inicio, despues, mexico))
        assertEquals("Falta 1 día y 20 h", V4BoletosLogica.cuentaDelBoleto(inicio, despues, mexico))
        // En Tijuana todavía es el día anterior: manda la hora del recinto.
        assertEquals("En 2 días", V4BoletosLogica.etiquetaDeDias(inicio, despues, "America/Tijuana"))
        assertEquals("Faltan 2 días", V4BoletosLogica.cuentaDelBoleto(inicio, despues, "America/Tijuana"))
    }

    /** El caso real: faltan 2 días y 23 horas, pero en el calendario son 3. */
    @Test
    fun dosDiasYMedioSonTresEnElCalendario() {
        val ahora = FormatoEquipo.parseInstante("2026-12-26T02:53:00.000Z")!!
        assertEquals("En 3 días", V4BoletosLogica.etiquetaDeDias("2026-12-29T02:00:00.000Z", ahora))
        assertEquals("Faltan 3 días", V4BoletosLogica.cuentaDelBoleto("2026-12-29T02:00:00.000Z", ahora))
        assertNull(V4BoletosLogica.cuentaDelBoleto("2026-12-26T02:00:00.000Z", ahora))
        assertNull(V4BoletosLogica.cuentaDelBoleto(null, ahora))
    }

    @Test
    fun sinFechaPasadoOMuyLejosNoHayEtiquetaDeDias() {
        assertNull(V4BoletosLogica.etiquetaDeDias(null, ahora))
        assertNull(V4BoletosLogica.etiquetaDeDias("2026-12-12T02:00:00.000Z", ahora))
        assertNull(V4BoletosLogica.etiquetaDeDias("2028-02-28T03:00:00.000Z", ahora))
    }

    @Test
    fun loQueCambioMandaSobreLaCuentaDeDias() {
        val futuro = "2027-02-28T03:00:00.000Z"
        assertEquals(V4ChipDeEvento("Cancelado", V4TonoChipDeEvento.Malo), V4BoletosLogica.chip(evento(futuro, notice = "CANCELLED"), false, ahora))
        assertEquals(V4ChipDeEvento("Nueva fecha", V4TonoChipDeEvento.Aviso), V4BoletosLogica.chip(evento(futuro, notice = "RESCHEDULED"), false, ahora))
        assertEquals(V4ChipDeEvento("En 7 días", V4TonoChipDeEvento.Dias), V4BoletosLogica.chip(evento(futuro), false, ahora))
        // Un evento que ya pasó no lleva cuenta de días, pero sí el aviso de que se canceló.
        assertNull(V4BoletosLogica.chip(evento("2026-12-12T02:00:00.000Z"), true, ahora))
        assertEquals("Cancelado", V4BoletosLogica.chip(evento("2026-12-12T02:00:00.000Z", status = "CANCELLED"), true, ahora)?.texto)
    }

    @Test
    fun lasPestanasLlevanSuCuenta() {
        assertEquals(listOf("Próximos 2", "Pasados 12"), V4BoletosLogica.pestanas(2, 12))
        assertEquals(listOf("Próximos 1", "Pasados"), V4BoletosLogica.pestanas(1, 0))
    }

    @Test
    fun losLugaresDicenLaFilaOCuantosBoletosSon() {
        fun sentado(fila: String, numero: String) = WalletTicket("$fila$numero", "c-$fila$numero", "VIP", fila, numero, "SOLD", "k")
        assertEquals("Fila C, 7 y 8", V4BoletosLogica.lugares(listOf(sentado("C", "8"), sentado("C", "7"))))
        assertEquals("2 boletos", V4BoletosLogica.lugares(listOf(sentado("C", "8"), sentado("D", "7"))))
        assertEquals("1 boleto", V4BoletosLogica.lugares(listOf(boleto("a"))))
    }

    @Test
    fun elCuandoEsta24HorasYVacioSinFecha() {
        assertEquals("21:00", V4BoletosLogica.cuando("2027-02-28T03:00:00.000Z").substringAfter("· "))
        assertEquals("", V4BoletosLogica.cuando(null))
    }

    @Test
    fun lectorDePantallaDiceTituloCuandoDondeChipYCantidad() {
        val e = evento("2027-02-28T03:00:00.000Z")
        val grupo = agruparBoletos(listOf(cartera(e, boleto("1"), boleto("2"))), ahora).single()
        val texto = V4BoletosLogica.etiquetaAccesible(grupo, V4BoletosLogica.chip(e, false, ahora), null)
        assertTrue(texto.startsWith("Daniel Boaventura, "))
        assertTrue(texto.contains("Auditorio Metropolitano"))
        assertTrue(texto.contains("En 7 días"))
        assertTrue(texto.endsWith("2 boletos · Platea baja"))
        val pasado = V4BoletosLogica.etiquetaAccesible(grupo, null, "Asististe")
        assertTrue(pasado.contains("Asististe"))
    }
}
