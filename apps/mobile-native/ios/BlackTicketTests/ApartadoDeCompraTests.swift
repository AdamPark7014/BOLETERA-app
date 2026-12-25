import XCTest

@testable import BlackTicket

// `POST orders` solo cobra un apartado de quien compra (su sesión de invitado o su cuenta): qué viaja en `x-session-id`, qué pasa
// con el token vencido y con el 409 `HOLD_NOT_YOURS`. Contra el API inventado (`ProtocoloFalso`): no sale ninguna petición real.

private let cotizacion = #"{"subtotal":900,"fees":0,"taxes":0,"total":900,"discount":0,"lines":[]}"#
private let ordenCreada = #"{"publicId":"ord_1","accessToken":"tok","totalAmount":"900","paymentAction":{"reference":"1234567890"}}"#
private let noEsTuyo = #"{"statusCode":409,"code":"HOLD_NOT_YOURS","message":"Ese apartado no vale para esta compra. Vuelve al evento y elige de nuevo."}"#
private let sinPermiso = #"{"statusCode":401,"message":"Unauthorized"}"#
private let invitadoNuevo = #"{"sessionId":"v2.apartado","expiresAt":"2099-01-01T00:00:00.000Z"}"#
private let unApartado = #"{"holds":[{"id":"h1"}],"expiresAt":"2099-01-01T00:10:00.000Z"}"#

@MainActor
final class ApartadoDeCompraTests: XCTestCase {

    private var almacen = AlmacenMemoria()
    private var caja = CajaDeToken()

    private func crearApi(token: String? = nil, renovacion: String? = nil) -> ApiComprador {
        ProtocoloFalso.reiniciar()
        almacen = AlmacenMemoria()
        caja = CajaDeToken()
        caja.valor = token
        caja.renovacion = renovacion
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let cliente = ApiClient(
            base: URL(string: "https://api.prueba.test/api/v1")!, caja: caja, sesion: URLSession(configuration: config)
        )
        return ApiComprador(api: cliente, almacen: almacen)
    }

    private func responder(orden: @escaping () -> (codigo: Int, cuerpo: String) = { (200, ordenCreada) }) {
        ProtocoloFalso.respuesta = { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            let ruta: String = peticion.url?.path ?? ""
            let token: String = peticion.value(forHTTPHeaderField: "Authorization") ?? ""
            if ruta.hasSuffix("/inventory/session") { return (200, invitadoNuevo) }
            if peticion.httpMethod == "DELETE" { return (200, #"{"released":true}"#) }
            if ruta.hasSuffix("/inventory/holds") { return (200, unApartado) }
            if ruta.hasSuffix("/auth/me") { return token == "Bearer vencido" ? (401, sinPermiso) : (200, "{}") }
            if ruta.hasSuffix("/auth/refresh") { return (200, #"{"accessToken":"nuevo","refreshToken":"r2"}"#) }
            if ruta.hasSuffix("/pricing/calculate-cart") { return (200, cotizacion) }
            if ruta.hasSuffix("/orders") { return orden() }
            return (404, "{}")
        }
    }

    private func peticiones(_ metodo: String, _ final: String) -> [URLRequest] {
        ProtocoloFalso.peticiones.filter { (p: URLRequest) -> Bool in
            p.httpMethod == metodo && (p.url?.path ?? "").hasSuffix(final)
        }
    }

    private func sesiones(_ lista: [URLRequest]) -> [String?] {
        lista.map { (p: URLRequest) -> String? in p.value(forHTTPHeaderField: "x-session-id") }
    }

    private func apartar(_ api: ApiComprador) async throws -> ApartadoResultado {
        try await api.apartar(eventId: "ev", offerId: "of", cantidad: 1, codigoAcceso: nil, mejorLugar: false)
    }

    private func crearOrden(_ api: ApiComprador, _ apartado: ApartadoResultado) async throws -> OrdenCreada {
        try await api.crearOrden(
            eventId: "ev", holdIds: apartado.holdIds, offerId: "of", nombre: "Ana Pérez", correo: "ana@correo.com", celular: nil,
            metodo: "SPEI", mensualidades: nil, tipos: [], llaveIdempotencia: "ord-prueba",
            sesionDelApartado: apartado.sesionInvitado
        )
    }

    /// El teléfono guarda otra sesión de invitado (se renovó a media compra).
    private func guardarOtraSesion() {
        AlmacenCompra(almacen: almacen).guardarSesionInvitado(id: "v2.otra", venceEn: "2099-01-01T00:00:00.000Z")
    }

    // MARK: El reloj es el del servidor

    func testElRelojDelPagoEsElDelServidor() async {
        let ahora = Date(timeIntervalSince1970: 1_798_000_000)
        let viejo = Formato.iso(ahora.addingTimeInterval(600))
        func reloj(_ segundos: @escaping () async throws -> Int) async -> String? {
            await CompraReloj.vencimientoDelServidor(actual: viejo, ahora: { ahora }, segundos: segundos)
        }
        func falla(_ codigo: Int, _ json: String) -> () async throws -> Int {
            { throw ApiError.desde(codigo: codigo, cuerpo: Data(json.utf8)) }
        }
        let vivo = await reloj { 90 }
        XCTAssertEqual(vivo, Formato.iso(ahora.addingTimeInterval(90)))
        // Solo vence si el servidor lo dice. API anterior (404), ya comprado o sin señal: se deja el que había.
        let vencido = await reloj(falla(409, #"{"code":"HOLD_EXPIRED","message":"x"}"#))
        XCTAssertEqual(vencido, Formato.iso(ahora))
        let sinRuta = await reloj(falla(404, #"{"message":"Cannot GET","error":"Not Found"}"#))
        XCTAssertEqual(sinRuta, viejo)
        let comprado = await reloj(falla(409, #"{"code":"HOLD_CONVERTED","message":"x"}"#))
        XCTAssertEqual(comprado, viejo)
        let sinSenal = await reloj { throw ApiError.sinConexion }
        XCTAssertEqual(sinSenal, viejo)
    }

    func testPreguntarPorElApartadoLlevaLaSesionConLaQueSeAparto() async throws {
        let api = crearApi()
        ProtocoloFalso.respuesta = { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            (200, #"{"holdIds":["h1"],"ttlSeconds":90}"#)
        }
        let quedan = try await api.segundosDelApartado(["h1", "h2"], sesion: "v2.apartado")
        XCTAssertEqual(quedan, 90)
        let hechas = peticiones("GET", "/inventory/holds/status")
        XCTAssertEqual(sesiones(hechas), ["v2.apartado"])
        XCTAssertEqual(hechas.first?.url?.query?.removingPercentEncoding, "ids=h1,h2")
    }

    // MARK: Renovar solo con la persona en el pago

    /// Corre el reloj segundo a segundo hasta que vence, con la persona tocando solo en `toques` (segundos desde el inicio).
    private func renovacionesPedidas(_ toques: Set<Int>, dura: Int = 15 * 60) -> [Int] {
        var vigia = VigiaDeRenovacion()
        let inicio = Date(timeIntervalSince1970: 1_798_000_000)
        let vence = inicio.addingTimeInterval(Double(dura))
        var pedidas: [Int] = []
        for t in 0...dura {
            let ahora = inicio.addingTimeInterval(Double(t))
            if toques.contains(t) { vigia.huboActividad(ahora) }
            if vigia.tocaPedir(["h1"], vence: vence, ahora: ahora) { pedidas.append(t) }
        }
        return pedidas
    }

    func testConLaPantallaAbiertaSinUsoNoSeRenuevaYElRelojCorre() {
        XCTAssertEqual(renovacionesPedidas([]), [])
        // Llenó sus datos al entrar y se fue: a los 13 minutos ya no cuenta como activa.
        XCTAssertEqual(renovacionesPedidas([0, 30, 60]), [])
    }

    func testQuienSigueEnElPagoSeRenuevaAlFaltarDosMinutos() {
        XCTAssertEqual(renovacionesPedidas([12 * 60]).first, 13 * 60)
        XCTAssertEqual(renovacionesPedidas([14 * 60]).first, 14 * 60)
    }

    func testLoQueContestaRenovarYConElTopeNoSeInsiste() async {
        func falla(_ codigo: Int, _ json: String) -> () async throws -> Int {
            { throw ApiError.desde(codigo: codigo, cuerpo: Data(json.utf8)) }
        }
        let bien = await Renovacion.pedir { 900 }
        XCTAssertEqual(bien, .renovado(segundos: 900))
        let vencido = await Renovacion.pedir(falla(409, #"{"code":"HOLD_EXPIRED","message":"x"}"#))
        XCTAssertEqual(vencido, .vencido)
        let sinRuta = await Renovacion.pedir(falla(404, #"{"message":"Cannot POST","error":"Not Found"}"#))
        XCTAssertEqual(sinRuta, .noMas)
        let tope = await Renovacion.pedir(falla(409, #"{"code":"HOLD_RENEW_LIMIT","message":"x"}"#))
        XCTAssertEqual(tope, .noMas)
        let sinSenal = await Renovacion.pedir { throw ApiError.sinConexion }
        XCTAssertEqual(sinSenal, .sinRespuesta)

        var vigia = VigiaDeRenovacion()
        let ahora = Date(timeIntervalSince1970: 1_798_000_000)
        vigia.huboActividad(ahora)
        XCTAssertTrue(vigia.tocaPedir(["h1"], vence: ahora.addingTimeInterval(60), ahora: ahora))
        vigia.anotar(["h1"], .noMas)
        XCTAssertFalse(vigia.tocaPedir(["h1"], vence: ahora.addingTimeInterval(60), ahora: ahora.addingTimeInterval(30)))
    }

    func testRenovarLlevaLaSesionConLaQueSeAparto() async throws {
        let api = crearApi()
        ProtocoloFalso.respuesta = { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            (201, #"{"holdIds":["h1"],"ttlSeconds":900}"#)
        }
        let quedan = try await api.renovarApartado(["h1"], sesion: "v2.apartado")
        XCTAssertEqual(quedan, 900)
        XCTAssertEqual(sesiones(peticiones("POST", "/inventory/holds/renew")), ["v2.apartado"])
    }

    // MARK: La misma sesión en toda la compra

    func testSinCuentaApartarSoltarYPagarLlevanLaSesionDelApartado() async throws {
        let api = crearApi()
        responder()
        let apartado = try await apartar(api)
        XCTAssertEqual(apartado.sesionInvitado, "v2.apartado")
        guardarOtraSesion()
        _ = try await crearOrden(api, apartado)
        await api.soltarApartados(apartado.holdIds, sesion: apartado.sesionInvitado)

        XCTAssertEqual(sesiones(peticiones("POST", "/inventory/holds")), ["v2.apartado"])
        XCTAssertEqual(sesiones(peticiones("POST", "/orders")), ["v2.apartado"])
        XCTAssertEqual(sesiones(peticiones("DELETE", "/inventory/holds/h1")), ["v2.apartado"])
        XCTAssertTrue(peticiones("GET", "/auth/me").isEmpty, "Sin cuenta no hay cuenta que tocar")
    }

    func testConCuentaSeTocaLaCuentaAntesDeCrearLaOrden() async throws {
        let api = crearApi(token: "vigente", renovacion: "r1")
        responder()
        let apartado = try await apartar(api)
        _ = try await crearOrden(api, apartado)

        let rutas: [String] = ProtocoloFalso.peticiones.map { (p: URLRequest) -> String in p.url?.lastPathComponent ?? "" }
        XCTAssertEqual(rutas, ["session", "holds", "me", "orders"])
        let orden = peticiones("POST", "/orders").first
        XCTAssertEqual(orden?.value(forHTTPHeaderField: "Authorization"), "Bearer vigente")
        XCTAssertEqual(orden?.value(forHTTPHeaderField: "x-session-id"), "v2.apartado")
    }

    func testEntrandoAMediaCompraElApartadoSigueSiendoSuyo() async throws {
        let api = crearApi()
        responder()
        let apartado = try await apartar(api)
        caja.valor = "vigente"
        guardarOtraSesion()
        _ = try await crearOrden(api, apartado)

        let orden = peticiones("POST", "/orders").first
        XCTAssertEqual(orden?.value(forHTTPHeaderField: "Authorization"), "Bearer vigente")
        XCTAssertEqual(orden?.value(forHTTPHeaderField: "x-session-id"), "v2.apartado")
    }

    // MARK: Token vencido a media compra

    func testConElTokenVencidoSeRenuevaAntesDeCrearLaOrden() async throws {
        let api = crearApi(token: "vencido", renovacion: "r1")
        responder()
        let apartado = try await apartar(api)
        _ = try await crearOrden(api, apartado)

        XCTAssertEqual(peticiones("POST", "/auth/refresh").count, 1)
        let ordenes = peticiones("POST", "/orders")
        XCTAssertEqual(ordenes.count, 1)
        XCTAssertEqual(ordenes.first?.value(forHTTPHeaderField: "Authorization"), "Bearer nuevo")
        XCTAssertEqual(ordenes.first?.value(forHTTPHeaderField: "x-session-id"), "v2.apartado")
    }

    func testSiLaSesionYaNoSePuedeRenovarNoSeCreaLaOrden() async throws {
        let api = crearApi(token: "vencido")
        responder()
        let apartado = try await apartar(api)
        do {
            _ = try await crearOrden(api, apartado)
            XCTFail("Debía fallar antes de crear la orden")
        } catch let error as ApiError {
            XCTAssertEqual(error.codigo, 401)
        }
        XCTAssertTrue(peticiones("POST", "/orders").isEmpty, "No se creó ni se cobró nada")
    }

    // MARK: El 409 «no es tuyo»

    private func apartadoDePago(_ holdIds: [String]) -> CompraApartado {
        let zona = Oferta(
            id: "of_p", name: "Platea", zone: nil, basePrice: 450, allInPrice: 450, remainingQuantity: nil,
            isAvailable: true, minAge: nil, buyerTypePrices: []
        )
        let evento = EventoCatalogo(
            id: "ev_p", slug: "slug-p", title: "Evento P", startsAt: "2099-03-14T02:00:00.000Z",
            venueName: "Foro Sol", city: "Ciudad de México", image: nil, minPriceAllIn: 450, currency: "MXN",
            offers: [zona], venueAddress: nil, ageSummary: nil, eventMinAge: nil, supportWhatsapp: nil,
            boxOfficeHours: nil, artists: [], buyerTypes: [], category: "MUSIC", genre: nil, salesStartAt: nil, allowResale: true
        )
        return CompraApartado(
            evento: evento, oferta: zona, cantidad: 2, holdIds: holdIds, expiresAt: "2099-01-01T00:00:00.000Z",
            etiquetasLugares: [], config: ConfigPago.respaldo, sesionInvitado: "v2.apartado"
        )
    }

    private func pago(_ api: ApiComprador, _ holdIds: [String], _ rechazos: RechazosDeApartado) async -> CheckoutModelo {
        let modelo = CheckoutModelo(apartado: apartadoDePago(holdIds), rechazos: rechazos)
        modelo.nombre = "Ana Pérez"
        modelo.correo = "ana@correo.com"
        await modelo.cotizar(api: api)
        return modelo
    }

    func testElPrimer409OfreceElegirOtraVezYElSegundoSueltaYVuelveAlEvento() async {
        let api = crearApi()
        responder(orden: { (409, noEsTuyo) })
        let rechazos = RechazosDeApartado()

        let primero = await pago(api, ["h1", "h2"], rechazos)
        let cobrado = await primero.pagar(api: api)
        XCTAssertFalse(cobrado)
        XCTAssertEqual(primero.apartadoNoValido, ApartadoNoValido(repetido: false))
        XCTAssertEqual(primero.apartadoNoValido?.boton, "Elegir otra vez")
        XCTAssertNil(primero.orden)
        XCTAssertFalse(primero.puedePagar, "No se insiste con el mismo apartado")
        XCTAssertFalse(primero.procesando)
        XCTAssertTrue(peticiones("DELETE", "/inventory/holds/h1").isEmpty, "Se sueltan al elegir otra vez")

        // Eligió otra vez (otros apartados) y vuelve a pasar.
        let segundo = await pago(api, ["h3", "h4"], rechazos)
        _ = await segundo.pagar(api: api)
        XCTAssertEqual(segundo.apartadoNoValido, ApartadoNoValido(repetido: true))
        XCTAssertEqual(segundo.apartadoNoValido?.boton, "Volver al evento")
        XCTAssertEqual(sesiones(peticiones("DELETE", "/inventory/holds/h3")), ["v2.apartado"])
        XCTAssertEqual(sesiones(peticiones("DELETE", "/inventory/holds/h4")), ["v2.apartado"])
    }

    func testUnaOrdenCreadaEmpiezaLaCuentaDeRechazosDeNuevo() async {
        let api = crearApi()
        responder()
        let rechazos = RechazosDeApartado()
        _ = rechazos.anotar()
        let modelo = await pago(api, ["h1"], rechazos)
        let cobrado = await modelo.pagar(api: api)
        XCTAssertTrue(cobrado)
        XCTAssertEqual(rechazos.veces, 0)
        XCTAssertNil(modelo.apartadoNoValido)
    }
}
