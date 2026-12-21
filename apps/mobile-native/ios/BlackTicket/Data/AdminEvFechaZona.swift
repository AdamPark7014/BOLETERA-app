import Foundation

// Las fechas de un evento se dicen en la hora de SU recinto (Tijuana o Cancún no son Ciudad de México), no en la del teléfono ni en la de
// México por omisión. Es la gemela de `packages/shared/src/event-time.ts` (`resolveVenueZone`, `zoneCity`, `zoneNote`) que ya usan la
// web y Android:
//   - la zona es la del EVENTO (`timezone`: la que ya imprimen el correo, el PDF y el manifiesto de la puerta); solo si falta o no es válida,
//     la de su recinto (`venue.timezone`); si ninguna sirve, America/Mexico_City (`eventTimeZone`);
//   - junto a la hora, si la zona no marca la misma hora que Ciudad de México (por el desfase, no por el nombre), va «Hora de Cancún»;
//   - «hoy» y «mañana» se cuentan por día de calendario en esa zona, no por bloques de 24 horas.

extension AdminEvFecha {

    /// Los nombres con tilde y espacios de las ciudades que `America/<Ciudad>` escribe de otra forma (los mismos de la web).
    private static let nombresDeCiudad: [String: String] = [
        "Mexico_City": "Ciudad de México", "Cancun": "Cancún", "Merida": "Mérida", "Mazatlan": "Mazatlán",
        "Bogota": "Bogotá", "Asuncion": "Asunción", "Sao_Paulo": "São Paulo", "Tijuana": "Tijuana",
        "Monterrey": "Monterrey", "Chihuahua": "Chihuahua", "Hermosillo": "Hermosillo", "Matamoros": "Matamoros",
        "Ojinaga": "Ojinaga", "Bahia_Banderas": "Bahía de Banderas", "Ciudad_Juarez": "Ciudad Juárez",
        "Los_Angeles": "Los Ángeles", "New_York": "Nueva York", "Havana": "La Habana", "Panama": "Panamá", "Lima": "Lima",
    ]

    /// La zona de un evento: la suya (`timezone`); si falta o no existe, la de su recinto; si tampoco, la de Ciudad de México. Una zona
    /// del recinto NO sustituye en silencio a la del evento: cambiaría la hora impresa de boletos ya vendidos.
    static func idDeLaZonaDelEvento(recinto: String?, evento: String?) -> String {
        for candidata in [evento, recinto] {
            let limpia: String = (candidata ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if !limpia.isEmpty, TimeZone(identifier: limpia) != nil { return limpia }
        }
        return zonaPorOmision
    }

    /// «México» para la zona de la plataforma; para las demás, su ciudad («Cancún»).
    static func etiquetaDeZona(_ id: String?) -> String {
        let identificador: String = zona(id).identifier
        return identificador == zonaPorOmision ? "México" : ciudadDeLaZona(identificador)
    }

    /// El aviso cuando la zona guardada en el evento NO equivale a la de su recinto (dos nombres que dan la misma hora todo el año, como
    /// Ciudad de México y Monterrey, no cuentan): se compara el desfase el día del evento y medio año después. `nil` si no hay nada que revisar.
    static func avisoDeZona(zonaDelEvento: String?, zonaDelRecinto: String?, inicio: Date?) -> String? {
        let propia: String = (zonaDelEvento ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let delRecinto: String = (zonaDelRecinto ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !propia.isEmpty, !delRecinto.isEmpty, propia != delRecinto,
              let a = TimeZone(identifier: propia), let b = TimeZone(identifier: delRecinto) else { return nil }
        let empieza: Date = inicio ?? Date()
        let despues: Date = empieza.addingTimeInterval(183 * 86_400)
        let igual: Bool = a.secondsFromGMT(for: empieza) == b.secondsFromGMT(for: empieza)
            && a.secondsFromGMT(for: despues) == b.secondsFromGMT(for: despues)
        if igual { return nil }
        return "La hora está en zona de \(etiquetaDeZona(propia)) y el recinto es de \(etiquetaDeZona(delRecinto)). Revísala."
    }

    /// «Cancún» para `America/Cancun`; «Ciudad de México» para la de la plataforma.
    static func ciudadDeLaZona(_ id: String?) -> String {
        let identificador: String = zona(id).identifier
        let ultimo: String = identificador.split(separator: "/").last.map { (s: Substring) -> String in String(s) } ?? identificador
        return nombresDeCiudad[ultimo] ?? ultimo.replacingOccurrences(of: "_", with: " ")
    }

    /// «Hora de Cancún» junto a una hora cuando la zona NO marca la misma hora que la Ciudad de México; `nil` si la marca (no hace falta
    /// decir nada). Se decide por el desfase en la fecha del evento y medio año antes y después, no por el nombre, igual que el resto de la
    /// app y Android: Monterrey y Mérida llevan el mismo reloj que la Ciudad de México y no dicen nada; Cancún y Tijuana sí.
    static func notaDeZona(_ id: String?, en fecha: Date? = nil) -> String? {
        let z: TimeZone = zona(id)
        guard Formato.esOtraZona(z, en: fecha) else { return nil }
        return "Hora de \(ciudadDeLaZona(z.identifier))"
    }

    /// El número del día de calendario de un instante en esa zona: dos instantes del mismo día de ahí dan el mismo número.
    static func numeroDeDia(_ instante: Date, zonaId: String?) -> Int {
        let z: TimeZone = zona(zonaId)
        return Int(((instante.timeIntervalSince1970 + Double(z.secondsFromGMT(for: instante))) / 86_400).rounded(.down))
    }

    /// Días de calendario, en la zona del recinto, entre `ahora` y el inicio (0 = hoy, 1 = mañana); `nil` si no hay fecha.
    static func diasHasta(_ iso: String?, ahora: Date, zonaId: String?) -> Int? {
        guard let inicio = instante(iso) else { return nil }
        return numeroDeDia(inicio, zonaId: zonaId) - numeroDeDia(ahora, zonaId: zonaId)
    }

    /// «hoy», «mañana», «en 3 días» según el día de calendario del recinto; vacío si no hay fecha.
    static func cuandoEs(_ iso: String?, ahora: Date, zonaId: String?) -> String {
        guard let dias = diasHasta(iso, ahora: ahora, zonaId: zonaId) else { return "" }
        return Formato.cuandoEmpieza(dias)
    }

    /// Las piezas de la fecha de un evento en la hora de su recinto: «sáb 14 dic», «8:00 p. m.» y, fuera de Ciudad de México,
    /// «Hora de Cancún». Vacío si la fecha falta o no se entiende.
    static func piezasDeFechaYHora(_ iso: String?, zonaId: String?) -> [String] {
        guard Formato.fecha(iso) != nil else { return [] }
        var piezas: [String] = Formato.fechaHora(iso, zona: zona(zonaId))
            .components(separatedBy: " · ")
            .map { (s: String) -> String in s.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { (s: String) -> Bool in !s.isEmpty }
        if let nota = notaDeZona(zonaId, en: Formato.fecha(iso)) { piezas.append(nota) }
        return piezas
    }
}
