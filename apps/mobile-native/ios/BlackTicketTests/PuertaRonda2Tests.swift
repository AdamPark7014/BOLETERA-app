import XCTest
@testable import BlackTicket

// Ronda 2 de la PUERTA: lista sin señal, validación en el teléfono, cola persistente y sincronización, historial de
// 20 escaneos, cifras de la sesión, banda de señal, elegir función y modo Entrada/Salida.
// Gemela de `PuertaSinRedTest.kt` de Android: las reglas y los textos son los mismos.

private enum PuertaRonda2Error: Error {
    case inesperado
}

private enum PuertaRonda2Ayuda {
    /// Clave de prueba de los vectores públicos de `RotatingTicketCodeTests` (no es una clave real).
    static let claveDePrueba = "4c8dbecb3a84f5c7f8d1a8794e9b14e834b345053c7114ec90a6e6134de9aa45"

    /// 2027-01-15T08:00:00.000Z
    static let ahoraMs: Int64 = 1_800_000_000_000

    static func qr(_ boleto: String, evento: String = "evt_1", firma: String = "v2.abcdef") -> String {
        "{\"v\":2,\"t\":\"\(boleto)\",\"e\":\"\(evento)\",\"s\":\"\(firma)\"}"
    }

    static func validador(_ entradas: [EntradaManifiesto], evento: String = "evt_1") -> ValidadorLocal {
        var mapa: [String: EntradaManifiesto] = [:]
        for e in entradas { mapa[e.id] = e }
        return ValidadorLocal(eventId: evento, lista: mapa)
    }

    static func entrada(_ id: String, usado: Bool = false, clave: String? = nil) -> EntradaManifiesto {
        EntradaManifiesto(id: id, usado: usado, huella: "h-" + id, claveFirma: clave)
    }

    static func meta(_ evento: String = "evt_1", total: Int = 3, clavesVencenMs: Int64? = nil) -> MetaManifiesto {
        MetaManifiesto(
            eventId: evento, emitido: "2027-01-15T08:00:00.000Z",
            descargadoMs: ahoraMs, total: total, completo: true,
            clavesVencenMs: clavesVencenMs
        )
    }

    static func carpetaTemporal(_ prueba: XCTestCase) -> URL {
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("puerta-ronda2-" + UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        prueba.addTeardownBlock {
            try? FileManager.default.removeItem(at: url)
        }
        return url
    }

    static func rechazo(_ v: ValidacionLocal, file: StaticString = #filePath, line: UInt = #line) throws -> RechazoPuerta {
        guard case .rechazo(let r) = v.resultado else {
            XCTFail("Se esperaba un rechazo y llegó \(v.resultado)", file: file, line: line)
            throw PuertaRonda2Error.inesperado
        }
        return r
    }

    static func pase(
        _ v: ValidacionLocal, file: StaticString = #filePath, line: UInt = #line
    ) throws -> (AccionPuerta, PuertaBoleto) {
        guard case .pase(let accion, let boleto) = v.resultado else {
            XCTFail("Se esperaba un pase y llegó \(v.resultado)", file: file, line: line)
            throw PuertaRonda2Error.inesperado
        }
        return (accion, boleto)
    }

    static func datos(_ texto: String) -> Data {
        Data(texto.utf8)
    }
}

// MARK: Lista, cuerpos y formatos del API

final class PuertaRonda2ManifiestoTests: XCTestCase {

    func testLeeLaPaginaDeLaListaYSaltaLasEntradasSinId() throws {
        let json = """
        {"v":1,"eventId":"evt_1","issuedAt":"2027-01-15T08:00:00.000Z","entries":[
          {"id":"t1","st":"S","h":"aa"},
          {"id":"t2","st":"U","h":"bb"},
          {"st":"S","h":"sin-id"},
          {"id":"t3","st":"u","h":"dd","k":"clave-del-boleto"}
        ],"nextCursor":null,"signature":"firma"}
        """
        let pagina = try PuertaSinRed.pagina(deJson: PuertaRonda2Ayuda.datos(json))
        XCTAssertEqual(pagina.eventId, "evt_1")
        XCTAssertEqual(pagina.emitido, "2027-01-15T08:00:00.000Z")
        XCTAssertEqual(pagina.entradas.count, 3, "La entrada sin id se salta")
        XCTAssertEqual(pagina.entradas[0].id, "t1")
        XCTAssertFalse(pagina.entradas[0].usado)
        XCTAssertTrue(pagina.entradas[1].usado)
        XCTAssertTrue(pagina.entradas[2].usado, "«u» minúscula también es usado")
        XCTAssertEqual(pagina.entradas[2].claveFirma, "clave-del-boleto")
        XCTAssertNil(pagina.entradas[0].claveFirma)
        XCTAssertNil(pagina.siguiente, "nextCursor null = última página")
    }

    func testLaPaginaTraeElCursorDeLaSiguiente() throws {
        let json = "{\"eventId\":\"evt_1\",\"entries\":[],\"nextCursor\":\"abc123\",\"signature\":\"x\"}"
        let pagina = try PuertaSinRed.pagina(deJson: PuertaRonda2Ayuda.datos(json))
        XCTAssertEqual(pagina.siguiente, "abc123")
        XCTAssertTrue(pagina.entradas.isEmpty)
    }

    func testUnaRespuestaQueNoEsJsonLanza() {
        XCTAssertThrowsError(try PuertaSinRed.pagina(deJson: PuertaRonda2Ayuda.datos("no es json")))
        XCTAssertThrowsError(try PuertaSinRed.resultadoSync(deJson: PuertaRonda2Ayuda.datos("[1,2]")))
    }

    func testResultadoDeSincronizar() throws {
        let json = """
        {"received":4,"accepted":["a","b","c"],
         "conflicts":[{"ticketId":"d","firstScanAt":"2027-01-15T07:59:00.000Z","firstScanBy":"Puerta 2"}],
         "rejected":[]}
        """
        let r = try PuertaSinRed.resultadoSync(deJson: PuertaRonda2Ayuda.datos(json))
        XCTAssertEqual(r.aceptados, 3)
        XCTAssertEqual(r.rechazados, 0)
        XCTAssertEqual(r.conflictos.count, 1)
        XCTAssertEqual(r.conflictos[0].ticketId, "d")
        XCTAssertEqual(r.conflictos[0].primerEscaneo, "2027-01-15T07:59:00.000Z")
        XCTAssertEqual(r.conflictos[0].primerEscaneoPor, "Puerta 2")
    }

    func testCuerpoDeSincronizacion() throws {
        let lote = [
            EscaneoLocal(ms: PuertaRonda2Ayuda.ahoraMs, ticketId: "t1", modo: .entrada, zoneId: "zona-1"),
            EscaneoLocal(ms: PuertaRonda2Ayuda.ahoraMs + 1_500, ticketId: "t2", modo: .salida),
        ]
        let cuerpo = PuertaSinRed.cuerpoDeSincronizacion(lote)
        XCTAssertEqual(cuerpo["channel"] as? String, "MOBILE")
        let escaneos = try XCTUnwrap(cuerpo["scans"] as? [[String: Any]])
        XCTAssertEqual(escaneos.count, 2)
        XCTAssertEqual(escaneos[0]["ticketId"] as? String, "t1")
        XCTAssertEqual(escaneos[0]["scannedAt"] as? String, "2027-01-15T08:00:00.000Z")
        XCTAssertEqual(escaneos[0]["mode"] as? String, "ENTRY")
        XCTAssertEqual(escaneos[0]["zoneId"] as? String, "zona-1")
        XCTAssertEqual(escaneos[1]["scannedAt"] as? String, "2027-01-15T08:00:01.500Z")
        XCTAssertEqual(escaneos[1]["mode"] as? String, "EXIT")
        XCTAssertNil(escaneos[1]["zoneId"], "Sin zona no se manda la llave")
    }

    func testLosLotesSonDeMaximo500() {
        func cola(_ n: Int) -> [EscaneoLocal] {
            (0..<n).map { (i: Int) -> EscaneoLocal in
                EscaneoLocal(ms: Int64(i), ticketId: "t\(i)", modo: .entrada)
            }
        }
        XCTAssertEqual(PuertaSinRed.partirEnLotes(cola(1203)).map { (l: [EscaneoLocal]) -> Int in l.count }, [500, 500, 203])
        XCTAssertEqual(PuertaSinRed.partirEnLotes(cola(500)).map { (l: [EscaneoLocal]) -> Int in l.count }, [500])
        XCTAssertTrue(PuertaSinRed.partirEnLotes(cola(0)).isEmpty)
        XCTAssertEqual(PuertaSinRed.loteMaximo, 500)
    }

    func testLeerElQr() throws {
        let qr = try XCTUnwrap(PuertaSinRed.leerQr(PuertaRonda2Ayuda.qr("t1", evento: "evt_9", firma: "v2.ff")))
        XCTAssertEqual(qr.ticketId, "t1")
        XCTAssertEqual(qr.eventId, "evt_9")
        XCTAssertEqual(qr.firma, "v2.ff")
        XCTAssertNil(PuertaSinRed.leerQr("BT-ABC123"), "Un código escrito no es un QR")
        XCTAssertNil(PuertaSinRed.leerQr("{\"v\":2,\"t\":\"t1\"}"), "Sin función no vale")
        XCTAssertNil(PuertaSinRed.leerQr("{no es json"))
    }

    func testElEscaneoLocalIdaYVuelta() throws {
        let e = EscaneoLocal(ms: 1_800_000_123_456, ticketId: "tkt_1", modo: .salida, zoneId: "z1")
        let linea = e.enLinea()
        XCTAssertEqual(linea, "1800000123456|tkt_1|S|z1")
        XCTAssertEqual(EscaneoLocal.deLinea(linea), e)
        let sinZona = EscaneoLocal(ms: 5, ticketId: "t", modo: .entrada)
        XCTAssertEqual(EscaneoLocal.deLinea(sinZona.enLinea()), sinZona)
        XCTAssertNil(EscaneoLocal.deLinea("basura"))
        XCTAssertNil(EscaneoLocal.deLinea("1|t|X|"))
        XCTAssertNil(EscaneoLocal.deLinea("abc|t|E|"))
        XCTAssertNil(EscaneoLocal.deLinea("1||E|"))
    }

    func testRutasDeLaListaYLaSincronia() {
        XCTAssertEqual(CuerpoPuerta.rutaSincronia, "access/scans/sync")
        XCTAssertEqual(CuerpoPuerta.rutaLista("evt_1"), "access/events/evt_1/manifest")
        XCTAssertEqual(CuerpoPuerta.rutaLista("a b/c"), "access/events/a%20b%2Fc/manifest")
    }
}

// MARK: Validación en el teléfono

final class PuertaRonda2ValidacionTests: XCTestCase {
    private let ahora = PuertaRonda2Ayuda.ahoraMs

    private func lista() -> ValidadorLocal {
        PuertaRonda2Ayuda.validador([
            PuertaRonda2Ayuda.entrada("tkt_sin_usar_01"),
            PuertaRonda2Ayuda.entrada("tkt_usado_0002", usado: true),
            PuertaRonda2Ayuda.entrada("tkt_sin_usar_03"),
        ])
    }

    func testUnPaseSinUsarEntraYQuedaParaLaCola() throws {
        let v = lista().validar(PuertaRonda2Ayuda.qr("tkt_sin_usar_01"), modo: .entrada, ahoraMs: ahora)
        let (accion, boleto) = try PuertaRonda2Ayuda.pase(v)
        XCTAssertEqual(accion, .entrada)
        XCTAssertEqual(boleto.codigo, ReglasPuerta.codigoLegible("tkt_sin_usar_01"), "Sin señal solo se sabe el id: se enseña con el formato único BT-XXXXXX")
        XCTAssertEqual(boleto.codigo, "BT-USAR01")
        XCTAssertNil(boleto.titular, "La lista del teléfono no trae el nombre")
        let escaneo = try XCTUnwrap(v.escaneo)
        XCTAssertEqual(escaneo.ticketId, "tkt_sin_usar_01")
        XCTAssertEqual(escaneo.modo, .entrada)
        XCTAssertEqual(escaneo.ms, ahora)
        XCTAssertFalse(v.firmaVerificada, "La lista de hoy no trae la clave: la firma no se comprueba")
    }

    func testElMismoBoletoDosVecesYaEntroYNoVuelveALaCola() throws {
        let validador = lista()
        _ = validador.validar(PuertaRonda2Ayuda.qr("tkt_sin_usar_01"), modo: .entrada, ahoraMs: ahora)
        let segundo = validador.validar(
            PuertaRonda2Ayuda.qr("tkt_sin_usar_01"), modo: .entrada, ahoraMs: ahora + 4 * 60_000
        )
        let r = try PuertaRonda2Ayuda.rechazo(segundo)
        XCTAssertEqual(r.titulo, "REVISA")
        XCTAssertNotNil(r.decidir, "Sin la clave decide el personal")
        XCTAssertTrue(r.yaEntro)
        XCTAssertTrue(r.sinRed, "Lo decidió el teléfono")
        XCTAssertFalse(r.reintentable)
        XCTAssertTrue(r.detalle.contains("hace 4 min"), "Dice cuándo entró: \(r.detalle)")
        XCTAssertNil(segundo.escaneo, "Un rechazo no entra a la cola")
    }

    func testUnBoletoYaUsadoAlDescargarNoEntra() throws {
        let v = lista().validar(PuertaRonda2Ayuda.qr("tkt_usado_0002"), modo: .entrada, ahoraMs: ahora)
        let r = try PuertaRonda2Ayuda.rechazo(v)
        XCTAssertEqual(r.titulo, "YA ENTRÓ")
        XCTAssertTrue(r.detalle.contains("ya estaba usado"))
        XCTAssertNil(v.escaneo)
    }

    func testSalirSinEstarDentroSeRechaza() throws {
        let v = lista().validar(PuertaRonda2Ayuda.qr("tkt_sin_usar_01"), modo: .salida, ahoraMs: ahora)
        let r = try PuertaRonda2Ayuda.rechazo(v)
        XCTAssertEqual(r.titulo, "NO ESTÁ DENTRO")
        XCTAssertNil(v.escaneo)
    }

    func testEntrarSalirYReingresar() throws {
        let validador = lista()
        let entro = validador.validar(PuertaRonda2Ayuda.qr("tkt_sin_usar_01"), modo: .entrada, ahoraMs: ahora)
        XCTAssertEqual(try PuertaRonda2Ayuda.pase(entro).0, .entrada)

        let salio = validador.validar(PuertaRonda2Ayuda.qr("tkt_sin_usar_01"), modo: .salida, ahoraMs: ahora + 60_000)
        XCTAssertEqual(try PuertaRonda2Ayuda.pase(salio).0, .salida)
        XCTAssertEqual(salio.escaneo?.modo, .salida)

        let volvio = validador.validar(PuertaRonda2Ayuda.qr("tkt_sin_usar_01"), modo: .entrada, ahoraMs: ahora + 120_000)
        XCTAssertEqual(try PuertaRonda2Ayuda.pase(volvio).0, .reingreso)
        XCTAssertEqual(volvio.escaneo?.modo, .entrada)
    }

    func testUnBoletoUsadoAlDescargarPuedeSalir() throws {
        let v = lista().validar(PuertaRonda2Ayuda.qr("tkt_usado_0002"), modo: .salida, ahoraMs: ahora)
        XCTAssertEqual(try PuertaRonda2Ayuda.pase(v).0, .salida)
    }

    func testUnBoletoDeOtraFuncion() throws {
        let v = lista().validar(
            PuertaRonda2Ayuda.qr("tkt_sin_usar_01", evento: "evt_otra"), modo: .entrada, ahoraMs: ahora
        )
        let r = try PuertaRonda2Ayuda.rechazo(v)
        XCTAssertEqual(r.titulo, "OTRA FUNCIÓN")
        XCTAssertNil(v.escaneo)
    }

    func testUnBoletoQueNoEstaEnLaLista() throws {
        let v = lista().validar(PuertaRonda2Ayuda.qr("tkt_inventado"), modo: .entrada, ahoraMs: ahora)
        let r = try PuertaRonda2Ayuda.rechazo(v)
        XCTAssertEqual(r.titulo, "NO ESTÁ EN LA LISTA")
        XCTAssertEqual(r.codigoBoleto, "tkt_inventado")
    }

    func testUnCodigoEscritoSinSenalEsUnAviso() throws {
        let v = lista().validar("BT-ABC123", modo: .entrada, ahoraMs: ahora)
        guard case .aviso(let aviso) = v.resultado else {
            XCTFail("Se esperaba un aviso")
            return
        }
        XCTAssertEqual(aviso.titulo, "SIN SEÑAL")
        XCTAssertEqual(aviso.tipo, .sinSenal)
        XCTAssertNil(v.escaneo)
    }

    func testLoEscaneadoAntesEnElTelefonoManda() throws {
        let validador = lista()
        validador.aplicar([EscaneoLocal(ms: ahora - 60_000, ticketId: "tkt_sin_usar_03", modo: .entrada)])
        let v = validador.validar(PuertaRonda2Ayuda.qr("tkt_sin_usar_03"), modo: .entrada, ahoraMs: ahora)
        XCTAssertEqual(try PuertaRonda2Ayuda.rechazo(v).titulo, "REVISA")
        XCTAssertNotNil(try PuertaRonda2Ayuda.rechazo(v).decidir)
    }

    func testAplicarElRegistroEnDesordenUsaElMasNuevo() throws {
        let validador = lista()
        validador.aplicar([
            EscaneoLocal(ms: ahora - 10_000, ticketId: "tkt_sin_usar_03", modo: .salida),
            EscaneoLocal(ms: ahora - 60_000, ticketId: "tkt_sin_usar_03", modo: .entrada),
        ])
        // El último fue una salida: está afuera y puede reingresar.
        let v = validador.validar(PuertaRonda2Ayuda.qr("tkt_sin_usar_03"), modo: .entrada, ahoraMs: ahora)
        XCTAssertEqual(try PuertaRonda2Ayuda.pase(v).0, .reingreso)
    }

    // MARK: Firma (cuando la lista traiga la clave del boleto)

    private func conClave() -> ValidadorLocal {
        PuertaRonda2Ayuda.validador([
            PuertaRonda2Ayuda.entrada("tkt_firmado_01", clave: PuertaRonda2Ayuda.claveDePrueba),
        ])
    }

    private func firma(ventana: Int64) throws -> String {
        let hex = try RotatingTicketCode.sign(
            signingKeyHex: PuertaRonda2Ayuda.claveDePrueba, ticketId: "tkt_firmado_01",
            eventId: "evt_1", window: ventana
        )
        return "v2." + hex
    }

    func testLaFirmaDeLaVentanaActualYDeLaAnteriorValen() throws {
        let ventana = RotatingTicketCode.windowAt(ahora)

        let actual = conClave().validar(
            PuertaRonda2Ayuda.qr("tkt_firmado_01", firma: try firma(ventana: ventana)), modo: .entrada, ahoraMs: ahora
        )
        XCTAssertEqual(try PuertaRonda2Ayuda.pase(actual).0, .entrada)
        XCTAssertTrue(actual.firmaVerificada)

        let anterior = conClave().validar(
            PuertaRonda2Ayuda.qr("tkt_firmado_01", firma: try firma(ventana: ventana - 1)), modo: .entrada, ahoraMs: ahora
        )
        XCTAssertEqual(try PuertaRonda2Ayuda.pase(anterior).0, .entrada)
        XCTAssertTrue(anterior.firmaVerificada)
    }

    func testUnaFirmaVencidaOInventadaSeRechaza() throws {
        let ventana = RotatingTicketCode.windowAt(ahora)

        let vencida = conClave().validar(
            PuertaRonda2Ayuda.qr("tkt_firmado_01", firma: try firma(ventana: ventana - 3)), modo: .entrada, ahoraMs: ahora
        )
        XCTAssertEqual(try PuertaRonda2Ayuda.rechazo(vencida).titulo, "QR VENCIDO O FALSO", "45 s atrás ya no vale")
        XCTAssertNil(vencida.escaneo)

        let inventada = conClave().validar(
            PuertaRonda2Ayuda.qr("tkt_firmado_01", firma: "v2.00000000000000000000000000000000"),
            modo: .entrada, ahoraMs: ahora
        )
        XCTAssertEqual(try PuertaRonda2Ayuda.rechazo(inventada).titulo, "QR VENCIDO O FALSO")
    }

    func testSinClaveLaFirmaNoSeComprueba() throws {
        let v = lista().validar(
            PuertaRonda2Ayuda.qr("tkt_sin_usar_01", firma: "v2.cualquier-cosa"), modo: .entrada, ahoraMs: ahora
        )
        XCTAssertEqual(try PuertaRonda2Ayuda.pase(v).0, .entrada)
        XCTAssertFalse(v.firmaVerificada)
    }
}

// MARK: Archivos en el teléfono

final class PuertaRonda2AlmacenTests: XCTestCase {

    func testLaListaYSuMetaSobrevivenAReabrir() throws {
        let carpeta = PuertaRonda2Ayuda.carpetaTemporal(self)
        let entradas = [
            PuertaRonda2Ayuda.entrada("t1"),
            PuertaRonda2Ayuda.entrada("t2", usado: true),
            PuertaRonda2Ayuda.entrada("t3", clave: "claveabc"),
        ]
        // Las claves solo se guardan con su hora de borrado: la meta trae el vencimiento.
        let meta = PuertaRonda2Ayuda.meta(clavesVencenMs: PuertaRonda2Ayuda.ahoraMs + 3_600_000)
        try AlmacenSinRed(carpeta: carpeta).guardarLista(entradas, meta: meta)

        let reabierto = AlmacenSinRed(carpeta: carpeta)
        XCTAssertEqual(reabierto.meta(), meta)
        let mapa = reabierto.cargarLista()
        XCTAssertEqual(mapa.count, 3)
        XCTAssertEqual(mapa["t1"], entradas[0])
        XCTAssertEqual(mapa["t2"]?.usado, true)
        XCTAssertEqual(mapa["t3"]?.claveFirma, "claveabc")
    }

    func testUnaListaNuevaReemplazaALaVieja() throws {
        let carpeta = PuertaRonda2Ayuda.carpetaTemporal(self)
        let almacen = AlmacenSinRed(carpeta: carpeta)
        try almacen.guardarLista([PuertaRonda2Ayuda.entrada("viejo")], meta: PuertaRonda2Ayuda.meta(total: 1))
        try almacen.guardarLista(
            [PuertaRonda2Ayuda.entrada("nuevo1"), PuertaRonda2Ayuda.entrada("nuevo2")],
            meta: PuertaRonda2Ayuda.meta(total: 2)
        )
        let mapa = almacen.cargarLista()
        XCTAssertNil(mapa["viejo"])
        XCTAssertEqual(Set(mapa.keys), Set(["nuevo1", "nuevo2"]))
        XCTAssertEqual(almacen.meta()?.total, 2)
    }

    func testSinNadaGuardadoTodoVieneVacio() {
        let almacen = AlmacenSinRed(carpeta: PuertaRonda2Ayuda.carpetaTemporal(self))
        XCTAssertNil(almacen.meta())
        XCTAssertTrue(almacen.cargarLista().isEmpty)
        XCTAssertTrue(almacen.cola().isEmpty)
        XCTAssertTrue(almacen.registro().isEmpty)
        XCTAssertTrue(almacen.conflictos().isEmpty)
    }

    func testLaColaSeGuardaEnOrdenYSobreviveAReabrir() {
        let carpeta = PuertaRonda2Ayuda.carpetaTemporal(self)
        let almacen = AlmacenSinRed(carpeta: carpeta)
        let uno = EscaneoLocal(ms: 1_000, ticketId: "t1", modo: .entrada)
        let dos = EscaneoLocal(ms: 2_000, ticketId: "t2", modo: .entrada, zoneId: "z")
        let tres = EscaneoLocal(ms: 3_000, ticketId: "t1", modo: .salida)
        almacen.anotar(uno)
        almacen.anotar(dos)
        almacen.anotar(tres)

        let reabierto = AlmacenSinRed(carpeta: carpeta)
        XCTAssertEqual(reabierto.cola(), [uno, dos, tres])
        XCTAssertEqual(reabierto.registro(), [uno, dos, tres])
    }

    func testQuitarDeLaColaSoloQuitaLosEnviadosYNoTocaElRegistro() {
        let almacen = AlmacenSinRed(carpeta: PuertaRonda2Ayuda.carpetaTemporal(self))
        let uno = EscaneoLocal(ms: 1, ticketId: "t1", modo: .entrada)
        let dos = EscaneoLocal(ms: 2, ticketId: "t2", modo: .entrada)
        let tres = EscaneoLocal(ms: 3, ticketId: "t3", modo: .entrada)
        [uno, dos, tres].forEach { (e: EscaneoLocal) in almacen.anotar(e) }

        almacen.quitarDeCola(2)
        XCTAssertEqual(almacen.cola(), [tres])
        XCTAssertEqual(almacen.registro().count, 3, "El registro recuerda quién está dentro aunque ya se haya enviado")

        almacen.quitarDeCola(1)
        XCTAssertTrue(almacen.cola().isEmpty)

        almacen.reiniciarRegistro()
        XCTAssertTrue(almacen.registro().isEmpty)
    }

    func testLosConflictosSeGuardanYSeLimpian() {
        let almacen = AlmacenSinRed(carpeta: PuertaRonda2Ayuda.carpetaTemporal(self))
        let conflicto = ConflictoSync(ticketId: "t9", primerEscaneo: "2027-01-15T07:59:00.000Z", primerEscaneoPor: "Puerta 2")
        let sinDatos = ConflictoSync(ticketId: "t10", primerEscaneo: nil, primerEscaneoPor: nil)
        almacen.anotarConflictos([conflicto, sinDatos])
        XCTAssertEqual(almacen.conflictos(), [conflicto, sinDatos])
        almacen.limpiarConflictos()
        XCTAssertTrue(almacen.conflictos().isEmpty)
    }

    func testLaCarpetaNuncaSaleDeSuLugar() {
        XCTAssertEqual(AlmacenSinRed.nombreSeguro("../../etc/passwd"), "etcpasswd")
        XCTAssertEqual(AlmacenSinRed.nombreSeguro("evt_1-ab"), "evt_1-ab")
        XCTAssertEqual(AlmacenSinRed.nombreSeguro("/./"), "sin-id")
        let carpeta = AlmacenSinRed.carpetaDe(usuarioId: "usr 1", eventId: "../evt")
        XCTAssertEqual(carpeta.lastPathComponent, "evt")
        XCTAssertEqual(carpeta.deletingLastPathComponent().lastPathComponent, "usr1")
    }
}

// MARK: Motor: lista + validador + cola + sincronía

@MainActor
final class PuertaRonda2MotorTests: XCTestCase {
    private let ahora = PuertaRonda2Ayuda.ahoraMs

    private func motor(_ carpeta: URL) -> MotorSinRedPuerta {
        MotorSinRedPuerta(eventId: "evt_1", almacen: AlmacenSinRed(carpeta: carpeta))
    }

    private func entradas() -> [EntradaManifiesto] {
        [PuertaRonda2Ayuda.entrada("t1"), PuertaRonda2Ayuda.entrada("t2"), PuertaRonda2Ayuda.entrada("t3", usado: true)]
    }

    func testSinListaNoSePuedeValidarEnElTelefono() {
        let m = motor(PuertaRonda2Ayuda.carpetaTemporal(self))
        XCTAssertFalse(m.tieneLista)
        XCTAssertNil(m.validar(PuertaRonda2Ayuda.qr("t1"), modo: .entrada, ahoraMs: ahora))
        XCTAssertEqual(m.pendientes(), 0)
    }

    func testInstalarLaListaYValidarDejaElEscaneoEnLaCola() async throws {
        let m = motor(PuertaRonda2Ayuda.carpetaTemporal(self))
        try await m.instalarLista(entradas(), meta: PuertaRonda2Ayuda.meta())
        XCTAssertTrue(m.tieneLista)
        XCTAssertEqual(m.meta, PuertaRonda2Ayuda.meta())

        let v = try XCTUnwrap(m.validar(PuertaRonda2Ayuda.qr("t1"), modo: .entrada, ahoraMs: ahora))
        XCTAssertEqual(try PuertaRonda2Ayuda.pase(v).0, .entrada)
        XCTAssertEqual(m.pendientes(), 1)
    }

    func testElMismoBoletoNoEntraDosVecesALaCola() async throws {
        let m = motor(PuertaRonda2Ayuda.carpetaTemporal(self))
        try await m.instalarLista(entradas(), meta: PuertaRonda2Ayuda.meta())
        _ = m.validar(PuertaRonda2Ayuda.qr("t1"), modo: .entrada, ahoraMs: ahora)
        let segundo = try XCTUnwrap(m.validar(PuertaRonda2Ayuda.qr("t1"), modo: .entrada, ahoraMs: ahora + 5_000))
        XCTAssertEqual(try PuertaRonda2Ayuda.rechazo(segundo).titulo, "REVISA")
        XCTAssertNotNil(try PuertaRonda2Ayuda.rechazo(segundo).decidir)
        XCTAssertEqual(m.pendientes(), 1, "El duplicado se rechaza y no se manda")
    }

    func testLaColaGuardaElOrdenDeLosEscaneos() async throws {
        let carpeta = PuertaRonda2Ayuda.carpetaTemporal(self)
        let m = motor(carpeta)
        try await m.instalarLista(entradas(), meta: PuertaRonda2Ayuda.meta())
        _ = m.validar(PuertaRonda2Ayuda.qr("t1"), modo: .entrada, ahoraMs: ahora)
        _ = m.validar(PuertaRonda2Ayuda.qr("t2"), modo: .entrada, ahoraMs: ahora + 1_000)
        _ = m.validar(PuertaRonda2Ayuda.qr("t1"), modo: .salida, ahoraMs: ahora + 2_000)

        let cola = AlmacenSinRed(carpeta: carpeta).cola()
        XCTAssertEqual(cola.map { (e: EscaneoLocal) -> String in e.ticketId }, ["t1", "t2", "t1"])
        XCTAssertEqual(cola.map { (e: EscaneoLocal) -> ModoPuerta in e.modo }, [.entrada, .entrada, .salida])
        XCTAssertEqual(cola.map { (e: EscaneoLocal) -> Int64 in e.ms }, [ahora, ahora + 1_000, ahora + 2_000])
    }

    func testAlReabrirLaAppSeRecuperaTodo() async throws {
        let carpeta = PuertaRonda2Ayuda.carpetaTemporal(self)
        let primero = motor(carpeta)
        try await primero.instalarLista(entradas(), meta: PuertaRonda2Ayuda.meta())
        _ = primero.validar(PuertaRonda2Ayuda.qr("t1"), modo: .entrada, ahoraMs: ahora)
        _ = primero.validar(PuertaRonda2Ayuda.qr("t2"), modo: .entrada, ahoraMs: ahora + 1_000)

        let reabierto = motor(carpeta)
        XCTAssertFalse(reabierto.tieneLista)
        let disco = await reabierto.cargarDeDisco()
        XCTAssertEqual(disco.meta, PuertaRonda2Ayuda.meta())
        XCTAssertEqual(disco.pendientes, 2)
        XCTAssertTrue(reabierto.tieneLista)

        // Lo escaneado antes del cierre se recuerda: t1 ya entró.
        let repetido = try XCTUnwrap(reabierto.validar(PuertaRonda2Ayuda.qr("t1"), modo: .entrada, ahoraMs: ahora + 9_000))
        XCTAssertEqual(try PuertaRonda2Ayuda.rechazo(repetido).titulo, "REVISA")
        XCTAssertNotNil(try PuertaRonda2Ayuda.rechazo(repetido).decidir)
        XCTAssertEqual(reabierto.pendientes(), 2)
    }

    func testUnaListaDeOtraFuncionNoSeUsa() async throws {
        let carpeta = PuertaRonda2Ayuda.carpetaTemporal(self)
        let otra = MotorSinRedPuerta(eventId: "evt_otra", almacen: AlmacenSinRed(carpeta: carpeta))
        try await otra.instalarLista(entradas(), meta: PuertaRonda2Ayuda.meta("evt_otra"))

        let m = motor(carpeta)
        let disco = await m.cargarDeDisco()
        XCTAssertNil(disco.meta)
        XCTAssertFalse(m.tieneLista)
    }

    func testSincronizarConExitoVaciaLaColaYGuardaLosConflictos() async throws {
        let carpeta = PuertaRonda2Ayuda.carpetaTemporal(self)
        let m = motor(carpeta)
        try await m.instalarLista(entradas(), meta: PuertaRonda2Ayuda.meta())
        _ = m.validar(PuertaRonda2Ayuda.qr("t1"), modo: .entrada, ahoraMs: ahora)
        _ = m.validar(PuertaRonda2Ayuda.qr("t2"), modo: .entrada, ahoraMs: ahora + 1_000)
        XCTAssertEqual(m.pendientes(), 2)

        let conflicto = ConflictoSync(ticketId: "t2", primerEscaneo: "2027-01-15T07:59:00.000Z", primerEscaneoPor: "Puerta 2")
        var recibido: [[EscaneoLocal]] = []
        let resumen = await m.sincronizar { (lote: [EscaneoLocal]) async throws -> ResultadoSync in
            recibido.append(lote)
            return ResultadoSync(aceptados: 1, conflictos: [conflicto], rechazados: 0)
        }

        XCTAssertNil(resumen.error)
        XCTAssertEqual(recibido.count, 1)
        XCTAssertEqual(recibido[0].map { (e: EscaneoLocal) -> String in e.ticketId }, ["t1", "t2"])
        XCTAssertEqual(resumen.enviados, 2)
        XCTAssertEqual(resumen.aceptados, 1)
        XCTAssertEqual(resumen.pendientes, 0)
        XCTAssertEqual(m.pendientes(), 0)
        XCTAssertEqual(m.conflictos(), [conflicto])

        m.descartarConflictos()
        XCTAssertTrue(m.conflictos().isEmpty)
    }

    func testSincronizarConFalloDejaLaColaIntacta() async throws {
        let m = motor(PuertaRonda2Ayuda.carpetaTemporal(self))
        try await m.instalarLista(entradas(), meta: PuertaRonda2Ayuda.meta())
        _ = m.validar(PuertaRonda2Ayuda.qr("t1"), modo: .entrada, ahoraMs: ahora)
        _ = m.validar(PuertaRonda2Ayuda.qr("t2"), modo: .entrada, ahoraMs: ahora + 1_000)

        let resumen = await m.sincronizar { (_: [EscaneoLocal]) async throws -> ResultadoSync in
            throw PuertaSinRed.Fallo.respuestaInvalida
        }
        XCTAssertNotNil(resumen.error)
        XCTAssertEqual(resumen.enviados, 0)
        XCTAssertEqual(resumen.pendientes, 2)
        XCTAssertEqual(m.pendientes(), 2, "Si no llegó, se vuelve a intentar con lo mismo")
    }

    func testSincronizarSinNadaPendienteNoLlamaAlServidor() async {
        let m = motor(PuertaRonda2Ayuda.carpetaTemporal(self))
        var llamadas = 0
        let resumen = await m.sincronizar { (_: [EscaneoLocal]) async throws -> ResultadoSync in
            llamadas += 1
            return ResultadoSync(aceptados: 0, conflictos: [], rechazados: 0)
        }
        XCTAssertEqual(llamadas, 0)
        XCTAssertEqual(resumen.enviados, 0)
        XCTAssertNil(resumen.error)
    }

    func testSincronizarPorLotesDejaLoQueNoLlego() async {
        let almacen = AlmacenSinRed(carpeta: PuertaRonda2Ayuda.carpetaTemporal(self))
        for i in 0..<1203 {
            almacen.anotar(EscaneoLocal(ms: Int64(i), ticketId: "t\(i)", modo: .entrada))
        }
        let m = MotorSinRedPuerta(eventId: "evt_1", almacen: almacen)
        var llamadas = 0
        var tamanos: [Int] = []
        let resumen = await m.sincronizar { (lote: [EscaneoLocal]) async throws -> ResultadoSync in
            llamadas += 1
            tamanos.append(lote.count)
            // El segundo lote falla (se cae la señal a medias).
            if llamadas == 2 { throw PuertaSinRed.Fallo.respuestaInvalida }
            return ResultadoSync(aceptados: lote.count, conflictos: [], rechazados: 0)
        }
        XCTAssertEqual(tamanos, [500, 500])
        XCTAssertNotNil(resumen.error)
        XCTAssertEqual(resumen.enviados, 500)
        XCTAssertEqual(resumen.pendientes, 703)
        let cola = almacen.cola()
        XCTAssertEqual(cola.count, 703)
        XCTAssertEqual(cola.first?.ticketId, "t500", "Lo que ya llegó salió de la cola y lo demás sigue en orden")
    }
}

// MARK: Historial, cifras, banda, funciones y modo

final class PuertaRonda2SesionTests: XCTestCase {

    private func pase(_ id: Int, _ accion: AccionPuerta = .entrada) -> RegistroEscaneoPuerta {
        RegistroEscaneoPuerta(
            id: id, ms: Int64(id) * 1_000,
            resultado: .pase(accion, PuertaBoleto(codigo: "BT-\(id)")), sinRed: false
        )
    }

    func testElHistorialGuardaLosUltimos20ConElMasNuevoPrimero() {
        var historial = HistorialPuerta()
        XCTAssertTrue(historial.estaVacio)
        for i in 1...25 { historial.agregar(pase(i)) }
        XCTAssertEqual(HistorialPuerta.maximo, 20)
        XCTAssertEqual(historial.registros.count, 20)
        XCTAssertEqual(historial.registros.first?.id, 25)
        XCTAssertEqual(historial.registros.last?.id, 6)
        XCTAssertFalse(historial.estaVacio)
    }

    func testLasCifrasDeLaSesion() {
        var resumen = ResumenSesionPuerta()
        resumen.contar(.pase(.entrada, PuertaBoleto(codigo: "a")))
        resumen.contar(.pase(.reingreso, PuertaBoleto(codigo: "b")))
        resumen.contar(.pase(.salida, PuertaBoleto(codigo: "c")))
        resumen.contar(.rechazo(RechazoPuerta(titulo: "X", detalle: "Y")))
        resumen.contar(.aviso(AvisoPuerta(titulo: "SIN SEÑAL", detalle: "Y", tipo: .sinSenal)))
        XCTAssertEqual(resumen.escaneos, 4, "Un aviso no cuenta: el boleto no se marcó")
        XCTAssertEqual(resumen.entradas, 2, "El reingreso cuenta como entrada")
        XCTAssertEqual(resumen.salidas, 1)
        XCTAssertEqual(resumen.rechazos, 1)
    }

    func testElRechazoYElAvisoNoSeCierranSolosYElPaseLimpioSi() {
        let rechazo = ResultadoPuerta.rechazo(RechazoPuerta(titulo: "X", detalle: "Y"))
        XCTAssertNil(rechazo.segundosVisible)
        // Ronda 2 (PU-16): el pase limpio se cierra solo en 1.5 s; con nota se queda 4 s.
        XCTAssertEqual(ResultadoPuerta.pase(.entrada, PuertaBoleto(codigo: "a")).segundosVisible, 1.5)
        XCTAssertEqual(ResultadoPuerta.pase(.entrada, PuertaBoleto(codigo: "a", nota: "INAPAM")).segundosVisible, 4)
        // El aviso espera el toque: la falla no es del boleto y nadie debe pasarla de largo.
        XCTAssertNil(ResultadoPuerta.aviso(AvisoPuerta(titulo: "X", detalle: "Y", tipo: .otro)).segundosVisible)
    }

    func testUnVeredictoValidadoEnElTelefonoLoDice() {
        let local = VeredictoPuerta(
            id: 1, resultado: .pase(.entrada, PuertaBoleto(codigo: "a")), validadoEnTelefono: true
        )
        XCTAssertTrue(local.sinRed)
        XCTAssertFalse(local.firmaVerificada)
        XCTAssertTrue(local.textoParaVoz.contains("sin señal"))

        let rechazoLocal = VeredictoPuerta(
            id: 2, resultado: .rechazo(RechazoPuerta(titulo: "X", detalle: "Y", sinRed: true))
        )
        XCTAssertTrue(rechazoLocal.sinRed, "Un rechazo del teléfono también viene sin señal")

        let normal = VeredictoPuerta(id: 3, resultado: .pase(.entrada, PuertaBoleto(codigo: "a")))
        XCTAssertFalse(normal.sinRed)
        XCTAssertFalse(normal.textoParaVoz.contains("sin señal"))
    }

    func testLaBandaDeSenalPorPrioridad() {
        let meta = PuertaRonda2Ayuda.meta()
        let conLista = EstadoListaPuerta.lista(meta)

        XCTAssertNil(BandaSinRedPuerta.para(
            hayRed: true, lista: conLista, sincronizando: false, pendientes: 0, conflictos: 0
        ))
        XCTAssertEqual(
            BandaSinRedPuerta.para(hayRed: false, lista: conLista, sincronizando: false, pendientes: 3, conflictos: 0),
            .validandoEnTelefono
        )
        XCTAssertEqual(
            BandaSinRedPuerta.para(hayRed: false, lista: .sinDescargar, sincronizando: false, pendientes: 0, conflictos: 0),
            .sinListaSinSenal
        )
        XCTAssertEqual(
            BandaSinRedPuerta.para(hayRed: true, lista: .descargando(cargados: 400), sincronizando: false, pendientes: 0, conflictos: 0),
            .descargando(cargados: 400)
        )
        XCTAssertEqual(
            BandaSinRedPuerta.para(hayRed: true, lista: conLista, sincronizando: true, pendientes: 5, conflictos: 0),
            .sincronizando(pendientes: 5)
        )
        XCTAssertEqual(
            BandaSinRedPuerta.para(hayRed: true, lista: conLista, sincronizando: false, pendientes: 5, conflictos: 1),
            .porSincronizar(pendientes: 5)
        )
        XCTAssertEqual(
            BandaSinRedPuerta.para(hayRed: true, lista: conLista, sincronizando: false, pendientes: 0, conflictos: 2),
            .conflictos(cantidad: 2)
        )
        XCTAssertEqual(BandaSinRedPuerta.porSincronizar(pendientes: 5).textoBoton, "Sincronizar")
        XCTAssertEqual(BandaSinRedPuerta.conflictos(cantidad: 2).textoBoton, "Entendido")
        XCTAssertNil(BandaSinRedPuerta.validandoEnTelefono.textoBoton)
        XCTAssertTrue(BandaSinRedPuerta.validandoEnTelefono.texto.contains("Sin señal"))
    }

    // MARK: Elegir función

    func testElMomentoDeUnaFuncion() {
        let ahora = Date(timeIntervalSince1970: 1_800_000_000)   // 2027-01-15 02:00 en México
        func inicio(_ segundosDesdeAhora: Double) -> String {
            PuertaSinRed.isoDeMs(Int64((ahora.timeIntervalSince1970 + segundosDesdeAhora) * 1000))
        }
        XCTAssertEqual(MomentoFuncionPuerta.de(inicio: inicio(-3_600), ahora: ahora), .enCurso)
        XCTAssertEqual(MomentoFuncionPuerta.de(inicio: inicio(0), ahora: ahora), .enCurso)
        XCTAssertEqual(MomentoFuncionPuerta.de(inicio: inicio(8 * 3_600), ahora: ahora), .hoy, "10:00 de hoy en México")
        XCTAssertEqual(MomentoFuncionPuerta.de(inicio: inicio(2 * 86_400), ahora: ahora), .proxima)
        XCTAssertEqual(MomentoFuncionPuerta.de(inicio: inicio(-7 * 3_600), ahora: ahora), .pasada, "Ayer a las 19:00")
        XCTAssertEqual(MomentoFuncionPuerta.de(inicio: nil, ahora: ahora), .proxima)
        XCTAssertEqual(MomentoFuncionPuerta.enCurso.etiqueta, "En curso")
        XCTAssertEqual(MomentoFuncionPuerta.hoy.etiqueta, "Hoy")
        XCTAssertNil(MomentoFuncionPuerta.proxima.etiqueta)
        XCTAssertNil(MomentoFuncionPuerta.pasada.etiqueta)
    }

    func testLasFuncionesSeOrdenanEnCursoHoyYProximas() {
        let ahora = Date(timeIntervalSince1970: 1_800_000_000)
        func inicio(_ segundosDesdeAhora: Double) -> String {
            PuertaSinRed.isoDeMs(Int64((ahora.timeIntervalSince1970 + segundosDesdeAhora) * 1000))
        }
        let funciones = [
            PuertaFuncion(id: "lejos", titulo: "Lejos", inicio: inicio(5 * 86_400)),
            PuertaFuncion(id: "hoy", titulo: "Hoy tarde", inicio: inicio(8 * 3_600)),
            PuertaFuncion(id: "curso", titulo: "En curso", inicio: inicio(-3_600)),
            PuertaFuncion(id: "pasada", titulo: "Pasada", inicio: inicio(-3 * 86_400)),
            PuertaFuncion(id: "cerca", titulo: "Mañana", inicio: inicio(30 * 3_600)),
        ]
        let ids = MomentoFuncionPuerta.ordenar(funciones, ahora: ahora).map { (f: PuertaFuncion) -> String in f.id }
        XCTAssertEqual(ids, ["curso", "hoy", "cerca", "lejos", "pasada"])
    }

    // MARK: Modo Entrada / Salida

    private func boleto(_ estado: String) throws -> PuertaBoletoBuscado {
        let json = "{\"id\":\"t1\",\"code\":\"BT-1\",\"buyerName\":\"Ana López\",\"status\":\"\(estado)\"}"
        return try JSONDecoder().decode(PuertaBoletoBuscado.self, from: PuertaRonda2Ayuda.datos(json))
    }

    func testQueBoletoPuedePasarEnCadaModo() throws {
        let sinUsar = try boleto("SOLD")
        XCTAssertTrue(sinUsar.puedePasar(modo: .entrada))
        XCTAssertFalse(sinUsar.puedePasar(modo: .salida))
        XCTAssertEqual(sinUsar.textoDelBoton(modo: .entrada), "Dejar pasar")
        XCTAssertEqual(sinUsar.textoDelBoton(modo: .salida), "Todavía no entra")

        let usado = try boleto("USED")
        XCTAssertFalse(usado.puedePasar(modo: .entrada))
        XCTAssertTrue(usado.puedePasar(modo: .salida))
        XCTAssertEqual(usado.textoDelBoton(modo: .entrada), "Ya entró")
        XCTAssertEqual(usado.textoDelBoton(modo: .salida), "Registrar salida")

        let revendido = try boleto("RESOLD")
        XCTAssertFalse(revendido.puedePasar(modo: .entrada))
        XCTAssertFalse(revendido.puedePasar(modo: .salida))
        XCTAssertEqual(revendido.textoDelBoton(modo: .entrada), "Revendido: no pasa")

        let raro = try boleto("CANCELLED")
        XCTAssertFalse(raro.puedePasar(modo: .entrada))
        XCTAssertEqual(raro.textoDelBoton(modo: .entrada), "No válido")
    }

    func testElNombreDelTitularYaVienePuestoParaConfirmar() throws {
        XCTAssertEqual(try boleto("SOLD").nombreParaConfirmar, "Ana López")
        let sinNombre = try JSONDecoder().decode(
            PuertaBoletoBuscado.self,
            from: PuertaRonda2Ayuda.datos("{\"id\":\"t2\",\"code\":\"BT-2\",\"status\":\"SOLD\"}")
        )
        XCTAssertEqual(sinNombre.nombreParaConfirmar, "")
        XCTAssertFalse(sinNombre.puedeConfirmar)
    }

    func testElModoSeRecuerdaPorCuenta() throws {
        let nombre = "puerta-ronda2-" + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: nombre))
        addTeardownBlock { defaults.removePersistentDomain(forName: nombre) }

        let ana = PuertaLocal(usuarioId: "usr_ana", defaults: defaults)
        ana.guardarModo(.salida)
        XCTAssertEqual(PuertaLocal(usuarioId: "usr_ana", defaults: defaults).modo, .salida)
        XCTAssertEqual(PuertaLocal(usuarioId: "usr_luis", defaults: defaults).modo, .entrada)
    }

    @MainActor
    func testElModeloCambiaDeModoYAvisaSiNoHayRed() {
        let modelo = PuertaModelo()
        XCTAssertEqual(modelo.modo, .entrada)
        modelo.cambiarModo(.salida)
        XCTAssertEqual(modelo.modo, .salida)
        modelo.cambiarModo(.entrada)
        XCTAssertEqual(modelo.modo, .entrada)

        XCTAssertNil(modelo.banda, "Con red y nada que contar la banda no aparece")
        modelo.cambioDeRed(false)
        XCTAssertFalse(modelo.hayRed)
        XCTAssertEqual(modelo.banda, .sinListaSinSenal, "Sin red y sin lista no hay con qué validar")
        XCTAssertTrue(modelo.historial.estaVacio)
        XCTAssertEqual(modelo.resumen.escaneos, 0)
    }
}
