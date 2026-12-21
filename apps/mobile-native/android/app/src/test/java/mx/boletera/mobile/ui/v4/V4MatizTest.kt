package mx.boletera.mobile.ui.v4

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/** El matiz que se lee del arte cuando el API todavía no manda `eventHue`: el del fondo, no el de la piel ni el del blanco/negro. */
class V4MatizTest {
    private fun pixeles(vararg grupos: Pair<Int, Int>): IntArray = grupos.flatMap { (color, veces) -> List(veces) { color } }.toIntArray()

    private val azul = 0xFF2F6BFF.toInt()
    private val piel = 0xFFE0A98A.toInt()
    private val blanco = 0xFFFFFFFF.toInt()
    private val negro = 0xFF000000.toInt()
    private val gris = 0xFF808080.toInt()
    private val rojo = 0xFFD62828.toInt()

    @Test
    fun ganaElColorDelFondoAunqueHayaPielYBlanco() {
        val matiz = V4Matiz.dominante(pixeles(azul to 400, piel to 600, blanco to 300, negro to 200, rojo to 80))
        assertNotNull(matiz)
        // Azul vivo: cerca de 223°.
        assertEquals(223f, matiz!!, 12f)
    }

    @Test
    fun unArteGrisNoTieneMatiz() {
        assertNull(V4Matiz.dominante(pixeles(gris to 900, blanco to 100, negro to 100)))
        assertNull(V4Matiz.dominante(IntArray(0)))
    }

    @Test
    fun elRojoQueCruzaElCeroNoSeVaALaMitad() {
        val rojoMagenta = 0xFFD92635.toInt() // 355°
        val rojoNaranja = 0xFFD92D26.toInt() // 2°
        val matiz = V4Matiz.dominante(pixeles(rojoMagenta to 600, rojoNaranja to 300))
        assertNotNull(matiz)
        // Entre 355° y 2°: cerca de 358°, nunca cerca de 180°.
        val m = matiz!!
        assertEquals(true, m >= 350f || m <= 8f)
    }
}
