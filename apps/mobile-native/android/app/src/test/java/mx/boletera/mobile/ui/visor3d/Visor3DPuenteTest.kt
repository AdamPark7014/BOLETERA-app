package mx.boletera.mobile.ui.visor3d

import mx.boletera.mobile.data.parseOfferCard
import mx.boletera.mobile.ui.comprador.lineasDesglose
import mx.boletera.mobile.ui.comprador.precio
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** El puente del visor 3D: lo que la app manda a la página y lo que la página contesta (sin Android, en la JVM). */
class Visor3DPuenteTest {

    private val seatMap = """{"name":"Teatro","sections":[{"id":"s1","name":"Luneta \"A\"","rows":[]}]}"""

    @Test fun `el 3D dice el mismo precio que el resumen de la compra`() {
        val oferta = """{"id":"o1","name":"Luneta","zone":"luneta","basePrice":"950.00","allInPrice":1212.2,
            "priceBreakdown":{"base":950,"fees":95,"taxes":167.2,"total":1212.2}}"""
        val sinFinal = """{"id":"o2","name":"Palcos","zone":"palcos","basePrice":1800}"""
        val datos = DatosVisor3D.desdeEvento("""{"seatMap":{"snapshotData":$seatMap},"offers":[$oferta,$sinFinal]}""")!!

        val totalDelResumen = lineasDesglose(parseOfferCard(JSONObject(oferta)), 1).last().second
        assertEquals(totalDelResumen, precio(datos.zonasPrecio[0].precio))
        assertEquals(precio(parseOfferCard(JSONObject(sinFinal)).allInPrice), precio(datos.zonasPrecio[1].precio))
    }

    @Test fun `cargar arma un JSON valido sin volver a armar el mapa`() {
        val datos = DatosVisor3D(
            seatMapJson = seatMap,
            estadoAsientosJson = """{"a1":"sold","a2":"available"}""",
            zonasPrecio = listOf(
                ZonaPrecio3D(id = "o1", zona = "luneta", nombre = "Luneta", precio = 950.0, disponibles = 40, color = "#B9935B"),
                ZonaPrecio3D(id = "o2", zona = "palcos", precio = 1800.5),
            ),
            tema = TemaVisor3D.MARFIL,
            calidad = CalidadVisor3D.BAJA,
            seleccion = listOf("a2", "a3"),
            modo = ModoVisor3D.SEAT,
            asientoId = "a2",
            capa = CapaVisor3D.PRECIO,
            zonaResaltada = "luneta",
        )
        val texto = datos.aJson()
        // El mapa va pegado tal cual (con sus comillas escapadas), no reconstruido.
        assertTrue(texto.contains("\"seatMap\":$seatMap"))
        val o = JSONObject(texto)
        assertEquals("Teatro", o.getJSONObject("seatMap").getString("name"))
        assertEquals("sold", o.getJSONObject("interactive").getJSONObject("statusBySeat").getString("a1"))
        assertEquals("marfil", o.getString("tema"))
        assertEquals("baja", o.getString("calidad"))
        assertEquals("seat", o.getString("modo"))
        assertEquals("a2", o.getString("asientoId"))
        assertEquals("price", o.getString("capa"))
        assertEquals("oro", o.getString("paleta"))
        assertEquals("luneta", o.getString("zonaResaltada"))
        assertEquals("MXN", o.getString("moneda"))
        assertEquals(2, o.getJSONArray("seleccion").length())
        val z = o.getJSONArray("zonasPrecio")
        assertEquals(2, z.length())
        assertEquals("o1", z.getJSONObject(0).getString("id"))
        assertEquals(950.0, z.getJSONObject(0).getDouble("precio"), 0.0)
        assertEquals(40, z.getJSONObject(0).getInt("disponibles"))
        assertEquals("#B9935B", z.getJSONObject(0).getString("color"))
        assertFalse(z.getJSONObject(1).has("color"))
        assertFalse(z.getJSONObject(1).has("disponibles"))
    }

    @Test fun `sin estado de asientos ni seleccion el JSON sigue siendo valido`() {
        val o = JSONObject(DatosVisor3D(seatMapJson = seatMap).aJson())
        assertFalse(o.has("interactive"))
        assertFalse(o.has("asientoId"))
        assertFalse(o.has("zonaResaltada"))
        assertEquals(0, o.getJSONArray("seleccion").length())
        assertEquals("noche", o.getString("tema"))
        assertEquals("orbit", o.getString("modo"))
        assertEquals("off", o.getString("capa"))
    }

    private val evento = """
        {"id":"ev1","slug":"obra","currency":"USD",
         "seatMap":{"snapshotData":{"venue":{"scale":44},"sections":[{"id":"s1","name":"Luneta"}]}},
         "offers":[
           {"id":"o1","name":"Luneta","zone":"luneta","basePrice":"950.00","remainingQuantity":12},
           {"id":"o2","name":"Palcos","zone":"palcos","basePrice":1800,"remainingQuantity":null},
           {"name":"sin id","zone":"x","basePrice":1}
         ]}
    """.trimIndent()

    @Test fun `desdeEvento arma el mapa las ofertas y la moneda de la respuesta del API`() {
        val datos = DatosVisor3D.desdeEvento(evento, interactiveJson = """{"venue":[{"seats":[{"id":"a1","status":"sold"}]}]}""", seleccion = listOf("a1"))!!
        assertEquals("USD", datos.moneda)
        assertEquals(2, datos.zonasPrecio.size)
        assertEquals("o1", datos.zonasPrecio[0].id)
        assertEquals("luneta", datos.zonasPrecio[0].zona)
        assertEquals(950.0, datos.zonasPrecio[0].precio, 0.0)
        assertEquals(12, datos.zonasPrecio[0].disponibles)
        assertNull(datos.zonasPrecio[1].disponibles)
        val o = JSONObject(datos.aJson())
        assertEquals("Luneta", o.getJSONObject("seatMap").getJSONArray("sections").getJSONObject(0).getString("name"))
        // La respuesta de `interactive` va completa (la página entiende sus dos formas).
        assertEquals("sold", o.getJSONObject("interactive").getJSONArray("venue").getJSONObject(0).getJSONArray("seats").getJSONObject(0).getString("status"))
        assertEquals("a1", o.getJSONArray("seleccion").getString(0))
    }

    @Test fun `desdeEvento sin mapa de asientos o con texto roto da nulo`() {
        assertNull(DatosVisor3D.desdeEvento("""{"id":"ev1","offers":[]}"""))
        assertNull(DatosVisor3D.desdeEvento("""{"seatMap":{"snapshotData":null}}"""))
        assertNull(DatosVisor3D.desdeEvento("no es json"))
    }

    @Test fun `la escena solo se rearma si cambia el contenido y no por la seleccion`() {
        val base = DatosVisor3D(seatMapJson = seatMap, zonasPrecio = listOf(ZonaPrecio3D("o1", "luneta", precio = 950.0)), seleccion = listOf("a1"))
        // Otra instancia con lo mismo: igual (así recomponer no reinicia el visor).
        val copia = DatosVisor3D(seatMapJson = String(seatMap.toCharArray()), zonasPrecio = listOf(ZonaPrecio3D("o1", "luneta", precio = 950.0)), seleccion = listOf("a1"))
        assertEquals(base, copia)
        assertEquals(base.claveCarga, copia.claveCarga)
        // Elegir o quitar asientos no cuenta (se manda aparte con fijarSeleccion).
        assertEquals(base.claveCarga, base.copy(seleccion = listOf("a1", "a2")).claveCarga)
        // Un precio, el estado de los asientos, el modo o la capa sí.
        assertFalse(base.claveCarga == base.copy(zonasPrecio = listOf(ZonaPrecio3D("o1", "luneta", precio = 990.0))).claveCarga)
        assertFalse(base.claveCarga == base.copy(estadoAsientosJson = """{"a1":"sold"}""").claveCarga)
        assertFalse(base.claveCarga == base.copy(modo = ModoVisor3D.SEAT).claveCarga)
        assertFalse(base.claveCarga == base.copy(capa = CapaVisor3D.PRECIO).claveCarga)
    }

    @Test fun `un mapa vacio no se acepta`() {
        try {
            DatosVisor3D(seatMapJson = "  ")
            fail("debía rechazar un mapa vacío")
        } catch (_: IllegalArgumentException) {
            // bien
        }
    }

    @Test fun `los textos de los comandos se escapan para no romper el script`() {
        assertEquals("\"a\\\"b\"", PuenteVisor3D.literalJs("a\"b"))
        assertEquals("\"l1\\nl2\"", PuenteVisor3D.literalJs("l1\nl2"))
        assertEquals("\"x\\u2028y\\u2029z\"", PuenteVisor3D.literalJs("x\u2028y\u2029z"))
        // Un id con intento de inyección queda como texto, no como código.
        val js = PuenteVisor3D.jsModo(ModoVisor3D.SEAT, "x\");alert(1);//")
        assertEquals("btVisor.modo(\"seat\",\"x\\\");alert(1);//\")", js)
    }

    @Test fun `los comandos usan el vocabulario de la pagina`() {
        assertEquals("btVisor.modo(\"orbit\",null)", PuenteVisor3D.jsModo(ModoVisor3D.ORBIT, null))
        assertEquals("btVisor.modo(\"seat\",\"C-2\")", PuenteVisor3D.jsModo(ModoVisor3D.SEAT, "C-2"))
        assertEquals("btVisor.resaltarZona(null)", PuenteVisor3D.jsResaltarZona(null))
        assertEquals("btVisor.resaltarZona(\"luneta\")", PuenteVisor3D.jsResaltarZona("luneta"))
        assertEquals("btVisor.calidad(\"media\")", PuenteVisor3D.jsCalidad(CalidadVisor3D.MEDIA))
        assertEquals("btVisor.tema(\"marfil\")", PuenteVisor3D.jsTema(TemaVisor3D.MARFIL))
        assertEquals("btVisor.capa(\"occupancy\")", PuenteVisor3D.jsCapa(CapaVisor3D.OCUPACION))
        assertEquals("btVisor.paleta(\"categorias\")", PuenteVisor3D.jsPaleta(PaletaVisor3D.CATEGORIAS))
        assertEquals("btVisor.seleccion([\"a\",\"b\"])", PuenteVisor3D.jsSeleccion(listOf("a", "b")))
        assertEquals("btVisor.seleccion([])", PuenteVisor3D.jsSeleccion(emptyList()))
        assertEquals("btVisor.cargarJson(BtNativo.datos())", PuenteVisor3D.JS_CARGAR)
        assertEquals("btVisor.recentrar()", PuenteVisor3D.JS_RECENTRAR)
        assertEquals("btVisor.mirarAtras()", PuenteVisor3D.JS_MIRAR_ATRAS)
    }

    @Test fun `listo no basta para quitar la espera hasta que hay imagen`() {
        val control = ControlVisor3D()
        control.recibir(EventoVisor3D.Listo(asientos = 10, zonas = 1, calidad = CalidadVisor3D.MEDIA, ms = 5))
        assertEquals(FaseVisor3D.Listo, control.fase)
        assertEquals(false, control.escenaALaVista)
        control.recibir(PuenteVisor3D.leerEvento("""{"tipo":"primerCuadro","ms":7665,"detalle":"cuadro 2","n":1}""")!!)
        assertEquals(true, control.escenaALaVista)
        control.reintentar()
        assertEquals(false, control.escenaALaVista)
    }

    @Test fun `lee el puente y el listo`() {
        assertEquals(EventoVisor3D.Puente("1.0.0"), PuenteVisor3D.leerEvento("""{"tipo":"puente","version":"1.0.0"}"""))
        assertEquals(
            EventoVisor3D.Listo(asientos = 579, zonas = 6, calidad = CalidadVisor3D.ALTA, ms = 137),
            PuenteVisor3D.leerEvento("""{"tipo":"listo","asientos":579,"zonas":6,"calidad":"alta","ms":137}"""),
        )
    }

    @Test fun `lee el toque de un asiento con su zona y precio`() {
        val e = PuenteVisor3D.leerEvento(
            """{"tipo":"asientoTocado","id":"C-2","etiqueta":"C-2","fila":"C","zonaId":"o1","zona":"Luneta Derecha","precio":950,"seleccionado":true}""",
        ) as EventoVisor3D.AsientoTocado
        assertEquals("C-2", e.id)
        assertEquals("C", e.fila)
        assertEquals("o1", e.zonaId)
        assertEquals("Luneta Derecha", e.zona)
        assertEquals(950.0, e.precio!!, 0.0)
        assertTrue(e.seleccionado)
    }

    @Test fun `un asiento sin precio llega con precio nulo`() {
        val e = PuenteVisor3D.leerEvento("""{"tipo":"asientoTocado","id":"Z-1","etiqueta":"1","fila":"Z","zonaId":"s9","zona":"Cortesía","precio":null,"seleccionado":false}""")
            as EventoVisor3D.AsientoTocado
        assertNull(e.precio)
        assertFalse(e.seleccionado)
        val sinCampo = PuenteVisor3D.leerEvento("""{"tipo":"asientoTocado","id":"Z-2"}""") as EventoVisor3D.AsientoTocado
        assertNull(sinCampo.precio)
    }

    @Test fun `lee zona tocada modo calidad error y sin webgl`() {
        assertEquals(EventoVisor3D.ZonaTocada("g1", "General"), PuenteVisor3D.leerEvento("""{"tipo":"zonaTocada","id":"g1","nombre":"General","origen":"pista"}"""))
        assertEquals(EventoVisor3D.Modo(ModoVisor3D.SEAT, "a1"), PuenteVisor3D.leerEvento("""{"tipo":"modo","modo":"seat","asientoId":"a1"}"""))
        assertEquals(EventoVisor3D.Modo(ModoVisor3D.ORBIT, null), PuenteVisor3D.leerEvento("""{"tipo":"modo","modo":"orbit","asientoId":null}"""))
        assertEquals(EventoVisor3D.Calidad(CalidadVisor3D.BAJA, automatica = true), PuenteVisor3D.leerEvento("""{"tipo":"calidad","calidad":"baja","motivo":"automatica"}"""))
        assertEquals(EventoVisor3D.Calidad(CalidadVisor3D.ALTA, automatica = false), PuenteVisor3D.leerEvento("""{"tipo":"calidad","calidad":"alta","motivo":"app"}"""))
        assertEquals(EventoVisor3D.Error("render", "boom"), PuenteVisor3D.leerEvento("""{"tipo":"error","codigo":"render","mensaje":"boom"}"""))
        assertEquals(EventoVisor3D.SinWebGL("sin contexto"), PuenteVisor3D.leerEvento("""{"tipo":"sinWebGL","motivo":"sin contexto"}"""))
    }

    @Test fun `lo que no es un evento se ignora sin tirar la app`() {
        assertNull(PuenteVisor3D.leerEvento(null))
        assertNull(PuenteVisor3D.leerEvento(""))
        assertNull(PuenteVisor3D.leerEvento("no es json"))
        assertNull(PuenteVisor3D.leerEvento("""{"tipo":"algoNuevo"}"""))
        assertNull(PuenteVisor3D.leerEvento("""{"sin":"tipo"}"""))
        assertNull(PuenteVisor3D.leerEvento("""{"tipo":"asientoTocado"}"""))
        assertNull(PuenteVisor3D.leerEvento("""{"tipo":"modo","modo":"volando"}"""))
        assertNull(PuenteVisor3D.leerEvento("""{"tipo":"calidad","calidad":"ultra"}"""))
    }

    @Test fun `que errores tiran el visor y piden caer al plano`() {
        assertTrue(PuenteVisor3D.tiraElVisor(EventoVisor3D.Error("contexto-perdido", "")))
        assertTrue(PuenteVisor3D.tiraElVisor(EventoVisor3D.Error("tiempo", "")))
        assertTrue(PuenteVisor3D.tiraElVisor(EventoVisor3D.Error("render", "")))
        assertFalse(PuenteVisor3D.tiraElVisor(EventoVisor3D.Error("asiento", "ese asiento no existe")))
    }

    @Test fun `los cinco veredictos de la pagina tambien tiran el visor y mandan al plano`() {
        for (codigo in listOf("contexto-no-creado", "lienzo-cero", "sin-dibujo", "lienzo-vacio", "sin-primer-cuadro")) {
            assertTrue(codigo, PuenteVisor3D.tiraElVisor(EventoVisor3D.Error(codigo, "")))
        }
    }

    @Test fun `el estilo realista va encendido por el interruptor unico y manda el titulo y la categoria`() {
        assertTrue(EstiloVisor3D.REALISTA)
        // Sin pedirlo, todo uso del visor (comprador, administración…) sale realista.
        val o = JSONObject(
            DatosVisor3D(seatMapJson = seatMap, categoria = "MUSIC", tituloEnPantalla = "Gala en el Foro").aJson(),
        )
        assertTrue(o.getBoolean("realista"))
        assertEquals("MUSIC", o.getString("categoria"))
        assertEquals("Gala en el Foro", o.getJSONObject("arte").getString("titulo"))
    }

    @Test fun `el titulo con comillas o saltos de linea no rompe el JSON`() {
        val titulo = "El \"gran\"\nshow"
        val o = JSONObject(DatosVisor3D(seatMapJson = seatMap, tituloEnPantalla = titulo).aJson())
        assertEquals(titulo, o.getJSONObject("arte").getString("titulo"))
    }

    @Test fun `apagado el interruptor no se manda nada del estilo nuevo`() {
        val o = JSONObject(DatosVisor3D(seatMapJson = seatMap, realista = false, categoria = "MUSIC", tituloEnPantalla = "X").aJson())
        assertFalse(o.has("realista"))
        assertFalse(o.has("arte"))
        // La categoría sí va (la página la acepta siempre; solo el estilo nuevo la usa).
        assertEquals("MUSIC", o.getString("categoria"))
    }

    @Test fun `sin titulo ni categoria no se manda ninguno de los dos campos`() {
        val o = JSONObject(DatosVisor3D(seatMapJson = seatMap).aJson())
        assertTrue(o.getBoolean("realista"))
        assertFalse(o.has("arte"))
        assertFalse(o.has("categoria"))
    }

    @Test fun `desdeEvento toma la categoria y el titulo y los nulos de JSON no se vuelven texto`() {
        val conTodo = DatosVisor3D.desdeEvento(
            """{"title":"  Gala en el Foro ","category":"MUSIC","seatMap":{"snapshotData":{"sections":[]}}}""",
        )!!
        assertEquals("Gala en el Foro", conTodo.tituloEnPantalla)
        assertEquals("MUSIC", conTodo.categoria)
        assertTrue(conTodo.realista)
        // `optString` de un null de JSON da «null»: aquí se queda en nulo de verdad.
        val conNulos = DatosVisor3D.desdeEvento("""{"title":null,"category":null,"seatMap":{"snapshotData":{"sections":[]}}}""")!!
        assertNull(conNulos.tituloEnPantalla)
        assertNull(conNulos.categoria)
        val vacios = DatosVisor3D.desdeEvento("""{"title":"   ","seatMap":{"snapshotData":{"sections":[]}}}""")!!
        assertNull(vacios.tituloEnPantalla)
    }

    @Test fun `el titulo la categoria y el estilo cuentan para rearmar la escena`() {
        val base = DatosVisor3D(seatMapJson = seatMap, categoria = "MUSIC", tituloEnPantalla = "Gala")
        assertEquals(base.claveCarga, base.copy().claveCarga)
        assertFalse(base.claveCarga == base.copy(tituloEnPantalla = "Otra").claveCarga)
        assertFalse(base.claveCarga == base.copy(categoria = "SPORTS").claveCarga)
        assertFalse(base.claveCarga == base.copy(realista = false).claveCarga)
    }

    @Test fun `la calidad de arranque baja si el telefono pide menos`() {
        val sinPeticion = EstiloVisor3D.Estado()
        assertEquals(CalidadVisor3D.MEDIA, EstiloVisor3D.calidad(estado = sinPeticion))
        assertEquals(CalidadVisor3D.ALTA, EstiloVisor3D.calidad(CalidadVisor3D.ALTA, sinPeticion))
        assertEquals(CalidadVisor3D.BAJA, EstiloVisor3D.calidad(estado = sinPeticion.copy(pideMenosMovimiento = true)))
        assertEquals(CalidadVisor3D.BAJA, EstiloVisor3D.calidad(CalidadVisor3D.ALTA, sinPeticion.copy(estaCaliente = true)))
        assertEquals(CalidadVisor3D.BAJA, EstiloVisor3D.calidad(estado = sinPeticion.copy(ahorraEnergia = true)))
    }

    @Test fun `el servidor de assets solo sirve la carpeta del visor`() {
        val base = "https://appassets.visor3d.local/visor3d/"
        assertEquals("visor3d/index.html", ServidorAssetsVisor3D.rutaDeAsset(base + "index.html"))
        assertEquals("visor3d/visor3d.js", ServidorAssetsVisor3D.rutaDeAsset(base + "visor3d.js?v=1"))
        assertEquals("visor3d/visor3d.css", ServidorAssetsVisor3D.rutaDeAsset(base + "visor3d.css#x"))
        assertEquals(ServidorAssetsVisor3D.URL_INICIAL, base + "index.html")
        // Otros hosts, otras carpetas, archivos fuera de la lista y escapes: nada.
        assertNull(ServidorAssetsVisor3D.rutaDeAsset("https://example.com/visor3d/index.html"))
        assertNull(ServidorAssetsVisor3D.rutaDeAsset("http://appassets.visor3d.local/visor3d/index.html"))
        assertNull(ServidorAssetsVisor3D.rutaDeAsset("https://appassets.visor3d.local/otra/index.html"))
        assertNull(ServidorAssetsVisor3D.rutaDeAsset(base + "../secreto.txt"))
        assertNull(ServidorAssetsVisor3D.rutaDeAsset(base + "datos.json"))
        assertNull(ServidorAssetsVisor3D.rutaDeAsset("file:///android_asset/visor3d/index.html"))
    }

    @Test fun `tipos mime de los assets`() {
        assertEquals("text/html", ServidorAssetsVisor3D.tipoMime("visor3d/index.html"))
        assertEquals("text/javascript", ServidorAssetsVisor3D.tipoMime("visor3d/visor3d.js"))
        assertEquals("text/css", ServidorAssetsVisor3D.tipoMime("visor3d/visor3d.css"))
        assertEquals("application/octet-stream", ServidorAssetsVisor3D.tipoMime("visor3d/x.bin"))
    }
}
