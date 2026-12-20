package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DiaDelShowTest {
    private val min = 60_000L
    private val h = 60 * min
    private val d = 24 * h

    @Test fun `la cuenta regresiva habla en palabras y cuenta los segundos en la ultima hora`() {
        assertEquals("Faltan 5 días", textoCuentaRegresiva(5 * d + 3 * h))
        assertEquals("Falta 1 día y 3 h", textoCuentaRegresiva(d + 3 * h + 10 * min))
        assertEquals("Falta 1 día", textoCuentaRegresiva(d + 10 * min))
        assertEquals("Faltan 3 h 12 min", textoCuentaRegresiva(3 * h + 12 * min + 5_000))
        assertEquals("Faltan 3 h", textoCuentaRegresiva(3 * h))
        assertEquals("Falta 1 h 5 min", textoCuentaRegresiva(h + 5 * min))
        assertEquals("Faltan 42 min 15 s", textoCuentaRegresiva(42 * min + 15_000))
        assertEquals("Falta 1 min 5 s", textoCuentaRegresiva(min + 5_000))
        assertEquals("Faltan 30 s", textoCuentaRegresiva(30_000))
        assertEquals("Falta 1 s", textoCuentaRegresiva(1_000))
        assertNull(textoCuentaRegresiva(0))
        assertNull(textoCuentaRegresiva(-5))
    }

    @Test fun `el reloj late cada segundo solo en la ultima hora`() {
        assertEquals(1_000L, intervaloDeLaCuenta(59 * min))
        assertEquals(20_000L, intervaloDeLaCuenta(h))
        assertEquals(20_000L, intervaloDeLaCuenta(3 * d))
        assertEquals(20_000L, intervaloDeLaCuenta(0))
    }

    @Test fun `las fases del show siguen el reloj`() {
        val inicio = 100 * d
        val puertas = inicio - h
        assertEquals(FaseDelShow.Lejos, faseDelShow(inicio - 3 * d, inicio, puertas))
        assertEquals(FaseDelShow.Pronto, faseDelShow(inicio - 10 * h, inicio, puertas))
        assertEquals(FaseDelShow.PuertasAbiertas, faseDelShow(inicio - 30 * min, inicio, puertas))
        assertEquals(FaseDelShow.EnCurso, faseDelShow(inicio + h, inicio, puertas))
        assertEquals(FaseDelShow.Terminado, faseDelShow(inicio + 7 * h, inicio, puertas))
        // Sin hora de puertas nunca hay «puertas abiertas»: se pasa de Pronto a En curso.
        assertEquals(FaseDelShow.Pronto, faseDelShow(inicio - 30 * min, inicio, null))
        // Sin hora de inicio no se inventa nada.
        assertEquals(FaseDelShow.Lejos, faseDelShow(inicio, null, null))
        assertTrue(enModoDiaDelShow(FaseDelShow.Pronto))
        assertTrue(enModoDiaDelShow(FaseDelShow.EnCurso))
        assertFalse(enModoDiaDelShow(FaseDelShow.Lejos))
        assertFalse(enModoDiaDelShow(FaseDelShow.Terminado))
    }

    @Test fun `puertas despues del inicio es un dato malo y se ignora`() {
        val inicio = 100 * d
        assertEquals(FaseDelShow.Pronto, faseDelShow(inicio - 10 * min, inicio, inicio + h))
    }

    @Test fun `la linea de acceso dice lo que importa en cada momento`() {
        assertEquals("Puertas a las 7:00 p. m. · empieza a las 8:00 p. m.", lineaDeAcceso(FaseDelShow.Pronto, "7:00 p. m.", "8:00 p. m."))
        assertEquals("Empieza a las 8:00 p. m.", lineaDeAcceso(FaseDelShow.Pronto, null, "8:00 p. m."))
        assertEquals("Las puertas ya abrieron · empieza a las 8:00 p. m.", lineaDeAcceso(FaseDelShow.PuertasAbiertas, "7:00 p. m.", "8:00 p. m."))
        assertEquals("El evento ya empezó", lineaDeAcceso(FaseDelShow.EnCurso, null, null))
        assertNull(lineaDeAcceso(FaseDelShow.Lejos, "7:00 p. m.", "8:00 p. m."))
        assertNull(lineaDeAcceso(FaseDelShow.Terminado, null, null))
    }

    // ── Recordatorios ──

    private fun evento(id: String, inicio: Long) = EventoRecordable(id, "Clásico Regio", inicio, "Arena Monterrey")

    @Test fun `un evento lejano programa dos recordatorios en orden`() {
        val ahora = 10 * d
        val plan = planDeRecordatorios(listOf(evento("a", ahora + 3 * d)), ahora)
        assertEquals(2, plan.size)
        assertEquals(TipoDeRecordatorio.UnDiaAntes, plan[0].tipo)
        assertEquals(ahora + 2 * d, plan[0].cuandoMs)
        assertEquals(TipoDeRecordatorio.DosHorasAntes, plan[1].tipo)
        assertEquals(ahora + 3 * d - 2 * h, plan[1].cuandoMs)
    }

    @Test fun `lo que ya paso no se programa`() {
        val ahora = 10 * d
        // En 5 horas: el de un día antes ya pasó; queda el de dos horas.
        val cerca = planDeRecordatorios(listOf(evento("a", ahora + 5 * h)), ahora)
        assertEquals(listOf(TipoDeRecordatorio.DosHorasAntes), cerca.map { it.tipo })
        // En 1 hora: ya no hay nada que avisar.
        assertTrue(planDeRecordatorios(listOf(evento("a", ahora + h)), ahora).isEmpty())
        // Ya empezó.
        assertTrue(planDeRecordatorios(listOf(evento("a", ahora - h)), ahora).isEmpty())
    }

    @Test fun `cada evento y tipo tiene su codigo y no se repite`() {
        val ahora = 0L
        val plan = planDeRecordatorios(listOf(evento("a", 5 * d), evento("b", 6 * d)), ahora)
        assertEquals(4, plan.map { it.codigo }.toSet().size)
        // El mismo evento da siempre el mismo código: reprogramar reemplaza.
        val otra = planDeRecordatorios(listOf(evento("a", 5 * d)), ahora)
        assertEquals(plan.filter { it.evento.id == "a" }.map { it.codigo }.toSet(), otra.map { it.codigo }.toSet())
        assertNotEquals(otra[0].codigo, otra[1].codigo)
    }

    @Test fun `los textos de los recordatorios dicen cuando y donde`() {
        val e = evento("a", 5 * d)
        val (t1, c1) = textoDeRecordatorio(Recordatorio(e, TipoDeRecordatorio.UnDiaAntes, 4 * d), "8:00 p. m.")
        assertEquals("Mañana: Clásico Regio", t1)
        assertTrue(c1.contains("8:00 p. m.") && c1.contains("Arena Monterrey"))
        val (t2, c2) = textoDeRecordatorio(Recordatorio(e.copy(recinto = null), TipoDeRecordatorio.DosHorasAntes, 4 * d), "8:00 p. m.")
        assertEquals("En 2 horas: Clásico Regio", t2)
        assertFalse(c2.contains("null"))
    }

    @Test fun `la lista de eventos se guarda y se lee igual`() {
        val lista = listOf(evento("a", 5 * d), EventoRecordable("b", "Gala", 6 * d, null))
        assertEquals(lista, eventosDeJson(eventosAJson(lista)))
        assertTrue(eventosDeJson("no es json").isEmpty())
        assertTrue(eventosDeJson(null).isEmpty())
    }

    @Test fun `de la cartera solo salen eventos vigentes con boleto utilizable`() {
        fun ticket(status: String) = WalletTicket("t", "c", null, null, null, status, "k")
        fun wallet(id: String, estado: String?, inicioIso: String, vararg t: WalletTicket) =
            Wallet("P-$id", WalletEvent(id, "Evento $id", inicioIso, "Sede", status = estado), 15, t.toList())
        val ahora = FormatoEquipo.parseInstante("2026-12-20T12:00:00.000Z")!!
        val carteras = listOf(
            wallet("futuro", "PUBLISHED", "2026-12-25T20:00:00.000Z", ticket("SOLD")),
            wallet("cancelado", "CANCELLED", "2026-12-25T20:00:00.000Z", ticket("SOLD")),
            wallet("pasado", "PUBLISHED", "2026-12-01T20:00:00.000Z", ticket("SOLD")),
            wallet("sin-boleto", "PUBLISHED", "2026-12-26T20:00:00.000Z", ticket("TRANSFERRED")),
        )
        assertEquals(listOf("futuro"), eventosRecordables(carteras, ahora).map { it.id })
    }

    // ── Bloqueo de boletos ──

    @Test fun `el bloqueo solo pide desbloqueo si esta encendido y fuera de la gracia`() {
        val ahora = 1_000_000L
        assertFalse(hayQueDesbloquear(false, null, ahora))
        assertTrue(hayQueDesbloquear(true, null, ahora))
        assertFalse(hayQueDesbloquear(true, ahora - 60_000, ahora))
        assertTrue(hayQueDesbloquear(true, ahora - GRACIA_DEL_BLOQUEO_MS - 1, ahora))
        // Reloj que retrocedió: vuelve a pedir.
        assertTrue(hayQueDesbloquear(true, ahora + 10_000, ahora))
    }

    @Test fun `el texto del bloqueo guia a configurar el telefono`() {
        assertTrue(textoDelBloqueo(DisponibilidadDelBloqueo.SinConfigurar, false).contains("huella, rostro o PIN"))
        assertTrue(textoDelBloqueo(DisponibilidadDelBloqueo.Listo, true).startsWith("Encendido"))
        assertTrue(textoDelBloqueo(DisponibilidadDelBloqueo.Listo, false).startsWith("Apagado"))
    }
}
