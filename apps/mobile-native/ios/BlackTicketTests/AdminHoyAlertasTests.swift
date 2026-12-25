import XCTest
@testable import BlackTicket

// Hoy (Administración): una zona sin boletos es «Agotado», no «Inventario bajo», y «Todo al corriente» no se dice con alertas arriba
// (capturas iPhone, ronda 1). La API manda el mismo título con 0 y con 3 restantes (`metrics.service.ts`); aquí se dice bien.

final class AdminHoyAlertasTests: XCTestCase {

    private func alertas(_ json: String) throws -> [AdminAlerta] {
        let datos = Data(json.utf8)
        return try JSONDecoder().decode(AdminAlertas.self, from: datos).alertas
    }

    func testUnaZonaSinBoletosSeDiceAgotada() throws {
        let lista = try alertas("""
        {"alerts":[{"id":"inv-1","domain":"inventory","severity":"critical","title":"Inventario bajo — General",
        "explanation":"Quedan 0 de 40 en Función de hoy.","metricValue":0,"threshold":4}]}
        """)
        XCTAssertEqual(lista.first?.titulo, "Agotado — General")
        XCTAssertEqual(lista.first?.explicacion, "Se agotó: 0 de 40 en Función de hoy.")
    }

    func testConBoletosTodaviaEsInventarioBajo() throws {
        let lista = try alertas("""
        {"alerts":[{"id":"inv-2","domain":"inventory","severity":"warning","title":"Inventario bajo — VIP",
        "explanation":"Quedan 3 de 50 en Gala.","metricValue":3}]}
        """)
        XCTAssertEqual(lista.first?.titulo, "Inventario bajo — VIP")
        XCTAssertEqual(lista.first?.explicacion, "Quedan 3 de 50 en Gala.")
    }

    func testSinLaCifraNoSeAsumeNada() throws {
        let lista = try alertas("""
        {"alerts":[{"id":"inv-3","domain":"inventory","severity":"warning","title":"Inventario bajo — Platea",
        "explanation":"Quedan 0 de 10 en Gala."}]}
        """)
        XCTAssertEqual(lista.first?.titulo, "Inventario bajo — Platea")
    }

    func testElCobroRepetidoSeVeComoPorDevolverYSabeQueOrdenAbrir() throws {
        let lista = try alertas("""
        {"alerts":[{"id":"cobro-duplicado:o1:ch_2","domain":"orders","severity":"critical","title":"Posible cobro doble",
        "explanation":"La orden BT-ABC123 recibió un segundo aviso de cobro.","entityType":"order","entityId":"o1",
        "entityLabel":"BT-ABC123"},
        {"id":"x","domain":"orders","severity":"warning","title":"Otra","entityType":"order","entityId":"o2",
        "entityLabel":"BT-XYZ999"}]}
        """)
        XCTAssertEqual(lista.first?.titulo, "Cobro repetido por devolver")
        XCTAssertEqual(lista.first?.explicacion, "La orden BT-ABC123 recibió un segundo aviso de cobro.")
        XCTAssertEqual(
            lista.first.flatMap { AdminHoyCalculo.cobroRepetido(de: $0) },
            AdminCobroRepetido(ordenId: "o1", folio: "BT-ABC123"))
        XCTAssertNil(lista.last.flatMap { AdminHoyCalculo.cobroRepetido(de: $0) })
    }

    func testOtrasAlertasNoSeTocan() throws {
        XCTAssertFalse(AdminAlertaTextos.estaAgotada(dominio: "events", titulo: "Inventario bajo — X", restante: 0))
        XCTAssertFalse(AdminAlertaTextos.estaAgotada(dominio: "inventory", titulo: "Ritmo de venta bajo — X", restante: 0))
        XCTAssertEqual(AdminAlertaTextos.tituloDeAgotada("Otra cosa"), "Otra cosa")
    }

    func testTodoAlCorrienteSoloSinAlertas() {
        XCTAssertEqual(AdminHoyV2Vista.textoSinPendientes(hayAlertas: false), "Todo al corriente")
        XCTAssertEqual(AdminHoyV2Vista.textoSinPendientes(hayAlertas: true), "Sin órdenes por atender")
    }
}

final class AdminHoyGraficaAltoTests: XCTestCase {
    func testConUnaODosLecturasLaLineaOcupaPoco() {
        XCTAssertEqual(AdminHoyV2Vista.altoDeLaGrafica(puntosDeHoy: 0), 72)
        XCTAssertEqual(AdminHoyV2Vista.altoDeLaGrafica(puntosDeHoy: 1), 72)
        XCTAssertEqual(AdminHoyV2Vista.altoDeLaGrafica(puntosDeHoy: 2), 72)
    }

    func testConMasLecturasCreceParaPoderLeerse() {
        XCTAssertEqual(AdminHoyV2Vista.altoDeLaGrafica(puntosDeHoy: 3), 140)
        XCTAssertEqual(AdminHoyV2Vista.altoDeLaGrafica(puntosDeHoy: 20), 140)
    }
}
