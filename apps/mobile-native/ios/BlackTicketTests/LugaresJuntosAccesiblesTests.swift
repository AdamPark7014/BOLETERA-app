import XCTest

@testable import BlackTicket

// «Mejor lugar» sin lugares juntos, «Necesito un lugar accesible» y la llave por intento del apartado (paridad con la web 401d84d8 y
// Android). Contra el API inventado (`ProtocoloFalso`): no se aparta ni se cobra nada de verdad.

final class CompraJuntosLogicaTests: XCTestCase {

    func testSoloElFalsoExplicitoDelMejorLugarConVariosBoletosPideElAviso() {
        XCTAssertTrue(CompraJuntos.pedirAviso(together: false, cantidad: 2, mejorLugar: true))
        XCTAssertFalse(CompraJuntos.pedirAviso(together: true, cantidad: 2, mejorLugar: true))
        XCTAssertFalse(CompraJuntos.pedirAviso(together: nil, cantidad: 2, mejorLugar: true), "El servidor no dijo nada: no se inventa")
        XCTAssertFalse(CompraJuntos.pedirAviso(together: false, cantidad: 1, mejorLugar: true), "Con un boleto «juntos» no significa nada")
        XCTAssertFalse(CompraJuntos.pedirAviso(together: false, cantidad: 2, mejorLugar: false), "Con asientos elegidos a mano no aplica")
    }

    func testElAvisoDiceLoMismoQueLaWeb() {
        XCTAssertEqual(CompraJuntos.aviso, "No hay lugares juntos. Estos son los más cercanos.")
    }

    func testLaUltimaPalabraNoQuedaSola() {
        XCTAssertEqual("Listo para cuando abra la venta.".sinPalabraSola, "Listo para cuando abra la\u{00A0}venta.")
        XCTAssertEqual("Aún no hay".sinPalabraSola, "Aún no hay")
        let largo: String = "Para regalar un boleto, ábrelo y toca «Transferir»."
        XCTAssertEqual(largo.sinPalabraSola, largo)
        XCTAssertEqual("".sinPalabraSola, "")
    }

    func testLosLugaresSeAgrupanPorZonaYFila() {
        let lineas = CompraJuntos.lineasDeLugares([
            "Platea 103 · Fila C · Asiento 7",
            "Platea 103 · Fila C · Asiento 8",
            "Platea 103 · Fila D · Asiento 1",
            "Pista",
        ])
        XCTAssertEqual(lineas, ["Platea 103 · Fila C · Asientos 7, 8", "Platea 103 · Fila D · Asiento 1", "Pista"])
        XCTAssertEqual(
            CompraJuntos.lineasDeLugares(["Mezanine · Fila A · Asiento 10", "Mezanine · Fila A · Asiento 3"]),
            ["Mezanine · Fila A · Asientos 3, 10"])
        XCTAssertEqual(CompraJuntos.lineasDeLugares([]), [])
    }

    func testElApartadoLeeElTogetherDelServidorTalCual() throws {
        func leer(_ extra: String) throws -> ApartadoResultado {
            let json = #"{"holds":[{"id":"h1"},{"id":"h2"}],"expiresAt":"2099-01-01T00:00:00.000Z"\#(extra)}"#
            return try JSONDecoder().decode(ApartadoResultado.self, from: Data(json.utf8))
        }
        XCTAssertEqual(try leer(#","together":false"#).together, false)
        XCTAssertEqual(try leer(#","together":true"#).together, true)
        XCTAssertNil(try leer("").together, "Sin el campo no hay aviso")
        XCTAssertEqual(try leer("").holdIds, ["h1", "h2"])
    }

    func testLaLlaveDelApartadoSeConservaMientrasNoHayRespuestaDefinitiva() {
        var contador = 0
        let generar: () -> String = {
            contador += 1
            return "hold-\(contador)"
        }
        var llave = LlaveDeApartado()
        let huella = LlaveDeApartado.calcularHuella(
            eventId: "ev", offerId: "of", cantidad: 2, mejorLugar: true, asientos: [], codigo: nil
        )
        XCTAssertEqual(llave.llavePara(huella: huella, generar: generar), "hold-1")
        XCTAssertEqual(llave.llavePara(huella: huella, generar: generar), "hold-1", "Reintento del mismo apartado: misma llave")
        let otra = LlaveDeApartado.calcularHuella(
            eventId: "ev", offerId: "of", cantidad: 3, mejorLugar: true, asientos: [], codigo: nil
        )
        XCTAssertEqual(llave.llavePara(huella: otra, generar: generar), "hold-2", "Otra cantidad es otro apartado")
        llave.terminar()
        XCTAssertEqual(llave.llavePara(huella: otra, generar: generar), "hold-3", "Terminado el intento, el siguiente es nuevo")
    }

    func testSoloUnCuatroCientosCierraElIntento() {
        XCTAssertTrue(LlaveDeApartado.cierraElIntento(codigoHttp: 409))
        XCTAssertTrue(LlaveDeApartado.cierraElIntento(codigoHttp: 400))
        XCTAssertFalse(LlaveDeApartado.cierraElIntento(codigoHttp: 0), "Sin señal: no se sabe si llegó")
        XCTAssertFalse(LlaveDeApartado.cierraElIntento(codigoHttp: 500))
        XCTAssertFalse(LlaveDeApartado.cierraElIntento(codigoHttp: 503))
    }

    func testLaHuellaDelApartadoNoDependeDelOrdenDeLosAsientos() {
        let a = LlaveDeApartado.calcularHuella(
            eventId: "ev", offerId: "of", cantidad: 2, mejorLugar: false, asientos: ["b", "a"], codigo: " vip "
        )
        let b = LlaveDeApartado.calcularHuella(
            eventId: "ev", offerId: "of", cantidad: 2, mejorLugar: false, asientos: ["a", "b"], codigo: "VIP"
        )
        XCTAssertEqual(a, b)
    }

    func testLaPaginaDeAsientosLeeCualesSonAccesibles() throws {
        let crudo = #"{"items":[{"seatId":"s1","status":"AVAILABLE","accessible":true},{"seatId":"s2","status":"AVAILABLE","accessible":false},{"seatId":"s3","status":"HELD"}],"nextCursor":null}"#
        let pagina = try parsePaginaAsientos(Data(crudo.utf8))
        XCTAssertEqual(pagina.accesibles, ["s1"])
        XCTAssertEqual(pagina.estados.count, 3)
    }

    func testElTextoVacioDiceLaVerdadDelFiltro() {
        XCTAssertEqual(ListaDeLugares.textoSinLugares(soloAccesibles: false, hayAccesiblesMarcados: true), "No hay lugares libres en esta zona.")
        XCTAssertEqual(ListaDeLugares.textoSinLugares(soloAccesibles: true, hayAccesiblesMarcados: true), "Por ahora no hay lugares accesibles libres.")
        XCTAssertEqual(
            ListaDeLugares.textoSinLugares(soloAccesibles: true, hayAccesiblesMarcados: false),
            "Este evento no tiene lugares accesibles marcados en el plano."
        )
    }
}

@MainActor
final class LugaresJuntosAccesiblesModeloTests: XCTestCase {

    private let vigente = "2099-01-01T00:10:00.000Z"
    private let vencido = "2020-01-01T00:10:00.000Z"

    /// Un API inventado con la ficha de prueba (Platea 1 con asientos), la sesión de invitado, los asientos y el apartado que se pida.
    private func crearApi(
        apartado: @escaping (URLRequest) -> (codigo: Int, cuerpo: String),
        asientos: String = #"{"items":[],"nextCursor":null}"#
    ) -> ApiComprador {
        ProtocoloFalso.reiniciar()
        let ficha = String(decoding: MapaDePrueba.fichaJSON(conMapa: true, conOfertas: true), as: UTF8.self)
        ProtocoloFalso.respuesta = { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            let ruta: String = peticion.url?.path ?? ""
            if ruta.hasSuffix("inventory/session") { return (200, #"{"sessionId":"inv-1","expiresAt":"2099-01-01T00:00:00.000Z"}"#) }
            if ruta.contains("/seats") { return (200, asientos) }
            if ruta.contains("waiting-room") { return (200, #"{"enabled":false}"#) }
            if ruta.contains("/payments/") { return (404, "{}") }
            if peticion.httpMethod == "DELETE", ruta.contains("inventory/holds/") { return (200, "{}") }
            if peticion.httpMethod == "POST", ruta.contains("inventory/holds") { return apartado(peticion) }
            return (200, ficha)
        }
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let nombre = "BlackTicketPruebasJuntos"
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

    private func esperar(_ descripcion: String, _ condicion: () -> Bool) async {
        for _ in 0..<250 {
            if condicion() { return }
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
        XCTFail("No ocurrió a tiempo: \(descripcion)")
    }

    private func modeloListo(_ api: ApiComprador, boletos: Int = 2) async -> EventoModelo {
        let modelo = EventoModelo(slug: "evento-prueba")
        await modelo.cargar(api: api)
        await esperar("el mapa listo") { modelo.mapaUi.fase == .listo }
        modelo.elegirOferta("of-platea-1")
        modelo.cantidad = boletos
        return modelo
    }

    private func peticionesDeApartado() -> [URLRequest] {
        ProtocoloFalso.peticiones.filter { (p: URLRequest) -> Bool in
            p.httpMethod == "POST" && (p.url?.path ?? "").hasSuffix("inventory/holds/best-available")
        }
    }

    private func liberaciones() -> [String] {
        ProtocoloFalso.peticiones.compactMap { (p: URLRequest) -> String? in
            guard p.httpMethod == "DELETE", let ruta = p.url?.path, ruta.contains("inventory/holds/") else { return nil }
            return ruta.components(separatedBy: "/").last
        }
    }

    private func apartadoSinJuntos(expira: String) -> String {
        #"{"holds":[{"id":"h1"},{"id":"h2"}],"expiresAt":"\#(expira)","together":false,"seats":[{"section":"Platea 1","row":"A","seatNumber":"1"},{"section":"Platea 1","row":"A","seatNumber":"3"}]}"#
    }

    // MARK: Sin lugares juntos

    func testSinLugaresJuntosNoSeMandaAPagarEnSilencio() async {
        let respuesta = apartadoSinJuntos(expira: vigente)
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (200, respuesta) })
        let modelo = await modeloListo(api)
        await modelo.apartar(api: api)

        let pendiente = modelo.sinJuntos
        XCTAssertNotNil(pendiente, "Se avisa antes de pagar")
        XCTAssertNil(modelo.irAPago, "No se manda a pagar sin que la persona decida")
        XCTAssertNotNil(modelo.apartado, "Los lugares siguen apartados mientras decide")
        XCTAssertEqual(pendiente?.lineas, ["Platea 1 · Fila A · Asientos 1, 3"])
        XCTAssertEqual(pendiente?.apartado.holdIds, ["h1", "h2"])
        XCTAssertFalse(modelo.puedeApartar, "Un segundo toque no aparta otra vez")
    }

    func testContinuarRevisaQueElApartadoSigaVigenteYManda() async {
        let respuesta = apartadoSinJuntos(expira: vigente)
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (200, respuesta) })
        let modelo = await modeloListo(api)
        await modelo.apartar(api: api)
        modelo.continuarSinJuntos()
        XCTAssertNil(modelo.sinJuntos)
        XCTAssertNil(modelo.irAPago, "El pago se abre cuando la hoja termina de cerrarse")
        XCTAssertEqual(modelo.atenderDecisionDelAviso(), .pagar)
        XCTAssertEqual(modelo.irAPago?.holdIds, ["h1", "h2"])
        XCTAssertNil(modelo.atenderDecisionDelAviso(), "La decisión se atiende una sola vez")
        XCTAssertTrue(liberaciones().isEmpty, "Continuar no suelta nada")
    }

    func testContinuarConElApartadoVencidoNoManda() async {
        let respuesta = apartadoSinJuntos(expira: vencido)
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (200, respuesta) })
        let modelo = await modeloListo(api)
        await modelo.apartar(api: api)
        XCTAssertNotNil(modelo.sinJuntos)
        modelo.continuarSinJuntos()
        XCTAssertNil(modelo.atenderDecisionDelAviso())
        XCTAssertNil(modelo.irAPago, "No se manda a pagar un lugar que ya no es suyo")
        XCTAssertNil(modelo.apartado)
        XCTAssertNotNil(modelo.avisoVencido)
    }

    func testBuscarOtraZonaSueltaLosLugaresYDejaLaZonaSinElegir() async {
        let respuesta = apartadoSinJuntos(expira: vigente)
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (200, respuesta) })
        let modelo = await modeloListo(api)
        await modelo.apartar(api: api)
        modelo.buscarOtraZona()
        XCTAssertNil(modelo.sinJuntos)
        XCTAssertNil(modelo.apartado)
        XCTAssertNil(modelo.ofertaId, "La lista de zonas queda para elegir otra")
        XCTAssertEqual(modelo.atenderDecisionDelAviso(), .otraZona)
        XCTAssertNil(modelo.irAPago)
        await esperar("los lugares devueltos a la venta") { liberaciones().count == 2 }
        XCTAssertEqual(Set(liberaciones()), ["h1", "h2"])
    }

    func testCambiarLaCantidadOLaZonaSueltaLosLugares() async {
        let respuesta = apartadoSinJuntos(expira: vigente)
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (200, respuesta) })
        let modelo = await modeloListo(api)
        await modelo.apartar(api: api)
        modelo.cambiarCantidad(1)
        XCTAssertNil(modelo.sinJuntos)
        XCTAssertNil(modelo.apartado)
        await esperar("los lugares devueltos a la venta") { liberaciones().count == 2 }

        await modelo.apartar(api: api)
        XCTAssertNotNil(modelo.sinJuntos)
        modelo.elegirOferta("of-pista")
        XCTAssertNil(modelo.sinJuntos)
        await esperar("los segundos lugares devueltos") { liberaciones().count == 4 }
    }

    func testSalirDeLaFichaSueltaLosLugaresApartados() async {
        let respuesta = apartadoSinJuntos(expira: vigente)
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (200, respuesta) })
        let modelo = await modeloListo(api)
        await modelo.apartar(api: api)
        modelo.liberarSinJuntosSiHay()
        XCTAssertNil(modelo.sinJuntos)
        XCTAssertNil(modelo.apartado)
        await esperar("los lugares devueltos a la venta") { liberaciones().count == 2 }
    }

    func testConTogetherVerdaderoOSinElAvisoVaDirectoAPagar() async {
        let junto = #"{"holds":[{"id":"h1"},{"id":"h2"}],"expiresAt":"2099-01-01T00:10:00.000Z","together":true}"#
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (200, junto) })
        let modelo = await modeloListo(api)
        await modelo.apartar(api: api)
        XCTAssertNil(modelo.sinJuntos)
        XCTAssertNotNil(modelo.irAPago)

        let sinCampo = #"{"holds":[{"id":"h3"},{"id":"h4"}],"expiresAt":"2099-01-01T00:10:00.000Z"}"#
        let api2 = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (200, sinCampo) })
        let modelo2 = await modeloListo(api2)
        await modelo2.apartar(api: api2)
        XCTAssertNil(modelo2.sinJuntos)
        XCTAssertNotNil(modelo2.irAPago)
    }

    func testConUnSoloBoletoNoSeAvisa() async {
        let respuesta = #"{"holds":[{"id":"h1"}],"expiresAt":"2099-01-01T00:10:00.000Z","together":false}"#
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (200, respuesta) })
        let modelo = await modeloListo(api, boletos: 1)
        await modelo.apartar(api: api)
        XCTAssertNil(modelo.sinJuntos)
        XCTAssertNotNil(modelo.irAPago)
    }

    func testElegirOtraVezDevuelveLosLugaresALaVenta() async {
        let junto = #"{"holds":[{"id":"h1"},{"id":"h2"}],"expiresAt":"2099-01-01T00:10:00.000Z","together":true}"#
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (200, junto) })
        let modelo = await modeloListo(api)
        await modelo.apartar(api: api)
        XCTAssertEqual(modelo.apartado?.sesionInvitado, "inv-1")
        XCTAssertEqual(peticionesDeApartado().first?.value(forHTTPHeaderField: "x-session-id"), "inv-1")
        modelo.olvidarApartado()
        XCTAssertNil(modelo.apartado)
        await esperar("los lugares devueltos a la venta") { liberaciones().count == 2 }
        XCTAssertEqual(Set(liberaciones()), ["h1", "h2"])
    }

    // MARK: Un solo apartado por intento

    func testDosToquesAlMismoTiempoApartanUnaSolaVez() async {
        let junto = #"{"holds":[{"id":"h1"},{"id":"h2"}],"expiresAt":"2099-01-01T00:10:00.000Z","together":true}"#
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (200, junto) })
        let modelo = await modeloListo(api)
        let a: Task<Void, Never> = Task { await modelo.apartar(api: api) }
        let b: Task<Void, Never> = Task { await modelo.apartar(api: api) }
        let c: Task<Void, Never> = Task { await modelo.apartar(api: api) }
        await a.value
        await b.value
        await c.value
        XCTAssertEqual(peticionesDeApartado().count, 1, "Un solo apartado en el servidor")
        XCTAssertNotNil(modelo.irAPago)
    }

    func testTrasUnFalloSinRespuestaDefinitivaElReintentoLlevaLaMismaLlave() async {
        var respuestas: [(codigo: Int, cuerpo: String)] = [(500, "{}")]
        let junto = #"{"holds":[{"id":"h1"},{"id":"h2"}],"expiresAt":"2099-01-01T00:10:00.000Z","together":true}"#
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in
            if respuestas.isEmpty { return (200, junto) }
            return respuestas.removeFirst()
        })
        let modelo = await modeloListo(api)
        await modelo.apartar(api: api)
        XCTAssertNotNil(modelo.errorApartar)
        XCTAssertNil(modelo.irAPago)
        await modelo.apartar(api: api)
        XCTAssertNotNil(modelo.irAPago)
        let llaves: [String] = peticionesDeApartado().compactMap { (p: URLRequest) -> String? in
            p.value(forHTTPHeaderField: "Idempotency-Key")
        }
        XCTAssertEqual(llaves.count, 2)
        XCTAssertEqual(llaves.first, llaves.last, "Si la primera respuesta se perdió, el servidor no aparta dos veces")
    }

    func testTrasUnRechazoDelServidorOUnApartadoHechoElSiguienteIntentoLlevaLlaveNueva() async {
        var respuestas: [(codigo: Int, cuerpo: String)] = [(409, #"{"message":"Seat taken"}"#)]
        let junto = #"{"holds":[{"id":"h1"},{"id":"h2"}],"expiresAt":"2099-01-01T00:10:00.000Z","together":true}"#
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in
            if respuestas.isEmpty { return (200, junto) }
            return respuestas.removeFirst()
        })
        let modelo = await modeloListo(api)
        await modelo.apartar(api: api)
        XCTAssertNotNil(modelo.errorApartar)
        await modelo.apartar(api: api)
        XCTAssertNotNil(modelo.irAPago)
        // Se volvió a la ficha y se compra lo mismo otra vez: es otro apartado.
        modelo.olvidarApartado()
        await modelo.apartar(api: api)
        let llaves: [String] = peticionesDeApartado().compactMap { (p: URLRequest) -> String? in
            p.value(forHTTPHeaderField: "Idempotency-Key")
        }
        XCTAssertEqual(llaves.count, 3)
        XCTAssertEqual(Set(llaves).count, 3, "Un rechazo (409) y un apartado hecho cierran el intento: cada uno lleva su llave")
    }

    // MARK: Lugar accesible

    private func asientosDePrueba() -> String {
        #"{"items":[{"seatId":"p1-A-1","status":"AVAILABLE","accessible":true},{"seatId":"p1-A-2","status":"AVAILABLE","accessible":false},{"seatId":"p1-A-3","status":"HELD","accessible":true},{"seatId":"p1-B-1","status":"AVAILABLE","accessible":true}],"nextCursor":null}"#
    }

    func testLaListaConElFiltroDeAccesiblesSoloEnseñaLosLibresYAccesibles() async throws {
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (200, "{}") }, asientos: asientosDePrueba())
        let modelo = await modeloListo(api)
        modelo.cargarAsientos(api: api)
        await esperar("los asientos") { modelo.mapaUi.faseAsientos == .lista }
        let zonas = try XCTUnwrap(modelo.zonasMapa)
        let estados = try XCTUnwrap(modelo.mapaUi.estados)

        let accesibles = ListaDeLugares.grupos(zonas: zonas, estados: estados, soloAccesibles: true, ofertaId: nil)
        XCTAssertEqual(accesibles.count, 1, "El palco está agotado y la pista no tiene asientos")
        XCTAssertEqual(accesibles.first?.zona, "Platea 1")
        let idsDeAccesibles: [String] = (accesibles.first?.lugares ?? []).map { (l: LugarDeLista) -> String in l.id }
        XCTAssertEqual(idsDeAccesibles, ["p1-A-1", "p1-B-1"], "El apartado por otra persona no sale")
        let todosAccesibles: Bool = (accesibles.first?.lugares ?? []).allSatisfy { (l: LugarDeLista) -> Bool in l.accesible }
        XCTAssertTrue(todosAccesibles)

        let todos = ListaDeLugares.grupos(zonas: zonas, estados: estados, soloAccesibles: false, ofertaId: "of-platea-1")
        let idsDeTodos: [String] = (todos.first?.lugares ?? []).map { (l: LugarDeLista) -> String in l.id }
        XCTAssertEqual(idsDeTodos, ["p1-A-1", "p1-A-2", "p1-B-1"])
        let segundo: LugarDeLista? = (todos.first?.lugares ?? []).first { (l: LugarDeLista) -> Bool in l.id == "p1-A-2" }
        XCTAssertEqual(segundo?.accesible, false)

        let otraZona = ListaDeLugares.grupos(zonas: zonas, estados: estados, soloAccesibles: false, ofertaId: "of-pista")
        XCTAssertTrue(otraZona.isEmpty)

        let conTope = ListaDeLugares.grupos(zonas: zonas, estados: estados, soloAccesibles: false, ofertaId: nil, tope: 2)
        XCTAssertEqual(conTope.first?.lugares.count, 2)
        XCTAssertEqual(conTope.first?.sinMostrar, 1)
    }

    func testEscogerUnLugarAccesibleDeLaListaLoDejaElegidoYLaZonaTambien() async throws {
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (200, "{}") }, asientos: asientosDePrueba())
        let modelo = await modeloListo(api)
        modelo.cargarAsientos(api: api)
        await esperar("los asientos") { modelo.mapaUi.faseAsientos == .lista }
        let zonas = try XCTUnwrap(modelo.zonasMapa)
        let estados = try XCTUnwrap(modelo.mapaUi.estados)
        let lugar = try XCTUnwrap(
            ListaDeLugares.grupos(zonas: zonas, estados: estados, soloAccesibles: true, ofertaId: nil).first?.lugares.first
        )
        XCTAssertNil(modelo.alternarAsientoDeLista(lugar.asiento))
        let elegidos: [String] = modelo.asientosElegidos.map { (a: AsientoElegido) -> String in a.id }
        XCTAssertEqual(elegidos, ["p1-A-1"])
        XCTAssertEqual(modelo.ofertaId, "of-platea-1")
        // Volver a tocarlo lo quita.
        XCTAssertNil(modelo.alternarAsientoDeLista(lugar.asiento))
        XCTAssertTrue(modelo.asientosElegidos.isEmpty)
    }

    func testSinAsientosMarcadosAccesiblesElServidorViejoNoInventaNinguno() async throws {
        let sinCampo = #"{"items":[{"seatId":"p1-A-1","status":"AVAILABLE"},{"seatId":"p1-A-2","status":"AVAILABLE"}],"nextCursor":null}"#
        let api = crearApi(apartado: { (_: URLRequest) -> (codigo: Int, cuerpo: String) in (200, "{}") }, asientos: sinCampo)
        let modelo = await modeloListo(api)
        modelo.cargarAsientos(api: api)
        await esperar("los asientos") { modelo.mapaUi.faseAsientos == .lista }
        let zonas = try XCTUnwrap(modelo.zonasMapa)
        let estados = try XCTUnwrap(modelo.mapaUi.estados)
        XCTAssertTrue(estados.accesibles.isEmpty)
        XCTAssertTrue(ListaDeLugares.grupos(zonas: zonas, estados: estados, soloAccesibles: true, ofertaId: nil).isEmpty)
    }
}
