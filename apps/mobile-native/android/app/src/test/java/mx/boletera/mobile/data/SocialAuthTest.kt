package mx.boletera.mobile.data

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.IOException

/** Entrar con Google: el orden del flujo, el reintento y cada código de error en palabras. */
class SocialAuthTest {

    private fun api(code: Int, errorCode: String?, mensaje: String = "texto del servidor") =
        ApiClient.parseError(
            code,
            """{"statusCode":$code,${if (errorCode != null) """"code":"$errorCode",""" else ""}"message":"$mensaje"}""",
        )

    private val acceso = AccesoSocial(cuentaNueva = false, contrasenaQuitada = false)

    // ── Leer respuestas ──

    @Test
    fun leeElAvisoDeLaContrasenaQuitadaYDeLaCuentaNueva() {
        val a = parseAccesoSocial("""{"accessToken":"x","user":{"id":"u"},"isNewAccount":true,"passwordRemoved":true}""")
        assertTrue(a.cuentaNueva)
        assertTrue(a.contrasenaQuitada)
        val b = parseAccesoSocial("""{"accessToken":"x","user":{"id":"u"}}""")
        assertFalse(b.cuentaNueva)
        assertFalse(b.contrasenaQuitada)
    }

    @Test
    fun elNonceSeUsaTalCualYUnaRespuestaSinNonceEsUnError() {
        assertEquals("N-123_abc", parseNonce("""{"nonce":"N-123_abc","expiresInSeconds":600}"""))
        try {
            parseNonce("""{"expiresInSeconds":600}""")
            fail("debía fallar")
        } catch (_: IllegalStateException) {
        }
    }

    // ── Códigos de error ──

    @Test
    fun losNonceYElTokenGastadosPidenOtroIntento() {
        listOf("NONCE_INVALID", "NONCE_MISMATCH", "NONCE_REQUIRED", "INVALID_NONCE", "ID_TOKEN_REUSED", "ID_TOKEN_EXPIRED").forEach {
            assertTrue(it, ErroresSociales.esReintentable(it))
            assertTrue(it, ErroresSociales.deApi(api(401, it)).reintentable)
        }
        assertFalse(ErroresSociales.esReintentable("LINK_REQUIRES_PASSWORD"))
        assertFalse(ErroresSociales.esReintentable(null))
    }

    @Test
    fun cadaCodigoTieneSuMensajeHumano() {
        val casos = mapOf(
            "LINK_REQUIRES_PASSWORD" to 409,
            "AMBIGUOUS_EMAIL" to 409,
            "EMAIL_NOT_VERIFIED" to 401,
            "IDENTITY_CONFLICT" to 409,
            "IDENTITY_TAKEN" to 409,
            "ACCOUNT_INACTIVE" to 401,
            "EMAIL_REQUIRED" to 400,
            "INVALID_ID_TOKEN" to 401,
        )
        val vistos = HashSet<String>()
        casos.forEach { (codigo, http) ->
            val e = ErroresSociales.deApi(api(http, codigo, "TEXTO-DEL-SERVIDOR"))
            assertFalse(codigo, e.reintentable)
            assertFalse(codigo, e.ocultarBoton)
            // El mensaje es nuestro, en español, y no un código técnico.
            assertFalse(codigo, e.mensaje.contains("TEXTO-DEL-SERVIDOR"))
            assertFalse(codigo, e.mensaje.contains("_"))
            assertTrue(codigo, vistos.add(e.mensaje))
        }
        assertTrue(ErroresSociales.deApi(api(409, "LINK_REQUIRES_PASSWORD")).mensaje.contains("contraseña"))
        assertTrue(ErroresSociales.deApi(api(401, "EMAIL_NOT_VERIFIED")).mensaje.contains("verificado"))
    }

    @Test
    fun googleNoConfiguradoEscondeElBoton() {
        val e = ErroresSociales.deApi(api(503, "SOCIAL_LOGIN_NOT_CONFIGURED"))
        assertTrue(e.ocultarBoton)
        // Un 503 de saturación (sin ese código) NO esconde el botón.
        assertFalse(ErroresSociales.deApi(api(503, null)).ocultarBoton)
    }

    @Test
    fun sinSenalYServidorCaidoSeDicenEnPalabras() {
        assertEquals(MENSAJE_SIN_CONEXION, ErroresSociales.deFalla(IOException("timeout")).mensaje)
        assertEquals(MENSAJE_SIN_CONEXION, ErroresSociales.deApi(api(0, null)).mensaje)
        assertTrue(ErroresSociales.deApi(api(502, null)).mensaje.contains("servidor"))
        assertTrue(ErroresSociales.deApi(api(429, null)).mensaje.contains("Demasiados"))
        // Un código nuevo que no conocemos: el texto del servidor ya viene en español.
        assertEquals("Mensaje nuevo", ErroresSociales.deApi(api(418, "ALGO_NUEVO", "Mensaje nuevo")).mensaje)
    }

    // ── El orden del flujo ──

    private class Registro {
        val pasos = ArrayList<String>()
    }

    @Test
    fun primeroElNonceDespuesElSdkConEseNonceTalCualYAlFinalElServidor() = runBlocking {
        val r = Registro()
        var recibidoPorElSdk: String? = null
        val obtener: suspend () -> ResultadoGoogle = {
            obtenerPruebaDeGoogle(
                pedirNonce = { r.pasos += "nonce"; "NONCE-DEL-SERVIDOR" },
                pedirToken = { nonce ->
                    r.pasos += "sdk"
                    recibidoPorElSdk = nonce
                    ResultadoGoogle.Listo("ID-TOKEN", nonce)
                },
            )
        }
        var mandado: Pair<String, String>? = null
        val res = EntradaGoogle(obtener) { idToken, nonce ->
            r.pasos += "servidor"
            mandado = idToken to nonce
            acceso
        }.ejecutar()
        assertTrue(res is ResultadoEntradaGoogle.Exito)
        assertEquals(listOf("nonce", "sdk", "servidor"), r.pasos)
        // Sin hashear: el SDK recibe el nonce del servidor tal cual y el servidor recibe ese mismo nonce.
        assertEquals("NONCE-DEL-SERVIDOR", recibidoPorElSdk)
        assertEquals("ID-TOKEN" to "NONCE-DEL-SERVIDOR", mandado)
    }

    @Test
    fun siElNonceSeGastoSePideTodoDeNuevoUnaSolaVez() = runBlocking {
        var nonces = 0
        var tokens = 0
        val enviados = ArrayList<Pair<String, String>>()
        val res = EntradaGoogle(
            obtener = {
                obtenerPruebaDeGoogle(
                    pedirNonce = { "N${++nonces}" },
                    pedirToken = { nonce -> ResultadoGoogle.Listo("T${++tokens}", nonce) },
                )
            },
            entrar = { idToken, nonce ->
                enviados += idToken to nonce
                if (enviados.size == 1) throw api(401, "NONCE_MISMATCH")
                acceso
            },
        ).ejecutar()
        assertTrue(res is ResultadoEntradaGoogle.Exito)
        // Nunca se reenvía un nonce ni un token ya usados.
        assertEquals(listOf("T1" to "N1", "T2" to "N2"), enviados)
    }

    @Test
    fun elReintentoEsUnoSolo() = runBlocking {
        var intentos = 0
        val res = EntradaGoogle(
            obtener = { ResultadoGoogle.Listo("T", "N") },
            entrar = { _, _ -> intentos++; throw api(401, "ID_TOKEN_REUSED") },
        ).ejecutar()
        assertEquals(2, intentos)
        val falla = res as ResultadoEntradaGoogle.Falla
        assertTrue(falla.error.mensaje.contains("Google"))
    }

    @Test
    fun unErrorQueNoSeArreglaConOtroTokenNoSeReintenta() = runBlocking {
        var intentos = 0
        val res = EntradaGoogle(
            obtener = { ResultadoGoogle.Listo("T", "N") },
            entrar = { _, _ -> intentos++; throw api(409, "LINK_REQUIRES_PASSWORD") },
        ).ejecutar()
        assertEquals(1, intentos)
        assertTrue((res as ResultadoEntradaGoogle.Falla).error.mensaje.contains("contraseña"))
    }

    @Test
    fun cerrarElSelectorNoMuestraErrorNiLlamaAlServidor() = runBlocking {
        var llamadas = 0
        val res = EntradaGoogle(
            obtener = { ResultadoGoogle.Cancelado },
            entrar = { _, _ -> llamadas++; acceso },
        ).ejecutar()
        assertTrue(res is ResultadoEntradaGoogle.Cancelado)
        assertEquals(0, llamadas)
    }

    @Test
    fun siNoHayNonceNoSeAbreElSelector() = runBlocking {
        var abierto = false
        val r = obtenerPruebaDeGoogle(
            pedirNonce = { throw IOException("sin red") },
            pedirToken = { abierto = true; ResultadoGoogle.Cancelado },
        )
        assertFalse(abierto)
        assertEquals(MENSAJE_SIN_CONEXION, (r as ResultadoGoogle.Falla).mensaje)
    }

    @Test
    fun unaFallaAlPedirElNonceSeMuestraEnPalabras() = runBlocking {
        val res = EntradaGoogle(
            obtener = {
                obtenerPruebaDeGoogle(
                    pedirNonce = { throw api(503, "SOCIAL_LOGIN_NOT_CONFIGURED") },
                    pedirToken = { ResultadoGoogle.Cancelado },
                )
            },
            entrar = { _, _ -> acceso },
        ).ejecutar()
        // El 503 de «Google no configurado» sale del paso 3 (verificar el token); aquí la falla llega como texto.
        assertTrue((res as ResultadoEntradaGoogle.Falla).error.mensaje.contains("disponible"))
    }

    @Test
    fun elTokenNoSaleEnToString() {
        assertFalse(ResultadoGoogle.Listo("ID-TOKEN-SECRETO", "NONCE-SECRETO").toString().contains("SECRETO"))
        assertNull((ResultadoGoogle.Cancelado as? ResultadoGoogle.Falla))
    }
}
