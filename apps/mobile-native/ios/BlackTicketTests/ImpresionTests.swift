import Network
import XCTest
@testable import BlackTicket

// Imprimir por la red contra una impresora de mentira en el mismo equipo, y cuándo un reintento es el mismo papel.

/// Impresora de mentira: contesta DLE EOT con `estados` y GS r 1 con `fin` (`nil` = no contesta).
private final class ImpresoraDeMentira: @unchecked Sendable {
    private let oyente: NWListener
    private let cola = DispatchQueue(label: "impresora.mentira")
    private var conexiones: [NWConnection] = []
    private var recibido: [UInt8] = []
    private let estados: [UInt8: UInt8]
    private let fin: UInt8?
    private let cuelgaEn: Int?

    init(estados: [UInt8: UInt8] = [4: 0x12, 2: 0x12], fin: UInt8? = 0, cuelgaEn: Int? = nil) throws {
        self.estados = estados
        self.fin = fin
        self.cuelgaEn = cuelgaEn
        oyente = try NWListener(using: .tcp)
    }

    func encender() async -> Int {
        oyente.newConnectionHandler = { (c: NWConnection) in
            self.conexiones.append(c)
            c.start(queue: self.cola)
            self.leer(c)
        }
        await withCheckedContinuation { (listo: CheckedContinuation<Void, Never>) in
            oyente.stateUpdateHandler = { (e: NWListener.State) in
                if case .ready = e {
                    self.oyente.stateUpdateHandler = nil
                    listo.resume()
                }
            }
            oyente.start(queue: cola)
        }
        return Int(oyente.port?.rawValue ?? 0)
    }

    func apagar() { oyente.cancel() }

    /// Lo recibido sin las preguntas de estado.
    var papel: Data { return cola.sync { Data(recibido) } }

    private func leer(_ c: NWConnection) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 4_096) { (datos, _, completo, error) in
            var bytes: [UInt8] = datos.map { Array($0) } ?? []
            while !bytes.isEmpty {
                if bytes.count >= 3, bytes[0] == 0x10, bytes[1] == 0x04 {
                    if let e = self.estados[bytes[2]] { self.contestar(c, e) }
                    bytes.removeFirst(3)
                } else if bytes.count >= 3, bytes[0] == 0x1D, bytes[1] == 0x72 {
                    if let fin = self.fin { self.contestar(c, fin) }
                    bytes.removeFirst(3)
                } else {
                    self.recibido.append(bytes.removeFirst())
                }
            }
            if let tope = self.cuelgaEn, self.recibido.count >= tope {
                c.forceCancel()
                return
            }
            if completo || error != nil { c.cancel() } else { self.leer(c) }
        }
    }

    private func contestar(_ c: NWConnection, _ byte: UInt8) {
        c.send(content: Data([byte]), completion: .contentProcessed { (_: NWError?) in })
    }
}

private final class ServidorDeMentira: ServidorDeImpresion, @unchecked Sendable {
    var llaves: [String] = []
    var avisos: [String] = []
    var puerto = 0
    var sinSenal = false
    var yaSalio: String?
    var falla: ApiError?

    func impresoras() async throws -> [Impresora] {
        if let falla { throw falla }
        return [Impresora(
            id: "i1", nombre: "Caja 1", ubicacion: nil, host: "127.0.0.1", puerto: 9100, perfil: "generica-80",
            activa: true, predeterminada: true, ultimoError: nil
        )]
    }
    func tiposDeImpresora() async throws -> [TipoDeImpresora] { return [] }
    func guardarImpresora(id: String?, nombre: String, host: String, puerto: Int, perfil: String) async throws -> Impresora {
        return try await impresoras()[0]
    }
    func hacerPredeterminada(impresoraId: String) async throws {}
    func quitarImpresora(id: String) async throws {}
    func prepararImpresion(
        llave: String, tipo: TipoDeImpresion, impresoraId: String, orderId: String?
    ) async throws -> TrabajoDeImpresion {
        llaves.append(llave)
        if sinSenal { throw ApiError.sinConexion }
        if let yaSalio {
            return TrabajoDeImpresion(id: "t", estado: yaSalio, boletos: 1, impresora: nil, consultaEstado: false, datos: nil)
        }
        return TrabajoDeImpresion(
            id: "t", estado: "PENDIENTE", boletos: 1, impresora: .init(host: "127.0.0.1", puerto: puerto),
            consultaEstado: false, datos: Data("BOLETO".utf8)
        )
    }
    func avisarImpresion(_ trabajo: TrabajoDeImpresion, resultado: ResultadoDeImpresion) async throws { avisos.append(resultado.estado) }
    func vecesImpresa(orderId: String) async throws -> Int { return 0 }
}

@MainActor
final class ImpresionTests: XCTestCase {
    private let red = ImpresoraRed(conectar: 2, permiso: 1, estado: 0.5, base: 2, porBoleto: 0)
    private let conFin = Data("BOLETO".utf8) + Data([0x1D, 0x72, 1])
    private var impresora: ImpresoraDeMentira?

    override func tearDown() {
        impresora?.apagar()
        impresora = nil
        super.tearDown()
    }

    private func mandar(_ i: ImpresoraDeMentira, consulta: Bool = true) async -> ResultadoDeImpresion {
        impresora?.apagar()
        impresora = i
        let puerto: Int = await i.encender()
        return await red.mandar(host: "127.0.0.1", puerto: puerto, datos: conFin, consultaEstado: consulta, boletos: 1)
    }

    func testSiElServidorNoSabeImprimirSoloAvisa() async {
        let servidor = ServidorDeMentira()
        let modelo = ImpresionModelo(servidor: servidor, red: red)
        servidor.falla = ApiError(
            codigo: 404, mensaje: "x", mensajeServidor: "Cannot GET /api/v1/taquilla/impresion", razon: nil,
            codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil
        )
        await modelo.cargar()
        XCTAssertTrue(modelo.faltaEnServidor)
        servidor.falla = .sinConexion
        await modelo.cargar()
        XCTAssertFalse(modelo.faltaEnServidor)
        XCTAssertNotNil(modelo.falloDeCarga)
    }

    func testConTodoEnOrdenSaleCompletoYConfirmado() async throws {
        let i = try ImpresoraDeMentira()
        let r = await mandar(i)
        XCTAssertEqual(r, .impresa(nil))
        XCTAssertEqual(i.papel, Data("BOLETO".utf8))
    }

    func testSinPapelOConLaTapaAbiertaNoMandaNiUnByte() async throws {
        let sinPapel = try ImpresoraDeMentira(estados: [4: 0x72])
        let r = await mandar(sinPapel)
        XCTAssertEqual(r, .fallo(ImpresoraRed.sinPapel))
        XCTAssertTrue(sinPapel.papel.isEmpty)
        let abierta = try ImpresoraDeMentira(estados: [4: 0x12, 2: 0x16])
        let t = await mandar(abierta)
        XCTAssertEqual(t, .fallo(ImpresoraRed.tapaAbierta))
        XCTAssertTrue(abierta.papel.isEmpty)
    }

    func testUnaImpresoraQueNoContestaEstadosImprimeIgual() async throws {
        let i = try ImpresoraDeMentira(estados: [:], fin: nil)
        let r = await mandar(i)
        XCTAssertEqual(r, .impresa(nil))
        XCTAssertEqual(i.papel, Data("BOLETO".utf8))
    }

    func testSiDejaDeContestarOCuelgaQuedaEnDuda() async throws {
        let muda = await mandar(try ImpresoraDeMentira(fin: nil))
        XCTAssertEqual(muda.estado, "INCIERTA")
        let cuelga = await mandar(try ImpresoraDeMentira(fin: nil, cuelgaEn: 3))
        XCTAssertEqual(cuelga.estado, "INCIERTA")
    }

    func testSiSeAcabaElPapelAlFinalLoAvisa() async throws {
        let r = await mandar(try ImpresoraDeMentira(fin: 0x0C))
        XCTAssertEqual(r, .impresa(ImpresoraRed.seAcaboElPapel))
    }

    func testApagadaYLuegoEncendidaEsElMismoPapel() async throws {
        let servidor = ServidorDeMentira()
        let i = try ImpresoraDeMentira()
        impresora = i
        let memoria = try XCTUnwrap(UserDefaults(suiteName: "impresion-\(UUID().uuidString)"))
        let modelo = ImpresionModelo(servidor: servidor, red: red, memoria: memoria)
        await modelo.cargar(orderId: "o1")

        servidor.puerto = 1
        await modelo.imprimir(orderId: "o1")
        guard case .noSalio = modelo.paso else { return XCTFail("apagada: \(modelo.paso)") }
        XCTAssertEqual(servidor.avisos, ["FALLO"], "el servidor lo sabe antes de poder reintentar")
        XCTAssertEqual(modelo.veces, 0)

        servidor.puerto = await i.encender()
        await modelo.imprimir(orderId: "o1")
        XCTAssertEqual(modelo.paso, .salio(aviso: nil))
        XCTAssertEqual(servidor.llaves[0], servidor.llaves[1], "el reintento lleva la misma llave")
        XCTAssertEqual(modelo.veces, 1)

        await modelo.imprimir(orderId: "o1")
        XCTAssertNotEqual(servidor.llaves[1], servidor.llaves[2], "otro papel lleva otra llave")
    }

    func testSinSenalConservaLaLlaveYLoDudosoNoSeDaPorBueno() async throws {
        let servidor = ServidorDeMentira()
        let memoria = try XCTUnwrap(UserDefaults(suiteName: "impresion-\(UUID().uuidString)"))
        let modelo = ImpresionModelo(servidor: servidor, red: red, memoria: memoria)
        await modelo.cargar()
        servidor.sinSenal = true
        await modelo.imprimir(orderId: "o1")
        servidor.sinSenal = false
        servidor.yaSalio = "INCIERTA"
        await modelo.imprimir(orderId: "o1")
        XCTAssertEqual(servidor.llaves[0], servidor.llaves[1])
        guard case .duda = modelo.paso else { return XCTFail("dudoso: \(modelo.paso)") }
    }

    func testLeeLaDireccionYElTrabajo() throws {
        XCTAssertEqual(ImpresionReglas.leerDireccion(" 192.168.1.50 ")?.puerto, 9100)
        XCTAssertEqual(ImpresionReglas.leerDireccion("caja.local:9101")?.puerto, 9101)
        for mala in ["", "http://192.168.1.50", "192.168.1.50:", "192.168.1.50:70000", "a b"] {
            XCTAssertNil(ImpresionReglas.leerDireccion(mala), mala)
        }
        let json = """
        {"id":"t1","estado":"PENDIENTE","copia":1,"boletos":2,"consultaEstado":true,"datos":"Qk8=",
         "impresora":{"id":"i1","nombre":"Caja 1","host":"192.168.1.50","puerto":9101}}
        """
        let t = try JSONDecoder().decode(TrabajoDeImpresion.self, from: Data(json.utf8))
        XCTAssertEqual(t.datos, Data("BO".utf8))
        XCTAssertEqual(t.impresora?.puerto, 9101)
        XCTAssertTrue(ImpresionReglas.puedeAdministrar(rol: "taquilla_supervisor"))
        XCTAssertFalse(ImpresionReglas.puedeAdministrar(rol: "TAQUILLA"))
    }

    /// Sin este texto iOS no enseña la alerta y la impresora nunca contesta.
    func testLaAppExplicaElPermisoDeRedLocal() {
        let texto = Bundle.main.object(forInfoDictionaryKey: "NSLocalNetworkUsageDescription") as? String
        XCTAssertFalse((texto ?? "").isEmpty)
    }
}
