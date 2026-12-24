import Foundation

/// Una fecha de un evento con varias (`dates` de `GET discovery/events/:slug`): abre su propia ficha, con su recinto y sus precios.
/// Port de `FechaEvento` de Android (`data/BuyerApi.kt`) y del selector de la web (`DateSwitcher.tsx`).
struct FechaEvento: Identifiable, Hashable {
    let id: String
    let slug: String
    let startsAt: String?
    let timezone: String?
    let venueName: String?
    let city: String?
    /// «Nueva fecha», «Última fecha», «Función especial»; `nil` = sin marca.
    let mark: String?
    let soldOut: Bool
}

extension FechaEvento: Decodable {
    enum CodingKeys: String, CodingKey { case id, slug, startsAt, timezone, venue, mark, soldOut }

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
        guard let id = c.texto(.id) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Fecha sin id"))
        }
        let recinto = c.objeto(.venue, de: Recinto.self)
        self.init(
            id: id,
            slug: c.texto(.slug) ?? id,
            startsAt: c.texto(.startsAt),
            timezone: c.texto(.timezone),
            venueName: recinto?.name,
            city: recinto?.city,
            mark: c.texto(.mark),
            soldOut: c.booleano(.soldOut) ?? false
        )
    }
}

/// Lo que dice cada opción de «Elige tu fecha».
enum FechasDelEvento {
    /// Hay de dónde elegir: dos fechas o más.
    static func hayVarias(_ evento: EventoCatalogo) -> Bool { evento.fechas.count > 1 }

    /// «sáb 9 ene · 9:00 p. m.», en la hora del recinto de esa fecha.
    static func cuando(_ f: FechaEvento) -> String {
        // «Sáb 9 ene · 20:00»: la misma hora de 24 h que la tarjeta de cuándo y dónde de arriba y que Android.
        let texto = CompradorLogica.diaYHora(f.startsAt, zona: Formato.zonaDelEvento(f.timezone))
        return texto.isEmpty ? "Fecha por confirmar" : texto
    }

    /// «Auditorio GNP, Puebla»; vacío si no llegó el recinto.
    static func donde(_ f: FechaEvento) -> String {
        [f.venueName, f.city]
            .compactMap { (t: String?) -> String? in
                let limpio = t?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                return limpio.isEmpty ? nil : limpio
            }
            .joined(separator: ", ")
    }

    /// «Agotado» manda sobre la marca del promotor; `nil` si no hay nada que decir.
    static func nota(_ f: FechaEvento) -> String? {
        if f.soldOut { return "Agotado" }
        let marca = f.mark?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return marca.isEmpty ? nil : marca
    }

    /// Lo que lee VoiceOver: «Fecha actual. sáb 9 ene · 9:00 p. m., Auditorio, Puebla. Agotado».
    static func etiquetaAccesible(_ f: FechaEvento, actual: Bool) -> String {
        var partes: [String] = [cuando(f)]
        let lugar = donde(f)
        if !lugar.isEmpty { partes.append(lugar) }
        if let n = nota(f) { partes.append(n) }
        let texto = partes.joined(separator: ". ")
        return actual ? "Fecha que estás viendo. " + texto : texto
    }
}
