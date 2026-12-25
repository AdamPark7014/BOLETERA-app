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

    @MainActor
    func testAlBajarUnaListaNuevaNoSeOlvidaLoQueEllaNoRefleja() async throws {
        let carpeta = FileManager.default.temporaryDirectory
            .appendingPathComponent("puerta-registro-" + UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: carpeta) }
        let almacen = AlmacenSinRed(carpeta: carpeta)
        [
            EscaneoLocal(ms: ahora - 60_000, ticketId: "sinComprobar", modo: .entrada),
            EscaneoLocal(ms: ahora - 50_000, ticketId: "aMano", modo: .entrada, manual: true),
            EscaneoLocal(ms: ahora - 40_000, ticketId: "yaEnLista", modo: .entrada, comprobado: true),
            EscaneoLocal(ms: ahora - 35_000, ticketId: "reactivado", modo: .entrada, comprobado: true),
            EscaneoLocal(ms: ahora - 30_000, ticketId: "salio", modo: .salida, comprobado: true),
            EscaneoLocal(ms: ahora + 1_000, ticketId: "mientrasBajaba", modo: .entrada, comprobado: true),
        ].forEach { (e: EscaneoLocal) in almacen.anotarSoloRegistro(e) }
        let entradas = [
            EntradaManifiesto(id: "sinComprobar", usado: false, huella: "a"),
            EntradaManifiesto(id: "aMano", usado: false, huella: "b"),
            EntradaManifiesto(id: "yaEnLista", usado: true, huella: "c"),
            EntradaManifiesto(id: "reactivado", usado: false, huella: "d"),
            EntradaManifiesto(id: "salio", usado: true, huella: "e"),
            EntradaManifiesto(id: "mientrasBajaba", usado: false, huella: "f"),
        ]
        let motor = MotorSinRedPuerta(eventId: "ev1", almacen: almacen)
        let meta = MetaManifiesto(
            eventId: "ev1", emitido: nil, descargadoMs: ahora + 2_000, total: entradas.count, completo: true,
            clavesVencenMs: nil
        )
        try await motor.instalarLista(entradas, meta: meta, inicioDescargaMs: ahora)

        XCTAssertEqual(almacen.registro().map { $0.ticketId }, ["sinComprobar", "aMano", "salio", "mientrasBajaba"])
        func repetido(_ id: String) throws -> String? {
            let texto = "{\"v\":2,\"t\":\"\(id)\",\"e\":\"ev1\",\"s\":\"v2.x\"}"
            return titulo(try XCTUnwrap(motor.validar(texto, modo: .entrada, ahoraMs: ahora + 3_000, puertaId: "z1")))
        }
        XCTAssertEqual(try repetido("sinComprobar"), "REVISA")
        XCTAssertEqual(try repetido("aMano"), "YA SE DEJÓ PASAR A MANO")
        XCTAssertEqual(try repetido("yaEnLista"), "YA ENTRÓ")
        XCTAssertEqual(try repetido("mientrasBajaba"), "YA ENTRÓ")

        // La puerta elegida viaja con lo hecho sin red.
        let pasado = try XCTUnwrap(
            motor.dejarPasar(ticketId: "reactivado", firma: nil, ahoraMs: ahora + 4_000, puertaId: "z1")
        )
        XCTAssertEqual(pasado.escaneo?.zoneId, "z1")
    }

    @MainActor
    func testUnRegistroGrandeSeConservaSinDuplicarNiCongelar() async throws {
        let carpeta = FileManager.default.temporaryDirectory
            .appendingPathComponent("puerta-registro-" + UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: carpeta) }
        let almacen = AlmacenSinRed(carpeta: carpeta)
        let ids = (0..<20_000).map { "tk\($0)" }
        let momento = ahora - 1_000
        almacen.reescribirRegistro { (_: [EscaneoLocal]) -> [EscaneoLocal] in
            ids.map { EscaneoLocal(ms: momento, ticketId: $0, modo: .entrada) }
        }
        let entradas = ids.map { EntradaManifiesto(id: $0, usado: false, huella: "h") }
        let motor = MotorSinRedPuerta(eventId: "ev1", almacen: almacen)
        let meta = MetaManifiesto(
            eventId: "ev1", emitido: nil, descargadoMs: ahora, total: entradas.count, completo: true,
            clavesVencenMs: nil
        )
        let empezo = Date()
        try await motor.instalarLista(entradas, meta: meta, inicioDescargaMs: ahora)

        XCTAssertLessThan(Date().timeIntervalSince(empezo), 15)
        XCTAssertEqual(almacen.registro().count, ids.count)
    }

    /// Como en la web: si la lista ya lo trae usado, es «ya entró» aunque aquí se anotara sin comprobar o a mano.
    func testLaListaQueYaLoTraeUsadoMandaSobreUnaPasadaSinComprobar() {
        let texto = "{\"v\":2,\"t\":\"tk\",\"e\":\"ev1\",\"s\":\"v2.x\"}"
        func conPrevia(_ e: EscaneoLocal) -> ValidadorLocal {
            let v = ValidadorLocal(eventId: "ev1", lista: ["tk": EntradaManifiesto(id: "tk", usado: true, huella: "a")])
            v.aplicar([e])
            return v
        }
        for manual in [false, true] {
            let v = conPrevia(EscaneoLocal(ms: ahora - 60_000, ticketId: "tk", modo: .entrada, manual: manual))
            XCTAssertEqual(titulo(v.validar(texto, modo: .entrada, ahoraMs: ahora)), "YA ENTRÓ")
        }
        // Quien salió por aquí sigue pudiendo volver a entrar.
        let salio = conPrevia(EscaneoLocal(ms: ahora - 60_000, ticketId: "tk", modo: .salida))
        XCTAssertNotNil(salio.validar(texto, modo: .entrada, ahoraMs: ahora).escaneo)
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
        for vigente in [nueva] as [String?] {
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

    private func rechazo(_ validacion: ValidacionLocal) throws -> RechazoPuerta {
        guard case .rechazo(let r) = validacion.resultado else {
            XCTFail("Debía ser un rechazo")
            throw CancellationError()
        }
        return r
    }

    private let libre = EntradaManifiesto(id: "tk1", usado: false, huella: "h")

    private func conEntrada(_ entrada: EntradaManifiesto) -> ValidadorLocal {
        ValidadorLocal(eventId: "ev1", lista: ["tk1": entrada])
    }

    func testSinLaClaveUnBoletoQueCambioDeDuenoNoPasaSoloYElPersonalDecide() throws {
        let v = try validador(nil)
        let r = try rechazo(v.validar(qr(nueva), modo: .entrada, ahoraMs: ahora))
        XCTAssertEqual(r.titulo, "SIN COMPROBAR")
        guard case .sinRed(let ticketId, let firma)? = r.decidir else { return XCTFail("Debía ofrecer dejar pasar") }

        let pasado = v.dejarPasar(ticketId: ticketId, firma: firma, ahoraMs: ahora + 5_000)
        let escaneo = try XCTUnwrap(pasado.escaneo)
        XCTAssertTrue(escaneo.manual)
        XCTAssertEqual(EscaneoLocal.deLinea(escaneo.enLinea()), escaneo)
        let cuerpo = PuertaSinRed.cuerpoDeSincronizacion([escaneo])
        let envio = try XCTUnwrap((cuerpo["scans"] as? [[String: Any]])?.first)
        XCTAssertEqual(envio["manual"] as? Bool, true)
        XCTAssertEqual(envio["signature"] as? String, firma)

        let otra = try rechazo(v.validar(qr(nueva), modo: .entrada, ahoraMs: ahora + 60_000))
        XCTAssertEqual(otra.titulo, "YA SE DEJÓ PASAR A MANO")
        XCTAssertNil(otra.decidir)
    }

    func testSinLaClaveUnRepetidoAvisaYDecideElPersonal_conLaClaveEsYaEntro() throws {
        let sinClave = conEntrada(libre)
        _ = try sinClave.validar(qr(nueva), modo: .entrada, ahoraMs: ahora)
        let repetido = try rechazo(sinClave.validar(qr(nueva), modo: .entrada, ahoraMs: ahora + 1_000))
        XCTAssertEqual(repetido.titulo, "REVISA")
        XCTAssertTrue(try XCTUnwrap(repetido.consejo).hasPrefix("Ya entró una vez sin comprobar"))
        XCTAssertNotNil(repetido.decidir)

        let conClave = conEntrada(EntradaManifiesto(id: "tk1", usado: false, huella: "h", claveFirma: nueva))
        _ = try conClave.validar(qr(nueva), modo: .entrada, ahoraMs: ahora)
        let doble = try rechazo(conClave.validar(qr(nueva), modo: .entrada, ahoraMs: ahora + 1_000))
        XCTAssertEqual(doble.titulo, "YA ENTRÓ")
        XCTAssertNil(doble.decidir)
    }

    func testSiLaPrimeraPasadaSeComproboElRepetidoEsYaEntroAunqueYaNoEsteLaClave() throws {
        let conClave = conEntrada(EntradaManifiesto(id: "tk1", usado: false, huella: "h", claveFirma: nueva))
        let primero = try XCTUnwrap(conClave.validar(qr(nueva), modo: .entrada, ahoraMs: ahora).escaneo)
        XCTAssertTrue(primero.comprobado)
        XCTAssertEqual(EscaneoLocal.deLinea(primero.enLinea()), primero)
        // Lo que el servidor comprobó con señal cuenta igual.
        for previo in [primero, EscaneoLocal.conSenal(ticketId: "tk1", accion: .entrada, ms: ahora, zoneId: "z1")] {
            let sinClave = conEntrada(libre)
            sinClave.aplicar([previo])
            let r = try rechazo(sinClave.validar(qr(nueva), modo: .entrada, ahoraMs: ahora + 1_000))
            XCTAssertEqual(r.titulo, "YA ENTRÓ")
            XCTAssertNil(r.decidir)
        }
    }

    func testLoComprobadoConSenalQuedaEnElRegistroSinIrALaColaYDeshacerloLoQuita() throws {
        let carpeta = FileManager.default.temporaryDirectory
            .appendingPathComponent("puerta-con-senal-" + UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: carpeta) }
        let almacen = AlmacenSinRed(carpeta: carpeta)
        let escaneo = EscaneoLocal.conSenal(ticketId: "tk1", accion: .entrada, ms: ahora)
        almacen.anotarSoloRegistro(escaneo)
        XCTAssertEqual(almacen.registro(), [escaneo])
        XCTAssertTrue(almacen.cola().isEmpty)
        almacen.olvidarEntrada("tk1")
        XCTAssertTrue(almacen.registro().isEmpty)
    }

    func testElAvisoEnLineaOfreceDejarPasarConElTextoDelServidor() throws {
        let cuerpo = #"{"statusCode":400,"code":"TICKET_ENTERED_UNVERIFIED","message":"Ya entró una vez sin comprobar. Revisa al cliente y decide"}"#
        let resultado = InterpretePuerta.resultado(
            deError: ApiError.desde(codigo: 400, cuerpo: Data(cuerpo.utf8)), ahora: Date(), usuarioId: nil
        )
        guard case .rechazo(let r) = resultado else { return XCTFail("Debía ser un rechazo") }
        XCTAssertEqual(r.titulo, "REVISA")
        XCTAssertEqual(r.detalle, "Ya entró una vez sin comprobar. Revisa al cliente y decide")
        XCTAssertEqual(r.decidir, .enLinea)
        let confirmado = CuerpoPuerta.escaneoPorCodigo(
            codigo: "BT-1", eventId: "ev1", modo: .entrada, confirmarSinComprobar: true
        )
        XCTAssertEqual(confirmado["confirmUnverified"] as? Bool, true)
    }

    /// El boleto en PDF o impreso trae solo el código: no puede viajar como `qrPayload` (el servidor lo rechaza).
    func testElQrImpresoSoloTraeElCodigo() {
        XCTAssertTrue(CodigoManual.esCodigoImpreso(" BT-4F8K2Q\n"))
        XCTAssertFalse(CodigoManual.esCodigoImpreso("{\"t\":\"a\"}"))
        XCTAssertFalse(CodigoManual.esCodigoImpreso("https://example.com/x"))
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
