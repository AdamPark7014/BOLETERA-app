package mx.boletera.mobile.ui.v4

import org.junit.Assert.assertEquals
import mx.boletera.mobile.data.PosFuncion
import mx.boletera.mobile.data.milisDeIso
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import java.util.TimeZone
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

    @Test
    fun sinNombreYSinSenalElFolioSeEnsenaUnaSolaVez() {
        // PIDE ID sin señal y sin titular: el nombre del veredicto ya es «Boleto BT-X9K2P7».
        assertTrue(nombreEsElFolio("Boleto BT-X9K2P7", "BT-X9K2P7"))
        assertTrue(nombreEsElFolio(" boleto bt-x9k2p7 ", "BT-X9K2P7"))
        // Con nombre de persona el folio chiquito sí se queda.
        assertFalse(nombreEsElFolio("Ana López Pérez", "BT-7K2M9"))
        assertFalse(nombreEsElFolio(null, "BT-7K2M9"))
        assertFalse(nombreEsElFolio("Boleto BT-7K2M9", null))
        assertFalse(nombreEsElFolio("Boleto BT-7K2M9", ""))
    }

    @Test
    fun laHoraDeLaFuncionVaEn24Horas() {
        val mx = TimeZone.getTimeZone("America/Mexico_City")
        // México es UTC−6 en diciembre.
        assertEquals("04:25", hora24(milisDeIso("2026-12-21T10:25:00Z")!!, mx))
        assertEquals("21:30", hora24(milisDeIso("2026-12-22T03:30:00Z")!!, mx))
        assertEquals("00:05", hora24(milisDeIso("2026-12-21T06:05:00Z")!!, mx))
        assertEquals("", fechaCorta24(null))
        assertEquals("", fechaCorta24("no es una fecha"))
        assertTrue(fechaCorta24("2026-12-21T10:25:00Z").endsWith("· 04:25"))
    }

    private fun funcion(id: String, inicio: String) = PosFuncion(id, "F$id", inicio, null, emptyList(), emptyList())

    @Test
    fun laFuncionDeHoyVaDestacadaYLasDemasCompactas() {
        val ahora = milisDeIso("2026-12-21T22:00:00Z")!! // 16:00 en México
        val hoy = funcion("hoy", "2026-12-22T02:00:00Z") // 20:00 de hoy en México
        val sig = funcion("sig", "2026-12-25T02:00:00Z")
        val (destacada, resto) = partirFuncionesParaElegir(listOf(hoy, sig), ahora)
        assertEquals("hoy", destacada?.id)
        assertEquals(listOf("sig"), resto.map { it.id })
    }

    @Test
    fun sinFuncionDeHoyNoHayDestacada() {
        val ahora = milisDeIso("2026-12-21T22:00:00Z")!!
        val a = funcion("a", "2026-12-25T02:00:00Z")
        val b = funcion("b", "2026-12-28T02:00:00Z")
        val (destacada, resto) = partirFuncionesParaElegir(listOf(a, b), ahora)
        assertNull(destacada)
        assertEquals(listOf("a", "b"), resto.map { it.id })
        val (ninguna, vacia) = partirFuncionesParaElegir(emptyList(), ahora)
        assertNull(ninguna)
        assertTrue(vacia.isEmpty())
    }

    @Test
    fun unaFuncionQueYaEmpezoEstaEnCursoYSeDestaca() {
        val ahora = milisDeIso("2026-12-22T03:00:00Z")!! // 21:00 en México
        val enCurso = funcion("curso", "2026-12-22T02:00:00Z") // empezó hace 1 h
        val (destacada, _) = partirFuncionesParaElegir(listOf(enCurso), ahora)
        assertEquals("curso", destacada?.id)
    }
}
