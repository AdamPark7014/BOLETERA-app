import XCTest
@testable import BlackTicket

final class PaginaLegalTests: XCTestCase {
    private var base: String { Legal.terminos.absoluteString.replacingOccurrences(of: "/terminos", with: "") }

    func testAbreTerminosYPrivacidadDeLaTienda() throws {
        XCTAssertEqual(PaginaLegal.de(try XCTUnwrap(URL(string: base + "/terminos"))), .terminos)
        XCTAssertEqual(PaginaLegal.de(try XCTUnwrap(URL(string: base + "/privacidad/#arco"))), .privacidad)
    }

    func testLoDemasNoSeAbre() throws {
        for texto in [base + "/", base + "/cuenta", base + "/terminos/otra", "https://otro.mx/terminos", "javascript:alert(1)"] {
            XCTAssertNil(PaginaLegal.de(try XCTUnwrap(URL(string: texto))), texto)
        }
    }
}
