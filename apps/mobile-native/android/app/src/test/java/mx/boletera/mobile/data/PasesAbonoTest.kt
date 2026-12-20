package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PasesAbonoTest {
    private val ahora = FormatoEquipo.parseInstante("2026-12-20T20:00:00Z")!!

    @Test
    fun unaTemporadaFuturaDiceCuandoEmpieza() {
        val p = progresoDePase("2027-01-10T00:00:00Z", "2027-06-10T00:00:00Z", ahora)
        assertEquals(FaseDePase.PROXIMA, p.fase)
        assertEquals(0f, p.fraccion, 0.0001f)
        assertEquals("Empieza en 20 días", p.texto)
    }

    @Test
    fun unaTemporadaEnCursoMideElTiempoQueYaPaso() {
        val p = progresoDePase("2026-12-10T20:00:00Z", "2027-01-09T20:00:00Z", ahora)
        assertEquals(FaseDePase.EN_CURSO, p.fase)
        assertEquals(10f / 30f, p.fraccion, 0.001f)
        assertEquals("En curso · faltan 20 días", p.texto)
    }

    @Test
    fun terminadaYSinFechas() {
        assertEquals("Temporada terminada", progresoDePase("2026-01-01T00:00:00Z", "2026-06-01T00:00:00Z", ahora).texto)
        assertEquals(FaseDePase.SIN_FECHAS, progresoDePase(null, "2027-06-10T00:00:00Z", ahora).fase)
        assertEquals(FaseDePase.SIN_FECHAS, progresoDePase("2027-06-10T00:00:00Z", "2027-01-10T00:00:00Z", ahora).fase)
    }

    @Test
    fun elUltimoDiaDiceTerminaHoy() {
        val p = progresoDePase("2026-12-01T00:00:00Z", "2026-12-20T23:00:00Z", ahora)
        assertEquals("En curso · termina hoy", p.texto)
    }

    private fun abono(id: String, nombre: String, temporada: String? = null, sede: String? = null, precio: Double = 4800.0) = Abono(
        id = id, slug = null, nombre = nombre, descripcion = null, temporada = temporada, empieza = null, termina = null,
        precio = precio, moneda = "MXN", beneficios = emptyList(), sede = sede, agotado = false, numEventos = 3, eventos = emptyList(),
    )

    @Test
    fun losNombresRepetidosSeDistinguen() {
        val r = nombresDistinguidos(
            listOf(
                abono("1", "Abono General", temporada = "Temporada 2027"),
                abono("2", "abono general", temporada = null, sede = "Foro Sol"),
                abono("3", "Abono Palco"),
            ),
        )
        assertEquals("Abono General · Temporada 2027", r["1"])
        assertEquals("abono general · Foro Sol", r["2"])
        assertEquals("Abono Palco", r["3"])
    }

    @Test
    fun sinNadaQueLosDistinga_seUsaElPrecio() {
        val r = nombresDistinguidos(listOf(abono("1", "Abono", precio = 4800.0), abono("2", "Abono", precio = 6200.0)))
        assertTrue(r["1"]!!.endsWith("$4,800.00"))
        assertTrue(r["2"]!!.endsWith("$6,200.00"))
    }
}
