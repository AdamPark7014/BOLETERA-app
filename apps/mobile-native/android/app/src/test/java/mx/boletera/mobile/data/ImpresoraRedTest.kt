package mx.boletera.mobile.data

import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import kotlin.concurrent.thread

/** El envío por TCP contra una impresora de mentira en este mismo equipo. */
class ImpresoraRedTest {
    private val red = ImpresoraRed(::Socket, conectarMs = 1_000, estadoMs = 300, esperaBaseMs = 1_500, esperaPorBoletoMs = 0)
    private val boleto = "BOLETO".toByteArray()
    private val conFin = boleto + byteArrayOf(0x1D, 0x72, 1)
    private var abierta: Simulada? = null

    @After
    fun cerrar() {
        abierta?.servidor?.close()
    }

    /** Contesta DLE EOT con `estados` (null = no contesta) y GS r 1 con `fin`. */
    private inner class Simulada(
        val estados: Map<Int, Int>? = mapOf(4 to 0x12, 2 to 0x12),
        val fin: Int? = 0,
        /** Cuelga al recibir este número de bytes de boleto. */
        val cuelgaEn: Int? = null,
    ) {
        val servidor = ServerSocket(0, 1, InetAddress.getLoopbackAddress())
        val papel = ByteArrayOutputStream()
        val hilo = thread(isDaemon = true) {
            runCatching {
                servidor.accept().use { s ->
                    val entrada = s.getInputStream()
                    val salida = s.getOutputStream()
                    while (true) {
                        val b = entrada.read()
                        if (b < 0) break
                        if (b == 0x10) {
                            entrada.read()
                            val n = entrada.read()
                            estados?.get(n)?.let { salida.write(it); salida.flush() }
                        } else if (b == 0x1D) {
                            entrada.read(); entrada.read()
                            fin?.let { salida.write(it); salida.flush() }
                        } else {
                            papel.write(b)
                            if (papel.size() == cuelgaEn) {
                                s.setSoLinger(true, 0)
                                break
                            }
                        }
                    }
                }
            }
        }

        init {
            abierta = this
        }

        fun mandar(datos: ByteArray, consulta: Boolean = true) =
            runBlocking { red.mandar("127.0.0.1", servidor.localPort, datos, consulta, boletos = 1) }

        fun loImpreso(): ByteArray {
            hilo.join(3_000)
            return papel.toByteArray()
        }
    }

    @Test
    fun `con todo en orden sale completo y confirmado`() {
        val i = Simulada()
        val r = i.mandar(conFin)
        assertEquals("IMPRESA", r.estado)
        assertNull(r.detalle)
        assertArrayEquals(boleto, i.loImpreso())
    }

    @Test
    fun `sin papel o con la tapa abierta no manda ni un byte`() {
        val sinPapel = Simulada(estados = mapOf(4 to 0x72))
        val r = sinPapel.mandar(conFin)
        assertEquals("FALLO", r.estado)
        assertTrue(r.detalle!!.contains("papel"))
        assertEquals(0, sinPapel.loImpreso().size)
        sinPapel.servidor.close()

        val abierta = Simulada(estados = mapOf(4 to 0x12, 2 to 0x16))
        val t = abierta.mandar(conFin)
        assertEquals("FALLO", t.estado)
        assertTrue(t.detalle!!.contains("tapa"))
        assertEquals(0, abierta.loImpreso().size)
    }

    @Test
    fun `una impresora que no contesta estados imprime igual`() {
        val i = Simulada(estados = null, fin = null)
        assertEquals("IMPRESA", i.mandar(conFin).estado)
        assertArrayEquals(boleto, i.loImpreso())
    }

    @Test
    fun `si no se le pregunta, no recibe preguntas`() {
        val i = Simulada()
        assertEquals("IMPRESA", i.mandar(boleto, consulta = false).estado)
        assertArrayEquals(boleto, i.loImpreso())
    }

    @Test
    fun `si deja de contestar o cuelga a medias queda en duda, nunca como fallo`() {
        assertEquals("INCIERTA", Simulada(fin = null).mandar(conFin).estado)
        abierta?.servidor?.close()
        assertEquals("INCIERTA", Simulada(cuelgaEn = 3).mandar(conFin).estado)
    }

    @Test
    fun `si se acaba el papel en el ultimo boleto, lo avisa`() {
        val r = Simulada(fin = 0x0C).mandar(conFin)
        assertEquals("IMPRESA", r.estado)
        assertTrue(r.detalle!!.contains("papel"))
    }

    @Test
    fun `apagada o con una direccion mala es un fallo que se puede reintentar`() {
        val libre = ServerSocket(0).use { it.localPort }
        val r = runBlocking { red.mandar("127.0.0.1", libre, conFin, true, 1) }
        assertEquals("FALLO", r.estado)
    }

    @Test
    fun `una impresora trabada no deja la app esperando para siempre`() {
        // Acepta la conexión y nunca lee: el envío se llena y solo lo despierta el tope.
        ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { s ->
            val inicio = System.nanoTime()
            val r = runBlocking { red.mandar("127.0.0.1", s.localPort, ByteArray(20_000_000) { 65 }, false, 1) }
            assertEquals("INCIERTA", r.estado)
            assertTrue((System.nanoTime() - inicio) / 1_000_000 < 10_000)
        }
    }

    @Test
    fun `lee la direccion con o sin puerto`() {
        assertEquals("192.168.1.50" to 9100, leerDireccionDeImpresora(" 192.168.1.50 "))
        assertEquals("caja.local" to 9101, leerDireccionDeImpresora("caja.local:9101"))
        listOf("", "http://192.168.1.50", "192.168.1.50:", "192.168.1.50:70000", "a b").forEach {
            assertNull(it, leerDireccionDeImpresora(it))
        }
    }

    @Test
    fun `lee el trabajo con y sin bytes`() {
        val t = leerTrabajoDeImpresion(
            """{"id":"t1","estado":"PENDIENTE","copia":1,"boletos":2,"consultaEstado":true,"datos":"Qk8=",
                "impresora":{"id":"i1","nombre":"Caja 1","host":"192.168.1.50","puerto":9101}}""",
        )
        assertEquals("192.168.1.50", t.host)
        assertEquals(9101, t.puerto)
        assertArrayEquals("BO".toByteArray(), t.datos)
        val ya = leerTrabajoDeImpresion("""{"id":"t1","estado":"IMPRESA","impresora":null,"datos":null,"consultaEstado":false}""")
        assertNull(ya.datos)
        assertNull(ya.host)
    }

    @Test
    fun `solo quien administra la taquilla cambia impresoras`() {
        assertTrue(puedeAdministrarImpresoras("TAQUILLA_SUPERVISOR"))
        assertFalse(puedeAdministrarImpresoras("TAQUILLA"))
        assertFalse(puedeAdministrarImpresoras(null))
    }
}
