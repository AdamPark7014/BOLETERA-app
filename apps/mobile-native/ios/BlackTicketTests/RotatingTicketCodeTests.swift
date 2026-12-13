import XCTest
@testable import BlackTicket

/// Contrato entre la app y el servidor.
///
/// Los vectores NO están escritos a mano: son los mismos de Android (`RotatingTicketCodeTest.kt`),
/// generados por la implementación real de `packages/crypto` (Node) el 2026-08-23. Si esta prueba se
/// pone roja, la app y el escáner han dejado de entenderse y NINGÚN boleto abre la puerta.
final class RotatingTicketCodeTests: XCTestCase {

    private struct Vector {
        let claveHex: String
        let ticketId: String
        let eventId: String
        let ventana: Int64
        let firmaEsperada: String
    }

    private let vectores: [Vector] = [
        Vector(
            claveHex: "4c8dbecb3a84f5c7f8d1a8794e9b14e834b345053c7114ec90a6e6134de9aa45",
            ticketId: "tkt_abc123", eventId: "evt_xyz789", ventana: 0,
            firmaEsperada: "814e8396c0c165d586e13e4836563359"
        ),
        Vector(
            claveHex: "4c8dbecb3a84f5c7f8d1a8794e9b14e834b345053c7114ec90a6e6134de9aa45",
            ticketId: "tkt_abc123", eventId: "evt_xyz789", ventana: 118_047_360,
            firmaEsperada: "be2ef029b08fcf2eb60b9531bcbd6426"
        ),
        Vector(
            claveHex: "dab6f943e0d23d8e090e6b81cc104ab8f52c70f82b209aa91fa5c37cb4f2a26d",
            ticketId: "tkt_1", eventId: "evt_1", ventana: 1,
            firmaEsperada: "d89aaaffaca24037c9a635f48ee223d4"
        ),
        // Acentos y eñe: el servidor firma en UTF-8 y Swift también debe hacerlo.
        Vector(
            claveHex: "420fce9d652d0ee693154100eec33ab047e5b418eea6b740ecacb83def9beb69",
            ticketId: "tkt_ñ-áé", eventId: "evt_2026", ventana: 99_999_999,
            firmaEsperada: "21fbcf49689796b19e307b22c64ea69b"
        ),
    ]

    func testLaFirmaCoincideConLaDelServidor() throws {
        for v in vectores {
            let firma = try RotatingTicketCode.sign(
                signingKeyHex: v.claveHex, ticketId: v.ticketId, eventId: v.eventId, window: v.ventana
            )
            XCTAssertEqual(firma, v.firmaEsperada, "firma distinta para \(v.ticketId) en la ventana \(v.ventana)")
        }
    }

    func testLaVentanaSeCalculaIgualQueEnElServidor() {
        XCTAssertEqual(RotatingTicketCode.windowAt(0), 0)
        XCTAssertEqual(RotatingTicketCode.windowAt(14_999), 0)
        XCTAssertEqual(RotatingTicketCode.windowAt(15_000), 1)
        XCTAssertEqual(RotatingTicketCode.windowAt(1_770_710_400_000), 118_047_360)
    }

    func testElCodigoCambiaAlCruzarLaVentanaYNoAntes() throws {
        let v = vectores[0]
        let base: Int64 = 1_770_710_400_000 // inicio exacto de una ventana
        let dentro = try RotatingTicketCode.payload(signingKeyHex: v.claveHex, ticketId: v.ticketId, eventId: v.eventId, nowMillis: base)
        let casiFuera = try RotatingTicketCode.payload(signingKeyHex: v.claveHex, ticketId: v.ticketId, eventId: v.eventId, nowMillis: base + 14_999)
        let fuera = try RotatingTicketCode.payload(signingKeyHex: v.claveHex, ticketId: v.ticketId, eventId: v.eventId, nowMillis: base + 15_000)
        XCTAssertEqual(dentro, casiFuera, "dentro de la misma ventana el código no debe cambiar")
        XCTAssertNotEqual(dentro, fuera, "al cruzar la ventana el código debe cambiar")
    }

    func testElPayloadTieneElFormatoQueEsperaElEscaner() throws {
        let v = vectores[0]
        let payload = try RotatingTicketCode.payload(
            signingKeyHex: v.claveHex, ticketId: v.ticketId, eventId: v.eventId, nowMillis: 0
        )
        XCTAssertEqual(payload, "{\"v\":2,\"t\":\"tkt_abc123\",\"e\":\"evt_xyz789\",\"s\":\"v2.\(v.firmaEsperada)\"}")
    }

    func testLaCuentaAtrasNuncaEsCeroNiMayorQueLaVentana() {
        let casos: [Int64] = [0, 1, 7_500, 14_999, 15_000, 1_770_710_407_321]
        for ms in casos {
            let restante = RotatingTicketCode.millisUntilNextWindow(ms)
            XCTAssertTrue((1...15_000).contains(restante), "restante fuera de rango en \(ms): \(restante)")
        }
    }

    func testUnaClaveNoHexadecimalFallaSinTronar() {
        XCTAssertThrowsError(try RotatingTicketCode.sign(signingKeyHex: "zz", ticketId: "t", eventId: "e", window: 0))
        XCTAssertThrowsError(try RotatingTicketCode.sign(signingKeyHex: "abc", ticketId: "t", eventId: "e", window: 0))
    }

    func testLaClaveEnMayusculasFirmaIgual() throws {
        let v = vectores[0]
        let mayus = try RotatingTicketCode.sign(
            signingKeyHex: v.claveHex.uppercased(), ticketId: v.ticketId, eventId: v.eventId, window: v.ventana
        )
        XCTAssertEqual(mayus, v.firmaEsperada)
    }

    func testElPayloadEscapaComillasYDiagonales() throws {
        let v = vectores[0]
        let payload = try RotatingTicketCode.payload(
            signingKeyHex: v.claveHex, ticketId: "a\"b\\c", eventId: "e", nowMillis: 0
        )
        XCTAssertTrue(payload.contains("\"t\":\"a\\\"b\\\\c\""), payload)
    }

    func testLaFirmaTiene32CaracteresHexadecimales() throws {
        let v = vectores[2]
        let firma = try RotatingTicketCode.sign(signingKeyHex: v.claveHex, ticketId: v.ticketId, eventId: v.eventId, window: 7)
        XCTAssertEqual(firma.count, 32)
        XCTAssertNotNil(firma.range(of: "^[0-9a-f]{32}$", options: .regularExpression))
    }
}
