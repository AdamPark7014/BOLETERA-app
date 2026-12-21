import XCTest
@testable import BlackTicket

// Entregar abre con «Por entregar» (POST willcall/lookup con q vacío, hasta 20 órdenes de las próximas funciones), como la
// taquilla web. Lógica pura: el título de la lista y cuándo una lista que llega tarde todavía vale. No toca la red.

final class TaquillaPorEntregarTests: XCTestCase {

    func testElTituloDiceCuantasOrdenesFaltan() {
        XCTAssertEqual(TaquillaEntregarReglas.textoPorEntregar(1), "Por entregar · 1 orden")
        XCTAssertEqual(TaquillaEntregarReglas.textoPorEntregar(7), "Por entregar · 7 órdenes")
    }

    func testLaConsultaVaciaNoSeMandaConEspacios() {
        let cuerpo: [String: Any] = TaquillaCuerpos.buscar("   ")
        XCTAssertEqual(cuerpo["q"] as? String, "", "el servidor nuevo entiende q vacío; los espacios se recortan")
    }

    func testUnaListaVigenteSoloSiNadiePidioNadaDespuesNiHayAlgoEscrito() {
        XCTAssertTrue(TaquillaEntregarReglas.vigenteLaListaPorEntregar(miSerie: 3, serieActual: 3, hayBusquedaEscrita: false))
    }

    func testUnaListaViejaNuncaPisaUnaBusquedaNueva() {
        XCTAssertFalse(
            TaquillaEntregarReglas.vigenteLaListaPorEntregar(miSerie: 3, serieActual: 4, hayBusquedaEscrita: false),
            "salió después otra petición: manda la nueva")
        XCTAssertFalse(
            TaquillaEntregarReglas.vigenteLaListaPorEntregar(miSerie: 3, serieActual: 3, hayBusquedaEscrita: true),
            "ya hay algo escrito para buscar: la lista de pendientes no se pone encima")
    }
}
