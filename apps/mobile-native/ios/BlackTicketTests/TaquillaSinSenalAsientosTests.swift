import XCTest
@testable import BlackTicket

// Taquilla sin señal con asiento exacto (paridad con Android): el asiento exacto necesita señal, nunca entra a la cola, y cuando el
// cobro se pierde en el camino el aviso dice qué pasó y qué hacer, sin prometer un boleto que el servidor no confirmó.

final class TaquillaSinSenalAsientosTests: XCTestCase {

    func testSinSenalConAsientosDiceQueElAsientoExactoNoSeGuarda() {
        let t = TaquillaAsientos.avisoDeCobroIncierto(sinSenal: true, conAsientos: true)
        XCTAssertTrue(t.contains("asiento exacto"), t)
        XCTAssertTrue(t.contains("no se guarda"), t)
        XCTAssertTrue(t.contains("No sabemos si llegó el cobro"), t)
        XCTAssertTrue(t.contains("no se cobra doble"), t)
    }

    func testSinSenalSinAsientosNoHablaDeAsientos() {
        let t = TaquillaAsientos.avisoDeCobroIncierto(sinSenal: true, conAsientos: false)
        XCTAssertEqual(t, "Sin señal. No sabemos si llegó el cobro: toca «Cobrar» otra vez, no se cobra doble.")
    }

    func testUnFalloDelServidorNoDiceQueNoHayaSenal() {
        let t = TaquillaAsientos.avisoDeCobroIncierto(sinSenal: false, conAsientos: true)
        XCTAssertTrue(t.hasPrefix("El servidor no contestó bien."), t)
        XCTAssertFalse(t.contains("Sin señal"), t)
        XCTAssertFalse(t.contains("asiento exacto"), t)
    }

    func testLosTresAvisosSonDistintos() {
        let a = TaquillaAsientos.avisoDeCobroIncierto(sinSenal: true, conAsientos: true)
        let b = TaquillaAsientos.avisoDeCobroIncierto(sinSenal: true, conAsientos: false)
        let c = TaquillaAsientos.avisoDeCobroIncierto(sinSenal: false, conAsientos: false)
        XCTAssertEqual(Set([a, b, c]).count, 3)
    }
}
