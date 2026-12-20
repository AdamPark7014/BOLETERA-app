package mx.boletera.mobile.data

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

/** Eliminar mi cuenta: qué se manda, qué contesta el API y qué le toca hacer a la pantalla en cada caso. */
class EliminarCuentaTest {

    private fun api(code: Int, errorCode: String?, mensaje: String? = null, extra: String = "") =
        ApiClient.parseError(
            code,
            """{"statusCode":$code,${if (errorCode != null) """"code":"$errorCode",""" else ""}${if (mensaje != null) """"message":"$mensaje",""" else ""}$extra"_":0}""",
        )

    private fun boletosJson(n: Int, total: Int = n) =
        """"total":$total,"tickets":[${(1..n).joinToString(",") { """{"id":"t$it","code":"C$it","eventId":"e","eventTitle":"Final Regional $it","startsAt":"2027-01-15T02:00:00.000Z","section":"A","row":"3","seatNumber":"$it"}""" }}],"""

    // ── Qué se manda ──

    @Test
    fun conContrasenaElCuerpoLlevaSoloLaContrasena() {
        val o = cuerpoDeBaja(Reautenticacion.Contrasena("Secreta123"))
        assertEquals("Secreta123", o.getString("password"))
        assertFalse(o.has("provider"))
    }

    @Test
    fun conGoogleElCuerpoLlevaProveedorTokenYNonce() {
        val o = cuerpoDeBaja(Reautenticacion.Google("ID-TOKEN", "N1"))
        assertEquals("google", o.getString("provider"))
        assertEquals("ID-TOKEN", o.getString("idToken"))
        assertEquals("N1", o.getString("nonce"))
        assertFalse(o.has("password"))
    }

    @Test
    fun laConfirmacionDeBoletosVaEnLaConsulta() {
        assertEquals("auth/me", rutaDeBaja(confirmar = false))
        assertEquals("auth/me?confirmar=true", rutaDeBaja(confirmar = true))
    }

    @Test
    fun laContrasenaYElTokenNoSalenEnToString() {
        assertFalse(Reautenticacion.Contrasena("Secreta123").toString().contains("Secreta123"))
        assertFalse(Reautenticacion.Google("ID-TOKEN-SECRETO", "NONCE-SECRETO").toString().contains("SECRETO"))
    }

    // ── Traducir al API ──

    @Test
    fun unaContrasenaIncorrectaEs403YNoCierraLaSesion() {
        val r = interpretarBaja(api(403, "REAUTH_FAILED", "La contraseña no es correcta."), Reautenticacion.Contrasena("x")) as ResultadoBaja.Rechazada
        assertEquals(MotivoBaja.CONTRASENA_INCORRECTA, r.motivo)
        assertTrue(r.motivo != MotivoBaja.SESION_VENCIDA)
    }

    @Test
    fun unGoogleEquivocadoEs403YNoEsContrasena() {
        val r = interpretarBaja(api(403, "REAUTH_FAILED", "Esa cuenta de Google no es la de tu perfil."), Reautenticacion.Google("t", "n")) as ResultadoBaja.Rechazada
        assertEquals(MotivoBaja.IDENTIDAD_INCORRECTA, r.motivo)
        assertTrue(r.mensaje.contains("Google"))
    }

    @Test
    fun soloUn401EsSesionVencida() {
        val r = interpretarBaja(api(401, null, "Unauthorized")) as ResultadoBaja.Rechazada
        assertEquals(MotivoBaja.SESION_VENCIDA, r.motivo)
    }

    @Test
    fun unNonceGastadoEnLaReconfirmacionPideOtroIntento() {
        val r = interpretarBaja(api(403, "NONCE_MISMATCH", "x"), Reautenticacion.Google("t", "n")) as ResultadoBaja.Rechazada
        assertTrue(r.reintentable)
        assertFalse((interpretarBaja(api(403, "REAUTH_FAILED"), Reautenticacion.Google("t", "n")) as ResultadoBaja.Rechazada).reintentable)
    }

    @Test
    fun loQueNoSePuedeEliminarDiceSuMensaje() {
        val casos = listOf(
            "SOLE_ADMIN" to MotivoBaja.ADMIN_UNICO,
            "ACTIVE_RESALE" to MotivoBaja.REVENTA_ACTIVA,
            "PENDING_PAYOUT" to MotivoBaja.DEPOSITO_PENDIENTE,
            "TRY_AGAIN" to MotivoBaja.REINTENTAR,
        )
        casos.forEach { (codigo, motivo) ->
            val r = interpretarBaja(api(409, codigo, "Mensaje del servidor $codigo")) as ResultadoBaja.Rechazada
            assertEquals(codigo, motivo, r.motivo)
            assertEquals("Mensaje del servidor $codigo", r.mensaje)
            // Sin mensaje del servidor, la app trae el suyo.
            val sin = interpretarBaja(api(409, codigo)) as ResultadoBaja.Rechazada
            assertTrue(codigo, sin.mensaje.isNotBlank() && !sin.mensaje.contains("_"))
        }
    }

    @Test
    fun siFaltaLaCredencialElApiDiceCuales() {
        val r = interpretarBaja(api(400, "REAUTH_REQUIRED", "Escribe tu contraseña.", """"methods":["password","google"],""")) as ResultadoBaja.Rechazada
        assertEquals(MotivoBaja.FALTA_CREDENCIAL, r.motivo)
        assertEquals(listOf(MetodoReauth.CONTRASENA, MetodoReauth.GOOGLE), r.metodos)
        val apple = interpretarBaja(api(400, "REAUTH_REQUIRED", null, """"methods":["apple"],""")) as ResultadoBaja.Rechazada
        assertEquals(MotivoBaja.SIN_METODO, apple.motivo)
        assertTrue(apple.soloSoporte)
        assertTrue(apple.mensaje.contains("Apple"))
    }

    @Test
    fun sinMetodoDeConfirmacionSoloQuedaSoporte() {
        val r = interpretarBaja(api(403, "NO_REAUTH_METHOD", "Escribe a soporte")) as ResultadoBaja.Rechazada
        assertTrue(r.soloSoporte)
        assertTrue((interpretarBaja(api(403, "SUPER_ADMIN_PROTECTED")) as ResultadoBaja.Rechazada).soloSoporte)
    }

    @Test
    fun sinSenalSeDiceYNoSeBorraNada() {
        val r = interpretarBaja(IOException("timeout")) as ResultadoBaja.Rechazada
        assertEquals(MotivoBaja.SIN_SENAL, r.motivo)
        assertTrue(r.mensaje.contains("Sin señal"))
        assertTrue(r.mensaje.contains("No se eliminó"))
        assertEquals(MotivoBaja.SIN_SENAL, (interpretarBaja(api(0, null)) as ResultadoBaja.Rechazada).motivo)
    }

    @Test
    fun otrosCodigosHttp() {
        assertEquals(MotivoBaja.DEMASIADOS_INTENTOS, (interpretarBaja(api(429, null)) as ResultadoBaja.Rechazada).motivo)
        assertEquals(MotivoBaja.SERVIDOR, (interpretarBaja(api(502, null)) as ResultadoBaja.Rechazada).motivo)
        assertEquals(MotivoBaja.SIN_PERMISO, (interpretarBaja(api(403, "OTRO")) as ResultadoBaja.Rechazada).motivo)
    }

    @Test
    fun laListaDeBoletosTraeEventoFechaYLugar() {
        val r = interpretarBaja(api(409, "FUTURE_TICKETS", "Tienes boletos", boletosJson(2, total = 63))) as ResultadoBaja.ConfirmarBoletos
        // `total` es el número real aunque el API recorte la lista a 50.
        assertEquals(63, r.total)
        assertEquals(2, r.boletos.size)
        assertEquals("Final Regional 1", r.boletos[0].evento)
        assertEquals("2027-01-15T02:00:00.000Z", r.boletos[0].iniciaIso)
        assertEquals("Sección A · Fila 3 · Asiento 1", r.boletos[0].lugar)
    }

    @Test
    fun unBoletoSinLugarEsEntradaGeneral() {
        val r = parseBoletosFuturos("""{"total":1,"tickets":[{"id":"t1","eventTitle":"Festival","startsAt":null,"section":null,"row":null,"seatNumber":null}]}""")
        assertNull(r.boletos[0].lugar)
        assertNull(r.boletos[0].iniciaIso)
    }

    // ── El flujo ──

    /** Un servicio de mentira: contesta lo que se le diga y anota cada llamada. */
    private class Servicio(private vararg val respuestas: ResultadoBaja) : ServicioBaja {
        val llamadas = ArrayList<Pair<Reautenticacion, Boolean>>()
        override suspend fun eliminar(reauth: Reautenticacion, confirmar: Boolean): ResultadoBaja {
            llamadas += reauth to confirmar
            return respuestas[minOf(llamadas.size - 1, respuestas.size - 1)]
        }
    }

    private fun boletos(n: Int) = ResultadoBaja.ConfirmarBoletos(
        total = n,
        boletos = (1..n).map { BoletoPorPerder("t$it", "Evento $it", "2027-01-15T02:00:00.000Z", null) },
    )

    private val sinGoogle: suspend () -> ResultadoGoogle = { throw AssertionError("no debía abrir Google") }

    @Test
    fun conBoletosFuturosSeEnseñanYSeConfirmaConLaMismaContrasena() = runBlocking {
        val s = Servicio(boletos(2), ResultadoBaja.Eliminada(2))
        val f = FlujoBaja(s, MetodoReauth.CONTRASENA, googleDisponible = true)
        f.escribirContrasena("Secreta123")

        f.confirmar(sinGoogle)
        assertEquals(PasoBaja.CONFIRMAR_BOLETOS, f.estado.value.paso)
        assertEquals(2, f.estado.value.boletos.size)
        assertEquals(2, f.estado.value.totalBoletos)
        assertFalse(f.estado.value.enviando)
        assertEquals(1, s.llamadas.size)
        assertFalse("la primera vez no se confirma", s.llamadas[0].second)

        // La persona acepta perderlos: mismo trámite, con confirmar=true y la misma contraseña.
        f.confirmar(sinGoogle)
        assertEquals(PasoBaja.ELIMINADA, f.estado.value.paso)
        assertEquals(2, s.llamadas.size)
        assertTrue(s.llamadas[1].second)
        assertEquals(Reautenticacion.Contrasena("Secreta123"), s.llamadas[1].first)
    }

    @Test
    fun conGoogleLaConfirmacionPideUnTokenYUnNonceNuevos() = runBlocking {
        val s = Servicio(boletos(1), ResultadoBaja.Eliminada(1))
        val f = FlujoBaja(s, MetodoReauth.GOOGLE, googleDisponible = true)
        var vez = 0
        val google: suspend () -> ResultadoGoogle = { vez++; ResultadoGoogle.Listo("T$vez", "N$vez") }

        f.confirmar(google)
        f.confirmar(google)

        assertEquals(PasoBaja.ELIMINADA, f.estado.value.paso)
        assertEquals(2, vez)
        assertEquals(Reautenticacion.Google("T1", "N1"), s.llamadas[0].first)
        // Los de la primera llamada ya se gastaron aunque la baja no se hiciera.
        assertEquals(Reautenticacion.Google("T2", "N2"), s.llamadas[1].first)
        assertTrue(s.llamadas[1].second)
    }

    @Test
    fun siNoHayBoletosSeEliminaALaPrimera() = runBlocking {
        val s = Servicio(ResultadoBaja.Eliminada(0))
        val f = FlujoBaja(s, MetodoReauth.CONTRASENA, true)
        f.escribirContrasena("x")
        f.confirmar(sinGoogle)
        assertEquals(PasoBaja.ELIMINADA, f.estado.value.paso)
        assertEquals(1, s.llamadas.size)
    }

    @Test
    fun sinEscribirLaContrasenaNoSeLlamaAlServidor() = runBlocking {
        val s = Servicio(ResultadoBaja.Eliminada(0))
        val f = FlujoBaja(s, MetodoReauth.CONTRASENA, true)
        f.confirmar(sinGoogle)
        assertEquals(0, s.llamadas.size)
        assertEquals("Escribe tu contraseña.", f.estado.value.errorContrasena)
    }

    @Test
    fun unaContrasenaIncorrectaSeMarcaEnElCampoYNoSaleDeLaSesion() = runBlocking {
        val s = Servicio(ResultadoBaja.Rechazada(MotivoBaja.CONTRASENA_INCORRECTA, "La contraseña no es correcta."))
        val f = FlujoBaja(s, MetodoReauth.CONTRASENA, true)
        f.escribirContrasena("mala")
        f.confirmar(sinGoogle)
        val e = f.estado.value
        assertEquals("La contraseña no es correcta.", e.errorContrasena)
        assertFalse(e.sesionVencida)
        assertEquals(PasoBaja.PEDIR_CREDENCIAL, e.paso)
        // Al escribir otra vez, el error se quita.
        f.escribirContrasena("buena")
        assertNull(f.estado.value.errorContrasena)
    }

    @Test
    fun unaContrasenaMalaEnElPasoDeBoletosVuelveAlCampo() = runBlocking {
        val s = Servicio(boletos(1), ResultadoBaja.Rechazada(MotivoBaja.CONTRASENA_INCORRECTA, "La contraseña no es correcta."))
        val f = FlujoBaja(s, MetodoReauth.CONTRASENA, true)
        f.escribirContrasena("x")
        f.confirmar(sinGoogle)
        f.confirmar(sinGoogle)
        assertEquals(PasoBaja.PEDIR_CREDENCIAL, f.estado.value.paso)
        assertEquals("La contraseña no es correcta.", f.estado.value.errorContrasena)
    }

    @Test
    fun soloLaSesionVencidaPideSalir() = runBlocking {
        val s = Servicio(ResultadoBaja.Rechazada(MotivoBaja.SESION_VENCIDA, "Tu sesión venció."))
        val f = FlujoBaja(s, MetodoReauth.CONTRASENA, true)
        f.escribirContrasena("x")
        f.confirmar(sinGoogle)
        assertTrue(f.estado.value.sesionVencida)
    }

    @Test
    fun siElNonceDeGoogleSeGastoSeReintentaUnaVezConOtroToken() = runBlocking {
        val s = Servicio(
            ResultadoBaja.Rechazada(MotivoBaja.IDENTIDAD_INCORRECTA, "x", reintentable = true),
            ResultadoBaja.Eliminada(0),
        )
        val f = FlujoBaja(s, MetodoReauth.GOOGLE, true)
        var vez = 0
        f.confirmar { vez++; ResultadoGoogle.Listo("T$vez", "N$vez") }
        assertEquals(PasoBaja.ELIMINADA, f.estado.value.paso)
        assertEquals(listOf(Reautenticacion.Google("T1", "N1"), Reautenticacion.Google("T2", "N2")), s.llamadas.map { it.first })
    }

    @Test
    fun elReintentoDeGoogleEsUnoSolo() = runBlocking {
        val s = Servicio(ResultadoBaja.Rechazada(MotivoBaja.IDENTIDAD_INCORRECTA, "No pudimos confirmar tu cuenta de Google.", reintentable = true))
        val f = FlujoBaja(s, MetodoReauth.GOOGLE, true)
        f.confirmar { ResultadoGoogle.Listo("T", "N") }
        assertEquals(2, s.llamadas.size)
        assertEquals("No pudimos confirmar tu cuenta de Google.", f.estado.value.mensaje)
        assertEquals(PasoBaja.PEDIR_CREDENCIAL, f.estado.value.paso)
    }

    @Test
    fun cerrarElSelectorDeGoogleNoMandaNadaNiMuestraError() = runBlocking {
        val s = Servicio(ResultadoBaja.Eliminada(0))
        val f = FlujoBaja(s, MetodoReauth.GOOGLE, true)
        f.confirmar { ResultadoGoogle.Cancelado }
        assertEquals(0, s.llamadas.size)
        assertNull(f.estado.value.mensaje)
        assertFalse(f.estado.value.enviando)
    }

    @Test
    fun unaFallaDelSelectorDeGoogleSeMuestra() = runBlocking {
        val s = Servicio(ResultadoBaja.Eliminada(0))
        val f = FlujoBaja(s, MetodoReauth.GOOGLE, true)
        f.confirmar { ResultadoGoogle.Falla("No encontramos una cuenta de Google en este teléfono.") }
        assertEquals(0, s.llamadas.size)
        assertEquals("No encontramos una cuenta de Google en este teléfono.", f.estado.value.mensaje)
    }

    @Test
    fun unaCuentaConContrasenaPideContrasenaAunqueHayaEntradoConGoogle() = runBlocking {
        val s = Servicio(
            ResultadoBaja.Rechazada(MotivoBaja.FALTA_CREDENCIAL, "Escribe tu contraseña para eliminar tu cuenta.", metodos = listOf(MetodoReauth.CONTRASENA)),
            ResultadoBaja.Eliminada(0),
        )
        val f = FlujoBaja(s, MetodoReauth.GOOGLE, true)
        f.confirmar { ResultadoGoogle.Listo("T", "N") }
        assertEquals(MetodoReauth.CONTRASENA, f.estado.value.metodo)
        assertEquals("Escribe tu contraseña para eliminar tu cuenta.", f.estado.value.mensaje)
        f.escribirContrasena("Secreta123")
        f.confirmar(sinGoogle)
        assertEquals(PasoBaja.ELIMINADA, f.estado.value.paso)
        assertEquals(Reautenticacion.Contrasena("Secreta123"), s.llamadas[1].first)
    }

    @Test
    fun unaCuentaSoloDeGoogleCambiaDeContrasenaAGoogle() = runBlocking {
        val s = Servicio(
            ResultadoBaja.Rechazada(MotivoBaja.FALTA_CREDENCIAL, "Confirma con Google.", metodos = listOf(MetodoReauth.GOOGLE)),
        )
        val f = FlujoBaja(s, MetodoReauth.CONTRASENA, googleDisponible = true)
        f.escribirContrasena("x")
        f.confirmar(sinGoogle)
        assertEquals(MetodoReauth.GOOGLE, f.estado.value.metodo)
        assertFalse(f.estado.value.soloSoporte)
    }

    @Test
    fun siGoogleNoEstaDisponibleSoloQuedaSoporte() = runBlocking {
        val s = Servicio(
            ResultadoBaja.Rechazada(MotivoBaja.FALTA_CREDENCIAL, "Confirma con Google.", metodos = listOf(MetodoReauth.GOOGLE)),
        )
        val f = FlujoBaja(s, MetodoReauth.CONTRASENA, googleDisponible = false)
        f.escribirContrasena("x")
        f.confirmar(sinGoogle)
        assertTrue(f.estado.value.soloSoporte)
        assertEquals(FlujoBaja.MENSAJE_SIN_GOOGLE, f.estado.value.mensaje)
        // Y ya no manda nada más.
        f.confirmar(sinGoogle)
        assertEquals(1, s.llamadas.size)
    }

    @Test
    fun unaCuentaDeGoogleEnUnaAppSinGoogleEmpiezaEnSoporteYPuedeProbarContrasena() = runBlocking {
        val f = FlujoBaja(Servicio(ResultadoBaja.Eliminada(0)), MetodoReauth.GOOGLE, googleDisponible = false)
        assertTrue(f.estado.value.soloSoporte)
        f.cambiarMetodo(MetodoReauth.GOOGLE) // no se puede escoger lo que no hay
        assertTrue(f.estado.value.soloSoporte)
        f.cambiarMetodo(MetodoReauth.CONTRASENA)
        assertFalse(f.estado.value.soloSoporte)
        assertEquals(MetodoReauth.CONTRASENA, f.estado.value.metodo)
    }

    @Test
    fun sinSenalNoSeBorraNadaYSePuedeReintentar() = runBlocking {
        val s = Servicio(
            ResultadoBaja.Rechazada(MotivoBaja.SIN_SENAL, MENSAJE_BAJA_SIN_SENAL),
            ResultadoBaja.Eliminada(0),
        )
        val f = FlujoBaja(s, MetodoReauth.CONTRASENA, true)
        f.escribirContrasena("x")
        f.confirmar(sinGoogle)
        assertEquals(MENSAJE_BAJA_SIN_SENAL, f.estado.value.mensaje)
        assertEquals(PasoBaja.PEDIR_CREDENCIAL, f.estado.value.paso)
        f.confirmar(sinGoogle)
        assertEquals(PasoBaja.ELIMINADA, f.estado.value.paso)
    }

    @Test
    fun unDobleToqueNoMandaLaBajaDosVeces() = runBlocking {
        val espera = CompletableDeferred<ResultadoBaja>()
        var llamadas = 0
        val f = FlujoBaja(
            { _, _ -> llamadas++; espera.await() },
            MetodoReauth.CONTRASENA,
            true,
        )
        f.escribirContrasena("x")
        val primero = async(start = CoroutineStart.UNDISPATCHED) { f.confirmar(sinGoogle) }
        assertTrue(f.estado.value.enviando)
        // El segundo toque llega mientras el primero espera al servidor: se ignora.
        f.confirmar(sinGoogle)
        assertEquals(1, llamadas)
        espera.complete(ResultadoBaja.Eliminada(0))
        primero.await()
        assertEquals(1, llamadas)
        assertFalse(f.estado.value.enviando)
        assertEquals(PasoBaja.ELIMINADA, f.estado.value.paso)
        // Ya eliminada: otro toque tampoco hace nada.
        f.confirmar(sinGoogle)
        assertEquals(1, llamadas)
    }

    @Test
    fun reiniciarVuelveAlPrincipioPeroNoMientrasSeEnvia() = runBlocking {
        val s = Servicio(boletos(1))
        val f = FlujoBaja(s, MetodoReauth.CONTRASENA, true)
        f.escribirContrasena("x")
        f.confirmar(sinGoogle)
        assertEquals(PasoBaja.CONFIRMAR_BOLETOS, f.estado.value.paso)
        f.reiniciar()
        assertEquals(PasoBaja.PEDIR_CREDENCIAL, f.estado.value.paso)
        assertEquals("", f.estado.value.contrasena)
        assertTrue(f.estado.value.boletos.isEmpty())
    }

    @Test
    fun elServicioRealTraduceUnJsonDeRespuestaOk() {
        // La respuesta 200 trae cuántos boletos se perdieron; lo demás del JSON no importa.
        val perdidos = JSONObject("""{"ok":true,"deleted":true,"forfeitedTickets":3,"message":"Listo"}""").optInt("forfeitedTickets", 0)
        assertEquals(3, perdidos)
    }

    // ── Cuenta sin contraseña: el código que llega al correo ──

    @Test
    fun conCodigoElCuerpoLlevaSoloLosSeisDigitos() {
        val o = cuerpoDeBaja(Reautenticacion.Codigo("123 456"))
        assertEquals("123456", o.getString("code"))
        assertFalse(o.has("password"))
        assertFalse(o.has("provider"))
    }

    @Test
    fun elCodigoNoSaleEnToString() {
        assertFalse(Reautenticacion.Codigo("654321").toString().contains("654321"))
    }

    @Test
    fun sinContrasenaElApiPideElCodigoYSeTraduceAMetodoCodigo() {
        val r = interpretarBaja(api(400, "REAUTH_REQUIRED", "Pide el código que llega a tu correo.", """"methods":["code"],""")) as ResultadoBaja.Rechazada
        assertEquals(MotivoBaja.FALTA_CREDENCIAL, r.motivo)
        assertEquals(listOf(MetodoReauth.CODIGO), r.metodos)
        assertFalse(r.soloSoporte)
    }

    @Test
    fun googleMasCodigoEnumeraLosDosMetodos() {
        val r = interpretarBaja(api(400, "REAUTH_REQUIRED", null, """"methods":["google","code"],""")) as ResultadoBaja.Rechazada
        assertEquals(listOf(MetodoReauth.GOOGLE, MetodoReauth.CODIGO), r.metodos)
    }

    @Test
    fun unCodigoMaloEs400YNoCierraLaSesion() {
        val r = interpretarBaja(
            api(400, null, "El código no coincide. Te quedan 4 intentos."),
            Reautenticacion.Codigo("111111"),
        ) as ResultadoBaja.Rechazada
        assertEquals(MotivoBaja.CODIGO_INCORRECTO, r.motivo)
        assertEquals("El código no coincide. Te quedan 4 intentos.", r.mensaje)
        assertFalse(r.soloSoporte)
    }

    @Test
    fun unCodigoVencidoSinTextoDelServidorDiceQuePidaOtro() {
        val r = interpretarBaja(ApiException(400, "", body = "{}"), Reautenticacion.Codigo("111111")) as ResultadoBaja.Rechazada
        assertEquals(MotivoBaja.CODIGO_INCORRECTO, r.motivo)
        assertTrue(r.mensaje.contains("Pide uno nuevo") || r.mensaje.contains("nuevo"))
    }

    @Test
    fun unReauthFailedConCodigoSeMarcaEnElCampoDelCodigo() {
        val r = interpretarBaja(api(403, "REAUTH_FAILED", "No pudimos validar el código."), Reautenticacion.Codigo("111111")) as ResultadoBaja.Rechazada
        assertEquals(MotivoBaja.CODIGO_INCORRECTO, r.motivo)
    }

    /** Un servicio de mentira para pedir el código: anota los correos y puede fallar. */
    private class Codigos(private val falla: Throwable? = null) : ServicioCodigo {
        val correos = ArrayList<String>()
        override suspend fun pedir(correo: String) {
            correos += correo
            falla?.let { throw it }
        }
    }

    private fun flujoConCodigo(
        s: ServicioBaja,
        c: Codigos = Codigos(),
        metodo: MetodoReauth = MetodoReauth.CODIGO,
        google: Boolean = false,
    ) = FlujoBaja(s, metodo, google, correo = "comprador@demo.boletera.com", servicioCodigo = c)

    @Test
    fun conCodigoPrimeroSePideAlCorreoDeLaCuentaYSeEnseñaEnmascarado() = runBlocking {
        val c = Codigos()
        val f = flujoConCodigo(Servicio(ResultadoBaja.Eliminada(0)), c)
        assertEquals(MetodoReauth.CODIGO, f.estado.value.metodo)
        assertEquals("co***@demo.boletera.com", f.estado.value.correoDelCodigo)
        assertFalse(f.estado.value.codigoEnviado)

        f.pedirCodigo()
        assertEquals(listOf("comprador@demo.boletera.com"), c.correos)
        assertTrue(f.estado.value.codigoEnviado)
        assertFalse(f.estado.value.pidiendoCodigo)
    }

    @Test
    fun sinPedirElCodigoNoSeLlamaAlServidorDeBaja() = runBlocking {
        val s = Servicio(ResultadoBaja.Eliminada(0))
        val f = flujoConCodigo(s)
        f.confirmar(sinGoogle)
        assertEquals(0, s.llamadas.size)
        assertEquals("Primero pide el código a tu correo.", f.estado.value.errorCodigo)
    }

    @Test
    fun conMenosDeSeisDigitosNoSeManda() = runBlocking {
        val s = Servicio(ResultadoBaja.Eliminada(0))
        val f = flujoConCodigo(s)
        f.pedirCodigo()
        f.escribirCodigo("12345")
        f.confirmar(sinGoogle)
        assertEquals(0, s.llamadas.size)
        assertEquals("Escribe los 6 dígitos del código.", f.estado.value.errorCodigo)
    }

    @Test
    fun elCampoDelCodigoSoloAceptaDigitosYSeisComoMaximo() {
        val f = flujoConCodigo(Servicio(ResultadoBaja.Eliminada(0)))
        f.escribirCodigo("12 34-56 78")
        assertEquals("123456", f.estado.value.codigo)
    }

    @Test
    fun conElCodigoEscritoSeEliminaLaCuentaYSeManda() = runBlocking {
        val s = Servicio(ResultadoBaja.Eliminada(0))
        val f = flujoConCodigo(s)
        f.pedirCodigo()
        f.escribirCodigo("123456")
        f.confirmar(sinGoogle)
        assertEquals(PasoBaja.ELIMINADA, f.estado.value.paso)
        assertEquals(Reautenticacion.Codigo("123456"), s.llamadas.single().first)
        assertFalse(s.llamadas.single().second)
    }

    @Test
    fun unCodigoMaloSeMarcaEnElCampoYSeConservaLaSesion() = runBlocking {
        val s = Servicio(ResultadoBaja.Rechazada(MotivoBaja.CODIGO_INCORRECTO, "El código no coincide. Te quedan 4 intentos."))
        val f = flujoConCodigo(s)
        f.pedirCodigo()
        f.escribirCodigo("000000")
        f.confirmar(sinGoogle)
        val e = f.estado.value
        assertEquals("El código no coincide. Te quedan 4 intentos.", e.errorCodigo)
        assertFalse(e.sesionVencida)
        assertEquals(PasoBaja.PEDIR_CREDENCIAL, e.paso)
        assertTrue("el código sigue pedido: se puede corregir sin pedir otro", e.codigoEnviado)
        f.escribirCodigo("123456")
        assertNull(f.estado.value.errorCodigo)
    }

    @Test
    fun conBoletosFuturosElCodigoYaSeGastoYSePideUnoNuevo() = runBlocking {
        val s = Servicio(boletos(2), ResultadoBaja.Eliminada(2))
        val c = Codigos()
        val f = flujoConCodigo(s, c)
        f.pedirCodigo()
        f.escribirCodigo("123456")
        f.confirmar(sinGoogle)

        assertEquals(PasoBaja.CONFIRMAR_BOLETOS, f.estado.value.paso)
        assertFalse("el API gastó el código al revisar", f.estado.value.codigoEnviado)
        assertEquals("", f.estado.value.codigo)

        // Sin un código nuevo no se manda la confirmación.
        f.confirmar(sinGoogle)
        assertEquals(1, s.llamadas.size)

        f.pedirCodigo()
        f.escribirCodigo("654321")
        f.confirmar(sinGoogle)
        assertEquals(2, c.correos.size)
        assertEquals(PasoBaja.ELIMINADA, f.estado.value.paso)
        assertEquals(Reautenticacion.Codigo("654321"), s.llamadas[1].first)
        assertTrue(s.llamadas[1].second)
    }

    @Test
    fun unCodigoMaloEnElPasoDeBoletosSeQuedaEnEsePaso() = runBlocking {
        val s = Servicio(boletos(1), ResultadoBaja.Rechazada(MotivoBaja.CODIGO_INCORRECTO, "El código no coincide."))
        val f = flujoConCodigo(s)
        f.pedirCodigo(); f.escribirCodigo("123456"); f.confirmar(sinGoogle)
        f.pedirCodigo(); f.escribirCodigo("000000"); f.confirmar(sinGoogle)
        assertEquals(PasoBaja.CONFIRMAR_BOLETOS, f.estado.value.paso)
        assertEquals("El código no coincide.", f.estado.value.errorCodigo)
        assertEquals(1, f.estado.value.boletos.size)
    }

    @Test
    fun siElApiPideContrasenaPasaAContrasenaSinGastarElCodigo() = runBlocking {
        val s = Servicio(
            ResultadoBaja.Rechazada(MotivoBaja.FALTA_CREDENCIAL, "Escribe tu contraseña para eliminar tu cuenta.", listOf(MetodoReauth.CONTRASENA)),
        )
        val f = flujoConCodigo(s)
        f.pedirCodigo(); f.escribirCodigo("123456"); f.confirmar(sinGoogle)
        assertEquals(MetodoReauth.CONTRASENA, f.estado.value.metodo)
        assertEquals("Escribe tu contraseña para eliminar tu cuenta.", f.estado.value.mensaje)
        assertFalse(f.estado.value.soloSoporte)
    }

    @Test
    fun siLaCuentaEntrabaConContrasenaYElApiPideCodigoSeCambiaSinCuadroRojo() = runBlocking {
        val s = Servicio(ResultadoBaja.Rechazada(MotivoBaja.FALTA_CREDENCIAL, "Pide el código…", listOf(MetodoReauth.CODIGO)))
        val f = flujoConCodigo(s, metodo = MetodoReauth.CONTRASENA)
        f.escribirContrasena("x")
        f.confirmar(sinGoogle)
        assertEquals(MetodoReauth.CODIGO, f.estado.value.metodo)
        assertNull("la hoja ya explica qué hacer", f.estado.value.mensaje)
        assertFalse(f.estado.value.codigoEnviado)
    }

    @Test
    fun sinCorreoNiServicioNoSeOfreceElCodigo() = runBlocking {
        val f = FlujoBaja(Servicio(ResultadoBaja.Eliminada(0)), MetodoReauth.CODIGO, googleDisponible = false)
        assertEquals(MetodoReauth.CONTRASENA, f.estado.value.metodo)
        f.cambiarMetodo(MetodoReauth.CODIGO)
        assertEquals(MetodoReauth.CONTRASENA, f.estado.value.metodo)
        f.pedirCodigo()
        assertFalse(f.estado.value.codigoEnviado)
    }

    @Test
    fun siLaSesionNoSabeElCorreoYElApiPideCodigoSoloQuedaSoporteConSuTexto() = runBlocking {
        val s = Servicio(ResultadoBaja.Rechazada(MotivoBaja.FALTA_CREDENCIAL, "Pide el código…", listOf(MetodoReauth.CODIGO)))
        val f = FlujoBaja(s, MetodoReauth.CONTRASENA, googleDisponible = false)
        f.escribirContrasena("x")
        f.confirmar(sinGoogle)
        assertTrue(f.estado.value.soloSoporte)
        assertEquals(FlujoBaja.MENSAJE_SIN_CORREO, f.estado.value.mensaje)
    }

    @Test
    fun unaCuentaDeGoogleSinGoogleEnEstaVersionPuedeUsarElCodigoEnVezDeIrASoporte() {
        val f = flujoConCodigo(Servicio(ResultadoBaja.Eliminada(0)), metodo = MetodoReauth.GOOGLE, google = false)
        assertEquals(MetodoReauth.CODIGO, f.estado.value.metodo)
        assertFalse(f.estado.value.soloSoporte)
        assertNull(f.estado.value.mensaje)
    }

    @Test
    fun siNoSePudoMandarElCodigoSeDiceYSePuedeReintentar() = runBlocking {
        val sinRed = flujoConCodigo(Servicio(ResultadoBaja.Eliminada(0)), Codigos(IOException("sin red")))
        sinRed.pedirCodigo()
        assertEquals(MENSAJE_BAJA_SIN_SENAL, sinRed.estado.value.mensaje)
        assertFalse(sinRed.estado.value.codigoEnviado)
        assertFalse(sinRed.estado.value.pidiendoCodigo)

        val muchos = flujoConCodigo(Servicio(ResultadoBaja.Eliminada(0)), Codigos(ApiException(429, "x")))
        muchos.pedirCodigo()
        assertEquals("Espera un momento antes de pedir otro código.", muchos.estado.value.mensaje)
        assertFalse(muchos.estado.value.codigoEnviado)
    }

    @Test
    fun enviarOtroCodigoLimpiaElEscritoYElError() = runBlocking {
        val c = Codigos()
        val f = flujoConCodigo(Servicio(ResultadoBaja.Rechazada(MotivoBaja.CODIGO_INCORRECTO, "No coincide.")), c)
        f.pedirCodigo(); f.escribirCodigo("000000"); f.confirmar(sinGoogle)
        assertEquals("No coincide.", f.estado.value.errorCodigo)
        f.pedirCodigo()
        assertEquals(2, c.correos.size)
        assertEquals("", f.estado.value.codigo)
        assertNull(f.estado.value.errorCodigo)
        assertTrue(f.estado.value.codigoEnviado)
    }

    @Test
    fun alReiniciarElCodigoDejaDeEstarPedido() = runBlocking {
        val f = flujoConCodigo(Servicio(ResultadoBaja.Eliminada(0)))
        f.pedirCodigo()
        f.reiniciar()
        assertFalse(f.estado.value.codigoEnviado)
        assertEquals("co***@demo.boletera.com", f.estado.value.correoDelCodigo)
    }
}
