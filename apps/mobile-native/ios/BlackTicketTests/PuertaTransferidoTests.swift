import XCTest
@testable import BlackTicket

// Un boleto regalado o vendido: la lista de puerta trae sus claves que ya no abren (`rk`) y, sin señal, el QR de quien lo
// dio se rechaza y el de quien lo recibió pasa. El escaneo viaja con la firma para que el servidor lo revise.
// Gemela de `PuertaTransferidoTest.kt` de Android.

final class PuertaTransferidoTests: XCTestCase {

    private let vieja = String(repeating: "11", count: 32)
    private let nueva = String(repeating: "22", count: 32)
    private let ahora: Int64 = 1_800_000_000_000

    private func qr(_ clave: String, ms: Int64? = nil) throws -> String {
        try RotatingTicketCode.payload(signingKeyHex: clave, ticketId: "tk1", eventId: "ev1", nowMillis: ms ?? ahora)
    }

    private func lista(_ vigente: String?) throws -> [EntradaManifiesto] {
        let k = vigente.map { ",\"k\":\"\($0)\"" } ?? ""
        let texto = "{\"v\":1,\"eventId\":\"ev1\",\"nextCursor\":null,\"signature\":\"s\",\"entries\":["
            + "{\"id\":\"tk1\",\"st\":\"S\",\"h\":\"aa\",\"rk\":[\"\(vieja)\"]\(k)}]}"
        return try PuertaSinRed.pagina(deJson: Data(texto.utf8)).entradas
    }

    private func validador(_ vigente: String?) throws -> ValidadorLocal {
        let entradas = try lista(vigente)
        return ValidadorLocal(eventId: "ev1", lista: Dictionary(uniqueKeysWithValues: entradas.map { ($0.id, $0) }))
    }

    private func titulo(_ validacion: ValidacionLocal) -> String? {
        if case .rechazo(let r) = validacion.resultado { return r.titulo }
        return nil
    }

    func testElQrDelDuenoAnteriorNoEntraConClaveNiSinElla() throws {
        for vigente in [nueva, nil] as [String?] {
            let r = try validador(vigente).validar(qr(vieja), modo: .entrada, ahoraMs: ahora)
            XCTAssertEqual(titulo(r), "BOLETO TRANSFERIDO")
            XCTAssertNil(r.escaneo)
        }
        // Una captura de horas antes también se reconoce.
        for antes in [Int64(30 * 60_000), Int64(20 * 3_600_000)] {
            let captura = try validador(nil).validar(qr(vieja, ms: ahora - antes), modo: .entrada, ahoraMs: ahora)
            XCTAssertEqual(titulo(captura), "BOLETO TRANSFERIDO")
        }
    }

    func testDeUnBoletoQueCambioDeDuenoNoPasaUnQrSinFirma() throws {
        for firma in ["", "v2.", String(repeating: "x", count: 32)] {
            let texto = "{\"v\":2,\"t\":\"tk1\",\"e\":\"ev1\",\"s\":\"\(firma)\"}"
            let r = try validador(nil).validar(texto, modo: .entrada, ahoraMs: ahora)
            XCTAssertEqual(titulo(r), "BOLETO TRANSFERIDO")
        }
    }

    func testElQrDelDuenoNuevoEntraYViajaConSuFirma() throws {
        for vigente in [nueva, nil] as [String?] {
            let r = try validador(vigente).validar(qr(nueva), modo: .entrada, ahoraMs: ahora)
            let escaneo = try XCTUnwrap(r.escaneo)
            let hex = try RotatingTicketCode.sign(
                signingKeyHex: nueva, ticketId: "tk1", eventId: "ev1", window: RotatingTicketCode.windowAt(ahora)
            )
            let firma = "v2." + hex
            XCTAssertEqual(escaneo.firma, firma)
            XCTAssertEqual(EscaneoLocal.deLinea(escaneo.enLinea()), escaneo)
            let cuerpo = PuertaSinRed.cuerpoDeSincronizacion([escaneo])
            let envio = try XCTUnwrap((cuerpo["scans"] as? [[String: Any]])?.first)
            XCTAssertEqual(envio["signature"] as? String, firma)
        }
    }

    func testQuitarLaClaveVigenteNoQuitaLasRevocadas() throws {
        let entrada = try XCTUnwrap(try lista(nueva).first)
        XCTAssertEqual(entrada.sinClave().revocadas, [vieja])
        XCTAssertNil(entrada.sinClave().claveFirma)
        XCTAssertFalse("\(entrada)".contains(vieja))
        var volcado = ""
        dump(entrada, to: &volcado)
        XCTAssertFalse(volcado.contains(vieja))
    }

    func testLasRevocadasSobrevivenEnElTelefonoConClaveVigenteOSinElla() throws {
        let casos: [(String?, Int64?)] = [(nueva, 4_000_000_000_000), (nil, nil)]
        for (vigente, vence) in casos {
            let carpeta = FileManager.default.temporaryDirectory
                .appendingPathComponent("puerta-transferido-" + UUID().uuidString, isDirectory: true)
            try FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
            addTeardownBlock { try? FileManager.default.removeItem(at: carpeta) }
            let almacen = AlmacenSinRed(carpeta: carpeta)
            let meta = MetaManifiesto(
                eventId: "ev1", emitido: nil, descargadoMs: ahora, total: 1, completo: true, clavesVencenMs: vence
            )
            try almacen.guardarLista(try lista(vigente), meta: meta)
            let guardada = try XCTUnwrap(almacen.cargarLista()["tk1"])
            XCTAssertEqual(guardada.revocadas, [vieja])
            XCTAssertEqual(guardada.claveFirma, vigente)
        }
    }

    /// Las líneas guardadas por la versión anterior de la app se siguen leyendo.
    func testLoGuardadoAntesSeSigueLeyendo() {
        let escaneo = EscaneoLocal.deLinea("1800000000000|tk1|E|zona-1")
        XCTAssertEqual(escaneo?.zoneId, "zona-1")
        XCTAssertNil(escaneo?.firma)
    }
}
