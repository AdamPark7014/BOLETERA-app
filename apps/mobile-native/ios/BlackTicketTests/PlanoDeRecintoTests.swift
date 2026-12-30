import XCTest
@testable import BlackTicket

final class PlanoDeRecintoTests: XCTestCase {
    private func seccion(_ nombre: String, x: Int, rango: Int?, butacas: Int = 0) -> [String: Any] {
        var s: [String: Any] = [
            "id": nombre, "slug": nombre, "name": nombre, "capacity": 40,
            "shape": ["points": [[x, 50], [x + 100, 50], [x + 100, 150], [x, 150]]],
        ]
        if let rango { s["priceRank"] = rango }
        s["seats"] = (0..<butacas).map { (i: Int) -> [String: Any] in
            ["id": "\(nombre)-\(i)", "x": x + 10 * i, "y": 60, "row": "A", "label": "\(i + 1)"]
        }
        return s
    }

    private func mapa(_ secciones: [[String: Any]]) -> [String: Any] {
        ["sections": secciones, "venue": ["stage": ["x": 100, "y": 0, "width": 100, "depth": 30]]]
    }

    func testLasSeccionesYLosLadosDeUnNivelSonUnaSolaZona() {
        let zona = zonasDeRecinto(["Luneta Derecha", "Luneta Central", "Balcón Central", "Platea 103", "Nivel 300 · 301"])
        XCTAssertEqual(zona("Luneta Derecha"), "Luneta")
        XCTAssertEqual(zona("Luneta Central"), "Luneta")
        XCTAssertEqual(zona("Balcón Central"), "Balcón Central")
        XCTAssertEqual(zona("Platea 103"), "Platea")
        XCTAssertEqual(zona("Nivel 300 · 301"), "Nivel 300")
    }

    func testLaLeyendaVaDeLaMasCaraALaMasBarata() throws {
        let p = try XCTUnwrap(PlanoDeRecinto.armar(mapa([
            seccion("Balcón", x: 200, rango: 2), seccion("Platea 101", x: 0, rango: 1), seccion("Platea 102", x: 100, rango: 1),
        ])))
        XCTAssertEqual(p.zonas.map { (z: ZonaDelPlano) -> String in z.nombre }, ["Platea", "Balcón"])
        XCTAssertEqual(p.tonos, [1, 0, 0])
        XCTAssertEqual(p.zonas.map { (z: ZonaDelPlano) -> Int in z.tono }, [0, 1])
    }

    func testLasZonasDePieSeDibujanAunqueElPlanoTraigaButacas() throws {
        let p = try XCTUnwrap(PlanoDeRecinto.armar(mapa([seccion("Pista", x: 0, rango: 1), seccion("Grada", x: 150, rango: 2, butacas: 5)])))
        XCTAssertEqual(p.mapa.lugares.first??.total, 40)
        XCTAssertEqual(p.pasoDeButaca, 10, accuracy: 0.01)
        let dibujo = DibujoDelPlano(p)
        XCTAssertEqual(dibujo.secciones.count, 2)
        XCTAssertTrue(dibujo.secciones.allSatisfy { (s: DibujoDelPlano.Seccion) -> Bool in s.paso > 0 && !s.lugares.isEmpty })
    }

    func testSinMapaNoHayPlano() {
        XCTAssertNil(PlanoDeRecinto.leer(Data("{}".utf8)))
        XCTAssertNil(PlanoDeRecinto.leer(Data()))
    }
}
