package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VersionDeAppTest {
    private val paquete = "mx.boletera.mobile.debug"

    @Test
    fun alDiaOSinEstadoNoEstorba() {
        assertEquals(EstadoDeVersion.Ok, parseEstadoDeVersion("""{"platforms":{},"status":"OK","message":null}""", paquete))
        assertEquals(EstadoDeVersion.Ok, parseEstadoDeVersion("""{"platforms":{},"status":null,"message":null}""", paquete))
        assertEquals(EstadoDeVersion.Ok, parseEstadoDeVersion("esto no es json", paquete))
        assertEquals(EstadoDeVersion.Ok, parseEstadoDeVersion("""{"status":"LO_QUE_SEA"}""", paquete))
    }

    @Test
    fun obligatoriaLlevaMensajeYTienda() {
        val r = parseEstadoDeVersion(
            """{"platforms":{"android":{"storeUrl":"https://play.google.com/store/apps/details?id=mx.boletera.mobile"}},"status":"UPDATE_REQUIRED","message":"Actualiza ya."}""",
            paquete,
        ) as EstadoDeVersion.Obligatoria
        assertEquals("Actualiza ya.", r.mensaje)
        assertEquals("https://play.google.com/store/apps/details?id=mx.boletera.mobile", r.urlTienda)
    }

    @Test
    fun disponibleUsaLaFichaDelPaqueteSiElApiNoDiceTienda() {
        val r = parseEstadoDeVersion("""{"platforms":{"android":{"storeUrl":null,"latestVersion":"1.2.0"}},"status":"UPDATE_AVAILABLE","message":null}""", paquete) as EstadoDeVersion.Disponible
        assertEquals("https://play.google.com/store/apps/details?id=mx.boletera.mobile", r.urlTienda)
        assertTrue(r.mensaje.isNotBlank())
        assertEquals("1.2.0", r.version)
    }

    @Test
    fun unaTiendaRaraSeIgnora() {
        assertEquals("https://play.google.com/store/apps/details?id=mx.x", urlDeTienda("javascript:alert(1)", "mx.x"))
        assertEquals("market://details?id=mx.x", urlDeTienda(" market://details?id=mx.x ", "mx.x"))
    }
}
