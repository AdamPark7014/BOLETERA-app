package mx.boletera.mobile.data

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException

/** Cómo acabó de verdad: decide si el siguiente intento es el mismo papel o una reimpresión. */
sealed class ResultadoDeImpresion(val estado: String, val detalle: String?) {
    /** Salió. `detalle` avisa algo que revisar (la impresora no confirma, se acabó el papel). */
    class Impresa(detalle: String? = null) : ResultadoDeImpresion("IMPRESA", detalle)

    /** No se mandó ni un byte del boleto: se puede reintentar sin miedo a sacar dos. */
    class Fallo(detalle: String) : ResultadoDeImpresion("FALLO", detalle)

    /** Se cortó a medias: pudo salir papel. */
    class Incierta(detalle: String) : ResultadoDeImpresion("INCIERTA", detalle)
}

private const val SIN_IMPRESORA =
    "La impresora no contesta. Revisa que esté encendida y que el teléfono use el mismo Wi-Fi."
private const val SIN_PAPEL = "La impresora no tiene papel. Ponle un rollo y vuelve a intentar."
private const val TAPA_ABIERTA = "La tapa de la impresora está abierta. Ciérrala y vuelve a intentar."
private const val SE_CORTO = "Se cortó la conexión a medias. Revisa qué boletos salieron."
private const val DEJO_DE_CONTESTAR = "La impresora dejó de contestar. Revisa el papel y qué boletos salieron."

/**
 * Lleva los bytes a la impresora por TCP (puerto 9100). `esperaBase` y `esperaPorBoleto` dan el tope total: sin papel la impresora
 * deja de leer y un `write` se quedaría esperando para siempre.
 */
class ImpresoraRed(
    private val nuevoSocket: () -> Socket,
    private val conectarMs: Int = 5_000,
    private val estadoMs: Int = 1_000,
    private val esperaBaseMs: Long = 20_000,
    private val esperaPorBoletoMs: Long = 4_000,
) {
    suspend fun mandar(
        host: String,
        puerto: Int,
        datos: ByteArray,
        consultaEstado: Boolean,
        boletos: Int,
    ): ResultadoDeImpresion = withContext(Dispatchers.IO) {
        val socket = try {
            nuevoSocket()
        } catch (_: IOException) {
            return@withContext ResultadoDeImpresion.Fallo(SIN_IMPRESORA)
        }
        val tope = esperaBaseMs + esperaPorBoletoMs * boletos
        // Cerrar el socket desde fuera es lo único que despierta a un `write` detenido.
        val guardia = launch {
            delay(conectarMs + 2L * estadoMs + tope)
            runCatching { socket.close() }
        }
        try {
            conversar(socket, host, puerto, datos, consultaEstado, tope)
        } finally {
            guardia.cancel()
            runCatching { socket.close() }
        }
    }

    private fun conversar(
        socket: Socket,
        host: String,
        puerto: Int,
        datos: ByteArray,
        consultaEstado: Boolean,
        tope: Long,
    ): ResultadoDeImpresion {
        var contesta = false
        try {
            socket.connect(InetSocketAddress(host, puerto), conectarMs)
            if (consultaEstado) {
                val papel = preguntar(socket, PREGUNTA_PAPEL)
                contesta = papel != null
                if (papel != null && papel and BITS_SIN_PAPEL == BITS_SIN_PAPEL) return ResultadoDeImpresion.Fallo(SIN_PAPEL)
                // Si no contestó la primera, tampoco la segunda: no se espera otra vez.
                val tapa = if (contesta) preguntar(socket, PREGUNTA_TAPA) else null
                if (tapa != null && tapa and BIT_TAPA != 0) return ResultadoDeImpresion.Fallo(TAPA_ABIERTA)
            }
        } catch (_: IOException) {
            return ResultadoDeImpresion.Fallo(SIN_IMPRESORA)
        } catch (_: IllegalArgumentException) {
            return ResultadoDeImpresion.Fallo(SIN_IMPRESORA)
        }
        // Desde aquí, cualquier corte pudo dejar papel afuera.
        try {
            socket.getOutputStream().apply { write(datos); flush() }
            if (!contesta) {
                socket.shutdownOutput()
                // Cerrar con respuestas sin leer corta la conexión en seco y la impresora puede perder el final del boleto.
                leerQue(socket, CIERRE_MS) { false }
                return ResultadoDeImpresion.Impresa()
            }
            val fin = leerQue(socket, tope) { it and MASCARA_FIN == 0 }
                ?: return ResultadoDeImpresion.Incierta(DEJO_DE_CONTESTAR)
            return ResultadoDeImpresion.Impresa(
                if (fin and FIN_SIN_PAPEL != 0) "Se acabó el papel. Revisa el último boleto." else null,
            )
        } catch (_: IOException) {
            return ResultadoDeImpresion.Incierta(SE_CORTO)
        }
    }

    private fun preguntar(socket: Socket, n: Int): Int? {
        socket.getOutputStream().apply { write(byteArrayOf(0x10, 0x04, n.toByte())); flush() }
        return leerQue(socket, estadoMs.toLong()) { it and MASCARA_ESTADO == FORMA_ESTADO }
    }

    /** El primer byte con la forma esperada, o null si no llega a tiempo o la impresora cierra. */
    private fun leerQue(socket: Socket, plazoMs: Long, sirve: (Int) -> Boolean): Int? {
        val hasta = System.nanoTime() + plazoMs * 1_000_000
        while (true) {
            val queda = (hasta - System.nanoTime()) / 1_000_000
            if (queda <= 0) return null
            socket.soTimeout = queda.toInt().coerceAtLeast(1)
            val b = try {
                socket.getInputStream().read()
            } catch (_: SocketTimeoutException) {
                return null
            }
            if (b < 0) return null
            if (sirve(b)) return b
        }
    }

    companion object {
        // DLE EOT n (ESC/POS): 4 = papel, 2 = por qué está fuera de línea. Sus respuestas siempre llevan los bits 1 y 4.
        private const val PREGUNTA_PAPEL = 4
        private const val PREGUNTA_TAPA = 2
        private const val MASCARA_ESTADO = 0x93
        private const val FORMA_ESTADO = 0x12
        private const val BITS_SIN_PAPEL = 0x60
        private const val BIT_TAPA = 0x04

        // GS r 1, que el servidor pone al final: contesta cuando ya imprimió todo, con los bits 4 y 7 en cero.
        private const val MASCARA_FIN = 0x90
        private const val FIN_SIN_PAPEL = 0x0C

        private const val CIERRE_MS = 2_000L

        /**
         * Por el Wi-Fi (o el cable) del teléfono aunque no tenga internet: si no, Android manda la conexión por los datos móviles y la
         * impresora nunca aparece.
         */
        fun enWifi(contexto: Context) = ImpresoraRed(nuevoSocket = {
            val redes = contexto.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            redLocal(redes)?.socketFactory?.createSocket() ?: Socket()
        })

        @Suppress("DEPRECATION") // `allNetworks` es la única lista inmediata; su reemplazo avisa por eventos.
        private fun redLocal(redes: ConnectivityManager?) = redes?.allNetworks?.firstOrNull { red ->
            val c = redes.getNetworkCapabilities(red) ?: return@firstOrNull false
            // Una VPN también se anuncia como Wi-Fi; por ella no se llega a la impresora.
            c.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN) &&
                (c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))
        }
    }
}
