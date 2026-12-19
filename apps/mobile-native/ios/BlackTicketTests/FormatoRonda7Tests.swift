import XCTest
@testable import BlackTicket

// PU3-07 (ronda 6 del capataz): la misma hora se escribe igual en todas las pantallas.
final class FormatoR7HoraTests: XCTestCase {

    func testLaHoraDeLaTardeDiceP_M_ConEspacio() {
        // 21:41 UTC = 3:41 de la tarde en la Ciudad de México.
        let texto = Formato.hora(iso: "2026-12-13T21:41:00.000Z")
        XCTAssertTrue(texto.contains("p. m."), texto)
        XCTAssertFalse(texto.contains("p.m."), texto)
    }

    func testLaHoraDeLaMananaDiceA_M_ConEspacio() {
        // 15:30 UTC = 9:30 de la mañana en la Ciudad de México.
        let texto = Formato.hora(iso: "2026-12-13T15:30:00.000Z")
        XCTAssertTrue(texto.contains("a. m."), texto)
        XCTAssertFalse(texto.contains("a.m."), texto)
    }

    func testLaFechaConHoraUsaElMismoFormato() {
        let texto = Formato.fechaHora("2026-12-13T21:41:00.000Z")
        XCTAssertTrue(texto.contains("p. m."), texto)
        XCTAssertFalse(texto.contains("p.m."), texto)
    }
}
