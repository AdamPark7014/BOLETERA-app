import XCTest
@testable import BlackTicket

final class FavoritosDeModulosTests: XCTestCase {
    private let todos = ["clientes", "recintos", "equipo", "cuentas", "pagos"]

    func testSinElegirVanLosPrimeros() {
        XCTAssertEqual(FavoritosDeModulos.elegidos(guardados: nil, disponibles: todos), ["clientes", "recintos", "equipo", "cuentas"])
    }

    func testQuitarTodosNoRegresaLosDeOmision() {
        XCTAssertEqual(FavoritosDeModulos.elegidos(guardados: [], disponibles: todos), [])
    }

    func testLoQueElRolYaNoPuedeAbrirNoSale() {
        XCTAssertEqual(FavoritosDeModulos.elegidos(guardados: ["pagos", "marca", "pagos", "equipo"], disponibles: todos), ["pagos", "equipo"])
    }

    func testAlternarRespetaElTope() {
        let cuatro = ["clientes", "recintos", "equipo", "cuentas"]
        XCTAssertEqual(FavoritosDeModulos.alternar("pagos", en: cuatro), cuatro)
        XCTAssertEqual(FavoritosDeModulos.alternar("equipo", en: cuatro), ["clientes", "recintos", "cuentas"])
        XCTAssertEqual(FavoritosDeModulos.alternar("pagos", en: ["equipo"]), ["equipo", "pagos"])
    }

    func testBuscaSinAcentosNiMayusculas() {
        XCTAssertTrue(FavoritosDeModulos.coincide("Facturación", con: " FACTURACION "))
        XCTAssertTrue(FavoritosDeModulos.coincide("Comisiones e IVA", con: "iva"))
        XCTAssertFalse(FavoritosDeModulos.coincide("Pagos", con: "caja"))
    }
}
