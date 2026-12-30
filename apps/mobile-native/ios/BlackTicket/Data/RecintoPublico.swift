import Foundation

/// La página pública de un recinto: `GET discovery/venues/{slug}`. Port de Android: `data/RecintoPublico.kt`.
struct RecintoPublico: Hashable {
    /// Para seguirlo (`me/follows/VENUE/:id`).
    let id: String?
    let slug: String
    let nombre: String
    let descripcion: String?
    let direccion: String?
    let ciudad: String?
    let telefono: String?
    let sitio: URL?
    let imagen: String?
    /// Horario de taquilla; `nil` = solo venta en línea.
    let horarioTaquilla: String?
    let lugares: Int?
    let latitud: Double?
    let longitud: Double?
    /// Próximos eventos, uno por evento aunque tenga varias fechas.
    let eventos: [EventoCatalogo]
    /// El id del evento con cuyo mapa se ve el recinto en 3D; `nil` si no tiene plano a la vista.
    let eventoDel3D: String?
    /// Sin función con plano: el plano en uso del recinto (`GET discovery/plans/{layoutId}`).
    let planoSinEvento: String?

    var tiene3D: Bool { eventoDel3D != nil || planoSinEvento != nil }

    /// De dónde sale su mapa: el de su próximo evento o, sin funciones, el plano en uso.
    var rutaDelMapa: String? {
        if let eventoDel3D { return "inventory/\(ApiComprador.segmento(eventoDel3D))/map" }
        if let planoSinEvento { return "discovery/plans/\(ApiComprador.segmento(planoSinEvento))" }
        return nil
    }

    /// «Puebla · 5,800 lugares», saltando lo que falte.
    var linea: String {
        var partes: [String] = []
        if let ciudad { partes.append(ciudad) }
        if let lugares, lugares > 0 { partes.append(V4EventoLogica.miles(lugares) + " lugares") }
        return partes.joined(separator: " · ")
    }

    /// `tel:` solo con dígitos y «+»; `nil` si no hay número.
    var urlTelefono: URL? {
        let limpio: String = (telefono ?? "").filter { (c: Character) -> Bool in c.isASCII && (c.isNumber || c == "+") }
        return limpio.isEmpty ? nil : URL(string: "tel:" + limpio)
    }

    /// `nil` si la respuesta no trae un recinto (el servidor contesta `null` cuando no lo conoce).
    static func leer(_ datos: Data) -> RecintoPublico? {
        try? JSONDecoder().decode(RecintoPublico.self, from: datos)
    }
}

extension RecintoPublico: Decodable {
    private struct Plano: Decodable {
        let eventId: String?
        let layoutId: String?
    }

    enum CodingKeys: String, CodingKey {
        case id, slug, name, description, address, city, phone, website, image, boxOfficeHours, totalCapacity
        case latitude, longitude, events, plans
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let nombre = c.texto(.name), let slug = c.texto(.slug) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Recinto incompleto"))
        }
        let lugares: Int = c.entero(.totalCapacity) ?? 0
        let planos: [Plano] = c.lista(.plans, de: Plano.self)
        let evento: String? = planos.compactMap { (p: Plano) -> String? in p.eventId }.first
        let plano: String? = planos.compactMap { (p: Plano) -> String? in p.layoutId }.first
        self.init(
            id: c.texto(.id),
            slug: slug,
            nombre: nombre,
            descripcion: c.texto(.description),
            direccion: c.texto(.address),
            ciudad: c.texto(.city),
            telefono: c.texto(.phone),
            sitio: enlaceSeguro(c.texto(.website)),
            imagen: c.texto(.image),
            horarioTaquilla: c.texto(.boxOfficeHours),
            lugares: lugares > 0 ? lugares : nil,
            latitud: c.numero(.latitude),
            longitud: c.numero(.longitude),
            eventos: CarteleraFechas.unoPorEvento(c.lista(.events, de: EventoCatalogo.self)),
            eventoDel3D: evento,
            planoSinEvento: evento == nil ? plano : nil
        )
    }
}
