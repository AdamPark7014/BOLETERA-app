import UIKit
import XCTest
@testable import BlackTicket

// Recintos y mapas desde el teléfono (agente M-RECINTOS): el motor de edición del mapa contra los resultados del motor web
// (`packages/venue-engine`, mismo mapa y mismas operaciones, corridos en Node), el modelo del mapa sin pérdidas, el estado y
// el flujo de publicación, la lista de recintos y la preparación del plano. Nada de red.

/// Un mapa chico (platea 4×6, balcón 3×6, general de pie con 100) igual al que se corrió en el motor web.
private let mapaDePrueba = #"""
{"version":3,"venue":{"scale":40,"stage":{"x":100,"y":20,"width":200,"depth":40},"levels":[{"id":"lv1","name":"Nivel 1"}]},"sections":[{"id":"s-platea","name":"Platea","slug":"platea","color":"#d4af37","shape":{"type":"polygon","points":[[86,106],[224,106],[224,242],[86,242]]},"seats":[{"id":"s-platea-A1","label":"A1","row":"A","x":100,"y":120},{"id":"s-platea-A2","label":"A2","row":"A","x":122,"y":120},{"id":"s-platea-A3","label":"A3","row":"A","x":144,"y":120},{"id":"s-platea-A4","label":"A4","row":"A","x":166,"y":120},{"id":"s-platea-A5","label":"A5","row":"A","x":188,"y":120},{"id":"s-platea-A6","label":"A6","row":"A","x":210,"y":120},{"id":"s-platea-B1","label":"B1","row":"B","x":100,"y":156},{"id":"s-platea-B2","label":"B2","row":"B","x":122,"y":156},{"id":"s-platea-B3","label":"B3","row":"B","x":144,"y":156},{"id":"s-platea-B4","label":"B4","row":"B","x":166,"y":156},{"id":"s-platea-B5","label":"B5","row":"B","x":188,"y":156},{"id":"s-platea-B6","label":"B6","row":"B","x":210,"y":156},{"id":"s-platea-C1","label":"C1","row":"C","x":100,"y":192},{"id":"s-platea-C2","label":"C2","row":"C","x":122,"y":192},{"id":"s-platea-C3","label":"C3","row":"C","x":144,"y":192},{"id":"s-platea-C4","label":"C4","row":"C","x":166,"y":192},{"id":"s-platea-C5","label":"C5","row":"C","x":188,"y":192},{"id":"s-platea-C6","label":"C6","row":"C","x":210,"y":192},{"id":"s-platea-D1","label":"D1","row":"D","x":100,"y":228},{"id":"s-platea-D2","label":"D2","row":"D","x":122,"y":228},{"id":"s-platea-D3","label":"D3","row":"D","x":144,"y":228},{"id":"s-platea-D4","label":"D4","row":"D","x":166,"y":228},{"id":"s-platea-D5","label":"D5","row":"D","x":188,"y":228},{"id":"s-platea-D6","label":"D6","row":"D","x":210,"y":228}],"extraDesconocido":{"nota":"no tocar","n":7}},{"id":"s-balcon","name":"Balcón","slug":"balcón","color":"#5b8def","shape":{"type":"polygon","points":[[86,326],[224,326],[224,426],[86,426]]},"seats":[{"id":"s-balcon-A1","label":"A1","row":"A","x":100,"y":340},{"id":"s-balcon-A2","label":"A2","row":"A","x":122,"y":340},{"id":"s-balcon-A3","label":"A3","row":"A","x":144,"y":340},{"id":"s-balcon-A4","label":"A4","row":"A","x":166,"y":340},{"id":"s-balcon-A5","label":"A5","row":"A","x":188,"y":340},{"id":"s-balcon-A6","label":"A6","row":"A","x":210,"y":340},{"id":"s-balcon-B1","label":"B1","row":"B","x":100,"y":376},{"id":"s-balcon-B2","label":"B2","row":"B","x":122,"y":376},{"id":"s-balcon-B3","label":"B3","row":"B","x":144,"y":376},{"id":"s-balcon-B4","label":"B4","row":"B","x":166,"y":376},{"id":"s-balcon-B5","label":"B5","row":"B","x":188,"y":376},{"id":"s-balcon-B6","label":"B6","row":"B","x":210,"y":376},{"id":"s-balcon-C1","label":"C1","row":"C","x":100,"y":412},{"id":"s-balcon-C2","label":"C2","row":"C","x":122,"y":412},{"id":"s-balcon-C3","label":"C3","row":"C","x":144,"y":412},{"id":"s-balcon-C4","label":"C4","row":"C","x":166,"y":412},{"id":"s-balcon-C5","label":"C5","row":"C","x":188,"y":412},{"id":"s-balcon-C6","label":"C6","row":"C","x":210,"y":412}]},{"id":"s-gral","name":"General","slug":"general","color":"#3fb58f","capacity":100,"shape":{"type":"polygon","points":[[400,100],[560,100],[560,260],[400,260]]},"seats":[]}]}
"""#

private struct CasoMotor {
    var nombre: String
    var ops: String
    var hechas: [String]
    var omitidas: [String]
    var zonas: [(id: String, nombre: String, color: String, butacas: Int, capacidad: Int?, filas: Int)]
}

private func cargarMapa() throws -> MapaDoc {
    let objeto = try JSONSerialization.jsonObject(with: Data(mapaDePrueba.utf8))
    let json = try XCTUnwrap(objeto as? [String: Any])
    return try XCTUnwrap(MapaDoc(json: json))
}

private func ops(_ texto: String) throws -> [OpMapa] {
    let objeto = try JSONSerialization.jsonObject(with: Data(texto.utf8))
    return OpMapa.lista(objeto)
}

final class RecintosMotorTests: XCTestCase {
    private let casos: [CasoMotor] = [
        CasoMotor(
            nombre: "rename",
            ops: #"""
            [{"op":"rename","zone":"z1","name":"Platea VIP"}]
            """#,
            hechas: ["«Platea» ahora se llama «Platea VIP»"],
            omitidas: [],
            zonas: [
            ("s-platea", "Platea VIP", "#d4af37", 24, nil, 4),
            ("s-balcon", "Balcón", "#5b8def", 18, nil, 3),
            ("s-gral", "General", "#3fb58f", 0, 100, 0),
            ]),
        CasoMotor(
            nombre: "recolor",
            ops: #"""
            [{"op":"recolor","zone":"z2","color":"#e0627a"}]
            """#,
            hechas: ["Color nuevo en «Balcón»"],
            omitidas: [],
            zonas: [
            ("s-platea", "Platea", "#d4af37", 24, nil, 4),
            ("s-balcon", "Balcón", "#e0627a", 18, nil, 3),
            ("s-gral", "General", "#3fb58f", 0, 100, 0),
            ]),
        CasoMotor(
            nombre: "remove",
            ops: #"""
            [{"op":"remove","zone":"z2"}]
            """#,
            hechas: ["Se quitó «Balcón» (18 lugares)"],
            omitidas: [],
            zonas: [
            ("s-platea", "Platea", "#d4af37", 24, nil, 4),
            ("s-gral", "General", "#3fb58f", 0, 100, 0),
            ]),
        CasoMotor(
            nombre: "set_capacity_standing",
            ops: #"""
            [{"op":"set_capacity","zone":"z3","count":250}]
            """#,
            hechas: ["«General»: de 100 a 250 lugares"],
            omitidas: [],
            zonas: [
            ("s-platea", "Platea", "#d4af37", 24, nil, 4),
            ("s-balcon", "Balcón", "#5b8def", 18, nil, 3),
            ("s-gral", "General", "#3fb58f", 0, 250, 0),
            ]),
        CasoMotor(
            nombre: "set_capacity_seated",
            ops: #"""
            [{"op":"set_capacity","zone":"z1","count":30}]
            """#,
            hechas: ["«Platea»: de 24 a 30 lugares"],
            omitidas: [],
            zonas: [
            ("s-platea", "Platea", "#d4af37", 30, nil, 5),
            ("s-balcon", "Balcón", "#5b8def", 18, nil, 3),
            ("s-gral", "General", "#3fb58f", 0, 100, 0),
            ]),
        CasoMotor(
            nombre: "add_rows",
            ops: #"""
            [{"op":"add_rows","zone":"z1","count":2,"side":"back"}]
            """#,
            hechas: ["«Platea»: 2 filas más (36 lugares)"],
            omitidas: [],
            zonas: [
            ("s-platea", "Platea", "#d4af37", 36, nil, 6),
            ("s-balcon", "Balcón", "#5b8def", 18, nil, 3),
            ("s-gral", "General", "#3fb58f", 0, 100, 0),
            ]),
        CasoMotor(
            nombre: "remove_rows",
            ops: #"""
            [{"op":"remove_rows","zone":"z1","count":1,"side":"back"}]
            """#,
            hechas: ["«Platea»: 1 fila menos (18 lugares)"],
            omitidas: [],
            zonas: [
            ("s-platea", "Platea", "#d4af37", 18, nil, 3),
            ("s-balcon", "Balcón", "#5b8def", 18, nil, 3),
            ("s-gral", "General", "#3fb58f", 0, 100, 0),
            ]),
        CasoMotor(
            nombre: "convert_to_standing",
            ops: #"""
            [{"op":"convert","zone":"z2","seated":false}]
            """#,
            hechas: ["«Balcón» ahora es de pie (18 lugares)"],
            omitidas: [],
            zonas: [
            ("s-platea", "Platea", "#d4af37", 24, nil, 4),
            ("s-balcon", "Balcón", "#5b8def", 0, 18, 0),
            ("s-gral", "General", "#3fb58f", 0, 100, 0),
            ]),
        CasoMotor(
            nombre: "merge",
            ops: #"""
            [{"op":"merge","zones":["z1","z2"],"name":"Todo sentado"}]
            """#,
            hechas: ["«Platea» y «Balcón» ahora son «Todo sentado»"],
            omitidas: [],
            zonas: [
            ("s-platea", "Todo sentado", "#d4af37", 42, nil, 7),
            ("s-gral", "General", "#3fb58f", 0, 100, 0),
            ]),
        CasoMotor(
            nombre: "add_zone_standing",
            ops: #"""
            [{"op":"add_zone","name":"Pista","seated":false,"count":300,"near":"z1","side":"front"}]
            """#,
            hechas: ["Zona nueva «Pista» con 300 lugares"],
            omitidas: [],
            zonas: [
            ("s-platea", "Platea", "#d4af37", 24, nil, 4),
            ("s-balcon", "Balcón", "#5b8def", 18, nil, 3),
            ("s-gral", "General", "#3fb58f", 0, 100, 0),
            ("tst-1", "Pista", "#e0627a", 0, 300, 0),
            ]),
    ]

    private let resumenEsperado: [(String, String, Bool, Int, Int, String)] = [
        ("z1", "Platea", true, 24, 4, "cerca del escenario, centro"),
        ("z2", "Balcón", true, 18, 3, "al fondo, centro"),
        ("z3", "General", false, 100, 0, "en medio, derecha"),
    ]

    func testMapaDeAplicarOperacionesCoincideConElMotorWeb() throws {
        let doc = try cargarMapa()
        for caso in casos {
            let lista = try ops(caso.ops)
            XCTAssertFalse(lista.isEmpty, "\(caso.nombre): las operaciones se deben entender")
            let r = MotorMapa.aplicar(doc, lista, prefijo: "tst")
            XCTAssertEqual(r.hechas, caso.hechas, "\(caso.nombre): lo que se hizo")
            XCTAssertEqual(r.omitidas, caso.omitidas, "\(caso.nombre): lo que no se hizo")
            XCTAssertEqual(r.doc.secciones.count, caso.zonas.count, "\(caso.nombre): cuántas zonas")
            for (i, esperada) in caso.zonas.enumerated() where i < r.doc.secciones.count {
                let z = r.doc.secciones[i]
                XCTAssertEqual(z.id, esperada.id, "\(caso.nombre) zona \(i): id")
                XCTAssertEqual(z.nombre, esperada.nombre, "\(caso.nombre) zona \(i): nombre")
                XCTAssertEqual(z.color.lowercased(), esperada.color, "\(caso.nombre) zona \(i): color")
                XCTAssertEqual(z.asientos.count, esperada.butacas, "\(caso.nombre) zona \(i): butacas")
                XCTAssertEqual(z.capacidad, esperada.capacidad, "\(caso.nombre) zona \(i): capacidad")
                XCTAssertEqual(z.filas, esperada.filas, "\(caso.nombre) zona \(i): filas")
            }
        }
    }

    func testResumenParaLaIACoincideConElMotorWeb() throws {
        let doc = try cargarMapa()
        let filas = MotorMapa.resumenParaIA(doc)
        XCTAssertEqual(filas.count, resumenEsperado.count)
        for (i, e) in resumenEsperado.enumerated() where i < filas.count {
            let f = filas[i]
            XCTAssertEqual(f["ref"] as? String, e.0)
            XCTAssertEqual(f["name"] as? String, e.1)
            XCTAssertEqual(f["seated"] as? Bool, e.2)
            XCTAssertEqual(f["capacity"] as? Int, e.3)
            XCTAssertEqual(f["rows"] as? Int, e.4)
            XCTAssertEqual(f["place"] as? String, e.5)
        }
    }

    func testElMapaIdaYVueltaNoPierdeNada() throws {
        let doc = try cargarMapa()
        let vuelta = doc.json()
        let secciones = try XCTUnwrap(vuelta["sections"] as? [[String: Any]])
        XCTAssertEqual(secciones.count, 3)
        // Lo que la app no conoce se conserva tal cual.
        let extra = try XCTUnwrap(secciones[0]["extraDesconocido"] as? [String: Any])
        XCTAssertEqual(extra["nota"] as? String, "no tocar")
        XCTAssertEqual(extra["n"] as? Int, 7)
        let venue = try XCTUnwrap(vuelta["venue"] as? [String: Any])
        XCTAssertNotNil(venue["levels"])
        XCTAssertEqual(MapaJSON.numero((venue["stage"] as? [String: Any])?["width"]), 200)
        // Y es un JSON que el sistema sabe escribir.
        XCTAssertNoThrow(try doc.datosJSON())
        XCTAssertEqual((secciones[0]["seats"] as? [Any])?.count, 24)
        XCTAssertEqual(doc.totalLugares, 24 + 18 + 100)
    }

    func testUnaOperacionQueNoSeEntiendeSeDescarta() throws {
        XCTAssertNil(OpMapa.desde(json: ["op": "explotar", "zone": "z1"]))
        XCTAssertNil(OpMapa.desde(json: ["op": "rename", "zone": "z1", "name": "  "]))
        XCTAssertNil(OpMapa.desde(json: ["op": "recolor", "zone": "z1", "color": "rojo"]))
        XCTAssertNil(OpMapa.desde(json: ["op": "set_capacity", "zone": "z1", "count": 0]))
        XCTAssertNil(OpMapa.desde(json: ["op": "merge", "zones": ["z1"], "name": "Una sola"]))
        XCTAssertNotNil(OpMapa.desde(json: ["op": "recolor", "zone": "z1", "color": "#112233"]))
        let muchas = (0..<60).map { (_: Int) -> [String: Any] in ["op": "remove", "zone": "z1"] }
        XCTAssertEqual(OpMapa.lista(muchas).count, 40, "el tope por tanda es 40")
    }

    func testUnaOperacionSobreUnaZonaQueNoExisteNoCambiaNada() throws {
        let doc = try cargarMapa()
        let r = MotorMapa.aplicar(doc, try ops(#"[{"op":"rename","zone":"z9","name":"X"}]"#), prefijo: "tst")
        XCTAssertFalse(r.huboCambio)
        XCTAssertEqual(r.doc.secciones.map { (s: SeccionDoc) -> String in s.nombre }, ["Platea", "Balcón", "General"])
    }

    func testUnaZonaProtegidaSoloAceptaCambiarElColor() throws {
        var doc = try cargarMapa()
        doc.secciones[0].bloqueada = true
        let r = MotorMapa.aplicar(doc, try ops(##"[{"op":"rename","zone":"z1","name":"Otra"},{"op":"recolor","zone":"z1","color":"#112233"}]"##), prefijo: "tst")
        XCTAssertEqual(r.doc.secciones[0].nombre, "Platea", "la zona protegida no se renombra")
        XCTAssertEqual(r.doc.secciones[0].color.lowercased(), "#112233")
        XCTAssertEqual(r.omitidas.count, 1)
        XCTAssertEqual(r.hechas.count, 1)
    }

    func testNumeroSeEscribeComoEnMexico() {
        XCTAssertEqual(MotorMapa.numero(1200), "1,200")
        XCTAssertEqual(MotorMapa.numero(120_000), "120,000")
        XCTAssertEqual(MotorMapa.numero(7), "7")
    }

    func testSlugQuitaAcentosYSimbolos() {
        XCTAssertEqual(MotorMapa.slugify("Balcón Alto #2"), "balcon-alto-2")
    }
}

final class RecintosModelosTests: XCTestCase {
    func testElEstadoDelMapaSaleDelServidor() {
        XCTAssertEqual(EstadoMapaRecinto(servidor: "DRAFT"), .borrador)
        XCTAssertEqual(EstadoMapaRecinto(servidor: "in_review"), .revision)
        XCTAssertEqual(EstadoMapaRecinto(servidor: "PUBLISHED"), .publicado)
        XCTAssertEqual(EstadoMapaRecinto(servidor: "ARCHIVED"), .archivo)
        XCTAssertEqual(EstadoMapaRecinto(servidor: nil), .sinMapa)
        XCTAssertEqual(EstadoMapaRecinto(servidor: "OTRA"), .sinMapa)
    }

    func testLasAccionesDelFlujoDependenDelEstado() {
        XCTAssertEqual(AccionFlujo.disponibles(estado: .borrador, ventasBloqueadas: false), [.enviarARevision, .publicar])
        XCTAssertEqual(AccionFlujo.disponibles(estado: .revision, ventasBloqueadas: false), [.publicar, .volverABorrador])
        XCTAssertEqual(AccionFlujo.disponibles(estado: .publicado, ventasBloqueadas: false), [.archivar])
        XCTAssertEqual(AccionFlujo.disponibles(estado: .publicado, ventasBloqueadas: true), [], "con boletos vendidos no se archiva")
        XCTAssertEqual(AccionFlujo.disponibles(estado: .archivo, ventasBloqueadas: false), [])
        XCTAssertTrue(AccionFlujo.publicar.pideConfirmacion)
        XCTAssertTrue(AccionFlujo.archivar.pideConfirmacion)
        XCTAssertFalse(AccionFlujo.enviarARevision.pideConfirmacion)
        XCTAssertEqual(AccionFlujo.publicar.ruta, "publish-map")
        XCTAssertEqual(AccionFlujo.enviarARevision.ruta, "submit-review")
        XCTAssertEqual(AccionFlujo.volverABorrador.ruta, "revert-draft")
        XCTAssertEqual(AccionFlujo.archivar.ruta, "archive")
    }

    func testElFlujoSeLeeConSusVersiones() throws {
        let json = #"""
        {"layoutId":"l1","version":4,"publishStatus":"PUBLISHED","publishedAt":"2026-12-01T10:00:00.000Z","reviewSubmittedAt":null,
         "salesLocked":true,"soldTicketCount":12,"linkedEventCount":2,
         "snapshots":[{"id":"s1","version":3,"publishStatus":"ARCHIVED","label":"Antes del cambio","createdBy":"Ana","createdAt":"2026-11-20T10:00:00.000Z"},{"nombreSinId":1}]}
        """#
        let f = try FlujoMapa.desde(Data(json.utf8))
        XCTAssertEqual(f.estado, .publicado)
        XCTAssertEqual(f.version, 4)
        XCTAssertTrue(f.ventasBloqueadas)
        XCTAssertEqual(f.boletosVendidos, 12)
        XCTAssertEqual(f.eventosLigados, 2)
        XCTAssertEqual(f.versiones.count, 1, "una versión sin id se descarta")
        XCTAssertEqual(f.versiones.first?.etiqueta, "Antes del cambio")
    }

    func testLaListaDeRecintosSeLeeYSeOrdena() throws {
        let json = #"""
        [{"id":"v2","name":"Teatro Zeta","city":"Puebla","address":"Calle 1","totalCapacity":1200,
          "layouts":[{"id":"l2","version":2,"publishStatus":"DRAFT","updatedAt":"2026-12-10T10:00:00.000Z","_count":{"sections":5}}],"_count":{"events":3}},
         {"id":"v1","name":"Arena Alfa","city":"","address":"Av. Reforma 10","layouts":[],"_count":{"events":0}},
         {"name":"Sin id"}]
        """#
        let lista = try RecintoResumen.lista(Data(json.utf8))
        XCTAssertEqual(lista.map { (r: RecintoResumen) -> String in r.nombre }, ["Arena Alfa", "Teatro Zeta"])
        let alfa = lista[0]
        XCTAssertFalse(alfa.tieneMapa)
        XCTAssertEqual(alfa.estado, .sinMapa)
        XCTAssertEqual(alfa.lugar, "Av. Reforma 10")
        let zeta = lista[1]
        XCTAssertTrue(zeta.tieneMapa)
        XCTAssertEqual(zeta.estado, .borrador)
        XCTAssertEqual(zeta.capacidad, 1200)
        XCTAssertEqual(zeta.zonas, 5)
        XCTAssertEqual(zeta.eventos, 3)
        XCTAssertEqual(zeta.lugar, "Puebla")
    }

    func testElRecintoNuevoMandaLoQueExigeElServidor() {
        var b = RecintoBorrador()
        XCTAssertFalse(b.valido)
        b.nombre = "  Foro Sur  "
        b.direccion = " Av. 5 de Mayo 10 "
        b.ciudad = "Puebla"
        XCTAssertFalse(b.valido, "falta el estado")
        b.estado = "Puebla"
        XCTAssertTrue(b.valido)
        let j = b.json()
        XCTAssertEqual(j["name"] as? String, "Foro Sur")
        XCTAssertEqual(j["address"] as? String, "Av. 5 de Mayo 10")
        XCTAssertEqual(j["city"] as? String, "Puebla")
        XCTAssertEqual(j["state"] as? String, "Puebla")
        XCTAssertEqual(j["totalCapacity"] as? Int, 0, "sin aforo escrito se manda 0")
        b.aforo = "1,200"
        XCTAssertEqual(b.json()["totalCapacity"] as? Int, 1200)
        b.aforo = "999999999"
        XCTAssertFalse(b.valido, "un aforo imposible no se manda")
    }

    func testElResumenDelMapaDaLaSiluetaDeLaMiniatura() throws {
        let json = #"""
        {"venue":{"id":"v1"},"layout":{"id":"l1","summary":{"version":3,
          "stage":{"x":100,"y":10,"width":200,"depth":30},
          "sections":[
           {"id":"a","name":"Platea","color":"#d4af37","capacity":120,"box":{"minX":50,"minY":100,"maxX":350,"maxY":200},"shape":null},
           {"id":"b","name":"Palco","color":"#5b8def","capacity":30,"box":null,"shape":{"points":[[0,0],[50,0],[50,40],[0,40]]}},
           {"id":"c","name":"Sin forma","color":"#fff","capacity":5,"box":null,"shape":null}]}}}
        """#
        let r = try XCTUnwrap(ResumenMapa.desde(Data(json.utf8)))
        XCTAssertEqual(r.zonas.count, 2, "la zona sin caja ni contorno se omite")
        XCTAssertEqual(r.zonas[0].contorno.count, 4)
        XCTAssertEqual(r.zonas[0].lugares, 120)
        XCTAssertEqual(r.zonas[1].contorno.first ?? [], [0, 0])
        XCTAssertEqual(r.escenario?.ancho, 200)
        XCTAssertNil(ResumenMapa.desde(Data(#"{"layout":{"id":"l1"}}"#.utf8)), "un servidor viejo no trae resumen")
        let imagen = MiniaturasMapa.dibujar(r)
        XCTAssertEqual(imagen.size.width, 240)
    }

    func testLaRespuestaCortaDelGuardadoConservaElMapaEnviado() throws {
        let doc = try XCTUnwrap(MapaDoc(json: ["version": 3, "sections": [
            ["id": "s1", "name": "Platea", "color": "#d4af37", "seats": [] as [Any], "capacity": 40],
        ]]))
        let corta = #"{"venue":{"id":"v1"},"layout":{"id":"l9","version":4,"publishStatus":"DRAFT","updatedAt":"2026-12-20T10:00:00.000Z","summary":{"sections":[]}}}"#
        let capa = try CapaMapa.desde(Data(corta.utf8), recintoId: "v1", respaldo: doc)
        XCTAssertEqual(capa.layoutId, "l9")
        XCTAssertEqual(capa.version, 4)
        XCTAssertEqual(capa.doc?.secciones.count, 1, "la respuesta no trae el mapa: queda el que se mandó")
        let sin = try CapaMapa.desde(Data(corta.utf8), recintoId: "v1")
        XCTAssertNil(sin.doc)
    }

    func testLosLimitesDelAforo() {
        XCTAssertFalse(LimitesRecinto.capacidadValida(19))
        XCTAssertTrue(LimitesRecinto.capacidadValida(20))
        XCTAssertTrue(LimitesRecinto.capacidadValida(120_000))
        XCTAssertFalse(LimitesRecinto.capacidadValida(120_001))
        XCTAssertEqual(PlantillaRecinto.allCases.count, 4)
        for p in PlantillaRecinto.allCases { XCTAssertTrue(LimitesRecinto.capacidadValida(p.capacidadSugerida)) }
    }
}

final class RecintosPlanoYColorTests: XCTestCase {
    func testElColorDeUnaZonaSeLeeDelHex() throws {
        let c = try XCTUnwrap(ColorZona.componentes("#d4af37"))
        XCTAssertEqual(c.r, 212.0 / 255, accuracy: 0.001)
        XCTAssertEqual(c.g, 175.0 / 255, accuracy: 0.001)
        XCTAssertEqual(c.b, 55.0 / 255, accuracy: 0.001)
        XCTAssertNotNil(ColorZona.componentes("#fff"))
        XCTAssertNil(ColorZona.componentes("rojo"))
        XCTAssertTrue(ColorZona.esClaro("#ffffff"))
        XCTAssertFalse(ColorZona.esClaro("#112233"))
        XCTAssertEqual(ColorZona.paleta.count, 12)
        for hex in ColorZona.paleta { XCTAssertTrue(MotorMapa.esColorHex(hex)) }
    }

    func testUnaFotoGrandeSeReduceAlLimiteDelServidor() throws {
        let formato = UIGraphicsImageRendererFormat.default()
        formato.scale = 1
        let imagen = UIGraphicsImageRenderer(size: CGSize(width: 4000, height: 3000), format: formato).image { (c: UIGraphicsImageRendererContext) in
            UIColor.white.setFill()
            c.fill(CGRect(x: 0, y: 0, width: 4000, height: 3000))
            UIColor.darkGray.setStroke()
            for i in stride(from: 0, to: 4000, by: 40) {
                c.cgContext.move(to: CGPoint(x: i, y: 0))
                c.cgContext.addLine(to: CGPoint(x: 4000 - i, y: 3000))
            }
            c.cgContext.strokePath()
        }
        let plano = try PreparadorPlano.desdeImagen(imagen, nombre: "plano.jpg")
        XCTAssertTrue(plano.archivo.hasPrefix("data:image/jpeg;base64,"))
        XCTAssertLessThanOrEqual(plano.archivo.count, LimitesRecinto.maxBase64 + 100)
        XCTAssertFalse(plano.esPDF)
    }

    func testElLargoBase64() {
        XCTAssertEqual(PreparadorPlano.largoBase64(3), 4)
        XCTAssertEqual(PreparadorPlano.largoBase64(4), 8)
        XCTAssertEqual(PreparadorPlano.largoBase64(0), 0)
    }

    func testTocarUnaZonaDelMapaLaElige() throws {
        let doc = try cargarMapa()
        let p = PreparadoMapa(doc: doc)
        XCTAssertEqual(p.zonas.count, 3)
        // Dentro de la platea (x 100…232, y 120…228).
        XCTAssertEqual(p.zona(en: CGPoint(x: 150, y: 160), holgura: 0)?.id, "s-platea")
        // Dentro del general de pie (400…560 × 100…260).
        XCTAssertEqual(p.zona(en: CGPoint(x: 480, y: 180), holgura: 0)?.id, "s-gral")
        // Lejos de todo no elige nada.
        XCTAssertNil(p.zona(en: CGPoint(x: 2000, y: 2000), holgura: 10))
        XCTAssertNotNil(p.escenario)
    }
}

// Quién entra a Recintos: ADMIN, SUPER_ADMIN y VENUE_MANAGER, igual que la fila del Admin y que Android. El promotor no.
final class RecintosPermisosTests: XCTestCase {

    func testSoloAdminSuperAdminYGerenteDeRecintoEntran() {
        XCTAssertTrue(PermisosRecintos.puedeVer(rol: "ADMIN"))
        XCTAssertTrue(PermisosRecintos.puedeVer(rol: "SUPER_ADMIN"))
        XCTAssertTrue(PermisosRecintos.puedeVer(rol: "VENUE_MANAGER"))
    }

    func testElPromotorYLosDemasRolesNoEntran() {
        XCTAssertFalse(PermisosRecintos.puedeVer(rol: "PROMOTER"))
        XCTAssertFalse(PermisosRecintos.puedeVer(rol: "FINANCE"))
        XCTAssertFalse(PermisosRecintos.puedeVer(rol: "CUSTOMER"))
        XCTAssertFalse(PermisosRecintos.puedeVer(rol: nil))
    }

    func testQuienEntraTambienPuedeUsarLaIA() {
        for rol in ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"] {
            XCTAssertEqual(PermisosRecintos.puedeVer(rol: rol), PermisosRecintos.puedeUsarIA(rol: rol), rol)
        }
        XCTAssertFalse(PermisosRecintos.puedeUsarIA(rol: "PROMOTER"))
    }
}
