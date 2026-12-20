import XCTest
@testable import BlackTicket

/// Evento cancelado o reprogramado: en la cartera (boleto) y en la ficha. Gemelo de Android (`avisoDeEvento`).
final class AvisoDeEventoTests: XCTestCase {

    private func orden(evento: String) -> Data {
        Data("""
        {"publicId":"BLT-1","rotationSeconds":15,
         "event":\(evento),
         "tickets":[
           {"id":"t1","code":"BLT-1","status":"SOLD","signingKey":"k1"},
           {"id":"t2","code":"BLT-2","status":"USED","signingKey":"k2"}
         ]}
        """.utf8)
    }

    func testUnEventoCanceladoDejaSusBoletosVendidosSinServir() throws {
        let w = try WalletParser.orden(orden(evento: #"{"id":"e","title":"Gala","startsAt":"2099-01-01T20:00:00.000Z","notice":"CANCELLED","cancellationReason":"Lluvia fuerte"}"#))
        XCTAssertTrue(w.event.cancelado)
        XCTAssertEqual(w.tickets.map(\.status), ["CANCELLED", "USED"], "solo el vendido pasa a cancelado; el ya usado queda como estaba")
        XCTAssertTrue(w.tickets.allSatisfy { !$0.esUtilizable })
    }

    func testElEstadoCanceladoSinAvisoTambienCuenta() throws {
        let w = try WalletParser.orden(orden(evento: #"{"id":"e","title":"Gala","status":"CANCELLED"}"#))
        XCTAssertTrue(w.event.cancelado)
        XCTAssertFalse(w.tickets[0].esUtilizable)
    }

    func testUnEventoReprogramadoSigueValiendo() throws {
        let w = try WalletParser.orden(orden(evento: #"{"id":"e","title":"Gala","startsAt":"2099-02-01T20:00:00.000Z","notice":"RESCHEDULED","rescheduledFrom":"2099-01-01T20:00:00.000Z"}"#))
        XCTAssertTrue(w.event.reprogramado)
        XCTAssertFalse(w.event.cancelado)
        XCTAssertTrue(w.tickets[0].esUtilizable)
    }

    func testUnaCopiaVieja_SinLosCamposNuevos_SeLeeComoSiempre() throws {
        let w = try WalletParser.orden(orden(evento: #"{"id":"e","title":"Gala","startsAt":"2099-01-01T20:00:00.000Z"}"#))
        XCTAssertFalse(w.event.cancelado)
        XCTAssertFalse(w.event.reprogramado)
        XCTAssertNil(AvisoDeEventoLogica.de(w.event))
        XCTAssertTrue(w.tickets[0].esUtilizable)
    }

    func testElAvisoDeCanceladoDiceElMotivoYQueNoSirve() throws {
        let w = try WalletParser.orden(orden(evento: #"{"id":"e","title":"Gala","notice":"CANCELLED","cancellationReason":"  Lluvia fuerte  "}"#))
        let aviso = try XCTUnwrap(AvisoDeEventoLogica.de(w.event))
        XCTAssertTrue(aviso.cancelado)
        XCTAssertEqual(aviso.titulo, "Evento cancelado")
        XCTAssertTrue(aviso.detalle.hasPrefix("Lluvia fuerte. "), aviso.detalle)
        XCTAssertTrue(aviso.detalle.contains("ya no sirve para entrar"))
    }

    func testElAvisoDeReprogramadoDiceAhoraYAntes() throws {
        let w = try WalletParser.orden(orden(evento: #"{"id":"e","title":"Gala","startsAt":"2099-02-01T20:00:00.000Z","notice":"RESCHEDULED","rescheduledFrom":"2099-01-01T20:00:00.000Z"}"#))
        let aviso = try XCTUnwrap(AvisoDeEventoLogica.de(w.event))
        XCTAssertFalse(aviso.cancelado)
        XCTAssertEqual(aviso.titulo, "Nueva fecha")
        XCTAssertTrue(aviso.detalle.contains("Ahora: "), aviso.detalle)
        XCTAssertTrue(aviso.detalle.contains("Antes: "), aviso.detalle)
        XCTAssertTrue(aviso.detalle.hasSuffix("Tu boleto sigue valiendo."))
    }

    func testConPuntoNoDuplicaNiInventa() {
        XCTAssertEqual(AvisoDeEventoLogica.conPunto("Lluvia"), "Lluvia.")
        XCTAssertEqual(AvisoDeEventoLogica.conPunto("¿Lluvia?"), "¿Lluvia?")
        XCTAssertEqual(AvisoDeEventoLogica.conPunto("Fin."), "Fin.")
        XCTAssertNil(AvisoDeEventoLogica.conPunto("   "))
        XCTAssertNil(AvisoDeEventoLogica.conPunto(nil))
    }

    // MARK: Ficha

    private func ficha(_ extra: String) throws -> EventoCatalogo {
        let json = #"{"id":"e1","slug":"gala","title":"Gala","startsAt":"2099-02-01T20:00:00.000Z","offers":[]\#(extra)}"#
        return try JSONDecoder().decode(EventoCatalogo.self, from: Data(json.utf8))
    }

    func testLaFichaCanceladaYaNoSeVendeYLoDice() throws {
        let e = try ficha(#","status":"CANCELLED","cancellationReason":"Lluvia""#)
        XCTAssertTrue(e.cancelado)
        let aviso = try XCTUnwrap(AvisoDeEventoLogica.de(ficha: e))
        XCTAssertTrue(aviso.cancelado)
        XCTAssertTrue(aviso.detalle.contains("Ya no se venden boletos"))
    }

    func testLaFichaReprogramadaDiceLaNuevaFecha() throws {
        let e = try ficha(#","status":"SCHEDULED","rescheduledFrom":"2099-01-01T20:00:00.000Z""#)
        XCTAssertFalse(e.cancelado)
        XCTAssertTrue(e.reprogramado)
        XCTAssertEqual(AvisoDeEventoLogica.de(ficha: e)?.titulo, "Nueva fecha")
    }

    func testUnaFichaNormalNoLlevaAviso() throws {
        let e = try ficha(#","status":"SCHEDULED""#)
        XCTAssertFalse(e.cancelado)
        XCTAssertFalse(e.reprogramado)
        XCTAssertNil(AvisoDeEventoLogica.de(ficha: e))
    }
}
