import XCTest
@testable import BlackTicket

// Pruebas de la ronda 2 del capataz para el comprador (port de `LogicaCompradorTest.kt` y `CarteleraTest.kt`):
// precios con un solo formateador, zonas por nivel sin claves internas, desglose, etiqueta de urgencia y días
// relativos en hora de México, carriles de Inicio sin repetir, filtros de Buscar, boletos agrupados por evento y
// número corto de boleto. Solo tipos puros: nada de red ni de pantalla.

// MARK: Muestras

/// Sábado 12 de diciembre de 2026, 12:00 en la Ciudad de México (18:00 UTC; en diciembre México es UTC−6).
private let r2Ahora: Date = Formato.fecha("2026-12-12T18:00:00.000Z") ?? Date(timeIntervalSince1970: 0)

private func r2Oferta(
    id: String = "of_1",
    nombre: String = "Platea",
    precio: Double = 650,
    quedan: Int? = nil,
    disponible: Bool = true,
    desglose: DesgloseOferta? = nil,
    tope: Int? = nil
) -> Oferta {
    Oferta(
        id: id, name: nombre, zone: nil, basePrice: precio, allInPrice: precio, remainingQuantity: quedan,
        isAvailable: disponible, minAge: nil, buyerTypePrices: [], desglose: desglose, maxPerOrder: tope,
        minPerOrder: nil
    )
}

private func r2Evento(
    id: String,
    inicio: String? = "2027-02-20T03:00:00.000Z",
    categoria: String? = "MUSIC",
    ciudad: String? = "Puebla",
    precio: Double = 650,
    imagen: String? = nil,
    agotado: Bool = false,
    ventaAbre: String? = nil,
    recinto: String? = "Foro Sol"
) -> EventoCatalogo {
    let zona = r2Oferta(id: "of_" + id, precio: precio, disponible: !agotado)
    return EventoCatalogo(
        id: id, slug: "slug-" + id, title: "Evento " + id, startsAt: inicio,
        venueName: recinto, city: ciudad, image: imagen, minPriceAllIn: precio, currency: "MXN",
        offers: [zona], venueAddress: nil, ageSummary: nil, eventMinAge: nil, supportWhatsapp: nil,
        boxOfficeHours: nil, artists: [], buyerTypes: [], category: categoria, genre: nil,
        salesStartAt: ventaAbre, allowResale: true
    )
}

private func r2Decodificar<T: Decodable>(_ tipo: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(tipo, from: Data(json.utf8))
}

private func r2Boleto(id: String, codigo: String, estado: String = "SOLD") throws -> WalletTicket {
    let json = #"{"id":"\#(id)","code":"\#(codigo)","signingKey":"aabbcc","status":"\#(estado)","section":"Platea"}"#
    return try r2Decodificar(WalletTicket.self, json)
}

private func r2EventoWallet(id: String, inicio: String?) throws -> WalletEvent {
    let fecha: String = inicio.map { "\"\($0)\"" } ?? "null"
    let json = #"{"id":"\#(id)","title":"Evento \#(id)","startsAt":\#(fecha),"venue":"Foro Sol"}"#
    return try r2Decodificar(WalletEvent.self, json)
}

private func r2Cartera(_ folio: String, evento: WalletEvent, boletos: [WalletTicket]) -> Wallet {
    Wallet(publicId: folio, event: evento, rotationSeconds: 30, tickets: boletos)
}

private func r2Ids(_ eventos: [EventoCatalogo]) -> [String] {
    eventos.map { (e: EventoCatalogo) -> String in e.id }
}

// MARK: Precios

final class CompradorRonda2PreciosTests: XCTestCase {

    func testUnSoloFormateadorDePrecios() {
        XCTAssertEqual(Formato.precio(983), "$983.00")
        XCTAssertEqual(Formato.precio(982.80), "$982.80")
        XCTAssertEqual(Formato.precio(1965.60), "$1,965.60")
        XCTAssertEqual(Formato.precio(2000), "$2,000.00", "MAPA-R4-03: un importe redondo también lleva .00")
        XCTAssertEqual(CompradorLogica.precio(3591), "$3,591.00")
        XCTAssertEqual(CompradorLogica.precio(0), "$0.00")
    }

    func testElBotonDeComprarDiceCuantosBoletosYElTotal() {
        XCTAssertEqual(CompradorLogica.textoComprar(cantidad: 2, total: 1965.60), "Comprar · 2 boletos · $1,965.60")
        XCTAssertEqual(CompradorLogica.textoComprar(cantidad: 1, total: 983), "Comprar · 1 boleto · $983.00")
    }

    func testDesgloseConCargosEIva() {
        let desglose = DesgloseOferta(base: 800, fees: 150, taxes: 32.80, total: 982.80)
        let zona = r2Oferta(precio: 982.80, desglose: desglose)
        let lineas = CompradorLogica.lineasDesglose(zona, cantidad: 2)
        XCTAssertEqual(lineas.map { $0.etiqueta }, ["2 boletos × $800.00", "Cargo por servicio", "IVA", "Total"])
        XCTAssertEqual(lineas.map { $0.valor }, ["$1,600.00", "$300.00", "$65.60", "$1,965.60"])
        XCTAssertEqual(lineas.last?.esTotal, true)
        XCTAssertEqual(CompradorLogica.totalVisible(zona, cantidad: 2), 1965.60, accuracy: 0.001)
    }

    func testDesgloseSinCargosNiImpuestosSoloMuestraBaseYTotal() {
        let desglose = DesgloseOferta(base: 500, fees: 0, taxes: 0, total: 500)
        let lineas = CompradorLogica.lineasDesglose(r2Oferta(precio: 500, desglose: desglose), cantidad: 1)
        XCTAssertEqual(lineas.map { $0.etiqueta }, ["1 boleto × $500.00", "Total"])
        XCTAssertEqual(lineas.map { $0.valor }, ["$500.00", "$500.00"])
    }

    func testSinDesgloseDelApiUsaElPrecioFinalPorBoleto() {
        let lineas = CompradorLogica.lineasDesglose(r2Oferta(precio: 982.80), cantidad: 2)
        XCTAssertEqual(lineas.count, 1)
        XCTAssertEqual(lineas.first?.etiqueta, "2 boletos × $982.80")
        XCTAssertEqual(lineas.first?.valor, "$1,965.60")
    }

    func testElApiTrae_DesgloseYTopesPorOrden() throws {
        let json = #"""
        {"id":"of_1","name":"Platea","basePrice":800,"allInPrice":982.8,
         "priceBreakdown":{"base":800,"fees":150,"taxes":"32.80","total":982.8},
         "maxPerOrder":6,"minPerOrder":0}
        """#
        let zona = try r2Decodificar(Oferta.self, json)
        XCTAssertEqual(zona.desglose?.total ?? 0, 982.8, accuracy: 0.001)
        XCTAssertEqual(zona.desglose?.taxes ?? 0, 32.8, accuracy: 0.001, "El importe como texto también se lee")
        XCTAssertEqual(zona.maxPerOrder, 6)
        XCTAssertNil(zona.minPerOrder, "Un mínimo de 0 no es un mínimo")

        let sinNada = try r2Decodificar(Oferta.self, #"{"id":"of_2","name":"Balcón","allInPrice":240}"#)
        XCTAssertNil(sinNada.desglose)
        XCTAssertNil(sinNada.maxPerOrder)
    }

    func testElTopeDeBoletosRespetaLaZona() {
        XCTAssertEqual(CompraZonas.maximoCantidad(r2Oferta(quedan: 30, tope: 4)), 4)
        XCTAssertEqual(CompraZonas.maximoCantidad(r2Oferta(quedan: 3, tope: 4)), 3)
        XCTAssertEqual(CompraZonas.maximoCantidad(r2Oferta(quedan: nil, tope: nil)), 8)
        XCTAssertEqual(CompraZonas.maximoCantidad(r2Oferta(quedan: 50, tope: 20)), 8, "Nunca más de 8 por compra")
    }

    func testMapsConCoordenadasAbreElPuntoExacto() throws {
        let json = #"""
        {"id":"ev_1","slug":"rock","title":"Rock","offers":[],
         "venue":{"name":"Foro Sol","city":"Ciudad de México","latitude":19.4040,"longitude":"-99.0966"}}
        """#
        let evento = try r2Decodificar(EventoCatalogo.self, json)
        XCTAssertEqual(evento.venueLat ?? 0, 19.404, accuracy: 0.0001)
        XCTAssertEqual(evento.venueLng ?? 0, -99.0966, accuracy: 0.0001)
        let url: URL? = CompraEnlaces.urlMaps(
            recinto: evento.venueName, ciudad: evento.city, latitud: evento.venueLat, longitud: evento.venueLng
        )
        let partes = URLComponents(url: url ?? URL(fileURLWithPath: "/"), resolvingAgainstBaseURL: false)
        let consulta: String? = (partes?.queryItems ?? []).first(where: { (i: URLQueryItem) -> Bool in i.name == "query" })?.value
        XCTAssertEqual(consulta, "19.404000,-99.096600")
        // Sin coordenadas sigue buscando por nombre.
        let porNombre: URL? = CompraEnlaces.urlMaps(recinto: "Foro Sol", ciudad: "Puebla", latitud: nil, longitud: nil)
        let partesNombre = URLComponents(url: porNombre ?? URL(fileURLWithPath: "/"), resolvingAgainstBaseURL: false)
        let consultaNombre: String? = (partesNombre?.queryItems ?? [])
            .first(where: { (i: URLQueryItem) -> Bool in i.name == "query" })?.value
        XCTAssertEqual(consultaNombre, "Foro Sol, Puebla")
    }
}

// MARK: Zonas por nivel

final class CompradorRonda2ZonasTests: XCTestCase {

    func testPartirElNombreDeLaZonaEnNivelYDetalle() {
        let limitada = CompradorLogica.interpretarZona(r2Oferta(nombre: "Nivel 300 · 301 · Visibilidad limitada"))
        XCTAssertEqual(limitada.nivel, "Nivel 300")
        XCTAssertEqual(limitada.detalle, "301")
        XCTAssertTrue(limitada.visibilidadLimitada)
        XCTAssertEqual(limitada.rotulo, "Sección 301")

        let platea = CompradorLogica.interpretarZona(r2Oferta(nombre: "Platea Preferente 108"))
        XCTAssertEqual(platea.nivel, "Platea Preferente")
        XCTAssertEqual(platea.detalle, "108")
        XCTAssertFalse(platea.visibilidadLimitada)
        XCTAssertEqual(platea.rotulo, "Sección 108")

        let pista = CompradorLogica.interpretarZona(r2Oferta(nombre: "Pista General"))
        XCTAssertEqual(pista.nivel, "Pista General")
        XCTAssertEqual(pista.detalle, "")
        XCTAssertEqual(pista.rotulo, "Pista General")

        let palco = CompradorLogica.interpretarZona(r2Oferta(nombre: "Palco A · Lado norte"))
        XCTAssertEqual(palco.nivel, "Palco A")
        XCTAssertEqual(palco.rotulo, "Lado norte", "Un detalle que no es número se lee tal cual")
    }

    func testVisibilidadLimitadaSeReconoceConAcentosYMayusculas() {
        let zona = CompradorLogica.interpretarZona(r2Oferta(nombre: "Nivel 100 · 112 · VISIBILIDAD LIMITADA"))
        XCTAssertTrue(zona.visibilidadLimitada)
        XCTAssertEqual(zona.detalle, "112")
    }

    func testUnNombreVacioNoRompeLaFicha() {
        let zona = CompradorLogica.interpretarZona(r2Oferta(nombre: "   "))
        XCTAssertEqual(zona.nivel, "Zona")
        XCTAssertEqual(zona.rotulo, "Zona")
    }

    func testNumeroDeZona() {
        XCTAssertTrue(CompradorLogica.esNumeroDeZona("301"))
        XCTAssertTrue(CompradorLogica.esNumeroDeZona("12B"))
        XCTAssertFalse(CompradorLogica.esNumeroDeZona("General"))
        XCTAssertFalse(CompradorLogica.esNumeroDeZona("B"))
        XCTAssertFalse(CompradorLogica.esNumeroDeZona(""))
    }

    func testNivelesDelMasBaratoAlMasCaroYAgotadosAlFinal() {
        let ofertas: [Oferta] = [
            r2Oferta(id: "a", nombre: "Platea Preferente 108", precio: 3591),
            r2Oferta(id: "b", nombre: "Nivel 300 · 322", precio: 1827),
            r2Oferta(id: "c", nombre: "Nivel 300 · 301 · Visibilidad limitada", precio: 982.80),
            r2Oferta(id: "d", nombre: "Pista General", precio: 650, disponible: false),
            r2Oferta(id: "e", nombre: "Nivel 300 · 305", precio: 1827),
        ]
        let niveles = CompradorLogica.agruparZonas(ofertas)
        XCTAssertEqual(niveles.map { $0.nombre }, ["Nivel 300", "Platea Preferente", "Pista General"])

        let nivel300 = niveles[0]
        XCTAssertEqual(nivel300.zonas.map { $0.oferta.id }, ["c", "e", "b"], "Por precio y, si empatan, por número de zona (305 antes que 322)")
        XCTAssertEqual(nivel300.desde, 982.80, accuracy: 0.001)
        XCTAssertEqual(nivel300.hasta, 1827, accuracy: 0.001)
        XCTAssertFalse(nivel300.esUnaZona)
        XCTAssertFalse(nivel300.agotado)

        let pista = niveles[2]
        XCTAssertTrue(pista.agotado)
        XCTAssertTrue(pista.esUnaZona, "Una sola zona sin detalle se pinta como una fila")
    }

    func testLasFilasNuncaMuestranClavesInternas() {
        let ofertas: [Oferta] = [
            Oferta(
                id: "o1", name: "Nivel 300 · 301 · Visibilidad limitada", zone: "vl-n300-301", basePrice: 800,
                allInPrice: 982.80, remainingQuantity: nil, isAvailable: true, minAge: nil, buyerTypePrices: []
            ),
            Oferta(
                id: "o2", name: "Platea Preferente 108", zone: "platea-108", basePrice: 3000,
                allInPrice: 3591, remainingQuantity: nil, isAvailable: true, minAge: nil, buyerTypePrices: []
            ),
        ]
        for nivel in CompradorLogica.agruparZonas(ofertas) {
            XCTAssertFalse(nivel.nombre.contains("-"), "Nivel con clave interna: \(nivel.nombre)")
            for zona in nivel.zonas {
                XCTAssertFalse(zona.rotulo.contains("vl-"), "Rótulo con clave interna: \(zona.rotulo)")
                XCTAssertFalse(zona.rotulo.contains("platea-"), "Rótulo con clave interna: \(zona.rotulo)")
            }
        }
    }

    func testLaZonaDiceCuantosQuedanYSoloResaltaSiSonPocos() {
        XCTAssertEqual(V4EventoLogica.lugaresQueQuedan(r2Oferta(quedan: 1))?.texto, "Queda 1")
        XCTAssertEqual(V4EventoLogica.lugaresQueQuedan(r2Oferta(quedan: 54))?.texto, "Quedan 54")
        XCTAssertEqual(V4EventoLogica.lugaresQueQuedan(r2Oferta(quedan: 99))?.pocos, true)
        XCTAssertEqual(V4EventoLogica.lugaresQueQuedan(r2Oferta(quedan: 100))?.pocos, false)
        XCTAssertEqual(V4EventoLogica.lugaresQueQuedan(r2Oferta(quedan: 1_240))?.texto, "1,240 disponibles")
        XCTAssertEqual(V4EventoLogica.lugaresQueQuedan(r2Oferta(quedan: 0))?.texto, "Agotada")
        XCTAssertNil(V4EventoLogica.lugaresQueQuedan(r2Oferta(quedan: nil)), "Sin el dato no se inventa una cifra")
    }

    func testDisponibilidadSoloCuandoQuedanPocos() {
        XCTAssertEqual(CompradorLogica.etiquetaDisponibilidad(r2Oferta(disponible: false)), "Agotada")
        XCTAssertEqual(CompradorLogica.etiquetaDisponibilidad(r2Oferta(quedan: 0)), "Agotada")
        XCTAssertEqual(CompradorLogica.etiquetaDisponibilidad(r2Oferta(quedan: 12)), "Últimos 12")
        XCTAssertEqual(CompradorLogica.etiquetaDisponibilidad(r2Oferta(quedan: 20)), "Últimos 20")
        XCTAssertNil(CompradorLogica.etiquetaDisponibilidad(r2Oferta(quedan: 21)), "No se enseñan cifras grandes")
        XCTAssertNil(CompradorLogica.etiquetaDisponibilidad(r2Oferta(quedan: nil)))
        XCTAssertEqual(CompradorLogica.etiquetaDisponibilidad(r2Oferta(quedan: 1)), "Último boleto")
    }
}

// MARK: Urgencia, saludo y fechas

final class CompradorRonda2UrgenciaTests: XCTestCase {

    func testHoyMananaYEstaSemanaSeCuentanEnDiasDeMexico() {
        // 12 dic 20:00 en México = 13 dic 02:00 UTC: sigue siendo «hoy» aunque en UTC ya sea otro día.
        let hoy = r2Evento(id: "hoy", inicio: "2026-12-13T02:00:00.000Z")
        XCTAssertEqual(CompradorLogica.etiquetaUrgencia(hoy, ahora: r2Ahora), "Hoy 20:00")

        let manana = r2Evento(id: "man", inicio: "2026-12-13T21:00:00.000Z")
        XCTAssertEqual(CompradorLogica.etiquetaUrgencia(manana, ahora: r2Ahora), "Mañana 15:00")

        let semana = r2Evento(id: "sem", inicio: "2026-12-16T03:00:00.000Z")
        XCTAssertEqual(CompradorLogica.etiquetaUrgencia(semana, ahora: r2Ahora), "Esta semana")

        let lejos = r2Evento(id: "lej", inicio: "2027-01-20T03:00:00.000Z")
        XCTAssertNil(CompradorLogica.etiquetaUrgencia(lejos, ahora: r2Ahora), "Si está lejos no hay nada que apurar")
    }

    func testEtiquetaDeDiaParaLosBoletos() {
        // 12 dic 12:00 en México: «hoy» llega hasta 13 dic 06:00 UTC; «mañana» hasta 14 dic 06:00 UTC.
        XCTAssertEqual(CompradorLogica.etiquetaDia("2026-12-13T02:00:00.000Z", ahora: r2Ahora), "Hoy")
        XCTAssertEqual(CompradorLogica.etiquetaDia("2026-12-13T21:00:00.000Z", ahora: r2Ahora), "Mañana")
        XCTAssertNil(CompradorLogica.etiquetaDia("2026-12-16T03:00:00.000Z", ahora: r2Ahora))
        XCTAssertNil(CompradorLogica.etiquetaDia("2026-12-12T05:00:00.000Z", ahora: r2Ahora), "Un evento que ya pasó no es de hoy")
        XCTAssertNil(CompradorLogica.etiquetaDia(nil, ahora: r2Ahora))
    }

    func testUnEventoQueYaPasoNoLlevaEtiqueta() {
        let pasado = r2Evento(id: "pas", inicio: "2026-12-12T05:00:00.000Z")
        XCTAssertNil(CompradorLogica.etiquetaUrgencia(pasado, ahora: r2Ahora))
        let sinFecha = r2Evento(id: "sin", inicio: nil)
        XCTAssertNil(CompradorLogica.etiquetaUrgencia(sinFecha, ahora: r2Ahora))
    }

    func testAgotadoGanaAlDiaYLaVentaQueAbreGanaATodo() {
        let agotado = r2Evento(id: "ago", inicio: "2026-12-13T02:00:00.000Z", agotado: true)
        XCTAssertEqual(CompradorLogica.etiquetaUrgencia(agotado, ahora: r2Ahora), "Agotado")

        let preventaHoy = r2Evento(id: "pre", inicio: "2027-03-01T03:00:00.000Z", ventaAbre: "2026-12-12T19:00:00.000Z")
        XCTAssertEqual(CompradorLogica.etiquetaUrgencia(preventaHoy, ahora: r2Ahora), "Venta abre hoy 13:00")
        let preventaManana = r2Evento(id: "pre2", ventaAbre: "2026-12-13T17:00:00.000Z")
        XCTAssertEqual(CompradorLogica.etiquetaUrgencia(preventaManana, ahora: r2Ahora), "Venta abre mañana 11:00")
        let preventaViernes = r2Evento(id: "pre3", ventaAbre: "2026-12-18T17:00:00.000Z")
        XCTAssertEqual(CompradorLogica.etiquetaVenta(preventaViernes.salesStartAt, ahora: r2Ahora), "Venta abre vie 18 · 11:00")
    }

    func testUnaVentaQueYaAbrioNoLlevaEtiquetaDeVenta() {
        XCTAssertNil(CompradorLogica.etiquetaVenta("2026-12-01T17:00:00.000Z", ahora: r2Ahora))
        XCTAssertNil(CompradorLogica.etiquetaVenta(nil, ahora: r2Ahora))
    }

    func testTextosDeFechaEnHoraDeMexico() {
        XCTAssertEqual(CompradorLogica.diaCorto("2026-12-12T18:00:00.000Z"), "Sáb 12")
        XCTAssertEqual(CompradorLogica.diaYHora("2026-12-13T02:00:00.000Z"), "Sáb 12 dic · 20:00")
        XCTAssertEqual(CompradorLogica.horaDe("2026-12-13T02:00:00.000Z"), "20:00")
        XCTAssertEqual(CompradorLogica.diaCorto(nil), "")
        XCTAssertEqual(CompradorLogica.diaYHora(nil), "")
    }

    func testEstaSemanaSonSieteDias() {
        XCTAssertTrue(CompradorLogica.esDeEstaSemana("2026-12-19T17:00:00.000Z", ahora: r2Ahora))
        XCTAssertFalse(CompradorLogica.esDeEstaSemana("2026-12-19T18:00:01.000Z", ahora: r2Ahora))
        XCTAssertFalse(CompradorLogica.esDeEstaSemana("2026-12-12T17:59:00.000Z", ahora: r2Ahora), "Lo de ayer no es de esta semana")
        XCTAssertFalse(CompradorLogica.esDeEstaSemana(nil, ahora: r2Ahora))
    }

    func testSaludoConElNombreNuncaConElRol() {
        XCTAssertEqual(CompradorLogica.saludo("Ana Torres"), "Hola, Ana")
        XCTAssertEqual(CompradorLogica.saludo("  Luis "), "Hola, Luis")
        XCTAssertEqual(CompradorLogica.saludo("Comprador"), "Hola, ¿qué vemos hoy?")
        XCTAssertEqual(CompradorLogica.saludo("Compradora Demo"), "Hola, ¿qué vemos hoy?")
        XCTAssertEqual(CompradorLogica.saludo("ADMIN"), "Hola, ¿qué vemos hoy?")
        XCTAssertEqual(CompradorLogica.saludo(nil), "Hola, ¿qué vemos hoy?")
        XCTAssertEqual(CompradorLogica.saludo(""), "Hola, ¿qué vemos hoy?")
        XCTAssertNil(CompradorLogica.nombreParaSaludo("Usuaria"))
        XCTAssertEqual(CompradorLogica.nombreParaSaludo("María José"), "María")
    }

    func testRecintoCortoYLineas() {
        XCTAssertEqual(CompradorLogica.recintoCorto("Arena Ciudad de México"), "Arena CDMX")
        XCTAssertEqual(CompradorLogica.recintoCorto("  Foro Sol "), "Foro Sol")
        XCTAssertNil(CompradorLogica.recintoCorto("  "))
        XCTAssertNil(CompradorLogica.recintoCorto(nil))

        let evento = r2Evento(id: "e", inicio: "2026-12-18T02:00:00.000Z", precio: 982.80, recinto: "Arena Ciudad de México")
        XCTAssertEqual(CompradorLogica.lugarYPrecio(evento), "Arena CDMX · desde $982.80")
        XCTAssertEqual(CompradorLogica.lineaTarjeta(evento), "Jue 17 dic · Arena CDMX")
        let agotado = r2Evento(id: "a", agotado: true, recinto: nil)
        XCTAssertEqual(CompradorLogica.lugarYPrecio(agotado), "Puebla · Agotado", "Sin recinto se usa la ciudad")
    }
}

// MARK: Inicio: destacados y carriles

final class CompradorRonda2InicioTests: XCTestCase {

    private let cartel = "https://cdn.example.com/cartel.jpg"

    func testDestacadosConCartelYBoletosPrimeroYConTope() {
        let eventos: [EventoCatalogo] = [
            r2Evento(id: "a", imagen: cartel),
            r2Evento(id: "b", imagen: nil),
            r2Evento(id: "c", imagen: cartel),
            r2Evento(id: "d", imagen: cartel, agotado: true),
            r2Evento(id: "e", imagen: cartel),
            r2Evento(id: "f", imagen: cartel),
            r2Evento(id: "g", imagen: cartel),
            r2Evento(id: "h", imagen: cartel),
        ]
        let destacados = CompradorLogica.elegirDestacados(eventos)
        XCTAssertEqual(r2Ids(destacados), ["a", "c", "e", "f", "g"], "Con cartel y boletos, en orden y máximo 5")
        XCTAssertEqual(r2Ids(CompradorLogica.elegirDestacados(eventos, maximo: 2)), ["a", "c"])
    }

    func testConPocosCartelesSeCompletaConLosQueTienenBoletos() {
        let eventos: [EventoCatalogo] = [
            r2Evento(id: "a", imagen: nil),
            r2Evento(id: "b", imagen: cartel),
            r2Evento(id: "c", imagen: cartel, agotado: true),
            r2Evento(id: "d", imagen: nil),
        ]
        XCTAssertEqual(r2Ids(CompradorLogica.elegirDestacados(eventos)), ["b", "a", "d"])
    }

    func testSiTodoEstaAgotadoSeEnseñaLoQueHay() {
        let eventos: [EventoCatalogo] = [
            r2Evento(id: "a", agotado: true),
            r2Evento(id: "b", agotado: true),
        ]
        XCTAssertEqual(r2Ids(CompradorLogica.elegirDestacados(eventos)), ["a", "b"])
        XCTAssertTrue(CompradorLogica.elegirDestacados([]).isEmpty)
    }

    private func eventosDeCarriles() -> [EventoCatalogo] {
        [
            r2Evento(id: "a", inicio: "2026-12-13T02:00:00.000Z", categoria: "MUSIC"),
            r2Evento(id: "b", inicio: "2026-12-15T02:00:00.000Z", categoria: "MUSIC"),
            r2Evento(id: "c", inicio: "2027-02-01T03:00:00.000Z", categoria: "THEATER"),
            r2Evento(id: "d", inicio: "2027-02-02T03:00:00.000Z", categoria: "THEATER"),
            r2Evento(id: "e", inicio: "2027-02-03T03:00:00.000Z", categoria: "COMEDY"),
            r2Evento(id: "f", inicio: "2027-02-04T03:00:00.000Z", categoria: "MUSIC", ventaAbre: "2026-12-20T17:00:00.000Z"),
        ]
    }

    func testLosCarrilesNuncaRepitenUnEvento() {
        let carriles = CompradorLogica.armarCarriles(eventosDeCarriles(), ahora: r2Ahora, yaMostrados: [])
        XCTAssertEqual(carriles.map { $0.clave }, ["semana", "preventa", "cat-THEATER", "mas"])
        XCTAssertEqual(carriles.map { $0.titulo }, ["Esta semana", "Preventas", "Teatro", "Más para ti"])
        XCTAssertEqual(r2Ids(carriles[0].eventos), ["a", "b"])
        XCTAssertEqual(r2Ids(carriles[1].eventos), ["f"])
        XCTAssertEqual(r2Ids(carriles[2].eventos), ["c", "d"])
        XCTAssertEqual(r2Ids(carriles[3].eventos), ["e"])

        let todos: [String] = carriles.flatMap { (c: CompradorCarril) -> [String] in r2Ids(c.eventos) }
        XCTAssertEqual(todos.count, Set(todos).count, "Ningún evento sale en dos carriles")
        XCTAssertEqual(Set(todos), Set(["a", "b", "c", "d", "e", "f"]))
    }

    func testLoQueYaVaEnElCarruselGrandeNoSeRepite() {
        let carriles = CompradorLogica.armarCarriles(eventosDeCarriles(), ahora: r2Ahora, yaMostrados: ["a", "c"])
        let todos: [String] = carriles.flatMap { (c: CompradorCarril) -> [String] in r2Ids(c.eventos) }
        XCTAssertFalse(todos.contains("a"))
        XCTAssertFalse(todos.contains("c"))
        XCTAssertEqual(carriles.first?.clave, "semana")
        XCTAssertEqual(r2Ids(carriles.first?.eventos ?? []), ["b"])
        // De «Teatro» queda solo «d»: una categoría con un evento no hace carril, cae en «Más para ti».
        XCTAssertFalse(carriles.contains(where: { (c: CompradorCarril) -> Bool in c.clave == "cat-THEATER" }))
    }

    func testSinNadaQueDestacarSoloHayProximosEventos() {
        let lejos: [EventoCatalogo] = [
            r2Evento(id: "x", inicio: "2027-03-01T03:00:00.000Z", categoria: "MUSIC"),
            r2Evento(id: "y", inicio: "2027-03-02T03:00:00.000Z", categoria: "THEATER"),
        ]
        let carriles = CompradorLogica.armarCarriles(lejos, ahora: r2Ahora, yaMostrados: [])
        XCTAssertEqual(carriles.count, 1)
        XCTAssertEqual(carriles.first?.titulo, "Próximos eventos")
        XCTAssertEqual(r2Ids(carriles.first?.eventos ?? []), ["x", "y"])
        XCTAssertTrue(CompradorLogica.armarCarriles([], ahora: r2Ahora, yaMostrados: []).isEmpty)
    }

    func testFiltrosDeInicio() {
        let eventos: [EventoCatalogo] = [
            r2Evento(id: "a", inicio: "2026-12-13T02:00:00.000Z", categoria: "MUSIC", ciudad: "Puebla"),
            r2Evento(id: "b", inicio: "2026-12-15T02:00:00.000Z", categoria: "THEATER", ciudad: "Ciudad de México"),
            r2Evento(id: "c", inicio: "2027-02-01T03:00:00.000Z", categoria: "MUSIC", ciudad: " puebla "),
            r2Evento(id: "d", inicio: "2027-02-02T03:00:00.000Z", categoria: nil, ciudad: nil),
        ]
        var filtro = CompradorFiltroInicio()
        XCTAssertFalse(filtro.hayFiltros)
        XCTAssertEqual(r2Ids(CompradorLogica.filtrarInicio(eventos, filtro, ahora: r2Ahora)), ["a", "b", "c", "d"])

        filtro.ciudad = "Puebla"
        XCTAssertTrue(filtro.hayFiltros)
        XCTAssertEqual(r2Ids(CompradorLogica.filtrarInicio(eventos, filtro, ahora: r2Ahora)), ["a", "c"], "Sin importar mayúsculas ni espacios")
        XCTAssertEqual(CompradorLogica.tituloLista(filtro), "Cerca de ti")

        filtro.estaSemana = true
        XCTAssertEqual(r2Ids(CompradorLogica.filtrarInicio(eventos, filtro, ahora: r2Ahora)), ["a"])
        XCTAssertEqual(CompradorLogica.tituloLista(filtro), "Esta semana")

        filtro = CompradorFiltroInicio(ciudad: nil, estaSemana: false, categoria: "theater")
        XCTAssertEqual(r2Ids(CompradorLogica.filtrarInicio(eventos, filtro, ahora: r2Ahora)), ["b"])
        XCTAssertEqual(CompradorLogica.tituloLista(filtro), "Teatro")
        XCTAssertEqual(CompradorLogica.tituloLista(CompradorFiltroInicio()), "Próximos eventos")
    }

    func testCiudadesDeLaMasFrecuenteALaMenos() {
        let eventos: [EventoCatalogo] = [
            r2Evento(id: "a", ciudad: "Puebla"),
            r2Evento(id: "b", ciudad: "Ciudad de México"),
            r2Evento(id: "c", ciudad: "Puebla"),
            r2Evento(id: "d", ciudad: nil),
            r2Evento(id: "e", ciudad: "Guadalajara"),
        ]
        XCTAssertEqual(CompradorLogica.ciudadesPresentes(eventos), ["Puebla", "Ciudad de México", "Guadalajara"])
        XCTAssertTrue(CompradorLogica.ciudadesPresentes([]).isEmpty)
    }
}

// MARK: Buscar: filtros

final class CompradorRonda2BuscarTests: XCTestCase {

    // Sábado 12 dic, 12:00 en México.
    private let hoy = r2Evento(id: "hoy", inicio: "2026-12-13T02:00:00.000Z", ciudad: "Puebla", precio: 400)
    private let domingo = r2Evento(id: "dom", inicio: "2026-12-14T02:00:00.000Z", ciudad: "Ciudad de México", precio: 900)
    private let martes = r2Evento(id: "mar", inicio: "2026-12-16T03:00:00.000Z", ciudad: "Puebla", precio: 1500)
    private let finDeMes = r2Evento(id: "mes", inicio: "2026-12-28T03:00:00.000Z", ciudad: "Ciudad de México", precio: 300)
    private let enero = r2Evento(id: "ene", inicio: "2027-01-20T03:00:00.000Z", ciudad: "Guadalajara", precio: 0)
    private let pasado = r2Evento(id: "pas", inicio: "2026-12-12T05:00:00.000Z", ciudad: "Puebla", precio: 500)

    private var todos: [EventoCatalogo] { [hoy, domingo, martes, finDeMes, enero, pasado] }

    private func filtrar(_ filtros: CompradorFiltros) -> [String] {
        r2Ids(CompradorLogica.aplicarFiltros(todos, filtros, ahora: r2Ahora))
    }

    func testLasBusquedasPopularesNoEstanVaciasNiRepetidas() {
        XCTAssertFalse(BuscarLogica.populares.isEmpty)
        XCTAssertEqual(Set(BuscarLogica.populares).count, BuscarLogica.populares.count)
        XCTAssertTrue(BuscarLogica.populares.allSatisfy { (p: String) -> Bool in !BuscarLogica.consultaLimpia(p).isEmpty })
    }

    func testSinFiltrosNoQuitaNada() {
        XCTAssertEqual(filtrar(CompradorFiltros()), ["hoy", "dom", "mar", "mes", "ene", "pas"])
        XCTAssertEqual(CompradorFiltros().activos, 0)
    }

    func testFiltroDeFecha() {
        XCTAssertEqual(filtrar(CompradorFiltros(fecha: .hoy)), ["hoy"])
        XCTAssertEqual(filtrar(CompradorFiltros(fecha: .semana)), ["hoy", "dom", "mar"])
        XCTAssertEqual(filtrar(CompradorFiltros(fecha: .finDeSemana)), ["hoy", "dom"], "Viernes, sábado y domingo")
        XCTAssertEqual(filtrar(CompradorFiltros(fecha: .mes)), ["hoy", "dom", "mar", "mes"], "Este mes sin lo que ya pasó")
    }

    func testFiltroDePrecio() {
        XCTAssertEqual(filtrar(CompradorFiltros(precio: .hasta500)), ["hoy", "mes", "pas"])
        XCTAssertEqual(filtrar(CompradorFiltros(precio: .de500a1000)), ["dom", "pas"], "500 entra en los dos rangos que lo tocan")
        XCTAssertEqual(filtrar(CompradorFiltros(precio: .masDe1000)), ["mar"])
    }

    func testUnEventoSinPrecioNoPasaUnFiltroDePrecio() {
        XCTAssertFalse(filtrar(CompradorFiltros(precio: .hasta500)).contains("ene"))
        XCTAssertFalse(filtrar(CompradorFiltros(precio: .masDe1000)).contains("ene"))
        XCTAssertTrue(filtrar(CompradorFiltros()).contains("ene"), "Sin filtro de precio sí aparece")
    }

    func testFiltroDeCiudadYCombinaciones() {
        XCTAssertEqual(filtrar(CompradorFiltros(ciudad: "puebla")), ["hoy", "mar", "pas"])
        XCTAssertEqual(filtrar(CompradorFiltros(fecha: .semana, ciudad: "Puebla")), ["hoy", "mar"])
        XCTAssertEqual(filtrar(CompradorFiltros(fecha: .semana, precio: .masDe1000, ciudad: "Puebla")), ["mar"])
        XCTAssertEqual(filtrar(CompradorFiltros(fecha: .hoy, ciudad: "Guadalajara")), [])
    }

    func testCuantosFiltrosHayPuestos() {
        XCTAssertEqual(CompradorFiltros(fecha: .hoy).activos, 1)
        XCTAssertEqual(CompradorFiltros(fecha: .hoy, precio: .hasta500).activos, 2)
        XCTAssertEqual(CompradorFiltros(fecha: .mes, precio: .masDe1000, ciudad: "Puebla").activos, 3)
    }

    func testQuitarUnChipDeLaBusqueda() {
        XCTAssertEqual(CompradorLogica.quitarChip(consulta: "rock sábado 12", chip: "sábado 12"), "rock")
        XCTAssertEqual(CompradorLogica.quitarChip(consulta: "rock este sábado", chip: "Rock"), "este sábado")
        XCTAssertEqual(CompradorLogica.quitarChip(consulta: "hasta $800, rock", chip: "rock"), "hasta $800")
        XCTAssertEqual(CompradorLogica.quitarChip(consulta: "rock", chip: "jazz"), "", "Si no está tal cual, se limpia todo")
        XCTAssertEqual(CompradorLogica.quitarChip(consulta: "rock", chip: "  "), "")
        XCTAssertEqual(CompradorLogica.quitarChip(consulta: "stand-up Puebla", chip: "Puebla"), "stand-up")
    }

    func testBusquedasRecientesSinRepetirYConTope() {
        XCTAssertEqual(CompradorLogica.recientesCon(["rock", "jazz"], nueva: "teatro"), ["teatro", "rock", "jazz"])
        XCTAssertEqual(CompradorLogica.recientesCon(["rock", "jazz"], nueva: "  ROCK "), ["ROCK", "jazz"], "La repetida sube sin duplicarse")
        XCTAssertEqual(CompradorLogica.recientesCon(["rock"], nueva: "   "), ["rock"])
        let seis = ["a", "b", "c", "d", "e", "f"]
        XCTAssertEqual(CompradorLogica.recientesCon(seis, nueva: "z"), ["z", "a", "b", "c", "d"])
        XCTAssertEqual(CompradorLogica.recientesCon(seis, nueva: "z", maximo: 2), ["z", "a"])
    }

    func testRecientesSeGuardanEnElTelefono() {
        let nombre = "comprador.pruebas." + UUID().uuidString
        guard let defaults = UserDefaults(suiteName: nombre) else {
            XCTFail("No se pudo abrir un almacén de prueba")
            return
        }
        defer { defaults.removePersistentDomain(forName: nombre) }
        XCTAssertTrue(CompradorRecientes.leer(defaults).isEmpty)
        CompradorRecientes.guardar("rock", defaults)
        CompradorRecientes.guardar("teatro", defaults)
        CompradorRecientes.guardar("Rock", defaults)
        XCTAssertEqual(CompradorRecientes.leer(defaults), ["Rock", "teatro"])
        CompradorRecientes.borrar(defaults)
        XCTAssertTrue(CompradorRecientes.leer(defaults).isEmpty)
    }

    func testEtiquetasDeLosFiltros() {
        XCTAssertEqual(CompradorFiltroFecha.finDeSemana.etiqueta, "Este fin de semana")
        XCTAssertEqual(CompradorFiltroPrecio.de500a1000.etiqueta, "De $500 a $1,000")
        XCTAssertEqual(CompradorFiltroFecha.allCases.count, 5)
        XCTAssertEqual(CompradorFiltroPrecio.allCases.count, 4)
    }
}

// MARK: Boletos agrupados por evento

final class CompradorRonda2BoletosTests: XCTestCase {

    /// Dos carteras del mismo evento (la de la cuenta y la de una orden) con un boleto repetido, un evento de hoy
    /// con un boleto usado y un evento ya pasado.
    private func carteras() throws -> [Wallet] {
        let rock = try r2EventoWallet(id: "ev_rock", inicio: "2026-12-20T02:00:00.000Z")
        let hoy = try r2EventoWallet(id: "ev_hoy", inicio: "2026-12-13T02:00:00.000Z")
        let viejo = try r2EventoWallet(id: "ev_viejo", inicio: "2026-12-01T02:00:00.000Z")
        let t1 = try r2Boleto(id: "t1", codigo: "BLT-D899F81A")
        let t2 = try r2Boleto(id: "t2", codigo: "BLT-77AB12CD")
        let t3 = try r2Boleto(id: "t3", codigo: "BLT-5E6F7A8B")
        let h1 = try r2Boleto(id: "h1", codigo: "BLT-AAAA0001")
        let h2 = try r2Boleto(id: "h2", codigo: "BLT-AAAA0002", estado: "USED")
        let v1 = try r2Boleto(id: "v1", codigo: "BLT-BBBB0001")
        return [
            r2Cartera("mine:ev_rock", evento: rock, boletos: [t1, t2]),
            r2Cartera("mine:ev_viejo", evento: viejo, boletos: [v1]),
            r2Cartera("BLT-ORDEN", evento: rock, boletos: [t2, t3]),
            r2Cartera("mine:ev_hoy", evento: hoy, boletos: [h1, h2]),
        ]
    }

    func testUnGrupoPorEventoYSinBoletosRepetidos() throws {
        let grupos = CompradorLogica.agruparBoletos(try carteras(), ahora: r2Ahora)
        XCTAssertEqual(grupos.count, 3)
        let rock = grupos.first(where: { (g: CompradorGrupoBoletos) -> Bool in g.evento.id == "ev_rock" })
        XCTAssertEqual(rock?.boletos.map { $0.boleto.id }, ["t1", "t2", "t3"], "t2 venía en las dos carteras y sale una vez")
        let todos: [String] = grupos.flatMap { (g: CompradorGrupoBoletos) -> [String] in
            g.boletos.map { (b: CompradorBoletoDeEvento) -> String in b.boleto.id }
        }
        XCTAssertEqual(todos.count, Set(todos).count)
    }

    func testProximosPorFechaYPasadosAlFinal() throws {
        let grupos = CompradorLogica.agruparBoletos(try carteras(), ahora: r2Ahora)
        XCTAssertEqual(grupos.map { $0.evento.id }, ["ev_hoy", "ev_rock", "ev_viejo"])
        XCTAssertEqual(grupos.map { $0.pasado }, [false, false, true])
    }

    func testPasadosDelMasRecienteAlMasViejo() throws {
        let a = try r2EventoWallet(id: "a", inicio: "2026-11-01T02:00:00.000Z")
        let b = try r2EventoWallet(id: "b", inicio: "2026-11-20T02:00:00.000Z")
        let sinFecha = try r2EventoWallet(id: "c", inicio: nil)
        let carteras: [Wallet] = [
            r2Cartera("mine:a", evento: a, boletos: [try r2Boleto(id: "ta", codigo: "BLT-0001AAAA")]),
            r2Cartera("mine:c", evento: sinFecha, boletos: [try r2Boleto(id: "tc", codigo: "BLT-0002AAAA")]),
            r2Cartera("mine:b", evento: b, boletos: [try r2Boleto(id: "tb", codigo: "BLT-0003AAAA")]),
        ]
        let grupos = CompradorLogica.agruparBoletos(carteras, ahora: r2Ahora)
        XCTAssertEqual(grupos.map { $0.evento.id }, ["c", "b", "a"], "Sin fecha va primero entre los próximos; luego b y a")
        XCTAssertEqual(grupos.map { $0.pasado }, [false, true, true])
    }

    func testTuBoletoDeHoySoloTrae_LosVigentesDeEventosDeHoy() throws {
        let deHoy = CompradorLogica.boletosDeHoy(try carteras(), ahora: r2Ahora)
        XCTAssertEqual(deHoy.map { $0.boleto.id }, ["h1"], "El usado y los de otros días no cuentan")
        XCTAssertEqual(deHoy.first?.cartera.event.id, "ev_hoy")
        XCTAssertTrue(CompradorLogica.boletosDeHoy([], ahora: r2Ahora).isEmpty)
    }

    func testTuBoletoDeHoyCambiaDeDiaALaMedianocheDeMexico() throws {
        // 13 dic 03:00 en México (09:00 UTC): el evento de «hoy» de la muestra ya fue ayer.
        let manana: Date = Formato.fecha("2026-12-13T09:00:00.000Z") ?? r2Ahora
        XCTAssertTrue(CompradorLogica.boletosDeHoy(try carteras(), ahora: manana).isEmpty)
    }

    func testBoletosProximosParaLaInsigniaDeLaBarra() throws {
        // t1, t2, t3 (rock) y h1 (hoy): el usado y el del evento pasado no cuentan; t2 no se cuenta dos veces.
        XCTAssertEqual(CompradorLogica.boletosProximos(try carteras(), ahora: r2Ahora), 4)
        XCTAssertEqual(CompradorLogica.boletosProximos([], ahora: r2Ahora), 0)
    }

    func testNumeroCortoDeCadaBoleto() {
        XCTAssertEqual(CompradorLogica.numerosDeBoleto(["BLT-D899F81A", "BLT-77AB12CD"]), ["#D899", "#77AB"])
        XCTAssertEqual(
            CompradorLogica.numerosDeBoleto(["BLT-D899F81A", "BLT-D899AA11"]),
            ["#D899F8", "#D899AA"],
            "Si dos se parecen, el número crece hasta distinguirlos"
        )
        XCTAssertEqual(CompradorLogica.numerosDeBoleto(["BLT-d899f81a"]), ["#D899"])
        XCTAssertEqual(CompradorLogica.numerosDeBoleto(["SINGUION"]), ["#SING"])
        XCTAssertTrue(CompradorLogica.numerosDeBoleto([]).isEmpty)
    }

    func testCifrasDelPerfil() throws {
        let ventas: [ReventaMiVenta] = [
            try r2Decodificar(ReventaMiVenta.self, #"{"id":"v1","status":"ACTIVE","askingPrice":"500.00"}"#),
            try r2Decodificar(ReventaMiVenta.self, #"{"id":"v2","status":"SOLD","askingPrice":"900.00"}"#),
            try r2Decodificar(ReventaMiVenta.self, #"{"id":"v3","status":"ACTIVE","askingPrice":"300.00"}"#),
        ]
        let cifras = CompradorLogica.cifrasPerfil(carteras: try carteras(), ventas: ventas, ahora: r2Ahora)
        XCTAssertEqual(cifras.map { $0.etiqueta }, ["Próximos", "Pasados", "En reventa"])
        XCTAssertEqual(cifras.map { $0.valor }, ["4", "1", "2"])
        let vacias = CompradorLogica.cifrasPerfil(carteras: [], ventas: [], ahora: r2Ahora)
        XCTAssertEqual(vacias.map { $0.valor }, ["0", "0", "0"])
        let sinSaberVentas = CompradorLogica.cifrasPerfil(carteras: [], ventas: nil, ahora: r2Ahora)
        XCTAssertEqual(sinSaberVentas.map { $0.valor }, ["0", "0", "–"], "Mientras no se sepa, «En reventa» no inventa un cero")
    }
}
