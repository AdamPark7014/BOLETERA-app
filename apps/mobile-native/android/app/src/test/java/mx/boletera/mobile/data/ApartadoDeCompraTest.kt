package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** `POST orders` solo cobra un apartado de quien compra: qué sesión viaja, qué pasa con el token vencido y con el 409. */
class ApartadoDeCompraTest {

    private val pasos = mutableListOf<String>()

    private fun pedir(
        conCuenta: Boolean,
        sesionDelApartado: String? = "v2.apartado",
        vigente: String? = "v2.apartado",
        tocarCuenta: () -> Unit = {},
    ): String? = pedirConSuApartado(
        conCuenta = conCuenta,
        sesionDelApartado = sesionDelApartado,
        tocarCuenta = {
            pasos.add("cuenta")
            tocarCuenta()
        },
        sesionVigente = { vigente },
    ) { sesion ->
        pasos.add("orden")
        sesion
    }

    private val noEsTuyo = """{"statusCode":409,"code":"HOLD_NOT_YOURS","message":"Ese apartado no vale para esta compra. Vuelve al evento y elige de nuevo."}"""

    /* ── Con qué sesión se pide la orden ── */

    @Test
    fun sinCuentaViajaLaSesionConLaQueSeAparto() {
        assertEquals("v2.apartado", pedir(conCuenta = false))
        assertEquals(listOf("orden"), pasos)
    }

    @Test
    fun conCuentaSeTocaLaCuentaAntesDeCrearLaOrden() {
        assertEquals("v2.apartado", pedir(conCuenta = true))
        assertEquals(listOf("cuenta", "orden"), pasos)
    }

    @Test
    fun entrandoAMediaCompraMandaLaDelApartadoAunqueElTelefonoYaTengaOtra() {
        // Apartó sin cuenta; luego entró y el teléfono guardó otra sesión: la orden sigue saliendo con la del apartado.
        assertEquals("v2.apartado", pedir(conCuenta = true, vigente = "v2.otra"))
    }

    @Test
    fun sinSesionGuardadaEnElApartadoSeUsaLaVigente() {
        assertEquals("v2.vigente", pedir(conCuenta = false, sesionDelApartado = null, vigente = "v2.vigente"))
        assertEquals("v2.vigente", pedir(conCuenta = false, sesionDelApartado = " ", vigente = "v2.vigente"))
        assertNull(pedir(conCuenta = false, sesionDelApartado = null, vigente = null))
    }

    /* ── Token vencido a media compra ── */

    @Test
    fun conElTokenVencidoSeRenuevaAntesDeCrearYElApartadoSigueValiendo() {
        var token = "vencido"
        // `GET auth/me` es lo que dispara la renovación en el cliente.
        val sesion = pedir(conCuenta = true, tocarCuenta = { token = "nuevo" })
        assertEquals("nuevo", token)
        assertEquals("v2.apartado", sesion)
        assertEquals(listOf("cuenta", "orden"), pasos)
    }

    @Test
    fun siLaSesionYaNoSePuedeRenovarNoSeCreaLaOrden() {
        try {
            pedir(conCuenta = true, tocarCuenta = { throw ApiException(401, "Unauthorized") })
            fail("Debía fallar antes de crear la orden")
        } catch (e: ApiException) {
            assertTrue(e.esSesionVencida)
            assertEquals(CausaDePago.SESION, avisoDeFalloDePago(textoDeFalloDePago(e))?.causa)
        }
        assertEquals(listOf("cuenta"), pasos)
    }

    /* ── El 409 «no es tuyo» ── */

    @Test
    fun el409SeReconocePorSuCodigoYOfreceElegirOtraVez() {
        val conflicto = interpretarConflictoDeOrden(409, noEsTuyo)
        assertEquals(ConflictoDeOrden.ApartadoNoValido(), conflicto)
        val aviso = avisoDeConflicto(conflicto!!) { "$it" }
        assertTrue(aviso.elegirDeNuevo)
        assertFalse(aviso.compraEnProceso)
        assertEquals("Elegir otra vez", aviso.etiquetaElegir)
        assertTrue(aviso.detalle.contains("No se hizo ningún cargo"))
    }

    @Test
    fun aLaSegundaYaNoSeOfreceElegirEnBucleSinoVolverAlEvento() {
        val rechazos = RechazosDeApartado()
        assertFalse(rechazos.anotar("ev1"))
        assertTrue(rechazos.anotar("ev1"))
        assertTrue(rechazos.anotar("ev1"))
        val aviso = avisoDeConflicto(ConflictoDeOrden.ApartadoNoValido(repetido = true)) { "$it" }
        assertTrue(aviso.elegirDeNuevo)
        assertEquals("Volver al evento", aviso.etiquetaElegir)
        assertTrue(aviso.detalle.contains("Soltamos los lugares"))
    }

    @Test
    fun otroEventoOUnaOrdenCreadaEmpiezanLaCuentaDeNuevo() {
        val rechazos = RechazosDeApartado()
        assertFalse(rechazos.anotar("ev1"))
        assertFalse(rechazos.anotar("ev2"))
        rechazos.olvidar()
        assertFalse(rechazos.anotar("ev2"))
    }

    /* ── Elegir otra vez no acumula apartados ── */

    @Test
    fun alElegirOtraVezSeSueltanLosDeAntesSalvoQueYaSeanDeUnaOrden() {
        assertEquals(listOf("h1", "h2"), apartadosPorSoltar(listOf("h1", "h2"), conOrden = false))
        assertEquals(emptyList<String>(), apartadosPorSoltar(listOf("h1", "h2"), conOrden = true))
        assertEquals(emptyList<String>(), apartadosPorSoltar(emptyList(), conOrden = false))
    }

    /** Corre el reloj segundo a segundo hasta que vence, con la persona tocando solo en [toques] (ms desde el inicio). */
    private fun renovacionesPedidas(toques: Set<Long>, dura: Long = 15 * 60_000L): List<Long> {
        val vigia = VigiaDeRenovacion()
        val inicio = 1_000_000L
        val pedidas = mutableListOf<Long>()
        for (t in 0L..dura step 1000L) {
            if (t in toques) vigia.huboActividad(inicio + t)
            if (vigia.tocaPedir(listOf("h1"), inicio + dura, inicio + t)) pedidas += t
        }
        return pedidas
    }

    @Test
    fun conLaPantallaAbiertaSinUsoNoSeRenuevaYElRelojCorre() {
        assertEquals(emptyList<Long>(), renovacionesPedidas(emptySet()))
        // Llenó sus datos al entrar y se fue: a los 13 minutos ya no cuenta como activa.
        assertEquals(emptyList<Long>(), renovacionesPedidas(setOf(0L, 30_000L, 60_000L)))
    }

    @Test
    fun quienSigueEnElPagoSeRenuevaAlFaltarDosMinutos() {
        assertEquals(13 * 60_000L, renovacionesPedidas(setOf(12 * 60_000L)).first())
        assertEquals(14 * 60_000L, renovacionesPedidas(setOf(14 * 60_000L)).first())
    }

    @Test
    fun conElTopeOUnApiAnteriorNoSeInsisteConEseApartado() {
        val vigia = VigiaDeRenovacion()
        vigia.huboActividad(1_000_000L)
        assertEquals(true, vigia.tocaPedir(listOf("h1"), 1_060_000L, 1_000_000L))
        vigia.anotar(listOf("h1"), Renovacion.NoMas)
        assertEquals(false, vigia.tocaPedir(listOf("h1"), 1_060_000L, 1_030_000L))
        assertEquals(true, vigia.tocaPedir(listOf("h2"), 1_060_000L, 1_030_000L))
    }

    @Test
    fun loQueContestaRenovar() = kotlinx.coroutines.runBlocking {
        assertEquals(Renovacion.Renovado(900), renovacion { 900 })
        assertEquals(Renovacion.Vencido, renovacion { throw ApiException(409, "x", errorCode = "HOLD_EXPIRED") })
        assertEquals(Renovacion.NoMas, renovacion { throw ApiException(404, "Cannot POST") })
        for (codigo in listOf("HOLD_RENEW_LIMIT", "SEAT_PAYING", "HOLD_NOT_YOURS", "HOLD_CONVERTED")) {
            assertEquals(Renovacion.NoMas, renovacion { throw ApiException(409, "x", errorCode = codigo) })
        }
        assertEquals(Renovacion.SinRespuesta, renovacion { throw java.io.IOException("sin señal") })
    }

    @Test
    fun elRelojDelPagoEsElDelServidor() = kotlinx.coroutines.runBlocking {
        val ahora = java.time.Instant.parse("2026-12-25T18:00:00Z").toEpochMilli()
        val viejo = "2026-12-25T18:10:00Z"
        suspend fun reloj(ttl: suspend () -> Int) = vencimientoDelServidor(viejo, { ahora }, ttl)
        assertEquals("2026-12-25T18:01:30Z", reloj { 90 })
        // Solo vence si el servidor lo dice. API anterior (404), ya comprado o sin señal: se deja el que había.
        assertEquals("2026-12-25T18:00:00Z", reloj { throw ApiException(409, "x", errorCode = "HOLD_EXPIRED") })
        assertEquals(viejo, reloj { throw ApiException(404, "Cannot GET") })
        assertEquals(viejo, reloj { throw ApiException(409, "x", errorCode = "HOLD_CONVERTED") })
        assertEquals(viejo, reloj { throw java.io.IOException("sin señal") })
    }
}
