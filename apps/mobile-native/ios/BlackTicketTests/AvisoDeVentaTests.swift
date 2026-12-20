import XCTest
@testable import BlackTicket

/// «Avísame cuando abra la venta» (`me/sale-alerts`): leer la lista, leer lo que responde el POST y los textos del botón.
final class AvisoDeVentaTests: XCTestCase {

    func testLaListaDaLosEventosConAviso() {
        let json = """
        {"items":[
          {"eventId":"e1","createdAt":"2026-12-01T10:00:00.000Z","notifiedAt":null,"saleOpen":false,"event":{"id":"e1","slug":"a","title":"A"}},
          {"eventId":"e2","saleOpen":true},
          {"eventId":""},
          {"sinId":true},
          7
        ]}
        """
        XCTAssertEqual(ReglasDeAvisoDeVenta.ids(Data(json.utf8)), ["e1", "e2"])
    }

    func testUnaListaRaraEsUnaListaVacia() {
        XCTAssertTrue(ReglasDeAvisoDeVenta.ids(Data("no es json".utf8)).isEmpty)
        XCTAssertTrue(ReglasDeAvisoDeVenta.ids(Data("[]".utf8)).isEmpty)
        XCTAssertTrue(ReglasDeAvisoDeVenta.ids(Data("{\"items\":\"x\"}".utf8)).isEmpty)
    }

    func testPedirElAvisoLoDejaActivoSiLaVentaAunNoAbre() {
        let r = ReglasDeAvisoDeVenta.respuesta(Data("{\"ok\":true,\"eventId\":\"e1\",\"alert\":true,\"saleOpen\":false,\"salesStartAt\":\"2027-01-01T18:00:00.000Z\"}".utf8))
        XCTAssertEqual(r, RespuestaDeAvisoDeVenta(activo: true, ventaAbierta: false))
    }

    func testSiLaVentaYaAbrioNoQuedaAvisoYSeDice() {
        let r = ReglasDeAvisoDeVenta.respuesta(Data("{\"ok\":true,\"eventId\":\"e1\",\"alert\":false,\"saleOpen\":true}".utf8))
        XCTAssertEqual(r, RespuestaDeAvisoDeVenta(activo: false, ventaAbierta: true))
    }

    func testUnaRespuestaIlegibleCuentaComoAvisoPuesto() {
        XCTAssertEqual(ReglasDeAvisoDeVenta.respuesta(Data("???".utf8)), RespuestaDeAvisoDeVenta(activo: true, ventaAbierta: false))
    }

    func testLosTextosDelBotonCambianConElEstado() {
        XCTAssertEqual(ReglasDeAvisoDeVenta.titulo(activo: false), "Avísame cuando abra la venta")
        XCTAssertEqual(ReglasDeAvisoDeVenta.titulo(activo: true), "Te avisaremos")
        XCTAssertTrue(ReglasDeAvisoDeVenta.detalle(activo: true).contains("quitar"))
    }

    @MainActor
    func testElModeloEmpiezaSinSaberYSinTrabajar() {
        let m = AvisoDeVentaModelo()
        XCTAssertEqual(m.fase, .desconocido)
        XCTAssertFalse(m.activo)
        XCTAssertFalse(m.trabajando)
        XCTAssertNil(m.mensaje)
    }
}
