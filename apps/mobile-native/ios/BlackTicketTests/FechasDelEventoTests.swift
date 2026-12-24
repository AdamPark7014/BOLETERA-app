import XCTest
@testable import BlackTicket

/// «Elige tu fecha» en la ficha: lee `dates` de `GET discovery/events/:slug`. Port de `FechasEventoTest.kt` (Android).
final class FechasDelEventoTests: XCTestCase {

    private func ficha(_ json: String) throws -> EventoCatalogo {
        try JSONDecoder().decode(EventoCatalogo.self, from: Data(json.utf8))
    }

    func testLaFichaTraeLasDemasFechasDelMismoEvento() throws {
        let e = try ficha("""
        {"id":"e1","slug":"gira-1","title":"Gira","startsAt":"2027-01-10T03:00:00.000Z","dates":[
          {"id":"e1","slug":"gira-1","startsAt":"2027-01-10T03:00:00.000Z","timezone":"America/Mexico_City",
           "venue":{"name":"Auditorio","city":"Puebla"},"mark":null,"soldOut":true},
          {"id":"e2","slug":"gira-2","startsAt":"2027-02-14T02:30:00.000Z","timezone":"America/Tijuana",
           "venue":{"name":"Foro","city":"Tijuana"},"mark":"Nueva fecha","soldOut":false}]}
        """)
        XCTAssertEqual(e.fechas.map(\.slug), ["gira-1", "gira-2"])
        XCTAssertTrue(FechasDelEvento.hayVarias(e))
        XCTAssertEqual(FechasDelEvento.nota(e.fechas[0]), "Agotado")
        XCTAssertEqual(FechasDelEvento.nota(e.fechas[1]), "Nueva fecha")
        XCTAssertEqual(FechasDelEvento.donde(e.fechas[1]), "Foro, Tijuana")
        XCTAssertEqual(e.fechas[1].timezone, "America/Tijuana")
    }

    func testCadaFechaSeDiceEnLaHoraDeSuRecinto() throws {
        let e = try ficha("""
        {"id":"e2","slug":"gira-2","title":"Gira","dates":[
          {"id":"e1","slug":"gira-1","startsAt":"2027-01-10T03:00:00.000Z","timezone":"America/Mexico_City"},
          {"id":"e2","slug":"gira-2","startsAt":"2027-02-14T04:30:00.000Z","timezone":"America/Tijuana"}]}
        """)
        // 03:00 UTC = 21:00 del sábado 9 en la Ciudad de México; 04:30 UTC = 20:30 del sábado 13 en Tijuana.
        XCTAssertTrue(FechasDelEvento.cuando(e.fechas[0]).contains("9"))
        XCTAssertTrue(FechasDelEvento.cuando(e.fechas[0]).contains("21:00"))
        XCTAssertTrue(FechasDelEvento.cuando(e.fechas[1]).contains("13"))
        XCTAssertTrue(FechasDelEvento.cuando(e.fechas[1]).contains("20:30"))
        XCTAssertTrue(FechasDelEvento.etiquetaAccesible(e.fechas[1], actual: true).hasPrefix("Fecha que estás viendo."))
    }

    func testSinFechasOConUnaSolaNoHaySelector() throws {
        XCTAssertFalse(FechasDelEvento.hayVarias(try ficha(#"{"id":"e1","slug":"uno","title":"Uno"}"#)))
        let una = try ficha(#"{"id":"e1","slug":"uno","title":"Uno","dates":[{"id":"e1","slug":"uno"}]}"#)
        XCTAssertEqual(una.fechas.count, 1)
        XCTAssertFalse(FechasDelEvento.hayVarias(una))
    }

    func testUnaFechaSinIdSeDescartaSinTirarLaFicha() throws {
        let e = try ficha(#"{"id":"e1","slug":"uno","title":"Uno","dates":[{"slug":"rota"},{"id":"e2","slug":"dos"}]}"#)
        XCTAssertEqual(e.fechas.map(\.id), ["e2"])
    }
}
