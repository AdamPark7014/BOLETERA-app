import Foundation

// Buscador inteligente del comprador: lógica pura (sin red ni pantallas) para poder probarla sola.
//
// El contrato viene del API (`apps/api/src/modules/smart-search/`):
//  - `POST smart-search` con `{ q, city?, sessionId? }` responde
//    `{ understood, chips[], filters{}, source, results[], alternatives[], usage }` (`smart-search.service.ts`, `search`).
//    Cada resultado trae `minPrice` SIN cargos ni IVA: nunca se enseña como «desde» (el precio final sale de la
//    cartelera, que sí lo calcula). Es lo mismo que hace Android (`Cartelera.kt`, `parseBusquedaInteligente`).
//  - `GET smart-search/suggest?q=&limit=` responde `{ events[], venues[], cities[], artists[] }`.
//  - Tope de uso por IP (30 por hora) y por sesión (60 por hora): solo se llama al enviar la búsqueda, no en cada letra.
// Si la inteligencia falla, tarda o el servidor la limita, la pantalla cae a la búsqueda normal (`discovery/events?q=`).

// MARK: Chips de lo que entendió

/// Qué tipo de cosa dice un chip: decide su ícono. No cambia lo que se busca.
enum TipoChipBusqueda: Equatable {
    case fecha, precio, ciudad, genero, grupo, preferencia, otro
}

/// Una etiqueta de «lo que entendí»: «Rock», «este fin», «hasta $800». La persona la puede quitar.
struct ChipBusqueda: Identifiable, Hashable {
    let texto: String
    let tipo: TipoChipBusqueda

    var id: String { texto }

    /// Ícono (SF Symbol) del chip: cada tipo lleva el suyo, nunca un círculo gris.
    var icono: String {
        switch tipo {
        case .fecha: return "calendar"
        case .precio: return "tag.fill"
        case .ciudad: return "mappin.and.ellipse"
        case .genero: return "music.note"
        case .grupo: return "person.2.fill"
        case .preferencia: return "sparkles"
        case .otro: return "magnifyingglass"
        }
    }

    /// Lo que lee VoiceOver: dice qué filtro es y que se puede quitar.
    var etiquetaAccesible: String { "Filtro: " + texto }
    var pistaAccesible: String { "Toca dos veces para quitarlo y buscar de nuevo" }
}

/// Lo que el servidor dice haber entendido (`filters` de la respuesta). Solo se leen los campos que la app usa.
struct FiltrosEntendidos: Equatable {
    var texto: String?
    var ciudad: String?
    var categoria: String?
    var genero: String?
    var fechaDesde: String?
    var fechaHasta: String?
    var precioMaximo: Double?
    var personas: Int?
}

extension FiltrosEntendidos: Decodable {
    enum CodingKeys: String, CodingKey { case text, city, category, genre, dateFrom, dateTo, maxPrice, partySize }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            texto: c.texto(.text),
            ciudad: c.texto(.city),
            categoria: c.texto(.category),
            genero: c.texto(.genre),
            fechaDesde: c.texto(.dateFrom),
            fechaHasta: c.texto(.dateTo),
            precioMaximo: c.numero(.maxPrice),
            personas: c.entero(.partySize)
        )
    }
}

// MARK: Respuesta de la búsqueda

/// Lo que respondió `POST smart-search`, ya con los eventos en el modelo de la cartelera.
struct BusquedaEntendida: Equatable {
    /// La frase que se mandó.
    var consulta: String
    /// «hasta $800 · sábado 12 · Rock»: lo que entendió, en palabras.
    var entendido: String
    var chips: [ChipBusqueda]
    var filtros: FiltrosEntendidos
    /// `deterministic`, `hybrid` o `model`.
    var fuente: String
    var resultados: [EventoCatalogo]
    /// Parecidos, cuando no hay nada exacto.
    var alternativas: [EventoCatalogo]

    var hayResultados: Bool { !resultados.isEmpty }
}

extension BusquedaEntendida {

    /// COMP-R4-02: el servidor leyó «indie» como género y dejó `results` vacío aunque «Noche Indie» lleva la palabra en el
    /// nombre; la app decía «No encontramos «indie»» y, debajo, «esto hay cerca» con ese mismo evento. Si no hay
    /// resultados exactos, los parecidos cuyo NOMBRE lleva todas las palabras de la frase (de 3 letras o más, sin
    /// acentos ni mayúsculas) pasan a ser resultados normales; el resto sigue como «parecidos».
    func conCoincidenciasDeNombre() -> BusquedaEntendida {
        guard resultados.isEmpty, !alternativas.isEmpty else { return self }
        let palabras: [String] = BuscarInteligenteLogica.plano(consulta)
            .components(separatedBy: .whitespacesAndNewlines)
            .filter { (p: String) -> Bool in p.count >= 3 }
        guard !palabras.isEmpty else { return self }
        let porNombre: [EventoCatalogo] = alternativas.filter { (e: EventoCatalogo) -> Bool in
            let titulo: String = BuscarInteligenteLogica.plano(e.title)
            return palabras.allSatisfy { (p: String) -> Bool in titulo.contains(p) }
        }
        guard !porNombre.isEmpty else { return self }
        var copia: BusquedaEntendida = self
        copia.resultados = porNombre
        copia.alternativas = alternativas.filter { (a: EventoCatalogo) -> Bool in
            !porNombre.contains { (e: EventoCatalogo) -> Bool in e.id == a.id }
        }
        return copia
    }
}

/// Un resultado crudo de `smart-search` (`SmartSearchHit` en el API).
struct HitBusqueda: Decodable, Equatable {
    let id: String
    let slug: String
    let title: String
    let startsAt: String?
    let category: String?
    let genre: String?
    let image: String?
    /// Precio base SIN cargos: no se enseña.
    let minPrice: Double
    let venueName: String?
    let city: String?
    /// El API lo calcula; ausente se toma como «hay boletos».
    let available: Bool
    /// Zona horaria IANA del evento (`timezone`): la hora se lee en ella. `nil`: la de México.
    let timezone: String?

    enum CodingKeys: String, CodingKey { case id, slug, title, startsAt, category, genre, image, minPrice, venue, available, timezone }

    private struct Recinto: Decodable {
        let name: String?
        let city: String?
        enum CodingKeys: String, CodingKey { case name, city }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = c.texto(.name)
            city = c.texto(.city)
        }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id), let titulo = c.texto(.title) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Resultado incompleto"))
        }
        let recinto: Recinto? = c.objeto(.venue, de: Recinto.self)
        self.id = id
        self.slug = c.texto(.slug) ?? id
        self.title = titulo
        self.startsAt = c.texto(.startsAt)
        self.category = c.texto(.category)
        self.genre = c.texto(.genre)
        self.image = c.texto(.image)
        self.minPrice = c.numero(.minPrice) ?? 0
        self.venueName = recinto?.name
        self.city = recinto?.city
        self.available = c.booleano(.available) ?? true
        self.timezone = c.texto(.timezone)
    }

    /// El evento en el modelo de la cartelera. Si la cartelera ya lo trajo (`catalogo`, por id), se usa ESE: trae el
    /// precio final y las zonas. Si no, se arma uno sin precio: no se inventa un «desde» con el precio sin cargos.
    func comoEvento(catalogo: [String: EventoCatalogo]) -> EventoCatalogo {
        if let completo = catalogo[id] { return completo }
        // Una zona genérica sin precio: así «Agotado» solo sale cuando el API dice que no hay boletos.
        let zona = Oferta(
            id: "busqueda-" + id, name: "Boletos", zone: nil, basePrice: minPrice, allInPrice: 0,
            remainingQuantity: nil, isAvailable: true, minAge: nil, buyerTypePrices: []
        )
        return EventoCatalogo(
            id: id, slug: slug, title: title, startsAt: startsAt, venueName: venueName, city: city, image: image,
            minPriceAllIn: 0, currency: "MXN", offers: available ? [zona] : [], venueAddress: nil, ageSummary: nil,
            eventMinAge: nil, supportWhatsapp: nil, boxOfficeHours: nil, artists: [], buyerTypes: [],
            category: category, genre: genre, salesStartAt: nil, allowResale: true, timezone: timezone
        )
    }
}

/// Cuerpo de `POST smart-search`, tal cual.
struct RespuestaBusquedaCruda: Decodable {
    let understood: String
    let chips: [String]
    let filters: FiltrosEntendidos
    let source: String
    let results: [HitBusqueda]
    let alternatives: [HitBusqueda]

    enum CodingKeys: String, CodingKey { case understood, chips, filters, source, results, alternatives }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        understood = c.texto(.understood) ?? ""
        chips = c.lista(.chips, de: String.self)
        filters = c.objeto(.filters, de: FiltrosEntendidos.self) ?? FiltrosEntendidos()
        source = c.texto(.source) ?? "deterministic"
        results = c.lista(.results, de: HitBusqueda.self)
        alternatives = c.lista(.alternatives, de: HitBusqueda.self)
    }
}

// MARK: Sugerencias mientras escribe

struct SugerenciaArtista: Identifiable, Equatable {
    let name: String
    let slug: String
    let image: String?
    let genre: String?
    var id: String { slug }
}

struct SugerenciaEvento: Identifiable, Equatable {
    let id: String
    let slug: String
    let title: String
    let startsAt: String?
    /// «Foro Sol · Ciudad de México».
    let subtitle: String?
}

struct SugerenciaRecinto: Identifiable, Equatable {
    let id: String
    let slug: String
    let title: String
    let subtitle: String?
}

struct SugerenciaCiudad: Identifiable, Equatable {
    let title: String
    var id: String { title }
}

/// Lo que responde `GET smart-search/suggest`: artistas reales, eventos, recintos y ciudades.
struct SugerenciasBusqueda: Equatable {
    var artistas: [SugerenciaArtista] = []
    var eventos: [SugerenciaEvento] = []
    var recintos: [SugerenciaRecinto] = []
    var ciudades: [SugerenciaCiudad] = []

    static let vacia = SugerenciasBusqueda()

    var estaVacia: Bool { artistas.isEmpty && eventos.isEmpty && recintos.isEmpty && ciudades.isEmpty }
}

extension SugerenciaArtista: Decodable {
    enum CodingKeys: String, CodingKey { case name, slug, image, genre }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let nombre = c.texto(.name), let slug = c.texto(.slug) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Artista incompleto"))
        }
        self.init(name: nombre, slug: slug, image: c.texto(.image), genre: c.texto(.genre))
    }
}

extension SugerenciaEvento: Decodable {
    enum CodingKeys: String, CodingKey { case id, slug, title, startsAt, subtitle }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id), let titulo = c.texto(.title) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Evento incompleto"))
        }
        self.init(id: id, slug: c.texto(.slug) ?? id, title: titulo, startsAt: c.texto(.startsAt), subtitle: c.texto(.subtitle))
    }
}

extension SugerenciaRecinto: Decodable {
    enum CodingKeys: String, CodingKey { case id, slug, title, subtitle }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id), let titulo = c.texto(.title) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Recinto incompleto"))
        }
        self.init(id: id, slug: c.texto(.slug) ?? id, title: titulo, subtitle: c.texto(.subtitle))
    }
}

extension SugerenciaCiudad: Decodable {
    enum CodingKeys: String, CodingKey { case title }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let titulo = c.texto(.title) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Ciudad incompleta"))
        }
        self.init(title: titulo)
    }
}

extension SugerenciasBusqueda: Decodable {
    enum CodingKeys: String, CodingKey { case events, venues, cities, artists }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            artistas: c.lista(.artists, de: SugerenciaArtista.self),
            eventos: c.lista(.events, de: SugerenciaEvento.self),
            recintos: c.lista(.venues, de: SugerenciaRecinto.self),
            ciudades: c.lista(.cities, de: SugerenciaCiudad.self)
        )
    }
}

// MARK: Lógica

enum BuscarInteligenteLogica {

    /// Letras mínimas para pedir al servidor (el API devuelve vacío con menos de 2).
    static let letrasMinimas = 2
    /// Tope de la frase que se manda: nadie escribe más y el servidor no lo limita.
    static let letrasMaximas = 200
    /// Pausa tras la última tecla antes de pedir sugerencias.
    static let esperaSugerenciasMs: UInt64 = 250
    /// Cuánto se espera a la inteligencia antes de caer a la búsqueda normal (el servidor corta la suya a 2.5 s).
    static let limiteInteligenteSegundos: Double = 4.5
    /// Cuántas sugerencias se piden por tipo.
    static let sugerenciasPorTipo = 5

    /// La frase lista para mandar: sin espacios de más, con tope; `nil` si es muy corta.
    static func frasePermitida(_ texto: String) -> String? {
        let limpia: String = texto
            .components(separatedBy: .whitespacesAndNewlines)
            .filter { (p: String) -> Bool in !p.isEmpty }
            .joined(separator: " ")
        guard limpia.count >= letrasMinimas else { return nil }
        return String(limpia.prefix(letrasMaximas))
    }

    /// Cuerpo de `POST smart-search`. `sessionId` es el de este teléfono (el tope por sesión es por persona, no por IP).
    static func cuerpo(frase: String, sesionId: String?) -> [String: Any] {
        var cuerpo: [String: Any] = ["q": frase]
        if let sesionId, !sesionId.isEmpty { cuerpo["sessionId"] = sesionId }
        return cuerpo
    }

    /// Identificador anónimo de este teléfono para los topes del servidor. Se crea una vez y se guarda; no lleva nada
    /// personal.
    static let claveSesion = "buscar.sesion.id"

    static func sesionId(_ defaults: UserDefaults = .standard) -> String {
        if let guardado = defaults.string(forKey: claveSesion), !guardado.isEmpty { return guardado }
        let nuevo = "ios-" + UUID().uuidString.lowercased()
        defaults.set(nuevo, forKey: claveSesion)
        return nuevo
    }

    /// Lee la respuesta del servidor. `catalogo` (id → evento de la cartelera) pone el precio final a los que ya se
    /// bajaron. Una respuesta que no es lo esperado lanza un error entendible, no técnico.
    static func interpretar(_ datos: Data, consulta: String, catalogo: [String: EventoCatalogo] = [:]) throws -> BusquedaEntendida {
        let cruda: RespuestaBusquedaCruda
        do {
            cruda = try JSONDecoder().decode(RespuestaBusquedaCruda.self, from: datos)
        } catch {
            throw ApiError(
                codigo: 502,
                mensaje: "El servidor respondió algo que la app no entiende. Actualiza la app e inténtalo de nuevo.",
                mensajeServidor: nil, razon: "RESPUESTA_INVALIDA", codigoError: nil,
                reintentarEnSegundos: nil, cuerpo: datos
            )
        }
        var chips: [ChipBusqueda] = []
        var vistos = Set<String>()
        for texto in cruda.chips {
            let limpio: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
            if limpio.isEmpty { continue }
            if !vistos.insert(plano(limpio)).inserted { continue }
            chips.append(ChipBusqueda(texto: limpio, tipo: tipoDeChip(limpio, filtros: cruda.filters)))
        }
        return BusquedaEntendida(
            consulta: consulta,
            entendido: cruda.understood,
            chips: chips,
            filtros: cruda.filters,
            fuente: cruda.source,
            resultados: cruda.results.map { (h: HitBusqueda) -> EventoCatalogo in h.comoEvento(catalogo: catalogo) },
            alternativas: cruda.alternatives.map { (h: HitBusqueda) -> EventoCatalogo in h.comoEvento(catalogo: catalogo) }
        ).conCoincidenciasDeNombre()
    }

    // MARK: Clasificar un chip

    /// Minúsculas y sin acentos: «Querétaro» y «queretaro» son lo mismo.
    static func plano(_ texto: String) -> String {
        texto
            .folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
            .lowercased()
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static let ciudadesConocidas: Set<String> = [
        "cdmx", "guadalajara", "monterrey", "puebla", "queretaro", "tijuana", "cancun", "merida", "leon", "toluca",
    ]

    private static let palabrasDeFecha: Set<String> = [
        "hoy", "manana", "semana", "mes", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo",
        "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre",
        "noviembre", "diciembre",
    ]

    private static let generos: Set<String> = [
        "rock", "pop", "indie", "metal", "reggaeton", "conciertos", "musica", "deportes", "teatro", "comedia",
        "festival", "cine", "clasico", "jazz", "electronica", "banda", "norteno", "familia",
    ]

    private static let preferencias: Set<String> = ["accesible", "ninos", "cerca del escenario"]

    private static func palabras(_ plano: String) -> [String] {
        plano
            .components(separatedBy: CharacterSet.alphanumerics.inverted)
            .filter { (p: String) -> Bool in !p.isEmpty }
    }

    /// «6 personas».
    static func esGrupo(_ plano: String) -> Bool {
        let partes: [String] = plano.components(separatedBy: " ").filter { (p: String) -> Bool in !p.isEmpty }
        guard partes.count == 2, Int(partes[0]) != nil else { return false }
        return partes[1] == "persona" || partes[1] == "personas"
    }

    /// «hasta $1000» se enseña «hasta $1,000». Solo para la pantalla: la frase que se manda a buscar no cambia.
    static func textoVisible(_ texto: String) -> String {
        guard let r = texto.range(of: "[$][0-9]{4,}", options: .regularExpression),
              let monto = Double(texto[r].dropFirst()) else { return texto }
        return texto.replacingCharacters(in: r, with: Formato.pesos(monto))
    }

    static func tipoDeChip(_ texto: String, filtros: FiltrosEntendidos) -> TipoChipBusqueda {
        let p: String = plano(texto)
        let precios: Set<String> = ["barato", "baratos", "economico", "oferta"]
        if p.contains("$") || p.hasPrefix("hasta ") || p.hasPrefix("menos ") || p.hasPrefix("bajo ")
            || p.hasPrefix("maximo ") || precios.contains(p) {
            return .precio
        }
        if esGrupo(p) { return .grupo }
        if let ciudad = filtros.ciudad, plano(ciudad) == p { return .ciudad }
        if ciudadesConocidas.contains(p) { return .ciudad }
        if p.contains("fin de semana") || p.hasPrefix("este fin") || p.hasPrefix("proxima semana") { return .fecha }
        if palabras(p).contains(where: { (w: String) -> Bool in palabrasDeFecha.contains(w) }) { return .fecha }
        if preferencias.contains(p) { return .preferencia }
        if let genero = filtros.genero, plano(genero) == p { return .genero }
        if let categoria = filtros.categoria, plano(categoria) == p { return .genero }
        if generos.contains(p) { return .genero }
        return .otro
    }

    // MARK: Quitar un chip

    /// Lo que se escribe para un chip al armar otra vez la frase. Los días del calendario («sábado 20») pierden el
    /// número: dicho así el servidor lo tomaría como una palabra a buscar en los títulos.
    static func textoDeChipParaFrase(_ chip: ChipBusqueda) -> String {
        guard chip.tipo == .fecha else { return chip.texto }
        let partes: [String] = chip.texto.components(separatedBy: " ").filter { (p: String) -> Bool in !p.isEmpty }
        if partes.count == 2, Int(partes[1]) != nil, Int(partes[0]) == nil { return partes[0] }
        return chip.texto
    }

    /// La frase para buscar de nuevo cuando la persona quita un chip: los chips que quedan más el texto libre que el
    /// servidor tomó (el nombre de un evento, por ejemplo). Vacía si no queda nada que buscar.
    static func fraseSinChip(_ quitado: ChipBusqueda, en busqueda: BusquedaEntendida) -> String {
        var partes: [String] = []
        var vistos = Set<String>()
        for chip in busqueda.chips where chip.id != quitado.id {
            let texto: String = textoDeChipParaFrase(chip)
            if vistos.insert(plano(texto)).inserted { partes.append(texto) }
        }
        if let libre = busqueda.filtros.texto {
            let limpio: String = libre.trimmingCharacters(in: .whitespacesAndNewlines)
            let clave: String = plano(limpio)
            // El texto libre que repite un chip (el «clásico» de Deportes) no se manda dos veces ni si era el quitado.
            if !limpio.isEmpty, clave != plano(quitado.texto), !vistos.contains(clave) { partes.append(limpio) }
        }
        return partes.joined(separator: " ")
    }
}

// MARK: Resolver la búsqueda: inteligente, con caída a la normal

/// Qué se acabó mostrando.
enum ResultadoDeBusqueda: Equatable {
    /// La respuesta de `smart-search`, con sus chips.
    case entendida(BusquedaEntendida)
    /// La búsqueda de siempre (`discovery/events?q=`), sin chips: la inteligencia falló o no tenía nada.
    case normal([EventoCatalogo])
}

/// Tiempo máximo para una operación: si tarda más, se cancela y se lanza `Excedido`.
enum LimiteDeTiempo {
    struct Excedido: Error, Equatable {}

    static func ejecutar<T: Sendable>(
        segundos: Double,
        _ operacion: @escaping @Sendable () async throws -> T
    ) async throws -> T {
        try await withThrowingTaskGroup(of: T.self) { (grupo: inout ThrowingTaskGroup<T, Error>) -> T in
            grupo.addTask { try await operacion() }
            grupo.addTask {
                try await Task.sleep(nanoseconds: UInt64(max(0, segundos) * 1_000_000_000))
                throw Excedido()
            }
            defer { grupo.cancelAll() }
            guard let primero = try await grupo.next() else { throw Excedido() }
            return primero
        }
    }
}

enum BuscarFlujo {

    /// Intenta la búsqueda inteligente; si falla (red, servidor, tope de uso, respuesta rara) o tarda más de `limite`,
    /// sigue con la normal SIN error visible. Solo falla si la normal también falla. Si la inteligencia no entendió nada
    /// y no encontró nada, prueba la normal por si ella sí encuentra algo (una ciudad que el intérprete no conoce).
    /// Una cancelación (llegó otra búsqueda) se deja pasar tal cual.
    static func resolver(
        inteligente: @escaping @Sendable () async throws -> BusquedaEntendida,
        normal: @escaping @Sendable () async throws -> [EventoCatalogo],
        limite: Double = BuscarInteligenteLogica.limiteInteligenteSegundos
    ) async throws -> ResultadoDeBusqueda {
        let entendida: BusquedaEntendida
        do {
            entendida = try await LimiteDeTiempo.ejecutar(segundos: limite, inteligente)
        } catch {
            if esCancelacion(error) { throw error }
            return .normal(try await normal())
        }
        if entendida.hayResultados || !entendida.chips.isEmpty { return .entendida(entendida) }
        if let lista = try? await normal(), !lista.isEmpty { return .normal(lista) }
        return .entendida(entendida)
    }
}

// MARK: Lo que se anuncia y se dice

extension BuscarInteligenteLogica {

    /// Lo que lee VoiceOver cuando llegan los resultados: qué entendió y cuántos hay. «Entendí Rock, este fin. 3 resultados».
    static func anuncio(chips: [ChipBusqueda], cantidad: Int) -> String {
        let cuantos: String = cantidad == 0 ? "Sin resultados" : BuscarLogica.textoResultados(cantidad)
        if chips.isEmpty { return cuantos }
        let entendido: String = chips.map { (c: ChipBusqueda) -> String in c.texto }.joined(separator: ", ")
        return "Entendí " + entendido + ". " + cuantos
    }

    /// Texto de la fila que manda la búsqueda con lo que se lleva escrito.
    static func textoDeBuscar(_ escrito: String) -> String {
        "Buscar «" + escrito.trimmingCharacters(in: .whitespacesAndNewlines) + "»"
    }
}

extension BuscarLogica {
    /// Frases que se ofrecen en el reposo para enseñar que se puede escribir como se habla. Son las del buscador de la web.
    static let ejemplosDeFrase: [String] = [
        "rock este sábado en CDMX por menos de 800",
        "para ir con niños el domingo",
        "teatro mañana en Puebla",
    ]
}
