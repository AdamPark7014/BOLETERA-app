import XCTest
@testable import BlackTicket

// Lista de espera del comprador: el aviso «se liberó tu lugar» (`GET waitlist/claim/:token`), sus fallas (404, 400, sin
// señal), el reloj y la zona y cantidad con las que abre la ficha del evento. Gemelas de `EsperaCompradorTest.kt` de
// Android (commit 9ef3aca). Solo tipos puros: nada de red.

private func leerEspera<T: Decodable>(_ tipo: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(tipo, from: Data(json.utf8))
}

private func instanteEspera(_ iso: String) -> Date {
    Formato.fecha(iso) ?? Date(timeIntervalSince1970: 0)
}

/// `GET waitlist/claim/:token` completo.
private let avisoCompleto = #"""
{"id":"w1","status":"NOTIFIED","quantity":3,"offerId":"o-gen","facePrice":650,
 "claimExpiresAt":"2026-12-14T19:00:00.000Z","email":"a***@x.com",
 "event":{"id":"e1","title":"Noche Indie CDMX","slug":"noche-indie-cdmx","startsAt":"2026-12-15T02:00:00.000Z",
          "image":"https://cdn.example.com/noche.jpg"}}
"""#

/// Un evento con una zona general, una agotada y una con tope de dos boletos por compra.
private let eventoConZonas = #"""
{"id":"e1","slug":"noche-indie-cdmx","title":"Noche Indie CDMX","currency":"MXN","minPriceAllIn":650,
 "offers":[
   {"id":"o-vip","name":"VIP","zone":"V","basePrice":900,"allInPrice":1100,"remainingQuantity":0,"isAvailable":true},
   {"id":"o-gen","name":"General","zone":"G","basePrice":500,"allInPrice":650,"remainingQuantity":null,"isAvailable":true},
   {"id":"o-par","name":"Pareja","zone":"P","basePrice":700,"allInPrice":800,"remainingQuantity":null,
    "isAvailable":true,"maxPerOrder":2}
 ]}
"""#

final class EsperaCompradorTests: XCTestCase {

    // MARK: El aviso

    func testElAvisoSeLeeConLaFormaDelApi() throws {
        let aviso = try leerEspera(CompraReclamo.self, avisoCompleto)
        XCTAssertEqual(aviso.tituloEvento, "Noche Indie CDMX")
        XCTAssertEqual(aviso.slugEvento, "noche-indie-cdmx")
        XCTAssertEqual(aviso.eventoId, "e1")
        XCTAssertEqual(aviso.inicioEvento, "2026-12-15T02:00:00.000Z")
        XCTAssertEqual(aviso.imagenEvento, "https://cdn.example.com/noche.jpg")
        XCTAssertEqual(aviso.cantidad, 3)
        XCTAssertEqual(aviso.precio, 650)
        XCTAssertEqual(aviso.ofertaId, "o-gen")
        XCTAssertEqual(aviso.venceEn, "2026-12-14T19:00:00.000Z")
        XCTAssertTrue(CompraReclamoLogica.estaActivo(aviso))
        XCTAssertEqual(EsperaComprador.destino(aviso), "noche-indie-cdmx")
    }

    func testAvisoConCamposFaltantesNoSeCaeYAbreConElIdDelEvento() throws {
        let aviso = try leerEspera(CompraReclamo.self, #"{"id":"w","event":{"id":"e","title":"X"}}"#)
        XCTAssertEqual(aviso.tituloEvento, "X")
        XCTAssertEqual(aviso.cantidad, 1)
        XCTAssertNil(aviso.precio)
        XCTAssertNil(aviso.ofertaId)
        XCTAssertNil(aviso.slugEvento)
        XCTAssertEqual(aviso.eventoId, "e")
        // Sin slug la ficha se abre con el id del evento.
        XCTAssertEqual(EsperaComprador.destino(aviso), "e")
    }

    func testSinSlugNiIdNoHayAdondeIr() throws {
        let vacio = try leerEspera(CompraReclamo.self, #"{"quantity":0,"facePrice":null,"event":null}"#)
        XCTAssertNil(EsperaComprador.destino(vacio))
        XCTAssertEqual(vacio.cantidad, 1)
        let conEspacios = CompraReclamo(
            tituloEvento: "X", slugEvento: "  ", imagenEvento: nil, cantidad: 1, precio: nil, correoOculto: nil,
            venceEn: nil, ofertaId: nil, estado: nil, eventoId: " e9 "
        )
        XCTAssertEqual(EsperaComprador.destino(conEspacios), "e9")
    }

    // MARK: Fallas

    func testCadaErrorDelApiTieneSuFalla() {
        XCTAssertEqual(EsperaComprador.falla(ApiError.desde(codigo: 404, cuerpo: nil)), .noEncontrada)
        XCTAssertEqual(EsperaComprador.falla(ApiError.desde(codigo: 400, cuerpo: nil)), .vencida)
        XCTAssertEqual(EsperaComprador.falla(ApiError.sinConexion), .sinSenal)
        XCTAssertEqual(EsperaComprador.falla(ApiError.desde(codigo: 500, cuerpo: nil)), .otra)
        XCTAssertEqual(EsperaComprador.falla(URLError(.badServerResponse)), .otra)
    }

    func testSoloSeReintentaConSenalOErrorDelServidor() {
        XCTAssertFalse(FallaEspera.noEncontrada.sePuedeReintentar)
        XCTAssertFalse(FallaEspera.vencida.sePuedeReintentar)
        XCTAssertTrue(FallaEspera.sinSenal.sePuedeReintentar)
        XCTAssertTrue(FallaEspera.otra.sePuedeReintentar)
        XCTAssertEqual(FallaEspera.noEncontrada.boton, "Ver cartelera")
        XCTAssertEqual(FallaEspera.vencida.boton, "Ver cartelera")
        XCTAssertEqual(FallaEspera.sinSenal.boton, "Reintentar")
        XCTAssertEqual(FallaEspera.otra.boton, "Reintentar")
    }

    func testTextosDeCadaFalla() {
        XCTAssertEqual(FallaEspera.noEncontrada.titulo, "No encontramos ese enlace")
        XCTAssertEqual(FallaEspera.vencida.titulo, "Se acabó el tiempo")
        XCTAssertEqual(FallaEspera.sinSenal.titulo, "Sin señal")
        XCTAssertEqual(FallaEspera.otra.titulo, "No pudimos cargar tu lugar")
        XCTAssertTrue(FallaEspera.vencida.detalle.hasPrefix("Tu turno venció"))
        for falla in [FallaEspera.noEncontrada, .vencida, .sinSenal, .otra] {
            XCTAssertFalse(falla.detalle.isEmpty)
        }
    }

    func testUnEstadoFinalCon200EsUnEnlaceYaUsado() throws {
        let convertida = try leerEspera(CompraReclamo.self, avisoCompleto.replacingOccurrences(of: "NOTIFIED", with: "CONVERTED"))
        XCTAssertEqual(EsperaComprador.fallaDeEstadoFinal(convertida), .noEncontrada)
        let activa = try leerEspera(CompraReclamo.self, avisoCompleto)
        XCTAssertNil(EsperaComprador.fallaDeEstadoFinal(activa))
    }

    // MARK: Zona y cantidad preseleccionadas

    func testLaZonaOfrecidaSoloSirveSiTodaviaSePuedeComprar() throws {
        let evento = try leerEspera(EventoCatalogo.self, eventoConZonas)
        XCTAssertEqual(EsperaComprador.oferta(evento.offers, id: "o-gen")?.id, "o-gen")
        XCTAssertNil(EsperaComprador.oferta(evento.offers, id: "o-vip"), "La zona agotada no se ofrece")
        XCTAssertNil(EsperaComprador.oferta(evento.offers, id: " "))
        XCTAssertNil(EsperaComprador.oferta(evento.offers, id: nil))
        XCTAssertNil(EsperaComprador.oferta(evento.offers, id: "no-existe"))
    }

    func testCantidadOfrecidaMinimoUno() {
        XCTAssertEqual(EsperaComprador.cantidad(3), 3)
        XCTAssertEqual(EsperaComprador.cantidad(0), 1)
        XCTAssertEqual(EsperaComprador.cantidad(-2), 1)
        XCTAssertEqual(EsperaComprador.cantidad(nil), 1)
    }

    func testLaFichaAbreConLaZonaYLaCantidadDelAviso() throws {
        let evento = try leerEspera(EventoCatalogo.self, eventoConZonas)
        let eleccion = EsperaComprador.seleccionInicial(evento: evento, ofertaSugerida: "o-gen", cantidadSugerida: 3)
        XCTAssertEqual(eleccion.oferta?.id, "o-gen")
        XCTAssertEqual(eleccion.cantidad, 3)
    }

    func testLaCantidadRespetaElTopeDeLaZona() throws {
        let evento = try leerEspera(EventoCatalogo.self, eventoConZonas)
        let alto = EsperaComprador.seleccionInicial(evento: evento, ofertaSugerida: "o-gen", cantidadSugerida: 12)
        XCTAssertEqual(alto.cantidad, CompraZonas.maximoPorCompra, "Máximo 8 por compra")
        let pareja = EsperaComprador.seleccionInicial(evento: evento, ofertaSugerida: "o-par", cantidadSugerida: 5)
        XCTAssertEqual(pareja.oferta?.id, "o-par")
        XCTAssertEqual(pareja.cantidad, 2, "La zona solo deja 2 por compra")
    }

    func testSiLaZonaYaNoEstaSeAbreComoSiempreConUnBoleto() throws {
        let evento = try leerEspera(EventoCatalogo.self, eventoConZonas)
        // La zona del aviso se agotó: queda la primera disponible y un boleto.
        let agotada = EsperaComprador.seleccionInicial(evento: evento, ofertaSugerida: "o-vip", cantidadSugerida: 4)
        XCTAssertEqual(agotada.oferta?.id, "o-gen")
        XCTAssertEqual(agotada.cantidad, 1)
        // Sin aviso (entrar por la cartelera) tampoco cambia nada.
        let sinAviso = EsperaComprador.seleccionInicial(evento: evento, ofertaSugerida: nil, cantidadSugerida: nil)
        XCTAssertEqual(sinAviso.oferta?.id, "o-gen")
        XCTAssertEqual(sinAviso.cantidad, 1)
    }

    // MARK: Reloj

    func testSegundosQueQuedanDelTurno() {
        let vence = "2026-12-14T19:00:00.000Z"
        XCTAssertEqual(CompraReloj.segundosRestantes(expiraEn: vence, ahora: instanteEspera("2026-12-14T18:00:30.000Z")), 3570)
        XCTAssertEqual(CompraReloj.segundosRestantes(expiraEn: vence, ahora: instanteEspera("2026-12-14T19:00:05.000Z")), 0)
        XCTAssertNil(CompraReloj.segundosRestantes(expiraEn: nil, ahora: Date()))
        XCTAssertNil(CompraReloj.segundosRestantes(expiraEn: "no es fecha", ahora: Date()))
    }

    func testTiempoRestanteEscritoComoReloj() {
        XCTAssertEqual(EsperaComprador.tiempoRestanteTexto(3570), "59:30")
        XCTAssertEqual(EsperaComprador.tiempoRestanteTexto(45), "0:45")
        XCTAssertEqual(EsperaComprador.tiempoRestanteTexto(0), "0:00")
        XCTAssertEqual(EsperaComprador.tiempoRestanteTexto(-5), "0:00")
        XCTAssertEqual(EsperaComprador.tiempoRestanteTexto(3723), "1:02:03")
    }

    func testTiempoRestanteHabladoParaVoiceOver() {
        XCTAssertEqual(EsperaComprador.tiempoHablado(3570), "Quedan 59 minutos con 30 segundos")
        XCTAssertEqual(EsperaComprador.tiempoHablado(61), "Quedan 1 minuto con 1 segundo")
        XCTAssertEqual(EsperaComprador.tiempoHablado(45), "Quedan 45 segundos")
        XCTAssertEqual(EsperaComprador.tiempoHablado(3600), "Quedan 1 hora")
        XCTAssertEqual(EsperaComprador.tiempoHablado(3723), "Quedan 1 hora, 2 minutos y 3 segundos")
        XCTAssertEqual(EsperaComprador.tiempoHablado(0), "Se acabó el tiempo")
        XCTAssertEqual(EsperaComprador.tiempoHablado(-9), "Se acabó el tiempo")
    }

    func testElRelojSePoneRojoConMenosDeDosMinutos() {
        XCTAssertEqual(EsperaComprador.segundosDeAviso, 120)
        XCTAssertTrue(EsperaComprador.esUrgente(119))
        XCTAssertTrue(EsperaComprador.esUrgente(0))
        XCTAssertFalse(EsperaComprador.esUrgente(120))
        XCTAssertFalse(EsperaComprador.esUrgente(3000))
        XCTAssertFalse(EsperaComprador.esUrgente(nil), "Sin reloj no hay urgencia")
    }
}
