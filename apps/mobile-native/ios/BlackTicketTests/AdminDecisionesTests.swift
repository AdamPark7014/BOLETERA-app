import XCTest

@testable import BlackTicket

/// Los mismos casos que `apps/admin/lib/sistema-hoy.test.ts` y `AdminDecisionesTest.kt`.
final class AdminDecisionesTests: XCTestCase {

    private let ahora: Date = Formato.fecha("2026-12-25T18:00:00Z")!

    private func leer<T: Decodable>(_ tipo: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(tipo, from: Data(json.utf8))
    }

    private func orden(
        _ id: String, _ quien: String?, _ monto: Double, _ desde: String, cobrado: Double? = nil, boletos: Int = 1
    ) throws -> AdminOrdenFila {
        let nombre: String = quien.map { (q: String) -> String in "\"\(q)\"" } ?? "null"
        let pagado: String = cobrado.map { (c: Double) -> String in "\"\(c)\"" } ?? "null"
        return try leer(AdminOrdenFila.self, """
        {"id":"\(id)","publicId":"ORD-\(id)","status":"PENDING","channel":"WEB","buyerName":\(nombre),"createdAt":"\(desde)",
         "event":{"id":"e1","title":"Jazz"},"ticketCount":\(boletos),"expectedAmount":"\(monto)","chargedAmount":\(pagado)}
        """)
    }

    private func alerta(
        _ id: String, _ etiqueta: String, dominio: String = "inventory", severidad: String = "warning", entidad: String = "e1"
    ) throws -> AdminAlerta {
        try leer(AdminAlerta.self, """
        {"id":"\(id)","domain":"\(dominio)","severity":"\(severidad)","title":"Inventario bajo — \(etiqueta)",
         "explanation":"Quedan 3 de 40 en \(etiqueta)","entityType":"event","entityId":"\(entidad)","entityLabel":"\(etiqueta)","metricValue":3}
        """)
    }

    func testPrimeroLoCobradoSinBoletoYLosTotalesCuentanLoQueNoCabe() throws {
        let cola = try NegPaginaReembolsos.leer(Data("""
        {"hasMore":false,"data":[
          {"id":"r2","amount":"10","requestedAt":"2026-12-24T00:00:00Z","order":{"id":"o3","buyerName":"Raúl","event":{"title":"Comedia"}}},
          {"id":"r1","amount":"20","requestedAt":"2026-12-20T00:00:00Z","order":{"id":"o2","buyerName":"Lucía"}}]}
        """.utf8))
        var p = AdminPendientesDeDecidir()
        p.porReembolsar = [try orden("o1", "Jorge", 1, "2026-12-25T16:00:00Z", cobrado: 3348, boletos: 2)]
        p.totalPorReembolsar = 3
        p.reembolsos = cola.reembolsos
        p.sinRed = 1
        p.sinConfirmar = [
            try orden("p2", "Karla", 50, "2026-12-25T17:15:00Z"), try orden("p1", "Diego", 100, "2026-12-25T17:00:00Z"),
        ]
        p.totalSinConfirmar = 2
        let lista = AdminDecisiones.armar(
            p, contracargos: 0, alertas: [try alerta("z1", "Balcón"), try alerta("z2", "Luneta", entidad: "e2")])
        XCTAssertEqual(
            lista.filas.map { (f: AdminDecision) -> String in f.clave },
            ["sb-o1", "sb-mas", "re-r1", "re-r2", "sin-red", "pagos", "aviso-Inventario bajo"])
        XCTAssertEqual(lista.total, 9)
        let primera: AdminDecision = lista.filas[0]
        XCTAssertEqual(primera.titulo, "Jorge pagó y no recibió boletos")
        XCTAssertEqual(primera.detalle, "2 boletos de Jazz · comprados en la web")
        XCTAssertEqual(primera.monto, 3348)
        XCTAssertEqual(primera.destino, .orden(id: "o1", folio: "ORD-o1"))
        let pagos: AdminDecision = lista.filas[5]
        XCTAssertEqual(pagos.titulo, "2 pagos sin confirmar")
        XCTAssertEqual(pagos.detalle, "Karla y Diego")
        XCTAssertEqual(pagos.monto, 150)
        XCTAssertEqual(pagos.desde, "2026-12-25T17:00:00Z")
        XCTAssertEqual(lista.filas[6].titulo, "Inventario bajo · 2")
        XCTAssertEqual(lista.filas[6].detalle, "Balcón y Luneta")
    }

    func testUnSoloPagoDiceDeQuienEsYSiFaltanFilasNoInventaLaSuma() throws {
        var uno = AdminPendientesDeDecidir()
        uno.sinConfirmar = [try orden("p", "Diego", 100, "2026-12-25T17:00:00Z")]
        uno.totalSinConfirmar = 1
        let deUno = AdminDecisiones.armar(uno, contracargos: 0, alertas: [])
        XCTAssertEqual(deUno.filas.first?.titulo, "Pago de Diego sin confirmar")
        XCTAssertEqual(deUno.filas.first?.detalle, "Jazz")
        var muchos = AdminPendientesDeDecidir()
        muchos.sinConfirmar = [try orden("p", nil, 100, "2026-12-25T17:00:00Z")]
        muchos.totalSinConfirmar = 9
        let deMuchos = AdminDecisiones.armar(muchos, contracargos: 0, alertas: [])
        XCTAssertEqual(deMuchos.filas.count, 1)
        XCTAssertNil(deMuchos.filas[0].monto)
        XCTAssertEqual(deMuchos.filas[0].detalle, "Comprador sin nombre y 8 más")
        XCTAssertEqual(deMuchos.total, 9)
    }

    func testElRitmoYLosAvisosInformativosNoPidenDecision() throws {
        let lista = AdminDecisiones.armar(
            AdminPendientesDeDecidir(), contracargos: 0,
            alertas: [try alerta("a", "x", dominio: "events"), try alerta("b", "y", severidad: "info")])
        XCTAssertTrue(lista.filas.isEmpty)
        XCTAssertEqual(AdminDecisiones.titulo(lista.total), "Nada espera tu decisión")
    }

    func testUnSoloAvisoAbreSuEventoYElContracargoNoPrometeUnToque() throws {
        let lista = AdminDecisiones.armar(AdminPendientesDeDecidir(), contracargos: 2, alertas: [try alerta("a", "VIP")])
        XCTAssertEqual(lista.filas[0].titulo, "2 contracargos abiertos")
        XCTAssertEqual(lista.filas[0].destino, .ninguno)
        XCTAssertEqual(lista.filas[1].titulo, "Inventario bajo: VIP")
        XCTAssertEqual(lista.filas[1].destino, .evento(id: "e1"))
        XCTAssertEqual(AdminDecisiones.titulo(lista.total), "3 cosas esperan tu decisión")
        XCTAssertEqual(AdminDecisiones.titulo(1), "1 cosa espera tu decisión")
    }

    func testSoloVePendientesQuienPuedeDecidirlos() {
        for rol in ["ADMIN", "SUPER_ADMIN", "FINANCE", "VENUE_MANAGER"] { XCTAssertTrue(AdminDecisiones.tiene(rol), rol) }
        for rol in ["MARKETING", "AUDITOR", "SUPPORT"] { XCTAssertFalse(AdminDecisiones.tiene(rol), rol) }
    }

    func testHaceCuantoYCuandoYaEsViejo() {
        XCTAssertEqual(AdminDecisiones.haceCuanto("2026-12-25T18:00:00Z", ahora: ahora), "ahora")
        XCTAssertEqual(AdminDecisiones.haceCuanto("2026-12-25T17:15:00Z", ahora: ahora), "hace 45 min")
        XCTAssertEqual(AdminDecisiones.haceCuanto("2026-12-25T16:00:00Z", ahora: ahora), "hace 2 h")
        XCTAssertEqual(AdminDecisiones.haceCuanto("2026-12-24T18:00:00Z", ahora: ahora), "hace 1 día")
        XCTAssertEqual(AdminDecisiones.haceCuanto("2026-12-22T18:00:00Z", ahora: ahora), "hace 3 días")
        XCTAssertEqual(AdminDecisiones.haceCuanto(nil, ahora: ahora), "")
        XCTAssertTrue(AdminDecisiones.yaEsViejo("2026-12-23T18:00:00Z", ahora: ahora))
        XCTAssertFalse(AdminDecisiones.yaEsViejo("2026-12-24T18:00:00Z", ahora: ahora))
    }

    func testLaPaginaDeOrdenesTraeElTotalYLoCobrado() throws {
        let p = try leer(AdminOrdenesPagina.self, #"""
        {"total":7,"data":[{"id":"a","chargedAmount":"3348","expectedAmount":"1"},{"id":"b","chargedAmount":null,"expectedAmount":"5"}]}
        """#)
        XCTAssertEqual(p.total, 7)
        XCTAssertEqual(p.filas[0].cobrado, 3348)
        XCTAssertNil(p.filas[1].cobrado)
    }

    func testLaZonaDiceSuEventoEntreParentesis() {
        XCTAssertEqual(AdminDecisiones.zonaConEvento("General — Gala en el Foro"), "General (Gala en el Foro)")
        XCTAssertEqual(AdminDecisiones.zonaConEvento("VIP"), "VIP")
    }

    func testPorDevolverNoSumaMonedasYEnCeroNoSeEnsena() throws {
        let p = try XCTUnwrap(try AdminPorDevolver.leer(Data(#"""
        {"count":3,"amounts":[{"currency":"MXN","amount":3348},{"currency":"USD","amount":50}],"since":"2026-12-23T18:00:00Z"}
        """#.utf8)))
        XCTAssertEqual(p.montos.map { (m: AdminMontoPorMoneda) -> String in m.cifra }, ["$3,348.00", "US$50.00"])
        XCTAssertEqual(p.detalle(ahora: ahora), "3 cobros · el más viejo hace 2 días")
        let uno = try XCTUnwrap(try AdminPorDevolver.leer(Data(#"{"count":1,"amounts":[],"since":null}"#.utf8)))
        XCTAssertEqual(uno.detalle(ahora: ahora), "1 cobro")
        XCTAssertTrue(uno.montos.isEmpty)
        XCTAssertNil(try AdminPorDevolver.leer(Data(#"{"count":0,"amounts":[],"since":null}"#.utf8)))
    }
}
