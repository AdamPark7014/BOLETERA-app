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
    fun elApartadoVigenteSeEntrega() = runBlocking {
        val devueltos = mutableListOf<PosApartado>()
        assertEquals(apartado, ApartadoDeVenta.pedirVigente({ apartado }, { devueltos += it }))
        assertTrue(devueltos.isEmpty())
    }
}
