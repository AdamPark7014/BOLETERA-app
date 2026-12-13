import XCTest
@testable import BlackTicket

/// Qué se borra del teléfono cuando el servidor da por eliminada la cuenta, y qué NO (lo que es del aparato).
final class LimpiezaLocalTests: XCTestCase {

    private var carpetas: [URL] = []
    private let nombreDeDefaults = "BlackTicketPruebasLimpieza"

    override func tearDown() {
        for carpeta in carpetas { try? FileManager.default.removeItem(at: carpeta) }
        carpetas = []
        UserDefaults(suiteName: nombreDeDefaults)?.removePersistentDomain(forName: nombreDeDefaults)
        super.tearDown()
    }

    private func carpetaNueva() throws -> URL {
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("limpieza-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        carpetas.append(url)
        return url
    }

    private func defaultsVacios() -> UserDefaults {
        let defaults = UserDefaults(suiteName: nombreDeDefaults) ?? .standard
        defaults.removePersistentDomain(forName: nombreDeDefaults)
        return defaults
    }

    private func escribir(_ texto: String, en url: URL) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(texto.utf8).write(to: url)
    }

    // MARK: Qué llaves de UserDefaults son de la persona

    func testLasPreferenciasDeLaPersonaSeReconocen() {
        let id = "u1"
        for llave in ["comprador.buscar.recientes", "promotor.eventoElegido", "taquilla.ref.ord-9"] {
            XCTAssertTrue(LimpiezaLocal.esDeLaPersona(llave, usuarioId: id), llave)
            XCTAssertTrue(LimpiezaLocal.esDeLaPersona(llave, usuarioId: nil), "\(llave) se va aunque no haya id")
        }
        for llave in ["puerta.evento.u1", "puerta.modo.u1", "taquilla.sessionId.u1", "taquilla.fondo.u1",
                      "taquilla.inicio.u1", "taquilla.ultimaFuncion.u1", "taquilla.intento.u1"] {
            XCTAssertTrue(LimpiezaLocal.esDeLaPersona(llave, usuarioId: id), llave)
        }
    }

    func testLoDeOtraCuentaYLoDelAparatoSeQueda() {
        let id = "u1"
        for llave in ["puerta.evento.u2", "puerta.modo.u2", "taquilla.sessionId.u2", "taquilla.terminalId.org-1",
                      "taquilla.terminalNombre.org-1", "apariencia", "equipo.sonido", "equipo.vibracion",
                      "perfilElegido", "AppleLanguages"] {
            XCTAssertFalse(LimpiezaLocal.esDeLaPersona(llave, usuarioId: id), llave)
        }
        // Sin saber quién es, lo que lleva su id no se toca.
        XCTAssertFalse(LimpiezaLocal.esDeLaPersona("puerta.evento.u1", usuarioId: nil))
        XCTAssertFalse(LimpiezaLocal.esDeLaPersona("puerta.evento.u1", usuarioId: ""))
    }

    func testSoloLosArchivosQueLaAppGeneraSeBorran() {
        XCTAssertTrue(LimpiezaLocal.esArchivoGenerado("boletos-ABC123.pdf"))
        XCTAssertTrue(LimpiezaLocal.esArchivoGenerado("ventas-2026-12-13.csv"))
        XCTAssertFalse(LimpiezaLocal.esArchivoGenerado("boletos-ABC123.csv"))
        XCTAssertFalse(LimpiezaLocal.esArchivoGenerado("ventas-1.pdf"))
        XCTAssertFalse(LimpiezaLocal.esArchivoGenerado("foto.png"))
        XCTAssertFalse(LimpiezaLocal.esArchivoGenerado("boletos.pdf"))
    }

    // MARK: Todo junto

    func testAlEliminarLaCuentaSeBorraTodoLoDeLaPersonaYSoloEso() throws {
        let defaults = defaultsVacios()
        let raiz = try carpetaNueva().appendingPathComponent("puerta-sinred", isDirectory: true)
        let temporal = try carpetaNueva()
        let memoria = AlmacenMemoria()

        // Lo de la persona.
        let suyo = raiz.appendingPathComponent(AlmacenSinRed.nombreSeguro("u1"), isDirectory: true)
            .appendingPathComponent("evento-1", isDirectory: true)
        try escribir("lista", en: suyo.appendingPathComponent("lista.json"))
        try escribir("cola", en: suyo.appendingPathComponent("cola.json"))
        AlmacenCartera(almacen: memoria).guardarMias(Data("boletos".utf8))
        AlmacenCartera(almacen: memoria).guardarOrden("ORD1", datos: Data("orden".utf8))
        AlmacenCompra(almacen: memoria).guardarPase(eventId: "ev1", pase: "p1")
        for llave in ["comprador.buscar.recientes", "promotor.eventoElegido", "puerta.evento.u1", "puerta.modo.u1",
                      "taquilla.sessionId.u1", "taquilla.ref.ord1"] {
            defaults.set("x", forKey: llave)
        }
        try escribir("pdf", en: temporal.appendingPathComponent("boletos-ORD1.pdf"))
        try escribir("csv", en: temporal.appendingPathComponent("ventas-2026-12.csv"))

        // Lo que NO es de la persona.
        let deOtro = raiz.appendingPathComponent(AlmacenSinRed.nombreSeguro("u2"), isDirectory: true)
            .appendingPathComponent("evento-9", isDirectory: true)
        try escribir("lista-de-otro", en: deOtro.appendingPathComponent("lista.json"))
        for llave in ["puerta.evento.u2", "taquilla.terminalId.org-1", "apariencia", "equipo.sonido"] {
            defaults.set("x", forKey: llave)
        }
        try escribir("png", en: temporal.appendingPathComponent("foto.png"))

        LimpiezaLocal.alEliminarCuenta(
            usuarioId: "u1",
            cartera: AlmacenCartera(almacen: memoria),
            compra: AlmacenCompra(almacen: memoria),
            defaults: defaults,
            raizPuerta: raiz,
            carpetaTemporal: temporal
        )

        let gestor = FileManager.default
        XCTAssertFalse(gestor.fileExists(atPath: raiz.appendingPathComponent(AlmacenSinRed.nombreSeguro("u1")).path),
                       "la lista, las claves y la cola de la puerta se van con la cuenta")
        XCTAssertTrue(gestor.fileExists(atPath: deOtro.appendingPathComponent("lista.json").path), "otra cuenta no se toca")
        XCTAssertTrue(memoria.claves.isEmpty, "boletos y apartados fuera del Llavero: \(memoria.claves)")
        for llave in ["comprador.buscar.recientes", "promotor.eventoElegido", "puerta.evento.u1", "puerta.modo.u1",
                      "taquilla.sessionId.u1", "taquilla.ref.ord1"] {
            XCTAssertNil(defaults.object(forKey: llave), llave)
        }
        for llave in ["puerta.evento.u2", "taquilla.terminalId.org-1", "apariencia", "equipo.sonido"] {
            XCTAssertNotNil(defaults.object(forKey: llave), llave)
        }
        XCTAssertFalse(gestor.fileExists(atPath: temporal.appendingPathComponent("boletos-ORD1.pdf").path))
        XCTAssertFalse(gestor.fileExists(atPath: temporal.appendingPathComponent("ventas-2026-12.csv").path))
        XCTAssertTrue(gestor.fileExists(atPath: temporal.appendingPathComponent("foto.png").path))
    }

    func testSinSaberQuienEsIgualSeBorraLoQueSePuede() throws {
        let defaults = defaultsVacios()
        let memoria = AlmacenMemoria()
        AlmacenCartera(almacen: memoria).guardarMias(Data("boletos".utf8))
        defaults.set("x", forKey: "comprador.buscar.recientes")
        defaults.set("x", forKey: "puerta.evento.u1")

        LimpiezaLocal.alEliminarCuenta(
            usuarioId: nil,
            cartera: AlmacenCartera(almacen: memoria),
            compra: AlmacenCompra(almacen: memoria),
            defaults: defaults,
            raizPuerta: try carpetaNueva().appendingPathComponent("puerta-sinred", isDirectory: true),
            carpetaTemporal: try carpetaNueva()
        )

        XCTAssertTrue(memoria.claves.isEmpty)
        XCTAssertNil(defaults.object(forKey: "comprador.buscar.recientes"))
        XCTAssertNotNil(defaults.object(forKey: "puerta.evento.u1"), "sin id no se adivina de quién es")
    }

    func testBarrerUnaRaizQueNoExisteNoHaceNiDiceNada() throws {
        let raiz = try carpetaNueva().appendingPathComponent("no-existe", isDirectory: true)
        XCTAssertEqual(BorradoPuerta.barrerVencidas(ahoraMs: 0, raiz: raiz), 0)
        XCTAssertFalse(FileManager.default.fileExists(atPath: raiz.path), "barrer no debe crear carpetas")
    }
}
