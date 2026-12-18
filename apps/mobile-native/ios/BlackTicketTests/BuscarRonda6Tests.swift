import XCTest
@testable import BlackTicket

// Pruebas de la ronda 5 del capataz (18-12-2026) para Buscar. Lógica pura: no dibujan nada.

/// COMP-R4-02: «No encontramos «indie»» con «Noche Indie» justo debajo.
final class BuscarCoincidenciaDeNombreTests: XCTestCase {

    private func hit(_ id: String, _ titulo: String) -> String {
        """
        {"id":"\(id)","slug":"\(id)","title":"\(titulo)","startsAt":"2027-02-20T03:00:00.000Z","category":"MUSIC",
         "genre":"Indie","image":null,"minPrice":400,"score":5,"available":true,
         "venue":{"name":"Foro","city":"Puebla"}}
        """
    }

    private func respuesta(resultados: [String], alternativas: [String]) -> Data {
        let json = """
        {"understood":"Indie","chips":["Indie"],"filters":{"genre":"Indie"},"source":"deterministic",
         "results":[\(resultados.joined(separator: ","))],"alternatives":[\(alternativas.joined(separator: ","))]}
        """
        return Data(json.utf8)
    }

    func testUnParecidoCuyoNombreLlevaLaPalabraPasaAResultado() throws {
        let busqueda = try BuscarInteligenteLogica.interpretar(
            respuesta(resultados: [], alternativas: [hit("e1", "Noche Indie"), hit("e2", "Rock en el Foro")]),
            consulta: "indie"
        )
        XCTAssertEqual(busqueda.resultados.map { (e: EventoCatalogo) -> String in e.title }, ["Noche Indie"])
        XCTAssertEqual(busqueda.alternativas.map { (e: EventoCatalogo) -> String in e.title }, ["Rock en el Foro"])
        XCTAssertTrue(busqueda.hayResultados, "hay un resultado de verdad: no sale «No encontramos»")
    }

    func testSinAcentosNiMayusculasNiOrden() throws {
        let busqueda = try BuscarInteligenteLogica.interpretar(
            respuesta(resultados: [], alternativas: [hit("e1", "Gran Fiesta Electrónica")]),
            consulta: "ELECTRONICA fiesta"
        )
        XCTAssertEqual(busqueda.resultados.count, 1)
        XCTAssertTrue(busqueda.alternativas.isEmpty)
    }

    func testSiHayResultadosExactosLosParecidosNoSeTocan() throws {
        let busqueda = try BuscarInteligenteLogica.interpretar(
            respuesta(resultados: [hit("e3", "Indie Fest")], alternativas: [hit("e1", "Noche Indie")]),
            consulta: "indie"
        )
        XCTAssertEqual(busqueda.resultados.map { (e: EventoCatalogo) -> String in e.id }, ["e3"])
        XCTAssertEqual(busqueda.alternativas.map { (e: EventoCatalogo) -> String in e.id }, ["e1"])
    }

    func testUnParecidoSinLaPalabraEnElNombreSigueSiendoSoloParecido() throws {
        let busqueda = try BuscarInteligenteLogica.interpretar(
            respuesta(resultados: [], alternativas: [hit("e2", "Rock en el Foro")]),
            consulta: "indie"
        )
        XCTAssertTrue(busqueda.resultados.isEmpty)
        XCTAssertEqual(busqueda.alternativas.count, 1)
    }

    func testLasPalabrasDeMenosDeTresLetrasNoDecidenNada() throws {
        let busqueda = try BuscarInteligenteLogica.interpretar(
            respuesta(resultados: [], alternativas: [hit("e1", "Noche de Jazz")]),
            consulta: "de"
        )
        XCTAssertTrue(busqueda.resultados.isEmpty, "«de» está en casi todos los nombres: no promueve")
    }

    func testElMensajeDeSoloParecidosNoDiceNoEncontramos() {
        let mensaje = BuscarLogica.mensajeSoloParecidos(texto: "  indie ")
        XCTAssertEqual(mensaje, "Sin coincidencias exactas para «indie»")
        XCTAssertFalse(mensaje.contains("No encontramos"))
        XCTAssertEqual(BuscarLogica.mensajeSoloParecidos(texto: ""), "Sin coincidencias exactas")
    }
}
