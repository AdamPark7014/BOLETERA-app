package mx.boletera.mobile.ui.admin

import androidx.compose.ui.graphics.Color
import mx.boletera.mobile.data.Comparativo
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FiltroOrdenes
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.HoyAdmin
import mx.boletera.mobile.data.Riesgo
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.ResumenEvento
import mx.boletera.mobile.data.TotalesEvento
import mx.boletera.mobile.ui.Pieles
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.pow

/** Reglas visuales y de texto de las interfaces de admin y promotor que se pueden probar sin pantalla. */
class InterfazEquipoTest {

    private fun hoy(ventas: Double, hora: Int, ayer: Comparativo?, semana: Comparativo? = null) =
        HoyAdmin(ventas, 10, 4, List(24) { 0.0 }, hora, ayer, semana)

    @Test
    fun laComparacionDiceContraQueDiaYASuMismaHora() {
        val ayer = Comparativo("ayer", 800.0, 8, 25.0, 25.0)
        val semana = Comparativo("el sábado pasado", 500.0, 5, 100.0, 100.0)
        val l = lineasDeComparacion(hoy(1000.0, 14, ayer, semana))
        assertEquals("▲ 25 % vs. ayer a esta hora", l[0].texto)
        assertEquals(Tono.SUBE, l[0].tono)
        assertEquals("Ayer a esta hora: $800", l[1].texto)
        assertEquals("▲ 100 % vs. el sábado pasado a esta hora", l[2].texto)
    }

    @Test
    fun deMadrugadaConHoyEnCeroNoSalePorcentaje() {
        // A la 1 a. m. ayer ya llevaba $800: hoy en $0 no se pinta como «-100 %».
        val ayer = Comparativo("ayer", 800.0, 8, null, null)
        val l = lineasDeComparacion(hoy(0.0, 1, ayer))
        assertEquals(1, l.size)
        assertFalse(l.any { it.texto.contains("%") })
        assertEquals("Ayer a esta hora llevaba $800", l[0].texto)
        assertEquals(Tono.NEUTRO, l[0].tono)
    }

    @Test
    fun sinComparativosNoHayLineas() {
        assertTrue(lineasDeComparacion(hoy(100.0, 14, null)).isEmpty())
    }

    @Test
    fun unaBajaSePintaComoBaja() {
        val l = lineasDeComparacion(hoy(400.0, 14, Comparativo("ayer", 800.0, 8, -50.0, -50.0)))
        assertEquals("▼ 50 % vs. ayer a esta hora", l[0].texto)
        assertEquals(Tono.BAJA, l[0].tono)
    }

    // ───── Contraste de las píldoras de estado (mínimo 4.5:1) ─────

    private fun canal(c: Float): Double = if (c <= 0.03928f) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)
    private fun luminancia(c: Color): Double = 0.2126 * canal(c.red) + 0.7152 * canal(c.green) + 0.0722 * canal(c.blue)
    private fun contraste(a: Color, b: Color): Double {
        val la = luminancia(a)
        val lb = luminancia(b)
        return (maxOf(la, lb) + 0.05) / (minOf(la, lb) + 0.05)
    }

    @Test
    fun laLetraDeLasPildorasLlegaA4Punto5DeContrasteEnCadaPiel() {
        val pieles = listOf(Pieles.Admin, Pieles.AdminOscuro, Pieles.Promotor)
        for (piel in pieles) {
            for ((nombre, color) in listOf("exito" to piel.exito, "aviso" to piel.aviso, "peligro" to piel.peligro)) {
                for (fondo in listOf(piel.superficie, piel.fondo)) {
                    val sobre = tintaCompuesta(color, fondo)
                    val texto = colorDeTextoSobreTinte(color, piel.oscura)
                    val c = contraste(texto, sobre)
                    assertTrue("$nombre sobre ${fondo} en piel oscura=${piel.oscura}: $c", c >= 4.5)
                }
            }
        }
    }

    @Test
    fun laPildoraSobreLaTarjetaNegraSeLeeAunqueLaPielSeaClara() {
        // El semáforo del detalle de evento va sobre una tarjeta negra: texto claro y tinte fuerte (antes: rojo oscuro sobre negro).
        for (piel in listOf(Pieles.Admin, Pieles.AdminOscuro)) {
            for ((nombre, color) in listOf("exito" to piel.exito, "aviso" to piel.aviso, "peligro" to piel.peligro)) {
                val sobre = tintaCompuesta(color, Color.Black, alfa = 0.30f)
                val texto = colorDeTextoSobreTinte(color, true)
                val c = contraste(texto, sobre)
                assertTrue("$nombre sobre negro con piel oscura=${piel.oscura}: $c", c >= 4.5)
            }
        }
    }

    // ───── Eventos: una sola cuenta en Hoy, Eventos y detalle ─────

    private fun evento(id: String, vendidos: Int, capacidad: Int) =
        EventoLista(id, "Evento $id", "SCHEDULED", "2026-12-20T02:00:00.000Z", "Foro", "CDMX", capacidad, vendidos, null)

    private fun ritmo(id: String, vendidos: Int, capacidad: Int, riesgo: Riesgo) = RitmoEvento(
        id, "Evento $id", "SCHEDULED", "2026-12-20T02:00:00.000Z", 8, capacidad, vendidos,
        vendidos * 100.0 / capacidad, 0.0, vendidos.toDouble() / capacidad, 0.55, riesgo,
    )

    @Test
    fun unEventoDiceElMismoPorcentajeEnHoyYEnEventos() {
        // 43.6 %: la lista de eventos truncaba a 43 y el ritmo redondeaba a 44.
        val e = evento("a", 436, 1000)
        val r = ritmo("a", 436, 1000, Riesgo.EN_RIESGO)
        val enEventos = eventosDeLista(listOf(e), listOf(r)).first()
        val enHoy = eventosDeRitmo(listOf(r), listOf(e)).first()
        assertEquals(44, enEventos.porcentaje)
        assertEquals(enEventos.porcentaje, enHoy.porcentaje)
        assertEquals("Atrasado", enEventos.riesgo?.etiqueta)
        assertEquals(55, enEventos.esperadoPct)
    }

    @Test
    fun hoyUsaElAforoDeLaListaDeEventosCuandoYaLlego() {
        val e = evento("a", 500, 1000)
        val r = ritmo("a", 480, 1000, Riesgo.VIGILAR)
        assertEquals(500, eventosDeRitmo(listOf(r), listOf(e)).first().vendidos)
        // Sin la lista todavía, se queda con lo del ritmo y no truena.
        assertEquals(480, eventosDeRitmo(listOf(r), emptyList()).first().vendidos)
    }

    @Test
    fun elPorcentajeSeRedondeaYNuncaPasaDeCien() {
        assertEquals(44, FormatoEquipo.porcentaje(436, 1000))
        assertEquals(100, FormatoEquipo.porcentaje(1200, 1000))
        assertEquals(0, FormatoEquipo.porcentaje(0, 0))
        assertEquals("44 %", FormatoEquipo.pctTexto(44))
    }

    // ───── Dinero explicado ─────

    private fun resumen(vendidos: Int, ordenes: Int, cobrado: Double, valor: Double) = ResumenEvento(
        "e1", "Final Regional", "final", "SCHEDULED", "2026-12-20T02:00:00.000Z", "Foro", "CDMX", null,
        TotalesEvento(17599, vendidos, 0, 17599 - vendidos, ordenes, cobrado, valor, 0, 0), emptyList(), emptyList(), null,
    )

    @Test
    fun losBoletosSinOrdenSeDicenSinAdivinarLaCausa() {
        val nota = notaDeDinero(resumen(7466, 0, 0.0, 0.0))!!
        assertTrue(nota, nota.contains("7,466 boletos vendidos no tienen una orden ligada"))
        // La app no sabe por qué no hay orden (cortesía, importación, dato que falta): no lo afirma.
        assertFalse(nota, nota.contains("cortesías"))
        assertFalse(nota, nota.contains("importados"))
    }

    @Test
    fun cuandoTodoCuadraNoHayNota() {
        assertNull(notaDeDinero(resumen(100, 40, 5000.0, 5000.0)))
    }

    @Test
    fun siElValorALaListaEsMayorQueLoCobradoSeDiceLaDiferencia() {
        val nota = notaDeDinero(resumen(100, 40, 5000.0, 8000.0))!!
        assertTrue(nota, nota.contains("$8,000"))
        assertTrue(nota, nota.contains("$5,000"))
        assertFalse(nota, nota.contains("cortesías"))
    }

    // ───── Órdenes ─────

    @Test
    fun elFiltroDeFechaSeReconoceYDistingueHoyDeAyer() {
        // 13-dic-2026 03:30 UTC = 12-dic 21:30 en México.
        val ahora = FormatoEquipo.parseInstante("2026-12-13T03:30:00.000Z")!!
        val hoyF = filtroDeFecha("hoy", ahora, FiltroOrdenes())
        assertEquals(FormatoEquipo.parseInstante("2026-12-12T06:00:00.000Z"), hoyF.desdeMs)
        assertEquals("hoy", claveDeFecha(hoyF, ahora))
        val ayerF = filtroDeFecha("ayer", ahora, FiltroOrdenes())
        assertEquals("ayer", claveDeFecha(ayerF, ahora))
        // Ayer termina un milisegundo antes de que empiece hoy.
        assertEquals(hoyF.desdeMs!! - 1, ayerF.hastaMs)
        assertEquals("7", claveDeFecha(filtroDeFecha("7", ahora, FiltroOrdenes()), ahora))
        assertNull(claveDeFecha(FiltroOrdenes(), ahora))
        assertNull(filtroDeFecha(null, ahora, hoyF).desdeMs)
    }

    @Test
    fun soloAlgunosRolesPidenReembolsoYSoloEnOrdenesCobradas() {
        assertTrue(puedeReembolsar("ADMIN", "COMPLETED"))
        assertTrue(puedeReembolsar("finance", "PARTIALLY_REFUNDED"))
        assertFalse(puedeReembolsar("SUPPORT", "COMPLETED"))
        assertFalse(puedeReembolsar("PROMOTER", "COMPLETED"))
        assertFalse(puedeReembolsar("ADMIN", "REFUNDED"))
        assertFalse(puedeReembolsar("ADMIN", "PENDING"))
        assertFalse(puedeReembolsar(null, "COMPLETED"))
    }
}
