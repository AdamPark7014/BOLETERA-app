package mx.boletera.mobile.data

import android.app.Application
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/** Lo que se manda una sola vez no puede fallar por llegar a una conexión que el servidor ya cerró (Node: 5 s sin uso). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class ApiClientConexionTest {
    @Test
    fun `tras una pausa mas larga que la conexion la peticion sin reintento sale por una nueva`() {
        val conexiones = AtomicInteger()
        ServerSocket(0, 5, InetAddress.getByName("127.0.0.1")).use { servidor ->
            thread(isDaemon = true) {
                while (true) {
                    val cliente = runCatching { servidor.accept() }.getOrNull() ?: break
                    conexiones.incrementAndGet()
                    thread(isDaemon = true) { runCatching { atender(cliente) } }
                }
            }
            val api = ApiClient(SessionStore(RuntimeEnvironment.getApplication()), "http://127.0.0.1:${servidor.localPort}")
            runBlocking {
                assertEquals("{}", api.post("uno", JSONObject(), auth = false, sinReintentoDeRed = true))
                Thread.sleep(6_000)
                assertEquals("{}", api.post("dos", JSONObject(), auth = false, sinReintentoDeRed = true))
            }
        }
        assertEquals(2, conexiones.get())
    }

    /** Contesta y deja la conexión abierta; a los 5 s sin nada nuevo, la cierra. */
    private fun atender(cliente: Socket) = cliente.use {
        it.soTimeout = 5_000
        val entrada = it.getInputStream().bufferedReader(Charsets.ISO_8859_1)
        while (true) {
            var largo = 0
            while (true) {
                val l = entrada.readLine() ?: return@use
                if (l.isEmpty()) break
                if (l.startsWith("content-length:", ignoreCase = true)) largo = l.substringAfter(':').trim().toInt()
            }
            repeat(largo) { entrada.read() }
            it.getOutputStream().run {
                write("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}".toByteArray())
                flush()
            }
        }
    }
}
