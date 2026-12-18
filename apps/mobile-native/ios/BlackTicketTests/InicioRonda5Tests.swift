import SwiftUI
import XCTest
@testable import BlackTicket

/// COMP-R3-03: con letra grande el héroe de Inicio no pasa de la mitad de la ventana, para que el precio (que va al pie
/// del cartel) quede a la vista y no bajo la barra de pestañas.
final class HeroeInicioTests: XCTestCase {

    func testConLetraNormalElAltoNoCambia() {
        XCTAssertEqual(HeroeInicio.alto(base: 330, letraGrande: false, ventana: 844), 330)
        XCTAssertEqual(HeroeInicio.alto(base: 330, letraGrande: false, ventana: 300), 330)
    }

    func testConLetraGrandeNoPasaDeLaMitadDeLaVentana() {
        // iPhone vertical, letra al máximo: base 550, ventana 844 → 422.
        XCTAssertEqual(HeroeInicio.alto(base: 550, letraGrande: true, ventana: 844), 422, accuracy: 0.5)
        // iPad vertical: más ventana, el tope sube pero nunca pasa de la base.
        XCTAssertEqual(HeroeInicio.alto(base: 550, letraGrande: true, ventana: 1366), 550, accuracy: 0.5)
    }

    func testNuncaMideMenosDelMinimoNiMasQueLaBase() {
        // Ventana chica (iPhone acostado): se respeta el mínimo, salvo que la base sea menor.
        XCTAssertEqual(HeroeInicio.alto(base: 550, letraGrande: true, ventana: 400), HeroeInicio.minimo)
        XCTAssertEqual(HeroeInicio.alto(base: 300, letraGrande: true, ventana: 400), 300)
        for ventana in stride(from: CGFloat(300), through: 1400, by: 50) {
            let alto: CGFloat = HeroeInicio.alto(base: 480, letraGrande: true, ventana: ventana)
            XCTAssertLessThanOrEqual(alto, 480)
            XCTAssertGreaterThanOrEqual(alto, min(480, HeroeInicio.minimo))
        }
    }

    func testSinMedidaDeVentanaSeQuedaLaBase() {
        XCTAssertEqual(HeroeInicio.alto(base: 500, letraGrande: true, ventana: 0), 500)
    }
}
