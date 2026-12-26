import XCTest
@testable import BlackTicket

/// Boletos (v4, maqueta 12): el chip de cada tarjeta («En 7 días», «Hoy», «Mañana», «Cancelado», «Nueva fecha») y lo que lee VoiceOver.
/// Lógica pura. Las claves de firma de estos boletos son inventadas.
final class V4BoletosTests: XCTestCase {

    private let clave: String = String(repeating: "ab", count: 32)

    private func instante(_ iso: String) throws -> Date { try XCTUnwrap(Formato.fecha(iso)) }

    private func evento(inicio: String?, status: String? = nil, aviso: String? = nil, recinto: String? = "Auditorio Metropolitano") throws -> WalletEvent {
        let fecha: String = inicio.map { "\"\($0)\"" } ?? "null"
        let est: String = status.map { ",\"status\":\"\($0)\"" } ?? ""
        let av: String = aviso.map { ",\"notice\":\"\($0)\"" } ?? ""
        let lugar: String = recinto.map { ",\"venue\":\"\($0)\"" } ?? ""
        let json: String = "{\"id\":\"e1\",\"title\":\"Daniel Boaventura\",\"startsAt\":\(fecha)\(lugar)\(est)\(av)}"
        return try JSONDecoder().decode(WalletEvent.self, from: Data(json.utf8))
    }

    private func boleto(_ id: String, estado: String = "SOLD") throws -> WalletTicket {
        let json: String = "{\"id\":\"\(id)\",\"code\":\"BLT-\(id)\",\"status\":\"\(estado)\",\"signingKey\":\"\(clave)\"}"
        return try JSONDecoder().decode(WalletTicket.self, from: Data(json.utf8))
    }

    // Sáb 20 feb 2027, 9:41 en México.
    private func ahora() throws -> Date { try instante("2027-02-20T15:41:00.000Z") }

    // MARK: Días

    func testEnSieteDiasComoLaMaqueta() throws {
        XCTAssertEqual(V4BoletosLogica.etiquetaDeDias("2027-02-28T03:00:00.000Z", ahora: try ahora()), "En 7 días")
    }

    func testHoyYMananaPorDiaDeCalendario() throws {
        XCTAssertEqual(V4BoletosLogica.etiquetaDeDias("2027-02-21T02:00:00.000Z", ahora: try ahora()), "Hoy")
        XCTAssertEqual(V4BoletosLogica.etiquetaDeDias("2027-02-22T02:00:00.000Z", ahora: try ahora()), "Mañana")
    }

    /// 22 feb, 21:00 en Ciudad de México: un minuto antes y uno después de la medianoche del recinto (la misma prueba que Android).
    func testCercaDeLaMedianocheMandaLaHoraDelRecinto() throws {
        let inicio = "2027-02-23T03:00:00.000Z"
        let antes: Date = try instante("2027-02-21T05:59:00.000Z")
        let despues: Date = try instante("2027-02-21T06:01:00.000Z")
        XCTAssertEqual(V4BoletosLogica.etiquetaDeDias(inicio, ahora: antes, zonaId: "America/Mexico_City"), "En 2 días")
        XCTAssertEqual(V4BoletosLogica.etiquetaDeDias(inicio, ahora: despues, zonaId: "America/Mexico_City"), "Mañana")
        XCTAssertEqual(V4BoletosLogica.etiquetaDeDias(inicio, ahora: despues, zonaId: "America/Tijuana"), "En 2 días")
    }

    func testSinChipSiYaPasoSiNoHayFechaOSiFaltaMucho() throws {
        XCTAssertNil(V4BoletosLogica.etiquetaDeDias("2027-02-10T03:00:00.000Z", ahora: try ahora()))
        XCTAssertNil(V4BoletosLogica.etiquetaDeDias(nil, ahora: try ahora()))
        XCTAssertNil(V4BoletosLogica.etiquetaDeDias("2027-09-01T03:00:00.000Z", ahora: try ahora()))
    }

    func testElLimiteDeSesentaDias() throws {
        // 20 feb + 60 días = 21 abr; + 61 = 22 abr.
        XCTAssertEqual(V4BoletosLogica.etiquetaDeDias("2027-04-22T03:00:00.000Z", ahora: try ahora()), "En 60 días")
        XCTAssertNil(V4BoletosLogica.etiquetaDeDias("2027-04-23T03:00:00.000Z", ahora: try ahora()))
    }

    // MARK: El chip de la tarjeta

    func testUnProximoLlevaLaCuentaDeDias() throws {
        let ev = try evento(inicio: "2027-02-28T03:00:00.000Z")
        XCTAssertEqual(V4BoletosLogica.chip(de: ev, pasado: false, ahora: try ahora()), V4ChipDeEvento(texto: "En 7 días", tono: .dias))
    }

    func testUnPasadoNoLlevaCuentaDeDias() throws {
        let ev = try evento(inicio: "2027-02-10T03:00:00.000Z")
        XCTAssertNil(V4BoletosLogica.chip(de: ev, pasado: true, ahora: try ahora()))
    }

    func testCanceladoYNuevaFechaMandanSobreLaCuenta() throws {
        let cancelado = try evento(inicio: "2027-02-28T03:00:00.000Z", status: "CANCELLED")
        XCTAssertEqual(V4BoletosLogica.chip(de: cancelado, pasado: false, ahora: try ahora()), V4ChipDeEvento(texto: "Cancelado", tono: .malo))
        let nueva = try evento(inicio: "2027-02-28T03:00:00.000Z", aviso: "RESCHEDULED")
        XCTAssertEqual(V4BoletosLogica.chip(de: nueva, pasado: false, ahora: try ahora()), V4ChipDeEvento(texto: "Nueva fecha", tono: .aviso))
    }

    func testUnCanceladoQueYaPasoSigueDiciendoCancelado() throws {
        let cancelado = try evento(inicio: "2027-02-10T03:00:00.000Z", status: "CANCELLED")
        XCTAssertEqual(V4BoletosLogica.chip(de: cancelado, pasado: true, ahora: try ahora())?.texto, "Cancelado")
    }

    // MARK: Pestañas y lugares

    func testLasPestanasLlevanSuCuentaSoloSiHay() {
        XCTAssertEqual(V4BoletosLogica.pestanas(proximos: 2, pasados: 12), ["Próximos 2", "Pasados 12"])
        XCTAssertEqual(V4BoletosLogica.pestanas(proximos: 0, pasados: 1), ["Próximos", "Pasados 1"])
    }

    func testElRenglonDiceLaFilaYLosAsientosOCuantosBoletosSon() throws {
        func numerado(_ id: String, _ asiento: String) throws -> WalletTicket {
            let json: String = "{\"id\":\"\(id)\",\"code\":\"BLT-\(id)\",\"status\":\"SOLD\",\"signingKey\":\"\(clave)\",\"row\":\"C\",\"seatNumber\":\"\(asiento)\"}"
            return try JSONDecoder().decode(WalletTicket.self, from: Data(json.utf8))
        }
        let ev = try evento(inicio: "2027-02-28T03:00:00.000Z")
        let conFila = Wallet(publicId: "mine:e1", event: ev, rotationSeconds: 15, tickets: [try numerado("1", "8"), try numerado("2", "7")])
        XCTAssertEqual(V4BoletosLogica.lugares(conFila), "Fila C, 7 y 8")
        let general = Wallet(publicId: "mine:e1", event: ev, rotationSeconds: 15, tickets: [try boleto("1"), try boleto("2")])
        XCTAssertEqual(V4BoletosLogica.lugares(general), CompradorBoletosLogica.resumenCantidad(general))
    }

    // MARK: VoiceOver

    func testLaEtiquetaAccesibleDiceTituloCuandoDondeChipYBoletos() throws {
        let ev = try evento(inicio: "2027-02-28T03:00:00.000Z")
        let cartera = Wallet(publicId: "mine:e1", event: ev, rotationSeconds: 15, tickets: [try boleto("1"), try boleto("2")])
        let chip = V4BoletosLogica.chip(de: ev, pasado: false, ahora: try ahora())
        let texto: String = V4BoletosLogica.etiquetaAccesible(cartera, chip: chip)
        XCTAssertTrue(texto.hasPrefix("Daniel Boaventura, "))
        XCTAssertTrue(texto.contains("Auditorio Metropolitano"))
        XCTAssertTrue(texto.contains("En 7 días"))
        XCTAssertTrue(texto.hasSuffix(CompradorBoletosLogica.resumenCantidad(cartera)))
    }

    func testSinRecintoNiFechaLaEtiquetaSoloLlevaLoQueHay() throws {
        let ev = try evento(inicio: nil, recinto: nil)
        let cartera = Wallet(publicId: "mine:e1", event: ev, rotationSeconds: 15, tickets: [try boleto("1")])
        let texto: String = V4BoletosLogica.etiquetaAccesible(cartera, chip: nil)
        XCTAssertEqual(texto, "Daniel Boaventura, " + CompradorBoletosLogica.resumenCantidad(cartera))
    }
}
