package mx.boletera.mobile.data

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

/**
 * «Continuar con Google» según `social` de `GET app/config`. Regla (20-12-2026): `false` lo esconde, `true` o sin dato lo
 * dejan salir (un servidor anterior que no manda `social` puede tener Google bien configurado), y un 503
 * `SOCIAL_LOGIN_NOT_CONFIGURED` al intentar lo esconde y dice «Entra con tu correo».
 */
class AccesoSocialDisponibleTest {

    private val cliente = "123456789-abc.apps.googleusercontent.com"

    private fun api(code: Int, errorCode: String?) =
        ApiClient.parseError(code, """{"statusCode":$code,${if (errorCode != null) """"code":"$errorCode",""" else ""}"_":0}""")

    // ── Leer la respuesta de app/config ──

    @Test
    fun seLeenLosDosBooleanos() {
        assertEquals(
            ConfigSocial(google = true, apple = false),
            parseConfigSocial("""{"platforms":{},"social":{"google":true,"apple":false},"status":"OK"}"""),
        )
        assertEquals(
            ConfigSocial(google = false, apple = true),
            parseConfigSocial("""{"social":{"google":false,"apple":true}}"""),
        )
    }

    @Test
    fun unServidorViejoQueNoMandaSocialNoDiceNada() {
        val viejo = """{"platforms":{"android":{"minVersion":"1.0.0"}},"status":"OK","message":null}"""
        assertEquals(ConfigSocial.SIN_DATO, parseConfigSocial(viejo))
        assertEquals(ConfigSocial.SIN_DATO, parseConfigSocial("{}"))
    }

    @Test
    fun valoresQueNoSonBooleanosNoDicenNada() {
        assertEquals(ConfigSocial.SIN_DATO, parseConfigSocial("""{"social":"si"}"""))
        assertEquals(ConfigSocial.SIN_DATO, parseConfigSocial("""{"social":null}"""))
        assertEquals(ConfigSocial.SIN_DATO, parseConfigSocial("""{"social":{"google":"true","apple":1}}"""))
        assertEquals(ConfigSocial(google = null, apple = false), parseConfigSocial("""{"social":{"google":null,"apple":false}}"""))
    }

    @Test
    fun loQueNoEsUnObjetoNoEsRespuesta() {
        assertNull(parseConfigSocial("no es json"))
        assertNull(parseConfigSocial("[]"))
        assertNull(parseConfigSocial(""))
    }

    @Test
    fun laComprobacionDeVersionSigueIgual() {
        // El mismo cuerpo sigue sirviendo a la versión mínima.
        val cuerpo = """{"social":{"google":true,"apple":true},"status":"OK","platforms":{"android":{}}}"""
        assertEquals(EstadoDeVersion.Ok, parseEstadoDeVersion(cuerpo, "mx.boletera.mobile"))
    }

    // ── Cuándo sale el botón ──

    @Test
    fun falseEscondeYTrueDejaSalir() {
        assertFalse(googleVisible(cliente, ConfigSocial(google = false, apple = true)))
        assertTrue(googleVisible(cliente, ConfigSocial(google = true, apple = false)))
    }

    @Test
    fun sinDatoDelServidorElBotonSale() {
        assertTrue(googleVisible(cliente, null))
        assertTrue(googleVisible(cliente, ConfigSocial.SIN_DATO))
    }

    @Test
    fun sinElIdDeClienteWebDeLaCompilacionNoSaleAunqueElServidorLoAtienda() {
        assertFalse(googleVisible("", ConfigSocial(google = true, apple = true)))
        assertFalse(googleVisible("   ", null))
    }

    @Test
    fun unGoogleQueContestoNoConfiguradoNoSaleEnEstaSesion() {
        assertFalse(googleVisible(cliente, ConfigSocial(google = true, apple = true), ocultoEnSesion = true))
        assertFalse(googleVisible(cliente, null, ocultoEnSesion = true))
    }

    // ── Recordar lo último que dijo el servidor ──

    private class AlmacenEnMemoria : AlmacenSocial {
        val datos = HashMap<String, Boolean>()
        override fun leer(clave: String): Boolean? = datos[clave]
        override fun guardar(clave: String, valor: Boolean?) {
            if (valor == null) datos.remove(clave) else datos[clave] = valor
        }
    }

    @Test
    fun alAbrirPorPrimeraVezNoHayNadaRecordadoYElBotonSale() {
        val recuerdo = RecuerdoSocial(AlmacenEnMemoria())
        assertEquals(ConfigSocial.SIN_DATO, recuerdo.leer())
        assertTrue(googleVisible(cliente, recuerdo.leer()))
    }

    @Test
    fun loUltimoQueDijoElServidorSeRecuerdaParaElSiguienteArranque() {
        val almacen = AlmacenEnMemoria()
        RecuerdoSocial(almacen).guardar(ConfigSocial(google = false, apple = true))
        val siguiente = RecuerdoSocial(almacen).leer()
        assertEquals(ConfigSocial(google = false, apple = true), siguiente)
        // Ya sale sin el botón: no brinca al llegar la respuesta.
        assertFalse(googleVisible(cliente, siguiente))
    }

    @Test
    fun unDatoQueElServidorDejoDeMandarSeOlvida() {
        val almacen = AlmacenEnMemoria()
        val recuerdo = RecuerdoSocial(almacen)
        recuerdo.guardar(ConfigSocial(google = false, apple = false))
        recuerdo.guardar(ConfigSocial.SIN_DATO)
        assertEquals(ConfigSocial.SIN_DATO, recuerdo.leer())
        assertTrue(almacen.datos.isEmpty())
        assertTrue(googleVisible(cliente, recuerdo.leer()))
    }

    // ── Si el intento responde que no está configurado ──

    @Test
    fun elMensajeDeGoogleNoDisponibleDaLaSalida() {
        assertTrue(MENSAJE_GOOGLE_NO_DISPONIBLE.contains("Entra con tu correo"))
        assertFalse(MENSAJE_GOOGLE_NO_DISPONIBLE.contains("503"))
        assertFalse(MENSAJE_GOOGLE_NO_DISPONIBLE.contains("SOCIAL_LOGIN"))
    }

    @Test
    fun unNoConfiguradoDelServidorEsconde_yUnaCaidaDeRedNo() {
        val noConfigurado = ErroresSociales.deApi(api(503, "SOCIAL_LOGIN_NOT_CONFIGURED"))
        assertTrue(noConfigurado.ocultarBoton)
        assertEquals(MENSAJE_GOOGLE_NO_DISPONIBLE, noConfigurado.mensaje)

        // Sin señal: el botón sigue y se dice el aviso normal.
        val sinRed = ErroresSociales.deFalla(IOException("timeout"))
        assertFalse(sinRed.ocultarBoton)
        assertEquals(MENSAJE_SIN_CONEXION, sinRed.mensaje)
        assertFalse(ErroresSociales.deApi(api(0, null)).ocultarBoton)
    }

    @Test
    fun siElNonceDaNoConfiguradoLaFallaEsconde() = runBlocking {
        val r = obtenerPruebaDeGoogle(
            pedirNonce = { throw api(503, "SOCIAL_LOGIN_NOT_CONFIGURED") },
            pedirToken = { ResultadoGoogle.Cancelado },
        ) as ResultadoGoogle.Falla
        assertTrue(r.noAtendido)
        assertEquals(MENSAJE_GOOGLE_NO_DISPONIBLE, r.mensaje)

        val sinRed = obtenerPruebaDeGoogle(
            pedirNonce = { throw IOException("sin red") },
            pedirToken = { ResultadoGoogle.Cancelado },
        ) as ResultadoGoogle.Falla
        assertFalse(sinRed.noAtendido)
        assertEquals(MENSAJE_SIN_CONEXION, sinRed.mensaje)
    }

    @Test
    fun entrarConGoogleLlevaElEscondidoAlResultado() = runBlocking {
        val acceso = AccesoSocial(cuentaNueva = false, contrasenaQuitada = false)
        val res = EntradaGoogle(
            obtener = { ResultadoGoogle.Falla(MENSAJE_GOOGLE_NO_DISPONIBLE, noAtendido = true) },
            entrar = { _, _ -> acceso },
        ).ejecutar() as ResultadoEntradaGoogle.Falla
        assertTrue(res.error.ocultarBoton)
        assertEquals(MENSAJE_GOOGLE_NO_DISPONIBLE, res.error.mensaje)
    }

    // ── Eliminar cuenta: nadie se queda sin salida ──

    private class Servicio(private vararg val respuestas: ResultadoBaja) : ServicioBaja {
        var llamadas = 0
        override suspend fun eliminar(reauth: Reautenticacion, confirmar: Boolean): ResultadoBaja {
            llamadas += 1
            return respuestas[minOf(llamadas - 1, respuestas.size - 1)]
        }
    }

    private class Codigos : ServicioCodigo {
        val correos = ArrayList<String>()
        override suspend fun pedir(correo: String) {
            correos += correo
        }
    }

    private fun flujo(
        s: ServicioBaja,
        metodo: MetodoReauth,
        google: Boolean,
        codigos: Codigos = Codigos(),
        alOcultar: () -> Unit = {},
    ) = FlujoBaja(
        s, metodo, google,
        correo = "comprador@demo.boletera.com",
        servicioCodigo = codigos,
        alGoogleNoDisponible = alOcultar,
    )

    @Test
    fun elNoConfiguradoDeLaBajaOfreceElCodigoAlCorreoYNoSoloSoporte() {
        val r = interpretarBaja(api(503, "SOCIAL_LOGIN_NOT_CONFIGURED"), Reautenticacion.Google("t", "n")) as ResultadoBaja.Rechazada
        assertEquals(MotivoBaja.GOOGLE_NO_DISPONIBLE, r.motivo)
        assertEquals(listOf(MetodoReauth.CODIGO), r.metodos)
        assertFalse(r.soloSoporte)
        assertTrue(r.mensaje.contains("código"))
    }

    @Test
    fun siGoogleDaNoConfiguradoAlConfirmarSeEscondeYSeSigueConElCodigo() = runBlocking {
        var escondido = 0
        val s = Servicio(
            ResultadoBaja.Rechazada(MotivoBaja.GOOGLE_NO_DISPONIBLE, MENSAJE_BAJA_GOOGLE_NO_DISPONIBLE, metodos = listOf(MetodoReauth.CODIGO)),
        )
        val f = flujo(s, MetodoReauth.GOOGLE, google = true, alOcultar = { escondido += 1 })
        f.confirmar { ResultadoGoogle.Listo("TOKEN", "NONCE") }
        assertEquals(1, escondido)
        assertEquals(MetodoReauth.CODIGO, f.estado.value.metodo)
        assertFalse(f.estado.value.soloSoporte)
        assertEquals(MENSAJE_BAJA_GOOGLE_NO_DISPONIBLE, f.estado.value.mensaje)
        // Y de ahí se pide el código al correo de la cuenta.
        f.pedirCodigo()
        assertTrue(f.estado.value.codigoEnviado)
    }

    @Test
    fun siElNonceDeGoogleDaNoConfiguradoTambienSigueConElCodigo() = runBlocking {
        var escondido = 0
        val f = flujo(Servicio(ResultadoBaja.Eliminada(0)), MetodoReauth.GOOGLE, google = true, alOcultar = { escondido += 1 })
        f.confirmar { ResultadoGoogle.Falla(MENSAJE_GOOGLE_NO_DISPONIBLE, noAtendido = true) }
        assertEquals(1, escondido)
        assertEquals(MetodoReauth.CODIGO, f.estado.value.metodo)
        assertFalse(f.estado.value.soloSoporte)
    }

    @Test
    fun unaFallaNormalDeGoogleNoLoEscondeNiCambiaDeMetodo() = runBlocking {
        var escondido = 0
        val f = flujo(Servicio(ResultadoBaja.Eliminada(0)), MetodoReauth.GOOGLE, google = true, alOcultar = { escondido += 1 })
        f.confirmar { ResultadoGoogle.Falla("No pudimos abrir Google. Inténtalo de nuevo.") }
        assertEquals(0, escondido)
        assertEquals(MetodoReauth.GOOGLE, f.estado.value.metodo)
        assertEquals("No pudimos abrir Google. Inténtalo de nuevo.", f.estado.value.mensaje)
    }

    @Test
    fun unaCuentaDeGoogleConElBotonEscondidoEmpiezaEnElCodigoSinMensajeDeSoporte() {
        val f = flujo(Servicio(ResultadoBaja.Eliminada(0)), MetodoReauth.GOOGLE, google = false)
        assertEquals(MetodoReauth.CODIGO, f.estado.value.metodo)
        assertFalse(f.estado.value.soloSoporte)
        assertNull(f.estado.value.mensaje)
        assertEquals("co***@demo.boletera.com", f.estado.value.correoDelCodigo)
    }

    @Test
    fun siLlegaLaRespuestaDelServidorConLaHojaAbiertaYSinTocarNadaSeVuelveAArmar() {
        val f = flujo(Servicio(ResultadoBaja.Eliminada(0)), MetodoReauth.GOOGLE, google = false)
        assertEquals(MetodoReauth.CODIGO, f.estado.value.metodo)
        f.actualizarGoogleDisponible(true)
        assertEquals(MetodoReauth.GOOGLE, f.estado.value.metodo)
        f.actualizarGoogleDisponible(false)
        assertEquals(MetodoReauth.CODIGO, f.estado.value.metodo)
    }

    @Test
    fun siLaPersonaYaEscribioAlgoLaRespuestaDelServidorNoLeCambiaLaHoja() = runBlocking {
        val f = flujo(Servicio(ResultadoBaja.Eliminada(0)), MetodoReauth.GOOGLE, google = false)
        f.pedirCodigo()
        f.escribirCodigo("123")
        f.actualizarGoogleDisponible(true)
        assertEquals(MetodoReauth.CODIGO, f.estado.value.metodo)
        assertEquals("123", f.estado.value.codigo)
        assertTrue(f.estado.value.codigoEnviado)
    }
}
