package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Paridad con iOS (PU6-02): En vivo tiene UNA sola base. «Dentro ahora» = han entrado − han salido, y lo de este teléfono
 * que el servidor aún no cuenta ya va sumado y se dice.
 */
class PuertaCifrasEnVivoTest {

    private fun enVivo(entraron: Int = 100, salieron: Int = 30, esperados: Int = 500, puertas: List<PuertaPorPuerta> = emptyList()) =
        PuertaEnVivo(
            entraron = entraron, esperados = esperados, faltan = esperados - entraron, dentro = entraron - salieron,
            salieron = salieron, ultimosDiezMin = 0, porMinuto = List(10) { 0 }, porPuerta = puertas,
        )

    @Test fun dentroEsEntraronMenosSalieronConLoDeEsteTelefonoSumado() {
        val c = cifrasEnVivo(enVivo(100, 30), ConteoDeCola(entradas = 4, salidas = 1))
        assertEquals(104, c.entraron)
        assertEquals(31, c.salieron)
        assertEquals(c.entraron - c.salieron, c.dentro)
        assertEquals(73, c.dentro)
    }

    @Test fun sinNadaPendienteSonLasCifrasDelServidor() {
        val c = cifrasEnVivo(enVivo(100, 30), ConteoDeCola())
        assertEquals(100, c.entraron)
        assertEquals(30, c.salieron)
        assertEquals(70, c.dentro)
        assertNull(c.rotulo)
    }

    @Test fun elRotuloDiceCuantosFaltanPorConfirmar() {
        assertEquals("Incluye 5 sin confirmar", cifrasEnVivo(enVivo(), ConteoDeCola(4, 1)).rotulo)
        assertEquals("Incluye 1,200 sin confirmar", rotuloSinConfirmar(1200))
        assertNull(rotuloSinConfirmar(0))
    }

    @Test fun dentroNuncaBajaDeCeroYFaltanNuncaEsNegativo() {
        val c = cifrasEnVivo(enVivo(entraron = 10, salieron = 40, esperados = 8), ConteoDeCola())
        assertEquals(0, c.dentro)
        assertEquals(0, c.faltan)
        assertEquals(1f, c.avance, 0.0001f)
    }

    @Test fun faltanMasEntraronSonLosEsperadosMientrasNoSePasen() {
        val c = cifrasEnVivo(enVivo(entraron = 120, esperados = 500), ConteoDeCola(entradas = 3))
        assertEquals(500, c.entraron + c.faltan)
        assertEquals(123f / 500f, c.avance, 0.0001f)
    }

    @Test fun sinEsperadosElAvanceEsCero() {
        assertEquals(0f, cifrasEnVivo(enVivo(entraron = 5, esperados = 0), ConteoDeCola()).avance, 0f)
    }

    @Test fun esteAparatoEsUnaFilaMasSoloSiHayPendientes() {
        val puertas = listOf(PuertaPorPuerta("Puerta 1", 60, 10, 50), PuertaPorPuerta("Puerta 2", 40, 20, 20))
        assertEquals(2, cifrasEnVivo(enVivo(puertas = puertas), ConteoDeCola()).filas.size)
        val c = cifrasEnVivo(enVivo(puertas = puertas), ConteoDeCola(entradas = 2, salidas = 1))
        assertEquals(3, c.filas.size)
        val fila = c.filas.last()
        assertTrue(fila.esteAparato)
        assertEquals(1, fila.dentro)
        assertEquals("Entraron 2 · Salieron 1 · Dentro +1", renglonDePuerta(fila))
    }

    @Test fun cadaFilaDePuertaDiceTodoConRotulo() {
        assertEquals("Entraron 5 · Salieron 1 · Dentro 4", renglonDePuerta(FilaDePuertaEnVivo("Puerta 1", 5, 1, 4)))
        assertEquals("Entraron 1,200 · Salieron 0 · Dentro 1,200", renglonDePuerta(FilaDePuertaEnVivo("Norte", 1200, 0, 1200)))
    }

    @Test fun conSignoUsaMasYMenosReales() {
        assertEquals("+2", conSigno(2))
        assertEquals("−1", conSigno(-1))
        assertEquals("0", conSigno(0))
    }

    @Test fun laColaSeCuentaPorModo() {
        val cola = listOf(
            EscaneoLocal(1L, "a", ModoPuerta.ENTRADA),
            EscaneoLocal(2L, "b", ModoPuerta.ENTRADA),
            EscaneoLocal(3L, "c", ModoPuerta.SALIDA),
        )
        val c = conteoDeCola(cola)
        assertEquals(2, c.entradas)
        assertEquals(1, c.salidas)
        assertEquals(3, c.total)
        assertEquals(ConteoDeCola(3, 1), c.con(ModoPuerta.ENTRADA))
        assertEquals(ConteoDeCola(2, 2), c.con(ModoPuerta.SALIDA))
    }
}
