package mx.boletera.mobile.ui.taquilla

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.CargaPersonal
import mx.boletera.mobile.data.Impresora
import mx.boletera.mobile.data.ImpresoraRed
import mx.boletera.mobile.data.ResultadoDeImpresion
import mx.boletera.mobile.data.ServidorDeImpresion
import mx.boletera.mobile.data.TipoDeImpresion
import mx.boletera.mobile.data.TipoDeImpresora
import mx.boletera.mobile.data.TrabajoDeImpresion
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread

/** Cuándo un reintento es el mismo papel y cuándo es otro: es lo que evita boletos repetidos. */
class ImpresionEstadoTest {
    private val scope = CoroutineScope(Dispatchers.Default + Job())
    private val servidor = Servidor()
    private val estado = ImpresionEstado(
        scope, servidor,
        ImpresoraRed(::Socket, conectarMs = 500, estadoMs = 200, esperaBaseMs = 800, esperaPorBoletoMs = 0),
        recordada = { null }, recordar = {}, alVencerSesion = {},
    )
    private var impresora: ServerSocket? = null

    @After
    fun cerrar() {
        impresora?.close()
        scope.cancel()
    }

    private class Servidor : ServidorDeImpresion {
        val llaves = CopyOnWriteArrayList<String>()
        val avisos = CopyOnWriteArrayList<String>()
        var puerto = 0
        var sinSenal = false
        var yaSalio: String? = null
        var falla: Exception? = null

        override suspend fun impresoras(): List<Impresora> {
            falla?.let { throw it }
            return listOf(Impresora("i1", "Caja 1", null, "127.0.0.1", 9100, "generica-80", true, true, null))
        }
        override suspend fun tipos() = emptyList<TipoDeImpresora>()
        override suspend fun guardar(id: String?, nombre: String, host: String, puerto: Int, perfil: String) = impresoras().first()
        override suspend fun hacerPredeterminada(id: String) = Unit
        override suspend fun quitar(id: String) = Unit
        override suspend fun preparar(llave: String, tipo: TipoDeImpresion, impresoraId: String, orderId: String?): TrabajoDeImpresion {
            llaves += llave
            if (sinSenal) throw IOException("sin red")
            yaSalio?.let { return TrabajoDeImpresion("t", it, 0, 1, null, 9100, false, null) }
            return TrabajoDeImpresion("t", "PENDIENTE", 0, 1, "127.0.0.1", puerto, false, "BOLETO".toByteArray())
        }
        override suspend fun avisar(trabajo: TrabajoDeImpresion, resultado: ResultadoDeImpresion) {
            avisos += resultado.estado
        }
        override suspend fun vecesImpresa(orderId: String) = 0
    }

    private fun esperar(que: () -> Boolean) = runBlocking { withTimeout(10_000) { while (!que()) delay(10) } }

    private fun abrir() {
        estado.abrir(OrdenParaImprimir("o1", 1))
        esperar { estado.elegida != null }
    }

    private fun imprimir(): PasoDeImpresion {
        estado.imprimir()
        esperar { !estado.imprimiendo }
        return estado.paso
    }

    private fun encender() {
        impresora = ServerSocket(0, 5, InetAddress.getLoopbackAddress()).also { s ->
            servidor.puerto = s.localPort
            thread(isDaemon = true) {
                runCatching { while (true) s.accept().use { it.getInputStream().readBytes() } }
            }
        }
    }

    @Test
    fun `si el servidor todavia no sabe imprimir solo se avisa, y otra falla si deja reintentar`() {
        servidor.falla = ApiException(404, "x", body = """{"message":"Cannot GET /api/v1/taquilla/impresion","statusCode":404}""")
        estado.abrir(OrdenParaImprimir("o1", 1))
        esperar { estado.impresoras is CargaPersonal.Falla }
        assertTrue(estado.faltaEnServidor)

        servidor.falla = IOException("sin red")
        estado.cargar()
        esperar { !estado.faltaEnServidor }
        assertTrue(estado.impresoras is CargaPersonal.Falla || estado.impresoras is CargaPersonal.Cargando)
    }

    @Test
    fun `apagada y luego encendida es el mismo papel, y otro mas ya es reimpresion`() {
        servidor.puerto = ServerSocket(0).use { it.localPort }
        abrir()
        assertTrue(imprimir() is PasoDeImpresion.NoSalio)
        assertEquals("el servidor lo sabe antes de poder reintentar", listOf("FALLO"), servidor.avisos.toList())
        assertEquals(0, estado.veces)

        encender()
        assertTrue(imprimir() is PasoDeImpresion.Salio)
        assertEquals("el reintento lleva la misma llave", servidor.llaves[0], servidor.llaves[1])
        assertEquals(1, estado.veces)
        esperar { servidor.avisos.size == 2 }
        assertEquals("IMPRESA", servidor.avisos.last())

        imprimir()
        assertNotEquals("otro papel lleva otra llave", servidor.llaves[1], servidor.llaves[2])
    }

    @Test
    fun `sin senal al pedirlo conserva la llave`() {
        encender()
        abrir()
        servidor.sinSenal = true
        assertTrue(imprimir() is PasoDeImpresion.NoSalio)
        servidor.sinSenal = false
        assertTrue(imprimir() is PasoDeImpresion.Salio)
        assertEquals(servidor.llaves[0], servidor.llaves[1])
    }

    @Test
    fun `dos toques seguidos son una impresion`() {
        encender()
        abrir()
        estado.imprimir()
        estado.imprimir()
        esperar { !estado.imprimiendo }
        assertEquals(1, servidor.llaves.size)
    }

    @Test
    fun `si el servidor dice que ese papel quedo en duda, no lo da por bueno`() {
        abrir()
        servidor.yaSalio = "INCIERTA"
        assertTrue(imprimir() is PasoDeImpresion.Duda)
    }
}
