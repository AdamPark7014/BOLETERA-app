package mx.boletera.mobile.data

import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HostDeTiendaTest {

    @Test
    fun conElApiEnSuPropioHostSeMandaElDeLaTienda() {
        assertEquals(
            "boletos.blackticketapp.com",
            HostDeTienda.deLaTienda("https://api.blackticketapp.com/api/v1", "https://boletos.blackticketapp.com"),
        )
    }

    @Test
    fun elHostSeNormalizaAMinusculasYSinPuertoNiRuta() {
        assertEquals(
            "boletos.prueba.test",
            HostDeTienda.deLaTienda("https://api.prueba.test/api/v1/", "https://Boletos.Prueba.TEST:8443/eventos"),
        )
    }

    @Test
    fun siLaTiendaYElApiCompartenHostNoHaceFaltaLaCabecera() {
        assertNull(HostDeTienda.deLaTienda("https://boletos.ejemplo.mx/api/v1", "https://BOLETOS.ejemplo.mx"))
    }

    @Test
    fun enElServidorLocalElApiEscogeSoloLaOrganizacion() {
        assertNull(HostDeTienda.deLaTienda("http://localhost:4001/api/v1", "http://localhost:3000"))
        assertNull(HostDeTienda.deLaTienda("http://10.0.2.2:4001/api/v1", "http://127.0.0.1:3000"))
        assertNull(HostDeTienda.deLaTienda("https://api.ejemplo.mx/api/v1", "http://192.168.1.20:3000"))
        assertNull(HostDeTienda.deLaTienda("https://api.ejemplo.mx/api/v1", "http://boletos.localhost:3000"))
        assertNull(HostDeTienda.deLaTienda("https://api.ejemplo.mx/api/v1", "http://[::1]:3000"))
    }

    @Test
    fun unaUrlRotaNoRompeNiMandaCabecera() {
        assertNull(HostDeTienda.deLaTienda("https://api.ejemplo.mx/api/v1", ""))
        assertNull(HostDeTienda.deLaTienda("https://api.ejemplo.mx/api/v1", "no es una url"))
    }

    /** Un cliente real cuyo último eslabón no sale a la red: devuelve la petición tal como quedó. */
    private fun peticionQueSale(host: String?, armar: Request.Builder.() -> Unit = {}): Request {
        var vista: Request? = null
        val cliente = OkHttpClient.Builder()
            .addInterceptor(HostDeTienda.Interceptor(host))
            .addInterceptor { cadena ->
                vista = cadena.request()
                Response.Builder()
                    .request(cadena.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK")
                    .body("{}".toResponseBody()).build()
            }
            .build()
        cliente.newCall(Request.Builder().url("https://api.prueba.test/api/v1/discovery/events").apply(armar).build()).execute().close()
        return vista!!
    }

    @Test
    fun cadaPeticionPublicaYPrivadaLlevaElHostDeLaTienda() {
        val publica = peticionQueSale("boletos.prueba.test")
        val privada = peticionQueSale("boletos.prueba.test") { header("Authorization", "Bearer x") }
        assertEquals("boletos.prueba.test", publica.header(HostDeTienda.CABECERA))
        assertEquals("boletos.prueba.test", privada.header(HostDeTienda.CABECERA))
        assertEquals("Bearer x", privada.header("Authorization"))
    }

    @Test
    fun sinTiendaDistintaNoSeMandaLaCabecera() {
        assertNull(peticionQueSale(null).header(HostDeTienda.CABECERA))
    }

    @Test
    fun unaCabeceraPuestaAMano_noSePisa() {
        val p = peticionQueSale("boletos.prueba.test") { header(HostDeTienda.CABECERA, "otra.tienda.test") }
        assertEquals("otra.tienda.test", p.header(HostDeTienda.CABECERA))
    }
}
