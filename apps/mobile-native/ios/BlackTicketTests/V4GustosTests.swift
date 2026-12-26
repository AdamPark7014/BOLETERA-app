import XCTest

@testable import BlackTicket

/// Los gustos y «Para ti»: mismas reglas y mismos casos que `V4GustosLogicaTest` de Android.
final class V4GustosTests: XCTestCase {
    private let ahora: Date = Formato.fecha("2026-12-22T12:00:00.000Z") ?? Date()

    private func evento(
        _ id: String, _ genero: String? = nil, categoria: String? = "MUSIC", dia: String = "2027-02-10", agotado: Bool = false, conFoto: Bool = true
    ) -> EventoCatalogo {
        let zona = Oferta(
            id: "of_" + id, name: "General", zone: nil, basePrice: 500, allInPrice: 500, remainingQuantity: nil,
            isAvailable: !agotado, minAge: nil, buyerTypePrices: [])
        return EventoCatalogo(
            id: id, slug: id, title: "Evento " + id, startsAt: dia + "T20:00:00.000Z",
            venueName: nil, city: "Puebla", image: conFoto ? "https://x.mx/\(id).jpg" : nil, minPriceAllIn: 500, currency: "MXN",
            offers: [zona], venueAddress: nil, ageSummary: nil, eventMinAge: nil, supportWhatsapp: nil,
            boxOfficeHours: nil, artists: [], buyerTypes: [], category: categoria, genre: genero,
            salesStartAt: nil, allowResale: true)
    }

    private func gustos(mas: [String] = [], menos: [String] = [], apagadas: Set<V4FuenteDeGusto> = []) -> V4Gustos {
        var g = V4Gustos()
        g.mas = mas
        g.menos = menos
        g.apagadas = apagadas
        return g
    }

    private func ids(_ r: [V4ParaTi]) -> [String] { r.map { (x: V4ParaTi) -> String in x.evento.id } }

    func testElGustoEsElGeneroYSiNoHayLaCategoria() {
        XCTAssertEqual(V4GustosLogica.gustoDe(evento("a", " jazz ")), "Jazz")
        XCTAssertEqual(V4GustosLogica.gustoDe(evento("a")), "Música")
        XCTAssertNil(V4GustosLogica.gustoDe(evento("a", categoria: "OTHER")))
        XCTAssertEqual(V4GustosLogica.clave("Electrónica"), V4GustosLogica.clave("ELECTRONICA "))
    }

    func testSinSenalesNoSeRecomiendaNada() {
        let r = V4GustosLogica.paraTi([evento("a", "Jazz"), evento("b", "Rock")], gustos: V4Gustos(), senales: V4SenalesDeGusto(), ahora: ahora)
        XCTAssertTrue(r.isEmpty)
    }

    func testLoQueDijoPesaMasQueLoQueHizoYCadaUnoDiceSuMotivo() {
        let lista = [evento("g", "Rock"), evento("m", "Jazz"), evento("s", "Ballet"), evento("c", "Comedia"), evento("x", "Danza")]
        let s = V4SenalesDeGusto(
            compras: [V4Antecedente(eventoId: "c0", titulo: "Noche de Risa", gusto: "Comedia")],
            guardados: [V4Antecedente(eventoId: "g0", titulo: "Trueno Rojo", gusto: "Rock")],
            deSeguidos: ["s": "Sigues a Teatro Central"])
        let r = V4GustosLogica.paraTi(lista, gustos: gustos(mas: ["jazz"]), senales: s, ahora: ahora)
        XCTAssertEqual(ids(r), ["s", "m", "c", "g"])
        XCTAssertEqual(
            r.map { (x: V4ParaTi) -> String in x.porque },
            ["Sigues a Teatro Central", "Te gusta: Jazz", "Compraste Noche de Risa", "Guardaste Trueno Rojo"])
    }

    func testMenosMandaYNoSalenAgotadosPasadosNiLosSuyos() {
        let lista = [
            evento("a", "Jazz"), evento("b", "Jazz"), evento("agotado", "Jazz", agotado: true), evento("pasado", "Jazz", dia: "2026-01-10"),
            evento("mio", "Jazz"), evento("lucha", "Lucha libre"),
        ]
        let s = V4SenalesDeGusto(
            guardados: [V4Antecedente(eventoId: "mio", titulo: "Mío", gusto: "Jazz")], deSeguidos: ["lucha": "Sigues a X"])
        let r = V4GustosLogica.paraTi(lista, gustos: gustos(mas: ["Jazz"], menos: ["lucha LIBRE"]), senales: s, ahora: ahora)
        XCTAssertEqual(ids(r), ["a", "b"])
    }

    func testApagarUnaFuenteOTodoSeRespeta() {
        let lista = [evento("a", "Jazz"), evento("b", "Jazz")]
        let s = V4SenalesDeGusto(compras: [V4Antecedente(eventoId: "c0", titulo: "X", gusto: "Jazz")])
        XCTAssertEqual(V4GustosLogica.paraTi(lista, gustos: V4Gustos(), senales: s, ahora: ahora).count, 2)
        XCTAssertTrue(V4GustosLogica.paraTi(lista, gustos: gustos(apagadas: [.compras]), senales: s, ahora: ahora).isEmpty)
        var apagado = gustos(mas: ["Jazz"])
        apagado.encendidas = false
        XCTAssertTrue(V4GustosLogica.paraTi(lista, gustos: apagado, senales: s, ahora: ahora).isEmpty)
    }

    func testLaFilaNoSaleTodaDelMismoGusto() {
        let jazz = (1...6).map { (n: Int) -> EventoCatalogo in evento("j\(n)", "Jazz") }
        let r = V4GustosLogica.paraTi(
            jazz + [evento("r", "Rock", dia: "2027-05-01")], gustos: gustos(mas: ["Jazz", "Rock"]), senales: V4SenalesDeGusto(), ahora: ahora)
        XCTAssertEqual(ids(r), ["j1", "j2", "j3", "r"])
    }

    func testUnaFichaNoBastaDosSiYLoViejoSeOlvida() {
        let lista = [evento("a", "Jazz"), evento("b", "Jazz")]
        let una = V4GustosLogica.conVisto(V4Gustos(), evento("v1", "Jazz"), ahora: ahora)
        XCTAssertTrue(V4GustosLogica.paraTi(lista, gustos: una, senales: V4SenalesDeGusto(), ahora: ahora).isEmpty)
        XCTAssertEqual(V4GustosLogica.conVisto(una, evento("v1", "Jazz"), ahora: ahora.addingTimeInterval(1)).vistos.count, 1)
        let dos = V4GustosLogica.conVisto(una, evento("v2", "Jazz"), ahora: ahora)
        XCTAssertEqual(V4GustosLogica.paraTi(lista, gustos: dos, senales: V4SenalesDeGusto(), ahora: ahora).count, 2)
        XCTAssertTrue(V4GustosLogica.vigentes(dos, ahora: ahora.addingTimeInterval(100 * 24 * 60 * 60)).isEmpty)
        XCTAssertTrue(V4GustosLogica.conVisto(gustos(apagadas: [.vistos]), evento("v1", "Jazz"), ahora: ahora).vistos.isEmpty)
    }

    func testElGustoDeUnaCompraSaleDeLaCarteleraODeLaFichaVista() {
        var g = V4Gustos()
        g.vistos = [V4Visto(eventoId: "viejo", gusto: "Ballet", cuando: ahora)]
        let r = V4GustosLogica.antecedentes(
            [(id: "a", titulo: "A"), (id: "viejo", titulo: "V"), (id: "a", titulo: "A"), (id: "nadie", titulo: "N")],
            cartelera: [evento("a", "Jazz")], gustos: g)
        XCTAssertEqual(r.map { (x: V4Antecedente) -> String? in x.gusto }, ["Jazz", "Ballet", nil])
    }

    func testMasYMenosNoSeContradicen() {
        let g = V4GustosLogica.conMenos(V4GustosLogica.conMas(V4Gustos(), "Jazz"), "jazz")
        XCTAssertTrue(g.mas.isEmpty)
        XCTAssertEqual(g.menos, ["jazz"])
    }

    func testSoloPreguntaUnaVezYRespetaLoDemas() {
        let cartelera = [evento("a", "Jazz"), evento("b", "Rock"), evento("c", "Ballet")]
        XCTAssertTrue(V4GustosLogica.tocaPreguntar(V4Gustos(), cartelera))
        XCTAssertFalse(V4GustosLogica.tocaPreguntar(V4Gustos(), Array(cartelera.prefix(2))))
        let g = V4GustosLogica.conElegidos(gustos(mas: ["Danza", "Rock"]), ofrecidos: ["Jazz", "Rock"], elegidos: ["Jazz"])
        XCTAssertEqual(g.mas, ["Danza", "Jazz"])
        XCTAssertFalse(V4GustosLogica.tocaPreguntar(g, cartelera))
    }

    func testCadaGustoTraeFotoYLosQueNoTienenNoSeOfrecen() {
        let cartelera = [evento("a", "Jazz"), evento("b", "Rock"), evento("c", "Rock"), evento("d", "Ballet", conFoto: false)]
        XCTAssertEqual(V4GustosLogica.gustosDeLaCartelera(cartelera).map { (g: V4GustoConFoto) -> String in g.nombre }, ["Rock", "Jazz"])
    }

    func testSeGuardaYSeLeeIgualYUnosDatosRotosNoTiranNada() {
        var g = gustos(mas: ["Jazz"], menos: ["Rock"], apagadas: [.vistos])
        g.encendidas = false
        g.preguntado = true
        g.vistos = [V4Visto(eventoId: "a", gusto: "Jazz", cuando: ahora)]
        XCTAssertEqual(V4GustosLogica.deDatos(V4GustosLogica.aDatos(g)), g)
        XCTAssertEqual(V4GustosLogica.deDatos(Data("{roto".utf8)), V4Gustos())
        XCTAssertEqual(V4GustosLogica.deDatos(nil), V4Gustos())
    }

    @MainActor
    func testCadaCuentaTieneLosSuyosYBorrarConservaLosInterruptores() throws {
        let caja = "pruebas.gustos"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: caja))
        defaults.removePersistentDomain(forName: caja)
        defer { defaults.removePersistentDomain(forName: caja) }
        let m = GustosModelo(defaults: defaults)
        m.abrir(usuarioId: "u1")
        m.cambiar { (g: V4Gustos) -> V4Gustos in V4GustosLogica.conMas(g, "Jazz") }
        m.cambiar { (g: V4Gustos) -> V4Gustos in
            var r: V4Gustos = g
            r.apagadas = [.compras]
            return r
        }
        m.abrir(usuarioId: "u2")
        XCTAssertEqual(m.gustos, V4Gustos())
        m.abrir(usuarioId: "u1")
        XCTAssertEqual(m.gustos?.mas, ["Jazz"])
        m.borrar()
        XCTAssertEqual(m.gustos?.mas, [])
        XCTAssertEqual(m.gustos?.apagadas, [.compras])
        XCTAssertEqual(m.gustos?.preguntado, true)
        // Eliminar la cuenta se lleva los gustos: `LimpiezaLocal` borra lo que empieza con «comprador.».
        XCTAssertNotNil(defaults.data(forKey: "comprador.gustos.u1"))
    }
}
