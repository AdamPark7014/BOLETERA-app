package mx.boletera.mobile.data

import mx.boletera.mobile.crypto.RotatingTicketCode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/**
 * Un boleto regalado o vendido: la lista de puerta trae sus claves que ya no abren (`rk`) y, sin señal, el QR de quien
 * lo dio se rechaza y el de quien lo recibió pasa. El escaneo viaja con la firma para que el servidor lo revise.
 */
class PuertaTransferidoTest {

    @get:Rule
    val carpeta = TemporaryFolder()

    private val vieja = "11".repeat(32)
    private val nueva = "22".repeat(32)
    private val ahora = 1_800_000_000_000L

    private fun qr(clave: String, ms: Long = ahora) = RotatingTicketCode.payload(clave, "tk1", "ev1", ms)

    private fun lista(claveVigente: String?) = parsePaginaManifiesto(
        """{"v":1,"eventId":"ev1","nextCursor":null,"signature":"s","entries":[
            {"id":"tk1","st":"S","h":"aa","rk":["$vieja"]${if (claveVigente != null) ""","k":"$claveVigente"""" else ""}}]}""",
    ).entradas

    private fun validador(claveVigente: String?) =
        ValidadorLocal("ev1", lista(claveVigente).associateBy { it.id })

    @Test
    fun elQrDelDuenoAnteriorNoEntraConClaveNiSinElla() {
        for (clave in listOf(nueva, null)) {
            val r = validador(clave).validar(qr(vieja), ModoPuerta.ENTRADA, ahora)
            val rechazo = r.resultado as ResultadoPuerta.Rechazo
            assertEquals("BOLETO TRANSFERIDO", rechazo.titulo)
            assertNull(r.escaneo)
        }
        // Una captura de horas antes también se reconoce.
        for (antes in listOf(30 * 60_000L, 20 * 3_600_000L)) {
            val captura = validador(null).validar(qr(vieja, ahora - antes), ModoPuerta.ENTRADA, ahora)
            assertEquals("BOLETO TRANSFERIDO", (captura.resultado as ResultadoPuerta.Rechazo).titulo)
        }
    }

    @Test
    fun deUnBoletoQueCambioDeDuenoNoPasaUnQrSinFirma() {
        for (firma in listOf("", "v2.", "x".repeat(32))) {
            val texto = """{"v":2,"t":"tk1","e":"ev1","s":"$firma"}"""
            val r = validador(null).validar(texto, ModoPuerta.ENTRADA, ahora)
            assertEquals("BOLETO TRANSFERIDO", (r.resultado as ResultadoPuerta.Rechazo).titulo)
        }
    }

    @Test
    fun elQrDelDuenoNuevoEntraYViajaConSuFirma() {
        for (clave in listOf(nueva, null)) {
            val r = validador(clave).validar(qr(nueva), ModoPuerta.ENTRADA, ahora)
            assertTrue(r.resultado is ResultadoPuerta.Pase)
            val escaneo = r.escaneo!!
            val firma = "v2." + RotatingTicketCode.sign(nueva, "tk1", "ev1", RotatingTicketCode.windowAt(ahora))
            assertEquals(firma, escaneo.firma)
            assertEquals(escaneo, EscaneoLocal.deLinea(escaneo.enLinea()))
            val envio = cuerpoDeSincronizacion(listOf(escaneo)).getJSONArray("scans").getJSONObject(0)
            assertEquals(firma, envio.getString("signature"))
        }
    }

    @Test
    fun lasClavesRevocadasSobrevivenEnElTelefonoConClaveVigenteOSinElla() {
        for ((clave, vence) in listOf(nueva to ahora + 3_600_000L, null to null)) {
            val almacen = AlmacenSinRed(carpeta.newFolder())
            val entradas = lista(clave)
            almacen.guardarLista(entradas.asSequence(), MetaManifiesto("ev1", null, ahora, 1, true, clavesVencenMs = vence))
            val guardada = almacen.cargarLista()["tk1"]
            assertNotNull(guardada)
            assertEquals(listOf(vieja), guardada!!.revocadas)
            assertEquals(clave, guardada.claveFirma)
        }
    }

    /** Las líneas y colas de la versión anterior de la app se siguen leyendo. */
    @Test
    fun loGuardadoAntesSeSigueLeyendo() {
        val escaneo = EscaneoLocal.deLinea("$ahora|tk1|E|zona-1")!!
        assertEquals("zona-1", escaneo.zoneId)
        assertNull(escaneo.firma)
    }
}
