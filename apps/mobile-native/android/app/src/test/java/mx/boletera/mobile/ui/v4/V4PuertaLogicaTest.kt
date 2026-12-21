package mx.boletera.mobile.ui.v4

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Lógica pura de Puerta v4: la puerta en su renglón, el cartel de «PUERTA EQUIVOCADA» y las iniciales del avatar. */
class V4PuertaLogicaTest {
    @Test
    fun laPuertaDeYaEntroVaEnSuPropioRenglon() {
        val (arriba, puerta) = partirEntradaPrevia("Entró a las 9:37 p. m. · hace 4 min · Puerta Norte")
        assertEquals("Entró a las 9:37 p. m. · hace 4 min", arriba)
        assertEquals("Puerta Norte", puerta)
    }

    @Test
    fun sinPuertaTodoQuedaEnElPrimerRenglon() {
        val (arriba, puerta) = partirEntradaPrevia("Entró a las 9:37 p. m. · hace 4 min")
        assertEquals("Entró a las 9:37 p. m. · hace 4 min", arriba)
        assertNull(puerta)
        val (solo, sinPuerta) = partirEntradaPrevia("hace 4 min")
        assertEquals("hace 4 min", solo)
        assertNull(sinPuerta)
    }

    @Test
    fun conDosPartesLaSegundaEsLaPuertaSiNoEsHoraNiCuando() {
        val (arriba, puerta) = partirEntradaPrevia("hace 4 min · Puerta Sur")
        assertEquals("hace 4 min", arriba)
        assertEquals("Puerta Sur", puerta)
    }

    @Test
    fun elCartelDePuertaEquivocadaNoRepiteLaPalabra() {
        assertEquals("Puerta Sur", rotuloDePuerta("Sur"))
        assertEquals("Puerta Sur", rotuloDePuerta("puerta Sur"))
        assertEquals("Puerta Sur", rotuloDePuerta("  Puerta Sur "))
        assertEquals("", rotuloDePuerta("  "))
    }

    @Test
    fun lasInicialesSonDosLetrasEnMayusculas() {
        assertEquals("LM", inicialesDeAvatar("luis martínez pérez"))
        assertEquals("AC", inicialesDeAvatar("ana@correo.mx"))
        assertEquals("?", inicialesDeAvatar(null))
        assertEquals("?", inicialesDeAvatar("   "))
    }
}
