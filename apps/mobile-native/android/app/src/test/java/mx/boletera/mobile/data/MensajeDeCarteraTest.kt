package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Test

/** Al pedir los boletos de una orden sin el correo confirmado se dice eso, no «no es de esta cuenta». */
class MensajeDeCarteraTest {

    @Test
    fun sinCorreoConfirmadoSeDiceQueHacer() {
        val cuerpo = """{"statusCode":403,"code":"EMAIL_NOT_VERIFIED","message":"Confirma tu correo."}"""
        assertEquals("Confirma tu correo.", mensajeDeError(403, cuerpo))
    }

    @Test
    fun otroRechazoSigueDiciendoQueNoEsDeLaCuenta() {
        for (cuerpo in listOf("""{"statusCode":403,"message":"No"}""", "", "<html>")) {
            assertEquals("Este boleto no es de esta cuenta. Revisa el código de la orden.", mensajeDeError(403, cuerpo))
        }
    }
}
