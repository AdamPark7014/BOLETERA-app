import XCTest
@testable import BlackTicket

/// Lectura de las carteras (`orders/:id/wallet` y `orders/mine/wallet`) y de cada boleto.
final class WalletTests: XCTestCase {

    private let orden = """
    {"publicId":"BLT-ORDEN","rotationSeconds":15,
     "event":{"id":"ev1","title":"Gran concierto","startsAt":"2026-12-12T21:00:00.000Z","venue":{"name":"Auditorio"}},
     "tickets":[
       {"id":"t1","code":"BLT-1","section":"Platea","row":"B","seatNumber":"12","status":"SOLD","signingKey":"abcd","buyerType":"Niño"},
       {"id":"t2","code":"BLT-2"},
       {"id":"t3","code":"BLT-3","status":"USED","signingKey":"ef01","buyerType":"  "}
     ]}
    """

    func testLaOrdenTraeSusBoletosYSaltaLosDanados() throws {
        let w = try WalletParser.orden(Data(orden.utf8))
        XCTAssertEqual(w.publicId, "BLT-ORDEN")
        XCTAssertEqual(w.rotationSeconds, 15)
        XCTAssertEqual(w.event.title, "Gran concierto")
        XCTAssertEqual(w.event.venue, "Auditorio")
        // t2 no trae clave de firma: no sirve para abrir la puerta y se salta sin tumbar a los demás.
        XCTAssertEqual(w.tickets.map(\.id), ["t1", "t3"])
        XCTAssertFalse(w.esDeLaCuenta)
    }

    func testCadaBoletoSabeDeQueOrdenEs() throws {
        let w = try WalletParser.orden(Data(orden.utf8))
        XCTAssertEqual(Set(w.tickets.compactMap(\.orderPublicId)), ["BLT-ORDEN"])
    }

    func testElTipoDeCompradorNoCambiaLaUbicacion() throws {
        let w = try WalletParser.orden(Data(orden.utf8))
        let nino = try XCTUnwrap(w.tickets.first)
        XCTAssertEqual(nino.buyerType, "Niño")
        XCTAssertEqual(nino.ubicacion, "Platea · Fila B · Asiento 12")
        // Un tipo en blanco es boleto general.
        XCTAssertNil(w.tickets[1].buyerType)
    }

    func testBoletoSinUbicacionEsAdmisionGeneral() throws {
        let json = #"{"id":"t","code":"C","signingKey":"aa"}"#
        let t = try JSONDecoder().decode(WalletTicket.self, from: Data(json.utf8))
        XCTAssertEqual(t.ubicacion, "Admisión general")
        XCTAssertEqual(t.status, "SOLD")
        XCTAssertTrue(t.esUtilizable)
    }

    func testSoloUnBoletoVendidoAbreLaPuerta() throws {
        let w = try WalletParser.orden(Data(orden.utf8))
        XCTAssertTrue(w.tickets[0].esUtilizable)
        XCTAssertFalse(w.tickets[1].esUtilizable)
        XCTAssertEqual(w.tickets[1].etiquetaEstado, "Ya usado")
    }

    func testEtiquetasDeEstado() throws {
        func boleto(_ estado: String) throws -> WalletTicket {
            try JSONDecoder().decode(
                WalletTicket.self,
                from: Data(#"{"id":"t","code":"C","signingKey":"aa","status":"\#(estado)"}"#.utf8)
            )
        }
        XCTAssertEqual(try boleto("REFUNDED").etiquetaEstado, "Reembolsado")
        XCTAssertEqual(try boleto("cancelled").etiquetaEstado, "Cancelado")
        XCTAssertEqual(try boleto("TRANSFERRED").etiquetaEstado, "Transferido")
        XCTAssertEqual(try boleto("HELD").etiquetaEstado, "Held")
    }

    func testLaCarteraDeLaCuentaAgrupaPorEvento() throws {
        let json = """
        {"rotationSeconds":15,"events":[
          {"event":{"id":"ev1","title":"Uno"},"tickets":[{"id":"t1","code":"C1","signingKey":"aa"}]},
          {"event":{"id":"ev2","title":"Dos","venue":"Teatro"},"tickets":[{"id":"t2","code":"C2","signingKey":"bb"},{"id":"t3"}]}
        ]}
        """
        let carteras = try WalletParser.mias(Data(json.utf8))
        XCTAssertEqual(carteras.map(\.publicId), ["mine:ev1", "mine:ev2"])
        XCTAssertTrue(carteras.allSatisfy(\.esDeLaCuenta))
        XCTAssertEqual(carteras[1].tickets.map(\.id), ["t2"])
        XCTAssertEqual(carteras[1].event.venue, "Teatro")
        XCTAssertNil(carteras[0].tickets[0].orderPublicId)
    }

    func testSinRotacionUsaQuinceSegundos() throws {
        let json = #"{"publicId":"B","event":{"id":"e","title":"T"},"tickets":[]}"#
        let w = try WalletParser.orden(Data(json.utf8))
        XCTAssertEqual(w.rotationSeconds, RotatingTicketCode.rotationSeconds)
        XCTAssertTrue(w.tickets.isEmpty)
    }

    func testUnaRespuestaSinEventoNoSeAcepta() {
        XCTAssertThrowsError(try WalletParser.orden(Data(#"{"publicId":"x"}"#.utf8)))
        XCTAssertThrowsError(try WalletParser.orden(Data("no es json".utf8)))
    }

    func testLaCopiaDelLlaveroSeVuelveAInterpretar() throws {
        let memoria = AlmacenMemoria()
        let cartera = AlmacenCartera(almacen: memoria)
        cartera.guardarOrden("BLT-ORDEN", datos: Data(orden.utf8))
        let guardada = try XCTUnwrap(cartera.leerOrden("BLT-ORDEN"))
        let w = try WalletParser.orden(guardada)
        XCTAssertEqual(w.tickets.first?.signingKey, "abcd")
    }
}
