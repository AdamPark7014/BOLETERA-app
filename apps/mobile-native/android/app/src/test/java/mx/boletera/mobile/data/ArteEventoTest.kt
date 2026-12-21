package mx.boletera.mobile.data

import mx.boletera.mobile.ui.comprador.aCard
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Contrato `artwork` v1: con arte se pide el recorte de cada uso; sin arte (`null` o ausente) todo sigue como hasta hoy. */
class ArteEventoTest {
    private val base = "https://api.ejemplo.test/api/v1"

    private fun archivo(nombre: String, ancho: Int, alto: Int, fx: Double, fy: Double, anchos: String) =
        "{\"name\":\"$nombre\",\"width\":$ancho,\"height\":$alto,\"focal\":{\"x\":$fx,\"y\":$fy}," +
            "\"jpg\":\"/media/art/A1/$nombre.jpg\",\"webp\":\"/media/art/A1/$nombre.webp\",\"avif\":\"/media/art/A1/$nombre.avif\",\"widths\":$anchos}"

    private val corto = "{\"version\":1,\"id\":\"A1\",\"eventHue\":212,\"kind\":\"commons\",\"credit\":\"Foto: Naty Torres · CC BY 2.0\"," +
        "\"focal\":{\"x\":0.54,\"y\":0.1},\"variants\":{" +
        "\"card\":{\"ratio\":\"4:5\",\"mode\":\"recorte\",\"clean\":${archivo("card-clean", 1080, 1350, 0.54, 0.12, "[320,640,960]")}," +
        "\"titled\":${archivo("card-titled", 1080, 1350, 0.54, 0.12, "[320,640,960]")}}," +
        "\"phone\":{\"ratio\":\"9:19.5\",\"mode\":\"recorte\",\"clean\":${archivo("phone-clean", 1170, 2535, 0.5, 0.1, "[390,780]")}}" +
        "},\"urlTemplate\":\"/media/art/{id}/{name}.{ext}?w={w}\"}"

    private fun evento(artwork: String?) =
        "{\"id\":\"e1\",\"slug\":\"e1\",\"title\":\"Daniel Boaventura\",\"startsAt\":\"2099-02-27T03:00:00Z\"," +
            "\"venue\":{\"name\":\"Auditorio\",\"city\":\"Puebla\"},\"image\":\"/demo/portadas/bo.jpg\",\"minPriceAllIn\":500,\"currency\":\"MXN\",\"offers\":[]" +
            (if (artwork == null) "" else ",\"artwork\":$artwork") + "}"

    @Test
    fun conArtworkPideElRecorteDeCadaUsoConSuPuntoFocal() {
        val ev = parseCatalogEvent(JSONObject(evento(corto)))
        val arte = ev.arte
        assertNotNull(arte)
        assertEquals(212, arte!!.matiz)
        assertEquals("Foto: Naty Torres · CC BY 2.0", arte.credito)
        assertTrue(arte.tieneCredito)
        val card = arte.archivo(UsoArte.TARJETA)!!
        assertEquals(0.54f, card.focalX, 0.001f)
        assertEquals(0.12f, card.focalY, 0.001f)
        // El recorte de teléfono trae el suyo, no el de la tarjeta.
        assertEquals(0.1f, arte.archivo(UsoArte.TELEFONO)!!.focalY, 0.001f)
    }

    @Test
    fun escogeElMenorAnchoQueCubraLaPantalla() {
        val arte = parseCatalogEvent(JSONObject(evento(corto))).arte!!
        assertEquals("$base/media/art/A1/card-clean.webp?w=320", arte.url(UsoArte.TARJETA, 300, base))
        assertEquals("$base/media/art/A1/card-clean.webp?w=640", arte.url(UsoArte.TARJETA, 600, base))
        // El ancho grande va sin ?w=, y pedir más de lo que hay también lo devuelve (nunca un ancho inventado).
        assertEquals("$base/media/art/A1/card-clean.webp", arte.url(UsoArte.TARJETA, 1080, base))
        assertEquals("$base/media/art/A1/card-clean.webp", arte.url(UsoArte.TARJETA, 4000, base))
        // La base puede traer o no la diagonal final.
        assertEquals("$base/media/art/A1/phone-clean.webp?w=780", arte.url(UsoArte.TELEFONO, 700, "$base/"))
    }

    @Test
    fun eligeTituladaSoloSiExisteYSiSePide() {
        val arte = parseCatalogEvent(JSONObject(evento(corto))).arte!!
        assertTrue(arte.url(UsoArte.TARJETA, 600, base, titulado = true)!!.contains("card-titled"))
        assertTrue(arte.url(UsoArte.TARJETA, 600, base, titulado = false)!!.contains("card-clean"))
        // El teléfono no trae titulado: se cae a la limpia en vez de quedarse sin imagen.
        assertTrue(arte.url(UsoArte.TELEFONO, 600, base, titulado = true)!!.contains("phone-clean"))
    }

    @Test
    fun unUsoQueNoTraeNoInventaNada() {
        val arte = parseCatalogEvent(JSONObject(evento(corto))).arte!!
        assertNull(arte.archivo(UsoArte.BANNER))
        assertNull(arte.url(UsoArte.BANNER, 960, base))
    }

    @Test
    fun conArtworkNuloOAusenteSeUsaElRespaldoConLaImagenDeSiempre() {
        val nulo = parseCatalogEvent(JSONObject(evento("null")))
        val ausente = parseCatalogEvent(JSONObject(evento(null)))
        assertNull(nulo.arte)
        assertNull(ausente.arte)
        // La imagen de siempre sigue ahí para el respaldo.
        assertEquals("/demo/portadas/bo.jpg", nulo.image)
        assertNull(ausente.aCard().arte)
        assertEquals("/demo/portadas/bo.jpg", ausente.aCard().imagen)
    }

    @Test
    fun unArtworkSinRecortesOCorruptoNoRompeNada() {
        assertNull(parseCatalogEvent(JSONObject(evento("{\"version\":1,\"id\":\"A1\",\"eventHue\":38,\"variants\":{}}"))).arte)
        assertNull(parseCatalogEvent(JSONObject(evento("{\"version\":1,\"id\":\"A1\"}"))).arte)
        // Un recorte sin ninguna ruta no cuenta.
        val sinRutas = "{\"version\":1,\"id\":\"A1\",\"variants\":{\"card\":{\"clean\":{\"name\":\"card-clean\",\"width\":1080,\"height\":1350}}}}"
        assertNull(parseCatalogEvent(JSONObject(evento(sinRutas))).arte)
    }

    @Test
    fun laFichaCompletaTraeElCreditoConSuEnlace() {
        val completo = "{\"version\":1,\"id\":\"A1\",\"eventHue\":38,\"source\":{\"kind\":\"commons\",\"credit\":\"Foto: Naty Torres · CC BY 2.0\"," +
            "\"pageUrl\":\"https://commons.wikimedia.org/wiki/File:Daniel_Boaventura.jpg\",\"attributionRequired\":true}," +
            "\"focal\":{\"x\":0.54,\"y\":0.1,\"face\":null,\"subject\":null,\"by\":\"ia\"},\"variants\":{\"card\":{\"clean\":${archivo("card-clean", 1080, 1350, 0.5, 0.5, "[]")}}}}"
        val arte = parseCatalogEvent(JSONObject(evento(completo))).arte!!
        assertEquals("commons", arte.tipo)
        assertEquals("Foto: Naty Torres · CC BY 2.0", arte.credito)
        assertEquals("https://commons.wikimedia.org/wiki/File:Daniel_Boaventura.jpg", arte.creditoUrl)
        // Sin lista de anchos solo existe el grande.
        assertEquals("$base/media/art/A1/card-clean.webp", arte.url(UsoArte.TARJETA, 300, base))
    }

    @Test
    fun elRespaldoTipograficoYLasFotosPropiasNoLlevanCredito() {
        val tipografia = corto.replace("\"kind\":\"commons\"", "\"kind\":\"tipografia\"").replace("\"credit\":\"Foto: Naty Torres · CC BY 2.0\"", "\"credit\":\"\"")
        val arte = parseCatalogEvent(JSONObject(evento(tipografia))).arte!!
        assertEquals("tipografia", arte.tipo)
        assertFalse(arte.tieneCredito)
    }

    @Test
    fun elMatizSeAcotaAlRangoDelContrato() {
        val raro = corto.replace("\"eventHue\":212", "\"eventHue\":999")
        assertEquals(359, parseCatalogEvent(JSONObject(evento(raro))).arte!!.matiz)
        val sinMatiz = corto.replace("\"eventHue\":212,", "")
        assertEquals(38, parseCatalogEvent(JSONObject(evento(sinMatiz))).arte!!.matiz)
    }
}
