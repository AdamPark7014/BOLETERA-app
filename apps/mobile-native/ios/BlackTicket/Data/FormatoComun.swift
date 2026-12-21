import Foundation

/// Reglas comunes del equipo y del comprador: porcentajes, boletos y el calendario de la Ciudad de México.
/// Gemelas de `FormatoEquipo` de Android (`data/EquipoComun.kt`). Una sola función por cosa: así un mismo evento
/// no sale 43 % en una pestaña y 44 % en otra, y «hoy» no cambia según el reloj del teléfono.
extension Formato {

    // MARK: Porcentajes

    /// LA función de porcentaje de la app: entero redondeado (nunca truncado), 0 si no hay total.
    static func pct(parte: Int, total: Int) -> Int {
        total <= 0 ? 0 : pct(Double(parte) * 100.0 / Double(total))
    }

    /// El mismo redondeo para un porcentaje que ya viene calculado (0 a 100).
    static func pct(_ valor: Double) -> Int {
        if valor.isNaN { return 0 }
        return min(100, max(0, Int(valor.rounded(.toNearestOrAwayFromZero))))
    }

    /// «42 %».
    static func pctTexto(_ pct: Int) -> String { "\(pct) %" }

    /// «▲ 12 %» o «▼ 8 %»; `nil` cuando no hay con qué comparar.
    static func variacion(_ pct: Double?) -> String? {
        guard let pct, !pct.isNaN else { return nil }
        let flecha = pct >= 0 ? "▲" : "▼"
        return "\(flecha) \(Int(abs(pct).rounded(.toNearestOrAwayFromZero))) %"
    }

    /// «1 boleto» / «3 boletos».
    static func boletos(_ n: Int) -> String { n == 1 ? "1 boleto" : "\(entero(n)) boletos" }

    // MARK: Calendario de México

    /// Calendario gregoriano en la zona de la Ciudad de México.
    static var calendarioMx: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zona
        c.locale = idioma
        return c
    }

    /// Calendario gregoriano en la zona que se pida (la del recinto de un evento); sin zona, el de la Ciudad de México.
    static func calendario(_ z: TimeZone?) -> Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = z ?? zona
        c.locale = idioma
        return c
    }

    /// Las 00:00 en la Ciudad de México de hace `diasAtras` días (0 = hoy).
    static func inicioDelDiaMx(_ ahora: Date, diasAtras: Int = 0) -> Date {
        let c = calendarioMx
        let base = c.date(byAdding: .day, value: -diasAtras, to: ahora) ?? ahora
        return c.startOfDay(for: base)
    }

    /// El mismo instante de hace `diasAtras` días en la Ciudad de México («ayer a esta hora»).
    static func mismaHoraHaceMx(_ ahora: Date, diasAtras: Int) -> Date {
        calendarioMx.date(byAdding: .day, value: -diasAtras, to: ahora) ?? ahora
    }

    /// Número de día del calendario de México (o de la `zona` que se pida, la del recinto): dos instantes del mismo día dan el
    /// mismo número.
    static func diaDelCalendarioMx(_ d: Date, zona z: TimeZone? = nil) -> Int {
        let tz: TimeZone = z ?? zona
        return Int(((d.timeIntervalSince1970 + Double(tz.secondsFromGMT(for: d))) / 86_400).rounded(.down))
    }

    /// «2026-12-12»: el día en la Ciudad de México o en la `zona` que se pida (no el de UTC).
    static func fechaIsoDelDiaMx(_ d: Date, zona z: TimeZone? = nil) -> String {
        let c = calendario(z).dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// Hora (0 a 23) en la Ciudad de México o en la `zona` que se pida.
    static func horaDelDiaMx(_ d: Date, zona z: TimeZone? = nil) -> Int {
        calendario(z).component(.hour, from: d)
    }

    /// Días de calendario de México (o de la `zona` del recinto) entre `ahora` y el inicio del evento (0 = hoy, 1 = mañana).
    /// Se restan fechas, no bloques de 24 h: un evento de hoy a las 20:00 es «hoy» desde las 00:01.
    static func diasDeCalendarioHasta(_ iso: String?, ahora: Date, zona z: TimeZone? = nil) -> Int? {
        guard let d = fecha(iso) else { return nil }
        return diaDelCalendarioMx(d, zona: z) - diaDelCalendarioMx(ahora, zona: z)
    }

    /// «hoy», «mañana» o «en 3 días» a partir de días de calendario ya contados.
    static func cuandoEmpieza(_ dias: Int) -> String {
        switch dias {
        case 0: return "hoy"
        case 1: return "mañana"
        case -1: return "ayer"
        case ..<(-1): return "hace \(-dias) días"
        default: return "en \(dias) días"
        }
    }

    // MARK: Textos de fecha en hora de México

    private static let cerrojoComun = NSLock()
    private static var cacheComun: [String: DateFormatter] = [:]

    private static func fmt(_ patron: String, zona z: TimeZone? = nil) -> DateFormatter {
        cerrojoComun.lock(); defer { cerrojoComun.unlock() }
        let clave = patron + "|" + (z?.identifier ?? "mx")
        if let f = cacheComun[clave] { return f }
        let f = DateFormatter()
        f.locale = idioma
        f.timeZone = z ?? zona
        f.dateFormat = patron
        cacheComun[clave] = f
        return f
    }

    private static func sinPuntos(_ s: String) -> String { s.replacingOccurrences(of: ".", with: "") }

    /// «sábado»: el nombre del día de la semana en México.
    static func nombreDiaMx(_ d: Date) -> String { fmt("EEEE").string(from: d) }

    /// «domingo 13 de diciembre»: la fecha de hoy para el encabezado.
    static func fechaLargaMx(_ d: Date) -> String { fmt("EEEE d 'de' MMMM").string(from: d) }

    /// «14:32» en hora de México.
    static func horaMx(_ d: Date) -> String { fmt("HH:mm").string(from: d) }

    /// «sáb 14 dic · 20:00» en hora de México (o en la `zona` del recinto del evento); vacío si no hay fecha.
    static func fechaEvento(_ iso: String?, zona z: TimeZone? = nil) -> String {
        guard let d = fecha(iso) else { return "" }
        return sinPuntos(fmt("EEE d MMM '·' HH:mm", zona: z).string(from: d))
    }

    /// Día y mes por separado para el cuadrito de fecha: «14» y «DIC» (en México o en la `zona` del recinto).
    static func diaYMes(_ iso: String?, zona z: TimeZone? = nil) -> (dia: String, mes: String)? {
        guard let d = fecha(iso) else { return nil }
        let dia = fmt("d", zona: z).string(from: d)
        let mes = sinPuntos(fmt("MMM", zona: z).string(from: d)).uppercased(with: idioma)
        return (dia, mes)
    }

    /// De «2026-12-12» (día de México que manda el API) a «vie 12 dic».
    static func diaCorto(_ dia: String) -> String {
        let utc = TimeZone(identifier: "UTC") ?? .current
        guard let d = fmt("yyyy-MM-dd", zona: utc).date(from: String(dia.prefix(10))) else { return dia }
        return sinPuntos(fmt("EEE d MMM", zona: utc).string(from: d))
    }
}
