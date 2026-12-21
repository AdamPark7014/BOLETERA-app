import XCTest
@testable import BlackTicket

// Lista de espera con el sistema v4 (maquetas 86 a 89): las cuentas del reloj y del texto del aviso, y el campo nuevo del API con lo
// que dura el turno. Lógica pura: no dibuja nada.

final class V4EsperaTests: XCTestCase {

    private func reclamo(_ json: String) throws -> CompraReclamo {
        try JSONDecoder().decode(CompraReclamo.self, from: Data(json.utf8))
    }

    func testElAvisoLeeCuantoDuraElTurnoSiElApiLoDice() throws {
        let con = try reclamo(#"{"status":"NOTIFIED","quantity":2,"facePrice":502.2,"claimExpiresAt":"2026-12-21T18:00:00.000Z","claimWindowSeconds":3600,"event":{"id":"e1","title":"Indie en el Foro","slug":"indie","startsAt":"2027-03-13T19:00:00.000Z"}}"#)
        XCTAssertEqual(con.ventanaSegundos, 3600)
        XCTAssertEqual(con.cantidad, 2)
        XCTAssertEqual(con.tituloEvento, "Indie en el Foro")
    }

    func testSinElCampoOConUnValorQueNoSirveNoHayVentana() throws {
        let sin = try reclamo(#"{"status":"NOTIFIED","quantity":1,"claimExpiresAt":"2026-12-21T18:00:00.000Z","event":{"id":"e1","title":"T"}}"#)
        XCTAssertNil(sin.ventanaSegundos)
        let cero = try reclamo(#"{"status":"NOTIFIED","quantity":1,"claimWindowSeconds":0,"event":{"id":"e1","title":"T"}}"#)
        XCTAssertNil(cero.ventanaSegundos)
    }

    func testElAnilloSeVaciaContraLaVentanaDelApi() {
        // 47:12 de un turno de 60 minutos.
        let f = V4EsperaLogica.fraccionDelTurno(segundos: 47 * 60 + 12, ventana: 3600, alAbrir: nil)
        XCTAssertEqual(f, Double(47 * 60 + 12) / 3600, accuracy: 0.0001)
        XCTAssertEqual(V4EsperaLogica.fraccionDelTurno(segundos: 3600, ventana: 3600, alAbrir: 3000), 1, accuracy: 0.0001)
        // Un turno vencido o sin segundos no pinta nada.
        XCTAssertEqual(V4EsperaLogica.fraccionDelTurno(segundos: 0, ventana: 3600, alAbrir: nil), 0)
        XCTAssertEqual(V4EsperaLogica.fraccionDelTurno(segundos: nil, ventana: 3600, alAbrir: nil), 0)
    }

    func testSinVentanaDelApiElAnilloUsaLoQueQuedabaAlAbrirYNuncaPasaDeLleno() {
        let mitad = V4EsperaLogica.fraccionDelTurno(segundos: 300, ventana: nil, alAbrir: 600)
        XCTAssertEqual(mitad, 0.5, accuracy: 0.0001)
        // Si por un reloj raro quedan más segundos que la referencia, el anillo se queda lleno.
        XCTAssertEqual(V4EsperaLogica.fraccionDelTurno(segundos: 900, ventana: nil, alAbrir: 600), 1, accuracy: 0.0001)
        XCTAssertEqual(V4EsperaLogica.fraccionDelTurno(segundos: 900, ventana: 600, alAbrir: nil), 1, accuracy: 0.0001)
    }

    func testLaLineaDeBoletosDiceElPrecioOriginalSoloSiElApiLoManda() {
        XCTAssertEqual(V4EsperaLogica.lineaDeBoletos(cantidad: 1, precio: 502.2), "1 boleto · Precio original " + Formato.precio(502.2))
        XCTAssertEqual(V4EsperaLogica.lineaDeBoletos(cantidad: 3, precio: nil), "3 boletos")
        XCTAssertEqual(V4EsperaLogica.lineaDeBoletos(cantidad: 0, precio: 0), "1 boleto")
    }
}
