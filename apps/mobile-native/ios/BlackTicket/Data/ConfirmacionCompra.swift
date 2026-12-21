import Foundation

// Lo que dice la pantalla de «¡Listo!» después de pagar, y el archivo de calendario que se ofrece ahí.
//
// Antes la confirmación era un palomita con dos botones y media pantalla vacía: no decía qué compraste, cuándo, dónde ni cuánto
// pagaste. Aquí se arma ese resumen (puro, sin pantalla, para probarlo) con lo que la compra ya tiene: la ficha del evento, la zona
// y los lugares apartados, el total que cotizó el servidor y el folio de la orden. Nada se recalcula: si el total no se conoce, no
// se inventa.

/// El resumen de una compra pagada.
struct ResumenDeConfirmacion: Equatable {
    /// El nombre del evento.
    let evento: String
    /// «sáb 12 dic · 9:00 p. m.»; «Fecha por confirmar» si el API no la trae.
    let cuando: String
    /// «Teatro Degollado · Guadalajara»; `nil` si no hay recinto.
    let donde: String?
    /// «2 boletos · Platea».
    let boletos: String
    /// «Fila A · Asiento 3, Fila A · Asiento 4»; `nil` si la zona no tiene lugares numerados.
    let lugares: String?
    /// «$1,965.60»; `nil` si no se conoce el total (no se inventa).
    let total: String?
    /// El folio de la orden (para soporte y para abrir la orden en «Mis boletos»).
    let folio: String?

    /// Los lugares que se enumeran antes de resumir («y 3 más»).
    static let lugaresVisibles = 6

    static func armar(
        apartado: CompraApartado,
        total: Double?,
        totalDeLaOrden: String?,
        folio: String?
    ) -> ResumenDeConfirmacion {
        let evento = apartado.evento
        let ubicacion: String? = {
            let partes = [evento.venueName, evento.city]
                .compactMap { (p: String?) -> String? in
                    let limpio = p?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                    return limpio.isEmpty ? nil : limpio
                }
            if partes.isEmpty { return nil }
            // «Guadalajara · Guadalajara»: si el recinto ya trae la ciudad, no se repite.
            if partes.count == 2, partes[0].localizedCaseInsensitiveContains(partes[1]) { return partes[0] }
            return partes.joined(separator: " · ")
        }()
        return ResumenDeConfirmacion(
            evento: evento.title,
            cuando: Formato.fechaHoraDelEvento(evento.startsAt, zonaId: evento.timezone),
            donde: ubicacion,
            boletos: apartado.resumen,
            lugares: resumirLugares(apartado.etiquetasLugares),
            total: textoDelTotal(total ?? totalDeOrden(totalDeLaOrden)),
            folio: limpiar(folio)
        )
    }

    /// «Fila A · Asiento 3, Fila A · Asiento 4»; con más de `lugaresVisibles`, «… y 3 más». `nil` si no hay.
    static func resumirLugares(_ etiquetas: [String]) -> String? {
        let limpias = etiquetas.map { (e: String) -> String in e.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { (e: String) -> Bool in !e.isEmpty }
        if limpias.isEmpty { return nil }
        if limpias.count <= lugaresVisibles { return limpias.joined(separator: ", ") }
        let resto = limpias.count - lugaresVisibles
        return limpias.prefix(lugaresVisibles).joined(separator: ", ") + " y \(resto) más"
    }

    /// `totalAmount` de la orden viene como texto («1965.60»).
    static func totalDeOrden(_ texto: String?) -> Double? {
        guard let limpio = limpiar(texto) else { return nil }
        guard let valor = Double(limpio.replacingOccurrences(of: ",", with: "")), valor.isFinite, valor > 0 else { return nil }
        return valor
    }

    private static func textoDelTotal(_ valor: Double?) -> String? {
        guard let valor, valor.isFinite, valor > 0 else { return nil }
        return Formato.precio(valor)
    }

    private static func limpiar(_ texto: String?) -> String? {
        let t = texto?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return t.isEmpty ? nil : t
    }
}

/// El archivo `.ics` de «Agregar al calendario»: se comparte con la hoja del sistema, así que no pide permiso del calendario.
enum ArchivoCalendario {

    /// Duración que se le pone al evento cuando el API no dice cuándo termina.
    static let duracionPorOmision: TimeInterval = 3 * 3600

    /// El contenido (RFC 5545) de un evento de calendario. Las fechas van en UTC (el instante exacto: el calendario del teléfono lo
    /// pone en SU hora, sea cual sea la zona del recinto); los saltos de renglón son `\r\n`. Con la `zona` de un recinto que no es de la
    /// Ciudad de México, la descripción dice además la hora en la que empieza allá: «Empieza a las 8:00 p. m. (hora de Cancún)».
    static func contenido(
        titulo: String,
        inicio: Date,
        fin: Date? = nil,
        lugar: String? = nil,
        notas: String? = nil,
        identificador: String,
        creado: Date = Date(),
        zona: TimeZone? = nil
    ) -> String {
        let termina = fin ?? inicio.addingTimeInterval(duracionPorOmision)
        let notas: String? = notasConHoraDelRecinto(notas, inicio: inicio, zona: zona)
        var lineas: [String] = [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//Black Ticket//Boletos//ES",
            "CALSCALE:GREGORIAN",
            "METHOD:PUBLISH",
            "BEGIN:VEVENT",
            "UID:" + escapar(identificador) + "@blackticket",
            "DTSTAMP:" + fechaUtc(creado),
            "DTSTART:" + fechaUtc(inicio),
            "DTEND:" + fechaUtc(termina),
            "SUMMARY:" + escapar(titulo),
        ]
        if let lugar, !lugar.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            lineas.append("LOCATION:" + escapar(lugar))
        }
        if let notas, !notas.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            lineas.append("DESCRIPTION:" + escapar(notas))
        }
        // Un aviso una hora antes: el boleto está en el teléfono, solo falta llegar a tiempo.
        lineas += ["BEGIN:VALARM", "TRIGGER:-PT1H", "ACTION:DISPLAY", "DESCRIPTION:" + escapar(titulo), "END:VALARM"]
        lineas += ["END:VEVENT", "END:VCALENDAR"]
        return lineas.map(plegar).joined(separator: "\r\n") + "\r\n"
    }

    /// Las notas del calendario más la hora de reloj del recinto cuando éste no es de la Ciudad de México.
    static func notasConHoraDelRecinto(_ notas: String?, inicio: Date, zona: TimeZone?) -> String? {
        guard let zona, let nota = Formato.notaDeZona(zona, en: inicio) else { return notas }
        let linea: String = "Empieza a las " + Formato.hora(inicio, zona: zona) + " (" + nota + ")"
        let base: String = (notas ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return base.isEmpty ? linea : base + " · " + linea
    }

    /// El nombre del archivo: sin barras ni caracteres que el sistema de archivos no acepte, y con tope de largo.
    static func nombreDeArchivo(_ titulo: String) -> String {
        let prohibidos = CharacterSet(charactersIn: "/\\:*?\"<>|\n\r\t")
        let base = titulo.components(separatedBy: prohibidos).joined(separator: " ")
            .split(separator: " ").joined(separator: " ")
        let corto = String(base.prefix(60)).trimmingCharacters(in: .whitespaces)
        return (corto.isEmpty ? "Evento" : corto) + ".ics"
    }

    // MARK: Interno

    /// `20261212T210000Z`.
    static func fechaUtc(_ fecha: Date) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "yyyyMMdd'T'HHmmss'Z'"
        return f.string(from: fecha)
    }

    /// Texto de iCalendar: la diagonal inversa, la coma, el punto y coma y el salto de renglón se escapan.
    static func escapar(_ texto: String) -> String {
        texto
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: ";", with: "\\;")
            .replacingOccurrences(of: ",", with: "\\,")
            .replacingOccurrences(of: "\r\n", with: "\\n")
            .replacingOccurrences(of: "\n", with: "\\n")
            .replacingOccurrences(of: "\r", with: "\\n")
    }

    /// RFC 5545: un renglón no pasa de 75 octetos; el resto sigue en el renglón siguiente con un espacio al inicio.
    static func plegar(_ linea: String) -> String {
        var salida: [String] = []
        var actual = ""
        var octetos = 0
        for caracter in linea {
            let largo = String(caracter).utf8.count
            // El primer renglón admite 75 octetos; los de continuación 74 (el espacio inicial cuenta).
            let tope = salida.isEmpty ? 75 : 74
            if octetos + largo > tope {
                salida.append(actual)
                actual = ""
                octetos = 0
            }
            actual.append(caracter)
            octetos += largo
        }
        salida.append(actual)
        return salida.joined(separator: "\r\n ")
    }
}
