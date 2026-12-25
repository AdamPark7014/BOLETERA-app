import XCTest
@testable import BlackTicket

// El puente del visor 3D: lo que la app manda a la página y lo que la página contesta (sin pantalla).
// Gemela de `Visor3DPuenteTest.kt` de Android: mismos casos, mismo vocabulario.

final class Visor3DPuenteTests: XCTestCase {
    private let seatMap = #"{"name":"Teatro","sections":[{"id":"s1","name":"Luneta \"A\"","rows":[]}]}"#

    private func objeto(_ json: String) throws -> [String: Any] {
        try XCTUnwrap(JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any])
    }

    func testCargarArmaUnJsonValidoSinVolverAArmarElMapa() throws {
        let datos = DatosVisor3D(
            seatMapJson: seatMap,
            estadoAsientosJson: #"{"a1":"sold","a2":"available"}"#,
            zonasPrecio: [
                ZonaPrecio3D(id: "o1", zona: "luneta", nombre: "Luneta", precio: 950, disponibles: 40, color: "#B9935B"),
                ZonaPrecio3D(id: "o2", zona: "palcos", precio: 1800.5),
            ],
            tema: .marfil,
            calidad: .baja,
            seleccion: ["a2", "a3"],
            modo: .seat,
            asientoId: "a2",
            capa: .precio,
            zonaResaltada: "luneta"
        )
        let texto = try XCTUnwrap(datos.aJson())
        // El mapa va pegado tal cual (con sus comillas escapadas), no reconstruido.
        XCTAssertTrue(texto.contains("\"seatMap\":" + seatMap))
        let o = try objeto(texto)
        XCTAssertEqual((o["seatMap"] as? [String: Any])?["name"] as? String, "Teatro")
        XCTAssertEqual(((o["interactive"] as? [String: Any])?["statusBySeat"] as? [String: String])?["a1"], "sold")
        XCTAssertEqual(o["tema"] as? String, "marfil")
        XCTAssertEqual(o["calidad"] as? String, "baja")
        XCTAssertEqual(o["modo"] as? String, "seat")
        XCTAssertEqual(o["asientoId"] as? String, "a2")
        XCTAssertEqual(o["capa"] as? String, "price")
        XCTAssertEqual(o["paleta"] as? String, "oro")
        XCTAssertEqual(o["zonaResaltada"] as? String, "luneta")
        XCTAssertEqual(o["moneda"] as? String, "MXN")
        XCTAssertEqual((o["seleccion"] as? [String])?.count, 2)
        let zonas = try XCTUnwrap(o["zonasPrecio"] as? [[String: Any]])
        XCTAssertEqual(zonas.count, 2)
        XCTAssertEqual(zonas[0]["id"] as? String, "o1")
        XCTAssertEqual((zonas[0]["precio"] as? NSNumber)?.doubleValue, 950)
        XCTAssertEqual((zonas[0]["disponibles"] as? NSNumber)?.intValue, 40)
        XCTAssertEqual(zonas[0]["color"] as? String, "#B9935B")
        XCTAssertEqual((zonas[1]["precio"] as? NSNumber)?.doubleValue, 1800.5)
        XCTAssertNil(zonas[1]["color"])
        XCTAssertNil(zonas[1]["disponibles"])
    }

    func testSinEstadoDeAsientosNiSeleccionElJsonSigueSiendoValido() throws {
        let o = try objeto(try XCTUnwrap(DatosVisor3D(seatMapJson: seatMap).aJson()))
        XCTAssertNil(o["interactive"])
        XCTAssertNil(o["asientoId"])
        XCTAssertNil(o["zonaResaltada"])
        XCTAssertEqual((o["seleccion"] as? [Any])?.count, 0)
        XCTAssertEqual(o["tema"] as? String, "noche")
        XCTAssertEqual(o["modo"] as? String, "orbit")
        XCTAssertEqual(o["capa"] as? String, "off")
    }

    private let evento = #"""
    {"id":"ev1","slug":"obra","currency":"USD",
     "seatMap":{"snapshotData":{"venue":{"scale":44},"sections":[{"id":"s1","name":"Luneta"}]}},
     "offers":[
       {"id":"o1","name":"Luneta","zone":"luneta","basePrice":"950.00","remainingQuantity":12},
       {"id":"o2","name":"Palcos","zone":"palcos","basePrice":1800,"remainingQuantity":null},
       {"name":"sin id","zone":"x","basePrice":1}
     ]}
    """#

    func testDesdeEventoArmaElMapaLasOfertasYLaMonedaDeLaRespuestaDelApi() throws {
        let datos = try XCTUnwrap(DatosVisor3D.desdeEvento(
            evento, interactiveJson: #"{"venue":[{"seats":[{"id":"a1","status":"sold"}]}]}"#, seleccion: ["a1"]
        ))
        XCTAssertEqual(datos.moneda, "USD")
        XCTAssertEqual(datos.zonasPrecio.count, 2)
        XCTAssertEqual(datos.zonasPrecio[0].id, "o1")
        XCTAssertEqual(datos.zonasPrecio[0].zona, "luneta")
        XCTAssertEqual(datos.zonasPrecio[0].precio, 950)
        XCTAssertEqual(datos.zonasPrecio[0].disponibles, 12)
        XCTAssertNil(datos.zonasPrecio[1].disponibles)
        let o = try objeto(try XCTUnwrap(datos.aJson()))
        let sections = try XCTUnwrap((o["seatMap"] as? [String: Any])?["sections"] as? [[String: Any]])
        XCTAssertEqual(sections.first?["name"] as? String, "Luneta")
        // La respuesta de `interactive` va completa (la página entiende sus dos formas).
        let venue = try XCTUnwrap((o["interactive"] as? [String: Any])?["venue"] as? [[String: Any]])
        XCTAssertEqual((venue.first?["seats"] as? [[String: Any]])?.first?["status"] as? String, "sold")
        XCTAssertEqual((o["seleccion"] as? [String])?.first, "a1")
    }

    func testElPrecioDelVisorEsElFinalDelApiYNoElBase() throws {
        let conCargos = #"""
        {"currency":"MXN","seatMap":{"snapshotData":{"sections":[]}},
         "offers":[{"id":"o1","zone":"luneta","basePrice":"950.00","allInPrice":1060.2}]}
        """#
        let datos = try XCTUnwrap(DatosVisor3D.desdeEvento(conCargos))
        XCTAssertEqual(datos.zonasPrecio[0].precio, 1060.2)
    }

    // La categoría del evento viaja tal cual la manda la API (`EventCategory`) y solo si viene: sin ella no se manda el campo.
    func testLaCategoriaDelEventoViajaTalCualEnElJson() throws {
        var datos = DatosVisor3D(seatMapJson: seatMap)
        datos.categoria = "COMEDY"
        let o = try objeto(try XCTUnwrap(datos.aJson()))
        XCTAssertEqual(o["categoria"] as? String, "COMEDY")
        XCTAssertEqual(o["tema"] as? String, "noche", "agregar la categoría no mueve nada de lo demás")
    }

    func testSinCategoriaElJsonNoLlevaElCampo() throws {
        let texto = try XCTUnwrap(DatosVisor3D(seatMapJson: seatMap).aJson())
        XCTAssertFalse(texto.contains("categoria"))
        XCTAssertNil(try objeto(texto)["categoria"])
    }

    func testDesdeEventoLeeLaCategoriaDeLaRespuestaDelApi() throws {
        let conCategoria = #"{"id":"ev1","category":"MUSIC","seatMap":{"snapshotData":{"sections":[{"id":"s1","name":"Luneta"}]}},"offers":[]}"#
        let datos = try XCTUnwrap(DatosVisor3D.desdeEvento(conCategoria))
        XCTAssertEqual(datos.categoria, "MUSIC")
        XCTAssertEqual(try objeto(try XCTUnwrap(datos.aJson()))["categoria"] as? String, "MUSIC")
        // Sin `category`, vacía o que no es texto: nada que mandar.
        let sinCategoria: [String] = [
            #"{"id":"ev1","category":"","seatMap":{"snapshotData":{"sections":[]}},"offers":[]}"#,
            #"{"id":"ev1","category":null,"seatMap":{"snapshotData":{"sections":[]}},"offers":[]}"#,
            #"{"id":"ev1","category":7,"seatMap":{"snapshotData":{"sections":[]}},"offers":[]}"#,
            #"{"id":"ev1","seatMap":{"snapshotData":{"sections":[]}},"offers":[]}"#,
        ]
        for json in sinCategoria {
            let sin = try XCTUnwrap(DatosVisor3D.desdeEvento(json))
            XCTAssertNil(sin.categoria, json)
            XCTAssertNil(try objeto(try XCTUnwrap(sin.aJson()))["categoria"], json)
        }
    }

    func testCambiarLaCategoriaRearmaLaEscena() {
        let base = DatosVisor3D(seatMapJson: seatMap)
        var otra = base
        otra.categoria = "SPORTS"
        XCTAssertNotEqual(base.claveCarga, otra.claveCarga)
    }

    func testDesdeEventoSinMapaDeAsientosOConTextoRotoDaNil() {
        XCTAssertNil(DatosVisor3D.desdeEvento(#"{"id":"ev1","offers":[]}"#))
        XCTAssertNil(DatosVisor3D.desdeEvento(#"{"seatMap":{"snapshotData":null}}"#))
        XCTAssertNil(DatosVisor3D.desdeEvento("no es json"))
    }

    func testLaEscenaSoloSeRearmaSiCambiaElContenidoYNoPorLaSeleccion() {
        var base = DatosVisor3D(seatMapJson: seatMap, zonasPrecio: [ZonaPrecio3D(id: "o1", zona: "luneta", precio: 950)], seleccion: ["a1"])
        // Otra instancia con lo mismo: igual clave (así volver a dibujar la pantalla no reinicia el visor).
        let copia = DatosVisor3D(seatMapJson: String(seatMap.reversed().reversed()), zonasPrecio: [ZonaPrecio3D(id: "o1", zona: "luneta", precio: 950)], seleccion: ["a1"])
        XCTAssertEqual(base.claveCarga, copia.claveCarga)
        // Elegir o quitar asientos no cuenta (se manda aparte con fijarSeleccion).
        var otraSeleccion = base
        otraSeleccion.seleccion = ["a1", "a2"]
        XCTAssertEqual(base.claveCarga, otraSeleccion.claveCarga)
        // Un precio, el estado de los asientos, el modo o la capa sí.
        var otroPrecio = base
        otroPrecio.zonasPrecio = [ZonaPrecio3D(id: "o1", zona: "luneta", precio: 990)]
        XCTAssertNotEqual(base.claveCarga, otroPrecio.claveCarga)
        var conEstado = base
        conEstado.estadoAsientosJson = #"{"a1":"sold"}"#
        XCTAssertNotEqual(base.claveCarga, conEstado.claveCarga)
        var enAsiento = base
        enAsiento.modo = .seat
        XCTAssertNotEqual(base.claveCarga, enAsiento.claveCarga)
        base.capa = .precio
        XCTAssertNotEqual(base.claveCarga, copia.claveCarga)
    }

    func testUnMapaVacioNoSeAcepta() {
        XCTAssertNil(DatosVisor3D(seatMapJson: "  \n").aJson())
    }

    func testLosTextosDeLosComandosSeEscapanParaNoRomperElScript() {
        XCTAssertEqual(PuenteVisor3D.literal("a\"b"), "\"a\\\"b\"")
        XCTAssertEqual(PuenteVisor3D.literal("l1\nl2"), "\"l1\\nl2\"")
        XCTAssertEqual(PuenteVisor3D.literal("x\u{2028}y\u{2029}z"), "\"x\\u2028y\\u2029z\"")
        // Un id con intento de inyección queda como texto, no como código.
        XCTAssertEqual(PuenteVisor3D.jsModo(.seat, asientoId: "x\");alert(1);//"), "btVisor.modo(\"seat\",\"x\\\");alert(1);//\")")
    }

    func testLosComandosUsanElVocabularioDeLaPagina() {
        XCTAssertEqual(PuenteVisor3D.jsModo(.orbit, asientoId: nil), "btVisor.modo(\"orbit\",null)")
        XCTAssertEqual(PuenteVisor3D.jsModo(.seat, asientoId: "C-2"), "btVisor.modo(\"seat\",\"C-2\")")
        XCTAssertEqual(PuenteVisor3D.jsResaltarZona(nil), "btVisor.resaltarZona(null)")
        XCTAssertEqual(PuenteVisor3D.jsResaltarZona("luneta"), "btVisor.resaltarZona(\"luneta\")")
        XCTAssertEqual(PuenteVisor3D.jsCalidad(.media), "btVisor.calidad(\"media\")")
        XCTAssertEqual(PuenteVisor3D.jsTema(.marfil), "btVisor.tema(\"marfil\")")
        XCTAssertEqual(PuenteVisor3D.jsCapa(.ocupacion), "btVisor.capa(\"occupancy\")")
        XCTAssertEqual(PuenteVisor3D.jsPaleta(.categorias), "btVisor.paleta(\"categorias\")")
        XCTAssertEqual(PuenteVisor3D.jsSeleccion(["a", "b"]), "btVisor.seleccion([\"a\",\"b\"])")
        XCTAssertEqual(PuenteVisor3D.jsSeleccion([]), "btVisor.seleccion([])")
        XCTAssertEqual(PuenteVisor3D.jsCargar, "btVisor.cargarJson(json)")
        XCTAssertEqual(PuenteVisor3D.jsRecentrar, "btVisor.recentrar()")
        XCTAssertEqual(PuenteVisor3D.jsMirarAtras, "btVisor.mirarAtras()")
        XCTAssertEqual(PuenteVisor3D.jsIrAlVecino(-1), "btVisor.irAlVecino(-1)")
        XCTAssertEqual(PuenteVisor3D.jsIrAlVecino(1), "btVisor.irAlVecino(1)")
        XCTAssertEqual(PuenteVisor3D.jsIrAlVecino(5), "btVisor.irAlVecino(1)", "Cualquier paso positivo es «siguiente»")
        XCTAssertEqual(PuenteVisor3D.jsIrAlVecino(-3), "btVisor.irAlVecino(-1)")
    }

    func testLeeLosVecinosLibresDelAsiento() {
        XCTAssertEqual(
            PuenteVisor3D.leerEvento(#"{"tipo":"vecinos","asientoId":"B-2","anterior":"B-1","siguiente":null}"#),
            .vecinos(asientoId: "B-2", anterior: "B-1", siguiente: nil)
        )
        XCTAssertEqual(
            PuenteVisor3D.leerEvento(#"{"tipo":"vecinos","asientoId":"B-2","anterior":null,"siguiente":"B-5"}"#),
            .vecinos(asientoId: "B-2", anterior: nil, siguiente: "B-5")
        )
        XCTAssertNil(PuenteVisor3D.leerEvento(#"{"tipo":"vecinos","anterior":"B-1"}"#), "Sin asiento no hay a quién ponerle vecinos")
    }

    @MainActor
    func testLosVecinosLlegadosDeLaPaginaSeGuardanYSeSueltanAlCambiarDeAsiento() {
        let control = ControlVisor3D()
        control.recibir(.modo(.seat, asientoId: "B-2"))
        control.recibir(.vecinos(asientoId: "B-2", anterior: "B-1", siguiente: "B-5"))
        XCTAssertEqual(control.vecinos, VecinosVisor3D(asientoId: "B-2", anterior: "B-1", siguiente: "B-5"))
        // La página mueve la vista al vecino: hasta que mande los nuevos, los de antes no valen.
        control.recibir(.modo(.seat, asientoId: "B-5"))
        XCTAssertNil(control.vecinos)
        control.recibir(.vecinos(asientoId: "B-5", anterior: "B-2", siguiente: nil))
        XCTAssertEqual(control.vecinos?.siguiente, nil)
        XCTAssertEqual(control.vecinos?.anterior, "B-2")
        control.recibir(.modo(.orbit, asientoId: nil))
        XCTAssertNil(control.vecinos, "Fuera de «Desde tu asiento» no hay vecinos")
    }

    func testLosNumerosSalenComoEnAndroid() {
        XCTAssertEqual(PuenteVisor3D.numero(950), "950")
        XCTAssertEqual(PuenteVisor3D.numero(1800.5), "1800.5")
        XCTAssertEqual(PuenteVisor3D.numero(.nan), "0")
    }

    func testLeeElPuenteYElListo() {
        XCTAssertEqual(PuenteVisor3D.leerEvento(#"{"tipo":"puente","version":"1.0.0"}"#), .puente(version: "1.0.0"))
        XCTAssertEqual(
            PuenteVisor3D.leerEvento(#"{"tipo":"listo","asientos":579,"zonas":6,"calidad":"alta","ms":137}"#),
            .listo(asientos: 579, zonas: 6, calidad: .alta, ms: 137)
        )
    }

    func testLeeElToqueDeUnAsientoConSuZonaYPrecio() {
        let e = PuenteVisor3D.leerEvento(
            #"{"tipo":"asientoTocado","id":"C-2","etiqueta":"C-2","fila":"C","zonaId":"o1","zona":"Luneta Derecha","precio":950,"seleccionado":true}"#
        )
        XCTAssertEqual(e, .asientoTocado(id: "C-2", etiqueta: "C-2", fila: "C", zonaId: "o1", zona: "Luneta Derecha", precio: 950, seleccionado: true))
    }

    func testUnAsientoSinPrecioLlegaConPrecioNulo() {
        let nulo = PuenteVisor3D.leerEvento(
            #"{"tipo":"asientoTocado","id":"Z-1","etiqueta":"1","fila":"Z","zonaId":"s9","zona":"Cortesía","precio":null,"seleccionado":false}"#
        )
        XCTAssertEqual(nulo, .asientoTocado(id: "Z-1", etiqueta: "1", fila: "Z", zonaId: "s9", zona: "Cortesía", precio: nil, seleccionado: false))
        guard case let .asientoTocado(_, _, _, _, _, precio, _)? = PuenteVisor3D.leerEvento(#"{"tipo":"asientoTocado","id":"Z-2"}"#) else {
            return XCTFail("debía leer el asiento")
        }
        XCTAssertNil(precio)
    }

    func testLeeZonaTocadaModoCalidadErrorYSinWebGL() {
        XCTAssertEqual(PuenteVisor3D.leerEvento(#"{"tipo":"zonaTocada","id":"g1","nombre":"General","origen":"pista"}"#), .zonaTocada(id: "g1", nombre: "General"))
        XCTAssertEqual(PuenteVisor3D.leerEvento(#"{"tipo":"modo","modo":"seat","asientoId":"a1"}"#), .modo(.seat, asientoId: "a1"))
        XCTAssertEqual(PuenteVisor3D.leerEvento(#"{"tipo":"modo","modo":"orbit","asientoId":null}"#), .modo(.orbit, asientoId: nil))
        XCTAssertEqual(PuenteVisor3D.leerEvento(#"{"tipo":"calidad","calidad":"baja","motivo":"automatica"}"#), .calidad(.baja, automatica: true))
        XCTAssertEqual(PuenteVisor3D.leerEvento(#"{"tipo":"calidad","calidad":"alta","motivo":"app"}"#), .calidad(.alta, automatica: false))
        XCTAssertEqual(PuenteVisor3D.leerEvento(#"{"tipo":"error","codigo":"render","mensaje":"boom"}"#), .error(codigo: "render", mensaje: "boom"))
        XCTAssertEqual(PuenteVisor3D.leerEvento(#"{"tipo":"sinWebGL","motivo":"sin contexto"}"#), .sinWebGL(motivo: "sin contexto"))
    }

    func testLoQueNoEsUnEventoSeIgnoraSinTirarLaApp() {
        XCTAssertNil(PuenteVisor3D.leerEvento(nil))
        XCTAssertNil(PuenteVisor3D.leerEvento(""))
        XCTAssertNil(PuenteVisor3D.leerEvento("no es json"))
        XCTAssertNil(PuenteVisor3D.leerEvento(#"{"tipo":"algoNuevo"}"#))
        XCTAssertNil(PuenteVisor3D.leerEvento(#"{"sin":"tipo"}"#))
        XCTAssertNil(PuenteVisor3D.leerEvento(#"{"tipo":"asientoTocado"}"#))
        XCTAssertNil(PuenteVisor3D.leerEvento(#"{"tipo":"modo","modo":"volando"}"#))
        XCTAssertNil(PuenteVisor3D.leerEvento(#"{"tipo":"calidad","calidad":"ultra"}"#))
    }

    func testQueErroresTiranElVisorYPidenCaerAlPlano() {
        XCTAssertTrue(PuenteVisor3D.tiraElVisor(codigo: "contexto-perdido"))
        XCTAssertTrue(PuenteVisor3D.tiraElVisor(codigo: "tiempo"))
        XCTAssertTrue(PuenteVisor3D.tiraElVisor(codigo: "render"))
        XCTAssertFalse(PuenteVisor3D.tiraElVisor(codigo: "asiento"))
    }

    func testLaPaginaSoloAbreSusTresArchivosDentroDeSuCarpeta() {
        XCTAssertTrue(ArchivosVisor3D.permite(ruta: "/var/app/BlackTicket.app/Visor3D/index.html"))
        XCTAssertTrue(ArchivosVisor3D.permite(ruta: "/var/app/BlackTicket.app/Visor3D/visor3d.js"))
        XCTAssertTrue(ArchivosVisor3D.permite(ruta: "/var/app/BlackTicket.app/Visor3D/visor3d.css"))
        XCTAssertFalse(ArchivosVisor3D.permite(ruta: "/var/app/BlackTicket.app/Visor3D/datos.json"))
        XCTAssertFalse(ArchivosVisor3D.permite(ruta: "/var/app/BlackTicket.app/Otra/index.html"))
        XCTAssertFalse(ArchivosVisor3D.permite(ruta: "/var/app/BlackTicket.app/Visor3D/../secreto.html"))
        XCTAssertFalse(ArchivosVisor3D.permite(ruta: "/index.html"))
    }

    /// El visor empaquetado está en el bundle de la app (lo copia `project.yml` como carpeta de recurso).
    func testElVisorEmpaquetadoVieneEnLaApp() throws {
        let indice = try XCTUnwrap(Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Visor3D"))
        XCTAssertTrue(ArchivosVisor3D.permite(ruta: indice.path))
        for archivo in ["visor3d.js", "visor3d.css"] {
            let url = indice.deletingLastPathComponent().appendingPathComponent(archivo)
            XCTAssertTrue(FileManager.default.fileExists(atPath: url.path), "falta \(archivo) en el bundle")
        }
    }

    // MARK: Estilo realista

    func testElEstiloRealistaViajaSoloSiSePide() throws {
        let sin = try objeto(try XCTUnwrap(DatosVisor3D(seatMapJson: seatMap).aJson()))
        XCTAssertNil(sin["realista"])
        XCTAssertNil(sin["arte"])
        let con = try objeto(try XCTUnwrap(DatosVisor3D(seatMapJson: seatMap, realista: true, tituloEnPantalla: "Noche de \"Jazz\"").aJson()))
        XCTAssertEqual(con["realista"] as? Bool, true)
        XCTAssertEqual((con["arte"] as? [String: Any])?["titulo"] as? String, "Noche de \"Jazz\"")
        // Sin título no se manda pantalla: el visor decide qué poner.
        let sinTitulo = try objeto(try XCTUnwrap(DatosVisor3D(seatMapJson: seatMap, realista: true).aJson()))
        XCTAssertEqual(sinTitulo["realista"] as? Bool, true)
        XCTAssertNil(sinTitulo["arte"])
        // El título solo cuenta con el estilo encendido.
        let apagado = try objeto(try XCTUnwrap(DatosVisor3D(seatMapJson: seatMap, tituloEnPantalla: "X").aJson()))
        XCTAssertNil(apagado["arte"])
    }

    func testEncenderElEstiloRearmaLaEscena() {
        let a = DatosVisor3D(seatMapJson: seatMap)
        var b = a
        b.realista = true
        XCTAssertNotEqual(a.claveCarga, b.claveCarga)
        var c = b
        c.tituloEnPantalla = "Otro"
        XCTAssertNotEqual(b.claveCarga, c.claveCarga)
    }

    func testDesdeEventoLeeElTituloYPasaElInterruptor() throws {
        let evento = #"{"title":"  Noche de Jazz ","category":"MUSIC","seatMap":{"snapshotData":{"name":"Teatro","sections":[]}},"offers":[]}"#
        let encendido = try XCTUnwrap(DatosVisor3D.desdeEvento(evento, realista: true))
        XCTAssertTrue(encendido.realista)
        XCTAssertEqual(encendido.tituloEnPantalla, "Noche de Jazz")
        let apagado = try XCTUnwrap(DatosVisor3D.desdeEvento(evento, realista: false))
        XCTAssertFalse(apagado.realista)
        let o = try objeto(try XCTUnwrap(apagado.aJson()))
        XCTAssertNil(o["realista"])
    }

    func testElVisorArrancaConLaCalidadMasBajaSiElTelefonoLoPide() {
        XCTAssertEqual(Visor3DEstilo.calidad(base: .media, estado: .init()), .media)
        XCTAssertEqual(Visor3DEstilo.calidad(base: .alta, estado: .init()), .alta)
        XCTAssertEqual(Visor3DEstilo.calidad(base: .media, estado: .init(pideMenosMovimiento: true)), .baja)
        XCTAssertEqual(Visor3DEstilo.calidad(base: .alta, estado: .init(estaCaliente: true)), .baja)
        XCTAssertEqual(Visor3DEstilo.calidad(base: .media, estado: .init(ahorraEnergia: true)), .baja)
        XCTAssertEqual(Visor3DEstilo.calidad(base: .baja, estado: .init(estaCaliente: true, ahorraEnergia: true)), .baja)
    }
}
