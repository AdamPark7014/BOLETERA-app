package mx.boletera.mobile.ui.puerta

import mx.boletera.mobile.data.AccionPuerta
import mx.boletera.mobile.data.PuertaBoleto
import mx.boletera.mobile.data.ResultadoPuerta
import mx.boletera.mobile.data.TipoErrorPersonal
import mx.boletera.mobile.data.TonoVeredicto
import mx.boletera.mobile.data.presentacionDePase
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Revisión de los cinco veredictos de la puerta (capataz r4, ronda 5): PASE, SALIDA, RECHAZO, AVISO y YA ENTRÓ.
 * La regla: verde solo si de verdad pasa y se pudo comprobar; ámbar si falló la señal o no se pudo comprobar el código;
 * rojo si el boleto no pasa; y un RECHAZO nunca se cierra solo.
 */
class VeredictosPuertaTest {
    private fun boleto(nota: String? = null) = PuertaBoleto("BT-1", "A", "3", "12", "Rock", "Ana", "General", null, nota)

    @Test fun elPaseConSenalEsVerdeYSeCierraSolo() {
        listOf(AccionPuerta.ENTRADA, AccionPuerta.SALIDA, AccionPuerta.REINGRESO).forEach { accion ->
            val r = ResultadoPuerta.Pase(accion, boleto())
            assertEquals(TonoVeredicto.VERDE, tonoDeResultado(r))
            assertEquals(accion.titulo, presentacionDePase(r).palabra)
            assertEquals(2500L, duracionDelVeredicto(r))
        }
        assertEquals("PASE", AccionPuerta.ENTRADA.titulo)
        assertEquals("SALIDA", AccionPuerta.SALIDA.titulo)
    }

    @Test fun unPaseConAlgoQueRevisarDuraMasPeroSigueVerde() {
        val r = ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto(nota = "Credencial INAPAM vigente"))
        assertEquals(TonoVeredicto.VERDE, tonoDeResultado(r))
        assertEquals(4000L, duracionDelVeredicto(r))
    }

    @Test fun sinSenalYSinPoderComprobarElCodigoNuncaEsVerde() {
        val r = ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto(), sinRed = true, firmaVerificada = false, listaMs = 1_000L)
        assertEquals(TonoVeredicto.AMBAR, tonoDeResultado(r))
        assertEquals("PASE · SIN VERIFICAR", presentacionDePase(r).completa)
        assertEquals(4000L, duracionDelVeredicto(r))
    }

    @Test fun sinSenalConElCodigoComprobadoSiEsVerdeYDiceQueSeComprobo() {
        val r = ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto(), sinRed = true, firmaVerificada = true, listaMs = 1_000L)
        assertEquals(TonoVeredicto.VERDE, tonoDeResultado(r))
        assertTrue(presentacionDePase(r).explicacion!!.contains("se comprobó"))
    }

    @Test fun elRechazoYaEntroEsRojoYNuncaSeCierraSolo() {
        val r = ResultadoPuerta.Rechazo("YA ENTRÓ", "Este boleto ya se usó.", "Posible reventa o copia.", "BT-1", yaEntro = true)
        assertEquals(TonoVeredicto.ROJO, tonoDeResultado(r))
        assertNull(duracionDelVeredicto(r))
    }

    @Test fun elAvisoEsAmbarYSeCierraEnCuatroSegundos() {
        TipoErrorPersonal.values().forEach { tipo ->
            val r = ResultadoPuerta.Aviso("SIN SEÑAL", "No se marcó.", tipo)
            assertEquals(TonoVeredicto.AMBAR, tonoDeResultado(r))
            assertEquals(4000L, duracionDelVeredicto(r))
        }
    }

    @Test fun elBotonDeEntradaYSalidaTienenColoresDistintosYLegibles() {
        val teal = fondoDelModo(mx.boletera.mobile.data.ModoPuerta.ENTRADA)
        val azul = fondoDelModo(mx.boletera.mobile.data.ModoPuerta.SALIDA)
        assertTrue(teal != azul)
        // Texto blanco sobre cada uno: al menos 4.5:1.
        listOf(teal, azul).forEach {
            assertTrue(mx.boletera.mobile.ui.comprador.contrasteRelativo(androidx.compose.ui.graphics.Color.White, it) >= 4.5)
        }
    }
}
