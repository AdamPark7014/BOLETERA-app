import XCTest

@testable import BlackTicket

/// Compra terminada v4 (maqueta 15): lo que se decide sin pantalla.
final class V4CompraTests: XCTestCase {
    func testElTitularEsQuienPagaYSinNombreSuCorreo() {
        XCTAssertEqual(V4CompraLogica.titular(nombre: "Ana López Pérez", correo: "ana@correo.mx"), "Ana López Pérez")
        XCTAssertEqual(V4CompraLogica.titular(nombre: "  Ana  ", correo: "ana@correo.mx"), "Ana")
        XCTAssertEqual(V4CompraLogica.titular(nombre: "   ", correo: " ana@correo.mx "), "ana@correo.mx")
    }
}
