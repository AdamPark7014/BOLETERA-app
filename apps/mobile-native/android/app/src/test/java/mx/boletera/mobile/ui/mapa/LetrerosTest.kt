package mx.boletera.mobile.ui.mapa

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Random
import kotlin.math.abs

/** Los letreros del mapa: completos, sin encimarse, dentro de su zona y del marco. */
class LetrerosTest {

    private fun variante(ancho: Float, alto: Float = 16f, texto: String = "x") = VarianteLetrero(listOf(texto), ancho, alto)

    private fun candidato(
        clave: String, x: Float, y: Float, prioridad: Float,
        caja: Float = 200f, vararg variantes: VarianteLetrero,
    ) = CandidatoLetrero(clave, x, y, prioridad, caja, caja, variantes.toList())

    @Test
    fun `entre dos letreros que chocan se queda el de mayor prioridad`() {
        val r = colocarLetreros(
            listOf(
                candidato("barata", 100f, 100f, 1f, 200f, variante(80f)),
                candidato("elegida", 110f, 104f, 1000f, 200f, variante(80f)),
            ),
            400f, 400f,
        )
        assertEquals(listOf("elegida"), r.map { it.clave })
    }

    @Test
    fun `si el nombre completo no cabe en su zona se usa la forma corta`() {
        val r = colocarLetreros(
            listOf(candidato("z", 100f, 100f, 1f, 50f, variante(120f, texto = "Platea Preferente 108"), variante(40f, texto = "108"))),
            400f, 400f,
        )
        assertEquals(1, r.size)
        assertEquals(1, r[0].variante)
    }

    @Test
    fun `si ninguna forma cabe, la zona se queda sin letrero`() {
        val r = colocarLetreros(listOf(candidato("z", 100f, 100f, 1f, 20f, variante(120f), variante(60f))), 400f, 400f)
        assertTrue(r.isEmpty())
    }

    @Test
    fun `un letrero que se saldria del marco no se pone`() {
        val r = colocarLetreros(listOf(candidato("z", 10f, 100f, 1f, 200f, variante(80f))), 400f, 400f)
        assertTrue(r.isEmpty())
    }

    @Test
    fun `lo reservado, como el letrero del escenario, no se tapa`() {
        val r = colocarLetreros(
            listOf(candidato("z", 100f, 100f, 1f, 200f, variante(80f))),
            400f, 400f,
            reservas = listOf(ReservaLetrero(100f, 100f, 90f, 20f)),
        )
        assertTrue(r.isEmpty())
    }

    @Test
    fun `al chocar, la zona prueba la forma mas corta antes de rendirse`() {
        val r = colocarLetreros(
            listOf(
                candidato("a", 100f, 100f, 10f, 200f, variante(90f)),
                // Choca con la forma larga, pero la corta cabe al lado.
                candidato("b", 165f, 100f, 1f, 200f, variante(90f), variante(30f)),
            ),
            400f, 400f,
            separacion = 4f,
        )
        assertEquals(2, r.size)
        assertEquals(1, r.first { it.clave == "b" }.variante)
    }

    @Test
    fun `con cien letreros revueltos ninguno se encima ni se sale del marco`() {
        val azar = Random(42)
        val candidatos = (0 until 100).map { i ->
            candidato(
                "z$i", azar.nextFloat() * 400f, azar.nextFloat() * 300f, azar.nextFloat() * 100f, 120f,
                variante(60f + azar.nextFloat() * 30f), variante(30f),
            )
        }
        val sep = 3f
        val r = colocarLetreros(candidatos, 400f, 300f, separacion = sep, margenMarco = 2f)
        assertTrue(r.isNotEmpty())
        for (a in r) {
            assertTrue(a.x - a.ancho / 2f >= 2f - 0.001f && a.x + a.ancho / 2f <= 398f + 0.001f)
            assertTrue(a.y - a.alto / 2f >= 2f - 0.001f && a.y + a.alto / 2f <= 298f + 0.001f)
        }
        for (i in r.indices) for (j in i + 1 until r.size) {
            val a = r[i]; val b = r[j]
            val encima = abs(a.x - b.x) < (a.ancho + b.ancho) / 2f + sep && abs(a.y - b.y) < (a.alto + b.alto) / 2f + sep
            assertTrue("${a.clave} y ${b.clave} se encimaron", !encima)
        }
        // Cada zona tiene a lo mas un letrero.
        assertEquals(r.size, r.map { it.clave }.distinct().size)
    }

    @Test
    fun `sin candidatos no hay letreros`() {
        assertTrue(colocarLetreros(emptyList(), 100f, 100f).isEmpty())
        assertNull(colocarLetreros(emptyList(), 100f, 100f).firstOrNull())
    }
}
