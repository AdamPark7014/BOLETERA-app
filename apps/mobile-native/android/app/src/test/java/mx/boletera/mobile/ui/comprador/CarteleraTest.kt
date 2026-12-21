package mx.boletera.mobile.ui.comprador

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.WalletEvent
import mx.boletera.mobile.data.WalletTicket
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import mx.boletera.mobile.ui.BtTemas
import org.junit.Test
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import kotlin.math.pow

class CarteleraTest {

    private fun ms(iso: String): Long =
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssX", Locale.US).also { it.timeZone = TimeZone.getTimeZone("UTC") }
            .parse(iso)!!.time

    private val ahora = ms("2026-12-12T18:00:00Z")

    private fun card(
        id: String,
        inicio: String? = "2026-12-14T02:00:00Z",
        ciudad: String? = "Puebla",
        categoria: String? = "MUSIC",
        imagen: String? = "https://x/y.jpg",
        agotado: Boolean = false,
    ) = EventoCard(id, "slug-$id", "Evento $id", inicio, "Recinto", ciudad, imagen, categoria, 500.0, agotado)

    // ── Filtros de Inicio ──

    @Test
    fun estaSemanaSoloDejaLoDeLosProximosSieteDias() {
        val eventos = listOf(
            card("hoy", inicio = "2026-12-12T23:00:00Z"),
            card("en6", inicio = "2026-12-18T20:00:00Z"),
            card("en10", inicio = "2026-12-22T20:00:00Z"),
            card("ayer", inicio = "2026-12-11T20:00:00Z"),
            card("sinFecha", inicio = null),
        )
        val ids = filtrar(eventos, FiltroInicio(estaSemana = true), ahora).map { it.id }
        assertEquals(listOf("hoy", "en6"), ids)
    }

    @Test
    fun filtraPorCiudadSinImportarMayusculasNiEspacios() {
        val eventos = listOf(card("a", ciudad = "Puebla"), card("b", ciudad = " puebla "), card("c", ciudad = "CDMX"), card("d", ciudad = null))
        assertEquals(listOf("a", "b"), filtrar(eventos, FiltroInicio(ciudad = "PUEBLA"), ahora).map { it.id })
        assertEquals(4, filtrar(eventos, FiltroInicio(), ahora).size)
    }

    @Test
    fun filtraPorCategoriaYCombinaFiltros() {
        val eventos = listOf(
            card("m1", categoria = "MUSIC"),
            card("t1", categoria = "THEATER"),
            card("m2", categoria = "music", ciudad = "CDMX"),
        )
        assertEquals(listOf("m1", "m2"), filtrar(eventos, FiltroInicio(categoria = "MUSIC"), ahora).map { it.id })
        assertEquals(listOf("m1"), filtrar(eventos, FiltroInicio(categoria = "MUSIC", ciudad = "Puebla"), ahora).map { it.id })
    }

    @Test
    fun categoriasEnEspanolYOrdenadasPorLasQueMasHay() {
        assertEquals("Conciertos", Categorias.etiqueta("MUSIC"))
        assertEquals("Teatro", Categorias.etiqueta("theater"))
        assertEquals("Deportes", Categorias.etiqueta("SPORTS"))
        assertEquals("Otros", Categorias.etiqueta(null))
        assertEquals("Raras", Categorias.etiqueta("RARAS"))
        val eventos = listOf(
            card("1", categoria = "THEATER"), card("2", categoria = "MUSIC"),
            card("3", categoria = "MUSIC"), card("4", categoria = null), card("5", categoria = "SPORTS"),
        )
        assertEquals(listOf("MUSIC", "SPORTS", "THEATER"), Categorias.presentes(eventos))
    }

    @Test
    fun ciudadesPresentesSinRepetirYSinVacias() {
        val eventos = listOf(card("1", ciudad = "Puebla"), card("2", ciudad = "CDMX"), card("3", ciudad = "Puebla"), card("4", ciudad = " "), card("5", ciudad = null))
        assertEquals(listOf("Puebla", "CDMX"), ciudadesPresentes(eventos))
    }

    @Test
    fun destacadoPrefiereCartelYBoletosDisponibles() {
        val eventos = listOf(
            card("agotado", agotado = true),
            card("sinCartel", imagen = null),
            card("bueno"),
        )
        assertEquals("bueno", elegirDestacado(eventos)?.id)
        assertEquals("sinCartel", elegirDestacado(eventos.take(2))?.id)
        assertEquals("agotado", elegirDestacado(eventos.take(1))?.id)
        assertNull(elegirDestacado(emptyList()))
    }

    @Test
    fun tituloDelCarruselSegunElFiltro() {
        assertEquals("Próximos eventos", tituloCarrusel(FiltroInicio()))
        assertEquals("Cerca de ti", tituloCarrusel(FiltroInicio(ciudad = "Puebla")))
        assertEquals("Esta semana", tituloCarrusel(FiltroInicio(estaSemana = true, ciudad = "Puebla")))
        assertEquals("Teatro", tituloCarrusel(FiltroInicio(categoria = "THEATER")))
    }

    // ── Etiqueta de preventa ──

    @Test
    fun etiquetaDeVentaDiceHoyMananaOLaFecha() {
        // 18:00 UTC = 12:00 en México (UTC-6, sin horario de verano).
        assertEquals("Venta abre hoy 5:00 p. m.", etiquetaVenta("2026-12-12T23:00:00Z", ahora))
        assertEquals("Venta abre mañana 11:00 a. m.", etiquetaVenta("2026-12-13T17:00:00Z", ahora))
        val lejos = etiquetaVenta("2026-12-20T17:00:00Z", ahora)
        assertTrue(lejos, lejos!!.startsWith("Venta abre ") && lejos.endsWith("· 11:00 a. m."))
    }

    @Test
    fun sinEtiquetaSiLaVentaYaAbrioOSinDato() {
        assertNull(etiquetaVenta("2026-12-01T17:00:00Z", ahora))
        assertNull(etiquetaVenta(null, ahora))
        assertNull(etiquetaVenta("no es fecha", ahora))
    }

    // ── Imágenes ──

    @Test
    fun urlImagenResuelveRutasRelativasContraLaWeb() {
        val web = "http://localhost:3040/"
        assertEquals("http://localhost:3040/demo/portadas/x.jpg", urlImagen("/demo/portadas/x.jpg", web))
        assertEquals("http://localhost:3040/demo/x.jpg", urlImagen("demo/x.jpg", web))
        assertEquals("https://cdn.x/y.png", urlImagen("https://cdn.x/y.png", web))
        assertEquals("https://cdn.x/y.png", urlImagen("//cdn.x/y.png", web))
        assertNull(urlImagen(null, web))
        assertNull(urlImagen("   ", web))
    }

    @Test
    fun urlImagenPideElArteDelEventoAlApi() {
        assertEquals(
            "https://api.x/api/v1/media/posters/e1-poster-a.jpg",
            urlImagen("/media/posters/e1-poster-a.jpg", "https://tienda.x", apiBase = "https://api.x/api/v1/"),
        )
    }

    @Test
    fun urlImagenPideALaMedidaSoloEnUnsplash() {
        val web = "http://w"
        assertEquals(
            "https://images.unsplash.com/photo-1?w=600&q=80",
            urlImagen("https://images.unsplash.com/photo-1?w=1600&q=80", web, 600),
        )
        assertEquals("https://images.unsplash.com/photo-1?w=600", urlImagen("https://images.unsplash.com/photo-1", web, 600))
        assertEquals("https://otro.com/a.jpg?w=1600", urlImagen("https://otro.com/a.jpg?w=1600", web, 600))
    }

    // ── Nombre ──

    @Test
    fun saludoUsaElPrimerNombreOElCorreo() {
        assertEquals("Ana", primerNombre("Ana María López", "ana@x.com"))
        assertEquals("Comprador", primerNombre(null, "comprador@demo.boletera.com"))
        assertEquals("", primerNombre(" ", null))
        assertEquals("AL", iniciales("Ana López", null))
        assertEquals("C", iniciales(null, "comprador@demo.com").take(1))
        assertEquals("?", iniciales(null, null))
    }

    // ── Boletos ──

    private fun boleto(id: String, estado: String = "SOLD") =
        WalletTicket(id = id, code = "BLT-$id", section = "Platea", row = null, seatNumber = null, status = estado, signingKey = "k$id")

    private fun cartera(id: String, inicio: String?, vararg boletos: WalletTicket) =
        Wallet("ORD-$id", WalletEvent("ev-$id", "Evento $id", inicio, "Recinto"), 15, boletos.toList())

    @Test
    fun laInsigniaCuentaSoloBoletosVigentesDeEventosPorVenir() {
        val carteras = listOf(
            cartera("a", "2026-12-14T02:00:00Z", boleto("1"), boleto("2"), boleto("3", "USED")),
            cartera("b", "2026-12-12T20:00:00Z", boleto("4")),        // hoy más tarde: cuenta
            cartera("c", "2026-12-10T02:00:00Z", boleto("5")),        // ya pasó
            cartera("d", "2026-12-14T02:00:00Z", boleto("1")),        // mismo boleto repetido
        )
        assertEquals(3, boletosProximos(carteras, ahora))
        assertEquals(0, boletosProximos(emptyList(), ahora))
    }

    @Test
    fun eventoEnCursoNoSeConsideraPasado() {
        // Empezó hace 3 h: todavía cuenta; hace 7 h: ya no.
        assertFalse(eventoYaPaso("2026-12-12T15:00:00Z", ahora))
        assertTrue(eventoYaPaso("2026-12-12T11:00:00Z", ahora))
        assertFalse(eventoYaPaso(null, ahora))
    }

    @Test
    fun celdasDelBoletoNoInventanDatos() {
        assertEquals(
            listOf("Zona" to "Platea", "Fila" to "B", "Asiento" to "12"),
            celdasBoleto("Platea", "B", "12", "3", "Niño"),
        )
        // Boleto de piso: zona + puerta + tipo.
        assertEquals(
            listOf("Zona" to "General", "Puerta" to "3", "Tipo" to "Niño"),
            celdasBoleto(null, null, null, "3", "Niño"),
        )
        assertEquals(listOf("Zona" to "General"), celdasBoleto(" ", "", null, null, null))
    }

    // ── Buscador inteligente ──

    @Test
    fun parseaLaRespuestaDelBuscadorInteligente() {
        val raw = """{
          "understood":"hasta ${'$'}800 · Rock","chips":["Rock","Hasta ${'$'}800",""],
          "results":[
            {"id":"e1","slug":"rock-1","title":"Rock en vivo","startsAt":"2026-12-14T02:00:00Z",
             "category":"MUSIC","image":"/demo/r.jpg","minPrice":300,"venue":{"name":"Auditorio","city":"Puebla"},"available":true},
            {"id":"e2","title":"Sin cupo","available":false,"image":null}
          ],
          "alternatives":[{"id":"e3","slug":"otro","title":"Parecido"}],
          "source":"ai"}"""
        val r = parseBusquedaInteligente(raw, mapOf("e1" to 368.5))
        assertEquals("hasta \$800 · Rock", r.entendido)
        assertEquals(listOf("Rock", "Hasta \$800"), r.chips)
        assertEquals(2, r.resultados.size)
        val e1 = r.resultados[0]
        assertEquals("rock-1", e1.slug)
        assertEquals("Auditorio", e1.recinto)
        assertEquals("Puebla", e1.ciudad)
        assertEquals(368.5, e1.precioDesde!!, 0.0)   // el precio final sale de la cartelera, no del hit
        assertFalse(e1.agotado)
        val e2 = r.resultados[1]
        assertEquals("e2", e2.slug)                  // sin slug: se usa el id
        assertNull(e2.precioDesde)
        assertNull(e2.imagen)
        assertTrue(e2.agotado)
        assertEquals(listOf("e3"), r.parecidos.map { it.id })
    }

    @Test
    fun respuestaVaciaDelBuscadorNoTruena() {
        val r = parseBusquedaInteligente("""{"understood":"","results":[]}""")
        assertTrue(r.resultados.isEmpty() && r.parecidos.isEmpty() && r.chips.isEmpty())
    }

    // ── Barra inferior: color propio por módulo y contraste ──

    private fun luminancia(c: Color): Double {
        fun canal(v: Int): Double {
            val s = v / 255.0
            return if (s <= 0.03928) s / 12.92 else ((s + 0.055) / 1.055).pow(2.4)
        }
        val argb = c.toArgb()
        return 0.2126 * canal((argb shr 16) and 0xFF) + 0.7152 * canal((argb shr 8) and 0xFF) + 0.0722 * canal(argb and 0xFF)
    }

    private fun contraste(a: Color, b: Color): Double {
        val la = luminancia(a)
        val lb = luminancia(b)
        return (maxOf(la, lb) + 0.05) / (minOf(la, lb) + 0.05)
    }

    @Test
    fun laBarraDeV2SeLeeEnNocheYEnMarfilConElActivoEnOroYElInactivoGris() {
        // SISTEMA-V2 §3.4: activa = glifo y etiqueta en oro (en Marfil, el «gold-ink»); inactiva = gris claro del tema.
        for (tema in listOf(BtTemas.Noche, BtTemas.Marfil)) {
            val fondo = TintasBarra.fondo(tema)
            val activo = TintasBarra.activo(tema)
            val inactivo = TintasBarra.inactivo(tema)
            assertNotEquals("Activo e inactivo no pueden ser iguales", activo.toArgb(), inactivo.toArgb())
            assertTrue("Activo ${contraste(activo, fondo)} < 4.5:1 (oscuro=${tema.oscuro})", contraste(activo, fondo) >= 4.5)
            assertTrue("Inactivo ${contraste(inactivo, fondo)} < 4.5:1 (oscuro=${tema.oscuro})", contraste(inactivo, fondo) >= 4.5)
            assertTrue("El glifo activo debe verse (3:1)", contraste(TintasBarra.glifoActivo(tema), fondo) >= 3.0)
            // El activo se distingue del inactivo por algo más que el color: la pastilla dorada y el glifo relleno.
            assertTrue(TintasBarra.indicador(tema).alpha > 0f)
        }
        assertEquals(0xFFE7C993.toInt(), TintasBarra.activo(BtTemas.Noche).toArgb())
        assertEquals(0xFF7D5F33.toInt(), TintasBarra.activo(BtTemas.Marfil).toArgb())
    }

    @Test
    fun laBarraTieneLosCuatroDestinosYLaInsigniaDeBoletos() {
        val items = itemsBarra(2)
        assertEquals(listOf("inicio", "buscar", "boletos", "perfil"), items.map { it.ruta })
        assertEquals(listOf("Inicio", "Buscar", "Boletos", "Perfil"), items.map { it.etiqueta })
        assertEquals(listOf(0, 0, 2, 0), items.map { it.insignia })
    }
}
