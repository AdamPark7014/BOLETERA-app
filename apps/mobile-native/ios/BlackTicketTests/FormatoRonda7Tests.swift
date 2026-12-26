import XCTest
@testable import BlackTicket

// La misma hora se escribe igual en todas las pantallas: 24 horas con dos cifras, sin segundos.
final class FormatoR7HoraTests: XCTestCase {

    func testLaTardeYLaMananaVanEn24Horas() {
        // 21:41 UTC = 15:41 en la Ciudad de México; 15:30 UTC = 9:30; 06:05 UTC = 0:05.
        XCTAssertEqual(Formato.hora(iso: "2026-12-13T21:41:00.000Z"), "15:41")
        XCTAssertEqual(Formato.hora(iso: "2026-12-13T15:30:00.000Z"), "09:30")
        XCTAssertEqual(Formato.hora(iso: "2026-12-13T06:05:00.000Z"), "00:05")
    }

    func testLaFechaConHoraUsaElMismoFormato() {
        let texto = Formato.fechaHora("2026-12-13T21:41:00.000Z")
        XCTAssertTrue(texto.hasSuffix(" · 15:41"), texto)
    }
}
