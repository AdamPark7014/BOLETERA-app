import Foundation

/// La hora de un evento se lee en la zona de SU recinto (Cancún, Tijuana, Madrid...), nunca en la del teléfono ni en la de México
/// por costumbre: quien ve desde Madrid un show de Cancún debe leer lo que marca el reloj de Cancún. Es la gemela de
/// `packages/shared/src/event-time.ts` (`eventTimeZone`, `zoneCity`, `zoneNote`) y de `apps/web/lib/tienda/zona.ts`.
///
/// Reglas:
/// - La zona del evento es la que manda el API (`timezone` del evento y, si falta, la de su recinto). Si falta o no existe, la de
///   la Ciudad de México (`Formato.zona`), la misma que usa el servidor para sus cortes del día.
/// - Con la hora de la Ciudad de México no se escribe nada de más. Con cualquier otra, junto a la hora va «hora de Cancún». Se compara
///   el DESFASE y no el nombre (igual que Android, `ZonaDelEvento.esComoCdmx`): Monterrey y Mérida llevan el reloj de la Ciudad de
///   México y no necesitan nota; Cancún y Tijuana sí.
/// - El resultado no depende de la zona del teléfono (ni de `TZ`): todas las funciones reciben su zona explícita.
extension Formato {

    /// Ciudad con acento y nombre en español de las zonas más usadas; las demás salen del último tramo del identificador.
    private static let ciudadesPorZona: [String: String] = [
        "Mexico_City": "Ciudad de México", "Cancun": "Cancún", "Merida": "Mérida", "Mazatlan": "Mazatlán",
        "Bogota": "Bogotá", "Asuncion": "Asunción", "Sao_Paulo": "São Paulo", "Tijuana": "Tijuana",
        "Monterrey": "Monterrey", "Chihuahua": "Chihuahua", "Hermosillo": "Hermosillo", "Matamoros": "Matamoros",
        "Ojinaga": "Ojinaga", "Bahia_Banderas": "Bahía de Banderas", "Ciudad_Juarez": "Ciudad Juárez",
        "Los_Angeles": "Los Ángeles", "New_York": "Nueva York", "Havana": "La Habana", "Panama": "Panamá", "Lima": "Lima",
    ]

    /// La zona en que se lee un evento: la del identificador IANA que dice el API; la de la Ciudad de México si falta o no existe.
    static func zonaDelEvento(_ id: String?) -> TimeZone {
        let limpio: String = id?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if limpio.isEmpty { return zona }
        return TimeZone(identifier: limpio) ?? zona
    }

    /// `true` cuando el reloj del recinto NO es el de la Ciudad de México: ahí hay que decir «hora de Cancún». Compara el desfase
    /// contra la Ciudad de México en la fecha del evento y medio año antes y después (así un recinto con horario de verano, como
    /// Tijuana, cuenta como otra hora todo el año, y uno con el mismo reloj, como Monterrey o Mérida, no). Sin fecha usa la de hoy.
    static func esOtraZona(_ z: TimeZone, en fecha: Date? = nil) -> Bool {
        let referencia: Date = fecha ?? Date()
        let medioAnio: TimeInterval = 182 * 24 * 60 * 60
        for corrimiento in [0, medioAnio, -medioAnio] {
            let momento: Date = referencia.addingTimeInterval(corrimiento)
            if z.secondsFromGMT(for: momento) != zona.secondsFromGMT(for: momento) { return true }
        }
        return false
    }

    /// «America/Cancun» → «Cancún»; «Europe/Madrid» → «Madrid».
    static func ciudadDeLaZona(_ z: TimeZone) -> String {
        let ultimo: String = z.identifier.split(separator: "/").last.map(String.init) ?? z.identifier
        return ciudadesPorZona[ultimo] ?? ultimo.replacingOccurrences(of: "_", with: " ")
    }

    /// El aviso que va junto a una hora cuando el recinto no es de la Ciudad de México: «hora de Cancún». `nil` en México.
    static func notaDeZona(_ z: TimeZone, en fecha: Date? = nil) -> String? {
        esOtraZona(z, en: fecha) ? "hora de " + ciudadDeLaZona(z) : nil
    }

    /// Lo mismo a partir del identificador que manda el API.
    static func notaDeZona(id: String?, en fecha: Date? = nil) -> String? {
        notaDeZona(zonaDelEvento(id), en: fecha)
    }

    /// «sáb 12 dic · 9:00 p. m.» en la hora del recinto, y «· hora de Cancún» detrás si no es la de la Ciudad de México.
    /// «Fecha por confirmar» (sin nota) si el API no trae la fecha.
    static func fechaHoraDelEvento(_ iso: String?, zonaId: String?, conNota: Bool = true) -> String {
        let z: TimeZone = zonaDelEvento(zonaId)
        let base: String = fechaHora(iso, zona: z)
        guard conNota, let instante = fecha(iso), let nota = notaDeZona(z, en: instante) else { return base }
        return base + " · " + nota
    }

    /// «9:00 p. m.» en la hora del recinto, con «hora de Cancún» detrás si hace falta. Vacío si no hay fecha.
    static func horaDelEvento(_ iso: String?, zonaId: String?, conNota: Bool = false) -> String {
        let z: TimeZone = zonaDelEvento(zonaId)
        guard let d = fecha(iso) else { return "" }
        let base: String = hora(d, zona: z)
        guard conNota, let nota = notaDeZona(z, en: d) else { return base }
        return base + " · " + nota
    }
}

extension String {
    /// «Vie 1 ene · 20:00»: la fecha que abre renglón empieza con mayúscula; a media frase se deja como viene.
    var conInicialMayuscula: String {
        guard let primera = first else { return self }
        return String(primera).uppercased(with: Formato.idioma) + String(dropFirst())
    }
}
