import XCTest
@testable import BlackTicket

// Pruebas de la cartelera y la compra del comprador: decodificación con la forma real del API
// (`discovery.service.ts`, `inventory.controller.ts`, `orders.service.ts`, `waiting-room.service.ts`,
// `waitlist.service.ts`; cada muestra trae campos `null` o ausentes) y la lógica pura de las pantallas:
// cuenta atrás del apartado, zona por omisión, texto «desde $», categorías, enlaces de Maps y WhatsApp,
// validación del formulario de pago, métodos y MSI, llave de idempotencia y bloqueos del botón de pagar.
// Solo se prueban tipos puros y los modelos de pantalla (nada de red).

private func decodificarCompra<T: Decodable>(_ tipo: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(tipo, from: Data(json.utf8))
}

private func instanteCompra(_ iso: String) -> Date {
    Formato.fecha(iso) ?? Date(timeIntervalSince1970: 0)
}

/// Valor ya decodificado de un parámetro de la dirección (`?query=…`).
private func valorDeConsulta(_ url: URL?, _ nombre: String) -> String? {
    guard let url, let partes = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
    let items: [URLQueryItem] = partes.queryItems ?? []
    return items.first(where: { (item: URLQueryItem) -> Bool in item.name == nombre })?.value
}

// MARK: Muestras con la forma del API

/// Una fila de `GET discovery/events`: sin `venue` ni `artists`, `image` nulo con `bannerImage`, una zona sin cupo.
private let eventoDeLista = #"""
{"id":"ev_1","slug":"gira-sol-2026","title":"Gira Sol 2026","image":null,"bannerImage":"/uploads/sol-banner.jpg",
 "startsAt":"2026-12-12T21:00:00.000Z","category":"MUSIC","genre":null,"currency":"MXN","minPriceAllIn":650,
 "offers":[{"id":"of_1","name":"Platea","zone":"A","basePrice":500,"allInPrice":650,"remainingQuantity":null,"isAvailable":true}]}
"""#

/// `GET discovery/events/:slug`: ficha completa, con importes como texto, una zona agotada y un artista dañado.
private let fichaCompleta = #"""
{"id":"ev_2","slug":"obra-luna","title":"Obra Luna","image":"https://cdn.example.com/luna.jpg",
 "startsAt":"2026-12-20T02:00:00.000Z","category":"THEATER","genre":"Drama","currency":"MXN","minPriceAllIn":"420.00",
 "salesStartAt":"2026-12-01T16:00:00.000Z","allowResale":false,
 "venue":{"id":"v1","name":"Teatro Principal","city":"Puebla","address":"Av. Reforma 12","boxOfficeHours":"Lun a Vie 10:00 a 18:00"},
 "policies":{"minAge":12,"ageSummary":"Mayores de 12 años"},
 "supportWhatsapp":"522221234567",
 "artists":[{"name":"Ana Luna","slug":"ana-luna","image":null,"genre":"Teatro","role":"HEADLINER"},{"name":"Sin slug"}],
 "buyerTypes":[{"id":"bt_n","name":"Niño","discountPercent":30,"offerIds":["of_1"],"maxPerOrder":4,
                "requiresGeneral":true,"doorNote":"Acompañado de un adulto"}],
 "offers":[
  {"id":"of_1","name":"Platea","zone":"Platea","basePrice":"350.00","allInPrice":"420.00","remainingQuantity":6,
   "isAvailable":true,"minAge":15,
   "buyerTypePrices":[{"buyerTypeId":"bt_n","name":"Niño","discountPercent":30,"allInPrice":"294.00"}]},
  {"id":"of_2","name":"Balcón","zone":"Balcón","basePrice":200,"allInPrice":240,"remainingQuantity":0,"isAvailable":false}
 ]}
"""#

/// Fila mínima: solo lo indispensable; todo lo demás falta.
private let eventoMinimo = #"""
{"id":"ev_3","title":"Solo título","offers":null,"artists":null,"venue":null}
"""#

// MARK: Muestras para armar modelos

private func ofertaPrueba(
    id: String = "of_1",
    nombre: String = "Platea",
    precio: Double = 650,
    quedan: Int? = nil,
    disponible: Bool = true,
    edadMinima: Int? = nil,
    tipos: [PrecioPorTipo] = []
) -> Oferta {
    Oferta(
        id: id, name: nombre, zone: nil, basePrice: precio, allInPrice: precio, remainingQuantity: quedan,
        isAvailable: disponible, minAge: edadMinima, buyerTypePrices: tipos
    )
}

private func eventoPrueba(
    id: String = "ev_1",
    categoria: String? = "MUSIC",
    imagen: String? = nil,
    ofertas: [Oferta] = [],
    minimo: Double = 0,
    tipos: [TipoComprador] = [],
    salesStartAt: String? = nil,
    edadMinima: Int? = nil
) -> EventoCatalogo {
    EventoCatalogo(
        id: id, slug: "slug-" + id, title: "Evento " + id, startsAt: "2026-12-12T21:00:00.000Z",
        venueName: "Foro Sol", city: "Ciudad de México", image: imagen, minPriceAllIn: minimo, currency: "MXN",
        offers: ofertas, venueAddress: nil, ageSummary: nil, eventMinAge: edadMinima, supportWhatsapp: nil,
        boxOfficeHours: nil, artists: [], buyerTypes: tipos, category: categoria, genre: nil,
        salesStartAt: salesStartAt, allowResale: true
    )
}

private func tipoNino(requiereGeneral: Bool = false, tope: Int? = nil) -> TipoComprador {
    TipoComprador(
        id: "bt_n", name: "Niño", discountPercent: 30, offerIds: ["of_1"], maxPerOrder: tope,
        requiresGeneral: requiereGeneral, doorNote: nil
    )
}

private func apartadoPrueba(
    expira: String? = "2099-01-01T00:00:00.000Z",
    cantidad: Int = 2,
    tipos: [TipoComprador] = []
) -> CompraApartado {
    let zona = ofertaPrueba(
        id: "of_1",
        tipos: [PrecioPorTipo(buyerTypeId: "bt_n", name: "Niño", discountPercent: 30, allInPrice: 455)]
    )
    let ev = eventoPrueba(ofertas: [zona], minimo: 650, tipos: tipos)
    return CompraApartado(
        evento: ev, oferta: zona, cantidad: cantidad, holdIds: ["h1", "h2"], expiresAt: expira,
        etiquetasLugares: [], config: ConfigPago.respaldo
    )
}

// MARK: Decodificación

final class CompradorCompraDecodificacionTests: XCTestCase {

    func testEventoDeListaConNulosYFaltantes() throws {
        let evento = try decodificarCompra(EventoCatalogo.self, eventoDeLista)
        XCTAssertEqual(evento.id, "ev_1")
        XCTAssertEqual(evento.slug, "gira-sol-2026")
        // `image` viene null: se usa el `bannerImage`.
        XCTAssertEqual(evento.image, "/uploads/sol-banner.jpg")
        XCTAssertNotNil(Configuracion.urlImagen(evento.image))
        XCTAssertNil(evento.venueName)
        XCTAssertNil(evento.city)
        XCTAssertNil(evento.genre)
        XCTAssertTrue(evento.artists.isEmpty)
        XCTAssertTrue(evento.buyerTypes.isEmpty)
        XCTAssertTrue(evento.allowResale, "Sin el campo, la reventa se asume permitida como en la web")
        XCTAssertEqual(evento.minPriceAllIn, 650)
        XCTAssertEqual(evento.offers.count, 1)
        XCTAssertNil(evento.offers[0].remainingQuantity)
        XCTAssertFalse(evento.offers[0].agotada)
    }

    func testFichaCompletaConImportesComoTextoYElementosDanados() throws {
        let evento = try decodificarCompra(EventoCatalogo.self, fichaCompleta)
        XCTAssertEqual(evento.minPriceAllIn, 420)
        XCTAssertEqual(evento.venueName, "Teatro Principal")
        XCTAssertEqual(evento.city, "Puebla")
        XCTAssertEqual(evento.venueAddress, "Av. Reforma 12")
        XCTAssertEqual(evento.boxOfficeHours, "Lun a Vie 10:00 a 18:00")
        XCTAssertEqual(evento.eventMinAge, 12)
        XCTAssertEqual(evento.ageSummary, "Mayores de 12 años")
        XCTAssertEqual(evento.supportWhatsapp, "522221234567")
        XCTAssertEqual(evento.salesStartAt, "2026-12-01T16:00:00.000Z")
        XCTAssertFalse(evento.allowResale)
        // El artista sin `slug` se salta; el bueno se queda.
        XCTAssertEqual(evento.artists.map { $0.slug }, ["ana-luna"])
        XCTAssertEqual(evento.conArtistas, "Con: Ana Luna")
        XCTAssertEqual(evento.buyerTypes.count, 1)
        XCTAssertEqual(evento.buyerTypes[0].maxPerOrder, 4)
        XCTAssertTrue(evento.buyerTypes[0].requiresGeneral)
    }

    func testOfertaConPreciosPorTipoYZonaAgotada() throws {
        let evento = try decodificarCompra(EventoCatalogo.self, fichaCompleta)
        let platea = evento.offers[0]
        XCTAssertEqual(platea.allInPrice, 420)
        XCTAssertEqual(platea.remainingQuantity, 6)
        XCTAssertEqual(platea.minAge, 15)
        XCTAssertEqual(platea.buyerTypePrices.count, 1)
        XCTAssertEqual(platea.buyerTypePrices[0].buyerTypeId, "bt_n")
        XCTAssertEqual(platea.buyerTypePrices[0].allInPrice, 294)
        XCTAssertEqual(TiposComprador.resumenPrecios(platea.buyerTypePrices), "Niño $294.00")
        let balcon = evento.offers[1]
        XCTAssertTrue(balcon.agotada)
        XCTAssertTrue(balcon.buyerTypePrices.isEmpty)
    }

    func testEventoMinimoNoSeCae() throws {
        let evento = try decodificarCompra(EventoCatalogo.self, eventoMinimo)
        XCTAssertEqual(evento.title, "Solo título")
        XCTAssertEqual(evento.slug, "ev_3", "Sin slug se usa el id")
        XCTAssertTrue(evento.offers.isEmpty)
        XCTAssertEqual(evento.minPriceAllIn, 0)
        XCTAssertTrue(CarteleraLogica.estaAgotado(evento))
    }

    func testApartadoEnSusTresFormas() throws {
        let conLista = try decodificarCompra(
            ApartadoResultado.self,
            #"{"holds":[{"id":"h1"},{"id":"h2"}],"expiresAt":"2026-12-12T21:10:00.000Z"}"#
        )
        XCTAssertEqual(conLista.holdIds, ["h1", "h2"])
        XCTAssertEqual(conLista.expiresAt, "2026-12-12T21:10:00.000Z")
        XCTAssertTrue(conLista.seatLabels.isEmpty)

        let conIds = try decodificarCompra(ApartadoResultado.self, #"{"holdIds":["a","b","c"],"expiresAt":null}"#)
        XCTAssertEqual(conIds.holdIds, ["a", "b", "c"])
        XCTAssertNil(conIds.expiresAt)

        let suelto = try decodificarCompra(ApartadoResultado.self, #"{"id":"solo","expiresAt":"2026-12-12T21:10:00.000Z"}"#)
        XCTAssertEqual(suelto.holdIds, ["solo"])
    }

    func testApartadoConLugaresTraeEtiquetas() throws {
        let json = #"""
        {"holds":[{"id":"h1"},{"id":"h2"}],"expiresAt":"2026-12-12T21:10:00.000Z",
         "seats":[{"section":"Platea","row":"C","seatNumber":"4"},{"label":"Palco 2"}]}
        """#
        let apartado = try decodificarCompra(ApartadoResultado.self, json)
        XCTAssertEqual(apartado.seatLabels, ["Platea · Fila C · Asiento 4", "Palco 2"])
    }

    func testOrdenConAccionDePagoYMetadata() throws {
        let json = #"""
        {"publicId":"BT-123","accessToken":"tok_abc","totalAmount":"1300.00","status":"PENDING",
         "paymentAction":{"gateway":"BANORTE","intentId":"pi_1","redirectUrl":null,"reference":"8899001",
                          "metadata":{"clabe":"012180001234567890","concept":"BT123"},"status":"PENDING_PAYMENT"}}
        """#
        let orden = try decodificarCompra(OrdenCreada.self, json)
        XCTAssertEqual(orden.publicId, "BT-123")
        XCTAssertEqual(orden.accessToken, "tok_abc")
        XCTAssertEqual(orden.totalAmount, "1300.00")
        XCTAssertEqual(orden.paymentAction?.reference, "8899001")
        XCTAssertEqual(orden.paymentAction?.clabe, "012180001234567890")
        XCTAssertEqual(orden.paymentAction?.concept, "BT123")
        XCTAssertNil(orden.paymentAction?.redirectUrl)
        XCTAssertEqual(CompraSiguientePaso.desde(orden), .mostrarReferencia)
        let campos = CheckoutLogica.camposReferencia(orden.paymentAction)
        XCTAssertEqual(campos.map { $0.titulo }, ["Referencia de pago", "CLABE", "Concepto"])
    }

    func testOrdenConCobroInmediatoNoTraeAccion() throws {
        let orden = try decodificarCompra(OrdenCreada.self, #"{"publicId":"BT-9","accessToken":"t","totalAmount":650}"#)
        XCTAssertNil(orden.paymentAction)
        XCTAssertEqual(orden.totalAmount, "650")
        XCTAssertEqual(CompraSiguientePaso.desde(orden), .confirmar)
    }

    func testOrdenSinFolioFalla() {
        XCTAssertThrowsError(try decodificarCompra(OrdenCreada.self, #"{"accessToken":"t"}"#))
    }

    func testEstadoDeFilaAdmitidaYEnEspera() throws {
        let admitida = try decodificarCompra(
            EstadoFila.self,
            #"{"eventId":"ev_1","position":null,"ahead":0,"total":3,"admitted":true,"estimatedWaitSeconds":0,"opensAt":null,"pass":"jwt.pase"}"#
        )
        XCTAssertTrue(admitida.admitted)
        XCTAssertNil(admitida.position)
        XCTAssertEqual(admitida.pass, "jwt.pase")
        XCTAssertTrue(CompraFila.puedeApartar(admitida))

        let enEspera = try decodificarCompra(
            EstadoFila.self,
            #"{"eventId":"ev_1","position":4,"ahead":3,"total":10,"admitted":false,"estimatedWaitSeconds":95,"opensAt":"2026-12-12T21:00:00.000Z"}"#
        )
        XCTAssertFalse(CompraFila.puedeApartar(enEspera))
        XCTAssertEqual(CompraFila.textoPosicion(enEspera), "Lugar 4 de 10")
        XCTAssertEqual(CompraFila.esperaMinutos(95), 2)
        XCTAssertEqual(CompraFila.textoEspera(enEspera), "Espera estimada: ~2 min")
    }

    func testEstadoDeOrdenYReclamoDeListaDeEspera() throws {
        let estado = try decodificarCompra(
            RespuestaEstadoOrden.self,
            #"{"publicId":"BT-1","status":"COMPLETED","completedAt":"2026-12-12T21:05:00.000Z"}"#
        )
        XCTAssertEqual(estado.estado, .pagada)

        let json = #"""
        {"id":"w1","status":"NOTIFIED","quantity":2,"offerId":"of_1","reservedTicketId":null,"facePrice":500,
         "claimExpiresAt":"2026-12-12T22:00:00.000Z","email":"a***@x.com",
         "event":{"id":"ev_1","title":"Gira Sol","slug":"gira-sol-2026","startsAt":"2026-12-12T21:00:00.000Z",
                  "organizationId":"org_1","image":null}}
        """#
        let reclamo = try decodificarCompra(CompraReclamo.self, json)
        XCTAssertEqual(reclamo.tituloEvento, "Gira Sol")
        XCTAssertEqual(reclamo.slugEvento, "gira-sol-2026")
        XCTAssertEqual(reclamo.cantidad, 2)
        XCTAssertEqual(reclamo.precio, 500)
        XCTAssertEqual(reclamo.ofertaId, "of_1")
        XCTAssertEqual(reclamo.venceEn, "2026-12-12T22:00:00.000Z")
        XCTAssertTrue(CompraReclamoLogica.estaActivo(reclamo))

        let vacio = try decodificarCompra(CompraReclamo.self, #"{"quantity":0,"facePrice":null,"event":null}"#)
        XCTAssertEqual(vacio.tituloEvento, "Tu evento")
        XCTAssertEqual(vacio.cantidad, 1, "Una cantidad que no sirve se toma como un boleto")
        XCTAssertNil(vacio.precio)
        XCTAssertNil(vacio.slugEvento)
    }
}

// MARK: Lógica de cartelera y ficha

final class CompradorCompraLogicaTests: XCTestCase {

    // Cuenta atrás del apartado

    func testCuentaAtrasDelApartado() {
        let ahora = instanteCompra("2026-12-12T20:58:00.000Z")
        XCTAssertEqual(CompraReloj.segundosRestantes(expiraEn: "2026-12-12T21:00:00.000Z", ahora: ahora), 120)
        XCTAssertEqual(CompraReloj.segundosRestantes(expiraEn: "2026-12-12T21:00:00.600Z", ahora: ahora), 121)
        XCTAssertEqual(CompraReloj.segundosRestantes(expiraEn: "2026-12-12T20:50:00.000Z", ahora: ahora), 0)
        XCTAssertNil(CompraReloj.segundosRestantes(expiraEn: nil, ahora: ahora))
        XCTAssertNil(CompraReloj.segundosRestantes(expiraEn: "no es fecha", ahora: ahora))
    }

    func testRojoAntesDeDosMinutosYVencido() {
        XCTAssertFalse(CompraReloj.estaPorVencer(120))
        XCTAssertTrue(CompraReloj.estaPorVencer(119))
        XCTAssertTrue(CompraReloj.haVencido(0))
        XCTAssertFalse(CompraReloj.haVencido(1))
        XCTAssertFalse(CompraReloj.haVencido(nil), "Sin vencimiento del servidor no hay candado")
        XCTAssertEqual(CompraReloj.texto(125), "2:05")
        XCTAssertEqual(CompraReloj.texto(0), "0:00")
    }

    // Zona por omisión y cantidad

    func testZonaPorOmisionEsLaPrimeraDisponible() {
        let agotada = ofertaPrueba(id: "a", disponible: false)
        let a = ofertaPrueba(id: "b")
        let b = ofertaPrueba(id: "c")
        let evento = eventoPrueba(ofertas: [agotada, a, b])
        XCTAssertEqual(CompraZonas.porOmision(evento)?.id, "b")
        XCTAssertEqual(CompraZonas.porOmision(evento, sugerida: "c")?.id, "c")
        XCTAssertEqual(CompraZonas.porOmision(evento, sugerida: "a")?.id, "b", "Una sugerida agotada no sirve")
        XCTAssertEqual(CompraZonas.porOmision(evento, sugerida: "no-existe")?.id, "b")
        XCTAssertNil(CompraZonas.porOmision(eventoPrueba(ofertas: [agotada])))
        XCTAssertNil(CompraZonas.porOmision(eventoPrueba(ofertas: [])))
    }

    func testCantidadEntreUnoYElTopeDeLaZona() {
        XCTAssertEqual(CompraZonas.maximoCantidad(nil), 8)
        XCTAssertEqual(CompraZonas.maximoCantidad(ofertaPrueba(quedan: nil)), 8)
        XCTAssertEqual(CompraZonas.maximoCantidad(ofertaPrueba(quedan: 30)), 8)
        XCTAssertEqual(CompraZonas.maximoCantidad(ofertaPrueba(quedan: 3)), 3)
        XCTAssertEqual(CompraZonas.ajustarCantidad(0, oferta: nil), 1)
        XCTAssertEqual(CompraZonas.ajustarCantidad(20, oferta: nil), 8)
        XCTAssertEqual(CompraZonas.ajustarCantidad(5, oferta: ofertaPrueba(quedan: 3)), 3)
    }

    func testAvisoDeEdadSoloSiLaZonaEsMasEstricta() {
        let zona = ofertaPrueba(edadMinima: 18)
        XCTAssertEqual(CompraZonas.avisoEdad(oferta: zona, evento: eventoPrueba()), "Mayores de 18 años")
        XCTAssertNil(CompraZonas.avisoEdad(oferta: zona, evento: eventoPrueba(edadMinima: 18)))
        XCTAssertNil(CompraZonas.avisoEdad(oferta: ofertaPrueba(), evento: eventoPrueba()))
    }

    func testVentaQueAunNoAbre() {
        let ahora = instanteCompra("2026-12-01T12:00:00.000Z")
        XCTAssertTrue(CompraZonas.ventaAunNoAbre(eventoPrueba(salesStartAt: "2026-12-02T12:00:00.000Z"), ahora: ahora))
        XCTAssertFalse(CompraZonas.ventaAunNoAbre(eventoPrueba(salesStartAt: "2026-11-30T12:00:00.000Z"), ahora: ahora))
        XCTAssertFalse(CompraZonas.ventaAunNoAbre(eventoPrueba(salesStartAt: nil), ahora: ahora))
    }

    func testHayDescuentosSoloEnZonasALaVenta() {
        let tipos = [PrecioPorTipo(buyerTypeId: "bt_n", name: "Niño", discountPercent: 30, allInPrice: 455)]
        XCTAssertTrue(CompraZonas.hayDescuentos(eventoPrueba(ofertas: [ofertaPrueba(tipos: tipos)])))
        XCTAssertFalse(CompraZonas.hayDescuentos(eventoPrueba(ofertas: [ofertaPrueba(disponible: false, tipos: tipos)])))
        XCTAssertFalse(CompraZonas.hayDescuentos(eventoPrueba(ofertas: [ofertaPrueba()])))
    }

    // Cartelera

    func testDesdeTextoYAgotado() {
        let conBoletos = eventoPrueba(ofertas: [ofertaPrueba(precio: 650)], minimo: 650)
        XCTAssertEqual(CarteleraLogica.desdeTexto(conBoletos), "desde $650.00")
        XCTAssertFalse(CarteleraLogica.estaAgotado(conBoletos))

        let sinOfertas = eventoPrueba(ofertas: [], minimo: 0)
        XCTAssertTrue(CarteleraLogica.estaAgotado(sinOfertas))
        XCTAssertNil(CarteleraLogica.desdeTexto(sinOfertas))

        let todasAgotadas = eventoPrueba(ofertas: [ofertaPrueba(quedan: 0), ofertaPrueba(id: "x", disponible: false)], minimo: 500)
        XCTAssertTrue(CarteleraLogica.estaAgotado(todasAgotadas))
        XCTAssertNil(CarteleraLogica.desdeTexto(todasAgotadas))

        let sinPrecio = eventoPrueba(ofertas: [ofertaPrueba()], minimo: 0)
        XCTAssertNil(CarteleraLogica.desdeTexto(sinPrecio), "Sin precio del API no se inventa «desde $0»")
    }

    func testCategoriasPresentesPorCantidadYFiltro() {
        let eventos = [
            eventoPrueba(id: "1", categoria: "MUSIC"),
            eventoPrueba(id: "2", categoria: "music"),
            eventoPrueba(id: "3", categoria: "SPORTS"),
            eventoPrueba(id: "4", categoria: nil),
            eventoPrueba(id: "5", categoria: "  "),
        ]
        XCTAssertEqual(CarteleraLogica.categoriasPresentes(eventos), ["MUSIC", "OTHER", "SPORTS"])
        XCTAssertEqual(CarteleraLogica.filtrar(eventos, categoria: "music").map { $0.id }, ["1", "2"])
        XCTAssertEqual(CarteleraLogica.filtrar(eventos, categoria: "OTHER").map { $0.id }, ["4", "5"])
        XCTAssertEqual(CarteleraLogica.filtrar(eventos, categoria: nil).count, 5)
        XCTAssertEqual(CarteleraLogica.filtrar(eventos, categoria: "").count, 5)
        XCTAssertTrue(CarteleraLogica.filtrar(eventos, categoria: "COMEDY").isEmpty)
    }

    func testEventoDestacado() {
        let agotadoConCartel = eventoPrueba(id: "1", imagen: "https://cdn.example.com/1.jpg", ofertas: [])
        let conBoletosSinCartel = eventoPrueba(id: "2", ofertas: [ofertaPrueba()], minimo: 100)
        let conBoletosYCartel = eventoPrueba(id: "3", imagen: "https://cdn.example.com/3.jpg", ofertas: [ofertaPrueba()], minimo: 100)

        XCTAssertEqual(CarteleraLogica.destacado([agotadoConCartel, conBoletosSinCartel, conBoletosYCartel])?.id, "3")
        XCTAssertEqual(CarteleraLogica.destacado([agotadoConCartel, conBoletosSinCartel])?.id, "2")
        XCTAssertEqual(CarteleraLogica.destacado([agotadoConCartel])?.id, "1")
        XCTAssertNil(CarteleraLogica.destacado([]))

        let resto = CarteleraLogica.sinDestacado(
            [agotadoConCartel, conBoletosSinCartel, conBoletosYCartel], destacado: conBoletosYCartel
        )
        XCTAssertEqual(resto.map { $0.id }, ["1", "2"])
    }

    func testLugarSaltaLoQueFalta() {
        XCTAssertEqual(CarteleraLogica.lugar(eventoPrueba()), "Foro Sol · Ciudad de México")
        let sinNada = EventoCatalogo(
            id: "x", slug: "x", title: "X", startsAt: nil, venueName: nil, city: "  ", image: nil, minPriceAllIn: 0,
            currency: "MXN", offers: [], venueAddress: nil, ageSummary: nil, eventMinAge: nil, supportWhatsapp: nil,
            boxOfficeHours: nil, artists: [], buyerTypes: [], category: nil, genre: nil, salesStartAt: nil,
            allowResale: true
        )
        XCTAssertEqual(CarteleraLogica.lugar(sinNada), "")
    }

    func testTintaDelCartelEsEstable() {
        XCTAssertEqual(CarteleraLogica.tinta(categoria: "MUSIC", id: "a"), CarteleraTinta(claro: 0xB8864E, oscuro: 0x140C05))
        XCTAssertEqual(CarteleraLogica.tinta(categoria: "sports", id: "a").claro, 0x1F3A52)
        let uno = CarteleraLogica.tinta(categoria: "CATEGORIA_NUEVA", id: "evento-123")
        let dos = CarteleraLogica.tinta(categoria: nil, id: "evento-123")
        XCTAssertEqual(uno, dos, "Sin categoría conocida, el mismo id siempre da la misma tinta")
    }

    // Fila virtual

    func testTextosDeFila() {
        let sinLugar = EstadoFila(
            eventId: "e", position: nil, ahead: 0, total: 1, admitted: false, estimatedWaitSeconds: 0, opensAt: nil, pass: nil
        )
        XCTAssertEqual(CompraFila.textoPosicion(sinLugar), "1 persona en fila")
        XCTAssertNil(CompraFila.textoEspera(sinLugar))
        let vacia = EstadoFila(
            eventId: "e", position: nil, ahead: 0, total: 0, admitted: false, estimatedWaitSeconds: 0, opensAt: nil, pass: nil
        )
        XCTAssertEqual(CompraFila.textoPosicion(vacia), "Entrando a la fila…")
        XCTAssertNil(CompraFila.esperaMinutos(0))
        XCTAssertEqual(CompraFila.esperaMinutos(60), 1)
        XCTAssertEqual(CompraFila.esperaMinutos(61), 2)
        let conPase = EstadoFila(
            eventId: "e", position: 2, ahead: 1, total: 5, admitted: false, estimatedWaitSeconds: 10, opensAt: nil, pass: "p"
        )
        XCTAssertTrue(CompraFila.puedeApartar(conPase), "Con pase del servidor ya puede apartar")
        let pasadoVacio = EstadoFila(
            eventId: "e", position: 2, ahead: 1, total: 5, admitted: false, estimatedWaitSeconds: 10, opensAt: nil, pass: ""
        )
        XCTAssertFalse(CompraFila.puedeApartar(pasadoVacio))
        let ahora = instanteCompra("2026-12-12T20:00:00.000Z")
        XCTAssertNil(CompraFila.textoApertura("2026-12-12T19:00:00.000Z", ahora: ahora))
        XCTAssertNil(CompraFila.textoApertura(nil, ahora: ahora))
        XCTAssertEqual(CompraFila.textoApertura("2026-12-12T22:00:00.000Z", ahora: ahora)?.hasPrefix("La fila abre el "), true)
    }

    // Enlaces

    func testEnlaceDeMaps() {
        let url: URL? = CompraEnlaces.urlMaps(recinto: "Foro Sol", ciudad: "Ciudad de México")
        XCTAssertEqual(url?.host, "www.google.com")
        XCTAssertEqual(url?.path.hasPrefix("/maps/search"), true)
        XCTAssertEqual(valorDeConsulta(url, "api"), "1")
        XCTAssertEqual(valorDeConsulta(url, "query"), "Foro Sol, Ciudad de México")
        let soloCiudad: URL? = CompraEnlaces.urlMaps(recinto: nil, ciudad: "Puebla")
        XCTAssertEqual(valorDeConsulta(soloCiudad, "query"), "Puebla")
        XCTAssertNil(CompraEnlaces.urlMaps(recinto: nil, ciudad: nil))
        XCTAssertNil(CompraEnlaces.urlMaps(recinto: "  ", ciudad: ""))
    }

    func testEnlaceDeMapsCodificaCaracteresQueRompenLaUrl() {
        let url: URL? = CompraEnlaces.urlMaps(recinto: "Café & Bar #1", ciudad: "León")
        XCTAssertNotNil(url)
        XCTAssertEqual(valorDeConsulta(url, "query"), "Café & Bar #1, León")
        // El «&» y el «#» del nombre no pueden quedar sin codificar: partirían la dirección.
        XCTAssertEqual(url?.absoluteString.contains("&Bar"), false)
        XCTAssertNil(url?.fragment)
    }

    func testEnlaceDeWhatsapp() {
        let url: URL? = CompraEnlaces.urlWhatsapp(numero: "+52 (222) 123-4567", titulo: "Gira Sol", inicio: nil)
        XCTAssertEqual(url?.host, "wa.me")
        XCTAssertEqual(url?.path, "/522221234567")
        XCTAssertEqual(valorDeConsulta(url, "text"), "Hola, tengo una duda sobre «Gira Sol».")
        XCTAssertNil(CompraEnlaces.urlWhatsapp(numero: nil, titulo: "X", inicio: nil))
        XCTAssertNil(CompraEnlaces.urlWhatsapp(numero: "sin números", titulo: "X", inicio: nil))
    }

    func testTextoDeWhatsappLlevaLaFechaSiExiste() {
        let con = CompraEnlaces.textoWhatsapp(titulo: "Gira", inicio: "2026-12-12T21:00:00.000Z")
        XCTAssertTrue(con.hasPrefix("Hola, tengo una duda sobre «Gira» ("))
        XCTAssertTrue(con.hasSuffix(")."))
        XCTAssertEqual(CompraEnlaces.textoWhatsapp(titulo: "Gira", inicio: nil), "Hola, tengo una duda sobre «Gira».")
    }

    func testTextoParaCompartir() {
        let texto = CompraEnlaces.textoCompartir(eventoPrueba())
        XCTAssertTrue(texto.hasPrefix("Evento ev_1 · "))
        XCTAssertTrue(texto.hasSuffix(" · Foro Sol"))
    }

    // Búsqueda

    func testTextosDeBusqueda() {
        XCTAssertEqual(BuscarLogica.textoResultados(1), "1 resultado")
        XCTAssertEqual(BuscarLogica.textoResultados(7), "7 resultados")
        XCTAssertEqual(BuscarLogica.mensajeSinResultados(texto: "  rock ", categoria: nil), "No encontramos «rock»")
        XCTAssertEqual(BuscarLogica.mensajeSinResultados(texto: "", categoria: "COMEDY"), "Sin eventos de comedia")
        XCTAssertEqual(BuscarLogica.tituloResultados(texto: "rock", categoria: nil), "«rock»")
        XCTAssertEqual(BuscarLogica.tituloResultados(texto: "", categoria: "MUSIC"), "Música")
        XCTAssertFalse(BuscarLogica.hayBusqueda(texto: "   ", categoria: nil))
        XCTAssertTrue(BuscarLogica.hayBusqueda(texto: "", categoria: "MUSIC"))
        XCTAssertTrue(BuscarLogica.hayBusqueda(texto: "a", categoria: nil))
        XCTAssertEqual(BuscarLogica.esperaMs, 400)
    }

    // Errores al apartar

    func testErrorAlApartarUsaElMotivoDelServidorEnLaFila() {
        let sinPase = ApiError.desde(
            codigo: 403, cuerpo: Data(#"{"message":"Necesitas entrar a la fila primero."}"#.utf8)
        )
        XCTAssertEqual(CompraTextos.errorAlApartar(sinPase), "Necesitas entrar a la fila primero.")
        let codigo = ApiError.desde(
            codigo: 400, cuerpo: Data(#"{"message":"Access code required","code":"CODE_REQUIRED"}"#.utf8)
        )
        XCTAssertEqual(CompraTextos.errorAlApartar(codigo), "Este evento pide un código de preventa.")
        let vencido = ApiError.desde(codigo: 409, cuerpo: Data(#"{"message":"Some holds expired or missing"}"#.utf8))
        XCTAssertTrue(CompraTextos.esApartadoVencido(vencido))
        XCTAssertFalse(CompraTextos.esApartadoVencido(ApiError.sinConexion))
    }

    func testEtiquetasDeMetodoDePago() {
        XCTAssertEqual(CompraTextos.etiquetaMetodo("CARD"), "Tarjeta · se abre el banco")
        XCTAssertEqual(CompraTextos.etiquetaMetodo("spei"), "Transferencia SPEI")
        XCTAssertEqual(CompraTextos.etiquetaMetodo("OXXO"), "Efectivo en OXXO")
        XCTAssertEqual(CompraTextos.boletos(1), "1 boleto")
        XCTAssertEqual(CompraTextos.boletos(3), "3 boletos")
        XCTAssertEqual(CompraTextos.primeraMayuscula("sábado 12"), "Sábado 12")
        XCTAssertEqual(CompraTextos.primeraMayuscula(""), "")
    }
}

// MARK: Lógica del pago

final class CompradorCompraPagoTests: XCTestCase {

    func testValidacionDelFormulario() {
        XCTAssertTrue(CompraFormulario.correoValido("ana@correo.com"))
        XCTAssertTrue(CompraFormulario.correoValido(" ana@correo.mx "))
        XCTAssertFalse(CompraFormulario.correoValido("ana@correo"))
        XCTAssertFalse(CompraFormulario.correoValido("ana correo@x.com"))
        XCTAssertFalse(CompraFormulario.correoValido("@correo.com"))
        XCTAssertFalse(CompraFormulario.correoValido("ana@.com"))
        XCTAssertFalse(CompraFormulario.correoValido("ana@correo."))
        XCTAssertFalse(CompraFormulario.correoValido("a@b@c.com"))
        XCTAssertFalse(CompraFormulario.correoValido(""))

        XCTAssertTrue(CompraFormulario.nombreValido("Ana Pérez"))
        XCTAssertFalse(CompraFormulario.nombreValido("A"))
        XCTAssertFalse(CompraFormulario.nombreValido("   "))

        XCTAssertTrue(CompraFormulario.celularValido(""), "El celular es opcional")
        XCTAssertTrue(CompraFormulario.celularValido("222 123 4567"))
        XCTAssertTrue(CompraFormulario.celularValido("+52 222 123 4567"))
        XCTAssertFalse(CompraFormulario.celularValido("123"))

        XCTAssertTrue(CompraFormulario.completo(nombre: "Ana Pérez", correo: "ana@correo.com", celular: ""))
        XCTAssertFalse(CompraFormulario.completo(nombre: "Ana Pérez", correo: "mal", celular: ""))
        XCTAssertFalse(CompraFormulario.completo(nombre: "Ana Pérez", correo: "ana@correo.com", celular: "12"))
    }

    func testErroresDelFormularioSoloSiYaEscribio() {
        let vacio = CompraFormulario.validar(nombre: "", correo: "", celular: "")
        XCTAssertTrue(vacio.esValido, "Un campo vacío no se marca en rojo antes de tiempo")
        let mal = CompraFormulario.validar(nombre: "A", correo: "ana@", celular: "12")
        XCTAssertNotNil(mal.nombre)
        XCTAssertNotNil(mal.correo)
        XCTAssertNotNil(mal.celular)
        XCTAssertFalse(mal.esValido)
    }

    func testMetodosDisponiblesYMesesSinIntereses() {
        XCTAssertEqual(CompraMetodos.disponibles(["card", "SPEI", "spei", "BITCOIN"]), ["CARD", "SPEI"])
        XCTAssertEqual(CompraMetodos.disponibles([]), ["CARD", "SPEI", "OXXO"])
        XCTAssertEqual(CompraMetodos.inicial(["OXXO", "CARD"]), "CARD")
        XCTAssertEqual(CompraMetodos.inicial(["OXXO", "SPEI"]), "OXXO")

        XCTAssertTrue(CompraMetodos.muestraMsi(metodo: "CARD", total: 1500, minimo: 1500))
        XCTAssertFalse(CompraMetodos.muestraMsi(metodo: "CARD", total: 1499.99, minimo: 1500))
        XCTAssertFalse(CompraMetodos.muestraMsi(metodo: "SPEI", total: 9000, minimo: 1500))
        XCTAssertFalse(CompraMetodos.muestraMsi(metodo: "CARD", total: nil, minimo: 1500), "Sin total del servidor no hay MSI")

        XCTAssertEqual(CompraMetodos.mensualidadesAEnviar(metodo: "CARD", elegidas: 6, total: 2000, minimo: 1500), 6)
        XCTAssertNil(CompraMetodos.mensualidadesAEnviar(metodo: "CARD", elegidas: 1, total: 2000, minimo: 1500))
        XCTAssertNil(CompraMetodos.mensualidadesAEnviar(metodo: "CARD", elegidas: 6, total: 900, minimo: 1500))
        XCTAssertNil(CompraMetodos.mensualidadesAEnviar(metodo: "OXXO", elegidas: 6, total: 2000, minimo: 1500))
    }

    func testTextoDelBotonDePagar() {
        XCTAssertEqual(CompraMetodos.textoBoton(metodo: "CARD", total: 1250), "Pagar $1,250.00")
        XCTAssertEqual(CompraMetodos.textoBoton(metodo: "CARD", total: nil), "Pagar")
        XCTAssertEqual(CompraMetodos.textoBoton(metodo: "SPEI", total: 1250), "Generar referencia")
        XCTAssertEqual(CompraMetodos.textoBoton(metodo: "oxxo", total: nil), "Generar referencia")
        XCTAssertEqual(CheckoutLogica.textoBoton(bloqueo: .procesando, metodo: "CARD", total: 10), "Procesando…")
        XCTAssertEqual(CheckoutLogica.textoBoton(bloqueo: .vencido, metodo: "CARD", total: 10), "El apartado venció")
        XCTAssertEqual(CheckoutLogica.textoBoton(bloqueo: .sinTotal, metodo: "CARD", total: nil), "Calculando el total…")
        XCTAssertEqual(CheckoutLogica.textoBoton(bloqueo: .ninguno, metodo: "CARD", total: 10), "Pagar $10.00")
        XCTAssertEqual(CheckoutLogica.textoPlan(1), "De contado")
        XCTAssertEqual(CheckoutLogica.textoPlan(6), "6 meses")
    }

    func testLlaveDeIdempotenciaSeReutilizaAlReintentar() {
        var contador = 0
        let generar: () -> String = {
            contador += 1
            return "llave-\(contador)"
        }
        var intento = CompraLlaveIntento()
        let primera = intento.llavePara(huella: "a", generar: generar)
        let reintento = intento.llavePara(huella: "a", generar: generar)
        XCTAssertEqual(primera, "llave-1")
        XCTAssertEqual(reintento, "llave-1", "El mismo cobro reintentado lleva la misma llave")
        XCTAssertEqual(contador, 1)
        let otroCobro = intento.llavePara(huella: "b", generar: generar)
        XCTAssertEqual(otroCobro, "llave-2")
        intento.olvidar()
        XCTAssertEqual(intento.llavePara(huella: "b", generar: generar), "llave-3")
        XCTAssertTrue(ApiComprador.nuevaLlaveDeOrden().hasPrefix("ord-"))
        XCTAssertNotEqual(ApiComprador.nuevaLlaveDeOrden(), ApiComprador.nuevaLlaveDeOrden())
    }

    func testLaHuellaNoDependeDelOrdenDeLosApartados() {
        let tipos = [LineaTipoComprador(buyerTypeId: "bt_n", offerId: "of_1", quantity: 1)]
        let a = CompraLlaveIntento.calcularHuella(
            holdIds: ["b", "a"], metodo: "card", mensualidades: nil, tipos: tipos,
            nombre: " Ana ", correo: "ANA@x.com ", celular: ""
        )
        let b = CompraLlaveIntento.calcularHuella(
            holdIds: ["a", "b"], metodo: "CARD", mensualidades: nil, tipos: tipos,
            nombre: "Ana", correo: "ana@x.com", celular: ""
        )
        XCTAssertEqual(a, b)
        let otroMetodo = CompraLlaveIntento.calcularHuella(
            holdIds: ["a", "b"], metodo: "SPEI", mensualidades: nil, tipos: tipos,
            nombre: "Ana", correo: "ana@x.com", celular: ""
        )
        XCTAssertNotEqual(a, otroMetodo)
        let conMeses = CompraLlaveIntento.calcularHuella(
            holdIds: ["a", "b"], metodo: "CARD", mensualidades: 6, tipos: tipos,
            nombre: "Ana", correo: "ana@x.com", celular: ""
        )
        XCTAssertNotEqual(a, conMeses)
    }

    func testBloqueosDelBotonEnOrdenDeImportancia() {
        func bloqueo(
            vencido: Bool = false, total: Bool = true, tipos: String? = nil, datos: Bool = true, procesando: Bool = false
        ) -> CheckoutLogica.Bloqueo {
            CheckoutLogica.bloqueo(
                vencido: vencido, hayTotal: total, avisoTipos: tipos, datosCompletos: datos, procesando: procesando
            )
        }
        XCTAssertEqual(bloqueo(), .ninguno)
        XCTAssertEqual(bloqueo(vencido: true, total: false, datos: false), .vencido)
        XCTAssertEqual(bloqueo(procesando: true), .procesando)
        XCTAssertEqual(bloqueo(tipos: "Elegiste de más.", datos: false), .tipos("Elegiste de más."))
        XCTAssertEqual(bloqueo(total: false, datos: false), .datos)
        XCTAssertEqual(bloqueo(total: false), .sinTotal)
        XCTAssertNil(CheckoutLogica.textoBloqueo(.ninguno))
        XCTAssertNil(CheckoutLogica.textoBloqueo(.procesando))
        XCTAssertEqual(CheckoutLogica.textoBloqueo(.sinTotal), "Calculando el total…")
        XCTAssertEqual(CheckoutLogica.textoBloqueo(.tipos("Aviso")), "Aviso")
    }

    func testTextosDeLosTiposDeBoleto() {
        XCTAssertEqual(CheckoutLogica.avisoCantidad(1), "Tienes 1 boleto. Si no marcas descuento, es general.")
        XCTAssertEqual(CheckoutLogica.avisoCantidad(3), "Tienes 3 boletos. Los que no marques son generales.")
        let partida = PartidaCotizacion(
            buyerTypeId: "bt_n", buyerTypeName: "Niño", discountPercent: 30, quantity: 2, unitTotal: 630, total: 1260
        )
        XCTAssertEqual(CheckoutLogica.lineaPartida(partida), "2 × Niño · $630.00 c/u")
        XCTAssertEqual(CheckoutLogica.claveSeleccion(["b": 1, "a": 2, "c": 0]), "a:2,b:1")
        XCTAssertEqual(CheckoutLogica.claveSeleccion([:]), "")
    }

    func testSiguientePasoSegunLaAccionDePago() {
        func ordenCon(_ pago: AccionDePago?) -> OrdenCreada {
            OrdenCreada(publicId: "BT-1", accessToken: nil, totalAmount: nil, paymentAction: pago)
        }
        func pagoCon(redirect: String?, referencia: String?) -> AccionDePago {
            AccionDePago(
                gateway: "BANORTE", intentId: "pi", redirectUrl: redirect, reference: referencia,
                clabe: nil, concept: nil, status: "PENDING_PAYMENT"
            )
        }
        XCTAssertEqual(CompraSiguientePaso.desde(ordenCon(nil)), .confirmar)
        let direccion = "https://pago.banco.mx/x?id=1"
        let banco = CompraSiguientePaso.desde(ordenCon(pagoCon(redirect: direccion, referencia: nil)))
        if let esperada = URL(string: direccion) {
            XCTAssertEqual(banco, .abrirBanco(esperada))
        } else {
            XCTFail("La dirección de prueba no es válida")
        }
        XCTAssertEqual(CompraSiguientePaso.desde(ordenCon(pagoCon(redirect: nil, referencia: "123"))), .mostrarReferencia)
        XCTAssertEqual(
            CompraSiguientePaso.desde(ordenCon(pagoCon(redirect: "javascript:alert(1)", referencia: nil))), .confirmar,
            "Una liga que no es http(s) nunca se abre"
        )
        XCTAssertEqual(CompraSiguientePaso.desde(ordenCon(pagoCon(redirect: nil, referencia: nil))), .confirmar)
    }

    func testEstadosDeLaOrden() {
        XCTAssertEqual(CompraEstadoOrden.desde("COMPLETED"), .pagada)
        XCTAssertEqual(CompraEstadoOrden.desde(" completed "), .pagada)
        XCTAssertEqual(CompraEstadoOrden.desde("PENDING"), .pendiente)
        XCTAssertEqual(CompraEstadoOrden.desde("FAILED"), .fallida)
        XCTAssertEqual(CompraEstadoOrden.desde("CANCELLED"), .fallida)
        XCTAssertEqual(CompraEstadoOrden.desde("REFUNDED"), .desconocida)
        XCTAssertEqual(CompraEstadoOrden.desde(nil), .desconocida)
    }

    func testErroresDeLaLigaDeListaDeEspera() {
        let noExiste = ApiError.desde(codigo: 404, cuerpo: nil)
        let vencida = ApiError.desde(codigo: 400, cuerpo: Data(#"{"message":"El enlace de espera venció"}"#.utf8))
        XCTAssertTrue(CompraReclamoLogica.esLigaMuerta(noExiste))
        XCTAssertTrue(CompraReclamoLogica.esLigaMuerta(vencida))
        XCTAssertFalse(CompraReclamoLogica.esLigaMuerta(ApiError.sinConexion))
        XCTAssertEqual(CompraReclamoLogica.textoDeError(noExiste), "No encontramos esa liga de la lista de espera.")
        XCTAssertTrue(CompraReclamoLogica.textoDeError(vencida).hasPrefix("Se acabó el tiempo"))
        let convertida = CompraReclamo(
            tituloEvento: "X", slugEvento: "x", imagenEvento: nil, cantidad: 1, precio: nil, correoOculto: nil,
            venceEn: nil, ofertaId: nil, estado: "CONVERTED"
        )
        XCTAssertFalse(CompraReclamoLogica.estaActivo(convertida))
    }
}

// MARK: Modelo del pago

@MainActor
final class CompradorCompraModeloTests: XCTestCase {

    func testArrancaConTarjetaYBloqueadoPorDatos() {
        let modelo = CheckoutModelo(apartado: apartadoPrueba())
        XCTAssertEqual(modelo.metodo, "CARD")
        XCTAssertEqual(modelo.metodos, ["CARD", "SPEI", "OXXO"])
        XCTAssertEqual(modelo.fase, .editando)
        XCTAssertFalse(modelo.vencido)
        XCTAssertEqual(modelo.bloqueo, .datos)
        XCTAssertFalse(modelo.puedePagar)
        XCTAssertNil(modelo.total, "Nunca hay un total que no venga del servidor")
    }

    func testSinTotalDelServidorNoSePuedePagarAunqueLosDatosEstenBien() {
        let modelo = CheckoutModelo(apartado: apartadoPrueba())
        modelo.nombre = "Ana Pérez"
        modelo.correo = "ana@correo.com"
        XCTAssertTrue(modelo.datosCompletos)
        XCTAssertEqual(modelo.bloqueo, .sinTotal)
        XCTAssertFalse(modelo.puedePagar)
    }

    func testPrellenaConLaCuentaUnaSolaVez() {
        let modelo = CheckoutModelo(apartado: apartadoPrueba())
        modelo.prellenar(usuario: Usuario(id: "u1", email: "ana@correo.com", firstName: "Ana", lastName: "Pérez", phone: "2221234567"))
        XCTAssertEqual(modelo.nombre, "Ana Pérez")
        XCTAssertEqual(modelo.correo, "ana@correo.com")
        XCTAssertEqual(modelo.celular, "2221234567")
        modelo.nombre = "Otro nombre"
        modelo.prellenar(usuario: Usuario(id: "u2", email: "otra@correo.com"))
        XCTAssertEqual(modelo.nombre, "Otro nombre", "No pisa lo que la persona ya escribió")
        XCTAssertEqual(modelo.correo, "ana@correo.com")
    }

    func testPrellenarSinCuentaDejaLosCamposVacios() {
        let modelo = CheckoutModelo(apartado: apartadoPrueba())
        modelo.prellenar(usuario: nil)
        XCTAssertEqual(modelo.nombre, "")
        XCTAssertEqual(modelo.correo, "")
    }

    func testConLosDatosCompletosDeLaCuentaElPagoLosEnseñaEnUnaLinea() {
        let modelo = CheckoutModelo(apartado: apartadoPrueba())
        XCTAssertFalse(modelo.datosDeCuenta)
        modelo.prellenar(usuario: Usuario(id: "u1", email: "ana@correo.com", firstName: "Ana", lastName: "Pérez", phone: nil))
        XCTAssertTrue(modelo.datosDeCuenta, "Nombre y correo válidos de la cuenta: una línea y «Cambiar»")
        XCTAssertEqual(CheckoutLogica.resumenDeDatos(nombre: modelo.nombre, correo: modelo.correo), "Ana Pérez · ana@correo.com")
    }

    func testSinCuentaOConDatosIncompletosSeQuedanLosCampos() {
        let sinCuenta = CheckoutModelo(apartado: apartadoPrueba())
        sinCuenta.prellenar(usuario: nil)
        XCTAssertFalse(sinCuenta.datosDeCuenta)
        // Sin nombre en la cuenta, la persona tiene que escribirlo: los campos siguen a la vista.
        let incompleto = CheckoutModelo(apartado: apartadoPrueba())
        incompleto.prellenar(usuario: Usuario(id: "u3", email: "luis@correo.com"))
        XCTAssertFalse(incompleto.datosDeCuenta)
        // Escribir a mano nunca activa la línea: los campos no se esconden mientras se teclea.
        let escrito = CheckoutModelo(apartado: apartadoPrueba())
        escrito.prellenar(usuario: nil)
        escrito.nombre = "Ana Pérez"
        escrito.correo = "ana@correo.com"
        XCTAssertTrue(escrito.datosCompletos)
        XCTAssertFalse(escrito.datosDeCuenta)
    }

    func testElResumenDeDatosNoTruenaConPartesVacias() {
        XCTAssertEqual(CheckoutLogica.resumenDeDatos(nombre: "  ", correo: "a@b.mx"), "a@b.mx")
        XCTAssertEqual(CheckoutLogica.resumenDeDatos(nombre: "Ana", correo: ""), "Ana")
        XCTAssertEqual(CheckoutLogica.resumenDeDatos(nombre: "", correo: ""), "")
    }

    func testLaBarraDeElegirBoletosNombraLaZonaAgotadaYNoOfreceElPrecioDeOtra() {
        XCTAssertEqual(CarteleraLogica.tituloElegirBoletos(desde: "desde $558.00", zonaAgotada: nil), "Elegir boletos · desde $558.00")
        XCTAssertEqual(CarteleraLogica.tituloElegirBoletos(desde: nil, zonaAgotada: nil), "Elegir boletos")
        XCTAssertEqual(
            CarteleraLogica.tituloElegirBoletos(desde: "desde $558.00", zonaAgotada: "Balcón"),
            "Balcón sin lugares · Elegir otra"
        )
        XCTAssertEqual(CarteleraLogica.tituloElegirBoletos(desde: "desde $558.00", zonaAgotada: "  "), "Elegir boletos · desde $558.00")
    }

    func testEliminarLaCuentaSeSeparaDeCerrarSesionSoloEnElComprador() {
        XCTAssertTrue(BajaDeCuenta.separaDeCerrarSesion(perfil: .comprador, cuentaDeComprador: true))
        // La cuenta del equipo en modo comprador y el resto de los perfiles no tienen botón rojo: su pantalla no cambia.
        XCTAssertFalse(BajaDeCuenta.separaDeCerrarSesion(perfil: .comprador, cuentaDeComprador: false))
        XCTAssertFalse(BajaDeCuenta.separaDeCerrarSesion(perfil: .taquilla, cuentaDeComprador: true))
        XCTAssertFalse(BajaDeCuenta.separaDeCerrarSesion(perfil: .puerta, cuentaDeComprador: true))
    }

    func testLaListaDeBoletosTitulaSusSeccionesConSuCuenta() {
        XCTAssertEqual(CompradorBoletosLogica.encabezadoDeSeccion("PRÓXIMOS", cantidad: 2), "PRÓXIMOS · 2")
        XCTAssertEqual(CompradorBoletosLogica.encabezadoDeSeccion("PASADOS", cantidad: 0), "PASADOS")
    }

    func testElCarruselDeBoletosDiceQueSeDeslizaYEnQueBoletoVa() {
        XCTAssertEqual(BoletoLegible.pistaDeDeslizar(actual: 0, total: 3), "1 de 3 · desliza para ver los demás")
        XCTAssertEqual(BoletoLegible.pistaDeDeslizar(actual: 2, total: 3), "3 de 3 · desliza para ver los demás")
        XCTAssertEqual(BoletoLegible.pistaDeDeslizar(actual: 9, total: 3), "3 de 3 · desliza para ver los demás", "Un índice fuera de rango no truena")
        XCTAssertEqual(BoletoLegible.pistaDeDeslizar(actual: 0, total: 1), "", "Con un solo boleto no hay nada que deslizar")
        XCTAssertEqual(BoletoRonda8.espacioInferiorDePuntos(paginas: 3), BoletoRonda8.espacioPuntos)
        XCTAssertEqual(BoletoRonda8.espacioInferiorDePuntos(paginas: 1), 0)
    }

    func testElTituloDeLaFranjaDeLaFichaNoQuedaDebajoDeLosBotonesDeVidrio() {
        // Volver a la izquierda; a la derecha guardar y compartir (y el asistente si está): el título termina antes de ellos.
        XCTAssertEqual(FranjaDeFicha.margenIzquierdo, 64)
        XCTAssertEqual(FranjaDeFicha.margenDerecho(botones: 2), 120)
        XCTAssertEqual(FranjaDeFicha.margenDerecho(botones: 3), 176)
        XCTAssertGreaterThan(FranjaDeFicha.margenDerecho(botones: 2), 72, "Con 72 pt el corazón tapaba el final del título")
    }

    func testElResumenDePagoDiceConQueSePaga() {
        XCTAssertEqual(CheckoutLogica.resumenDePago(metodo: "CARD", mensualidades: 1), "Pagas con tarjeta")
        XCTAssertEqual(CheckoutLogica.resumenDePago(metodo: "card", mensualidades: 6), "Pagas con tarjeta · 6 meses sin intereses")
        XCTAssertEqual(CheckoutLogica.resumenDePago(metodo: "SPEI", mensualidades: 1), "Pagas con transferencia SPEI")
        XCTAssertEqual(CheckoutLogica.resumenDePago(metodo: "OXXO", mensualidades: 1), "Pagas en efectivo en OXXO")
        let modelo = CheckoutModelo(apartado: apartadoPrueba())
        XCTAssertEqual(modelo.resumenDePago, CheckoutLogica.resumenDePago(metodo: modelo.metodo, mensualidades: modelo.mensualidades))
    }

    func testApartadoVencidoBloqueaElPago() {
        let modelo = CheckoutModelo(apartado: apartadoPrueba(expira: "2020-01-01T00:00:00.000Z"))
        XCTAssertEqual(modelo.segundos, 0)
        XCTAssertTrue(modelo.vencido)
        XCTAssertEqual(modelo.bloqueo, .vencido)
        XCTAssertFalse(modelo.puedePagar)
    }

    func testSinVencimientoDelServidorNoHayCandado() {
        let modelo = CheckoutModelo(apartado: apartadoPrueba(expira: nil))
        XCTAssertNil(modelo.segundos)
        XCTAssertFalse(modelo.vencido)
    }

    func testEleccionDeTiposRespetaLoApartado() {
        let modelo = CheckoutModelo(apartado: apartadoPrueba(cantidad: 2, tipos: [tipoNino()]))
        let nino = tipoNino()
        XCTAssertEqual(modelo.opcionesTipo.count, 1)
        XCTAssertEqual(modelo.opcionesTipo.first?.precio, 455)
        XCTAssertEqual(modelo.claveCotizacion, "")
        modelo.cambiarTipo(nino, delta: 1)
        modelo.cambiarTipo(nino, delta: 1)
        modelo.cambiarTipo(nino, delta: 1)
        XCTAssertEqual(modelo.cantidadDe(nino), 2, "No pasa de los boletos apartados")
        XCTAssertEqual(modelo.claveCotizacion, "bt_n:2")
        modelo.cambiarTipo(nino, delta: -5)
        XCTAssertEqual(modelo.cantidadDe(nino), 0)
        XCTAssertEqual(modelo.claveCotizacion, "")
    }

    func testTopePorCompraDelTipo() {
        let modelo = CheckoutModelo(apartado: apartadoPrueba(cantidad: 4, tipos: [tipoNino(tope: 2)]))
        let nino = tipoNino(tope: 2)
        for _ in 0..<5 { modelo.cambiarTipo(nino, delta: 1) }
        XCTAssertEqual(modelo.cantidadDe(nino), 2)
    }

    func testTipoQueExigeUnGeneralBloqueaElBoton() {
        let nino = tipoNino(requiereGeneral: true)
        let modelo = CheckoutModelo(apartado: apartadoPrueba(cantidad: 2, tipos: [nino]))
        modelo.nombre = "Ana Pérez"
        modelo.correo = "ana@correo.com"
        modelo.cambiarTipo(nino, delta: 1)
        modelo.cambiarTipo(nino, delta: 1)
        XCTAssertNotNil(modelo.avisoTipos)
        if case .tipos = modelo.bloqueo {} else {
            XCTFail("Con todos los boletos de un tipo que exige general, el botón debe quedar apagado con el aviso")
        }
    }
}
