package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** «Crear evento» v4: qué dice la tarjeta del arte (sin inventar imágenes), los resúmenes y la zona que se abre sola. */
class CrearEventoV4Test {
    private fun archivo(nombre: String) =
        "{\"name\":\"$nombre\",\"width\":1080,\"height\":1350,\"focal\":{\"x\":0.5,\"y\":0.2},\"jpg\":\"/media/art/A1/$nombre.jpg\",\"webp\":\"/media/art/A1/$nombre.webp\",\"widths\":[320,640]}"

    private val arteJson = "{\"version\":1,\"id\":\"A1\",\"eventHue\":212,\"kind\":\"commons\"," +
        "\"variants\":{\"card\":{\"clean\":${archivo("card-clean")}},\"poster\":{\"clean\":${archivo("poster-clean")}}}}"

    @Test
    fun `sin arte ni cartel el arte se arma al crear y no se finge una imagen`() {
        assertEquals(EstadoDelArte.SE_ARMA_AL_CREAR, estadoDelArteDelBorrador(BorradorDeEvento(), hayCartel = false))
    }

    @Test
    fun `con cartel subido ese cartel es el arte`() {
        assertEquals(EstadoDelArte.CARTEL_PROPIO, estadoDelArteDelBorrador(BorradorDeEvento(), hayCartel = true))
    }

    @Test
    fun `con artwork del API el arte esta listo aunque no haya cartel`() {
        val b = parseBorrador("{\"title\":\"X\",\"artwork\":$arteJson}")
        assertNotNull(b.arte)
        assertEquals(EstadoDelArte.LISTO, estadoDelArteDelBorrador(b, hayCartel = false))
        assertEquals("Listo · 2 tamaños", textoDeTamanosDeArte(b.arte!!))
    }

    @Test
    fun `un borrador sin artwork lo deja en nulo`() {
        assertNull(parseBorrador("{\"title\":\"X\"}").arte)
        assertNull(parseBorrador("{\"title\":\"X\",\"artwork\":null}").arte)
    }

    @Test
    fun `la respuesta del arte del evento se lee o queda en nulo`() {
        assertNotNull(parseArteDeEventoAdmin("{\"artwork\":$arteJson}"))
        assertNull(parseArteDeEventoAdmin("{\"artwork\":null}"))
        assertNull(parseArteDeEventoAdmin("no es json"))
    }

    @Test
    fun `el mapa del recinto se dice con palabras`() {
        assertEquals("Sin mapa", etiquetaDelEstadoDelMapa(false, "PUBLISHED"))
        assertEquals("Publicado", etiquetaDelEstadoDelMapa(true, "PUBLISHED"))
        assertEquals("En revisión", etiquetaDelEstadoDelMapa(true, "REVIEW"))
        assertEquals("Borrador", etiquetaDelEstadoDelMapa(true, "DRAFT"))
        assertEquals("Con mapa", etiquetaDelEstadoDelMapa(true, null))
    }

    @Test
    fun `el resumen de zonas y de cupo`() {
        assertEquals("5 zonas · 5,634 lugares", resumenDeZonasCreadas(5, 5634))
        assertEquals("1 zona", resumenDeZonasCreadas(1, 0))
        assertEquals("409 lugares", textoDeCupoDeZona(409))
        assertEquals("1 lugar", textoDeCupoDeZona(1))
        assertEquals("Sin cupo", textoDeCupoDeZona(null))
        assertEquals("\$2,450", textoDePrecioDeZona(2450.0))
        assertEquals("Sin precio", textoDePrecioDeZona(0.0))
    }

    @Test
    fun `se abre sola la primera zona incompleta`() {
        val completas = listOf(ZonaDeBorrador("VIP", 2450.0, 409), ZonaDeBorrador("General", 690.0, 1500))
        assertEquals(-1, primeraZonaIncompleta(completas))
        assertEquals(2, primeraZonaIncompleta(completas + ZonaDeBorrador("", 0.0, null)))
        assertEquals(1, primeraZonaIncompleta(listOf(completas[0], ZonaDeBorrador("Palco", 900.0, null))))
    }

    @Test
    fun `solo lo deducido o lo que no venia se marca en duda`() {
        assertTrue(datoEnDuda(DatoConOrigen("deducido", "")))
        assertTrue(datoEnDuda(DatoConOrigen("falta", "")))
        assertFalse(datoEnDuda(DatoConOrigen("cartel", "27 de febrero")))
        assertFalse(datoEnDuda(DatoConOrigen("texto", "sábado")))
        assertFalse(datoEnDuda(null))
    }
}
