import XCTest

@testable import BlackTicket

/// Tablet y teléfono acostado en el sistema v4 (maquetas 90 a 93): el riel y el reparto de Inicio, que se deciden sin pantalla.
final class V4TabletTests: XCTestCase {

    func testRielMideLoQueDiceElSistema() {
        XCTAssertEqual(V4RielMedidas.ancho(acostado: false), 88)
        XCTAssertEqual(V4RielMedidas.ancho(acostado: true), 72)
        XCTAssertEqual(V4RielMedidas.radio(acostado: false), 32)
        XCTAssertEqual(V4RielMedidas.radio(acostado: true), 26)
        XCTAssertEqual(V4RielMedidas.alturaDeItem(acostado: false), 72)
        XCTAssertEqual(V4RielMedidas.alturaDeItem(acostado: true), 58)
        // El aire de 16 a cada lado de la tarjeta.
        XCTAssertEqual(V4RielMedidas.ocupado(acostado: false), 120)
        XCTAssertEqual(V4RielMedidas.ocupado(acostado: true), 104)
    }

    func testTelefonoAcostadoSeDistingueDeLaTabletPorElAlto() {
        XCTAssertTrue(V4RielMedidas.esTelefonoAcostado(alto: 390))
        XCTAssertTrue(V4RielMedidas.esTelefonoAcostado(alto: 430))
        XCTAssertFalse(V4RielMedidas.esTelefonoAcostado(alto: 820))
        XCTAssertFalse(V4RielMedidas.esTelefonoAcostado(alto: 744))
    }

    func testInicioSeRepartePorElPanel() {
        XCTAssertEqual(V4DisposicionInicio.para(ancho: 390, alto: 844), .telefono)
        XCTAssertEqual(V4DisposicionInicio.para(ancho: 599, alto: 900), .telefono)
        // Tablet vertical (820 × 1180 menos el riel): una sola columna, nunca dos paneles apretados.
        XCTAssertEqual(V4DisposicionInicio.para(ancho: 700, alto: 1180), .tableta)
        // Tablet horizontal (1180 × 820 menos el riel) y teléfono acostado (844 × 390 menos el riel): dos paneles.
        XCTAssertEqual(V4DisposicionInicio.para(ancho: 1060, alto: 820), .dosPaneles(acostado: false))
        XCTAssertEqual(V4DisposicionInicio.para(ancho: 640, alto: 390), .dosPaneles(acostado: true))
        XCTAssertTrue(V4DisposicionInicio.para(ancho: 1060, alto: 820).esDosPaneles)
        XCTAssertFalse(V4DisposicionInicio.para(ancho: 700, alto: 1180).esDosPaneles)
    }

    func testElBoletoDeInicioCreceSegunElPanel() {
        // 396 pt en teléfono vertical; 474 en tablet vertical, 440 en tablet horizontal y 358 en teléfono acostado.
        XCTAssertEqual(396 + V4DisposicionInicio.telefono.altoExtraDelHeroe, 396)
        XCTAssertEqual(396 + V4DisposicionInicio.tableta.altoExtraDelHeroe, 474)
        XCTAssertEqual(396 + V4DisposicionInicio.dosPaneles(acostado: false).altoExtraDelHeroe, 440)
        XCTAssertEqual(396 + V4DisposicionInicio.dosPaneles(acostado: true).altoExtraDelHeroe, 358)
        XCTAssertEqual(V4DisposicionInicio.columnaDeTableta, 704)
    }
}
