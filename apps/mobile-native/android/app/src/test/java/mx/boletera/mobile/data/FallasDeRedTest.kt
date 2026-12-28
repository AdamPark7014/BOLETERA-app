package mx.boletera.mobile.data

import java.io.IOException
import java.net.UnknownHostException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ronda 5 del capataz (COMP-A4-01, 02 y 03): sin señal y error del servidor no son lo mismo y nunca se ve inglés crudo. */
class FallasDeRedTest {
    @Test fun sinRedEsSinSenal() {
        assertEquals(CausaDeFalla.SIN_SENAL, causaDeFalla(UnknownHostException("x")))
        assertEquals(CausaDeFalla.SIN_SENAL, causaDeFalla(IOException("timeout")))
        assertEquals(CausaDeFalla.SIN_SENAL, causaDeFalla(ApiException(0, "Sin conexión")))
    }

    @Test fun unQuinientosNoEsSinSenal() {
        assertEquals(CausaDeFalla.SERVIDOR, causaDeFalla(ApiException(500, "x")))
        assertEquals(CausaDeFalla.SERVIDOR, causaDeFalla(ApiException(503, "x")))
        assertEquals(CausaDeFalla.SERVIDOR, causaDeFalla(WalletException("x", 502)))
    }

    @Test fun unCuatrocientosUnoEsLaSesion() {
        assertEquals(CausaDeFalla.SESION, causaDeFalla(ApiException(401, "x")))
        assertEquals(CausaDeFalla.SESION, causaDeFalla(WalletException("x", 401)))
    }

    @Test fun elCuerpoCrudoDeUnQuinientosNuncaLlegaALaPantalla() {
        val e = ApiClient.parseError(500, """{"statusCode":500,"message":"Internal server error"}""")
        assertEquals("El servidor no responde. Inténtalo en un momento.", e.message)
        // Aunque el servidor mande un texto en español en un 5xx, la app dice el suyo.
        val e2 = ApiClient.parseError(502, """{"message":"Bad Gateway"}""")
        assertFalse(e2.message, e2.message.contains("Gateway"))
    }

    @Test fun losTextosPorOmisionDelServidorSeTraducen() {
        assertEquals("No encontramos eso.", ApiClient.parseError(404, """{"message":"Not Found"}""").message)
        assertEquals("No tienes permiso para esto.", ApiClient.parseError(403, """{"message":"Forbidden"}""").message)
        assertEquals("Tu sesión venció. Vuelve a entrar.", ApiClient.parseError(401, """{"message":"Unauthorized"}""").message)
        assertEquals("Revisa los datos e inténtalo de nuevo.", ApiClient.parseError(400, """{"message":["email must be an email"]}""").message)
    }

    @Test fun elMensajePropioDelServidorEnEspanolSeRespeta() {
        assertEquals("Ese código ya no sirve.", ApiClient.parseError(409, """{"message":"Ese código ya no sirve."}""").message)
    }

    @Test fun lasFrasesSiempreTerminanEnPunto() {
        assertEquals("El servidor no responde.", conPunto("El servidor no responde"))
        assertEquals("Listo.", conPunto("Listo."))
        assertEquals("¿Seguro?", conPunto("¿Seguro?"))
    }

    @Test fun elTextoDeFallaDistingueLaCausa() {
        assertTrue(textoDeFalla(IOException(), "buscar").startsWith("Sin señal"))
        val srv = textoDeFalla(ApiException(500, "x"), "buscar")
        assertTrue(srv, srv.startsWith("No pudimos buscar"))
        assertFalse(srv, srv.contains("Sin señal"))
        assertTrue(textoDeFalla(ApiException(401, "x"), "buscar").contains("sesión venció"))
    }

    @Test fun elAvisoDeCopiasDiceUnaSolaCosaPorCausa() {
        assertEquals("Sin señal · tus boletos siguen funcionando", avisoDeCopias(CausaDeFalla.SIN_SENAL))
        assertTrue(avisoDeCopias(CausaDeFalla.SERVIDOR).startsWith("No pudimos actualizar tus boletos"))
        assertFalse(avisoDeCopias(CausaDeFalla.SERVIDOR).contains("Sin señal"))
    }

    // ── El candado del entorno de prueba no es la API ──

    private val candado = """{"message":"Entorno de prueba: inicia sesión en /_acceso"}"""

    @Test fun unCuatrocientosUnoDelCandadoNoEsLaSesionNiLaContrasena() {
        assertTrue(esBloqueoDeEntorno(401, candado))
        val e = ApiClient.parseError(401, candado)
        assertEquals(503, e.code) // no es 401: no cierra la sesión ni gasta el token de renovación
        assertEquals(CODIGO_ENTORNO_BLOQUEADO, e.errorCode)
        assertEquals("No pudimos conectar con Black Ticket. Intenta en un momento.", e.message)
        assertEquals(CausaDeFalla.SERVIDOR, causaDeFalla(e))
        assertEquals(MENSAJE_SIN_CONEXION_CON_BT, textoDeFalla(e, "cargar tus boletos"))
    }

    @Test fun unCuatrocientosUnoDeUnaPaginaHtmlTampocoEsLaApi() {
        assertTrue(esBloqueoDeEntorno(401, "<html><body>Acceso</body></html>"))
        assertEquals(503, ApiClient.parseError(401, "<html>login</html>").code)
        assertTrue(esBloqueoDeEntorno(401, """{"detalle":"ir a /_acceso"}"""))
    }

    @Test fun unCuatrocientosUnoDeLaApiDeVerdadSigueSiendoLaSesion() {
        val nest = """{"statusCode":401,"message":"Invalid credentials","error":"Unauthorized"}"""
        assertFalse(esBloqueoDeEntorno(401, nest))
        assertEquals(401, ApiClient.parseError(401, nest).code)
        assertFalse(esBloqueoDeEntorno(401, """{"message":"Unauthorized"}"""))
        assertFalse(esBloqueoDeEntorno(401, ""))
        assertFalse(esBloqueoDeEntorno(401, null))
        // Solo el 401 cuenta: un 403 o un 404 con ese texto se tratan como siempre.
        assertFalse(esBloqueoDeEntorno(403, candado))
        assertEquals(403, ApiClient.parseError(403, candado).code)
    }

    @Test fun unaRutaQueElServidorNoTieneSeExplica() {
        val falta = ApiClient.parseError(404, """{"statusCode":404,"message":"Cannot POST /api/v1/admin/media/images","error":"Not Found"}""")
        assertEquals(FUNCION_QUE_FALTA, falta.message)
        assertEquals(FUNCION_QUE_FALTA, errorParaPersonal(falta).mensaje)
        assertEquals(FUNCION_QUE_FALTA, clasificarError(falta).mensaje)
        assertEquals("No encontramos eso.", ApiClient.parseError(404, """{"message":"Cannot void order"}""").message)
    }

    @Test fun alEntrarConCodigoElCandadoDiceNoPudimosConectar() {
        val e = ApiClient.parseError(401, candado)
        assertEquals(MENSAJE_SIN_CONEXION_CON_BT, errorDeCodigo(e).mensaje)
        // Y no el «No podemos mandar códigos» de un 503 de la API.
        assertFalse(errorDeCodigo(e).mensaje.contains("códigos"))
    }
}
