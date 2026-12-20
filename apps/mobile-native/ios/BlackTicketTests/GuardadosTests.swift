import XCTest
@testable import BlackTicket

/// Guardados con el corazón (`me/favorites`): leer la lista, la fusión inicial, los cambios hechos sin señal y las etiquetas de la fila.
final class GuardadosReglasTests: XCTestCase {

    private let respuesta = """
    {"items":[
      {"eventId":"e1","savedAt":"2026-12-01T10:00:00.000Z",
       "event":{"id":"e1","slug":"noche-de-jazz","title":"Noche de Jazz","image":"/img/jazz.jpg","startsAt":"2027-01-10T02:00:00.000Z",
                "status":"PUBLISHED","venue":"Teatro Principal","city":"Puebla"}},
      {"eventId":"e2","event":{"id":"e2","title":"Sin slug","status":"CANCELLED"}},
      {"eventId":"e3","event":{"id":"e3"}},
      {"eventId":"e4"}
    ]}
    """

    func testLaListaSeLeeYLoMalFormadoSeOmite() {
        let lista = ReglasDeGuardados.parsear(Data(respuesta.utf8))
        XCTAssertEqual(lista.map { $0.eventId }, ["e1", "e2"], "sin título o sin evento no se puede enseñar")
        XCTAssertEqual(lista[0].slug, "noche-de-jazz")
        XCTAssertEqual(lista[0].recinto, "Teatro Principal")
        XCTAssertEqual(lista[0].ciudad, "Puebla")
        XCTAssertEqual(lista[0].guardadoEn, "2026-12-01T10:00:00.000Z")
        XCTAssertEqual(lista[1].slug, "e2", "sin slug se usa el id")
        XCTAssertTrue(lista[1].cancelado)
        XCTAssertFalse(lista[0].cancelado)
    }

    func testUnaRespuestaRaraEsUnaListaVacia() {
        XCTAssertTrue(ReglasDeGuardados.parsear(Data("no es json".utf8)).isEmpty)
        XCTAssertTrue(ReglasDeGuardados.parsear(Data("[]".utf8)).isEmpty)
        XCTAssertTrue(ReglasDeGuardados.parsear(Data("{\"items\":\"x\"}".utf8)).isEmpty)
    }

    func testLaFusionNoRepiteNiMandaVaciosYRespetaElTope() {
        let cuerpo = ReglasDeGuardados.cuerpoDeFusion(["a", "b", "a", " ", "", "c"])
        XCTAssertEqual(cuerpo["eventIds"] as? [String], ["a", "b", "c"])
        let muchos = (0..<300).map { "e\($0)" }
        let tope = ReglasDeGuardados.cuerpoDeFusion(muchos)["eventIds"] as? [String]
        XCTAssertEqual(tope?.count, 200)
        XCTAssertEqual(tope?.first, "e0")
    }

    func testGuardarYQuitarSinSenalSeCancelan() {
        var p = ReglasDeGuardados.pendientesTras([], eventId: "e1", guardar: true)
        XCTAssertEqual(p, ["+e1"])
        p = ReglasDeGuardados.pendientesTras(p, eventId: "e1", guardar: false)
        XCTAssertEqual(p, [], "guardar y quitar sin señal no manda nada")
        p = ReglasDeGuardados.pendientesTras(p, eventId: "e1", guardar: false)
        XCTAssertEqual(p, ["-e1"])
        p = ReglasDeGuardados.pendientesTras(p, eventId: "e1", guardar: true)
        XCTAssertEqual(p, [])
    }

    func testLosPendientesVanEncimaDeLoQueDiceLaCuenta() {
        let ids = ReglasDeGuardados.idsConPendientes(["a", "b"], ["+c", "-a"])
        XCTAssertEqual(ids, ["b", "c"])
    }

    func testLaEtiquetaDeLaFilaDiceCanceladoOYaPaso() {
        let ahora = Date(timeIntervalSince1970: 1_800_000_000) // 2027-01-15
        func guardado(estado: String?, inicio: String?) -> Guardado {
            Guardado(eventId: "e", slug: "e", titulo: "T", imagen: nil, inicio: inicio, estado: estado, recinto: nil, ciudad: nil, guardadoEn: nil)
        }
        XCTAssertEqual(ReglasDeGuardados.etiquetaDeEstado(guardado(estado: "CANCELLED", inicio: "2099-01-01T00:00:00.000Z"), ahora: ahora), "Cancelado")
        XCTAssertEqual(ReglasDeGuardados.etiquetaDeEstado(guardado(estado: "PUBLISHED", inicio: "2026-12-01T00:00:00.000Z"), ahora: ahora), "Ya pasó")
        XCTAssertNil(ReglasDeGuardados.etiquetaDeEstado(guardado(estado: "PUBLISHED", inicio: "2099-01-01T00:00:00.000Z"), ahora: ahora))
        XCTAssertNil(ReglasDeGuardados.etiquetaDeEstado(guardado(estado: nil, inicio: nil), ahora: ahora))
    }
}

/// El modelo del corazón: lo guardado en el teléfono vuelve al abrir y se va al cerrar sesión.
@MainActor
final class GuardadosModeloTests: XCTestCase {

    private func almacen() -> UserDefaults {
        let nombre = "guardados-pruebas-\(UUID().uuidString)"
        let d = UserDefaults(suiteName: nombre)!
        d.removePersistentDomain(forName: nombre)
        return d
    }

    func testLoGuardadoEnElTelefonoVuelveAlAbrirLaApp() {
        let d = almacen()
        d.set(["e1", "e2"], forKey: AlmacenDeGuardados.llaveIds)
        let modelo = GuardadosModelo(defaults: d)
        XCTAssertTrue(modelo.estaGuardado("e1"))
        XCTAssertTrue(modelo.estaGuardado("e2"))
        XCTAssertFalse(modelo.estaGuardado("e3"))
    }

    func testAlCerrarSesionNoQuedaNadaDeLaCuenta() {
        let d = almacen()
        d.set(["e1"], forKey: AlmacenDeGuardados.llaveIds)
        d.set(["+e2"], forKey: AlmacenDeGuardados.llavePendientes)
        let modelo = GuardadosModelo(defaults: d)
        modelo.olvidar()
        XCTAssertFalse(modelo.estaGuardado("e1"))
        XCTAssertNil(d.stringArray(forKey: AlmacenDeGuardados.llaveIds))
        XCTAssertNil(d.stringArray(forKey: AlmacenDeGuardados.llavePendientes))
    }

    func testLasLlavesDelCorazonSalenDelTelefonoAlEliminarLaCuenta() {
        XCTAssertTrue(LimpiezaLocal.esDeLaPersona(AlmacenDeGuardados.llaveIds, usuarioId: "u1"))
        XCTAssertTrue(LimpiezaLocal.esDeLaPersona(AlmacenDeGuardados.llavePendientes, usuarioId: "u1"))
        XCTAssertTrue(LimpiezaLocal.esDeLaPersona(AlmacenDeGuardados.llaveDeFusion(usuario: "u1"), usuarioId: "u1"))
    }
}
