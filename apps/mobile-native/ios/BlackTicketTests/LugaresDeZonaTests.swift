import XCTest
@testable import BlackTicket

/// Las cifras salen de correr el motor de la web (`lugares-zona.ts`) con estas mismas zonas: el plano debe ser el mismo.
/// Gemelo de `LugaresDeZonaTest.kt` de Android.
final class LugaresDeZonaTests: XCTestCase {
    private let foco = FocoDeLugares(x: -1000, y: -400, ancho: 2000, fondo: 800)

    private func rect(_ x0: Double, _ y0: Double, _ x1: Double, _ y1: Double) -> [Double] { [x0, y0, x1, y0, x1, y1, x0, y1] }

    private func revisar(
        _ l: LugaresDeZona, total: Int, paso: Double, tramos: Int, primero: (Double, Double), ultimo: (Double, Double)
    ) throws {
        XCTAssertEqual(l.total, total)
        XCTAssertEqual(l.paso, paso, accuracy: 0.01)
        XCTAssertEqual(l.tramos.count, tramos)
        let a: LugarDibujado = try XCTUnwrap(l.tramos.first?.lugares.first)
        let b: LugarDibujado = try XCTUnwrap(l.tramos.last?.lugares.last)
        XCTAssertEqual(a.x, primero.0, accuracy: 0.1)
        XCTAssertEqual(a.y, primero.1, accuracy: 0.1)
        XCTAssertEqual(b.x, ultimo.0, accuracy: 0.1)
        XCTAssertEqual(b.y, ultimo.1, accuracy: 0.1)
    }

    func testUnaGradaRectaSaleIgualQueEnLaWeb() throws {
        let l = try XCTUnwrap(lugaresDeZona(ZonaConCupo(poligono: rect(-1000, 500, 1000, 850), cupo: 901, grada: true), foco: foco))
        try revisar(l, total: 901, paso: 21.2121, tramos: 44, primero: (-973.788, 515.909), ultimo: (973.788, 834.091))
        XCTAssertNil(l.rotulo)
    }

    func testUnaZonaAUnLadoDeLaPistaAcomodaSusFilasDeEseLado() throws {
        let l = try XCTUnwrap(lugaresDeZona(ZonaConCupo(poligono: rect(1100, -400, 1500, 400), cupo: 300, grada: false), foco: foco))
        try revisar(l, total: 300, paso: 26.6667, tramos: 10, primero: (1120, -386.667), ultimo: (1480, 386.667))
    }

    func testUnAnilloVaEnArcosYSuNombreQuedaDentroDeEl() throws {
        let angulos: [Double] = (0...48).map { (i: Int) -> Double in 0.01 + (Double.pi * 2 - 0.02) * Double(i) / 48 }
        var puntos: [Double] = []
        for a in angulos { puntos += [1130 * cos(a), 1130 * sin(a)] }
        for a in angulos.reversed() { puntos += [800 * cos(a), 800 * sin(a)] }
        let centro = FocoDeLugares(x: -100, y: -100, ancho: 200, fondo: 200)
        let l = try XCTUnwrap(lugaresDeZona(ZonaConCupo(poligono: puntos, cupo: 1361, grada: true), foco: centro))
        try revisar(l, total: 1361, paso: 27.5, tramos: 128, primero: (818.062, 64.812), ultimo: (1108.118, -52.805))
        let rotulo = try XCTUnwrap(l.rotulo)
        XCTAssertEqual(rotulo.x, 7.119, accuracy: 0.1)
        XCTAssertEqual(rotulo.y, -964.974, accuracy: 0.1)
    }

    func testSinCupoOSinContornoNoSeDibujaNada() {
        XCTAssertNil(lugaresDeZona(ZonaConCupo(poligono: rect(0, 0, 10, 10), cupo: 0, grada: false), foco: foco))
        XCTAssertNil(lugaresDeZona(ZonaConCupo(poligono: [0, 0], cupo: 10, grada: false), foco: foco))
        XCTAssertNil(lugaresDeZona(ZonaConCupo(poligono: rect(0, 0, 10, 0), cupo: 10, grada: false), foco: foco))
    }

    func testSoloSeDibujanEnPlanosSinNingunaButaca() throws {
        XCTAssertTrue(MapaDePrueba.mapa().lugares.isEmpty)
        var s: [String: Any] = MapaDePrueba.snapshot()
        let todas: [[String: Any]] = try XCTUnwrap(s["sections"] as? [[String: Any]])
        s["sections"] = todas.filter { (z: [String: Any]) -> Bool in (z["slug"] as? String) == "pista" }
        let m = try XCTUnwrap(parseMapaRecinto(s))
        XCTAssertEqual(m.lugares.count, 1)
        XCTAssertEqual(m.lugares.first??.total, 500)
    }
}
