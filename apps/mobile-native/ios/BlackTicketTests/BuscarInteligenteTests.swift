import XCTest
@testable import BlackTicket

// Buscador inteligente de Buscar: armar la petición, leer la respuesta, los chips que se quitan y la caída a la
// búsqueda normal. La red va contra el `ProtocoloFalso` de SesionTests: ninguna prueba toca el servidor.

/// Cuenta cuántas veces se llamó a un cierre (los cierres de `BuscarFlujo` son `@Sendable`).
private final class ContadorLlamadas: @unchecked Sendable {
    private let cerrojo = NSLock()
    private var cuenta = 0
    func sumar() {
        cerrojo.lock()
        cuenta += 1
        cerrojo.unlock()
    }
    var valor: Int {
        cerrojo.lock()
        defer { cerrojo.unlock() }
        return cuenta
    }
}

private func evento(
    _ id: String, precio: Double = 650, disponible: Bool = true, categoria: String? = "MUSIC", ciudad: String? = "Ciudad de México"
) -> EventoCatalogo {
    let zona = Oferta(
        id: "of_" + id, name: "General", zone: nil, basePrice: precio, allInPrice: precio, remainingQuantity: nil,
        isAvailable: disponible, minAge: nil, buyerTypePrices: []
    )
    return EventoCatalogo(
        id: id, slug: "slug-" + id, title: "Evento " + id, startsAt: "2027-02-20T03:00:00.000Z",
        venueName: "Foro Sol", city: ciudad, image: nil, minPriceAllIn: precio, currency: "MXN", offers: [zona],
        venueAddress: nil, ageSummary: nil, eventMinAge: nil, supportWhatsapp: nil, boxOfficeHours: nil, artists: [],
        buyerTypes: [], category: categoria, genre: nil, salesStartAt: nil, allowResale: true
    )
}

/// Lo que responde `POST smart-search` para «rock este fin en CDMX menos de 800» (forma de `SmartSearchResponse`).
private let respuestaRock = """
{
  "understood": "Rock · este fin · CDMX · hasta $800",
  "chips": ["Rock", "este fin", "CDMX", "hasta $800"],
  "filters": {"text": "", "city": "CDMX", "genre": "Rock", "dateFrom": "2027-02-19T06:00:00.000Z",
              "dateTo": "2027-02-22T05:59:59.000Z", "maxPrice": 800},
  "source": "deterministic",
  "results": [
    {"id": "ev1", "slug": "rock-en-el-foro", "title": "Rock en el Foro", "startsAt": "2027-02-20T03:00:00.000Z",
     "category": "MUSIC", "genre": "Rock", "image": null, "minPrice": 500, "score": 9, "available": true,
     "venue": {"name": "Foro Sol", "city": "Ciudad de México"}},
    {"id": "ev2", "slug": "noche-de-metal", "title": "Noche de metal", "startsAt": "2027-02-21T03:00:00.000Z",
     "category": "MUSIC", "genre": "Metal", "image": null, "minPrice": 300, "score": 7, "available": false,
     "venue": {"name": "Pepsi Center", "city": "Ciudad de México"}}
  ],
  "alternatives": [],
  "usage": {"inputTokens": 0}
}
"""

private let respuestaSinNada = """
{"understood": "", "chips": [], "filters": {"text": "xyz"}, "source": "deterministic", "results": [], "alternatives": []}
"""

private func entendida(chips: [String] = [], resultados: [EventoCatalogo] = []) -> BusquedaEntendida {
    BusquedaEntendida(
        consulta: "x", entendido: "", chips: chips.map { (t: String) -> ChipBusqueda in ChipBusqueda(texto: t, tipo: .otro) },
        filtros: FiltrosEntendidos(), fuente: "deterministic", resultados: resultados, alternativas: []
    )
}

// MARK: Pura

@MainActor
final class BuscarInteligenteLogicaTests: XCTestCase {

    func testLaFrasePierdeEspaciosDeMasYSeCorta() {
        XCTAssertEqual(BuscarInteligenteLogica.frasePermitida("  rock   este\nfin  "), "rock este fin")
        XCTAssertNil(BuscarInteligenteLogica.frasePermitida(" a "), "Con una letra el servidor responde vacío: no se manda")
        XCTAssertNil(BuscarInteligenteLogica.frasePermitida("   "))
        let larga: String = String(repeating: "a", count: 500)
        XCTAssertEqual(BuscarInteligenteLogica.frasePermitida(larga)?.count, BuscarInteligenteLogica.letrasMaximas)
    }

    func testElCuerpoLlevaLaFraseYLaSesionSoloSiHay() {
        let con: [String: Any] = BuscarInteligenteLogica.cuerpo(frase: "rock", sesionId: "ios-1")
        XCTAssertEqual(con["q"] as? String, "rock")
        XCTAssertEqual(con["sessionId"] as? String, "ios-1")
        let sin: [String: Any] = BuscarInteligenteLogica.cuerpo(frase: "rock", sesionId: nil)
        XCTAssertNil(sin["sessionId"])
        let vacia: [String: Any] = BuscarInteligenteLogica.cuerpo(frase: "rock", sesionId: "")
        XCTAssertNil(vacia["sessionId"])
        XCTAssertEqual(Set(sin.keys), ["q"], "Nada de datos personales en el cuerpo")
    }

    func testLaSesionAnonimaSeCreaUnaVezYSeConserva() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "buscar-inteligente-pruebas"))
        defaults.removePersistentDomain(forName: "buscar-inteligente-pruebas")
        let primera: String = BuscarInteligenteLogica.sesionId(defaults)
        XCTAssertTrue(primera.hasPrefix("ios-"))
        XCTAssertEqual(BuscarInteligenteLogica.sesionId(defaults), primera)
        defaults.removePersistentDomain(forName: "buscar-inteligente-pruebas")
        XCTAssertNotEqual(BuscarInteligenteLogica.sesionId(defaults), primera)
    }

    // MARK: Leer la respuesta

    func testLaRespuestaDelServidorSeConvierteEnChipsYEventos() throws {
        let catalogo: [String: EventoCatalogo] = ["ev1": evento("ev1", precio: 650)]
        let busqueda = try BuscarInteligenteLogica.interpretar(
            Data(respuestaRock.utf8), consulta: "rock este fin en CDMX menos de 800", catalogo: catalogo
        )
        XCTAssertEqual(busqueda.chips.map { (c: ChipBusqueda) -> String in c.texto }, ["Rock", "este fin", "CDMX", "hasta $800"])
        XCTAssertEqual(
            busqueda.chips.map { (c: ChipBusqueda) -> TipoChipBusqueda in c.tipo },
            [.genero, .fecha, .ciudad, .precio]
        )
        XCTAssertEqual(busqueda.fuente, "deterministic")
        XCTAssertEqual(busqueda.filtros.precioMaximo, 800)
        XCTAssertEqual(busqueda.filtros.ciudad, "CDMX")
        XCTAssertEqual(busqueda.resultados.map { (e: EventoCatalogo) -> String in e.id }, ["ev1", "ev2"])
        XCTAssertTrue(busqueda.hayResultados)
    }

    func testUnResultadoQueLaCarteleraYaTieneUsaSuPrecioFinal() throws {
        let catalogo: [String: EventoCatalogo] = ["ev1": evento("ev1", precio: 650)]
        let busqueda = try BuscarInteligenteLogica.interpretar(Data(respuestaRock.utf8), consulta: "rock", catalogo: catalogo)
        let primero: EventoCatalogo = busqueda.resultados[0]
        XCTAssertEqual(primero.minPriceAllIn, 650, "El precio final sale de la cartelera, no del minPrice sin cargos")
        XCTAssertEqual(CarteleraLogica.desdeTexto(primero), "desde " + Formato.precio(650))
    }

    func testUnResultadoQueLaCarteleraNoTieneNoInventaUnPrecio() throws {
        let busqueda = try BuscarInteligenteLogica.interpretar(Data(respuestaRock.utf8), consulta: "rock")
        let disponible: EventoCatalogo = busqueda.resultados[0]
        XCTAssertEqual(disponible.title, "Rock en el Foro")
        XCTAssertEqual(disponible.venueName, "Foro Sol")
        XCTAssertEqual(disponible.city, "Ciudad de México")
        XCTAssertEqual(disponible.minPriceAllIn, 0)
        XCTAssertNil(CarteleraLogica.desdeTexto(disponible), "El minPrice del API no lleva cargos: no se enseña como «desde»")
        XCTAssertFalse(CarteleraLogica.estaAgotado(disponible), "Hay boletos: no debe decir «Agotado»")
        let agotado: EventoCatalogo = busqueda.resultados[1]
        XCTAssertTrue(CarteleraLogica.estaAgotado(agotado), "available=false sí es «Agotado»")
    }

    func testLosChipsRepetidosSeJuntanAunqueCambienAcentosOMayusculas() throws {
        let json = """
        {"understood":"","chips":["Querétaro","queretaro"," ","Rock","rock"],"filters":{},"source":"deterministic",
         "results":[],"alternatives":[]}
        """
        let busqueda = try BuscarInteligenteLogica.interpretar(Data(json.utf8), consulta: "x")
        XCTAssertEqual(busqueda.chips.map { (c: ChipBusqueda) -> String in c.texto }, ["Querétaro", "Rock"])
    }

    func testUnaRespuestaQueFaltaLaLeeSinRomperse() throws {
        let busqueda = try BuscarInteligenteLogica.interpretar(Data("{}".utf8), consulta: "x")
        XCTAssertTrue(busqueda.chips.isEmpty)
        XCTAssertTrue(busqueda.resultados.isEmpty)
        XCTAssertFalse(busqueda.hayResultados)
    }

    func testUnResultadoSinIdOTituloSeSaltaSinTumbarLaLista() throws {
        let json = """
        {"understood":"","chips":[],"filters":{},"source":"model","results":[
          {"slug":"sin-id","title":"Sin id"},
          {"id":"ok","slug":"ok","title":"Sí sirve","minPrice":100,"available":true}
        ],"alternatives":[]}
        """
        let busqueda = try BuscarInteligenteLogica.interpretar(Data(json.utf8), consulta: "x")
        XCTAssertEqual(busqueda.resultados.map { (e: EventoCatalogo) -> String in e.id }, ["ok"])
    }

    func testUnaRespuestaQueNoEsJsonLanzaUnErrorEntendible() {
        XCTAssertThrowsError(try BuscarInteligenteLogica.interpretar(Data("<html>502</html>".utf8), consulta: "x")) { (error: Error) in
            let api = error as? ApiError
            XCTAssertEqual(api?.codigo, 502)
            XCTAssertEqual(api?.razon, "RESPUESTA_INVALIDA")
            XCTAssertFalse((api?.mensaje ?? "").lowercased().contains("json"))
        }
    }

    // MARK: Tipos de chip

    func testCadaChipLlevaElIconoDeLoQueEs() {
        let sinFiltros = FiltrosEntendidos()
        let casos: [(String, TipoChipBusqueda)] = [
            ("hasta $800", .precio), ("barato", .precio), ("6 personas", .grupo), ("CDMX", .ciudad),
            ("Querétaro", .ciudad), ("este fin", .fecha), ("mañana", .fecha), ("sábado 20", .fecha),
            ("diciembre", .fecha), ("próxima semana", .fecha), ("accesible", .preferencia), ("niños", .preferencia),
            ("cerca del escenario", .preferencia), ("Rock", .genero), ("Conciertos", .genero), ("algo raro", .otro),
        ]
        for (texto, tipo) in casos {
            XCTAssertEqual(BuscarInteligenteLogica.tipoDeChip(texto, filtros: sinFiltros), tipo, texto)
        }
        let conCiudad = FiltrosEntendidos(ciudad: "Oaxaca")
        XCTAssertEqual(BuscarInteligenteLogica.tipoDeChip("Oaxaca", filtros: conCiudad), .ciudad)
        let iconos: Set<String> = Set([TipoChipBusqueda.fecha, .precio, .ciudad, .genero, .grupo, .preferencia, .otro].map {
            (t: TipoChipBusqueda) -> String in ChipBusqueda(texto: "x", tipo: t).icono
        })
        XCTAssertEqual(iconos.count, 7, "Cada tipo de chip tiene su propio ícono")
    }

    func testElChipDiceAVoiceOverQueEsUnFiltroQueSeQuita() {
        let chip = ChipBusqueda(texto: "Rock", tipo: .genero)
        XCTAssertEqual(chip.etiquetaAccesible, "Filtro: Rock")
        XCTAssertTrue(chip.pistaAccesible.contains("quitarlo"))
    }

    // MARK: Quitar un chip

    func testQuitarUnChipBuscaDeNuevoConLosQueQuedan() throws {
        let busqueda = try BuscarInteligenteLogica.interpretar(Data(respuestaRock.utf8), consulta: "x")
        let ciudad: ChipBusqueda = busqueda.chips[2]
        XCTAssertEqual(BuscarInteligenteLogica.fraseSinChip(ciudad, en: busqueda), "Rock este fin hasta $800")
        let precio: ChipBusqueda = busqueda.chips[3]
        XCTAssertEqual(BuscarInteligenteLogica.fraseSinChip(precio, en: busqueda), "Rock este fin CDMX")
    }

    func testQuitarElUnicoChipDejaLaFraseVaciaYSeVuelveAlReposo() throws {
        let json = """
        {"understood":"","chips":["Rock"],"filters":{"genre":"Rock"},"source":"deterministic","results":[],"alternatives":[]}
        """
        let busqueda = try BuscarInteligenteLogica.interpretar(Data(json.utf8), consulta: "rock")
        XCTAssertEqual(BuscarInteligenteLogica.fraseSinChip(busqueda.chips[0], en: busqueda), "")
    }

    func testElDiaDelCalendarioPierdeSuNumeroAlArmarLaFrase() throws {
        let json = """
        {"understood":"","chips":["sábado 20","Rock"],"filters":{"genre":"Rock"},"source":"deterministic",
         "results":[],"alternatives":[]}
        """
        let busqueda = try BuscarInteligenteLogica.interpretar(Data(json.utf8), consulta: "rock el sábado 20")
        XCTAssertEqual(busqueda.chips[0].tipo, .fecha)
        // Quitar «Rock» deja «sábado»: con «sábado 20» el servidor buscaría «20» en los títulos.
        XCTAssertEqual(BuscarInteligenteLogica.fraseSinChip(busqueda.chips[1], en: busqueda), "sábado")
    }

    func testElTextoLibreDelServidorSeConservaYNoSeRepiteSiYaEsUnChip() throws {
        let conTexto = """
        {"understood":"","chips":["Rock","CDMX"],"filters":{"text":"Foro Sol","genre":"Rock","city":"CDMX"},
         "source":"hybrid","results":[],"alternatives":[]}
        """
        let a = try BuscarInteligenteLogica.interpretar(Data(conTexto.utf8), consulta: "rock foro sol en cdmx")
        XCTAssertEqual(BuscarInteligenteLogica.fraseSinChip(a.chips[1], en: a), "Rock Foro Sol")

        let repetido = """
        {"understood":"","chips":["Deportes","clásico"],"filters":{"text":"clásico","category":"Deportes"},
         "source":"deterministic","results":[],"alternatives":[]}
        """
        let b = try BuscarInteligenteLogica.interpretar(Data(repetido.utf8), consulta: "clásico")
        XCTAssertEqual(BuscarInteligenteLogica.fraseSinChip(b.chips[0], en: b), "clásico", "No se manda «clásico clásico»")
        XCTAssertEqual(BuscarInteligenteLogica.fraseSinChip(b.chips[1], en: b), "Deportes", "El texto del chip quitado no vuelve")
    }

    func testElAnuncioDeVoiceOverDiceQueEntendioYCuantosHay() {
        let chips: [ChipBusqueda] = [ChipBusqueda(texto: "Rock", tipo: .genero), ChipBusqueda(texto: "este fin", tipo: .fecha)]
        XCTAssertEqual(BuscarInteligenteLogica.anuncio(chips: chips, cantidad: 3), "Entendí Rock, este fin. 3 resultados")
        XCTAssertEqual(BuscarInteligenteLogica.anuncio(chips: [], cantidad: 1), "1 resultado")
        XCTAssertEqual(BuscarInteligenteLogica.anuncio(chips: [], cantidad: 0), "Sin resultados")
    }

    func testLaFilaDeBuscarMuestraLoEscritoSinEspacios() {
        XCTAssertEqual(BuscarInteligenteLogica.textoDeBuscar("  rock  "), "Buscar «rock»")
    }
}

// MARK: Sugerencias

@MainActor
final class BuscarSugerenciasTests: XCTestCase {

    private let json = """
    {
      "events": [{"type": "event", "id": "e1", "slug": "rock-en-el-foro", "title": "Rock en el Foro",
                  "startsAt": "2027-02-20T03:00:00.000Z", "subtitle": "Foro Sol · Ciudad de México"}],
      "venues": [{"type": "venue", "id": "v1", "slug": "foro-sol", "title": "Foro Sol", "subtitle": "Ciudad de México"}],
      "cities": [{"type": "city", "title": "Ciudad de México"}],
      "artists": [{"type": "artist", "name": "Los Rockeros", "slug": "los-rockeros", "image": null, "genre": "rock",
                   "href": "/artistas/los-rockeros"}]
    }
    """

    func testLasSugerenciasTraenArtistasEventosRecintosYCiudades() throws {
        let s = try JSONDecoder().decode(SugerenciasBusqueda.self, from: Data(json.utf8))
        XCTAssertEqual(s.artistas.map { (a: SugerenciaArtista) -> String in a.name }, ["Los Rockeros"])
        XCTAssertEqual(s.artistas.first?.slug, "los-rockeros")
        XCTAssertEqual(s.artistas.first?.genre, "rock")
        XCTAssertEqual(s.eventos.first?.slug, "rock-en-el-foro")
        XCTAssertEqual(s.recintos.first?.title, "Foro Sol")
        XCTAssertEqual(s.ciudades.first?.title, "Ciudad de México")
        XCTAssertFalse(s.estaVacia)
    }

    func testUnaRespuestaVaciaOIncompletaEsVacia() throws {
        XCTAssertTrue(try JSONDecoder().decode(SugerenciasBusqueda.self, from: Data("{}".utf8)).estaVacia)
        let sinSlug = #"{"artists":[{"name":"Sin slug"}],"events":[],"venues":[],"cities":[]}"#
        let s = try JSONDecoder().decode(SugerenciasBusqueda.self, from: Data(sinSlug.utf8))
        XCTAssertTrue(s.artistas.isEmpty, "Un artista sin slug no se puede abrir: se descarta")
        XCTAssertEqual(SugerenciasBusqueda.vacia, SugerenciasBusqueda())
    }

    func testElSubtituloDelEventoJuntaDiaYLugar() {
        let e = SugerenciaEvento(
            id: "e1", slug: "s", title: "T", startsAt: "2027-02-20T03:00:00.000Z", subtitle: "Foro Sol"
        )
        let texto: String = BuscarSugerenciasPanel.subtituloDeEvento(e) ?? ""
        XCTAssertTrue(texto.hasSuffix("Foro Sol"))
        XCTAssertTrue(texto.contains(" · "))
        let sinNada = SugerenciaEvento(id: "e2", slug: "s", title: "T", startsAt: nil, subtitle: nil)
        XCTAssertNil(BuscarSugerenciasPanel.subtituloDeEvento(sinNada))
    }
}

// MARK: Tiempo límite y caída a la búsqueda normal

@MainActor
final class BuscarFlujoTests: XCTestCase {

    func testSiLaInteligenciaRespondeSeUsaYNoSePideLaNormal() async throws {
        let normales = ContadorLlamadas()
        let propia: BusquedaEntendida = entendida(chips: ["Rock"], resultados: [evento("a")])
        let resultado = try await BuscarFlujo.resolver(
            inteligente: { propia },
            normal: {
                normales.sumar()
                return []
            }
        )
        XCTAssertEqual(resultado, .entendida(propia))
        XCTAssertEqual(normales.valor, 0)
    }

    func testSiLaInteligenciaFallaSeBuscaNormalSinError() async throws {
        let normal: [EventoCatalogo] = [evento("n1"), evento("n2")]
        let fallos: [Error] = [
            ApiError.desde(codigo: 429, cuerpo: Data(#"{"code":"RATE_LIMIT","message":"Demasiadas búsquedas."}"#.utf8)),
            ApiError.desde(codigo: 500, cuerpo: nil),
            ApiError.sinConexion,
            ApiError.desde(codigo: 502, cuerpo: nil),
            URLError(.notConnectedToInternet),
        ]
        for fallo in fallos {
            let resultado = try await BuscarFlujo.resolver(
                inteligente: { throw fallo },
                normal: { normal }
            )
            XCTAssertEqual(resultado, .normal(normal), "Un fallo de la inteligencia no se le enseña a la persona")
        }
    }

    func testSiLaInteligenciaTardaDemasiadoSeBuscaNormal() async throws {
        let normal: [EventoCatalogo] = [evento("n1")]
        let inicio = Date()
        let resultado = try await BuscarFlujo.resolver(
            inteligente: {
                try await Task.sleep(nanoseconds: 5_000_000_000)
                return entendida(chips: ["Rock"])
            },
            normal: { normal },
            limite: 0.05
        )
        XCTAssertEqual(resultado, .normal(normal))
        XCTAssertLessThan(Date().timeIntervalSince(inicio), 2, "No se espera a que la inteligencia termine")
    }

    func testSiLaInteligenciaNoEntendioNiEncontroNadaSeProbaLaNormal() async throws {
        let normal: [EventoCatalogo] = [evento("n1")]
        let resultado = try await BuscarFlujo.resolver(
            inteligente: { entendida() },
            normal: { normal }
        )
        XCTAssertEqual(resultado, .normal(normal))
    }

    func testSiNingunaEncuentraNadaQuedaLaRespuestaDeLaInteligencia() async throws {
        let propia: BusquedaEntendida = entendida()
        let vacia = try await BuscarFlujo.resolver(inteligente: { propia }, normal: { [] })
        XCTAssertEqual(vacia, .entendida(propia))
        let fallida = try await BuscarFlujo.resolver(inteligente: { propia }, normal: { throw ApiError.sinConexion })
        XCTAssertEqual(fallida, .entendida(propia), "Si la normal falla pero la inteligente contestó, no hay error")
    }

    func testConChipsSinResultadosSeEnseñanLosChips() async throws {
        let propia: BusquedaEntendida = entendida(chips: ["Rock", "hasta $50"])
        let normales = ContadorLlamadas()
        let resultado = try await BuscarFlujo.resolver(
            inteligente: { propia },
            normal: {
                normales.sumar()
                return [evento("x")]
            }
        )
        XCTAssertEqual(resultado, .entendida(propia), "Con chips la persona puede quitarlos: no se le cambia la lista")
        XCTAssertEqual(normales.valor, 0)
    }

    func testSiFallanLasDosSeEnseñaElErrorDeLaNormal() async {
        do {
            _ = try await BuscarFlujo.resolver(
                inteligente: { throw ApiError.desde(codigo: 500, cuerpo: nil) },
                normal: { throw ApiError.sinConexion }
            )
            XCTFail("Debió fallar")
        } catch {
            XCTAssertEqual((error as? ApiError)?.codigo, 0, "El error que se ve es el de la búsqueda de siempre")
        }
    }

    func testUnaCancelacionNoCaeALaNormal() async {
        let normales = ContadorLlamadas()
        do {
            _ = try await BuscarFlujo.resolver(
                inteligente: { throw CancellationError() },
                normal: {
                    normales.sumar()
                    return [evento("x")]
                }
            )
            XCTFail("La cancelación debe salir tal cual")
        } catch {
            XCTAssertTrue(esCancelacion(error))
        }
        XCTAssertEqual(normales.valor, 0, "Llegó otra búsqueda: no se pide nada más")
    }

    func testElLimiteDeTiempoDejaPasarLoRapidoYCortaLoLento() async throws {
        let rapido: Int = try await LimiteDeTiempo.ejecutar(segundos: 1) { 7 }
        XCTAssertEqual(rapido, 7)
        do {
            let _: Int = try await LimiteDeTiempo.ejecutar(segundos: 0.05) {
                try await Task.sleep(nanoseconds: 5_000_000_000)
                return 1
            }
            XCTFail("Debió exceder el tiempo")
        } catch {
            XCTAssertEqual(error as? LimiteDeTiempo.Excedido, LimiteDeTiempo.Excedido())
        }
    }
}

// MARK: Contra el API inventado

@MainActor
final class BuscarInteligenteRedTests: XCTestCase {

    private func crearApi() -> ApiComprador {
        ProtocoloFalso.reiniciar()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let cliente = ApiClient(
            base: URL(string: "https://api.prueba.test/api/v1")!, caja: CajaDeToken(), sesion: URLSession(configuration: config)
        )
        return ApiComprador(api: cliente, almacen: AlmacenMemoria())
    }

    private func ultimoCuerpo() -> [String: Any] {
        guard let datos = ProtocoloFalso.cuerpos.last,
              let objeto = try? JSONSerialization.jsonObject(with: datos) as? [String: Any] else { return [:] }
        return objeto
    }

    func testLaBusquedaInteligenteEsUnPostPublicoConLaFraseYLaSesion() async throws {
        let api = crearApi()
        ProtocoloFalso.respuesta = { _ in (200, respuestaRock) }

        let busqueda = try await api.busquedaInteligente(
            frase: "  rock este fin en CDMX menos de 800 ", sesionId: "ios-abc", catalogo: ["ev1": evento("ev1")]
        )

        let peticion = try XCTUnwrap(ProtocoloFalso.peticiones.last)
        XCTAssertEqual(peticion.httpMethod, "POST")
        XCTAssertEqual(peticion.url?.path, "/api/v1/smart-search")
        XCTAssertNil(peticion.value(forHTTPHeaderField: "Authorization"), "Es pública: no lleva sesión")
        XCTAssertEqual(ultimoCuerpo()["q"] as? String, "rock este fin en CDMX menos de 800")
        XCTAssertEqual(ultimoCuerpo()["sessionId"] as? String, "ios-abc")
        XCTAssertEqual(busqueda.chips.count, 4)
        XCTAssertEqual(busqueda.resultados.first?.minPriceAllIn, 650)
    }

    func testUnaFraseMuyCortaNoLlegaAlServidor() async {
        let api = crearApi()
        do {
            _ = try await api.busquedaInteligente(frase: "a", sesionId: nil)
            XCTFail("Debió fallar sin llamar")
        } catch {
            XCTAssertTrue(ProtocoloFalso.peticiones.isEmpty)
        }
    }

    func testUnServidorSaturadoNoSeReintentaYSeCaeALaNormal() async throws {
        let api = crearApi()
        ProtocoloFalso.respuesta = { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            if peticion.url?.path == "/api/v1/smart-search" { return (503, #"{"message":"Service Unavailable"}"#) }
            return (200, #"{"items":[{"id":"n1","slug":"normal-uno","title":"Normal uno","offers":[]}]}"#)
        }
        let resultado = try await BuscarFlujo.resolver(
            inteligente: { try await api.busquedaInteligente(frase: "rock", sesionId: "ios-1") },
            normal: { try await api.eventos(consulta: "rock", limite: 40) }
        )
        guard case .normal(let lista) = resultado else { return XCTFail("Debió caer a la búsqueda normal") }
        XCTAssertEqual(lista.map { (e: EventoCatalogo) -> String in e.id }, ["n1"])
        let inteligentes: Int = ProtocoloFalso.peticiones.filter { (p: URLRequest) -> Bool in
            p.url?.path == "/api/v1/smart-search"
        }.count
        XCTAssertEqual(inteligentes, 1, "Con el servidor saturado no se espera ni se reintenta")
    }

    func testElTopeDeUsoSeVuelveBusquedaNormalSinError() async throws {
        let api = crearApi()
        ProtocoloFalso.respuesta = { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            if peticion.url?.path == "/api/v1/smart-search" {
                return (429, #"{"code":"RATE_LIMIT","message":"Demasiadas búsquedas. Espera un momento."}"#)
            }
            return (200, #"{"items":[{"id":"n1","slug":"normal-uno","title":"Normal uno","offers":[]}]}"#)
        }
        let resultado = try await BuscarFlujo.resolver(
            inteligente: { try await api.busquedaInteligente(frase: "rock", sesionId: "ios-1") },
            normal: { try await api.eventos(consulta: "rock", limite: 40) }
        )
        guard case .normal(let lista) = resultado else { return XCTFail("Debió caer a la búsqueda normal") }
        XCTAssertEqual(lista.count, 1)
    }

    func testLasSugerenciasSonUnGetConLaFraseYElLimite() async throws {
        let api = crearApi()
        ProtocoloFalso.respuesta = { _ in
            (200, #"{"events":[],"venues":[],"cities":[],"artists":[{"type":"artist","name":"Los Rockeros","slug":"los-rockeros"}]}"#)
        }
        let s = try await api.sugerencias(texto: " rock ")
        let peticion = try XCTUnwrap(ProtocoloFalso.peticiones.last)
        XCTAssertEqual(peticion.httpMethod, "GET")
        XCTAssertEqual(peticion.url?.path, "/api/v1/smart-search/suggest")
        let consulta: String = peticion.url?.query ?? ""
        XCTAssertTrue(consulta.contains("q=rock"))
        XCTAssertTrue(consulta.contains("limit=\(BuscarInteligenteLogica.sugerenciasPorTipo)"))
        XCTAssertEqual(s.artistas.first?.slug, "los-rockeros")
    }

    func testSinLetrasSuficientesNoSePidenSugerencias() async throws {
        let api = crearApi()
        let s = try await api.sugerencias(texto: " r ")
        XCTAssertTrue(s.estaVacia)
        XCTAssertTrue(ProtocoloFalso.peticiones.isEmpty)
    }

    func testLosMilesDelPrecioLlevanComaSoloEnPantalla() {
        XCTAssertEqual(BuscarInteligenteLogica.textoVisible("hasta $1000"), "hasta $1,000")
        XCTAssertEqual(BuscarInteligenteLogica.textoVisible("hasta $800"), "hasta $800")
        XCTAssertEqual(BuscarInteligenteLogica.textoVisible("hasta $1,000"), "hasta $1,000")
        XCTAssertEqual(BuscarInteligenteLogica.textoVisible("Rock"), "Rock")
    }
}
