import XCTest
@testable import BlackTicket

/// Lectura de la ficha del evento y reglas de tipos de comprador.
/// Port de `BuyerTypesTest.kt` de Android, con la misma ficha de ejemplo.
final class CatalogoYTiposTests: XCTestCase {

    private let fichaConTipos = """
    {"id":"ev1","slug":"gran-concierto","title":"Gran concierto","startsAt":"2026-12-12T21:00:00.000Z",
     "venue":{"name":"Auditorio","city":"Puebla"},"minPriceAllIn":360,
     "artists":[
       {"name":"Banda Uno","slug":"banda-uno","image":"https://img.test/uno.jpg","genre":"Rock","role":"HEADLINER"},
       {"name":"Dúo Dos","slug":"duo-dos","image":null,"genre":null,"role":"SUPPORT"}
     ],
     "buyerTypes":[
       {"id":"bt-nino","name":"Niño","discountPercent":50,"offerIds":[],"maxPerOrder":null,
        "requiresGeneral":true,"doorNote":null},
       {"id":"bt-inapam","name":"INAPAM","discountPercent":30,"offerIds":["of-platea"],"maxPerOrder":2,
        "requiresGeneral":false,"doorNote":"Credencial INAPAM vigente"}
     ],
     "offers":[
       {"id":"of-platea","name":"Platea","zone":"Platea","basePrice":600,"allInPrice":720,
        "remainingQuantity":10,"isAvailable":true,
        "buyerTypePrices":[
          {"buyerTypeId":"bt-nino","name":"Niño","discountPercent":50,"allInPrice":360},
          {"buyerTypeId":"bt-inapam","name":"INAPAM","discountPercent":30,"allInPrice":504}
        ]},
       {"id":"of-gen","name":"General","zone":null,"basePrice":300,"allInPrice":360,"isAvailable":true,
        "buyerTypePrices":[{"buyerTypeId":"bt-nino","name":"Niño","discountPercent":50,"allInPrice":180}]},
       {"id":"of-vip","name":"VIP","zone":"VIP","basePrice":900,"allInPrice":1080,"isAvailable":true}
     ]}
    """

    private let nino = TipoComprador(
        id: "bt-nino", name: "Niño", discountPercent: 50, offerIds: [], maxPerOrder: nil, requiresGeneral: true, doorNote: nil
    )
    private let inapam = TipoComprador(
        id: "bt-inapam", name: "INAPAM", discountPercent: 30, offerIds: ["of-platea"], maxPerOrder: 2,
        requiresGeneral: false, doorNote: "Credencial INAPAM vigente"
    )

    private var tipos: [TipoComprador] { [nino, inapam] }

    private func ficha() throws -> EventoCatalogo {
        try JSONDecoder().decode(EventoCatalogo.self, from: Data(fichaConTipos.utf8))
    }

    // MARK: Ficha

    func testFichaTraeArtistasEnElOrdenDelCartel() throws {
        let ev = try ficha()
        XCTAssertEqual(ev.artists.map(\.name), ["Banda Uno", "Dúo Dos"])
        XCTAssertEqual(ev.artists[0].slug, "banda-uno")
        XCTAssertEqual(ev.artists[0].role, "HEADLINER")
        XCTAssertEqual(ev.artists[0].image, "https://img.test/uno.jpg")
        // null del API es nil, no el texto «null».
        XCTAssertNil(ev.artists[1].image)
        XCTAssertNil(ev.artists[1].genre)
        XCTAssertEqual(ev.conArtistas, "Con: Banda Uno, Dúo Dos")
    }

    func testFichaTraeTiposDeCompradorConSusReglas() throws {
        let ev = try ficha()
        XCTAssertEqual(ev.buyerTypes.count, 2)
        let n = ev.buyerTypes[0]
        XCTAssertEqual(n.id, "bt-nino")
        XCTAssertEqual(n.discountPercent, 50)
        XCTAssertTrue(n.offerIds.isEmpty)
        XCTAssertNil(n.maxPerOrder)
        XCTAssertTrue(n.requiresGeneral)
        XCTAssertNil(n.doorNote)
        let i = ev.buyerTypes[1]
        XCTAssertEqual(i.offerIds, ["of-platea"])
        XCTAssertEqual(i.maxPerOrder, 2)
        XCTAssertFalse(i.requiresGeneral)
        XCTAssertEqual(i.doorNote, "Credencial INAPAM vigente")
    }

    func testCadaZonaTraeSusPreciosPorTipo() throws {
        let ev = try ficha()
        let platea = try XCTUnwrap(ev.offers.first { $0.id == "of-platea" })
        XCTAssertEqual(platea.buyerTypePrices.map(\.name), ["Niño", "INAPAM"])
        XCTAssertEqual(platea.buyerTypePrices[1].buyerTypeId, "bt-inapam")
        XCTAssertEqual(platea.buyerTypePrices[1].discountPercent, 30)
        XCTAssertEqual(platea.buyerTypePrices[1].allInPrice, 504, accuracy: 0.001)
        let general = try XCTUnwrap(ev.offers.first { $0.id == "of-gen" })
        XCTAssertEqual(general.buyerTypePrices.count, 1)
        // Una zona sin el campo (API viejo) no truena: solo no hay precios por tipo.
        let vip = try XCTUnwrap(ev.offers.first { $0.id == "of-vip" })
        XCTAssertTrue(vip.buyerTypePrices.isEmpty)
    }

    func testFichaSinArtistasNiTiposSigueFuncionando() throws {
        let json = #"{"id":"e","slug":"s","title":"Solo general","offers":[{"id":"o","name":"General","basePrice":100}]}"#
        let ev = try JSONDecoder().decode(EventoCatalogo.self, from: Data(json.utf8))
        XCTAssertTrue(ev.artists.isEmpty)
        XCTAssertTrue(ev.buyerTypes.isEmpty)
        let oferta = try XCTUnwrap(ev.offers.first)
        XCTAssertTrue(oferta.buyerTypePrices.isEmpty)
        XCTAssertEqual(oferta.allInPrice, 100, accuracy: 0.001)
        XCTAssertTrue(ev.allowResale)
        XCTAssertNil(ev.conArtistas)
    }

    func testEntradasMalformadasSeSaltanSinRomperLaFicha() throws {
        let json = """
        {"id":"e","slug":"s","title":"T",
         "artists":[{"name":"Sin slug"},{"slug":"sin-nombre"},{"name":"Bien","slug":"bien"}],
         "buyerTypes":[{"name":"Sin id"},{"id":"ok","name":"Ok","discountPercent":10}]}
        """
        let ev = try JSONDecoder().decode(EventoCatalogo.self, from: Data(json.utf8))
        XCTAssertEqual(ev.artists.map(\.name), ["Bien"])
        XCTAssertEqual(ev.buyerTypes.map(\.id), ["ok"])
    }

    func testListaDeEventosSaltaElementosDanados() throws {
        let json = #"[{"id":"a","title":"Uno"},{"sin":"id"},{"id":"b","title":"Dos"}]"#
        let lista = try ListaTolerante<EventoCatalogo>.leer(Data(json.utf8), llaves: ["items"])
        XCTAssertEqual(lista.map(\.id), ["a", "b"])
        let sobre = #"{"items":[{"id":"c","title":"Tres"}]}"#
        XCTAssertEqual(try ListaTolerante<EventoCatalogo>.leer(Data(sobre.utf8), llaves: ["items"]).map(\.id), ["c"])
    }

    func testEnlaceSeguroSoloAbreHttp() {
        XCTAssertNotNil(enlaceSeguro("https://ejemplo.com/a"))
        XCTAssertNotNil(enlaceSeguro(" http://ejemplo.com "))
        XCTAssertNil(enlaceSeguro("javascript:alert(1)"))
        XCTAssertNil(enlaceSeguro("file:///etc/passwd"))
        XCTAssertNil(enlaceSeguro(nil))
        XCTAssertNil(enlaceSeguro("   "))
    }

    // MARK: Tipos aplicables y precios

    func testTipoSinZonasAplicaATodasYConZonasSoloAEsas() {
        XCTAssertTrue(nino.aplicaA("lo-que-sea"))
        XCTAssertTrue(inapam.aplicaA("of-platea"))
        XCTAssertFalse(inapam.aplicaA("of-gen"))
    }

    func testTiposParaZonaFiltraYTraeElPrecioDeLaFicha() throws {
        let ev = try ficha()
        let platea = try XCTUnwrap(ev.offers.first { $0.id == "of-platea" })
        let general = try XCTUnwrap(ev.offers.first { $0.id == "of-gen" })
        let vip = try XCTUnwrap(ev.offers.first { $0.id == "of-vip" })

        let enPlatea = TiposComprador.paraZona(evento: ev, oferta: platea)
        XCTAssertEqual(enPlatea.map { $0.tipo.name }, ["Niño", "INAPAM"])
        XCTAssertEqual(try XCTUnwrap(enPlatea[1].precio), 504, accuracy: 0.001)
        let enGeneral = TiposComprador.paraZona(evento: ev, oferta: general)
        XCTAssertEqual(enGeneral.map { $0.tipo.name }, ["Niño"])
        XCTAssertEqual(try XCTUnwrap(enGeneral[0].precio), 180, accuracy: 0.001)
        // Sin precio anunciado para la zona el tipo se puede elegir igual (el total lo da el servidor).
        let enVip = TiposComprador.paraZona(evento: ev, oferta: vip)
        XCTAssertEqual(enVip.map { $0.tipo.name }, ["Niño"])
        XCTAssertNil(enVip[0].precio)
    }

    func testResumenDePreciosPorTipoSeLeeEnUnaLinea() throws {
        let ev = try ficha()
        let platea = try XCTUnwrap(ev.offers.first { $0.id == "of-platea" })
        XCTAssertEqual(TiposComprador.resumenPrecios(platea.buyerTypePrices), "Niño $360.00 · INAPAM $504.00")
        XCTAssertEqual(TiposComprador.resumenPrecios([]), "")
    }

    // MARK: Reglas antes de enviar

    func testSinTiposElegidosNoHayAviso() {
        XCTAssertNil(TiposComprador.validar(cantidad: 3, tipos: tipos, seleccion: [:]))
        XCTAssertNil(TiposComprador.validar(cantidad: 3, tipos: tipos, seleccion: ["bt-nino": 0]))
    }

    func testNinoNecesitaAlMenosUnGeneral() {
        XCTAssertEqual(
            TiposComprador.validar(cantidad: 3, tipos: tipos, seleccion: ["bt-nino": 3]),
            "«Niño» necesita al menos un boleto general en la misma compra."
        )
        XCTAssertNil(TiposComprador.validar(cantidad: 3, tipos: tipos, seleccion: ["bt-nino": 2]))
        // INAPAM no pide general: puede ir completo.
        XCTAssertNil(TiposComprador.validar(cantidad: 2, tipos: tipos, seleccion: ["bt-inapam": 2]))
    }

    func testMaximoPorCompraSeAvisaEnSingularYPlural() {
        XCTAssertEqual(
            TiposComprador.validar(cantidad: 5, tipos: tipos, seleccion: ["bt-inapam": 3]),
            "«INAPAM»: máximo 2 boletos por compra."
        )
        let unico = TipoComprador(
            id: "bt-inapam", name: "INAPAM", discountPercent: 30, offerIds: ["of-platea"], maxPerOrder: 1,
            requiresGeneral: false, doorNote: nil
        )
        XCTAssertEqual(
            TiposComprador.validar(cantidad: 5, tipos: [unico], seleccion: ["bt-inapam": 2]),
            "«INAPAM»: máximo 1 boleto por compra."
        )
    }

    func testNoPuedeHaberMasConDescuentoQueApartados() {
        XCTAssertEqual(
            TiposComprador.validar(cantidad: 3, tipos: tipos, seleccion: ["bt-nino": 2, "bt-inapam": 2]),
            "Elegiste 4 boletos con descuento pero apartaste 3."
        )
    }

    func testTipoQueYaNoExisteSeAvisa() {
        XCTAssertNotNil(TiposComprador.validar(cantidad: 3, tipos: tipos, seleccion: ["bt-fantasma": 1]))
    }

    func testMaximoParaTipoRespetaApartadoOtrosTiposYTopeDelTipo() {
        XCTAssertEqual(TiposComprador.maximoPara(cantidad: 4, tipo: nino, seleccion: [:]), 4)
        XCTAssertEqual(TiposComprador.maximoPara(cantidad: 4, tipo: nino, seleccion: ["bt-inapam": 1]), 3)
        // Lo ya elegido de este mismo tipo no se resta de su propio tope.
        XCTAssertEqual(TiposComprador.maximoPara(cantidad: 4, tipo: nino, seleccion: ["bt-nino": 2]), 4)
        XCTAssertEqual(TiposComprador.maximoPara(cantidad: 6, tipo: inapam, seleccion: [:]), 2)
        XCTAssertEqual(TiposComprador.maximoPara(cantidad: 2, tipo: inapam, seleccion: ["bt-nino": 1]), 1)
        XCTAssertEqual(TiposComprador.maximoPara(cantidad: 1, tipo: inapam, seleccion: ["bt-nino": 1]), 0)
    }

    // MARK: Cuerpo de la cotización y de la orden

    func testPartidasDeTiposSoloLasMayoresQueCeroYEnOrdenEstable() {
        let lineas = TiposComprador.lineas(offerId: "of-platea", seleccion: ["bt-nino": 1, "bt-inapam": 2, "bt-otro": 0])
        XCTAssertEqual(lineas, [
            LineaTipoComprador(buyerTypeId: "bt-inapam", offerId: "of-platea", quantity: 2),
            LineaTipoComprador(buyerTypeId: "bt-nino", offerId: "of-platea", quantity: 1),
        ])
        XCTAssertTrue(TiposComprador.lineas(offerId: nil, seleccion: ["bt-nino": 1]).isEmpty)
        XCTAssertTrue(TiposComprador.lineas(offerId: "of-platea", seleccion: [:]).isEmpty)
    }

    func testCotizacionMandaLosApartadosSoloSiLosHay() {
        func partida(_ cuerpo: [String: Any]) -> [String: Any]? { (cuerpo["items"] as? [[String: Any]])?.first }
        let con = TiposComprador.cuerpoCotizacion(eventId: "ev1", offerId: "of-gen", cantidad: 2, seleccion: [:], holdIds: ["h1", "h2"])
        XCTAssertEqual(partida(con)?["holdIds"] as? [String], ["h1", "h2"])
        let sin = TiposComprador.cuerpoCotizacion(eventId: "ev1", offerId: "of-gen", cantidad: 2, seleccion: [:])
        XCTAssertNil(partida(sin)?["holdIds"])
    }

    func testCotizacionSinTiposNoMandaBuyerTypes() {
        let cuerpo = TiposComprador.cuerpoCotizacion(eventId: "ev1", offerId: "of-gen", cantidad: 2, seleccion: [:])
        XCTAssertEqual(cuerpo["eventId"] as? String, "ev1")
        let items = cuerpo["items"] as? [[String: Any]]
        XCTAssertEqual(items?.first?["offerId"] as? String, "of-gen")
        XCTAssertEqual(items?.first?["quantity"] as? Int, 2)
        XCTAssertNil(cuerpo["buyerTypes"])
    }

    func testCotizacionYOrdenMandanBuyerTypesConLosTresCampos() {
        let cuerpo = TiposComprador.cuerpoCotizacion(eventId: "ev1", offerId: "of-platea", cantidad: 3, seleccion: ["bt-nino": 1])
        let tipos = cuerpo["buyerTypes"] as? [[String: Any]]
        XCTAssertEqual(tipos?.count, 1)
        XCTAssertEqual(tipos?.first?["buyerTypeId"] as? String, "bt-nino")
        XCTAssertEqual(tipos?.first?["offerId"] as? String, "of-platea")
        XCTAssertEqual(tipos?.first?["quantity"] as? Int, 1)

        let orden = TiposComprador.json(TiposComprador.lineas(offerId: "of-platea", seleccion: ["bt-nino": 1, "bt-inapam": 2]))
        XCTAssertEqual(orden.count, 2)
        XCTAssertEqual(orden.first?["buyerTypeId"] as? String, "bt-inapam")
        XCTAssertEqual(orden.first?["quantity"] as? Int, 2)
    }

    // MARK: Respuesta de calculate-cart

    func testCotizacionDelServidorTraePartidasPorTipo() throws {
        let json = """
        {"subtotal":"1050.00","fees":"157.50","taxes":"168.00","total":"1800.00","discount":"375.00",
         "lines":[{"offerId":"of-platea","quantity":3,"total":1800,"subtotal":1050,"fees":157.5,
           "slots":[
             {"buyerTypeId":null,"buyerTypeName":null,"discountPercent":0,"quantity":2,
              "unitTotal":720,"subtotal":1200,"fees":180,"taxes":192,"total":1440},
             {"buyerTypeId":"bt-nino","buyerTypeName":"Niño","discountPercent":50,"quantity":1,
              "unitTotal":360.0,"subtotal":300,"fees":45,"taxes":48,"total":"360.00"}
           ]}]}
        """
        let q = try JSONDecoder().decode(CotizacionCarrito.self, from: Data(json.utf8))
        // Los importes de arriba llegan como texto; los de las líneas, como número.
        XCTAssertEqual(q.total, 1800, accuracy: 0.001)
        XCTAssertEqual(q.subtotal, 1050, accuracy: 0.001)
        XCTAssertEqual(q.discount, 375, accuracy: 0.001)
        let linea = try XCTUnwrap(q.lines.first)
        XCTAssertEqual(q.lines.count, 1)
        XCTAssertEqual(linea.offerId, "of-platea")
        XCTAssertEqual(linea.quantity, 3)
        XCTAssertEqual(linea.slots.count, 2)
        XCTAssertNil(linea.slots[0].buyerTypeId)
        XCTAssertNil(linea.slots[0].buyerTypeName)
        XCTAssertEqual(linea.slots[0].unitTotal, 720, accuracy: 0.001)
        XCTAssertEqual(linea.slots[1].buyerTypeId, "bt-nino")
        XCTAssertEqual(linea.slots[1].buyerTypeName, "Niño")
        XCTAssertEqual(linea.slots[1].discountPercent, 50)
        XCTAssertEqual(linea.slots[1].total, 360, accuracy: 0.001)
        XCTAssertEqual(q.partidasConTipo.map(\.buyerTypeId), ["bt-nino"])
    }

    func testCotizacionTraeElTotalDeCadaFormaDePago() throws {
        let json = #"{"total":"558.00","lines":[],"methodTotals":{"CARD":"600.00","SPEI":"530.10","OXXO":"558.00"},"methodSavings":{"SPEI":"27.90"}}"#
        let q = try JSONDecoder().decode(CotizacionCarrito.self, from: Data(json.utf8))
        XCTAssertEqual(try XCTUnwrap(q.methodTotals["SPEI"]), 530.10, accuracy: 0.001)
        // El ahorro es el del servidor (contra tarjeta de contado), no la resta con una tarjeta a meses.
        XCTAssertEqual(try XCTUnwrap(q.ahorro(con: "SPEI")), 27.90, accuracy: 0.001)
        XCTAssertNil(q.ahorro(con: "OXXO"))
        XCTAssertNil(q.ahorro(con: "CARD"))
    }

    func testCotizacionSinPreciosDistintosNoTraeTotalesPorForma() throws {
        let json = #"{"total":"558.00","lines":[]}"#
        let q = try JSONDecoder().decode(CotizacionCarrito.self, from: Data(json.utf8))
        XCTAssertTrue(q.methodTotals.isEmpty)
        XCTAssertNil(q.ahorro(con: "SPEI"))
    }

    func testCotizacionVaciaNoTruena() throws {
        let json = #"{"subtotal":"0","fees":"0","taxes":"0","total":"0","discount":"0","lines":[]}"#
        let q = try JSONDecoder().decode(CotizacionCarrito.self, from: Data(json.utf8))
        XCTAssertEqual(q.total, 0, accuracy: 0.001)
        XCTAssertTrue(q.lines.isEmpty)
        XCTAssertTrue(q.partidasConTipo.isEmpty)
    }
}
