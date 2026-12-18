import XCTest
@testable import BlackTicket

// Pruebas de la ronda 5 del capataz (18-12-2026) para el promotor. Lógica pura: no dibujan nada.

// MARK: PR4-01 · «han entrado» y «adentro ahora» salen de la misma cuenta que Puerta → En vivo

final class PromotorConteoPuertaTests: XCTestCase {

    private func totales(vendidos: Int = 12, entraron: Int = 4) -> PromotorTotales {
        PromotorTotales(capacidad: 60, vendidos: vendidos, adentro: entraron)
    }

    /// La captura: 4 entraron, 1 salió. El anillo dice 4 «han entrado» y «Adentro ahora» dice 3, nunca «4 dentro».
    func testEntraron4YSalio1DejaAdentro3() {
        let c = PromotorConteoPuerta.desde(
            totales: totales(),
            puerta: [PromotorDiaPuerta(dia: "2026-12-18", entradas: 4, salidas: 1)]
        )
        XCTAssertEqual(c.entraron, 4)
        XCTAssertEqual(c.salieron, 1)
        XCTAssertEqual(c.adentro, 3)
        XCTAssertTrue(c.conSalidas)
    }

    /// Una sola fuente: la misma cuenta que usa Puerta → En vivo (`ReglasPuerta.dentroCoherente`).
    func testAdentroEsLaMismaCuentaQuePuertaEnVivo() {
        for (entraron, salieron) in [(4, 1), (10, 10), (3, 5), (0, 0), (120, 7)] {
            let c = PromotorConteoPuerta(entraron: entraron, salieron: salieron, vendidos: 200, conSalidas: true)
            XCTAssertEqual(
                c.adentro,
                ReglasPuerta.dentroCoherente(entraron: entraron, salieron: salieron),
                "entraron \(entraron), salieron \(salieron)"
            )
        }
    }

    func testAdentroNuncaBajaDeCero() {
        let c = PromotorConteoPuerta(entraron: 2, salieron: 5, vendidos: 10, conSalidas: true)
        XCTAssertEqual(c.adentro, 0)
    }

    /// Un evento de varias fechas suma las salidas de todos los días con lecturas.
    func testSumaLasSalidasDeTodosLosDias() {
        let c = PromotorConteoPuerta.desde(
            totales: totales(vendidos: 100, entraron: 40),
            puerta: [
                PromotorDiaPuerta(dia: "2026-12-18", entradas: 25, salidas: 5),
                PromotorDiaPuerta(dia: "2026-12-19", entradas: 15, salidas: 2),
            ]
        )
        XCTAssertEqual(c.entraron, 40)
        XCTAssertEqual(c.salieron, 7)
        XCTAssertEqual(c.adentro, 33)
    }

    /// Sin lecturas por día no se sabe cuántos salieron: no se inventa un «Adentro ahora».
    func testSinLecturasPorDiaNoHayDatoDeSalidas() {
        let c = PromotorConteoPuerta.desde(totales: totales(), puerta: [])
        XCTAssertFalse(c.conSalidas)
        XCTAssertEqual(c.salieron, 0)
    }

    func testElAnilloSeRotulaComoPuertaYNoDiceDentro() {
        XCTAssertEqual(PromotorEntradasTexto.rotuloDelAnillo, "han entrado")
        let c = PromotorConteoPuerta(entraron: 4, salieron: 1, vendidos: 12, conSalidas: true)
        let voz = PromotorEntradasTexto.descripcionDelAnillo(c)
        XCTAssertTrue(voz.hasPrefix("4 han entrado"), voz)
        XCTAssertFalse(voz.contains("dentro"), voz)
    }

    func testElPorcentajeDelAnilloEsDeLosQueEntraron() {
        let c = PromotorConteoPuerta(entraron: 4, salieron: 1, vendidos: 12, conSalidas: true)
        XCTAssertEqual(c.porcentajeEntraron, 33)
        XCTAssertEqual(c.fraccionEntraron, 4.0 / 12.0, accuracy: 0.0001)
    }
}

// MARK: PR4-03 · selector de evento compacto con letra grande

final class PromotorSelectorLineasTests: XCTestCase {

    func testConLetraGrandeElSelectorOcupaMuchoMenosRenglones() {
        let grande = PromotorSelectorLineas.limites(letraGrande: true)
        let normal = PromotorSelectorLineas.limites(letraGrande: false)
        XCTAssertLessThanOrEqual(grande.total, 4)
        XCTAssertLessThan(grande.total, 12, "antes con letra grande podía llegar a 12 renglones (2 + 3 + 4 + 3)")
        XCTAssertEqual(grande.lugar, 0, "el lugar se va del selector con letra grande")
        XCTAssertGreaterThanOrEqual(grande.titulo, 2, "el título nunca se corta a un renglón: es lo que identifica al evento")
        XCTAssertEqual(normal, PromotorSelectorLineas.Limites(encabezado: 1, titulo: 2, fecha: 2, lugar: 1), "con letra normal no cambia nada")
    }
}
