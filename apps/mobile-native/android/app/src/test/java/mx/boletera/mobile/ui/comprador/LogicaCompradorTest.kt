package mx.boletera.mobile.ui.comprador

import mx.boletera.mobile.data.DesgloseOferta
import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.WalletEvent
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.data.parseVentasReventa
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/** Pruebas de la ronda 2 del capataz para el comprador: precios, zonas, carriles, filtros y boletos agrupados. */
class LogicaCompradorTest {

    private fun ms(iso: String): Long =
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssX", Locale.US).also { it.timeZone = TimeZone.getTimeZone("UTC") }
            .parse(iso)!!.time

    // Sábado 12 de diciembre de 2026, 12:00 en México (18:00 UTC).
    private val ahora = ms("2026-12-12T18:00:00Z")

    private fun card(
        id: String,
        inicio: String? = "2026-12-20T02:00:00Z",
        ciudad: String? = "Puebla",
        categoria: String? = "MUSIC",
        precio: Double? = 500.0,
        agotado: Boolean = false,
        ventaAbre: String? = null,
        imagen: String? = "https://x/y.jpg",
    ) = EventoCard(id, "slug-$id", "Evento $id", inicio, "Arena Ciudad de México", ciudad, imagen, categoria, precio, agotado, ventaAbre)

    // ── Un solo formateador de precios (n.º 49) ──

    @Test
    fun elPrecioSiempreLlevaCentavos() {
        assertEquals("\$983", precio(983.0))
        assertEquals("\$982.80", precio(982.8))
        assertEquals("\$1,965.60", precio(1965.6))
        assertEquals("\$2,000", precio(2000.0))
        assertEquals("\$0", precio(0.0))
        // Un redondeo que deja .00 también lleva los centavos: una sola regla en toda la compra (iOS d890ac2).
        assertEquals("\$100", precio(99.999))
    }

    @Test
    fun elRecintoLargoSeAcortaParaQueCabaEnUnaLinea() {
        assertEquals("Arena CDMX", recintoCorto("Arena Ciudad de México"))
        assertEquals("Auditorio Metropolitano", recintoCorto("Auditorio Metropolitano"))
        assertNull(recintoCorto("  "))
        assertNull(recintoCorto(null))
    }

    @Test
    fun lugarYPrecioEnUnaLinea() {
        assertEquals("Arena CDMX · desde \$500", lugarYPrecio(card("a")))
        assertEquals("Arena CDMX · Agotado", lugarYPrecio(card("a", agotado = true)))
        assertEquals("Arena CDMX", lugarYPrecio(card("a", precio = null)))
    }

    // ── Saludo con el nombre, nunca el rol (n.º 25) ──

    @Test
    fun elSaludoUsaElNombreRealYNuncaElRol() {
        assertEquals("Hola, Ana", saludo("Ana García"))
        assertEquals("Hola, María", saludo("  María  "))
        assertNull(nombreParaSaludo("Comprador"))
        assertNull(nombreParaSaludo("Comprador Demo"))
        assertNull(nombreParaSaludo("Admin"))
        assertNull(nombreParaSaludo(null))
        assertNull(nombreParaSaludo(""))
        // Sin nombre real, el saludo sigue empezando con «Hola,» y no inventa uno.
        assertEquals("Hola, ¿qué vemos hoy?", saludo("Comprador"))
        assertTrue(saludo(null).startsWith("Hola,"))
    }

    // ── Etiquetas de urgencia del cartel (n.º 26) ──

    @Test
    fun laUrgenciaDiceCuandoEsOCuandoAbreLaVenta() {
        // Hoy 20:00 en México = 02:00 UTC del 13.
        assertEquals("Hoy 20:00", etiquetaUrgencia(card("a", inicio = "2026-12-13T02:00:00Z"), ahora))
        assertEquals("Mañana 20:00", etiquetaUrgencia(card("a", inicio = "2026-12-14T02:00:00Z"), ahora))
        assertEquals("Esta semana", etiquetaUrgencia(card("a", inicio = "2026-12-17T02:00:00Z"), ahora))
        assertNull(etiquetaUrgencia(card("a", inicio = "2027-02-01T02:00:00Z"), ahora))
        assertEquals("Agotado", etiquetaUrgencia(card("a", agotado = true, inicio = "2027-02-01T02:00:00Z"), ahora))
        val preventa = etiquetaUrgencia(card("a", ventaAbre = "2026-12-14T16:00:00Z", inicio = "2027-02-01T02:00:00Z"), ahora)
        assertTrue(preventa.orEmpty().startsWith("Venta abre"))
        // Un evento que ya pasó no apura a nadie.
        assertNull(etiquetaUrgencia(card("a", inicio = "2026-12-01T02:00:00Z"), ahora))
    }

    // ── Carriles distintos y destacados (n.º 29, 24) ──

    @Test
    fun ningunEventoSaleEnDosCarriles() {
        val eventos = listOf(
            card("1", inicio = "2026-12-14T02:00:00Z", categoria = "MUSIC"),
            card("2", inicio = "2026-12-15T02:00:00Z", categoria = "MUSIC"),
            card("3", inicio = "2027-01-20T02:00:00Z", categoria = "MUSIC"),
            card("4", inicio = "2027-01-21T02:00:00Z", categoria = "COMEDY"),
            card("5", inicio = "2027-01-22T02:00:00Z", categoria = "COMEDY"),
            card("6", inicio = "2027-02-22T02:00:00Z", categoria = "THEATER"),
            card("7", inicio = "2027-02-23T02:00:00Z", categoria = "MUSIC", ventaAbre = "2026-12-20T16:00:00Z"),
        )
        val destacados = elegirDestacados(eventos, 3)
        val carriles = armarCarriles(eventos, ahora, destacados.map { it.id }.toSet())
        val ids = carriles.flatMap { c -> c.eventos.map { it.id } } + destacados.map { it.id }
        assertEquals("Cada evento aparece una sola vez", ids.size, ids.toSet().size)
        assertEquals(eventos.map { it.id }.toSet(), ids.toSet())
        assertTrue("Cada carril tiene su propio título", carriles.map { it.titulo }.let { it.size == it.toSet().size })
        assertTrue(carriles.none { it.eventos.isEmpty() })
    }

    @Test
    fun losDestacadosSonDeTresACincoConCartelYBoletos() {
        val eventos = (1..8).map { card("$it", imagen = if (it == 2) null else "https://x/$it.jpg", agotado = it == 3) }
        val d = elegirDestacados(eventos)
        assertEquals(5, d.size)
        assertTrue(d.none { it.agotado })
        assertTrue(d.none { it.imagen == null })
        assertEquals(2, elegirDestacados(eventos.take(2)).size)
        assertTrue(elegirDestacados(emptyList()).isEmpty())
    }

    // ── Buscar: filtros, chips con × y recientes (n.º 35 a 38) ──

    @Test
    fun losFiltrosDeBuscarDejanSoloLoQueCumple() {
        val eventos = listOf(
            card("hoy", inicio = "2026-12-13T02:00:00Z", precio = 300.0, ciudad = "CDMX"),
            card("sab", inicio = "2026-12-19T02:00:00Z", precio = 700.0, ciudad = "Puebla"),
            card("feb", inicio = "2027-02-01T02:00:00Z", precio = 1500.0, ciudad = "CDMX"),
            card("sin", inicio = "2026-12-30T02:00:00Z", precio = null, ciudad = "Puebla"),
        )
        fun ids(f: FiltrosBusqueda) = aplicarFiltrosBusqueda(eventos, f, ahora).map { it.id }
        assertEquals(listOf("hoy", "sab", "feb", "sin"), ids(FiltrosBusqueda()))
        assertEquals(listOf("hoy"), ids(FiltrosBusqueda(fecha = FiltroFecha.HOY)))
        assertEquals(listOf("hoy", "sab"), ids(FiltrosBusqueda(fecha = FiltroFecha.SEMANA)))
        assertEquals(listOf("hoy", "sab", "sin"), ids(FiltrosBusqueda(fecha = FiltroFecha.MES)))
        assertEquals(listOf("hoy"), ids(FiltrosBusqueda(precio = FiltroPrecio.HASTA_500)))
        assertEquals(listOf("sab"), ids(FiltrosBusqueda(precio = FiltroPrecio.DE_500_A_1000)))
        assertEquals(listOf("feb"), ids(FiltrosBusqueda(precio = FiltroPrecio.MAS_DE_1000)))
        assertEquals(listOf("hoy", "feb"), ids(FiltrosBusqueda(ciudad = "cdmx")))
        assertEquals(listOf("sab"), ids(FiltrosBusqueda(precio = FiltroPrecio.DE_500_A_1000, ciudad = "Puebla")))
        assertEquals(0, FiltrosBusqueda().activos)
        assertEquals(2, FiltrosBusqueda(fecha = FiltroFecha.HOY, ciudad = "Puebla").activos)
    }

    @Test
    fun elFinDeSemanaSoloDejaViernesSabadoYDomingo() {
        val eventos = listOf(
            card("vie", inicio = "2026-12-19T02:00:00Z"), // viernes 18 20:00 en México
            card("lun", inicio = "2026-12-14T21:00:00Z"), // lunes 14 15:00
        )
        val ids = aplicarFiltrosBusqueda(eventos, FiltrosBusqueda(fecha = FiltroFecha.FIN_DE_SEMANA), ahora).map { it.id }
        assertEquals(listOf("vie"), ids)
    }

    @Test
    fun quitarUnChipDejaElRestoDeLaBusqueda() {
        assertEquals("este sábado", quitarChip("rock este sábado", "rock"))
        assertEquals("rock", quitarChip("rock este sábado", "este sábado"))
        assertEquals("rock menos de \$800", quitarChip("rock, este sábado menos de \$800", "este sábado").replace(",", ""))
        // Si el chip no está tal cual en lo escrito, se limpia todo: no deja un resultado engañoso.
        assertEquals("", quitarChip("rock este sábado", "Conciertos"))
        assertEquals("", quitarChip("rock", "rock"))
    }

    @Test
    fun losRecientesSonCincoSinRepetirYLaUltimaPrimero() {
        var l = emptyList<String>()
        listOf("rock", "teatro", "Rock", "jazz", "comedia", "ballet", "gala").forEach { l = recientesCon(l, it) }
        assertEquals(listOf("gala", "ballet", "comedia", "jazz", "Rock"), l)
        assertEquals(listOf("jazz", "gala", "ballet", "comedia", "Rock"), recientesCon(l, "  jazz "))
        assertEquals(l, recientesCon(l, "   "))
    }

    // ── Ficha: zonas por nivel sin claves internas (n.º 39 a 41) ──

    private fun oferta(
        id: String,
        nombre: String,
        precio: Double,
        quedan: Int? = 100,
        zona: String? = "clave-interna-$id",
        disponible: Boolean = true,
    ) = OfferCard(id, nombre, zona, precio * 0.8, precio, quedan, disponible)

    @Test
    fun interpretaElNombreDeLaZonaSinClavesInternas() {
        val a = interpretarZona(oferta("1", "Nivel 300 · 301 · Visibilidad limitada", 983.0))
        assertEquals("Nivel 300", a.nivel)
        assertEquals("301", a.detalle)
        assertTrue(a.visibilidadLimitada)
        assertEquals("Sección 301", a.rotulo)

        val b = interpretarZona(oferta("2", "Platea Preferente 108", 1500.0))
        assertEquals("Platea Preferente", b.nivel)
        assertEquals("108", b.detalle)
        assertFalse(b.visibilidadLimitada)

        val c = interpretarZona(oferta("3", "Pista General", 800.0))
        assertEquals("Pista General", c.nivel)
        assertEquals("", c.detalle)
        assertEquals("Pista General", c.rotulo)

        val d = interpretarZona(oferta("4", "Platea 101 · Visibilidad limitada", 700.0))
        assertEquals("Platea", d.nivel)
        assertEquals("101", d.detalle)
        assertTrue(d.visibilidadLimitada)
        // La clave interna jamás se vuelve texto de pantalla.
        listOf(a, b, c, d).forEach { z -> assertFalse(z.rotulo.contains("clave-interna")) }
    }

    @Test
    fun losNivelesVanDelMasBaratoAlMasCaroYLasZonasPorPrecio() {
        val niveles = agruparZonas(
            listOf(
                oferta("1", "Platea Preferente 108", 1500.0),
                oferta("2", "Nivel 300 · 302", 900.0),
                oferta("3", "Nivel 300 · 301", 900.0),
                oferta("4", "Nivel 300 · 310", 700.0),
                oferta("5", "Pista General", 1200.0),
                oferta("6", "Nivel 100 · 105", 2000.0, quedan = 0),
            ),
        )
        assertEquals(listOf("Nivel 300", "Pista General", "Platea Preferente", "Nivel 100"), niveles.map { it.nombre })
        // Dentro del nivel: por precio y, a igual precio, por número de zona.
        assertEquals(listOf("310", "301", "302"), niveles[0].zonas.map { it.detalle })
        assertEquals(700.0, niveles[0].desde, 0.0)
        assertEquals(900.0, niveles[0].hasta, 0.0)
        assertTrue(niveles[1].esUnaZona)
        assertFalse(niveles[0].esUnaZona)
        // Lo agotado se va al final, no al principio.
        assertTrue(niveles.last().agotado)
    }

    @Test
    fun losLadosDeUnaZonaSeJuntanSoloSiCuestanLoMismo() {
        val juntas = agruparZonas(
            listOf(oferta("1", "Luneta Central", 900.0), oferta("2", "Luneta Derecha", 900.0), oferta("3", "Luneta Izquierda", 900.0), oferta("4", "Balcón", 500.0)),
        )
        assertEquals(listOf("Balcón", "Luneta"), juntas.map { it.nombre })
        assertEquals(listOf("Central", "Derecha", "Izquierda"), juntas[1].zonas.map { it.detalle })

        val otroPrecio = agruparZonas(listOf(oferta("1", "Luneta Central", 1200.0), oferta("2", "Luneta Derecha", 900.0)))
        assertEquals(listOf("Luneta Derecha", "Luneta Central"), otroPrecio.map { it.nombre })

        // Con secciones numeradas cada lado conserva su rejilla de números.
        val conSecciones = agruparZonas(listOf(oferta("1", "Grada Norte · 101", 900.0), oferta("2", "Grada Sur · 201", 900.0)))
        assertEquals(listOf("Grada Norte", "Grada Sur"), conSecciones.map { it.nombre })
    }

    @Test
    fun laDisponibilidadSoloSeDiceCuandoImporta() {
        assertEquals("Agotada", etiquetaDisponibilidad(oferta("1", "A", 100.0, quedan = 0)))
        assertEquals("Agotada", etiquetaDisponibilidad(oferta("1", "A", 100.0, disponible = false)))
        assertEquals("Últimos 12", etiquetaDisponibilidad(oferta("1", "A", 100.0, quedan = 12)))
        assertNull(etiquetaDisponibilidad(oferta("1", "A", 100.0, quedan = 500)))
        assertNull(etiquetaDisponibilidad(oferta("1", "A", 100.0, quedan = null)))
    }

    // ── Ficha: cantidad con tope y desglose antes de pagar (n.º 45, 47) ──

    @Test
    fun elTopeDeBoletosEsElMenorDeOchoLoDeLaZonaYLoQueQueda() {
        assertEquals(8, maximoBoletos(oferta("1", "A", 100.0, quedan = 500)))
        assertEquals(8, maximoBoletos(null))
        assertEquals(3, maximoBoletos(oferta("1", "A", 100.0, quedan = 3)))
        assertEquals(4, maximoBoletos(oferta("1", "A", 100.0, quedan = 500).copy(maxPerOrder = 4)))
        assertEquals(1, maximoBoletos(oferta("1", "A", 100.0, quedan = 0)))
    }

    @Test
    fun elBotonDeCompraDiceCuantosBoletosYCuantoCuesta() {
        assertEquals("Comprar · 2 boletos · \$1,965.60", textoComprar(2, 982.8 * 2))
        assertEquals("Comprar · 1 boleto · \$983", textoComprar(1, 983.0))
    }

    @Test
    fun elDesgloseSumaBaseCargosEImpuestosPorBoleto() {
        val o = oferta("1", "A", 982.8).copy(desglose = DesgloseOferta(780.0, 78.0, 124.8, 982.8))
        val l = lineasDesglose(o, 2)
        assertEquals(listOf("2 boletos × \$780", "Cargo por servicio", "IVA", "Total"), l.map { it.first })
        assertEquals(listOf("\$1,560", "\$156", "\$249.60", "\$1,965.60"), l.map { it.second })
        // Sin desglose del API, una sola línea con el total.
        val sin = lineasDesglose(oferta("2", "B", 500.0), 3)
        assertEquals(1, sin.size)
        assertEquals("\$1,500", sin[0].second)
    }

    // ── Boletos: un grupo por evento, sin repetir, con número (n.º 50) ──

    private fun boleto(id: String, estado: String = "SOLD") =
        WalletTicket(id = id, code = "BLT-${id.uppercase()}F81A942D9CF6", section = "Pista General", row = null, seatNumber = null, status = estado, signingKey = "k$id")

    private fun cartera(pub: String, evento: String, inicio: String?, vararg boletos: WalletTicket) =
        Wallet(pub, WalletEvent(evento, "Evento $evento", inicio, "Arena Ciudad de México"), 15, boletos.toList())

    @Test
    fun losBoletosSeAgrupanPorEventoYNoSeRepiten() {
        val carteras = listOf(
            cartera("mine:1", "a", "2027-01-02T02:00:00Z", boleto("d899"), boleto("2660")),
            // El mismo boleto llega de una orden guardada: no cuenta dos veces.
            cartera("ORD-1", "a", "2027-01-02T02:00:00Z", boleto("d899")),
            cartera("mine:2", "b", "2026-12-20T02:00:00Z", boleto("0001")),
            cartera("mine:3", "viejo", "2026-11-01T02:00:00Z", boleto("0002", "USED")),
        )
        val grupos = agruparBoletos(carteras, ahora)
        assertEquals(listOf("b", "a", "viejo"), grupos.map { it.evento.id })
        assertEquals(listOf(1, 2, 1), grupos.map { it.boletos.size })
        assertEquals(listOf(false, false, true), grupos.map { it.pasado })
    }

    @Test
    fun elBoletoDeHoySoloEsUnoVigenteDeUnEventoDeHoy() {
        val carteras = listOf(
            // Hoy 20:00 en México.
            cartera("mine:1", "hoy", "2026-12-13T02:00:00Z", boleto("aaaa"), boleto("bbbb", "USED")),
            cartera("mine:2", "manana", "2026-12-14T02:00:00Z", boleto("cccc")),
        )
        val hoy = boletosDeHoy(carteras, ahora)
        assertEquals(listOf("aaaa"), hoy.map { it.boleto.id })
        assertTrue(boletosDeHoy(carteras.drop(1), ahora).isEmpty())
        assertTrue(boletosDeHoy(emptyList(), ahora).isEmpty())
    }

    @Test
    fun elNumeroCortoSaleDelCodigoYCreceSiSeRepite() {
        assertEquals(listOf("#D899", "#2660"), numerosDeBoleto(listOf("BLT-D899F81A942D9CF6", "BLT-266021D2E506CF6D")))
        val crece = numerosDeBoleto(listOf("BLT-D899F81A0001", "BLT-D899F81A0002"))
        assertEquals(2, crece.toSet().size)
        assertTrue(crece[0].length > 5)
    }

    // ── Mis ventas: tarjetas de boleto con estado (n.º 66) ──

    @Test
    fun lasVentasDeReventaSeLeenParaPintarLaTarjeta() {
        val json = """[
            {"id":"l1","status":"ACTIVE","askingPrice":2000,"event":{"title":"Noche Indie CDMX","slug":"noche-indie","startsAt":"2027-01-02T02:00:00Z"},"seat":"Pista General","payout":null},
            {"id":"l2","status":"SOLD","askingPrice":900,"event":{"title":"Otro"},"payout":{"amount":810,"status":"PAID"}},
            {"status":"ACTIVE"}
        ]"""
        val v = parseVentasReventa(JSONArray(json))
        assertEquals(2, v.size)
        assertEquals("l1", v[0].id)
        assertEquals("Noche Indie CDMX", v[0].eventoTitulo)
        assertEquals("noche-indie", v[0].eventoSlug)
        assertEquals(2000.0, v[0].precio, 0.0)
        assertEquals("Pista General", v[0].lugar)
        assertNull(v[0].estadoPago)
        // Vendida: se muestra lo que se depositó, no lo que se pedía.
        assertEquals(810.0, v[1].precio, 0.0)
        assertEquals("PAID", v[1].estadoPago)
        assertTrue(parseVentasReventa(null).isEmpty())
        assertNotNull(v[1].estado)
    }

    // ── Mi boleto: la cuenta atrás se lee (n.º 55) ──

    @Test
    fun laBarraDeLaCuentaAtrasTieneAlMenosTresAUnoContraLaPista() {
        val barra = mx.boletera.mobile.ui.BarraCuentaAtras
        val pista = mx.boletera.mobile.ui.PistaCuentaAtras
        val c = contrasteRelativo(barra, pista)
        assertTrue("Contraste $c < 3:1", c >= 3.0)
    }

    // ── Ronda 2 del capataz: ficha por niveles, boletos con nombre y cifras del perfil ──

    private fun nivel(nombre: String, vararg ofertas: OfferCard) =
        NivelZonas(nombre, ofertas.map { interpretarZona(it) })

    private fun veinteSecciones(precio: Double = 982.8) =
        nivel("Nivel 300", *(301..320).map { oferta("z$it", "Nivel 300 · $it", precio) }.toTypedArray())

    @Test
    fun unNivelDeVeinteZonasIgualesSeResumeYSeMuestraComoRejilla() {
        val n = veinteSecciones()
        assertTrue(n.comoRejilla)
        assertEquals(20, n.disponibles)
        assertEquals("20 secciones · desde \$982.80", resumenNivel(n))
        assertEquals("Nivel 300 · 20 secciones · desde \$982.80", descripcionNivel(n))
        assertEquals("301", etiquetaRejilla(n.zonas.first()))
    }

    @Test
    fun laRejillaSoloSeUsaConZonasNumeradasDelMismoPrecio() {
        // Con precios distintos cada fila lleva el suyo: no hay rejilla.
        val distintos = nivel("Nivel 300", *(301..310).map { oferta("z$it", "Nivel 300 · $it", 900.0 + it) }.toTypedArray())
        assertFalse(distintos.comoRejilla)
        // Pocas zonas se listan una por una.
        val pocas = nivel("Nivel 300", oferta("1", "Nivel 300 · 301", 900.0), oferta("2", "Nivel 300 · 302", 900.0))
        assertFalse(pocas.comoRejilla)
        // Zonas con nombre (no número) tampoco.
        val nombradas = nivel("Palco", *(1..8).map { oferta("p$it", "Palco · Norte $it", 900.0) }.toTypedArray())
        assertFalse(nombradas.comoRejilla)
    }

    @Test
    fun elResumenDelNivelDiceAgotadoOUnaSeccion() {
        val una = nivel("Pista General", oferta("1", "Pista General", 800.0))
        assertEquals("1 sección · \$800", resumenNivel(una))
        val agotada = nivel("Pista General", oferta("1", "Pista General", 800.0, quedan = 0))
        assertEquals("Agotado", resumenNivel(agotada))
        // Algunas agotadas: se cuentan solo las que quedan.
        val mixta = nivel("Nivel 200", oferta("1", "Nivel 200 · 201", 700.0, quedan = 0), oferta("2", "Nivel 200 · 202", 700.0), oferta("3", "Nivel 200 · 203", 700.0))
        assertEquals("2 secciones · desde \$700", resumenNivel(mixta))
    }

    @Test
    fun laDireccionNoRepiteLaCiudad() {
        assertEquals("Av. Reforma 1, Monterrey, N. L.", direccionSinRepetir("Av. Reforma 1, Monterrey, N. L.", "Monterrey"))
        assertEquals("Av. Reforma 1, Puebla", direccionSinRepetir("Av. Reforma 1", "Puebla"))
        // Con o sin acentos es la misma ciudad.
        assertEquals("Calle 5, Mérida, Yuc.", direccionSinRepetir("Calle 5, Mérida, Yuc.", "Merida"))
        assertEquals("Puebla", direccionSinRepetir(null, "Puebla"))
        assertEquals("Calle 5", direccionSinRepetir("Calle 5", " "))
        assertNull(direccionSinRepetir(null, null))
    }

    @Test
    fun cadaBoletoSeNombraConSuLugarEnElGrupo() {
        assertEquals("Boleto 2 de 3", etiquetaBoleto(2, 3))
        assertEquals("Tu boleto", etiquetaBoleto(1, 1))
    }

    @Test
    fun lasCifrasDelPerfilSoloEnseñanLoQueTieneDatos() {
        // Persona nueva: ninguna cifra (un «0» no dice nada).
        assertTrue(cifrasComprador(emptyList(), ahora, 0).isEmpty())

        val carteras = listOf(
            // Un evento próximo con dos boletos vigentes.
            cartera("mine:1", "a", "2027-01-02T02:00:00Z", boleto("d899"), boleto("2660")),
            // Un evento pasado al que sí entró (boleto escaneado).
            cartera("mine:2", "viejo", "2026-11-01T02:00:00Z", boleto("0002", "USED")),
            // Otro pasado al que no fue.
            cartera("mine:3", "perdido", "2026-10-01T02:00:00Z", boleto("0003", "SOLD")),
        )
        assertEquals(1, eventosAsistidos(carteras, ahora))
        val cifras = cifrasComprador(carteras, ahora, 0)
        assertEquals(2, cifras.size)
        assertEquals("Boletos próximos", cifras[0].etiqueta)
        assertEquals("Evento asistido", cifras[1].etiqueta)

        val conVentas = cifrasComprador(carteras, ahora, 2)
        assertEquals(3, conVentas.size)
        assertEquals("2", conVentas[2].valor)
        assertEquals("Ventas activas", conVentas[2].etiqueta)
        assertEquals("Venta activa", cifrasComprador(emptyList(), ahora, 1).single().etiqueta)
    }

    @Test
    fun soloLosAnunciosPublicadosCuentanComoVentasActivas() {
        val json = """[
            {"id":"l1","status":"ACTIVE","askingPrice":2000,"event":{"title":"A"}},
            {"id":"l2","status":"SOLD","askingPrice":900,"event":{"title":"B"}},
            {"id":"l3","status":"CANCELLED","askingPrice":900,"event":{"title":"C"}},
            {"id":"l4","status":"active","askingPrice":500,"event":{"title":"D"}}
        ]"""
        assertEquals(2, ventasActivas(parseVentasReventa(JSONArray(json))))
        assertEquals(0, ventasActivas(emptyList()))
    }
}
