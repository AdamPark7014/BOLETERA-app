import XCTest
@testable import BlackTicket

// «Asiento anterior» y «Asiento siguiente» de la vista desde tu asiento (sin pantalla).

final class VecinosDeAsientoTests: XCTestCase {

    // Dos filas de la misma sección, los asientos desordenados a propósito: A·1, B·2, A·10, A·2, B·1, A·3.
    private let filas = ["A", "B", "A", "A", "B", "A"]
    private let numeros = ["1", "2", "10", "2", "1", "3"]
    private let palcos = [0, 0, 0, 0, 0, 0]

    private func vecino(_ i: Int, _ paso: Int) -> Int? {
        VecinosDeAsiento.vecino(filas: filas, numeros: numeros, palcos: palcos, desde: i, paso: paso)
    }

    func testElSiguienteEsElDeNumeroMayorEnLaMismaFila() {
        // A·1 (0) → A·2 (3) → A·3 (5) → A·10 (2)
        XCTAssertEqual(vecino(0, 1), 3)
        XCTAssertEqual(vecino(3, 1), 5)
        XCTAssertEqual(vecino(5, 1), 2, "El 10 va después del 3, no antes del 2")
    }

    func testElAnteriorVaAlRevesYNuncaSaltaDeFila() {
        XCTAssertEqual(vecino(2, -1), 5)
        XCTAssertEqual(vecino(3, -1), 0)
        // B·2 (1) ↔ B·1 (4): nunca pasa a la fila A.
        XCTAssertEqual(vecino(1, -1), 4)
        XCTAssertEqual(vecino(4, 1), 1)
    }

    func testEnLaOrillaDeLaFilaNoHayVecino() {
        XCTAssertNil(vecino(0, -1))
        XCTAssertNil(vecino(2, 1))
        XCTAssertNil(vecino(1, 1))
        XCTAssertNil(vecino(4, -1))
    }

    func testPasoCeroOIndiceFueraDeRangoNoRompen() {
        XCTAssertNil(vecino(0, 0))
        XCTAssertNil(vecino(-1, 1))
        XCTAssertNil(vecino(99, 1))
        XCTAssertNil(VecinosDeAsiento.vecino(filas: ["A"], numeros: [], palcos: [], desde: 0, paso: 1))
    }

    func testPalcosDistintosNoSeMezclanAunqueTenganLaMismaFila() {
        let f = ["A", "A", "A", "A"]
        let n = ["1", "2", "1", "2"]
        let p = [1, 1, 2, 2]
        XCTAssertEqual(VecinosDeAsiento.vecino(filas: f, numeros: n, palcos: p, desde: 1, paso: 1), nil)
        XCTAssertEqual(VecinosDeAsiento.vecino(filas: f, numeros: n, palcos: p, desde: 2, paso: 1), 3)
        XCTAssertEqual(VecinosDeAsiento.vecino(filas: f, numeros: n, palcos: p, desde: 0, paso: 1), 1)
    }

    func testNumerosConLetraSeOrdenanEnOrdenNatural() {
        let f = ["Z", "Z", "Z", "Z"]
        let n = ["12B", "2", "12A", "10"]
        let p = [0, 0, 0, 0]
        // 2 < 10 < 12A < 12B
        XCTAssertEqual(VecinosDeAsiento.vecino(filas: f, numeros: n, palcos: p, desde: 1, paso: 1), 3)
        XCTAssertEqual(VecinosDeAsiento.vecino(filas: f, numeros: n, palcos: p, desde: 3, paso: 1), 2)
        XCTAssertEqual(VecinosDeAsiento.vecino(filas: f, numeros: n, palcos: p, desde: 2, paso: 1), 0)
        XCTAssertNil(VecinosDeAsiento.vecino(filas: f, numeros: n, palcos: p, desde: 0, paso: 1))
    }

    func testPalcosMasCortosQueLasFilasSeTomanComoSinPalco() {
        XCTAssertEqual(VecinosDeAsiento.vecino(filas: ["A", "A"], numeros: ["1", "2"], palcos: [], desde: 0, paso: 1), 1)
    }
}
