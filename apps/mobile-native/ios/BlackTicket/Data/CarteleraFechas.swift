import Foundation

/// Un evento con varias fechas (gira, temporada) en la cartelera: una sola tarjeta con «N fechas».
/// Port de `unoPorEvento` de Android (`data/CatalogParsing.kt`) y de `onePerEvent` de la web.
enum CarteleraFechas {
    /// Cada serie sale una vez, en el lugar de su primera fecha y con cuántas tiene. Si la primera se agotó,
    /// se enseña la siguiente con boletos. Los eventos sin serie pasan igual.
    static func unoPorEvento(_ eventos: [EventoCatalogo]) -> [EventoCatalogo] {
        func agotado(_ e: EventoCatalogo) -> Bool {
            !e.offers.isEmpty && e.offers.allSatisfy { (o: Oferta) -> Bool in o.agotada }
        }
        var lugar: [String: Int] = [:]
        var cuantas: [String: Int] = [:]
        var salida: [EventoCatalogo] = []
        for e in eventos {
            guard let id = e.seriesId else {
                salida.append(e)
                continue
            }
            cuantas[id, default: 0] += 1
            if let en = lugar[id] {
                if agotado(salida[en]) && !agotado(e) { salida[en] = e }
            } else {
                lugar[id] = salida.count
                salida.append(e)
            }
        }
        return salida.map { (e: EventoCatalogo) -> EventoCatalogo in
            guard let id = e.seriesId else { return e }
            var copia = e
            copia.fechasTotal = max(e.seriesDateCount ?? 0, cuantas[id] ?? 1)
            return copia
        }
    }

    /// «3 fechas» si la tarjeta junta varias; `nil` si es una sola (entonces va el recinto).
    static func fechas(_ evento: EventoCatalogo) -> String? {
        evento.fechasTotal > 1 ? "\(evento.fechasTotal) fechas" : nil
    }
}
