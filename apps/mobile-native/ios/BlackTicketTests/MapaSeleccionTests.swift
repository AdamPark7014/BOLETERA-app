import XCTest
@testable import BlackTicket

/// Asientos elegidos en el mapa: quitar, poner, tope por compra y cambio de zona.
/// Gemelo de `SeleccionAsientosTest.kt` de Android, más el hold con asientos y sus textos.
final class MapaSeleccionTests: XCTestCase {

    private func asiento(_ n: Int, fila: String = "A", oferta: String = "of-1", palco: Int = 0) -> AsientoElegido {
        AsientoElegido(
            id: "s-\(fila)-\(n)", ofertaId: oferta, zona: "Platea 1", fila: fila, numero: String(n),
            palco: palco, x: Double(n) * 22, y: 0
        )
    }

    func testTocarUnAsientoLibreLoAgregaYTocarloOtraVezLoQuita() {
        let a = asiento(1)
        guard case let .cambio(lista1, _) = SeleccionAsientos.alternar([], nuevo: a, maximo: 8) else {
            return XCTFail("debía cambiar la lista")
        }
        XCTAssertEqual(lista1, [a])
        guard case let .cambio(lista2, _) = SeleccionAsientos.alternar(lista1, nuevo: a, maximo: 8) else {
            return XCTFail("debía cambiar la lista")
        }
        XCTAssertTrue(lista2.isEmpty)
    }

    func testNoDejaPasarDelMaximoPorCompraPeroSiDejaQuitar() {
        let ocho: [AsientoElegido] = (1...8).map { (n: Int) -> AsientoElegido in asiento(n) }
        XCTAssertEqual(SeleccionAsientos.alternar(ocho, nuevo: asiento(9), maximo: 8), .lleno(maximo: 8))
        guard case let .cambio(lista, _) = SeleccionAsientos.alternar(ocho, nuevo: ocho[3], maximo: 8) else {
            return XCTFail("debía poder quitar")
        }
        XCTAssertEqual(lista.count, 7)
    }

    func testUnAsientoDeOtraZonaEmpiezaUnaSeleccionNuevaEnEsaZona() {
        let actuales: [AsientoElegido] = [asiento(1), asiento(2)]
        let otra = asiento(5, oferta: "of-2")
        guard case let .cambio(lista, cambioDeZona) = SeleccionAsientos.alternar(actuales, nuevo: otra, maximo: 8) else {
            return XCTFail("debía cambiar la lista")
        }
        XCTAssertEqual(lista, [otra])
        XCTAssertTrue(cambioDeZona)
    }

    func testAlCambiarDeZonaDesdeLaListaSoloQuedanLosAsientosDeLaZonaElegida() {
        let mezcla: [AsientoElegido] = [asiento(1), asiento(2, oferta: "of-2")]
        XCTAssertEqual(SeleccionAsientos.deZona(mezcla, ofertaId: "of-1"), [mezcla[0]])
        XCTAssertTrue(SeleccionAsientos.deZona(mezcla, ofertaId: "of-9").isEmpty)
        XCTAssertTrue(SeleccionAsientos.deZona(mezcla, ofertaId: nil).isEmpty)
    }

    func testLosNumerosSeguidosSeJuntanEnTramos() {
        XCTAssertEqual(SeleccionAsientos.compactarNumeros(["1", "2", "3", "5"]), "1–3, 5")
        XCTAssertEqual(SeleccionAsientos.compactarNumeros(["2", "1"]), "1, 2")
        XCTAssertEqual(SeleccionAsientos.compactarNumeros(["4"]), "4")
        XCTAssertEqual(SeleccionAsientos.compactarNumeros(["14", "7", "8", "9", "12", "15", "16"]), "7–9, 12, 14–16")
        XCTAssertEqual(SeleccionAsientos.compactarNumeros([]), "")
        // Si alguno no es número, se dejan tal cual.
        XCTAssertEqual(SeleccionAsientos.compactarNumeros(["1", "B"]), "1, B")
    }

    func testElResumenDeLaBarraDeCompraDiceFilaYNumerosCompletos() {
        let lista: [AsientoElegido] = [asiento(1), asiento(2), asiento(3), asiento(5), asiento(7, fila: "B")]
        XCTAssertEqual(SeleccionAsientos.resumen(lista), "Fila A: 1–3, 5 · Fila B: 7")
        XCTAssertEqual(SeleccionAsientos.resumen([]), "")
    }

    func testLosPalcosSeNombranEnElResumen() {
        let lista: [AsientoElegido] = [asiento(1, fila: "P", palco: 2), asiento(2, fila: "P", palco: 2)]
        XCTAssertEqual(SeleccionAsientos.resumen(lista), "Palco 2, fila P: 1, 2")
    }

    func testCadaAsientoSeLeeComoFilaYNumero() {
        XCTAssertEqual(asiento(12).descripcion, "Fila A · Asiento 12")
        XCTAssertEqual(asiento(1, fila: "P", palco: 3).descripcion, "Palco 3 · Fila P · Asiento 1")
    }

    func testLaPastillaDiceElEstadoDelAsientoConPalabrasNoSoloConColor() {
        XCTAssertEqual(SeleccionAsientos.textoDeEstado(.disponible, elegido: true), "Elegido")
        XCTAssertEqual(SeleccionAsientos.textoDeEstado(.disponible, elegido: false), "Libre")
        XCTAssertEqual(SeleccionAsientos.textoDeEstado(.vendido, elegido: false), "Ocupado")
        XCTAssertEqual(SeleccionAsientos.textoDeEstado(.apartado, elegido: false), "Apartado por otra persona")
        XCTAssertEqual(SeleccionAsientos.textoDeEstado(nil, elegido: false), "Verificando…")
    }

    // MARK: Apartar con asientos

    @MainActor
    private func apiConRespuestas(
        _ responder: @escaping (URLRequest) -> (codigo: Int, cuerpo: String)
    ) -> ApiComprador {
        ProtocoloFalso.reiniciar()
        ProtocoloFalso.respuesta = responder
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let nombre = "BlackTicketPruebasMapa"
        let defaults = UserDefaults(suiteName: nombre) ?? .standard
        defaults.removePersistentDomain(forName: nombre)
        let sesion = SessionStore(
            almacen: AlmacenMemoria(),
            defaults: defaults,
            apiBase: URL(string: "https://api.prueba.test/api/v1")!,
            urlSession: URLSession(configuration: config)
        )
        return sesion.comprador
    }

    @MainActor
    func testApartarConAsientosMandaSeatIdsYNoLaCantidad() async throws {
        let api = apiConRespuestas { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            let ruta = peticion.url?.path ?? ""
            if ruta.hasSuffix("inventory/session") {
                return (200, #"{"sessionId":"inv-1","expiresAt":"2099-01-01T00:00:00.000Z"}"#)
            }
            return (200, #"{"holds":[{"id":"h1"},{"id":"h2"}],"expiresAt":"2099-01-01T00:10:00.000Z"}"#)
        }
        let resultado = try await api.apartarConReto(
            eventId: "ev_1", offerId: "of-platea-1", cantidad: 2, codigoAcceso: nil, mejorLugar: true,
            asientos: ["p1-A-1", "p1-A-2"]
        )
        XCTAssertEqual(resultado.holdIds, ["h1", "h2"])
        let indice = try XCTUnwrap(ProtocoloFalso.peticiones.lastIndex { (p: URLRequest) -> Bool in
            (p.url?.path ?? "").hasSuffix("inventory/holds")
        })
        let cuerpo = try XCTUnwrap(
            try JSONSerialization.jsonObject(with: ProtocoloFalso.cuerpos[indice]) as? [String: Any]
        )
        XCTAssertEqual(cuerpo["seatIds"] as? [String], ["p1-A-1", "p1-A-2"])
        XCTAssertEqual(cuerpo["offerId"] as? String, "of-platea-1")
        XCTAssertEqual(cuerpo["sessionId"] as? String, "inv-1")
        XCTAssertNil(cuerpo["quantity"], "con asientos elegidos no se manda cantidad")
        XCTAssertNil(cuerpo["contiguous"])
        // «Mejor lugar» no aplica con asientos elegidos: va a la ruta normal, no a best-available.
        XCTAssertFalse(ProtocoloFalso.peticiones.contains { (p: URLRequest) -> Bool in
            (p.url?.path ?? "").hasSuffix("best-available")
        })
    }

    @MainActor
    func testApartarSinAsientosSigueMandandoLaCantidad() async throws {
        let api = apiConRespuestas { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            let ruta = peticion.url?.path ?? ""
            if ruta.hasSuffix("inventory/session") {
                return (200, #"{"sessionId":"inv-1","expiresAt":"2099-01-01T00:00:00.000Z"}"#)
            }
            return (200, #"{"holds":[{"id":"h1"}],"expiresAt":"2099-01-01T00:10:00.000Z"}"#)
        }
        _ = try await api.apartarConReto(
            eventId: "ev_1", offerId: "of-platea-1", cantidad: 3, codigoAcceso: nil, mejorLugar: false
        )
        let indice = try XCTUnwrap(ProtocoloFalso.peticiones.lastIndex { (p: URLRequest) -> Bool in
            (p.url?.path ?? "").hasSuffix("inventory/holds")
        })
        let cuerpo = try XCTUnwrap(
            try JSONSerialization.jsonObject(with: ProtocoloFalso.cuerpos[indice]) as? [String: Any]
        )
        XCTAssertEqual(cuerpo["quantity"] as? Int, 3)
        XCTAssertNil(cuerpo["seatIds"])
    }

    func testUnConflictoConAsientosDiceQuienSeAdelanto() {
        let conflicto = ApiError.desde(codigo: 409, cuerpo: Data(#"{"message":"Seat already held"}"#.utf8))
        XCTAssertEqual(
            CompraTextos.errorAlApartar(conflicto, conAsientos: true),
            "Alguien más apartó uno de esos asientos. Mira el mapa y elige otros."
        )
        // Sin asientos elegidos el 409 sigue diciendo lo de siempre.
        XCTAssertEqual(CompraTextos.errorAlApartar(conflicto, conAsientos: false), CompraTextos.errorAlApartar(conflicto))
        // Otros errores con asientos no cambian.
        let sinPermiso = ApiError.desde(codigo: 403, cuerpo: Data(#"{"message":"La venta está cerrada"}"#.utf8))
        XCTAssertEqual(CompraTextos.errorAlApartar(sinPermiso, conAsientos: true), CompraTextos.errorAlApartar(sinPermiso))
    }

    // MARK: Leer la ficha y los estados desde el API

    @MainActor
    func testLaFichaTraeSuMapaSoloSiElEventoLoTiene() async throws {
        let conMapa = apiConRespuestas { (_: URLRequest) -> (codigo: Int, cuerpo: String) in
            (200, String(decoding: MapaDePrueba.fichaJSON(), as: UTF8.self))
        }
        let (ficha, datos) = try await conMapa.eventoConMapa(slug: "evento-prueba")
        XCTAssertEqual(ficha.id, "ev_1")
        let crudo = try XCTUnwrap(datos)
        XCTAssertEqual(parseMapaDeFicha(datos: crudo)?.totalAsientos, 17)

        let sinMapa = apiConRespuestas { (_: URLRequest) -> (codigo: Int, cuerpo: String) in
            (200, String(decoding: MapaDePrueba.fichaJSON(conMapa: false), as: UTF8.self))
        }
        let (otra, ninguno) = try await sinMapa.eventoConMapa(slug: "evento-prueba")
        XCTAssertEqual(otra.id, "ev_1")
        XCTAssertNil(ninguno)
    }

    @MainActor
    func testLosEstadosDeAsientoSePidenEnPaginasDe5000ConSuCursor() async throws {
        let api = apiConRespuestas { (_: URLRequest) -> (codigo: Int, cuerpo: String) in
            (200, #"{"items":[{"seatId":"s-1","status":"AVAILABLE"}],"nextCursor":"c2"}"#)
        }
        let pagina = try await api.paginaDeAsientos(eventId: "ev_1", cursor: "c1")
        XCTAssertEqual(pagina.estados["s-1"], .disponible)
        XCTAssertEqual(pagina.siguiente, "c2")
        let url = try XCTUnwrap(ProtocoloFalso.peticiones.last?.url)
        XCTAssertTrue(url.path.hasSuffix("inventory/ev_1/seats"), url.absoluteString)
        let consulta = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        XCTAssertEqual(consulta.first { (q: URLQueryItem) -> Bool in q.name == "limit" }?.value, "5000")
        XCTAssertEqual(consulta.first { (q: URLQueryItem) -> Bool in q.name == "cursor" }?.value, "c1")
    }

    @MainActor
    func testSinSenalLosEstadosDeAsientoFallan() async {
        let api = apiConRespuestas { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (500, "{}") }
        do {
            _ = try await api.paginaDeAsientos(eventId: "ev_1")
            XCTFail("debía fallar")
        } catch {
            XCTAssertNotNil(error)
        }
    }
}
