import Foundation

// Modelos del comprador. Son un espejo de lo que ya da el API (`discovery/events`, ficha del evento y
// página del artista); la regla de negocio vive en el servidor. Se leen con tolerancia: un campo que
// falta o viene con otro tipo no tumba la cartelera entera.
// Port de Android: `data/BuyerApi.kt`, `CatalogParsing.kt`, `BuyerTypes.kt`, `Artists.kt`.

/// Tipo de comprador del evento (Niño, INAPAM, Estudiante…). `offerIds` vacío = aplica a todas las zonas.
struct TipoComprador: Identifiable, Hashable {
    let id: String
    let name: String
    let discountPercent: Int
    let offerIds: [String]
    let maxPerOrder: Int?
    let requiresGeneral: Bool
    /// Lo que la puerta revisa («Credencial INAPAM vigente»).
    let doorNote: String?

    func aplicaA(_ offerId: String) -> Bool { offerIds.isEmpty || offerIds.contains(offerId) }
}

extension TipoComprador: Decodable {
    enum CodingKeys: String, CodingKey { case id, name, discountPercent, offerIds, maxPerOrder, requiresGeneral, doorNote }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id), let nombre = c.texto(.name) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Tipo de comprador incompleto"))
        }
        let topeBruto = c.entero(.maxPerOrder)
        self.init(
            id: id,
            name: nombre,
            discountPercent: c.entero(.discountPercent) ?? 0,
            offerIds: c.lista(.offerIds, de: String.self),
            maxPerOrder: (topeBruto ?? 0) > 0 ? topeBruto : nil,
            requiresGeneral: c.booleano(.requiresGeneral) ?? false,
            doorNote: c.texto(.doorNote)
        )
    }
}

/// Precio final (con cargo e IVA) de un tipo en una zona, como lo anuncia la ficha.
struct PrecioPorTipo: Hashable {
    let buyerTypeId: String
    let name: String
    let discountPercent: Int
    let allInPrice: Double
}

extension PrecioPorTipo: Decodable {
    enum CodingKeys: String, CodingKey { case buyerTypeId, name, discountPercent, allInPrice }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.buyerTypeId) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Precio sin tipo"))
        }
        self.init(
            buyerTypeId: id,
            name: c.texto(.name) ?? "",
            discountPercent: c.entero(.discountPercent) ?? 0,
            allInPrice: c.numero(.allInPrice) ?? 0
        )
    }
}

/// Cómo se arma el precio final de un boleto: base, cargos e impuestos. `total` ya trae cargos e IVA.
/// Solo viene en la ficha del evento (`priceBreakdown`), no en la cartelera.
struct DesgloseOferta: Hashable {
    let base: Double
    let fees: Double
    let taxes: Double
    let total: Double
}

extension DesgloseOferta: Decodable {
    enum CodingKeys: String, CodingKey { case base, fees, taxes, total }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let total = c.numero(.total) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Desglose sin total"))
        }
        self.init(base: c.numero(.base) ?? 0, fees: c.numero(.fees) ?? 0, taxes: c.numero(.taxes) ?? 0, total: total)
    }
}

/// Una zona o tipo de boleto a la venta.
struct Oferta: Identifiable, Hashable {
    let id: String
    let name: String
    let zone: String?
    let basePrice: Double
    /// Precio final con cargos e IVA (el que ve la persona).
    let allInPrice: Double
    let remainingQuantity: Int?
    let isAvailable: Bool
    /// Edad mínima de la zona; se avisa si es más estricta que la del evento.
    let minAge: Int?
    /// Precio final por tipo de comprador en esta zona («Niño $630»).
    let buyerTypePrices: [PrecioPorTipo]
    /// Cómo se arma el precio final (solo viene en la ficha).
    var desglose: DesgloseOferta? = nil
    /// Tope y mínimo de boletos por compra en esta zona (solo vienen en la ficha).
    var maxPerOrder: Int? = nil
    var minPerOrder: Int? = nil

    var agotada: Bool { !isAvailable || (remainingQuantity != nil && (remainingQuantity ?? 0) <= 0) }
}

extension Oferta: Decodable {
    enum CodingKeys: String, CodingKey {
        case id, name, zone, basePrice, allInPrice, remainingQuantity, isAvailable, minAge, buyerTypePrices
        case priceBreakdown, maxPerOrder, minPerOrder
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Zona sin id"))
        }
        let base = c.numero(.basePrice) ?? 0
        let tope: Int? = c.entero(.maxPerOrder)
        let minimo: Int? = c.entero(.minPerOrder)
        self.init(
            id: id,
            name: c.texto(.name) ?? c.texto(.zone) ?? "Boleto",
            zone: c.texto(.zone),
            basePrice: base,
            allInPrice: c.numero(.allInPrice) ?? base,
            remainingQuantity: c.entero(.remainingQuantity),
            isAvailable: c.booleano(.isAvailable) ?? true,
            minAge: c.entero(.minAge),
            buyerTypePrices: c.lista(.buyerTypePrices, de: PrecioPorTipo.self),
            desglose: c.objeto(.priceBreakdown, de: DesgloseOferta.self),
            maxPerOrder: (tope ?? 0) > 0 ? tope : nil,
            minPerOrder: (minimo ?? 0) > 0 ? minimo : nil
        )
    }
}

/// Quién se presenta en un evento (`artists[]` de la ficha), en el orden del cartel.
struct ArtistaRef: Identifiable, Hashable {
    let name: String
    let slug: String
    let image: String?
    let genre: String?
    /// "HEADLINER" o "SUPPORT".
    let role: String?

    var id: String { slug }
}

extension ArtistaRef: Decodable {
    enum CodingKeys: String, CodingKey { case name, slug, image, genre, role }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let nombre = c.texto(.name), let slug = c.texto(.slug) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Artista incompleto"))
        }
        self.init(name: nombre, slug: slug, image: c.texto(.image), genre: c.texto(.genre), role: c.texto(.role))
    }
}

/// Evento de la cartelera o de su ficha (misma forma).
struct EventoCatalogo: Identifiable, Hashable {
    let id: String
    let slug: String
    let title: String
    let startsAt: String?
    let venueName: String?
    let city: String?
    let image: String?
    let minPriceAllIn: Double
    let currency: String
    let offers: [Oferta]
    let venueAddress: String?
    /// Frase de edad que arma el API, igual que en la web.
    let ageSummary: String?
    let eventMinAge: Int?
    /// Dígitos para wa.me; `nil` = sin botón de WhatsApp.
    let supportWhatsapp: String?
    /// Horario de taquilla del recinto; `nil` = solo venta en línea.
    let boxOfficeHours: String?
    let artists: [ArtistaRef]
    /// Tipos de comprador activos. Vacío = solo boleto general.
    let buyerTypes: [TipoComprador]
    /// Categoría del API (MUSIC, SPORTS, THEATER…): de aquí salen los filtros de Inicio.
    let category: String?
    let genre: String?
    /// Cuándo abre la venta (solo viene en la ficha).
    let salesStartAt: String?
    /// El organizador permite revender boletos de este evento.
    let allowResale: Bool
    /// Coordenadas del recinto si el API las manda: «Cómo llegar» abre el mapa en el punto exacto.
    var venueLat: Double? = nil
    var venueLng: Double? = nil
    /// Id y slug del recinto (la ficha del API los trae): sirven para «Seguir». `nil` si el servidor aún no los manda.
    var venueId: String? = nil
    var venueSlug: String? = nil
    /// Serie del evento (una gira o temporada con varias fechas) y cuántas fechas tiene, si el API lo dice.
    var seriesId: String? = nil
    var seriesDateCount: Int? = nil
    /// Fechas que junta su tarjeta en la cartelera (lo calcula `CarteleraFechas.unoPorEvento`); 1 = una sola.
    var fechasTotal: Int = 1
    /// Estado del evento (PUBLISHED, CANCELLED…), el motivo si se canceló y la fecha anterior si se reprogramó (solo en la ficha).
    var status: String? = nil
    var cancellationReason: String? = nil
    var rescheduledFrom: String? = nil
    /// El arte del evento que publica el API (matiz del tema y recortes); `nil` si el servidor aún no lo manda. Lo usa el diseño v4.
    var artwork: EventoArte? = nil
    /// Zona horaria del recinto («America/Mexico_City»), si el API la manda: la cuenta regresiva de Inicio cuenta los días en ella.
    var timezone: String? = nil
    /// Todas las fechas próximas del mismo evento, incluida esta (solo en la ficha); vacío si es una sola.
    var fechas: [FechaEvento] = []
    /// Condiciones de reembolso que escribió el organizador; `nil` = no escribió (o el servidor aún no las manda).
    var condicionesDeReembolso: String? = nil

    /// El evento se canceló: ya no se vende y el aviso lo dice.
    var cancelado: Bool { status?.uppercased() == "CANCELLED" }

    /// Cambió de fecha y sigue en pie.
    var reprogramado: Bool { !cancelado && rescheduledFrom != nil }

    /// «Con: Artista A, Artista B»; `nil` si no hay.
    var conArtistas: String? {
        artists.isEmpty ? nil : "Con: " + artists.map(\.name).joined(separator: ", ")
    }
}

extension EventoCatalogo: Decodable {
    enum CodingKeys: String, CodingKey {
        case id, slug, title, startsAt, venue, image, bannerImage, minPriceAllIn, currency, offers
        case policies, supportWhatsapp, artists, buyerTypes, category, genre, salesStartAt, allowResale, series
        case status, cancellationReason, rescheduledFrom, artwork, timezone, dates
    }

    private struct Serie: Decodable {
        let id: String?
        let dateCount: Int?

        enum CodingKeys: String, CodingKey { case id, dateCount }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = c.texto(.id)
            dateCount = c.entero(.dateCount)
        }
    }

    private struct Recinto: Decodable {
        let name: String?
        let city: String?
        let address: String?
        let boxOfficeHours: String?
        let latitude: Double?
        let longitude: Double?
        /// Con el id y el slug se puede seguir al recinto (`me/follows/VENUE/:id`) sin otra llamada.
        let id: String?
        let slug: String?
        let timezone: String?

        enum CodingKeys: String, CodingKey { case id, slug, name, city, address, boxOfficeHours, latitude, longitude, timezone }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = c.texto(.id)
            slug = c.texto(.slug)
            name = c.texto(.name)
            city = c.texto(.city)
            address = c.texto(.address)
            boxOfficeHours = c.texto(.boxOfficeHours)
            latitude = c.numero(.latitude)
            longitude = c.numero(.longitude)
            timezone = c.texto(.timezone)
        }
    }

    private struct Politicas: Decodable {
        let ageSummary: String?
        let minAge: Int?
        let refundTerms: String?

        enum CodingKeys: String, CodingKey { case ageSummary, minAge, refundTerms }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            ageSummary = c.texto(.ageSummary)
            minAge = c.entero(.minAge)
            refundTerms = c.texto(.refundTerms)
        }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id), let titulo = c.texto(.title) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Evento incompleto"))
        }
        let recinto = c.objeto(.venue, de: Recinto.self)
        let politicas = c.objeto(.policies, de: Politicas.self)
        self.init(
            id: id,
            slug: c.texto(.slug) ?? id,
            title: titulo,
            startsAt: c.texto(.startsAt),
            venueName: recinto?.name,
            city: recinto?.city,
            image: c.texto(.image) ?? c.texto(.bannerImage),
            minPriceAllIn: c.numero(.minPriceAllIn) ?? 0,
            currency: c.texto(.currency) ?? "MXN",
            offers: c.lista(.offers, de: Oferta.self),
            venueAddress: recinto?.address,
            ageSummary: politicas?.ageSummary,
            eventMinAge: politicas?.minAge,
            supportWhatsapp: c.texto(.supportWhatsapp),
            boxOfficeHours: recinto?.boxOfficeHours,
            artists: c.lista(.artists, de: ArtistaRef.self),
            buyerTypes: c.lista(.buyerTypes, de: TipoComprador.self),
            category: c.texto(.category),
            genre: c.texto(.genre),
            salesStartAt: c.texto(.salesStartAt),
            allowResale: c.booleano(.allowResale) ?? true,
            venueLat: recinto?.latitude,
            venueLng: recinto?.longitude,
            venueId: recinto?.id,
            venueSlug: recinto?.slug
        )
        let serie = c.objeto(.series, de: Serie.self)
        seriesId = serie?.id
        seriesDateCount = serie?.dateCount
        status = c.texto(.status)
        cancellationReason = c.texto(.cancellationReason)
        rescheduledFrom = c.texto(.rescheduledFrom)
        artwork = c.objeto(.artwork, de: EventoArte.self)
        timezone = c.texto(.timezone) ?? recinto?.timezone
        fechas = c.lista(.dates, de: FechaEvento.self)
        let condiciones: String = MiOrganizacion.limpio(politicas?.refundTerms ?? "")
        condicionesDeReembolso = condiciones.isEmpty ? nil : condiciones
    }
}

/// Página del artista: `GET discovery/artists/{slug}`.
struct PerfilArtista: Hashable {
    /// Con el id se puede seguir al artista (`me/follows/ARTIST/:id`). `nil` si el servidor aún no lo manda.
    let id: String?
    let name: String
    let slug: String
    let bio: String?
    let image: String?
    let genre: String?
    let website: String?
    let instagram: String?
    let spotify: String?
    /// Sus fechas públicas próximas, con el mismo formato de la cartelera.
    let events: [EventoCatalogo]
    /// `true` si hay más fechas de las que caben en la página.
    let truncated: Bool
}

extension PerfilArtista: Decodable {
    enum CodingKeys: String, CodingKey {
        case id, name, slug, bio, image, genre, website, instagram, spotify, events, truncated
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let nombre = c.texto(.name), let slug = c.texto(.slug) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Artista incompleto"))
        }
        self.init(
            id: c.texto(.id),
            name: nombre,
            slug: slug,
            bio: c.texto(.bio),
            image: c.texto(.image),
            genre: c.texto(.genre),
            website: c.texto(.website),
            instagram: c.texto(.instagram),
            spotify: c.texto(.spotify),
            events: c.lista(.events, de: EventoCatalogo.self),
            truncated: c.booleano(.truncated) ?? false
        )
    }
}

/// Solo http(s) se abre desde la página del artista: un dato mal capturado (`javascript:`, `file:`)
/// no debe llegar a `openURL`.
func enlaceSeguro(_ url: String?) -> URL? {
    let limpio = (url ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    guard !limpio.isEmpty else { return nil }
    let minus = limpio.lowercased()
    guard minus.hasPrefix("https://") || minus.hasPrefix("http://") else { return nil }
    return URL(string: limpio)
}

/// Categorías del API para los filtros de Inicio, con su nombre en español.
enum CategoriaEvento {
    static func nombre(_ clave: String?) -> String {
        switch (clave ?? "").uppercased() {
        case "MUSIC": return "Música"
        case "SPORTS": return "Deportes"
        case "THEATER": return "Teatro"
        case "COMEDY": return "Comedia"
        case "FESTIVAL": return "Festivales"
        case "FAMILY": return "Familiar"
        case "CONFERENCE": return "Conferencias"
        case "ARTS": return "Arte"
        case "OTHER": return "Otros"
        case "": return "Otros"
        default: return clave?.capitalized ?? "Otros"
        }
    }

    static func icono(_ clave: String?) -> String {
        switch (clave ?? "").uppercased() {
        case "MUSIC": return "music.note"
        case "SPORTS": return "sportscourt.fill"
        case "THEATER": return "theatermasks.fill"
        case "COMEDY": return "face.smiling.fill"
        case "FESTIVAL": return "party.popper.fill"
        case "FAMILY": return "figure.2.and.child.holdinghands"
        case "CONFERENCE": return "person.wave.2.fill"
        case "ARTS": return "paintpalette.fill"
        default: return "ticket.fill"
        }
    }
}
