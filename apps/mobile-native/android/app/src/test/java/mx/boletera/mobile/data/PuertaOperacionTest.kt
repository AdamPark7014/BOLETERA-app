package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Puerta: qué hace con varios QR a la vez y cuándo sigue validando con la lista del teléfono (sin señal o con el servidor caído). */
class PuertaOperacionTest {

    private fun falla(codigo: Int, cuerpo: String = "") =
        interpretarErrorEscaneo(ApiException(codigo, cuerpo.ifBlank { "HTTP $codigo" }, body = cuerpo)) as ResultadoPuerta.Aviso

    // ── Servidor caído: la puerta no se detiene ──

    @Test
    fun servidorCaido_5xx_seSigueConLaListaDelTelefono() {
        for (c in listOf(500, 502, 503, 504, 429)) {
            val r = falla(c)
            assertEquals("HTTP $c", TipoErrorPersonal.OTRO, r.tipo)
            assertTrue("HTTP $c", r.servidor)
            assertTrue("HTTP $c", r.sePuedeValidarEnElTelefono)
            assertTrue(r.detalle.contains("no se marcó", ignoreCase = true))
        }
    }

    @Test
    fun sinSenal_tambienSeSigueConLaLista() {
        val r = falla(0)
        assertEquals(TipoErrorPersonal.SIN_SENAL, r.tipo)
        assertTrue(r.sePuedeValidarEnElTelefono)
    }

    @Test
    fun sinPermisoOSesionVencida_noSeValidaEnElTelefono() {
        assertFalse(falla(403, """{"message":"Forbidden resource"}""").sePuedeValidarEnElTelefono)
        assertFalse(falla(401, """{"message":"Unauthorized"}""").sePuedeValidarEnElTelefono)
    }

    @Test
    fun unAvisoComun_noSePuedeValidarEnElTelefono() {
        assertFalse(ResultadoPuerta.Aviso("CÓDIGO NO VÁLIDO", "x", TipoErrorPersonal.OTRO).sePuedeValidarEnElTelefono)
    }

    // ── Varios QR en el cuadro ──

    @Test
    fun fotograma_sinQr_oConTextoVacio_esNada() {
        assertEquals(LecturaDeFotograma.Nada, interpretarFotograma(emptyList()))
        assertEquals(LecturaDeFotograma.Nada, interpretarFotograma(listOf(null, "  ", "")))
    }

    @Test
    fun fotograma_conUnQr_loValida_aunqueSalgaRepetido() {
        assertEquals(LecturaDeFotograma.Uno("""{"v":1}"""), interpretarFotograma(listOf("""{"v":1}""")))
        assertEquals(LecturaDeFotograma.Uno("BLT-1"), interpretarFotograma(listOf("BLT-1", " BLT-1 ", null)))
    }

    @Test
    fun fotograma_conDosBoletosDistintos_noAdivinaCual() {
        assertEquals(LecturaDeFotograma.Varios, interpretarFotograma(listOf("BLT-1", "BLT-2")))
        assertEquals(LecturaDeFotograma.Varios, interpretarFotograma(listOf("BLT-1", null, "BLT-2", "BLT-1")))
    }

    @Test
    fun avisoDeVariosQr_diceQueHacer() {
        assertTrue(AVISO_VARIOS_QR.contains("un solo boleto"))
    }

    // ── «No pasa · deshacer entrada» ──

    private fun boleto(nota: String? = null) = PuertaBoleto("BT-1", null, null, null, null, "Ana", "General", null, nota)

    @Test
    fun noPasa_seOfreceCuandoUnaPersonaTieneQueDecidir() {
        // Pase sin señal que no se pudo comprobar = PIDE ID; pase con franja de revisión.
        val pideId = ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto(), sinRed = true, firmaVerificada = false)
        val franja = ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto(nota = "Credencial INAPAM vigente"))
        assertTrue(ReglasVeredicto.puedeNoPasar(pideId))
        assertTrue(ReglasVeredicto.puedeNoPasar(franja))
    }

    @Test
    fun noPasa_noSeOfreceEnUnPaseLimpio_unaSalida_niUnRechazo() {
        assertFalse(ReglasVeredicto.puedeNoPasar(ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto())))
        assertFalse(ReglasVeredicto.puedeNoPasar(ResultadoPuerta.Pase(AccionPuerta.SALIDA, boleto(nota = "Revisar"))))
        assertFalse(ReglasVeredicto.puedeNoPasar(ResultadoPuerta.Rechazo("YA ENTRÓ", "d", null, "BT-1")))
        assertFalse(ReglasVeredicto.puedeNoPasar(ResultadoPuerta.Aviso("SIN SEÑAL", "x", TipoErrorPersonal.SIN_SENAL)))
    }
}
