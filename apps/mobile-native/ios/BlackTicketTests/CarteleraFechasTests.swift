import XCTest
@testable import BlackTicket

/// Cartelera con un evento de varias fechas: una tarjeta con «N fechas». Port de `CarteleraUnoPorEventoTest.kt`.
final class CarteleraFechasTests: XCTestCase {

    private let cartelera = """
    {"items":[
      {"id":"f1","slug":"gira-1","title":"Gira","startsAt":"2026-12-19T21:00:00.000Z",
       "venue":{"name":"Auditorio","city":"Puebla"},"minPriceAllIn":500,"series":{"id":"s1","dateCount":3},
       "offers":[{"id":"o1","name":"General","basePrice":400,"allInPrice":500,"remainingQuantity":0,"isAvailable":true}]},
      {"id":"solo","slug":"solo","title":"Solo","startsAt":"2026-12-20T21:00:00.000Z",
       "venue":{"name":"Teatro","city":"Puebla"},"minPriceAllIn":300,
       "offers":[{"id":"o2","name":"General","basePrice":250,"allInPrice":300,"isAvailable":true}]},
      {"id":"f2","slug":"gira-2","title":"Gira","startsAt":"2026-12-21T21:00:00.000Z",
       "venue":{"name":"Auditorio","city":"Puebla"},"minPriceAllIn":500,"series":{"id":"s1","dateCount":3},
       "offers":[{"id":"o3","name":"General","basePrice":400,"allInPrice":500,"isAvailable":true}]}
    ]}
    """

    private func eventos() throws -> [EventoCatalogo] {
        try ListaTolerante<EventoCatalogo>.leer(Data(cartelera.utf8), llaves: ["items"])
    }

    func testLeeLaSerieDelEvento() throws {
        let lista = try eventos()
        XCTAssertEqual(lista[0].seriesId, "s1")
        XCTAssertEqual(lista[0].seriesDateCount, 3)
        XCTAssertNil(lista[1].seriesId)
    }

    func testUnaTarjetaPorSerieConLaFechaQueTieneBoletos() throws {
        let salida = CarteleraFechas.unoPorEvento(try eventos())
        XCTAssertEqual(salida.map(\.id), ["f2", "solo"], "La primera fecha está agotada: se enseña la siguiente")
        XCTAssertEqual(salida[0].fechasTotal, 3, "Cuenta las fechas que dice el API, no solo las de la página")
        XCTAssertEqual(salida[1].fechasTotal, 1)
    }

    func testLaTarjetaDiceCuantasFechasEnLugarDelRecinto() throws {
        let salida = CarteleraFechas.unoPorEvento(try eventos())
        XCTAssertTrue(CompradorLogica.lugarYPrecio(salida[0]).hasPrefix("3 fechas"))
        XCTAssertTrue(CompradorLogica.lugarYPrecio(salida[1]).hasPrefix("Teatro"))
        XCTAssertNil(CarteleraFechas.fechas(salida[1]))
    }
}
