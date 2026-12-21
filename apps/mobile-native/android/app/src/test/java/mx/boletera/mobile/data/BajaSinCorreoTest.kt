package mx.boletera.mobile.data

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

/**
 * «Eliminar mi cuenta» cuando la sesión no sabe el correo de la cuenta: se pide el correo y se manda el código ahí, en lugar de
 * mandar a soporte. El API prueba el código contra el correo de la cuenta, así que un correo equivocado se dice, no se oculta.
 */
class BajaSinCorreoTest {

    /* ── Baja de cuenta: la sesión no sabe el correo ── */

    private class Servicio(private vararg val respuestas: ResultadoBaja) : ServicioBaja {
        val reautenticaciones = ArrayList<Reautenticacion>()
        override suspend fun eliminar(reauth: Reautenticacion, confirmar: Boolean): ResultadoBaja {
            reautenticaciones += reauth
            return respuestas[minOf(reautenticaciones.size - 1, respuestas.size - 1)]
        }
    }

    private class Codigos(private val falla: Throwable? = null) : ServicioCodigo {
        val correos = ArrayList<String>()
        override suspend fun pedir(correo: String) {
            correos += correo
            falla?.let { throw it }
        }
    }

    private val sinGoogle: suspend () -> ResultadoGoogle = { throw AssertionError("no debía abrir Google") }

    private fun sinCorreo(
        s: ServicioBaja = Servicio(ResultadoBaja.Eliminada(0)),
        c: Codigos = Codigos(),
        metodo: MetodoReauth = MetodoReauth.CODIGO,
        google: Boolean = false,
    ) = FlujoBaja(s, metodo, google, correo = null, servicioCodigo = c)

    @Test
    fun sinCorreoConocidoSeOfreceElCodigoYSePideElCorreoEnLugarDeIrASoporte() {
        val f = sinCorreo()
        val e = f.estado.value
        assertEquals(MetodoReauth.CODIGO, e.metodo)
        assertTrue(e.faltaCorreo)
        assertTrue(e.codigoOfrecido)
        assertFalse(e.soloSoporte)
        assertNull(e.mensaje)
    }

    @Test
    fun unaCuentaDeGoogleSinGoogleYSinCorreoTambienPasaAlCodigo() {
        val f = sinCorreo(metodo = MetodoReauth.GOOGLE, google = false)
        assertEquals(MetodoReauth.CODIGO, f.estado.value.metodo)
        assertFalse(f.estado.value.soloSoporte)
    }

    @Test
    fun conCorreoConocidoNoSePideNingunCorreo() {
        val f = FlujoBaja(Servicio(ResultadoBaja.Eliminada(0)), MetodoReauth.CODIGO, false, correo = "ana@example.test", servicioCodigo = Codigos())
        assertFalse(f.estado.value.faltaCorreo)
        f.escribirCorreo("otra@example.test")
        assertEquals("", f.estado.value.correo)
    }

    @Test
    fun unCorreoIncompletoNoSeManda() = runBlocking {
        val c = Codigos()
        val f = sinCorreo(c = c)
        f.pedirCodigo()
        assertEquals(FlujoBaja.MENSAJE_CORREO_INCOMPLETO, f.estado.value.errorCorreo)
        f.escribirCorreo("ana@")
        f.pedirCodigo()
        assertEquals(FlujoBaja.MENSAJE_CORREO_INCOMPLETO, f.estado.value.errorCorreo)
        assertTrue("no se mandó nada", c.correos.isEmpty())
        assertFalse(f.estado.value.codigoEnviado)
    }

    @Test
    fun conElCorreoEscritoElCodigoSaleAEseCorreoYSeEnseñaEnmascarado() = runBlocking {
        val c = Codigos()
        val f = sinCorreo(c = c)
        f.escribirCorreo(" ana@example.test ")
        assertEquals("ana@example.test", f.estado.value.correo)
        f.pedirCodigo()
        assertEquals(listOf("ana@example.test"), c.correos)
        val e = f.estado.value
        assertTrue(e.codigoEnviado)
        assertNull(e.errorCorreo)
        assertEquals("an***@example.test", e.correoDelCodigo)
    }

    @Test
    fun conElCodigoLaBajaSeMandaConEseCodigoYTermina() = runBlocking {
        val s = Servicio(ResultadoBaja.Eliminada(0))
        val f = sinCorreo(s = s)
        f.escribirCorreo("ana@example.test")
        f.pedirCodigo()
        f.escribirCodigo("123456")
        f.confirmar(sinGoogle)
        assertEquals(listOf<Reautenticacion>(Reautenticacion.Codigo("123456")), s.reautenticaciones)
        assertEquals(PasoBaja.ELIMINADA, f.estado.value.paso)
    }

    @Test
    fun siElCodigoNoSirveConUnCorreoEscritoSeDiceQueSeaElDeLaCuenta() = runBlocking {
        val s = Servicio(ResultadoBaja.Rechazada(MotivoBaja.CODIGO_INCORRECTO, "El código venció o ya se usó. Pide uno nuevo."))
        val f = sinCorreo(s = s)
        f.escribirCorreo("otra@example.test")
        f.pedirCodigo()
        f.escribirCodigo("123456")
        f.confirmar(sinGoogle)
        val m = f.estado.value.errorCodigo
        assertNotNull(m)
        assertTrue(m!!, m.contains("correo con el que creaste tu cuenta"))
    }

    @Test
    fun usarOtroCorreoVuelveAlCampoSinPerderLoEscrito() = runBlocking {
        val c = Codigos()
        val f = sinCorreo(c = c)
        f.escribirCorreo("equivocado@example.test")
        f.pedirCodigo()
        assertTrue(f.estado.value.codigoEnviado)
        f.usarOtroCorreo()
        val e = f.estado.value
        assertFalse(e.codigoEnviado)
        assertNull(e.correoDelCodigo)
        assertEquals("equivocado@example.test", e.correo)
        f.escribirCorreo("bien@example.test")
        f.pedirCodigo()
        assertEquals(listOf("equivocado@example.test", "bien@example.test"), c.correos)
    }

    @Test
    fun siNoSePudoMandarElCodigoAlCorreoEscritoSeDiceYSePuedeReintentar() = runBlocking {
        val f = sinCorreo(c = Codigos(IOException("sin red")))
        f.escribirCorreo("ana@example.test")
        f.pedirCodigo()
        assertEquals(MENSAJE_BAJA_SIN_SENAL, f.estado.value.mensaje)
        assertFalse(f.estado.value.codigoEnviado)
        assertFalse(f.estado.value.pidiendoCodigo)
        assertEquals("ana@example.test", f.estado.value.correo)
    }

    @Test
    fun sinServicioParaPedirCodigosSigueSiendoSoloSoporte() = runBlocking {
        // La app siempre trae el servicio; sin él (versión rota) no se promete un código que no se puede pedir.
        val s = Servicio(ResultadoBaja.Rechazada(MotivoBaja.FALTA_CREDENCIAL, "Pide el código…", listOf(MetodoReauth.CODIGO)))
        val f = FlujoBaja(s, MetodoReauth.CONTRASENA, googleDisponible = false)
        assertFalse(f.estado.value.codigoOfrecido)
        f.escribirContrasena("x")
        f.confirmar(sinGoogle)
        assertTrue(f.estado.value.soloSoporte)
        assertEquals(FlujoBaja.MENSAJE_SIN_CORREO, f.estado.value.mensaje)
    }

    @Test
    fun unaCuentaConContrasenaSinCorreoPuedePasarAlCodigoSiElApiLoPide() = runBlocking {
        val s = Servicio(ResultadoBaja.Rechazada(MotivoBaja.FALTA_CREDENCIAL, "Pide el código…", listOf(MetodoReauth.CODIGO)))
        val f = sinCorreo(s = s, metodo = MetodoReauth.CONTRASENA)
        f.escribirContrasena("x")
        f.confirmar(sinGoogle)
        assertEquals(MetodoReauth.CODIGO, f.estado.value.metodo)
        assertTrue(f.estado.value.faltaCorreo)
        assertFalse(f.estado.value.soloSoporte)
    }

    @Test
    fun alReiniciarLaHojaSeOlvidaElCorreoEscrito() {
        val f = sinCorreo()
        f.escribirCorreo("ana@example.test")
        f.reiniciar()
        assertEquals("", f.estado.value.correo)
        assertTrue(f.estado.value.faltaCorreo)
    }
}
