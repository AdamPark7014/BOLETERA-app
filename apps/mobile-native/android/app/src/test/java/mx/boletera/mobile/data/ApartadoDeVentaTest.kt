package mx.boletera.mobile.data

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** La caja nunca manda apartados de otra venta (400 `HOLDS_MISMATCH` del API). */
class ApartadoDeVentaTest {
    private val apartado = PosApartado(listOf("h1", "h2", "h3"), venceMs = 1_000_000L)

    private fun clave(cantidad: Int = 3, zona: String = "luneta", funcion: String = "ev1", asientos: List<String> = emptyList()) =
        ApartadoDeVenta.clave("turno1", funcion, zona, cantidad, asientos)

    @Test
    fun laClaveCambiaConCantidadZonaFuncionOAsientos() {
        val base = clave()
        assertFalse(base == clave(cantidad = 2))
        assertFalse(base == clave(zona = "balcon"))
        assertFalse(base == clave(funcion = "ev2"))
        assertFalse(base == clave(asientos = listOf("a1", "a2", "a3")))
        assertEquals(clave(asientos = listOf("a2", "a1")), clave(asientos = listOf("a1", "a2")))
    }

    @Test
    fun soloSeMandanLosApartadosDeEstaVenta() {
        assertEquals(listOf("h1", "h2", "h3"), ApartadoDeVenta.holdIds(apartado, clave(), clave()))
        // La reconciliación bajó la cantidad o cambió la zona con los apartados de antes en la mano.
        assertTrue(ApartadoDeVenta.holdIds(apartado, clave(), clave(cantidad = 2)).isEmpty())
        assertTrue(ApartadoDeVenta.holdIds(apartado, clave(), clave(zona = "balcon")).isEmpty())
        assertTrue(ApartadoDeVenta.holdIds(null, clave(), clave()).isEmpty())
    }

    @Test
    fun conOtraVentaSeReapartaYSiNoSePuedeNoSeCobra() {
        assertEquals(AlCobrar.COBRAR, ApartadoDeVenta.alCobrar(true, clave(), clave(), cambioPendiente = false))
        assertEquals(AlCobrar.REAPARTAR, ApartadoDeVenta.alCobrar(true, clave(), clave(cantidad = 2), cambioPendiente = false))
        assertEquals(AlCobrar.BLOQUEAR, ApartadoDeVenta.alCobrar(false, clave(), clave(cantidad = 2), cambioPendiente = true))
        // Sin haber apartado nunca (sin señal al abrir) se sigue como siempre: el servidor aparta al cobrar.
        assertEquals(AlCobrar.COBRAR, ApartadoDeVenta.alCobrar(false, "", clave(), cambioPendiente = false))
    }

    @Test
    fun libresNoRecortaLoQueYaEstaApartado() {
        assertTrue(ApartadoDeVenta.eleccionAsegurada(true, true, clave(), clave()))
        assertFalse(ApartadoDeVenta.eleccionAsegurada(false, true, clave(), clave()))
        assertFalse(ApartadoDeVenta.eleccionAsegurada(true, false, clave(), clave()))
        assertFalse(ApartadoDeVenta.eleccionAsegurada(true, true, clave(), clave(cantidad = 2)))
        assertFalse(ApartadoDeVenta.eleccionAsegurada(true, true, clave(), null))
    }

    @Test
    fun reconoceElHoldsMismatchDelServidor() {
        val cuerpo = """{"code":"HOLDS_MISMATCH","message":"Los lugares apartados (3) no son los de la venta (2)."}"""
        assertTrue(ApartadoDeVenta.noSonLosLugares(ApiClient.parseError(400, cuerpo)))
        assertFalse(ApartadoDeVenta.noSonLosLugares(ApiException(400, "Some holds expired or missing")))
        assertFalse(ApartadoDeVenta.noSonLosLugares(ApiException(409, "Seat held by another user")))
    }

    @Test
    fun elApartadoDeUnCobroCerradoSeDevuelveYNoCaeEnElSiguiente() = runBlocking {
        val respuesta = CompletableDeferred<PosApartado>()
        val devueltos = mutableListOf<PosApartado>()
        var entregado: PosApartado? = null
        val viejo = launch { entregado = ApartadoDeVenta.pedirVigente({ respuesta.await() }, { devueltos += it }) }
        yield()
        viejo.cancel() // se cerró el cobro (o cambió la venta) con la petición en el aire
        respuesta.complete(apartado)
        viejo.join()
        assertNull(entregado)
        assertEquals(listOf(apartado), devueltos)
    }

    @Test
    fun siSePierdeLaRespuestaAlSoltarSeVuelveAPreguntarAlServidorYNoSeReutiliza() = runBlocking {
        val pedidos = mutableListOf<List<String>>()
        // El servidor soltó, pero la respuesta no llegó: la caja no sabe y lo guarda como pendiente.
        val sinSenal: suspend (List<String>) -> Unit = {
            pedidos += it
            throw java.io.IOException("se cortó")
        }
        val pendientes = ApartadoDeVenta.soltarPendientes(listOf(apartado), 0L, sinSenal)
        assertEquals(listOf(apartado), pendientes)
        // Al reabrir se vuelve a soltar (el API lo acepta dos veces) y ya no queda nada: los lugares se piden nuevos.
        val despues = ApartadoDeVenta.soltarPendientes(pendientes, 0L) { pedidos += it }
        assertTrue(despues.isEmpty())
        assertEquals(listOf(apartado.holdIds, apartado.holdIds), pedidos)
        // Lo vencido ya se soltó solo: ni se pregunta.
        assertTrue(ApartadoDeVenta.soltarPendientes(listOf(apartado), 2_000_000L) { throw AssertionError("no") }.isEmpty())
    }

    @Test
    fun alReabrirRapidoNoSePideNadaHastaQueTerminaElSoltado() = runBlocking {
        val fila = FilaDeApartado()
        val respuesta = CompletableDeferred<Unit>()
        val orden = mutableListOf<String>()
        val soltar = launch { fila.enFila { respuesta.await(); orden += "soltado" } }
        val apartar = launch { fila.enFila { orden += "apartado" } }
        yield()
        assertTrue(orden.isEmpty())
        respuesta.complete(Unit)
        soltar.join()
        apartar.join()
        assertEquals(listOf("soltado", "apartado"), orden)
    }

    private fun falla(code: Int, error: String? = null): suspend () -> PosApartado = {
        throw ApiException(code, "x", errorCode = error)
    }

    @Test
    fun renovarYPreguntarUsanLasRutasDeLaCaja() {
        assertEquals("inventory/staff/holds/renew", TaquillaApartados.RUTA_RENOVAR)
        assertEquals(
            "inventory/staff/holds/status?ids=h1%2Ch2&sessionId=turno+1",
            TaquillaApartados.rutaEstado("turno 1", listOf("h1", "h2")),
        )
    }

    @Test
    fun alRenovarOConsultarMandanLosSegundosDelServidorTambienElCero() {
        assertEquals(PosApartado(listOf("h1"), 91_000L), TaquillaApartados.apartadoConTiempo("""{"holdIds":["h1"],"ttlSeconds":90}""", 1_000L))
        assertEquals(PosApartado(listOf("h1"), 1_000L), TaquillaApartados.apartadoConTiempo("""{"holdIds":["h1"],"ttlSeconds":0}""", 1_000L))
        assertNull(TaquillaApartados.apartadoConTiempo("""{"holdIds":["h1"]}""", 1_000L))
    }

    @Test
    fun laCajaSoloRenuevaSiLaCajeraSigueEnElCobro() {
        val a = PosApartado(listOf("h1"), 300_000L)
        // Sin tocar nada desde que abrió el cobro (segundo 1): al faltar 90 s ya pasaron más de 3 minutos.
        assertFalse((1_000L..300_000L step 1_000L).any { TaquillaApartados.tocaRenovar(a, it, 1_000L) })
        assertTrue(TaquillaApartados.tocaRenovar(a, 215_000L, 100_000L))
        assertFalse(TaquillaApartados.tocaRenovar(a, 100_000L, 100_000L))
    }

    @Test
    fun loQueDiceElServidorDecideSiElApartadoSigue() = runBlocking {
        val vivo = PosApartado(listOf("h1"), 9_000L)
        assertEquals(EnServidor.Vivo(vivo), ApartadoDeVenta.preguntar { vivo })
        for (muerto in listOf("HOLD_EXPIRED", "HOLD_NOT_YOURS", "HOLD_CONVERTED")) {
            assertEquals(EnServidor.Muerto, ApartadoDeVenta.preguntar(falla(409, muerto)))
        }
        // API anterior (sin la ruta), tope o pagando: no se suelta ni se insiste; corre el reloj.
        for (quieto in listOf(falla(404), falla(409, "HOLD_RENEW_LIMIT"), falla(409, "SEAT_PAYING"))) {
            assertEquals(EnServidor.Conservar(volverAProbar = false), ApartadoDeVenta.preguntar(quieto))
        }
        assertEquals(EnServidor.Conservar(volverAProbar = true), ApartadoDeVenta.preguntar(falla(503)))
        assertEquals(EnServidor.Conservar(volverAProbar = true), ApartadoDeVenta.preguntar { throw java.io.IOException("sin señal") })
    }

    @Test
    fun alReabrirSeConsultaYSiViveSeSigueConElSinSoltarlo() = runBlocking {
        val mio = PosApartado(listOf("h1"), 100_000L, "venta")
        val otro = PosApartado(listOf("h2"), 100_000L, "otra")
        val r = ApartadoDeVenta.retomar(listOf(otro, mio), "venta", 0L) { mio.copy(venceMs = 300_000L, venta = "") }
        assertEquals(PosApartado(listOf("h1"), 300_000L, "venta"), r.sigue)
        assertEquals(listOf(otro), r.porSoltar)
        assertTrue(r.enDuda.isEmpty())
    }

    @Test
    fun alReabrirContraUnApiAnteriorNoSeSueltaYCorreElReloj() = runBlocking {
        val mio = PosApartado(listOf("h1"), 100_000L, "venta")
        val r = ApartadoDeVenta.retomar(listOf(mio), "venta", 0L) { throw ApiException(404, "Cannot GET") }
        assertEquals(mio, r.sigue)
        assertTrue(r.porSoltar.isEmpty())
    }

    @Test
    fun siYaNoViveSePideOtroYSinRespuestaNiSeUsaNiSeSuelta() = runBlocking {
        val mio = PosApartado(listOf("h1"), 100_000L, "venta")
        val muerto = ApartadoDeVenta.retomar(listOf(mio), "venta", 0L) { throw ApiException(409, "x", errorCode = "HOLD_EXPIRED") }
        assertEquals(null, muerto.sigue)
        assertTrue(muerto.porSoltar.isEmpty() && muerto.enDuda.isEmpty())
        val duda = ApartadoDeVenta.retomar(listOf(mio), "venta", 0L) { throw java.io.IOException("sin señal") }
        assertEquals(null, duda.sigue)
        assertEquals(listOf(mio), duda.enDuda)
        assertTrue(duda.porSoltar.isEmpty())
        // Uno que el servidor ya rechazó (sin venta) o vencido no se consulta.
        val rechazado = listOf(mio.copy(venta = ""), mio.copy(holdIds = listOf("h3"), venceMs = 0L))
        val r = ApartadoDeVenta.retomar(rechazado, "venta", 1L) { throw AssertionError("no") }
        assertEquals(null, r.sigue)
        assertEquals(rechazado, r.porSoltar)
    }

    @Test
    fun elApartadoVigenteSeEntrega() = runBlocking {
        val devueltos = mutableListOf<PosApartado>()
        assertEquals(apartado, ApartadoDeVenta.pedirVigente({ apartado }, { devueltos += it }))
        assertTrue(devueltos.isEmpty())
    }
}
