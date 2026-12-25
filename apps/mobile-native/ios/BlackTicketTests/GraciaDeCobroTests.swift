import XCTest

@testable import BlackTicket

/// El tiempo de gracia de «Confirmar cobro», sin pantalla ni aparato.
final class GraciaDeCobroTests: XCTestCase {

    private let abierto: TimeInterval = 100

    private func acepta(_ despues: TimeInterval) -> Bool {
        return GraciaDeCobro.aceptaElToque(abiertoEn: abierto, ahora: abierto + despues)
    }

    func testElSegundoToqueDeUnDobleToqueNoConfirma() {
        XCTAssertFalse(acepta(0))
        XCTAssertFalse(acepta(0.12))
        XCTAssertFalse(acepta(0.44))
    }

    func testPasadoElTiempoDeGraciaElToqueSiConfirma() {
        XCTAssertTrue(acepta(0.46))
        XCTAssertTrue(acepta(5))
    }

    func testLaGraciaEsLaMismaQueLaDeLaWeb() {
        XCTAssertEqual(GraciaDeCobro.segundos, 0.45, accuracy: 0.0001)
    }
}
