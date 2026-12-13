import XCTest
@testable import BlackTicket

// Claves de firma de la PUERTA sin señal (`?keys=1`) y su borrado: cómo se leen, cuándo se guardan, cuándo se
// descartan, cuándo se borran la lista y las claves y qué NO se borra (lo escaneado sin señal que aún no llega al
// servidor). La clave de un boleto es una credencial de entrada: nunca sale en un texto de depuración.
// Gemela de `PuertaClavesTest.kt` y `PuertaBorradoTest.kt` de Android: las reglas y los textos son los mismos.

private enum PuertaClavesAyuda {
    /// 2027-01-15T08:00:00.000Z
    static let ahora: Int64 = 1_800_000_000_000
    static let vence: Int64 = ahora + 3_600_000
    /// Un vencimiento lejano (año 2096) para las pruebas que pasan por el reloj real del teléfono.
    static let lejano: Int64 = 4_000_000_000_000
    static let manana = "2027-01-15T06:00:00.000Z"
    /// Clave de prueba de los vectores públicos de `RotatingTicketCodeTests` (no es una clave real).
    static let claveDePrueba = "4c8dbecb3a84f5c7f8d1a8794e9b14e834b345053c7114ec90a6e6134de9aa45"

    static func pagina(
        keys: String?,
        entradas: String = "{\"id\":\"t1\",\"st\":\"S\",\"h\":\"aa\",\"k\":\"CLAVE-SECRETA-1\"},"
            + "{\"id\":\"t2\",\"st\":\"U\",\"h\":\"bb\",\"k\":\"CLAVE-SECRETA-2\"}"
    ) -> Data {
        var texto = "{\"v\":1,\"eventId\":\"ev1\",\"issuedAt\":\"2026-12-12T20:00:00.000Z\",\"count\":2,"
        texto += "\"nextCursor\":null,\"entries\":[\(entradas)],\"signature\":\"sig\""
        if let k = keys { texto += ",\"keys\":\(k)" }
        texto += "}"
        return Data(texto.utf8)
    }

    static func clave(_ incluidas: Bool, vence: Int64? = PuertaClavesAyuda.ahora + 3_600_000, motivo: String? = nil) -> ClavesManifiesto {
        ClavesManifiesto(incluidas: incluidas, vencenMs: vence, motivo: motivo)
    }

    static func entradas() -> [EntradaManifiesto] {
        [
            EntradaManifiesto(id: "t1", usado: false, huella: "aa", claveFirma: "CLAVE-SECRETA-1"),
            EntradaManifiesto(id: "t2", usado: true, huella: "bb", claveFirma: "CLAVE-SECRETA-2"),
        ]
    }

    static func metaConClaves(_ vence: Int64 = PuertaClavesAyuda.vence, evento: String = "ev1") -> MetaManifiesto {
        MetaManifiesto(
            eventId: evento, emitido: nil, descargadoMs: ahora, total: 2, completo: true, clavesVencenMs: vence
        )
    }

    static func metaSinClaves(evento: String = "ev1") -> MetaManifiesto {
        MetaManifiesto(
            eventId: evento, emitido: nil, descargadoMs: ahora, total: 2, completo: true,
            sinClavesMotivo: "NOT_EVENT_DAY"
        )
    }

    static func escaneo(_ id: String = "t1") -> EscaneoLocal {
        EscaneoLocal(ms: ahora, ticketId: id, modo: .entrada)
    }

    static func carpetaTemporal(_ prueba: XCTestCase) -> URL {
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("puerta-claves-" + UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        prueba.addTeardownBlock {
            try? FileManager.default.removeItem(at: url)
        }
        return url
    }

    static func existe(_ url: URL) -> Bool {
        FileManager.default.fileExists(atPath: url.path)
    }

    static func archivos(_ carpeta: URL) -> Set<String> {
        Set((try? FileManager.default.contentsOfDirectory(atPath: carpeta.path)) ?? [])
    }

    static func texto(_ url: URL) throws -> String {
        try String(contentsOf: url, encoding: .utf8)
    }

    static func qr(_ boleto: String, evento: String, firma: String) -> String {
        "{\"v\":2,\"t\":\"\(boleto)\",\"e\":\"\(evento)\",\"s\":\"\(firma)\"}"
    }

    static func firma(boleto: String, evento: String, ventana: Int64) throws -> String {
        let hex = try RotatingTicketCode.sign(
            signingKeyHex: claveDePrueba, ticketId: boleto, eventId: evento, window: ventana
        )
        return "v2." + hex
    }
}

// MARK: Leer `keys`

final class PuertaClavesLecturaTests: XCTestCase {

    func testLeeLasClavesYSuVencimiento() throws {
        let keys = "{\"included\":true,\"expiresAt\":\"\(PuertaClavesAyuda.manana)\"}"
        let p = try PuertaSinRed.pagina(deJson: PuertaClavesAyuda.pagina(keys: keys))
        let k = try XCTUnwrap(p.claves)
        XCTAssertTrue(k.incluidas)
        XCTAssertEqual(k.vencenMs, PuertaSinRed.milisDeIso(PuertaClavesAyuda.manana))
        XCTAssertEqual(k.vencenMs, 1_799_992_800_000, "06:00 UTC son dos horas antes de la hora de referencia")
        XCTAssertNil(k.motivo)
        XCTAssertEqual(p.entradas[0].claveFirma, "CLAVE-SECRETA-1")
        XCTAssertEqual(p.entradas[1].claveFirma, "CLAVE-SECRETA-2")
    }

    func testSinClavesLeeElMotivo() throws {
        let keys = "{\"included\":false,\"expiresAt\":null,\"reason\":\"NOT_EVENT_DAY\"}"
        let p = try PuertaSinRed.pagina(
            deJson: PuertaClavesAyuda.pagina(keys: keys, entradas: "{\"id\":\"t1\",\"st\":\"S\",\"h\":\"aa\"}")
        )
        let k = try XCTUnwrap(p.claves)
        XCTAssertFalse(k.incluidas)
        XCTAssertNil(k.vencenMs)
        XCTAssertEqual(k.motivo, "NOT_EVENT_DAY")
        XCTAssertNil(p.entradas[0].claveFirma)
    }

    func testUnApiViejoSinKeysSeLeeComoSinInformacion() throws {
        let p = try PuertaSinRed.pagina(
            deJson: PuertaClavesAyuda.pagina(keys: nil, entradas: "{\"id\":\"t1\",\"st\":\"S\",\"h\":\"aa\"}")
        )
        XCTAssertNil(p.claves)
    }

    func testUnaFechaQueNoEntendemosNoDaVencimiento() throws {
        let p = try PuertaSinRed.pagina(
            deJson: PuertaClavesAyuda.pagina(keys: "{\"included\":true,\"expiresAt\":\"mañana\"}")
        )
        let k = try XCTUnwrap(p.claves)
        XCTAssertTrue(k.incluidas)
        XCTAssertNil(k.vencenMs)
    }

    func testSinIncludedNoSeDaPorHechoQueLasClavesVienen() throws {
        let p = try PuertaSinRed.pagina(
            deJson: PuertaClavesAyuda.pagina(keys: "{\"expiresAt\":\"\(PuertaClavesAyuda.manana)\"}")
        )
        XCTAssertEqual(p.claves?.incluidas, false, "Sin «included» no se da por hecho que las claves vienen")
    }

    func testElErrorDeUnJsonRotoNoLlevaElTextoDeLaRespuesta() {
        let roto = Data("{\"entries\":[{\"id\":\"t1\",\"k\":\"CLAVE-SECRETA-1\"".utf8)
        XCTAssertThrowsError(try PuertaSinRed.pagina(deJson: roto)) { (error: Error) in
            XCTAssertFalse(String(describing: error).contains("CLAVE-SECRETA"))
            XCTAssertFalse(error.localizedDescription.contains("CLAVE-SECRETA"))
        }
    }
}

// MARK: Cuándo se guardan, avisos y reloj

final class PuertaClavesDecisionTests: XCTestCase {
    private let ahora = PuertaClavesAyuda.ahora

    func testSeGuardanSiLaPrimeraPaginaLasTraeYAunNoVencen() {
        let d = PuertaSinRed.decidirClaves(
            [PuertaClavesAyuda.clave(true), PuertaClavesAyuda.clave(true)], ahoraMs: ahora
        )
        XCTAssertTrue(d.guardar)
        XCTAssertEqual(d.vencenMs, ahora + 3_600_000)
        XCTAssertNil(d.motivo)
    }

    func testNoSeGuardanSiElServidorDiceQueNo() {
        let d = PuertaSinRed.decidirClaves(
            [PuertaClavesAyuda.clave(false, vence: nil, motivo: "NOT_EVENT_DAY")], ahoraMs: ahora
        )
        XCTAssertFalse(d.guardar)
        XCTAssertNil(d.vencenMs)
        XCTAssertEqual(d.motivo, "NOT_EVENT_DAY")
    }

    func testNoSeGuardanSiElApiNoDijoNada() {
        let sinDato: [ClavesManifiesto?] = [nil]
        let d = PuertaSinRed.decidirClaves(sinDato, ahoraMs: ahora)
        XCTAssertFalse(d.guardar)
        XCTAssertNil(d.motivo)
        let vacio: [ClavesManifiesto?] = []
        XCTAssertFalse(PuertaSinRed.decidirClaves(vacio, ahoraMs: ahora).guardar)
    }

    func testNoSeGuardanSiYaVencieron() {
        XCTAssertFalse(PuertaSinRed.decidirClaves([PuertaClavesAyuda.clave(true, vence: ahora)], ahoraMs: ahora).guardar)
        XCTAssertFalse(PuertaSinRed.decidirClaves([PuertaClavesAyuda.clave(true, vence: ahora - 1)], ahoraMs: ahora).guardar)
    }

    func testNoSeGuardanSinHoraDeVencimiento() {
        // Una clave sin hora de borrado no se queda en el teléfono.
        XCTAssertFalse(PuertaSinRed.decidirClaves([PuertaClavesAyuda.clave(true, vence: nil)], ahoraMs: ahora).guardar)
    }

    func testSiUnaPaginaPosteriorLasNiegaNoSeGuarda() {
        // El evento se canceló o cambió el día a media descarga: se descarta todo.
        let d = PuertaSinRed.decidirClaves(
            [PuertaClavesAyuda.clave(true), PuertaClavesAyuda.clave(false, vence: nil, motivo: "EVENT_CANCELLED")],
            ahoraMs: ahora
        )
        XCTAssertFalse(d.guardar)
        XCTAssertEqual(d.motivo, "EVENT_CANCELLED")
        let faltaUna: [ClavesManifiesto?] = [PuertaClavesAyuda.clave(true), nil]
        XCTAssertFalse(PuertaSinRed.decidirClaves(faltaUna, ahoraMs: ahora).guardar)
    }

    func testCadaMotivoTieneSuAvisoYLoDemasNoDiceNada() throws {
        XCTAssertEqual(PuertaSinRed.avisoDeClaves("NOT_EVENT_DAY"), "Las claves se descargan el día del evento.")
        XCTAssertEqual(
            PuertaSinRed.avisoDeClaves("EVENT_CANCELLED"), "Esta función está cancelada: no se descargaron claves."
        )
        let otra = try XCTUnwrap(PuertaSinRed.avisoDeClaves("OTHER_ORGANIZATION"))
        XCTAssertTrue(otra.contains("otra organización"))
        XCTAssertNil(PuertaSinRed.avisoDeClaves(nil))
        XCTAssertNil(PuertaSinRed.avisoDeClaves("ALGO_NUEVO"))
    }

    func testElAvisoSaleDeLaListaGuardada() {
        let sinClaves = EstadoListaPuerta.lista(PuertaClavesAyuda.metaSinClaves())
        XCTAssertEqual(sinClaves.avisoDeClaves, "Las claves se descargan el día del evento.")
        XCTAssertNil(EstadoListaPuerta.lista(PuertaClavesAyuda.metaConClaves()).avisoDeClaves)
        XCTAssertNil(EstadoListaPuerta.sinDescargar.avisoDeClaves)
        XCTAssertNil(EstadoListaPuerta.descargando(cargados: 10).avisoDeClaves)
    }

    func testElRelojSeRevisaEnTramosDeUnMinutoComoMucho() {
        XCTAssertEqual(PuertaSinRed.esperaHastaVencer(ahoraMs: ahora, vencenMs: ahora + 3_600_000), 60_000)
        XCTAssertEqual(PuertaSinRed.esperaHastaVencer(ahoraMs: ahora, vencenMs: ahora + 30_000), 30_000)
        XCTAssertEqual(PuertaSinRed.esperaHastaVencer(ahoraMs: ahora, vencenMs: ahora - 5), 0)
        XCTAssertEqual(PuertaSinRed.esperaHastaVencer(ahoraMs: ahora, vencenMs: ahora), 0)
    }

    func testElPlanDeBorradoPorMotivo() {
        let base: Set<String> = ["lista.txt", "lista.tmp", "meta.json"]
        let cola: Set<String> = ["cola.log", "registro.log"]
        XCTAssertEqual(PuertaSinRed.archivosPorBorrar(motivo: .cerrarFuncion, colaSincronizada: false), base)
        XCTAssertEqual(PuertaSinRed.archivosPorBorrar(motivo: .cerrarFuncion, colaSincronizada: true), base.union(cola))
        XCTAssertEqual(PuertaSinRed.archivosPorBorrar(motivo: .vencimiento, colaSincronizada: false), base)
        XCTAssertEqual(PuertaSinRed.archivosPorBorrar(motivo: .cerrarSesion, colaSincronizada: false), base)
        XCTAssertEqual(PuertaSinRed.archivosPorBorrar(motivo: .descargaSinClaves, colaSincronizada: false), base)
        XCTAssertEqual(PuertaSinRed.archivosPorBorrar(motivo: .otraFuncion, colaSincronizada: false), base)
        let todo = PuertaSinRed.archivosPorBorrar(motivo: .eliminarCuenta, colaSincronizada: false)
        XCTAssertTrue(todo.contains("conflictos.log"))
        XCTAssertTrue(todo.contains("cola.log"))
        XCTAssertTrue(todo.contains("registro.log"))
    }

    func testLaListaSinClavesDeUnaFuncionDeHoyOProximaVuelveAPedirlas() {
        let meta = PuertaClavesAyuda.metaSinClaves()
        let diezHoras = ahora + 10 * 3_600_000
        let dosDias = ahora + 48 * 3_600_000
        XCTAssertTrue(PuertaSinRed.debeVolverAPedirClaves(meta: meta, inicioMs: diezHoras, hayRed: true, ahoraMs: ahora))
        XCTAssertTrue(
            PuertaSinRed.debeVolverAPedirClaves(meta: meta, inicioMs: ahora - 3_600_000, hayRed: true, ahoraMs: ahora),
            "Una función que ya empezó también las pide"
        )
        XCTAssertFalse(PuertaSinRed.debeVolverAPedirClaves(meta: meta, inicioMs: dosDias, hayRed: true, ahoraMs: ahora))
        XCTAssertFalse(PuertaSinRed.debeVolverAPedirClaves(meta: meta, inicioMs: diezHoras, hayRed: false, ahoraMs: ahora))
        XCTAssertFalse(PuertaSinRed.debeVolverAPedirClaves(meta: meta, inicioMs: nil, hayRed: true, ahoraMs: ahora))
        XCTAssertFalse(PuertaSinRed.debeVolverAPedirClaves(meta: nil, inicioMs: diezHoras, hayRed: true, ahoraMs: ahora))
        XCTAssertFalse(
            PuertaSinRed.debeVolverAPedirClaves(
                meta: PuertaClavesAyuda.metaConClaves(), inicioMs: diezHoras, hayRed: true, ahoraMs: ahora
            ),
            "Con claves no hay nada que pedir"
        )
        let cancelada = MetaManifiesto(
            eventId: "ev1", emitido: nil, descargadoMs: ahora, total: 2, completo: true,
            sinClavesMotivo: "EVENT_CANCELLED"
        )
        XCTAssertFalse(
            PuertaSinRed.debeVolverAPedirClaves(meta: cancelada, inicioMs: diezHoras, hayRed: true, ahoraMs: ahora),
            "Una función cancelada no cambia de opinión por pedirlo otra vez"
        )
    }
}

// MARK: La clave no se imprime

final class PuertaClavesSecretoTests: XCTestCase {

    func testLaClaveNoSaleEnNingunTextoDeLaEntrada() {
        let secreto = "CLAVE-SECRETA-1"
        let e = EntradaManifiesto(id: "t1", usado: false, huella: "aa", claveFirma: secreto)
        XCTAssertFalse(e.description.contains(secreto))
        XCTAssertFalse(e.debugDescription.contains(secreto))
        XCTAssertFalse("\(e)".contains(secreto))
        XCTAssertFalse(String(describing: e).contains(secreto))
        XCTAssertFalse(String(reflecting: e).contains(secreto))
        var volcado = ""
        dump(e, to: &volcado)
        XCTAssertFalse(volcado.contains(secreto), "Ni un volcado del objeto la enseña")
        XCTAssertTrue(e.description.contains("t1"), "El texto sí dice de qué boleto se trata")
    }

    func testLaClaveNoSaleEnElTextoDeUnaPaginaNiDeUnaLista() throws {
        let keys = "{\"included\":true,\"expiresAt\":\"\(PuertaClavesAyuda.manana)\"}"
        let p = try PuertaSinRed.pagina(deJson: PuertaClavesAyuda.pagina(keys: keys))
        XCTAssertEqual(p.entradas.count, 2)
        XCTAssertFalse(String(describing: p).contains("CLAVE-SECRETA"))
        XCTAssertFalse(String(reflecting: p.entradas).contains("CLAVE-SECRETA"))
        XCTAssertFalse("\(p.entradas)".contains("CLAVE-SECRETA"))
    }

    func testSinClaveQuitaLaClaveYConservaLoDemas() {
        let e = EntradaManifiesto(id: "t1", usado: true, huella: "aa", claveFirma: "CLAVE-SECRETA-1")
        let sin = e.sinClave()
        XCTAssertNil(sin.claveFirma)
        XCTAssertEqual(sin.id, "t1")
        XCTAssertTrue(sin.usado)
        XCTAssertEqual(sin.huella, "aa")
    }
}

// MARK: meta.json

final class PuertaClavesMetaTests: XCTestCase {
    private let ahora = PuertaClavesAyuda.ahora

    func testLaMetaGuardaElVencimientoYElMotivo() throws {
        let m = MetaManifiesto(
            eventId: "ev1", emitido: "2026-12-12T20:00:00Z", descargadoMs: ahora, total: 2, completo: true,
            clavesVencenMs: ahora + 5, sinClavesMotivo: "NOT_EVENT_DAY"
        )
        let de = try XCTUnwrap(MetaManifiesto.deJson(m.aJson()))
        XCTAssertEqual(de.clavesVencenMs, ahora + 5)
        XCTAssertEqual(de.sinClavesMotivo, "NOT_EVENT_DAY")
        XCTAssertTrue(de.conClaves)
        XCTAssertEqual(de, m)
    }

    func testUnaMetaSinClavesVuelveIgual() throws {
        let m = PuertaClavesAyuda.metaSinClaves()
        let de = try XCTUnwrap(MetaManifiesto.deJson(m.aJson()))
        XCTAssertNil(de.clavesVencenMs)
        XCTAssertFalse(de.conClaves)
        XCTAssertEqual(de, m)
    }

    func testUnaMetaViejaSinCamposNuevosEsListaSinClaves() throws {
        let viejo = Data("{\"eventId\":\"ev1\",\"emitido\":null,\"descargadoMs\":5,\"total\":3,\"completo\":true}".utf8)
        let de = try XCTUnwrap(MetaManifiesto.deJson(viejo))
        XCTAssertNil(de.clavesVencenMs)
        XCTAssertNil(de.sinClavesMotivo)
        XCTAssertFalse(de.conClaves)
        XCTAssertFalse(de.clavesVencidas(ahoraMs: ahora))
        XCTAssertEqual(de.total, 3)
        XCTAssertTrue(de.completo)
    }

    func testLasClavesVencenEnPuntoNoDespues() {
        let m = MetaManifiesto(eventId: "ev1", emitido: nil, descargadoMs: 0, total: 1, completo: true, clavesVencenMs: ahora)
        XCTAssertFalse(m.clavesVencidas(ahoraMs: ahora - 1))
        XCTAssertTrue(m.clavesVencidas(ahoraMs: ahora))
        XCTAssertTrue(m.clavesVencidas(ahoraMs: ahora + 1))
    }

    func testUnaMetaSinFuncionNoSirve() {
        XCTAssertNil(MetaManifiesto.deJson(Data("{\"total\":3}".utf8)))
        XCTAssertNil(MetaManifiesto.deJson(Data("no es json".utf8)))
    }
}

// MARK: Archivos: qué se guarda y cuándo se borra

final class PuertaClavesAlmacenTests: XCTestCase {
    private let ahora = PuertaClavesAyuda.ahora
    private let vence = PuertaClavesAyuda.vence

    private func almacen(_ tmp: URL, _ nombre: String = "ev1") -> AlmacenSinRed {
        AlmacenSinRed(carpeta: tmp.appendingPathComponent(nombre, isDirectory: true))
    }

    // MARK: Qué se guarda

    func testConVencimientoLaListaGuardaLasClaves() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp)
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaConClaves())
        let lista = a.cargarLista()
        XCTAssertEqual(lista["t1"]?.claveFirma, "CLAVE-SECRETA-1")
        XCTAssertEqual(lista["t2"]?.claveFirma, "CLAVE-SECRETA-2")
        XCTAssertEqual(a.meta()?.clavesVencenMs, vence)
    }

    func testSinVencimientoNingunaClaveSeEscribeEnElDisco() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp)
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaSinClaves())
        let texto = try PuertaClavesAyuda.texto(tmp.appendingPathComponent("ev1/lista.txt"))
        XCTAssertFalse(texto.contains("CLAVE-SECRETA"))
        XCTAssertNil(a.cargarLista()["t1"]?.claveFirma)
        XCTAssertEqual(a.meta()?.sinClavesMotivo, "NOT_EVENT_DAY")
        // No queda ningún archivo temporal con claves.
        XCTAssertFalse(PuertaClavesAyuda.archivos(tmp.appendingPathComponent("ev1")).contains("lista.tmp"))
    }

    func testUnaListaNuevaSinClavesNoDejaEnPieLaAnteriorQueLasTenia() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp)
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaConClaves())
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaSinClaves())
        XCTAssertNil(a.cargarLista()["t1"]?.claveFirma)
        XCTAssertNil(a.meta()?.clavesVencenMs)
        let texto = try PuertaClavesAyuda.texto(tmp.appendingPathComponent("ev1/lista.txt"))
        XCTAssertFalse(texto.contains("CLAVE-SECRETA"))
    }

    func testUnaListaViejaConClavesEnElDiscoPeroSinVencimientoNoLasDevuelve() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let carpeta = tmp.appendingPathComponent("ev1", isDirectory: true)
        try FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
        try Data("t1|S|aa|CLAVE-SECRETA-1\nt2|U|bb|CLAVE-SECRETA-2\n".utf8).write(to: carpeta.appendingPathComponent("lista.txt"))
        let viejo = "{\"eventId\":\"ev1\",\"emitido\":null,\"descargadoMs\":5,\"total\":2,\"completo\":true}"
        try Data(viejo.utf8).write(to: carpeta.appendingPathComponent("meta.json"))
        let lista = AlmacenSinRed(carpeta: carpeta).cargarLista()
        XCTAssertEqual(lista.count, 2)
        XCTAssertNil(lista["t1"]?.claveFirma, "Una clave sin hora de borrado no se usa")
        XCTAssertEqual(lista["t2"]?.usado, true)
    }

    func testUnaClaveQueNoCabeEnUnaLineaNoSeEscribeNiRompeLaLista() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp)
        let entradas = [
            EntradaManifiesto(id: "t1", usado: false, huella: "aa", claveFirma: "a|b"),
            EntradaManifiesto(id: "t2", usado: false, huella: "bb", claveFirma: "bien"),
        ]
        try a.guardarLista(entradas, meta: PuertaClavesAyuda.metaConClaves())
        let lista = a.cargarLista()
        XCTAssertEqual(lista.count, 2)
        XCTAssertNil(lista["t1"]?.claveFirma)
        XCTAssertEqual(lista["t2"]?.claveFirma, "bien")
    }

    func testGuardarLaListaNoDejaTemporalesSueltos() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp)
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaConClaves())
        let archivos = PuertaClavesAyuda.archivos(tmp.appendingPathComponent("ev1"))
        XCTAssertEqual(archivos, ["lista.txt", "meta.json"], "Sin temporales sueltos")
        let meta = try PuertaClavesAyuda.texto(tmp.appendingPathComponent("ev1/meta.json"))
        XCTAssertTrue(meta.contains("clavesVencenMs"))
    }

    // MARK: Cerrar la función

    func testAlCerrarLaFuncionConLaColaVaciaSeVaTodoYLaCarpeta() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp)
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaConClaves())
        a.anotar(PuertaClavesAyuda.escaneo())
        a.quitarDeCola(1) // ya se sincronizó
        let quitados = a.borrar(.cerrarFuncion)
        XCTAssertTrue(quitados.contains("lista.txt"))
        XCTAssertTrue(quitados.contains("meta.json"))
        XCTAssertFalse(PuertaClavesAyuda.existe(tmp.appendingPathComponent("ev1")))
    }

    func testSiLaColaNoSeSincronizoSeBorranLaListaYLasClavesPeroNoLoEscaneado() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp)
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaConClaves())
        a.anotar(PuertaClavesAyuda.escaneo("t1"))
        a.anotar(PuertaClavesAyuda.escaneo("t2"))
        a.borrar(.cerrarFuncion)
        XCTAssertEqual(PuertaClavesAyuda.archivos(tmp.appendingPathComponent("ev1")), ["cola.log", "registro.log"])
        XCTAssertEqual(almacen(tmp).cola().count, 2)
        XCTAssertTrue(almacen(tmp).cargarLista().isEmpty)
        XCTAssertNil(almacen(tmp).meta())
    }

    func testAlEliminarLaCuentaSeVaTodoTambienLoNoSincronizado() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp)
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaConClaves())
        a.anotar(PuertaClavesAyuda.escaneo())
        a.anotarConflictos([ConflictoSync(ticketId: "t1", primerEscaneo: "2026-12-12T20:00:00Z", primerEscaneoPor: "Puerta 2")])
        a.borrar(.eliminarCuenta)
        XCTAssertFalse(PuertaClavesAyuda.existe(tmp.appendingPathComponent("ev1")))
    }

    func testAlCerrarLaFuncionLosConflictosNoSeBorran() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp)
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaConClaves())
        a.anotarConflictos([ConflictoSync(ticketId: "t1", primerEscaneo: nil, primerEscaneoPor: nil)])
        a.borrar(.cerrarFuncion)
        XCTAssertEqual(PuertaClavesAyuda.archivos(tmp.appendingPathComponent("ev1")), ["conflictos.log"])
    }

    // MARK: Vencer

    func testConLasClavesVigentesNoSeBorraNada() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp)
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaConClaves())
        XCTAssertFalse(a.sanear(ahoraMs: ahora))
        XCTAssertFalse(a.sanear(ahoraMs: vence - 1))
        XCTAssertEqual(a.cargarLista().count, 2)
    }

    func testALaHoraDeVencerSeBorranLaListaYLasClaves() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp)
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaConClaves())
        XCTAssertTrue(a.sanear(ahoraMs: vence))
        XCTAssertFalse(PuertaClavesAyuda.existe(tmp.appendingPathComponent("ev1")))
    }

    func testAlVencerNoSePierdeLoEscaneadoSinSenal() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp)
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaConClaves())
        a.anotar(PuertaClavesAyuda.escaneo())
        XCTAssertTrue(a.sanear(ahoraMs: vence + 1))
        XCTAssertEqual(PuertaClavesAyuda.archivos(tmp.appendingPathComponent("ev1")), ["cola.log", "registro.log"])
        XCTAssertEqual(almacen(tmp).cola().count, 1)
    }

    func testUnaListaSinSuMetaSeBorraPorqueNoSabriamosCuandoBorrarla() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp)
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaConClaves())
        try FileManager.default.removeItem(at: tmp.appendingPathComponent("ev1/meta.json"))
        XCTAssertTrue(a.sanear(ahoraMs: ahora))
        XCTAssertTrue(almacen(tmp).cargarLista().isEmpty)
    }

    func testUnaListaSinClavesNoVence() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp)
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaSinClaves())
        XCTAssertFalse(a.sanear(ahoraMs: ahora + 10 * 24 * 3_600_000))
        XCTAssertEqual(a.cargarLista().count, 2)
    }

    func testSanearUnaCarpetaVaciaNoHaceNadaNiLaCrea() {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        XCTAssertFalse(almacen(tmp, "nada").sanear(ahoraMs: ahora))
        XCTAssertFalse(PuertaClavesAyuda.existe(tmp.appendingPathComponent("nada")))
    }

    func testLeerNoCreaCarpetas() {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp, "lectura")
        _ = a.cola()
        _ = a.registro()
        _ = a.conflictos()
        _ = a.meta()
        _ = a.cargarLista()
        XCTAssertFalse(a.hayLista())
        a.quitarDeCola(1)
        a.reiniciarRegistro()
        a.limpiarConflictos()
        a.borrar(.cerrarFuncion)
        XCTAssertFalse(PuertaClavesAyuda.existe(tmp.appendingPathComponent("lectura")))
    }

    // MARK: Fuera de las copias de seguridad

    func testLasCarpetasQueSeCreanQuedanFueraDeLasCopiasDeSeguridad() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let raiz = tmp.appendingPathComponent("puerta-sinred", isDirectory: true)
        let cuenta = raiz.appendingPathComponent("u1", isDirectory: true)
        let funcion = cuenta.appendingPathComponent("f1", isDirectory: true)
        try AlmacenSinRed(carpeta: funcion).guardarLista(
            PuertaClavesAyuda.entradas(), meta: PuertaClavesAyuda.metaConClaves()
        )
        for url in [raiz, cuenta, funcion] {
            let valores = try url.resourceValues(forKeys: [.isExcludedFromBackupKey])
            XCTAssertEqual(valores.isExcludedFromBackup, true, "\(url.lastPathComponent) debe quedar fuera del respaldo")
        }
    }

    func testAnotarUnEscaneoCreaLaCarpetaFueraDeLasCopiasDeSeguridad() throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let a = almacen(tmp, "nueva")
        a.anotar(PuertaClavesAyuda.escaneo())
        let valores = try tmp.appendingPathComponent("nueva").resourceValues(forKeys: [.isExcludedFromBackupKey])
        XCTAssertEqual(valores.isExcludedFromBackup, true)
    }
}

// MARK: Borrar de todas las funciones de una cuenta

final class PuertaClavesBorradoPuertaTests: XCTestCase {
    private let ahora = PuertaClavesAyuda.ahora
    private let vence = PuertaClavesAyuda.vence

    @discardableResult
    private func crear(_ raiz: URL, _ usuario: String, _ funcion: String, conClaves: Bool, vence: Int64? = nil) throws -> AlmacenSinRed {
        let carpeta = raiz.appendingPathComponent(usuario, isDirectory: true).appendingPathComponent(funcion, isDirectory: true)
        let a = AlmacenSinRed(carpeta: carpeta)
        let meta = conClaves ? PuertaClavesAyuda.metaConClaves(vence ?? self.vence) : PuertaClavesAyuda.metaSinClaves()
        try a.guardarLista(PuertaClavesAyuda.entradas(), meta: meta)
        return a
    }

    private func hayLista(_ raiz: URL, _ usuario: String, _ funcion: String) -> Bool {
        PuertaClavesAyuda.existe(raiz.appendingPathComponent("\(usuario)/\(funcion)/lista.txt"))
    }

    func testLaRaizEsApplicationSupportPuertaSinRed() {
        let raiz = BorradoPuerta.raiz()
        XCTAssertEqual(BorradoPuerta.carpeta, "puerta-sinred")
        XCTAssertEqual(raiz.lastPathComponent, "puerta-sinred")
        XCTAssertEqual(raiz.deletingLastPathComponent().lastPathComponent, "Application Support")
        let carpetaDeFuncion = AlmacenSinRed.carpetaDe(usuarioId: "u1", eventId: "f1")
        XCTAssertEqual(carpetaDeFuncion.deletingLastPathComponent().deletingLastPathComponent().path, raiz.path)
    }

    func testElBarridoBorraSoloLoVencidoDeCualquierUsuario() throws {
        let raiz = PuertaClavesAyuda.carpetaTemporal(self)
        try crear(raiz, "u1", "f1", conClaves: true, vence: ahora - 1)
        try crear(raiz, "u2", "f2", conClaves: true, vence: ahora + 1_000)
        try crear(raiz, "u2", "f3", conClaves: false)
        XCTAssertEqual(BorradoPuerta.barrerVencidas(ahoraMs: ahora, raiz: raiz), 1)
        XCTAssertFalse(PuertaClavesAyuda.existe(raiz.appendingPathComponent("u1/f1")))
        XCTAssertTrue(hayLista(raiz, "u2", "f2"))
        XCTAssertTrue(hayLista(raiz, "u2", "f3"))
        // Una raíz que no existe no es un error.
        XCTAssertEqual(BorradoPuerta.barrerVencidas(ahoraMs: ahora, raiz: raiz.appendingPathComponent("no-existe")), 0)
    }

    func testElBarridoTambienBorraUnaListaSinSuMeta() throws {
        let raiz = PuertaClavesAyuda.carpetaTemporal(self)
        try crear(raiz, "u1", "f1", conClaves: true)
        try FileManager.default.removeItem(at: raiz.appendingPathComponent("u1/f1/meta.json"))
        XCTAssertEqual(BorradoPuerta.barrerVencidas(ahoraMs: ahora, raiz: raiz), 1)
        XCTAssertFalse(hayLista(raiz, "u1", "f1"))
    }

    func testElBarridoMarcaLaRaizFueraDeLasCopiasDeSeguridad() throws {
        let raiz = PuertaClavesAyuda.carpetaTemporal(self)
        BorradoPuerta.barrerVencidas(ahoraMs: ahora, raiz: raiz)
        let valores = try raiz.resourceValues(forKeys: [.isExcludedFromBackupKey])
        XCTAssertEqual(valores.isExcludedFromBackup, true)
    }

    func testCerrarSesionBorraLasClavesDeTodasLasFuncionesDeEsaPersonaYNoDeOtra() throws {
        let raiz = PuertaClavesAyuda.carpetaTemporal(self)
        try crear(raiz, "u1", "f1", conClaves: true)
        try crear(raiz, "u1", "f2", conClaves: false)
        try crear(raiz, "u2", "f1", conClaves: true)
        BorradoPuerta.cerrarSesion(usuarioId: "u1", raiz: raiz)
        XCTAssertFalse(hayLista(raiz, "u1", "f1"))
        XCTAssertFalse(hayLista(raiz, "u1", "f2"))
        XCTAssertTrue(hayLista(raiz, "u2", "f1"))
        BorradoPuerta.cerrarSesion(usuarioId: nil, raiz: raiz) // sin usuario no hace nada
        BorradoPuerta.cerrarSesion(usuarioId: "  ", raiz: raiz)
        XCTAssertTrue(hayLista(raiz, "u2", "f1"))
    }

    func testCerrarSesionNoPierdeLoEscaneadoQueAunNoLlega() throws {
        let raiz = PuertaClavesAyuda.carpetaTemporal(self)
        let a = try crear(raiz, "u1", "f1", conClaves: true)
        a.anotar(PuertaClavesAyuda.escaneo("t1"))
        BorradoPuerta.cerrarSesion(usuarioId: "u1", raiz: raiz)
        XCTAssertFalse(hayLista(raiz, "u1", "f1"))
        XCTAssertEqual(a.cola().count, 1, "La cola sin subir se queda para el siguiente inicio de sesión")
    }

    func testEliminarLaCuentaQuitaLaCarpetaCompletaDeEsaPersona() throws {
        let raiz = PuertaClavesAyuda.carpetaTemporal(self)
        let a = try crear(raiz, "u1", "f1", conClaves: true)
        a.anotar(PuertaClavesAyuda.escaneo())
        try crear(raiz, "u2", "f1", conClaves: true)
        BorradoPuerta.eliminarCuenta(usuarioId: "u1", raiz: raiz)
        XCTAssertFalse(PuertaClavesAyuda.existe(raiz.appendingPathComponent("u1")))
        XCTAssertTrue(hayLista(raiz, "u2", "f1"))
        BorradoPuerta.eliminarCuenta(usuarioId: "", raiz: raiz)
        BorradoPuerta.eliminarCuenta(usuarioId: nil, raiz: raiz)
        XCTAssertTrue(PuertaClavesAyuda.existe(raiz.appendingPathComponent("u2")))
    }

    func testLasFuncionesDeUnaCuentaSeListanSinContarArchivosSueltos() throws {
        let raiz = PuertaClavesAyuda.carpetaTemporal(self)
        try crear(raiz, "u1", "f2", conClaves: false)
        try crear(raiz, "u1", "f1", conClaves: true)
        try crear(raiz, "u2", "f9", conClaves: true)
        try Data("x".utf8).write(to: raiz.appendingPathComponent("u1/suelto.txt"))
        let deU1 = BorradoPuerta.funciones(usuarioId: "u1", raiz: raiz).map { (u: URL) -> String in u.lastPathComponent }
        XCTAssertEqual(deU1, ["f1", "f2"])
        let todas = BorradoPuerta.funciones(usuarioId: nil, raiz: raiz).map { (u: URL) -> String in u.lastPathComponent }
        XCTAssertEqual(Set(todas), ["f1", "f2", "f9"])
        XCTAssertTrue(BorradoPuerta.funciones(usuarioId: "nadie", raiz: raiz).isEmpty)
    }

    func testElNombreDeLaCuentaNuncaSaleDeLaRaiz() throws {
        let raiz = PuertaClavesAyuda.carpetaTemporal(self)
        let fuera = raiz.deletingLastPathComponent().appendingPathComponent("fuera-" + UUID().uuidString)
        try FileManager.default.createDirectory(at: fuera, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: fuera) }
        BorradoPuerta.eliminarCuenta(usuarioId: "../" + fuera.lastPathComponent, raiz: raiz)
        XCTAssertTrue(PuertaClavesAyuda.existe(fuera), "Un id con «..» no debe borrar nada fuera de la raíz")
    }
}

// MARK: Motor con claves: firma comprobada, vencimiento y borrado

@MainActor
final class PuertaClavesMotorTests: XCTestCase {
    private let ahora = PuertaClavesAyuda.ahora

    private func motor(_ carpeta: URL, evento: String = "ev1") -> MotorSinRedPuerta {
        MotorSinRedPuerta(eventId: evento, almacen: AlmacenSinRed(carpeta: carpeta))
    }

    private func entradasFirmables() -> [EntradaManifiesto] {
        [EntradaManifiesto(id: "tkt_1", usado: false, huella: "aa", claveFirma: PuertaClavesAyuda.claveDePrueba)]
    }

    private func esPase(_ v: ValidacionLocal) -> Bool {
        if case .pase = v.resultado { return true }
        return false
    }

    private func tituloDeRechazo(_ v: ValidacionLocal) -> String? {
        if case .rechazo(let r) = v.resultado { return r.titulo }
        return nil
    }

    func testConClavesLaFirmaDeLaVentanaActualYDeLaAnteriorValenAunDespuesDeReabrir() async throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let carpeta = tmp.appendingPathComponent("ev1", isDirectory: true)
        let primero = motor(carpeta)
        try await primero.instalarLista(entradasFirmables(), meta: PuertaClavesAyuda.metaConClaves(PuertaClavesAyuda.lejano))

        let reabierto = motor(carpeta)
        let disco = await reabierto.cargarDeDisco()
        XCTAssertEqual(disco.meta?.clavesVencenMs, PuertaClavesAyuda.lejano)
        XCTAssertTrue(reabierto.tieneLista)

        let ventana = RotatingTicketCode.windowAt(ahora)
        let actual = try PuertaClavesAyuda.firma(boleto: "tkt_1", evento: "ev1", ventana: ventana)
        let v1 = try XCTUnwrap(reabierto.validar(PuertaClavesAyuda.qr("tkt_1", evento: "ev1", firma: actual), modo: .entrada, ahoraMs: ahora))
        XCTAssertTrue(esPase(v1))
        XCTAssertTrue(v1.firmaVerificada)

        // La misma persona sale y vuelve a entrar con la firma de la ventana anterior.
        let anterior = try PuertaClavesAyuda.firma(boleto: "tkt_1", evento: "ev1", ventana: ventana - 1)
        let v2 = try XCTUnwrap(reabierto.validar(PuertaClavesAyuda.qr("tkt_1", evento: "ev1", firma: anterior), modo: .salida, ahoraMs: ahora + 1_000))
        XCTAssertTrue(esPase(v2))
        XCTAssertTrue(v2.firmaVerificada)
    }

    func testUnaFirmaInventadaOVencidaSeRechazaConLaClaveGuardada() async throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let m = motor(tmp.appendingPathComponent("ev1", isDirectory: true))
        try await m.instalarLista(entradasFirmables(), meta: PuertaClavesAyuda.metaConClaves(PuertaClavesAyuda.lejano))

        let falsa = try XCTUnwrap(m.validar(
            PuertaClavesAyuda.qr("tkt_1", evento: "ev1", firma: "v2.00000000000000000000000000000000"),
            modo: .entrada, ahoraMs: ahora
        ))
        XCTAssertEqual(tituloDeRechazo(falsa), "QR VENCIDO O FALSO")
        XCTAssertNil(falsa.escaneo)

        let ventana = RotatingTicketCode.windowAt(ahora)
        let vieja = try PuertaClavesAyuda.firma(boleto: "tkt_1", evento: "ev1", ventana: ventana - 3)
        let vencida = try XCTUnwrap(m.validar(
            PuertaClavesAyuda.qr("tkt_1", evento: "ev1", firma: vieja), modo: .entrada, ahoraMs: ahora
        ))
        XCTAssertEqual(tituloDeRechazo(vencida), "QR VENCIDO O FALSO")
        XCTAssertEqual(m.pendientes(), 0, "Un QR falso no entra a la cola")
    }

    func testElIdDeLaListaEsElIdDelBoletoDelQr() async throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let m = motor(tmp.appendingPathComponent("ev1", isDirectory: true))
        try await m.instalarLista(entradasFirmables(), meta: PuertaClavesAyuda.metaConClaves(PuertaClavesAyuda.lejano))
        // Un QR con la firma de OTRO boleto no pasa aunque el id exista en la lista.
        let deOtro = try PuertaClavesAyuda.firma(boleto: "tkt_2", evento: "ev1", ventana: RotatingTicketCode.windowAt(ahora))
        let v = try XCTUnwrap(m.validar(
            PuertaClavesAyuda.qr("tkt_1", evento: "ev1", firma: deOtro), modo: .entrada, ahoraMs: ahora
        ))
        XCTAssertEqual(tituloDeRechazo(v), "QR VENCIDO O FALSO")
    }

    func testSinVencimientoLaClaveSeDescartaYLaFirmaNoSeComprueba() async throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let carpeta = tmp.appendingPathComponent("ev1", isDirectory: true)
        let m = motor(carpeta)
        try await m.instalarLista(entradasFirmables(), meta: PuertaClavesAyuda.metaSinClaves())
        let texto = try PuertaClavesAyuda.texto(carpeta.appendingPathComponent("lista.txt"))
        XCTAssertFalse(texto.contains(PuertaClavesAyuda.claveDePrueba))
        let v = try XCTUnwrap(m.validar(
            PuertaClavesAyuda.qr("tkt_1", evento: "ev1", firma: "v2.cualquier-cosa"), modo: .entrada, ahoraMs: ahora
        ))
        XCTAssertTrue(esPase(v))
        XCTAssertFalse(v.firmaVerificada)
    }

    func testUnaListaNuevaSinClavesBorraLaAnteriorQueLasTenia() async throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let carpeta = tmp.appendingPathComponent("ev1", isDirectory: true)
        let m = motor(carpeta)
        try await m.instalarLista(entradasFirmables(), meta: PuertaClavesAyuda.metaConClaves(PuertaClavesAyuda.lejano))
        XCTAssertEqual(m.meta?.clavesVencenMs, PuertaClavesAyuda.lejano)

        try await m.instalarLista(entradasFirmables(), meta: PuertaClavesAyuda.metaSinClaves())
        XCTAssertNil(m.meta?.clavesVencenMs)
        let texto = try PuertaClavesAyuda.texto(carpeta.appendingPathComponent("lista.txt"))
        XCTAssertFalse(texto.contains(PuertaClavesAyuda.claveDePrueba))
        XCTAssertNil(AlmacenSinRed(carpeta: carpeta).cargarLista()["tkt_1"]?.claveFirma)
        XCTAssertNil(AlmacenSinRed(carpeta: carpeta).meta()?.clavesVencenMs)
    }

    func testAlAbrirConLasClavesVencidasLaListaSeBorraYNoSeUsa() async throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let carpeta = tmp.appendingPathComponent("ev1", isDirectory: true)
        // Vencidas desde 1970: el reloj real del teléfono ya pasó esa hora.
        try await motor(carpeta).instalarLista(entradasFirmables(), meta: PuertaClavesAyuda.metaConClaves(1))

        let reabierto = motor(carpeta)
        let disco = await reabierto.cargarDeDisco()
        XCTAssertNil(disco.meta)
        XCTAssertFalse(reabierto.tieneLista)
        XCTAssertFalse(PuertaClavesAyuda.existe(carpeta), "La carpeta se fue con sus claves")
    }

    func testAlAbrirConLasClavesVencidasLoEscaneadoSinSenalSeConserva() async throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let carpeta = tmp.appendingPathComponent("ev1", isDirectory: true)
        let primero = motor(carpeta)
        try await primero.instalarLista(entradasFirmables(), meta: PuertaClavesAyuda.metaConClaves(1))
        AlmacenSinRed(carpeta: carpeta).anotar(PuertaClavesAyuda.escaneo("tkt_1"))

        let reabierto = motor(carpeta)
        let disco = await reabierto.cargarDeDisco()
        XCTAssertNil(disco.meta)
        XCTAssertEqual(disco.pendientes, 1)
        XCTAssertEqual(PuertaClavesAyuda.archivos(carpeta), ["cola.log", "registro.log"])
    }

    func testOlvidarLaListaSueltaElValidadorYLaMetaSinTocarElDisco() async throws {
        let tmp = PuertaClavesAyuda.carpetaTemporal(self)
        let carpeta = tmp.appendingPathComponent("ev1", isDirectory: true)
        let m = motor(carpeta)
        try await m.instalarLista(entradasFirmables(), meta: PuertaClavesAyuda.metaConClaves(PuertaClavesAyuda.lejano))
        XCTAssertTrue(m.tieneLista)
        m.olvidarLista()
        XCTAssertFalse(m.tieneLista)
        XCTAssertNil(m.meta)
        XCTAssertNil(m.validar(PuertaClavesAyuda.qr("tkt_1", evento: "ev1", firma: "v2.x"), modo: .entrada, ahoraMs: ahora))
        XCTAssertTrue(AlmacenSinRed(carpeta: carpeta).hayLista(), "Quien borra el disco es el motivo de borrado, no el motor")
    }
}

// MARK: Eliminar la cuenta: lo que recuerda el teléfono

final class PuertaClavesLocalTests: XCTestCase {

    func testOlvidarQuitaLaFuncionYElModoDeEsaCuentaYNoDeOtra() throws {
        let nombre = "puerta.claves.pruebas.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: nombre))
        defer { defaults.removePersistentDomain(forName: nombre) }

        let ana = PuertaLocal(usuarioId: "usr_ana", defaults: defaults)
        let luis = PuertaLocal(usuarioId: "usr_luis", defaults: defaults)
        ana.guardarEvento("evt_1")
        ana.guardarModo(.salida)
        luis.guardarEvento("evt_2")
        luis.guardarModo(.salida)

        PuertaLocal.olvidar(usuarioId: "usr_ana", defaults: defaults)
        XCTAssertNil(ana.eventoElegido)
        XCTAssertEqual(ana.modo, .entrada)
        XCTAssertEqual(luis.eventoElegido, "evt_2")
        XCTAssertEqual(luis.modo, .salida)

        luis.olvidar()
        XCTAssertNil(luis.eventoElegido)
    }
}
