import XCTest
@testable import BlackTicket

/// La ficha del evento con mapa: se lee fuera del hilo principal, se une a las ofertas, pide los asientos al acercar
/// y mantiene en un solo lugar lo que se eligió en la lista y en el mapa.
@MainActor
final class MapaModeloTests: XCTestCase {

    private func crearApi(
        conMapa: Bool = true,
        asientos: @escaping (URLRequest) -> (codigo: Int, cuerpo: String) = { (_: URLRequest) -> (codigo: Int, cuerpo: String) in
            (200, #"{"items":[],"nextCursor":null}"#)
        }
    ) -> ApiComprador {
        ProtocoloFalso.reiniciar()
        let ficha = String(decoding: MapaDePrueba.fichaJSON(conMapa: conMapa, conOfertas: true), as: UTF8.self)
        ProtocoloFalso.respuesta = { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            let ruta = peticion.url?.path ?? ""
            if ruta.contains("/seats") { return asientos(peticion) }
            if ruta.contains("waiting-room") { return (200, #"{"enabled":false}"#) }
            return (200, ficha)
        }
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let nombre = "BlackTicketPruebasModeloMapa"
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

    /// Espera (sin bloquear el hilo principal) a que algo ocurra; falla la prueba si no pasa en 5 s.
    private func esperar(_ descripcion: String, _ condicion: () -> Bool) async {
        for _ in 0..<250 {
            if condicion() { return }
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
        XCTFail("No ocurrió a tiempo: \(descripcion)")
    }

    private func modeloCargado(_ api: ApiComprador) async -> EventoModelo {
        let modelo = EventoModelo(slug: "evento-prueba")
        await modelo.cargar(api: api)
        return modelo
    }

    private func asientoDePlatea(_ n: Int) -> AsientoElegido {
        AsientoElegido(
            id: "p1-A-\(n)", ofertaId: "of-platea-1", zona: "Platea 1", fila: "A", numero: String(n),
            palco: 0, x: 100 + Double(n - 1) * 22, y: 300
        )
    }

    // MARK: Cargar el mapa

    func testLaFichaConMapaLoLeeYLoUneALasOfertas() async {
        let modelo = await modeloCargado(crearApi())
        XCTAssertEqual(modelo.mapaUi.eventId, "ev_1")
        await esperar("el mapa listo") { modelo.mapaUi.fase == .listo }
        XCTAssertEqual(modelo.mapaUi.mapa?.totalAsientos, 17)
        XCTAssertEqual(modelo.zonasMapa?.zonas.count, 3)
        XCTAssertNotNil(modelo.pintura)
        XCTAssertEqual(modelo.zonasMapa?.deOferta("of-platea-1")?.seccion.slug, "platea-1")
        XCTAssertTrue(modelo.hayAsientosEnMapa)
    }

    func testUnaFichaSinMapaDiceSinMapaDeUnaVezYSinEsqueleto() async {
        let modelo = await modeloCargado(crearApi(conMapa: false))
        // Al terminar de cargar la ficha, ya se sabe que no hay mapa: nunca pasa por «cargando» a la vista.
        XCTAssertEqual(modelo.mapaUi.fase, .sinMapa)
        XCTAssertNil(modelo.zonasMapa)
        XCTAssertNil(modelo.pintura)
        XCTAssertFalse(modelo.hayAsientosEnMapa)
    }

    func testAlRecargarLaFichaElMismoMapaSeConserva() async {
        let api = crearApi()
        let modelo = await modeloCargado(api)
        await esperar("el mapa listo") { modelo.mapaUi.fase == .listo }
        let primera = modelo.pintura
        await modelo.cargar(api: api)
        XCTAssertEqual(modelo.mapaUi.fase, .listo)
        XCTAssertTrue(modelo.pintura === primera, "no se vuelve a leer ni a dibujar lo que ya está listo")
    }

    // MARK: Lista y mapa dicen lo mismo

    func testElegirEnLaListaCentraElMapaYSueltaLosAsientosDeOtraZona() async {
        let modelo = await modeloCargado(crearApi())
        await esperar("el mapa listo") { modelo.mapaUi.fase == .listo }
        modelo.elegirAsientos([asientoDePlatea(1), asientoDePlatea(2)], zona: modelo.zonasMapa!.zonas[0])
        XCTAssertEqual(modelo.ofertaId, "of-platea-1")
        XCTAssertEqual(modelo.asientosElegidos.count, 2)
        XCTAssertNil(modelo.enfoque)

        modelo.elegirOferta("of-pista")
        XCTAssertEqual(modelo.ofertaId, "of-pista")
        XCTAssertTrue(modelo.asientosElegidos.isEmpty, "los asientos de la platea no valen en la pista")
        XCTAssertEqual(modelo.enfoque?.ofertaId, "of-pista")
        let primero = modelo.enfoque?.n
        modelo.elegirOferta("of-pista")
        XCTAssertNotEqual(modelo.enfoque?.n, primero, "cada pedido de centrar es nuevo")
    }

    func testTocarUnaZonaEnElMapaLaEligeSinCentrarlaDeNuevo() async throws {
        let modelo = await modeloCargado(crearApi())
        await esperar("el mapa listo") { modelo.mapaUi.fase == .listo }
        let zonas = try XCTUnwrap(modelo.zonasMapa)
        let pista = try XCTUnwrap(zonas.deOferta("of-pista"))
        let antes = modelo.eleccionDelMapa
        modelo.elegirDelMapa(pista)
        XCTAssertEqual(modelo.ofertaId, "of-pista")
        XCTAssertNil(modelo.enfoque)
        XCTAssertEqual(modelo.eleccionDelMapa, antes + 1)
        // Tocar la misma zona otra vez no mueve la lista.
        modelo.elegirDelMapa(pista)
        XCTAssertEqual(modelo.eleccionDelMapa, antes + 1)
    }

    func testConAsientosLaCantidadEsLaDeLosAsientosYSinEllosLaDelContador() async {
        let modelo = await modeloCargado(crearApi())
        await esperar("el mapa listo") { modelo.mapaUi.fase == .listo }
        modelo.elegirOferta("of-platea-1")
        modelo.cambiarCantidad(2)
        XCTAssertEqual(modelo.cantidadEfectiva, 3)
        let zona = modelo.zonasMapa!.zonas[0]
        modelo.elegirAsientos([asientoDePlatea(1), asientoDePlatea(2)], zona: zona)
        XCTAssertEqual(modelo.cantidadEfectiva, 2)
        modelo.quitarAsiento(asientoDePlatea(1))
        XCTAssertEqual(modelo.cantidadEfectiva, 1)
        modelo.quitarTodosLosAsientos()
        XCTAssertEqual(modelo.cantidadEfectiva, 3, "vuelve a mandar el contador")
    }

    func testElTopeDeAsientosEsElDeLaZona() async {
        let modelo = await modeloCargado(crearApi())
        await esperar("el mapa listo") { modelo.mapaUi.fase == .listo }
        modelo.elegirOferta("of-platea-1")
        // Platea 1 tiene 12 lugares; el tope por compra es 8.
        XCTAssertEqual(modelo.maximoAsientos, 8)
    }

    // MARK: Estados de asiento

    func testLosAsientosSePidenSoloAlAcercarYSeAcomodanPorSeccion() async {
        let api = crearApi(asientos: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in
            (200, #"{"items":[{"seatId":"p1-A-1","status":"AVAILABLE"},{"seatId":"p1-A-2","status":"HELD"}],"nextCursor":null}"#)
        })
        let modelo = await modeloCargado(api)
        await esperar("el mapa listo") { modelo.mapaUi.fase == .listo }
        XCTAssertEqual(modelo.mapaUi.faseAsientos, .ninguna, "abrir la ficha no pide 17,600 asientos")
        XCTAssertFalse(ProtocoloFalso.peticiones.contains { (p: URLRequest) -> Bool in (p.url?.path ?? "").contains("/seats") })

        modelo.cargarAsientos(api: api)
        XCTAssertEqual(modelo.mapaUi.faseAsientos, .cargando)
        await esperar("los asientos listos") { modelo.mapaUi.faseAsientos == .lista }
        XCTAssertEqual(modelo.mapaUi.estados?.estado(seccion: 0, indice: 0), .disponible)
        XCTAssertEqual(modelo.mapaUi.estados?.estado(seccion: 0, indice: 1), .apartado)
        XCTAssertEqual(modelo.mapaUi.estados?.estado(seccion: 0, indice: 2), .vendido)
    }

    func testUnAsientoQueOtraPersonaTomoSaleDeLaSeleccionAlSaberlo() async {
        let api = crearApi(asientos: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in
            (200, #"{"items":[{"seatId":"p1-A-1","status":"AVAILABLE"},{"seatId":"p1-A-2","status":"SOLD"}],"nextCursor":null}"#)
        })
        let modelo = await modeloCargado(api)
        await esperar("el mapa listo") { modelo.mapaUi.fase == .listo }
        modelo.elegirAsientos([asientoDePlatea(1), asientoDePlatea(2)], zona: modelo.zonasMapa!.zonas[0])
        modelo.cargarAsientos(api: api)
        await esperar("los asientos listos") { modelo.mapaUi.faseAsientos == .lista }
        XCTAssertEqual(modelo.asientosElegidos.map { (a: AsientoElegido) -> String in a.id }, ["p1-A-1"])
    }

    func testSinSenalLosAsientosQuedanSinSenalYSeReintenta() async {
        var fallar = true
        let api = crearApi(asientos: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in
            if fallar { return (500, "{}") }
            return (200, #"{"items":[{"seatId":"p1-A-1","status":"AVAILABLE"}],"nextCursor":null}"#)
        })
        let modelo = await modeloCargado(api)
        await esperar("el mapa listo") { modelo.mapaUi.fase == .listo }
        modelo.cargarAsientos(api: api)
        await esperar("sin señal") { modelo.mapaUi.faseAsientos == .sinSenal }
        XCTAssertNil(modelo.mapaUi.estados)
        // «Reintentar» pide otra vez; ahora sí hay señal.
        fallar = false
        modelo.cargarAsientos(api: api, forzar: true)
        await esperar("los asientos listos") { modelo.mapaUi.faseAsientos == .lista }
        XCTAssertEqual(modelo.mapaUi.estados?.estado(seccion: 0, indice: 0), .disponible)
    }

    func testPedirLosAsientosDosVecesNoRepiteLaPeticion() async {
        let api = crearApi(asientos: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in
            (200, #"{"items":[{"seatId":"p1-A-1","status":"AVAILABLE"}],"nextCursor":null}"#)
        })
        let modelo = await modeloCargado(api)
        await esperar("el mapa listo") { modelo.mapaUi.fase == .listo }
        modelo.cargarAsientos(api: api)
        await esperar("los asientos listos") { modelo.mapaUi.faseAsientos == .lista }
        let antes = ProtocoloFalso.peticiones.count
        modelo.cargarAsientos(api: api)
        modelo.cargarAsientos(api: api)
        XCTAssertEqual(ProtocoloFalso.peticiones.count, antes)
    }
}
