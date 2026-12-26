package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Entrar sin contraseña: el código de 6 dígitos al correo (reglas, errores del servidor y pendiente guardado). */
class CodigoAccesoTest {

    private fun api(codigo: Int, mensaje: String) = ApiException(codigo, mensaje, null, null, null, "")

    // --- lo que se escribe --------------------------------------------------------------------------------------

    @Test
    fun soloQuedanLosSeisPrimerosDigitos() {
        assertEquals("123456", ReglasCodigo.soloDigitos("123 456"))
        assertEquals("123456", ReglasCodigo.soloDigitos("123-456"))
        assertEquals("123456", ReglasCodigo.soloDigitos("1234567890"))
        assertEquals("", ReglasCodigo.soloDigitos("abc"))
    }

    @Test
    fun completoSoloConSeisDigitos() {
        assertFalse(ReglasCodigo.completo("12345"))
        assertTrue(ReglasCodigo.completo("123456"))
        assertTrue(ReglasCodigo.completo("123 456"))
    }

    @Test
    fun encuentraElCodigoEnUnTextoPegado() {
        assertEquals("482913", ReglasCodigo.codigoEn("Tu código de Black Ticket es 482913. Vence en 10 min."))
        assertEquals("482913", ReglasCodigo.codigoEn("482 913"))
        assertEquals("482913", ReglasCodigo.codigoEn("482-913"))
        assertNull(ReglasCodigo.codigoEn("pedido 12345678"))
        assertNull(ReglasCodigo.codigoEn(null))
        assertNull(ReglasCodigo.codigoEn("sin números"))
    }

    // --- tiempos -------------------------------------------------------------------------------------------------

    @Test
    fun elBotonDeReenviarEsperaLos45SegundosDelServidor() {
        val t0 = 1_000_000L
        assertEquals(45, ReglasCodigo.segundosParaReenviar(t0, t0))
        assertEquals(35, ReglasCodigo.segundosParaReenviar(t0, t0 + 10_000))
        assertEquals(1, ReglasCodigo.segundosParaReenviar(t0, t0 + 44_100))
        assertEquals(0, ReglasCodigo.segundosParaReenviar(t0, t0 + 45_000))
        assertEquals(0, ReglasCodigo.segundosParaReenviar(t0, t0 + 600_000))
    }

    @Test
    fun laCuentaRegresivaSeEscribeConMinutos() {
        assertEquals("0:45", ReglasCodigo.cuenta(45))
        assertEquals("0:07", ReglasCodigo.cuenta(7))
        assertEquals("1:05", ReglasCodigo.cuenta(65))
        assertEquals("0:00", ReglasCodigo.cuenta(-3))
    }

    @Test
    fun elCodigoVenceALos10Minutos() {
        val t0 = 5_000_000L
        val p = CodigoPendiente.nuevo("Ana@Correo.mx", t0, ReglasCodigo.VIGENCIA_S, deAlta = false)
        assertEquals("ana@correo.mx", p.correo)
        assertEquals(t0 + 600_000, p.venceEnMs)
        assertFalse(ReglasCodigo.vencio(p.venceEnMs, t0 + 599_999))
        assertTrue(ReglasCodigo.vencio(p.venceEnMs, t0 + 600_000))
        assertEquals(600, ReglasCodigo.segundosDeVigencia(p.venceEnMs, t0))
        assertEquals(0, ReglasCodigo.segundosDeVigencia(p.venceEnMs, t0 + 700_000))
        assertEquals(10, ReglasCodigo.minutosDeVigencia(600))
        assertEquals(9, ReglasCodigo.minutosDeVigencia(540))
    }

    @Test
    fun noSePidenMasDeCincoCodigosPorHora() {
        val t0 = 10_000_000L
        val envios = (0 until 5).map { t0 + it * 60_000L }
        assertTrue(ReglasCodigo.quedanEnvios(envios.take(4), t0 + 400_000))
        assertFalse(ReglasCodigo.quedanEnvios(envios, t0 + 400_000))
        // Pasada la hora del primero, vuelve a caber uno.
        assertTrue(ReglasCodigo.quedanEnvios(envios, t0 + 3_600_001))
        assertEquals(56, ReglasCodigo.minutosParaOtroEnvio(envios, t0 + 240_000))
        assertTrue(textoDeTopeDeEnvios(56).contains("56 min"))
    }

    // --- lo que contesta el servidor -------------------------------------------------------------------------------

    @Test
    fun cadaErrorDelServidorTieneSuFrase() {
        assertEquals(ErrorCodigo.Vencido, errorDeCodigo(api(400, "El código venció o ya se usó. Pide uno nuevo.")))
        assertEquals(ErrorCodigo.SinIntentos, errorDeCodigo(api(400, "Demasiados intentos. Pide un código nuevo.")))
        assertEquals(ErrorCodigo.Incompleto, errorDeCodigo(api(400, "Escribe los 6 dígitos del código.")))
        assertEquals(ErrorCodigo.Limite, errorDeCodigo(api(429, "Too Many Requests")))
    }

    @Test
    fun olvideAvisaSinRedYLimitePeroNoRevelaSiElCorreoExiste() {
        assertEquals(ErrorCodigo.SinSenal.mensaje, avisoDeOlvide(java.io.IOException("timeout")))
        assertEquals(ErrorCodigo.SinSenal.mensaje, avisoDeOlvide(api(0, "portal de wifi")))
        assertEquals(ErrorCodigo.Limite.mensaje, avisoDeOlvide(api(429, "Too Many Requests")))
        assertEquals(null, avisoDeOlvide(api(404, "No existe")))
        assertEquals(null, avisoDeOlvide(api(500, "Error")))
    }

    @Test
    fun elCodigoIncorrectoDiceCuantosIntentosQuedan() {
        val tres = errorDeCodigo(api(400, "El código no coincide. Te quedan 3 intentos."))
        assertEquals(ErrorCodigo.Incorrecto(3), tres)
        assertEquals("El código no coincide. Te quedan 3 intentos.", tres.mensaje)
        val uno = errorDeCodigo(api(400, "El código no coincide. Te queda 1 intento."))
        assertEquals(ErrorCodigo.Incorrecto(1), uno)
        assertEquals("El código no coincide. Te queda 1 intento.", uno.mensaje)
        assertEquals("El código no coincide.", ErrorCodigo.Incorrecto(null).mensaje)
    }

    @Test
    fun soloVencidoYSinIntentosPidenUnCodigoNuevo() {
        assertTrue(ErrorCodigo.Vencido.pideCodigoNuevo)
        assertTrue(ErrorCodigo.SinIntentos.pideCodigoNuevo)
        assertFalse(ErrorCodigo.Incorrecto(2).pideCodigoNuevo)
        assertFalse(ErrorCodigo.SinSenal.pideCodigoNuevo)
    }

    @Test
    fun sinRedYErroresDelServidorNoSeConfundenConUnCodigoMalo() {
        assertEquals(ErrorCodigo.SinSenal, errorDeCodigo(java.io.IOException("timeout")))
        val servidor = errorDeCodigo(api(500, "Internal server error"))
        assertTrue(servidor is ErrorCodigo.Otro)
        assertFalse(servidor.mensaje.contains("Internal", ignoreCase = true))
    }

    @Test
    fun sinCorreoDelServidorSeOfreceLaContrasena() {
        val e = errorDeCodigo(api(503, "No podemos mandar códigos en este momento. Intenta en un minuto o entra con tu contraseña."))
        assertTrue(e is ErrorCodigo.SinServicio)
        assertTrue(e.mensaje.contains("contraseña"))
        // Un 503 genérico (sin hablar de códigos) también dice qué hacer.
        val generico = errorDeCodigo(api(503, "Service Unavailable"))
        assertTrue(generico.mensaje.contains("contraseña"))
    }

    @Test
    fun laVigenciaSeLeeDeLaRespuestaYTieneTope() {
        assertEquals(600, parseVigenciaDeCodigo("""{"ok":true,"expiresInSeconds":600}"""))
        assertEquals(300, parseVigenciaDeCodigo("""{"ok":true,"expiresInSeconds":300}"""))
        assertEquals(600, parseVigenciaDeCodigo("""{"ok":true}"""))
        assertEquals(600, parseVigenciaDeCodigo("""{"expiresInSeconds":999999}"""))
        assertEquals(600, parseVigenciaDeCodigo("no es json"))
    }

    // --- el código pendiente sobrevive a cerrar la app ---------------------------------------------------------------

    @Test
    fun elPendienteSeGuardaYSeLee() {
        val t0 = 20_000_000L
        val p = CodigoPendiente.nuevo("ana@correo.mx", t0, 600, deAlta = true)
        val leido = CodigoPendiente.leer(p.toJson(), t0 + 60_000)
        assertEquals(p, leido)
        assertTrue(leido!!.deAlta)
    }

    @Test
    fun unPendienteVencidoODanadoNoSeRecupera() {
        val t0 = 20_000_000L
        val p = CodigoPendiente.nuevo("ana@correo.mx", t0, 600, deAlta = false)
        assertNull(CodigoPendiente.leer(p.toJson(), t0 + 600_000))
        assertNull(CodigoPendiente.leer("{roto", t0))
        assertNull(CodigoPendiente.leer(null, t0))
        assertNull(CodigoPendiente.leer("", t0))
    }

    @Test
    fun unReenvioSumaEnvioYReiniciaLosTiempos() {
        val t0 = 30_000_000L
        val p = CodigoPendiente.nuevo("ana@correo.mx", t0, 600, deAlta = false)
        val otro = p.conEnvio(t0 + 50_000, 600)
        assertEquals(2, otro.envios.size)
        assertEquals(t0 + 50_000, otro.enviadoEnMs)
        assertEquals(t0 + 650_000, otro.venceEnMs)
        // Los envíos de hace más de una hora ya no cuentan.
        val muchoDespues = otro.conEnvio(t0 + 4_000_000, 600)
        assertEquals(1, muchoDespues.envios.size)
    }

    // --- crear cuenta con dos campos -------------------------------------------------------------------------------

    @Test
    fun elAltaPideNombreCompletoYCorreo() {
        assertEquals("Escribe tu nombre completo.", ReglasAlta.errorNombre(""))
        assertEquals("Escribe tu nombre y tu apellido.", ReglasAlta.errorNombre("Ana"))
        assertNull(ReglasAlta.errorNombre("Ana Pérez"))
        assertNull(ReglasAlta.errorNombre("  Ana   María  Pérez "))
        assertEquals("Escribe tu correo.", ReglasAlta.errorCorreo(" "))
        assertTrue(ReglasAlta.errorCorreo("ana@")!!.contains("@"))
        assertNull(ReglasAlta.errorCorreo("ana@correo.mx"))
        assertEquals(listOf(true, true), ReglasAlta.camposConFalta("", ""))
        assertEquals(listOf(false, true), ReglasAlta.camposConFalta("Ana Pérez", "ana"))
        assertEquals(listOf(false, false), ReglasAlta.camposConFalta("Ana Pérez", "ana@correo.mx"))
    }

    @Test
    fun elNombreSeMandaEnUnSoloRenglonLimpio() {
        assertEquals("Ana María Pérez", ReglasAlta.nombreLimpio("  Ana   María \n Pérez "))
    }
}
