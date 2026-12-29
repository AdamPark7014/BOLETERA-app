package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/** Las cifras salen de correr el motor de la web (`lugares-zona.ts`) con estas mismas zonas: el plano debe ser el mismo. */
class LugaresDeZonaTest {

    private val foco = FocoDeLugares(-1000.0, -400.0, 2000.0, 800.0)
    private fun rect(x0: Float, y0: Float, x1: Float, y1: Float) = floatArrayOf(x0, y0, x1, y0, x1, y1, x0, y1)

    /** Centro del lugar `i`. */
    private fun LugaresDeZona.centro(i: Int) = (trazos[i * 4] + trazos[i * 4 + 2]) / 2 to (trazos[i * 4 + 1] + trazos[i * 4 + 3]) / 2

    private fun revisar(l: LugaresDeZona, total: Int, paso: Float, tramos: Int, primero: Pair<Float, Float>, ultimo: Pair<Float, Float>) {
        assertEquals(total, l.total)
        assertEquals(paso, l.paso, 0.01f)
        assertEquals(tramos, l.tramos.size)
        assertEquals(total, l.tramos.sumOf { it.cuantos })
        assertEquals(primero.first, l.centro(0).first, 0.1f)
        assertEquals(primero.second, l.centro(0).second, 0.1f)
        assertEquals(ultimo.first, l.centro(total - 1).first, 0.1f)
        assertEquals(ultimo.second, l.centro(total - 1).second, 0.1f)
    }

    @Test
    fun `una grada recta sale igual que en la web`() {
        val l = lugaresDeZona(ZonaConCupo(rect(-1000f, 500f, 1000f, 850f), 901, grada = true), foco)!!
        revisar(l, 901, 21.2121f, 44, -973.788f to 515.909f, 973.788f to 834.091f)
        assertNull(l.rotulo)
    }

    @Test
    fun `una zona a un lado de la pista acomoda sus filas de ese lado y sin pasillos`() {
        val l = lugaresDeZona(ZonaConCupo(rect(1100f, -400f, 1500f, 400f), 300, grada = false), foco)!!
        revisar(l, 300, 26.6667f, 10, 1120f to -386.667f, 1480f to 386.667f)
    }

    @Test
    fun `un anillo va en arcos y su nombre queda dentro de el`() {
        val angulos = List(49) { 0.01 + (PI * 2 - 0.02) * it / 48 }
        val puntos = angulos.flatMap { listOf(1130 * cos(it), 1130 * sin(it)) } + angulos.asReversed().flatMap { listOf(800 * cos(it), 800 * sin(it)) }
        val z = ZonaConCupo(FloatArray(puntos.size) { puntos[it].toFloat() }, 1361, grada = true)
        val l = lugaresDeZona(z, FocoDeLugares(-100.0, -100.0, 200.0, 200.0))!!
        revisar(l, 1361, 27.5f, 128, 818.062f to 64.812f, 1108.118f to -52.805f)
        assertEquals(7.119f, l.rotulo!!.first, 0.1f)
        assertEquals(-964.974f, l.rotulo!!.second, 0.1f)
    }

    @Test
    fun `sin cupo o sin contorno no se dibuja nada`() {
        assertNull(lugaresDeZona(ZonaConCupo(rect(0f, 0f, 10f, 10f), 0, false), foco))
        assertNull(lugaresDeZona(ZonaConCupo(floatArrayOf(0f, 0f), 10, false), foco))
        assertNull(lugaresDeZona(ZonaConCupo(rect(0f, 0f, 10f, 0f), 10, false), foco))
    }

    @Test
    fun `solo se dibujan en planos sin ninguna butaca`() {
        assertTrue(MapaDePrueba.mapa().lugares.isEmpty())
        val s = MapaDePrueba.snapshot("stage")
        val sinButacas = org.json.JSONArray()
        val todas = s.getJSONArray("sections")
        for (i in 0 until todas.length()) if (todas.getJSONObject(i).optString("slug") == "pista") sinButacas.put(todas.getJSONObject(i))
        s.put("sections", sinButacas)
        val m = parseMapaRecinto(s)!!
        assertNotNull(m.lugares.single())
        assertEquals(500, m.lugares.single()!!.total)
    }
}
