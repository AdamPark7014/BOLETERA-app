import XCTest
@testable import BlackTicket

@MainActor
final class MemoriaDePantallasTests: XCTestCase {
    func testAbreConLoUltimoYSeBorraAlSalir() {
        MemoriaDePantallas.borrar()
        let primera: EstadoCarga<[String]> = MemoriaDePantallas.estado("a")
        XCTAssertNil(primera.valor)
        MemoriaDePantallas.guardar("a", ["uno"])
        let segunda: EstadoCarga<[String]> = MemoriaDePantallas.estado("a")
        XCTAssertEqual(segunda.valor, ["uno"])
        // Con otro tipo no truena: simplemente carga de nuevo.
        let otra: EstadoCarga<Int> = MemoriaDePantallas.estado("a")
        XCTAssertNil(otra.valor)
        MemoriaDePantallas.borrar()
        let tercera: EstadoCarga<[String]> = MemoriaDePantallas.estado("a")
        XCTAssertNil(tercera.valor)
    }
}
