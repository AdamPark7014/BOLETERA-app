import XCTest
@testable import BlackTicket

// Pruebas de la ronda 5 del capataz (18-12-2026) para las gráficas «Ventas por día». Lógica pura.

/// ADM-R4-03: la gráfica del detalle del evento lleva fecha y valor por barra.
final class AdminVentasPorDiaRotuladaTests: XCTestCase {

    private func dias(_ cuantos: Int) -> [PromotorDia] {
        (0..<cuantos).map { (i: Int) -> PromotorDia in
            PromotorDia(dia: "2026-12-\(String(format: "%02d", i + 1))", ordenes: 1, boletos: i + 1, ingreso: Double((i + 1) * 1000))
        }
    }

    func testLaGraficaRotuladaLlevaLosUltimosSieteDias() {
        let puntos = AdminVentasPorDia.puntos(dias(12), maximo: AdminVentasPorDia.maximoRotulado)
        XCTAssertEqual(puntos.count, 7)
        XCTAssertEqual(puntos.last?.valor, 12_000, "el último es el día más nuevo")
        XCTAssertEqual(puntos.first?.valor, 6_000)
        XCTAssertTrue(puntos.last?.esUltimo == true)
        XCTAssertTrue(puntos.allSatisfy { (p: AdminPuntoGrafica) -> Bool in !p.etiqueta.isEmpty }, "cada barra trae su fecha")
    }

    func testElOrdenDeLaGraficaEsCronologico() {
        let puntos = AdminVentasPorDia.puntos(dias(5), maximo: AdminVentasPorDia.maximoRotulado)
        XCTAssertEqual(puntos.map { (p: AdminPuntoGrafica) -> Double in p.valor }, [1000, 2000, 3000, 4000, 5000])
    }

    func testElValorEncimaDeLaBarraEsCortoDesdeCienMil() {
        XCTAssertTrue(AdminVentasPorDia.valorCorto(4_000).contains("4,000"))
        XCTAssertEqual(AdminVentasPorDia.valorCorto(250_000), "$250 mil")
        XCTAssertEqual(AdminVentasPorDia.valorCorto(99_999).contains("mil"), false)
    }
}

/// PR4-02: el eje del promotor marca días, no horas, y no se aprieta con muchos días.
final class PromotorEjeDeDiasTests: XCTestCase {

    func testHastaOchoBarrasLlevanFechaCadaUna() {
        for n in 1...8 { XCTAssertEqual(PromotorEtiquetasGrafica.cadaCuantosDias(puntos: n), 1, "\(n) barras") }
    }

    func testConMuchosDiasUnaFechaDeCadaTantas() {
        XCTAssertEqual(PromotorEtiquetasGrafica.cadaCuantosDias(puntos: 9), 2)
        XCTAssertEqual(PromotorEtiquetasGrafica.cadaCuantosDias(puntos: 30), 4)
        XCTAssertGreaterThanOrEqual(PromotorEtiquetasGrafica.cadaCuantosDias(puntos: 0), 1)
    }
}
