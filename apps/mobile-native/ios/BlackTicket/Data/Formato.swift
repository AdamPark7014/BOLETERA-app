import Foundation

/// Cómo se escriben el dinero y las fechas en toda la app: pesos mexicanos, español de México
/// y hora de la Ciudad de México (la misma que usa el servidor para sus cortes del día).
enum Formato {
    static let zona = TimeZone(identifier: "America/Mexico_City") ?? .current
    static let idioma = Locale(identifier: "es_MX")

    private static let cerrojo = NSLock()
    private static var cacheFechas: [String: DateFormatter] = [:]
    private static var cacheMoneda: [Int: NumberFormatter] = [:]

    // MARK: Dinero

    /// «$1,234.50». Con `centavos: false` y un importe redondo, «$1,234».
    static func moneda(_ valor: Double, centavos: Bool = true) -> String {
        let redondo = valor.rounded() == valor
        let decimales = (!centavos && redondo) ? 0 : 2
        cerrojo.lock(); defer { cerrojo.unlock() }
        let f: NumberFormatter
        if let guardado = cacheMoneda[decimales] {
            f = guardado
        } else {
            f = NumberFormatter()
            f.locale = idioma
            f.numberStyle = .currency
            f.currencyCode = "MXN"
            f.currencySymbol = "$"
            f.minimumFractionDigits = decimales
            f.maximumFractionDigits = decimales
            cacheMoneda[decimales] = f
        }
        return f.string(from: NSNumber(value: valor)) ?? "$\(valor)"
    }

    /// «1,234» (miles con coma).
    static func entero(_ valor: Int) -> String {
        cerrojo.lock(); defer { cerrojo.unlock() }
        let f = NumberFormatter()
        f.locale = idioma
        f.numberStyle = .decimal
        f.maximumFractionDigits = 0
        return f.string(from: NSNumber(value: valor)) ?? String(valor)
    }

    /// «42 %» a partir de 42.3 (ya viene en escala 0–100).
    static func porcentaje(_ valor: Double, decimales: Int = 0) -> String {
        String(format: "%.\(decimales)f %%", locale: idioma, valor)
    }

    // MARK: Fechas

    /// Lee una fecha ISO 8601 del API, con o sin fracciones de segundo.
    static func fecha(_ iso: String?) -> Date? {
        guard let iso, !iso.isEmpty else { return nil }
        let conFracciones = ISO8601DateFormatter()
        conFracciones.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = conFracciones.date(from: iso) { return d }
        let simple = ISO8601DateFormatter()
        simple.formatOptions = [.withInternetDateTime]
        if let d = simple.date(from: iso) { return d }
        // «2026-12-12»: el día solo, a las 12 del día para que la zona horaria no lo mueva.
        if iso.count == 10 {
            let f = DateFormatter()
            f.locale = Locale(identifier: "en_US_POSIX")
            f.timeZone = zona
            f.dateFormat = "yyyy-MM-dd"
            if let d = f.date(from: iso) { return d.addingTimeInterval(12 * 3600) }
        }
        return nil
    }

    private static func formateador(_ plantilla: String) -> DateFormatter {
        cerrojo.lock(); defer { cerrojo.unlock() }
        if let f = cacheFechas[plantilla] { return f }
        let f = DateFormatter()
        f.locale = idioma
        f.timeZone = zona
        f.setLocalizedDateFormatFromTemplate(plantilla)
        cacheFechas[plantilla] = f
        return f
    }

    /// «12 dic».
    static func diaMes(_ iso: String?) -> String {
        guard let d = fecha(iso) else { return "" }
        return formateador("d MMM").string(from: d).replacingOccurrences(of: ".", with: "")
    }

    /// «sáb 12 dic · 9:00 p. m.»
    static func fechaHora(_ iso: String?) -> String {
        guard let d = fecha(iso) else { return "Fecha por confirmar" }
        let dia = formateador("EEE d MMM").string(from: d).replacingOccurrences(of: ".", with: "")
        let hora = formateador("h:mm a").string(from: d)
        return "\(dia) · \(hora)"
    }

    /// «sábado 12 de diciembre de 2026».
    static func fechaLarga(_ iso: String?) -> String {
        guard let d = fecha(iso) else { return "" }
        return formateador("EEEE d MMMM yyyy").string(from: d)
    }

    /// «9:41 p. m.»
    static func hora(_ d: Date) -> String {
        formateador("h:mm a").string(from: d)
    }

    /// «9:41 p. m.» a partir de un texto ISO.
    static func hora(iso: String?) -> String {
        guard let d = fecha(iso) else { return "" }
        return hora(d)
    }

    /// Inicio del día de hoy en México, para pedir «ventas de hoy» al API.
    static func inicioDeHoy(ahora: Date = Date()) -> Date {
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = zona
        return calendario.startOfDay(for: ahora)
    }

    /// ISO 8601 con fracciones, en UTC: lo que espera el API en `from` y `to`.
    static func iso(_ d: Date) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.string(from: d)
    }

    /// Tiempo restante «m:ss».
    static func minutosSegundos(_ segundos: Int) -> String {
        let s = max(0, segundos)
        return String(format: "%d:%02d", s / 60, s % 60)
    }
}
