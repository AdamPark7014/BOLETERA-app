package mx.boletera.mobile.ui.taquilla

import android.app.Application
import android.content.Context
import android.os.Looper
import androidx.compose.runtime.derivedStateOf
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.time.Duration
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import mx.boletera.mobile.data.AlmacenPrefsDeCobros
import mx.boletera.mobile.data.AlmacenPrefsDeCola
import mx.boletera.mobile.data.AlmacenPrefsDeDevoluciones
import mx.boletera.mobile.data.DevolucionesPendientes
import mx.boletera.mobile.data.EstadoApartado
import mx.boletera.mobile.data.InstantaneaDeVenta
import mx.boletera.mobile.data.cobradoSinBoleto
import mx.boletera.mobile.data.dinero
import mx.boletera.mobile.data.ColaOffline
import mx.boletera.mobile.data.VentaEnCola
import mx.boletera.mobile.data.AlmacenPrefsDeAnteriores
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.CobroConTerminal
import mx.boletera.mobile.data.CobrosEnTerminal
import mx.boletera.mobile.data.MetodoPago
import mx.boletera.mobile.data.PasoDeCobro
import mx.boletera.mobile.data.PosTerminal
import mx.boletera.mobile.data.PosTurnoLocal
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.TaquillaLocal
import mx.boletera.mobile.data.VentasSinRespuesta
import mx.boletera.mobile.data.preferenciasDeSesionDePrueba
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private data class Pedido(val metodo: String, val ruta: String, val cuerpo: String)

/** Un API de mentira en este equipo. `responder` devuelve código y cuerpo; null corta la conexión (sin señal). */
private class ServidorDePrueba : AutoCloseable {
    private val socket = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
    val url = "http://127.0.0.1:${socket.localPort}/api/v1"
    val pedidos = CopyOnWriteArrayList<Pedido>()

    @Volatile
    var responder: (Pedido) -> Pair<Int, String>? = { 200 to "{}" }

    init {
        thread(isDaemon = true) {
            while (!socket.isClosed) {
                val cliente = runCatching { socket.accept() }.getOrNull() ?: break
                thread(isDaemon = true) { runCatching { atender(cliente) } }
            }
        }
    }

    private fun atender(cliente: Socket) = cliente.use {
        val entrada = it.getInputStream().buffered()
        fun linea(): String {
            val s = StringBuilder()
            while (true) {
                val b = entrada.read()
                if (b < 0 || b == '\n'.code) break
                if (b != '\r'.code) s.append(b.toChar())
            }
            return s.toString()
        }
        val primera = linea().split(' ')
        if (primera.size < 2) return@use
        var largo = 0
        while (true) {
            val l = linea()
            if (l.isEmpty()) break
            if (l.lowercase().startsWith("content-length:")) largo = l.substringAfter(':').trim().toInt()
        }
        val cuerpo = ByteArray(largo)
        var leidos = 0
        while (leidos < largo) {
            val n = entrada.read(cuerpo, leidos, largo - leidos)
            if (n < 0) break
            leidos += n
        }
        val pedido = Pedido(primera[0], primera[1].removePrefix("/api/v1/").substringBefore('?'), String(cuerpo, Charsets.UTF_8))
        pedidos += pedido
        val (codigo, texto) = responder(pedido) ?: return@use
        val bytes = texto.toByteArray()
        val salida = it.getOutputStream()
        salida.write(
            "HTTP/1.1 $codigo X\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n"
                .toByteArray(),
        )
        salida.write(bytes)
        salida.flush()
    }

    override fun close() = socket.close()
}

/**
 * El cobro con terminal de punta a punta en el ViewModel, contra un API de mentira: la terminal solo se abre con los lugares
 * apartados y el ensayo; la venta queda fija y sobrevive a cerrar la app; anotada, se registra sola con la misma clave.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class TaquillaCobroTerminalVmTest {
    private val contexto: Context = RuntimeEnvironment.getApplication()
    private val servidor = ServidorDePrueba()

    /** Lo que se apartó (ids), para contestar con uno por boleto. */
    @Volatile
    private var apartados = listOf("h1")

    /** Con esto el cobro falla: null = se corta la conexión. */
    @Volatile
    private var cobro: (Pedido) -> Pair<Int, String>? = { vendida() }

    @Volatile
    private var sinRed = false

    /** El ensayo de cada forma de pago (`mixto` sí o no); null = el de siempre. */
    @Volatile
    private var ensayoDe: ((Boolean) -> Pair<Int, String>)? = null

    /** Con esto falla la cotización del carrito. */
    @Volatile
    private var carrito: Pair<Int, String>? = null

    /** Admisión general: el apartado contesta sin butacas. */
    @Volatile
    private var general = false

    /** «anotar» y las ventas del turno. */
    @Volatile
    private var anotar: (Pedido) -> Pair<Int, String>? = { 200 to "{}" }

    @Volatile
    private var ventas = """{"ventas":[]}"""

    @Volatile
    private var devolver: (Pedido) -> Pair<Int, String>? = { 200 to "{}" }

    /** `GET taquilla/ventas/:clientSaleId`. */
    @Volatile
    private var unaVenta = "{}"

    /** `POST taquilla/session/end`. */
    @Volatile
    private var finDeTurno: (Pedido) -> Pair<Int, String>? = { 200 to "{}" }

    /** `GET taquilla/session/summary`. */
    @Volatile
    private var resumenDelTurno = "{}"

    private fun vendida() = 200 to """{"orderId":"o1","publicId":"ORD-1","total":1500,"quantity":1,"paymentMethod":"CARD"}"""

    private fun cantidadDe(cuerpo: String): Int =
        Regex(""""quantity"\s*:\s*(\d+)""").find(cuerpo)?.groupValues?.get(1)?.toInt() ?: 1

    private fun contestar(p: Pedido): Pair<Int, String>? {
        if (sinRed) return null
        return when {
            p.ruta == "taquilla/events" -> 200 to """[{"id":"e1","title":"Noche de Boleros","startsAt":"2027-02-27T21:00:00-06:00",
                "offers":[{"id":"z1","name":"Platea baja","basePrice":1500,"remainingQuantity":50,"totalQuantity":100}]}]"""
            p.ruta == "pricing/calculate-cart" -> carrito ?: cantidadDe(p.cuerpo).let { n -> 200 to """{"subtotal":${1500 * n},"total":${1500 * n}}""" }
            p.ruta == "taquilla/holds" -> {
                apartados = (1..cantidadDe(p.cuerpo)).map { "h$it" }
                val butacas = if (general) "" else apartados.joinToString(",") { "\"A-$it\"" }
                200 to """{"holdIds":[${apartados.joinToString(",") { "\"$it\"" }}],"seatIds":[$butacas],"ttlSeconds":600}"""
            }
            p.ruta == "inventory/staff/holds/renew" -> 200 to """{"holdIds":[${apartados.joinToString(",") { "\"$it\"" }}],"ttlSeconds":600}"""
            p.ruta == "taquilla/checkout/ensayo" && ensayoDe != null ->
                ensayoDe!!(JSONObject(p.cuerpo).getJSONObject("checkoutData").optBoolean("mixed"))
            p.ruta == "taquilla/checkout/ensayo" -> {
                val n = apartados.size
                val efectivo = JSONObject(p.cuerpo).getJSONObject("checkoutData").let { v ->
                    if (v.optBoolean("mixed")) v.optJSONArray("paymentParts")?.let { partes ->
                        (0 until partes.length()).map { partes.getJSONObject(it) }.firstOrNull { it.optString("method") == "CASH" }?.optDouble("amount")
                    } else null
                }
                200 to """{"subtotal":${1500 * n},"total":${1500 * n},"cashDue":${efectivo ?: "null"},"partsMatch":true}"""
            }
            p.ruta == "taquilla/checkout" -> cobro(p)
            p.ruta == "taquilla/session/summary" -> 200 to resumenDelTurno
            p.ruta == "taquilla/session/end" -> finDeTurno(p)
            p.ruta == "taquilla/ventas" -> 200 to ventas
            p.metodo == "GET" && p.ruta.startsWith("taquilla/ventas/") -> 200 to unaVenta
            p.ruta.startsWith("taquilla/ventas/") && p.ruta.endsWith("/anotar") -> anotar(p)
            p.ruta.startsWith("taquilla/ventas/") && p.ruta.endsWith("/devolver") -> devolver(p)
            else -> 200 to "{}"
        }
    }

    @Before
    fun preparar() {
        listOf("sesion-de-prueba", "boletera_taquilla", "boletera_taquilla_terminal", "boletera_taquilla_devoluciones",
            "boletera_taquilla_anteriores")
            .forEach { contexto.getSharedPreferences(it, Context.MODE_PRIVATE).edit().clear().commit() }
        preferenciasDeSesionDePrueba = { it.getSharedPreferences("sesion-de-prueba", Context.MODE_PRIVATE) }
        servidor.responder = ::contestar
        SessionStore(contexto).guardarSesionNueva(
            """{"accessToken":"prueba","user":{"id":"u1","email":"caja@prueba.test","role":"CASHIER","organizationId":"org1"}}""",
        )
        TaquillaLocal(contexto).apply {
            guardarTerminal("org1", PosTerminal("t1", "Caja 1"))
            guardarTurno("u1", PosTurnoLocal("s1", 500.0))
        }
    }

    @After
    fun cerrar() {
        preferenciasDeSesionDePrueba = null
        servidor.close()
    }

    private fun vista(): TaquillaViewModel {
        val sesion = SessionStore(contexto)
        return TaquillaViewModel(contexto, ApiClient(sesion, servidor.url), sesion)
    }

    /** Avanza el reloj de la app hasta que se cumpla; si no, falla diciendo qué se esperaba. */
    private fun esperar(que: String, segundos: Long = 20, cumple: () -> Boolean) {
        val limite = System.nanoTime() + Duration.ofSeconds(segundos).toNanos()
        while (System.nanoTime() < limite) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(100))
            if (cumple()) return
            Thread.sleep(15)
        }
        fail("No ocurrió: $que. Pedidos: ${servidor.pedidos.map { it.ruta }}")
    }

    private fun rutas() = servidor.pedidos.map { it.ruta }

    private fun cobros() = servidor.pedidos.filter { it.ruta == "taquilla/checkout" }

    private fun claveDe(p: Pedido) = JSONObject(p.cuerpo).getJSONObject("checkoutData").getString("clientSaleId")

    private fun lista(vm: TaquillaViewModel, total: Double) = (vm.cotizacion as? Cotizacion.Lista)?.total == total

    /** Hasta «Cobra en la terminal» con tarjeta. */
    private fun conTerminalAbierta(vm: TaquillaViewModel) {
        esperar("la cotización") { lista(vm, 1500.0) }
        vm.abrirCobroCon(MetodoPago.TARJETA)
        esperar("el total confirmado") { vm.totalConfirmado }
        vm.abrirTerminal()
        esperar("la terminal") { vm.cobroAbierto != null }
    }

    @Test
    fun laTerminalSoloSeAbreConLosLugaresApartadosYElEnsayoYSinCobrarNada() {
        val vm = vista()
        conTerminalAbierta(vm)
        val abierto = vm.cobroAbierto!!
        assertEquals(1500.0, abierto.tarjeta, 0.001)
        assertEquals(PasoDeCobro.EN_TERMINAL, abierto.paso)
        assertTrue(rutas().indexOf("taquilla/holds") >= 0)
        assertTrue(rutas().indexOf("taquilla/checkout/ensayo") > rutas().indexOf("taquilla/holds"))
        assertEquals(emptyList<Pedido>(), cobros())
        // La venta queda fija: ni cantidad ni forma de pago cambian.
        assertTrue(vm.ventaBloqueada())
        vm.cambiarCantidad(1)
        vm.elegirMetodo(MetodoPago.EFECTIVO)
        assertEquals(1, vm.cantidad)
        assertEquals(MetodoPago.TARJETA, vm.metodo)
    }

    @Test
    fun conTotalEstimadoSinSenalAlVolverElMixtoApartaYEnsayaAntesDeLaTerminal() {
        val vm = vista()
        esperar("la cotización") { lista(vm, 1500.0) }
        sinRed = true
        vm.fijarConexion(false)
        vm.cambiarCantidad(1)
        esperar("el total estimado") { (vm.cotizacion as? Cotizacion.Lista)?.let { it.estimado && it.total == 3000.0 } == true }
        // La hoja se abre sin señal (en efectivo); al volver, con ella abierta, se cambia a mixto.
        vm.abrirCobroCon(MetodoPago.EFECTIVO)
        sinRed = false
        vm.fijarConexion(true)
        vm.elegirMetodo(MetodoPago.MIXTO)
        vm.cambiarEfectivoMixto("500")
        esperar("el total confirmado") { vm.totalConfirmado }
        vm.abrirTerminal()
        esperar("la terminal") { vm.cobroAbierto != null }
        assertEquals(2500.0, vm.cobroAbierto!!.tarjeta, 0.001)
        assertEquals(500.0, vm.cobroAbierto!!.efectivo, 0.001)
        val ensayo = servidor.pedidos.last { it.ruta == "taquilla/checkout/ensayo" }
        val venta = JSONObject(ensayo.cuerpo).getJSONObject("checkoutData")
        assertTrue("el mixto se ensaya como mixto", venta.optBoolean("mixed"))
        assertEquals(2, venta.getJSONArray("holdIds").length())
        assertEquals(emptyList<Pedido>(), cobros())
    }

    /** Efectivo que se manda y el servidor truena: no se sabe si quedó. */
    private fun efectivoSinRespuesta(vm: TaquillaViewModel): String {
        cobrarEnEfectivo(vm, 500 to "{}")
        esperar("la falla") { cobros().size == 1 && !vm.cobrando }
        return claveDe(cobros()[0])
    }

    private fun anterioresDe(p: Pedido): List<String> =
        JSONObject(p.cuerpo).getJSONObject("checkoutData").optJSONArray("ventasSinRespuesta")
            ?.let { a -> (0 until a.length()).map(a::getString) }.orEmpty()

    @Test
    fun siElEfectivoSinRespuestaSiQuedoLaTerminalNoSeAbreHastaVolverAEmpezar() {
        val vm = vista()
        val vieja = efectivoSinRespuesta(vm)
        vm.cerrarCobro()
        ensayoDe = { 409 to """{"code":"VENTA_ANTERIOR_REGISTRADA","clientSaleId":"$vieja","message":"La venta anterior sí quedó: ORD-1."}""" }
        // Con la hoja abierta la venta sin respuesta no se toca: se cambia de forma de pago fuera de ella.
        vm.elegirMetodo(MetodoPago.TARJETA)
        esperar("la hoja, ya con el total de tarjeta") {
            vm.abrirCobro()
            vm.hojaCobro
        }
        esperar("el aviso") { vm.errorVerificacion?.contains("sí quedó") == true }
        val ensayo = servidor.pedidos.last { it.ruta == "taquilla/checkout/ensayo" }
        assertEquals(listOf(vieja), anterioresDe(ensayo))
        vm.abrirTerminal()
        assertNull(vm.cobroAbierto)
        // Ya se le dijo: al cerrar y abrir otra venta no se vuelve a preguntar por ella.
        vm.cerrarCobro()
        ensayoDe = null
        vm.abrirCobroCon(MetodoPago.TARJETA)
        esperar("el total confirmado") { vm.totalConfirmado }
        assertEquals(emptyList<String>(), anterioresDe(servidor.pedidos.last { it.ruta == "taquilla/checkout/ensayo" }))
        assertEquals("no se cobró otra", 1, cobros().size)
    }

    @Test
    fun elEfectivoSinRespuestaSobreviveACerrarLaAppYElSiguienteCobroLoAclara() {
        val vieja = efectivoSinRespuesta(vista())
        val vm = vista()
        cobrarEnEfectivo(vm, vendida())
        esperar("la venta") { vm.exito != null }
        val preguntadas = servidor.pedidos.filter { it.ruta.startsWith("taquilla/checkout") }.flatMap(::anterioresDe)
        assertTrue(vieja in preguntadas)
        assertEquals(emptyList<String>(), VentasSinRespuesta(AlmacenPrefsDeAnteriores(contexto, "u1")).menos(null))
    }

    private fun total(cifra: Int) = 200 to """{"subtotal":$cifra,"total":$cifra,"cashDue":null,"partsMatch":true}"""

    private fun enMixtoConfirmado(vm: TaquillaViewModel) {
        esperar("la cotización") { lista(vm, 1500.0) }
        vm.abrirCobroCon(MetodoPago.MIXTO)
        vm.cambiarEfectivoMixto("500")
        esperar("el total del mixto") { vm.totalConfirmado && lista(vm, 1600.0) }
    }

    @Test
    fun deMixtoAEfectivoNoEsperaLaPeticionDelMixtoNiCobraSuTotal() {
        val suelta = CountDownLatch(1)
        val llego = CountDownLatch(1)
        ensayoDe = { mixto ->
            if (mixto) {
                llego.countDown()
                suelta.await(60, TimeUnit.SECONDS)
                total(1600)
            } else {
                total(1500)
            }
        }
        try {
            val vm = vista()
            esperar("la cotización") { lista(vm, 1500.0) }
            vm.abrirCobroCon(MetodoPago.MIXTO)
            vm.cambiarEfectivoMixto("500")
            esperar("el ensayo del mixto en camino") { llego.count == 0L }
            assertFalse(vm.totalConfirmado)
            vm.elegirMetodo(MetodoPago.EFECTIVO)
            esperar("el total en efectivo sin esperar al mixto", segundos = 8) { vm.totalConfirmado }
            assertTrue(lista(vm, 1500.0))
            // La respuesta tardía del mixto no pisa la cifra del efectivo.
            suelta.countDown()
            repeat(20) {
                shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(100))
                Thread.sleep(15)
            }
            assertTrue(vm.totalConfirmado)
            assertTrue(lista(vm, 1500.0))
            assertNull(vm.errorVerificacion)
        } finally {
            suelta.countDown()
        }
    }

    /** Lo que ve la pantalla: solo se vuelve a calcular si cambia un estado que Compose observa, como el botón de cobrar. */
    private fun botonListo(vm: TaquillaViewModel) = derivedStateOf { vm.totalConfirmado }

    @Test
    fun conElMismoTotalLaPantallaSeEnteraDeQueYaSePuedeCobrarEnEfectivo() {
        ensayoDe = { total(1500) }
        val vm = vista()
        esperar("la cotización") { lista(vm, 1500.0) }
        vm.abrirCobroCon(MetodoPago.EFECTIVO)
        val boton = botonListo(vm)
        esperar("el botón en efectivo") { boton.value }
        vm.elegirMetodo(MetodoPago.TARJETA)
        esperar("el botón con tarjeta") { boton.value }
        vm.elegirMetodo(MetodoPago.MIXTO)
        esperar("el botón en mixto") { boton.value }
        vm.elegirMetodo(MetodoPago.EFECTIVO)
        assertFalse("mientras llega el total de efectivo no se cobra", boton.value)
        esperar("el botón de vuelta en efectivo", segundos = 8) { boton.value }
        vm.confirmarCobro("")
        esperar("el cobro") { vm.exito != null }
        assertEquals(1, cobros().size)
    }

    @Test
    fun siElTotalTardaLoDiceYReintentarPideOtro() {
        val suelta = CountDownLatch(1)
        val veces = AtomicInteger()
        ensayoDe = { mixto ->
            if (!mixto && veces.incrementAndGet() == 1) suelta.await(60, TimeUnit.SECONDS)
            total(1500)
        }
        try {
            val vm = vista()
            esperar("la cotización") { lista(vm, 1500.0) }
            vm.abrirCobroCon(MetodoPago.MIXTO)
            esperar("el total del mixto") { vm.totalConfirmado }
            vm.elegirMetodo(MetodoPago.EFECTIVO)
            esperar("la primera petición en efectivo") { veces.get() == 1 }
            assertTrue("mientras espera dice «Calculando…»", vm.verificando)
            assertFalse(vm.totalTarda)
            esperar("el aviso de que tarda", segundos = 8) { vm.totalTarda }
            assertFalse(vm.totalConfirmado)
            vm.reintentarTotal()
            assertFalse(vm.totalTarda)
            esperar("el total del reintento", segundos = 8) { vm.totalConfirmado }
            assertFalse(vm.verificando)
        } finally {
            suelta.countDown()
        }
    }

    @Test
    fun unaVentaDirectaEnEfectivoSeCobraSinPasarPorOtraForma() {
        val vm = vista()
        esperar("la cotización") { lista(vm, 1500.0) }
        vm.abrirCobroCon(MetodoPago.EFECTIVO)
        val boton = botonListo(vm)
        esperar("los lugares") { vm.apartado is EstadoApartado.Listo }
        assertTrue(boton.value)
        vm.confirmarCobro("")
        esperar("el cobro") { vm.exito != null }
        assertEquals(1, cobros().size)
    }

    @Test
    fun deMixtoAEfectivoSiElEnsayoFallaSeCotizaEnEfectivo() {
        ensayoDe = { mixto -> if (mixto) total(1600) else 500 to "{}" }
        val vm = vista()
        enMixtoConfirmado(vm)
        vm.elegirMetodo(MetodoPago.EFECTIVO)
        assertFalse("la cifra del mixto no sirve para cobrar en efectivo", vm.totalConfirmado)
        esperar("la cotización en efectivo") { vm.totalConfirmado }
        assertTrue(lista(vm, 1500.0))
        vm.confirmarCobro("")
        esperar("el cobro") { cobros().isNotEmpty() }
        assertFalse(JSONObject(cobros().first().cuerpo).getJSONObject("checkoutData").optBoolean("mixed"))
    }

    @Test
    fun deMixtoAEfectivoSinTotalDelServidorNoCobraYDicePorQueHastaQueVuelve() {
        ensayoDe = { mixto -> if (mixto) total(1600) else 500 to "{}" }
        val vm = vista()
        enMixtoConfirmado(vm)
        carrito = 500 to "{}"
        vm.elegirMetodo(MetodoPago.EFECTIVO)
        esperar("el aviso") { vm.errorVerificacion != null }
        assertFalse(vm.totalConfirmado)
        vm.confirmarCobro("")
        assertEquals(emptyList<Pedido>(), cobros())
        carrito = null
        esperar("la cotización en efectivo al volver") { vm.totalConfirmado }
        assertTrue(lista(vm, 1500.0))
        assertNull(vm.errorVerificacion)
    }

    @Test
    fun unaVentaConTerminalSinConfirmarNoSePuedeCambiar() {
        val vm = vista()
        conTerminalAbierta(vm)
        cobro = { null }
        vm.yaCobre()
        esperar("el fallo del registro") { vm.errorRegistro != null && !vm.registrando }
        assertTrue(vm.ventaBloqueada())
        vm.elegirMetodo(MetodoPago.EFECTIVO)
        vm.cambiarCantidad(1)
        assertEquals(MetodoPago.TARJETA, vm.metodo)
        assertEquals(1, vm.cantidad)
        assertNotNull(vm.cobroAbierto)
    }

    @Test
    fun unCobroSinRespuestaFijaLaVentaYLaPantallaSeEntera() {
        cobro = { 500 to "{}" }
        val vm = vista()
        esperar("la cotización") { lista(vm, 1500.0) }
        vm.abrirCobroCon(MetodoPago.EFECTIVO)
        esperar("los lugares") { vm.apartado is EstadoApartado.Listo }
        val fija = derivedStateOf { vm.ventaBloqueada() }
        assertFalse(fija.value)
        vm.confirmarCobro("")
        esperar("el cobro sin respuesta") { cobros().isNotEmpty() && !vm.cobrando }
        assertTrue(fija.value)
        vm.elegirMetodo(MetodoPago.TARJETA)
        vm.cambiarCantidad(1)
        assertEquals(MetodoPago.EFECTIVO, vm.metodo)
        assertEquals(1, vm.cantidad)
    }

    @Test
    fun sinRedLaTarjetaNoAbreLaTerminal() {
        val vm = vista()
        esperar("la cotización") { lista(vm, 1500.0) }
        vm.abrirCobroCon(MetodoPago.TARJETA)
        esperar("el total confirmado") { vm.totalConfirmado }
        vm.fijarConexion(false)
        vm.abrirTerminal()
        assertNull(vm.cobroAbierto)
        assertEquals(CobroConTerminal.SIN_CONEXION, vm.errorCobro)
    }

    @Test
    fun alCerrarLaAppConLaTerminalAbiertaVuelveLaPreguntaConLaMismaClave() {
        val vm = vista()
        conTerminalAbierta(vm)
        val clave = vm.cobroAbierto!!.clientSaleId
        val otra = vista()
        assertEquals(clave, otra.cobroAbierto?.clientSaleId)
        assertTrue(otra.cobroRecuperado)
        assertTrue(otra.ventaBloqueada())
        otra.yaCobre()
        esperar("el registro") { otra.cobroAbierto == null && cobros().isNotEmpty() }
        assertEquals(clave, claveDe(cobros().first()))
    }

    @Test
    fun sinSenalTrasCobrarSeAnotaYAlVolverSeRegistraConLaMismaClave() {
        val vm = vista()
        conTerminalAbierta(vm)
        val clave = vm.cobroAbierto!!.clientSaleId
        cobro = { null }
        vm.yaCobre()
        esperar("el fallo del registro") { vm.errorRegistro != null && !vm.registrando }
        assertEquals(PasoDeCobro.COBRADA, vm.cobroAbierto?.paso)
        assertTrue(vm.sePuedeAnotar)
        assertEquals(CobroConTerminal.FALTA_DATO, vm.anotarParaElGerente("", " "))
        assertNull(vm.anotarParaElGerente("482913", ""))
        assertNull("la caja queda libre", vm.cobroAbierto)
        assertEquals(1, vm.cobrosAnotados.size)
        cobro = { vendida() }
        vm.registrarAnotados()
        esperar("la venta anotada registrada") { vm.cobrosAnotados.isEmpty() }
        assertEquals(clave, claveDe(cobros().last()))
        assertNotNull(vm.avisoDeAnotado)
        assertTrue(vm.devolucionesDelCorte.isEmpty())
    }

    private fun porDevolver() =
        409 to """{"code":"VENTA_POR_DEVOLVER","message":"Los lugares ya no están libres.","refundAmount":1500}"""

    @Test
    fun siElServidorDicePorDevolverLaAnotadaQuedaEnDevoluciones() {
        val vm = vista()
        val clave = anotada(vm)
        cobro = { porDevolver() }
        vm.registrarAnotados()
        esperar("la devolución") { vm.devolucionesPendientes.isNotEmpty() }
        val d = vm.devolucionesPendientes.single()
        assertEquals(clave, d.clientSaleId)
        assertEquals("482913", d.referencia)
        assertEquals(1500.0, d.tarjeta, 0.001)
        assertNotNull(d.lugares)
        assertTrue(vm.cobrosAnotados.isEmpty())
    }

    @Test
    fun primeroSeAnotaYDespuesSeRegistra() {
        val vm = vista()
        conTerminalAbierta(vm)
        val clave = vm.cobroAbierto!!.clientSaleId
        vm.yaCobre()
        esperar("el registro") { vm.cobroAbierto == null }
        val anotar = servidor.pedidos.indexOfFirst { it.ruta == "taquilla/ventas/$clave/anotar" }
        val checkout = servidor.pedidos.indexOfFirst { it.ruta == "taquilla/checkout" }
        assertTrue(anotar >= 0 && checkout > anotar)
        val cuerpo = JSONObject(servidor.pedidos[anotar].cuerpo)
        assertEquals("s1", cuerpo.getString("sessionId"))
        assertEquals(1500.0, cuerpo.getDouble("monto"), 0.001)
        assertEquals("CARD", cuerpo.getString("forma"))
    }

    @Test
    fun conLaVentaAnuladaNoSeRegistraNiSeAnotaDeMas() {
        val vm = vista()
        conTerminalAbierta(vm)
        val clave = vm.cobroAbierto!!.clientSaleId
        ventas = """{"ventas":[{"clientSaleId":"$clave","estado":"ANULADA","monto":1500,"forma":"CARD","sessionId":"s1"}]}"""
        anotar = { 409 to """{"code":"VENTA_ANULADA","message":"El gerente anuló esta venta."}""" }
        vm.yaCobre()
        esperar("la devolución") { vm.devolucionesPendientes.isNotEmpty() }
        assertEquals(emptyList<Pedido>(), cobros())
        assertNull(vm.cobroAbierto)
    }

    @Test
    fun sinLaFilaDeLaVentaAnuladaNoSePideDevolver() {
        val vm = vista()
        conTerminalAbierta(vm)
        anotar = { 409 to """{"code":"VENTA_ANULADA","message":"El gerente anuló esta venta."}""" }
        vm.yaCobre()
        esperar("la revisión") { vm.errorRegistro == CobroConTerminal.SIN_REVISAR_ANULADA }
        assertTrue(vm.devolucionesPendientes.isEmpty())
        assertEquals(emptyList<Pedido>(), cobros())
    }

    private fun guardados() = CobrosEnTerminal(AlmacenPrefsDeCobros(contexto), "org1")

    /** Cobro anotado sin señal, listo para probar qué pasa después. */
    private fun anotada(vm: TaquillaViewModel): String {
        conTerminalAbierta(vm)
        val clave = vm.cobroAbierto!!.clientSaleId
        cobro = { null }
        vm.yaCobre()
        esperar("el fallo del registro") { vm.errorRegistro != null && !vm.registrando }
        assertNull(vm.anotarParaElGerente("482913", ""))
        return clave
    }

    private val vencido = 400 to """{"statusCode":400,"message":"Some holds expired or missing"}"""

    @Test
    fun enVentaPorCantidadSeCongelanLasButacas() {
        val vm = vista()
        conTerminalAbierta(vm)
        val venta = JSONObject(vm.cobroAbierto!!.cuerpo).getJSONObject("checkoutData")
        assertEquals("A-h1", venta.getJSONArray("seatIds").getString(0))
    }

    @Test
    fun unRechazoQueNoEsDeVentaNoMandaADevolver() {
        val vm = vista()
        conTerminalAbierta(vm)
        cobro = { vencido }
        vm.yaCobre()
        esperar("el rechazo") { vm.errorRegistro != null && !vm.registrando }
        assertEquals(PasoDeCobro.COBRADA, vm.cobroAbierto?.paso)
        assertTrue(vm.devolucionesDelCorte.isEmpty())
        assertTrue(vm.sePuedeAnotar)
        assertEquals("quien decide es el servidor", 1, cobros().size)
    }

    @Test
    fun laAnotadaDeOtroCajeroEsperaASuCuenta() {
        val vm = vista()
        anotada(vm)
        val antes = cobros().size
        cobro = { vendida() }
        guardados().guardar(guardados().anotados().single().copy(cajeroId = "otro"))
        val otra = vista()
        otra.registrarAnotados()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        assertEquals(antes, cobros().size)
        assertEquals(1, otra.cobrosAnotados.size)
        assertTrue(otra.devolucionesPendientes.isEmpty())
    }

    @Test
    fun conOtroTurnoSeMandaConSuTurnoYElServidorDecide() {
        val vm = vista()
        anotada(vm)
        cobro = { porDevolver() }
        TaquillaLocal(contexto).guardarTurno("u1", PosTurnoLocal("s2", 500.0))
        val otra = vista()
        esperar("la devolución") { otra.devolucionesPendientes.isNotEmpty() }
        assertEquals("s1", JSONObject(cobros().last().cuerpo).getString("sessionId"))
    }

    @Test
    fun sinRedLaAnotadaEsperaYNoSeDaPorDevuelta() {
        val vm = vista()
        anotada(vm)
        sinRed = true
        vm.fijarConexion(false)
        vm.registrarAnotados()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        assertEquals(1, vm.cobrosAnotados.size)
        assertTrue(vm.devolucionesDelCorte.isEmpty())
    }

    @Test
    fun devolverSinReferenciaPideElPinYElServidorLaDejaDevuelta() {
        val vm = vista()
        val clave = anotada(vm)
        cobro = { porDevolver() }
        vm.registrarAnotados()
        esperar("la devolución") { vm.devolucionesPendientes.isNotEmpty() }
        val id = vm.devolucionesPendientes.single().id
        vm.yaDevolvi(id, "", "", "no imprimió")
        assertEquals(CobroConTerminal.DI_COMO_SE_DEVUELVE, vm.errorDevolver)
        vm.yaDevolvi(id, "", "", "no imprimió", delCajon = false)
        assertEquals(CobroConTerminal.PIDE_PIN_PARA_DEVOLVER, vm.errorDevolver)
        vm.yaDevolvi(id, "", "", "no imprimió", "1234", delCajon = false)
        esperar("la devolución anotada") { vm.devolucionesPendientes.isEmpty() }
        val cuerpo = JSONObject(servidor.pedidos.last { it.ruta == "taquilla/ventas/$clave/devolver" }.cuerpo)
        assertEquals("1234", cuerpo.getString("managerPin"))
        assertEquals("CARD", cuerpo.getString("forma"))
        assertEquals(1500.0, cuerpo.getDouble("monto"), 0.001)
    }

    @Test
    fun conReferenciaSinRedSeMarcaYSeAvisaDespues() {
        val vm = vista()
        val clave = anotada(vm)
        cobro = { porDevolver() }
        vm.registrarAnotados()
        esperar("la devolución") { vm.devolucionesPendientes.isNotEmpty() }
        sinRed = true
        vm.yaDevolvi(vm.devolucionesPendientes.single().id, "991", "", "sin señal", "1234", delCajon = false)
        esperar("la marca") { vm.devolucionesPendientes.isEmpty() && !vm.devolviendo }
        assertTrue(vm.devolucionesDelCorte.single().porAvisar)
        sinRed = false
        vm.registrarAnotados()
        esperar("el aviso al servidor") { vm.devolucionesDelCorte.none { it.porAvisar } }
        val cuerpo = JSONObject(servidor.pedidos.last { it.ruta == "taquilla/ventas/$clave/devolver" }.cuerpo)
        assertEquals("991", cuerpo.getString("referencia"))
        assertFalse(cuerpo.has("managerPin"))
        assertTrue(cuerpo.getBoolean("anotadaSinRed"))
        assertEquals("s1", cuerpo.getString("devueltaEnTurno"))
    }

    @Test
    fun enElCorteMandaLoQueDiceElServidor() {
        val vm = vista()
        val clave = anotada(vm)
        ventas = """{"ventas":[{"clientSaleId":"$clave","estado":"ANULADA","monto":1500,"forma":"CARD","sessionId":"s1"},
            {"clientSaleId":"otra","estado":"SIN_REGISTRAR","monto":200,"forma":"CARD"}]}"""
        vm.abrirCierre()
        esperar("lo del servidor") { vm.cobrosAnotados.isEmpty() && vm.sinRegistrarSoloEnServidor.size == 1 }
        val caso = vm.devolucionesDelCorte.single()
        assertEquals(clave, caso.clientSaleId)
        assertTrue(caso.paraGerente)
        assertEquals(2, vm.sinRegistrarAlCerrar)
    }

    @Test
    fun conOtraCuentaElViewModelDelAnteriorNoEnvia() {
        val vm = vista()
        anotada(vm)
        val antes = cobros().size
        cobro = { vendida() }
        SessionStore(contexto).guardarSesionNueva(
            """{"accessToken":"otra","user":{"id":"u2","email":"otra@prueba.test","role":"CASHIER","organizationId":"org1"}}""",
        )
        vm.registrarAnotados()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        assertEquals(antes, cobros().size)
        assertEquals(1, vm.cobrosAnotados.size)
    }

    @Test
    fun unRechazoAlAvisarLaDevolucionNoVuelveAPedirElDinero() {
        val vm = vista()
        anotada(vm)
        cobro = { porDevolver() }
        vm.registrarAnotados()
        esperar("la devolución") { vm.devolucionesPendientes.isNotEmpty() }
        sinRed = true
        vm.yaDevolvi(vm.devolucionesPendientes.single().id, "991", "", "sin señal", "1234", delCajon = false)
        esperar("la marca") { vm.devolucionesPendientes.isEmpty() && !vm.devolviendo }
        val avisos = { servidor.pedidos.count { it.ruta.endsWith("/devolver") } }
        val antes = avisos()
        sinRed = false
        devolver = { 403 to """{"code":"PIN_REQUERIDO","message":"Falta el PIN"}""" }
        vm.registrarAnotados()
        esperar("el aviso rechazado") { avisos() > antes }
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        assertTrue(vm.devolucionesPendientes.isEmpty())
        assertEquals("991", vm.devolucionesDelCorte.single().referenciaDevolucion)
    }

    @Test
    fun loAnuladoSinCobroNoSeDevuelveYElMontoDesconocidoNoSeInventa() {
        val vm = vista()
        val clave = anotada(vm)
        ventas = """{"ventas":[{"clientSaleId":"$clave","estado":"ANULADA","monto":0,"sinCobro":true,"sessionId":"s1"},
            {"clientSaleId":"otra","estado":"POR_DEVOLVER","monto":null,"forma":"CARD","sessionId":"s1"}]}"""
        vm.abrirCierre()
        esperar("lo del servidor") { vm.cobrosAnotados.isEmpty() && vm.devolucionesDelCorte.isNotEmpty() }
        val caso = vm.devolucionesDelCorte.single()
        assertEquals("otra", caso.clientSaleId)
        assertTrue(caso.montoPorConfirmar)
        assertEquals(0.0, caso.monto, 0.001)
    }

    @Test
    fun unaOrdenReembolsadaEnElPanelNoPideDevolverOtraVez() {
        val vm = vista()
        conTerminalAbierta(vm)
        cobro = {
            200 to """{"orderId":"o1","publicId":"ORD-1","total":1500,"quantity":1,"paymentMethod":"CARD","status":"REFUNDED"}"""
        }
        vm.yaCobre()
        esperar("el cobro cerrado") { vm.cobroAbierto == null }
        assertTrue(vm.avisoDeAnotado.orEmpty().contains(CobroConTerminal.CON_REEMBOLSO))
        assertTrue(vm.devolucionesDelCorte.isEmpty())
    }

    @Test
    fun anuladaSinCobroNoPideDevolverNada() {
        val vm = vista()
        conTerminalAbierta(vm)
        val clave = vm.cobroAbierto!!.clientSaleId
        cobro = { 409 to """{"statusCode":409,"code":"VENTA_ANULADA","message":"La venta se anuló"}""" }
        ventas = """{"ventas":[{"clientSaleId":"$clave","estado":"ANULADA","monto":0,"sinCobro":true,"sessionId":"s1"}]}"""
        vm.yaCobre()
        esperar("el cobro cerrado") { vm.cobroAbierto == null }
        assertTrue(vm.devolucionesDelCorte.isEmpty())
        assertTrue(vm.avisoDeAnotado.orEmpty().contains(CobroConTerminal.SIN_COBRO))
    }

    @Test
    fun loResueltoEnPorRevisarQuedaAnotadoParaQueNadieLoDevuelvaOtraVez() {
        ColaOffline(AlmacenPrefsDeCola(contexto, "u1")).apply {
            agregar(
                VentaEnCola(
                    clientSaleId = "cola-1", terminalId = "t1", sessionId = "s1",
                    checkoutData = """{"eventId":"e1","offerId":"z1","quantity":1,"paymentMethod":"CASH","clientSaleId":"cola-1"}""",
                    total = 1500.0, estimado = false, boletos = 1, resumen = "1 × Platea baja", creadaMs = 1L,
                    recibido = 1500.0, cambio = 0.0,
                ),
            )
            marcarRechazo("cola-1", "Ya no hay lugares.")
        }
        val vm = vista()
        vm.resolverPorRevisar("cola-1")
        val caso = vm.devolucionesDelCorte.single()
        assertEquals("cola-1", caso.clientSaleId)
        assertNotNull(caso.devueltoIso)
        assertTrue(caso.porAvisar)
        assertTrue(vm.devolucionesPendientes.isEmpty())
        // En efectivo pide PIN: no se avisa solo, va en el corte.
        assertEquals(0, servidor.pedidos.count { it.ruta.endsWith("/devolver") })
    }

    @Test
    fun alEnsenarLaDevolucionLoYaDevueltoNoSeVuelveAPedir() {
        val vm = vista()
        val id = conDevolucion(vm)
        val clave = vm.devolucionesPendientes.single().clientSaleId
        unaVenta = """{"clientSaleId":"$clave","estado":"DEVUELTA","porDevolver":0,"sessionId":"s1"}"""
        vm.revisarDevolucion(id)
        esperar("lo del servidor") { vm.devolucionesPendientes.isEmpty() }
        assertTrue(vm.avisoDeAnotado.orEmpty().contains(CobroConTerminal.YA_ESTABA_DEVUELTA))
        assertEquals(0, servidor.pedidos.count { it.ruta.endsWith("/devolver") })
    }

    @Test
    fun loDevueltoEnElServidorCierraTambienLoQueFaltaba() {
        val vm = vista()
        val id = conDevolucion(vm)
        val clave = vm.devolucionesPendientes.single().clientSaleId
        devolver = { 200 to """{"montoDelCajon":1300,"porDevolver":200}""" }
        vm.yaDevolvi(id, "991", "", "no hay terminal", "1234", delCajon = true)
        esperar("lo que falta") { vm.devolucionesPendientes.any { it.id != id } }
        unaVenta = """{"clientSaleId":"$clave","estado":"DEVUELTA","porDevolver":0,"sessionId":"s1"}"""
        vm.revisarDevolucion(vm.devolucionesPendientes.single().id)
        esperar("lo del servidor") { vm.devolucionesPendientes.isEmpty() }
        assertTrue(vm.devolucionesDelCorte.all { it.devueltoIso != null })
    }

    @Test
    fun trasUnRechazoSinAsentarLaCifraPuedeCambiar() {
        val vm = vista()
        val id = conDevolucion(vm)
        val clave = vm.devolucionesPendientes.single().clientSaleId
        devolver = { 400 to """{"statusCode":400,"code":"MONTO_INVALIDO","message":"Es más de lo que queda"}""" }
        unaVenta = """{"clientSaleId":"$clave","estado":"POR_DEVOLVER","porDevolver":500,"forma":"CARD","sessionId":"s1"}"""
        vm.yaDevolvi(id, "991", "", "se revisó", "1234", delCajon = false)
        esperar("la cifra del servidor") { vm.devolucionesPendientes.singleOrNull()?.monto == 500.0 }
        assertFalse(vm.devolucionesPendientes.single().enviada)
    }

    @Test
    fun loResueltoEnEfectivoSeAvisaDesdeElCorteConPin() {
        ColaOffline(AlmacenPrefsDeCola(contexto, "u1")).apply {
            agregar(
                VentaEnCola(
                    clientSaleId = "cola-2", terminalId = "t1", sessionId = "s1",
                    checkoutData = """{"eventId":"e1","offerId":"z1","quantity":1,"paymentMethod":"CASH","clientSaleId":"cola-2"}""",
                    total = 1500.0, estimado = false, boletos = 1, resumen = "1 × Platea baja", creadaMs = 1L,
                    recibido = 1500.0, cambio = 0.0,
                ),
            )
            marcarRechazo("cola-2", "Ya no hay lugares.")
        }
        val vm = vista()
        vm.resolverPorRevisar("cola-2")
        val caso = vm.devolucionesDelCorte.single()
        assertTrue(vm.faltaAvisarConPin(caso))
        vm.avisarConPin(caso.id, "se entregó en caja", "1234")
        esperar("el aviso") { !vm.devolviendo && !vm.devolucionesDelCorte.single().porAvisar }
        val cuerpo = JSONObject(servidor.pedidos.single { it.ruta.endsWith("/devolver") }.cuerpo)
        assertEquals("1234", cuerpo.getString("managerPin"))
        assertEquals("se entregó en caja", cuerpo.getString("motivo"))
        assertEquals("CASH", cuerpo.getString("forma"))
    }

    @Test
    fun loPorRegistrarNoSeVuelveAPedirYElGerenteLoRegistra() {
        val vm = vista()
        val clave = anotada(vm)
        ventas = """{"ventas":[{"clientSaleId":"$clave","estado":"POR_DEVOLVER","monto":1500,"porDevolver":0,
            "porRegistrar":1500,"forma":"CARD","sessionId":"s1"}]}"""
        vm.abrirCierre()
        esperar("lo del servidor") { vm.porRegistrarSoloEnServidor.size == 1 }
        assertTrue(vm.devolucionesPendientes.isEmpty())
        assertTrue(vm.devolucionesDelCorte.isEmpty())
        ventas = """{"ventas":[{"clientSaleId":"$clave","estado":"DEVUELTA","porDevolver":0,"porRegistrar":0,"sessionId":"s1"}]}"""
        vm.registrarEnCaja(clave, "se revisó", "1234")
        esperar("el registro") { !vm.devolviendo && vm.porRegistrarSoloEnServidor.isEmpty() }
        val cuerpo = JSONObject(servidor.pedidos.single { it.ruta == "taquilla/ventas/$clave/registrar" }.cuerpo)
        assertEquals("1234", cuerpo.getString("managerPin"))
        assertEquals("se revisó", cuerpo.getString("motivo"))
        assertEquals(0, servidor.pedidos.count { it.ruta.endsWith("/devolver") })
    }

    @Test
    fun siElApiPidePinPorDevolucionesSinRegistrarSeExplicaYSeRepiteConEl() {
        finDeTurno = { p ->
            if (JSONObject(p.cuerpo).has("managerPin")) {
                200 to "{}"
            } else {
                400 to """{"statusCode":400,"code":"PIN_GERENTE_REQUERIDO","message":"Falta el PIN","cuantas":1,"monto":1500}"""
            }
        }
        val vm = vista()
        esperar("el turno") { vm.turno != null }
        vm.cerrarTurno(500.0, "")
        esperar("el aviso") { !vm.cerrando && vm.errorCierre != null }
        assertEquals(CobroConTerminal.CIERRE_CON_POR_REGISTRAR, vm.errorCierre)
        assertTrue(vm.turno != null)
        vm.cerrarTurno(500.0, "1234")
        esperar("el cierre") { vm.turno == null }
        val cierre = JSONObject(servidor.pedidos.last { it.ruta == "taquilla/session/end" }.cuerpo)
        assertEquals("1234", cierre.getString("managerPin"))
    }

    private fun conDevolucion(vm: TaquillaViewModel): String {
        anotada(vm)
        cobro = { porDevolver() }
        vm.registrarAnotados()
        esperar("la devolución") { vm.devolucionesPendientes.isNotEmpty() }
        return vm.devolucionesPendientes.single().id
    }

    @Test
    fun conUn404LaVentaSigueEnLaListaYSeDiceQueLaPidaAlGerente() {
        val vm = vista()
        val id = conDevolucion(vm)
        devolver = { 404 to """{"statusCode":404,"message":"Cannot POST"}""" }
        vm.yaDevolvi(id, "991", "", "se revisó", "1234", delCajon = false)
        esperar("la respuesta") { vm.errorDevolver != null && !vm.devolviendo }
        assertEquals(CobroConTerminal.NO_SE_PUEDE_DESDE_AQUI, vm.errorDevolver)
        assertEquals(1, vm.devolucionesPendientes.size)
    }

    @Test
    fun enEfectivoDelCajonPidePinMandaLaLlaveYEnsenaLoQueSalio() {
        val vm = vista()
        val id = conDevolucion(vm)
        devolver = { 200 to """{"montoDelCajon":1500,"porDevolver":200}""" }
        vm.yaDevolvi(id, "991", delCajon = true)
        assertEquals(CobroConTerminal.PIDE_PIN_PARA_DEVOLVER, vm.errorDevolver)
        vm.yaDevolvi(id, "991", "", "no hay terminal", "1234", delCajon = true)
        esperar("la devolución anotada") { vm.devolucionesPendientes.any { it.id != id } }
        val cuerpo = JSONObject(servidor.pedidos.last { it.ruta.endsWith("/devolver") }.cuerpo)
        assertTrue(cuerpo.getBoolean("delCajon"))
        assertTrue(cuerpo.getString("devolucionId").isNotBlank())
        assertFalse(cuerpo.has("referencia"))
        assertTrue(vm.avisoDeAnotado.orEmpty().contains("Salió del cajón"))
        // Lo que el servidor dice que falta queda como otra devolución.
        assertEquals(200.0, vm.devolucionesPendientes.single().monto, 0.001)
    }

    @Test
    fun laDevolucionDistintaNoSeReintenta() {
        val vm = vista()
        val id = conDevolucion(vm)
        devolver = { 409 to """{"statusCode":409,"code":"DEVOLUCION_DISTINTA","message":"Otro monto"}""" }
        vm.yaDevolvi(id, "991", "", "se revisó", "1234", delCajon = false)
        esperar("la respuesta") { vm.errorDevolver != null && !vm.devolviendo }
        assertEquals(CobroConTerminal.YA_ANOTADA_DISTINTA, vm.errorDevolver)
        assertTrue(vm.devolucionesPendientes.isEmpty())
        assertTrue(vm.devolucionesDelCorte.single().paraGerente)
    }

    @Test
    fun cerrarConUnaAnotadaLaMandaAlCorteConPinYSigueEnviandola() {
        val vm = vista()
        val clave = anotada(vm)
        assertEquals(1, vm.sinRegistrarAlCerrar)
        assertTrue(vm.cierreNecesitaPin(500.0))
        vm.cerrarTurno(500.0, "1234")
        esperar("el cierre") { vm.turno == null }
        val cierre = JSONObject(servidor.pedidos.last { it.ruta == "taquilla/session/end" }.cuerpo)
        assertEquals("1234", cierre.getString("managerPin"))
        assertTrue(cierre.getString("motivo").length >= 8)
        assertEquals(clave, cierre.getJSONArray("pendientes").getJSONObject(0).getString("clientSaleId"))
        assertTrue(vm.cobrosAnotados.single().reportada)
        assertTrue(vm.devolucionesDelCorte.isEmpty())
        assertEquals(0, vm.sinRegistrarAlCerrar)
    }

    @Test
    fun alReabrirSePreguntaPorTodasLasVentasCongeladasNoSoloLaPrimera() {
        val vm = vista()
        conTerminalAbierta(vm)
        val primera = vm.cobroAbierto!!
        guardados().guardar(primera.copy(clientSaleId = "clave-2", creadaIso = "2099-01-01T00:00:00.000Z"))
        val otra = vista()
        assertEquals(primera.clientSaleId, otra.cobroAbierto?.clientSaleId)
        otra.noPaso()
        assertEquals("clave-2", otra.cobroAbierto?.clientSaleId)
        assertTrue(otra.cobroRecuperado)
        esperar("los lugares de la que no cobró, sueltos") { "taquilla/holds/release" in rutas() }
    }

    /** Cobro en efectivo que el API contesta con [respuesta]. */
    private fun cobrarEnEfectivo(vm: TaquillaViewModel, respuesta: Pair<Int, String>) {
        esperar("la cotización") { lista(vm, 1500.0) }
        vm.abrirCobroCon(MetodoPago.EFECTIVO)
        esperar("los lugares apartados") { vm.apartado is EstadoApartado.Listo && vm.totalConfirmado }
        cobro = { respuesta }
        vm.confirmarCobro("1500", 1500.0)
    }

    @Test
    fun elEfectivoDeUnaVentaRechazadaSeDevuelveDeUnToqueSinPin() {
        val vm = vista()
        cobrarEnEfectivo(vm, porDevolver())
        esperar("la devolución") { vm.devolucionesPendientes.isNotEmpty() }
        val d = vm.devolucionesPendientes.single()
        assertEquals(1500.0, d.efectivo, 0.001)
        assertFalse(d.paraGerente)
        assertTrue(vm.esDeUnToque(d))
        assertFalse(vm.pidePinAlDevolver(d, ""))
        assertTrue(JSONObject(cobros().last().cuerpo).getJSONObject("checkoutData").getBoolean("registraDevoluciones"))
        vm.yaDevolvi(d.id)
        esperar("la devolución anotada") { vm.devolucionesPendientes.isEmpty() && !vm.devolviendo }
        val cuerpo = JSONObject(servidor.pedidos.single { it.ruta.endsWith("/devolver") }.cuerpo)
        assertTrue(cuerpo.getBoolean("delCajon"))
        assertEquals("CASH", cuerpo.getString("forma"))
        assertEquals(1500.0, cuerpo.getDouble("monto"), 0.001)
        assertFalse(cuerpo.has("managerPin"))
        assertFalse(cuerpo.has("anotadaSinRed"))
        assertFalse(cuerpo.getString("devolucionId").contains(':'))
    }

    @Test
    fun siElApiNoAceptaElToqueSeEnsenaElPin() {
        val vm = vista()
        cobrarEnEfectivo(vm, porDevolver())
        esperar("la devolución") { vm.devolucionesPendientes.isNotEmpty() }
        val id = vm.devolucionesPendientes.single().id
        devolver = { 400 to """{"statusCode":400,"code":"PIN_GERENTE_REQUERIDO","message":"Falta el PIN"}""" }
        vm.yaDevolvi(id)
        esperar("la respuesta") { vm.errorDevolver != null && !vm.devolviendo }
        assertEquals(CobroConTerminal.SERVIDOR_PIDE_PIN, vm.errorDevolver)
        val d = vm.devolucionesPendientes.single()
        assertFalse(vm.esDeUnToque(d))
        assertTrue(vm.pidePinAlDevolver(d, ""))
    }

    @Test
    fun sinCifraDelApiNoHayToqueYElGerenteConfirmaElMonto() {
        val vm = vista()
        cobrarEnEfectivo(vm, 409 to """{"code":"VENTA_POR_DEVOLVER","message":"Los lugares ya no están libres."}""")
        esperar("la devolución") { vm.devolucionesPendientes.isNotEmpty() }
        val d = vm.devolucionesPendientes.single()
        assertTrue(d.montoPorConfirmar)
        assertFalse(vm.esDeUnToque(d))
        assertTrue(vm.pidePinAlDevolver(d, ""))
    }

    @Test
    fun elEfectivoDeUnaVentaYaDevueltaNoSeVuelveACobrarNiADevolver() {
        val vm = vista()
        cobrarEnEfectivo(vm, 409 to """{"code":"VENTA_DEVUELTA","message":"Ya se devolvió"}""")
        esperar("el aviso") { !vm.cobrando && vm.avisoDeAnotado != null }
        assertTrue(vm.avisoDeAnotado.orEmpty().contains(CobroConTerminal.YA_DEVUELTA))
        assertTrue(vm.devolucionesPendientes.isEmpty())
        assertFalse(vm.hojaCobro)
    }

    @Test
    fun siElCorteCambioSeVuelveAEnsenarAntesDeCerrar() {
        finDeTurno = { 400 to """{"statusCode":400,"code":"CORTE_CAMBIO","message":"Cambió"}""" }
        val vm = vista()
        esperar("el turno") { vm.turno != null }
        vm.cerrarTurno(500.0, "")
        esperar("el aviso") { !vm.cerrando && vm.errorCierre != null }
        assertEquals(CobroConTerminal.CORTE_CAMBIO, vm.errorCierre)
        assertTrue(vm.turno != null)
        esperar("el corte releído") { "taquilla/session/summary" in rutas() }
    }

    @Test
    fun unaDevolucionQueElApiNoAceptaNoSeReintentaSola() {
        val vm = vista()
        conDevolucion(vm)
        sinRed = true
        vm.yaDevolvi(vm.devolucionesPendientes.single().id, "991", "", "sin señal", "1234", delCajon = false)
        esperar("la marca") { vm.devolucionesPendientes.isEmpty() && !vm.devolviendo }
        val avisos = { servidor.pedidos.count { it.ruta.endsWith("/devolver") } }
        val antes = avisos()
        sinRed = false
        devolver = { 400 to """{"statusCode":400,"code":"MONTO_INVALIDO","message":"Es más de lo que queda"}""" }
        vm.registrarAnotados()
        esperar("el rechazo") { vm.devolucionesDelCorte.single().rechazada }
        assertTrue(vm.avisoDeAnotado.orEmpty().contains(CobroConTerminal.NO_SE_PUDO_REGISTRAR_ESTA))
        val trasElRechazo = avisos()
        assertEquals(antes + 1, trasElRechazo)
        vm.registrarAnotados()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        assertEquals(trasElRechazo, avisos())
        assertTrue(vm.faltaAvisarConPin(vm.devolucionesDelCorte.single()))
    }

    @Test
    fun conElRepartoEscritoMandaLoQueElApiDiceQueFalta() {
        val almacen = DevolucionesPendientes(AlmacenPrefsDeDevoluciones(contexto), "org1")
        val tarjeta = InstantaneaDeVenta(forma = MetodoPago.TARJETA, totalEsperado = 500.0, tarjeta = 500.0)
        almacen.agregar(
            cobradoSinBoleto(tarjeta, "MXN", "4821", "mixta-1", "t1", "s1", "2026-12-25T10:00:00.000Z")
                .copy(mixtoSinReparto = true, cajeroId = "u1"),
        )
        anotar = {
            200 to """{"clientSaleId":"mixta-1","estado":"POR_DEVOLVER","porDevolver":350,"repartoConocido":true,
                "reparto":{"porDevolverEfectivo":50,"porDevolverTarjeta":300}}"""
        }
        val vm = vista()
        val id = vm.devolucionesPendientes.single().id
        vm.yaDevolvi(id, "991", "", "se revisó", "1234", delCajon = false, reparto = 200.0 to 300.0)
        esperar("el reparto del API") { vm.errorDevolver != null && !vm.devolviendo }
        assertEquals(CobroConTerminal.porDevolverAsi(dinero(50.0), dinero(300.0)), vm.errorDevolver)
        assertEquals(0, servidor.pedidos.count { it.ruta.endsWith("/devolver") })
        val d = vm.devolucionesPendientes.single()
        assertEquals(50.0, d.efectivo, 0.001)
        assertEquals(300.0, d.tarjeta, 0.001)
    }

    @Test
    fun siLaTerminalNoCobroLaVentaSigueYSinRegistro() {
        val vm = vista()
        conTerminalAbierta(vm)
        vm.noPaso()
        esperar("la venta libre") { vm.cobroAbierto == null }
        assertEquals(emptyList<Pedido>(), cobros())
    }
}
