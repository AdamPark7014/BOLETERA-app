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

    /// Una sola regla para el dinero de toda la interfaz: «$1,600» si son pesos exactos y «$1,234.50» si lleva
    /// centavos. `decimales` fuerza esa cantidad (solo para columnas contables). Siempre pesos mexicanos.
    /// Es la gemela de `FormatoEquipo.pesos` de Android.
    static func pesos(_ valor: Double, decimales: Int? = nil) -> String {
        let centavos = (valor * 100).rounded()
        let exactos = abs(valor * 100 - centavos) < 1e-6 && centavos.truncatingRemainder(dividingBy: 100) == 0
        let d = decimales ?? (exactos ? 0 : 2)
        cerrojo.lock(); defer { cerrojo.unlock() }
        let f: NumberFormatter
        if let guardado = cacheMoneda[d] {
            f = guardado
        } else {
            f = NumberFormatter()
            f.locale = idioma
            f.numberStyle = .currency
            f.currencyCode = "MXN"
            f.currencySymbol = "$"
            f.minimumFractionDigits = d
            f.maximumFractionDigits = d
            cacheMoneda[d] = f
        }
        return f.string(from: NSNumber(value: valor)) ?? "$\(valor)"
    }

    /// EL formateador de precios del comprador: «$983.00», «$982.80», «$1,965.60». SIEMPRE con centavos (MAPA-R4-03): con
    /// cargos e IVA incluidos los precios casi nunca son redondos, y «$558» junto a «$1,227.60» en la misma pantalla eran dos
    /// formatos para lo mismo (ficha, mapa, barra de compra, desglose y pago comparten esta regla).
    static func precio(_ valor: Double) -> String {
        return pesos(valor, decimales: 2)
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

    private static func formateador(_ plantilla: String, zona z: TimeZone? = nil) -> DateFormatter {
        cerrojo.lock(); defer { cerrojo.unlock() }
        let clave: String = z.map { (t: TimeZone) -> String in plantilla + "|" + t.identifier } ?? plantilla
        if let f = cacheFechas[clave] { return f }
        let f = DateFormatter()
        f.locale = idioma
        f.timeZone = z ?? zona
        // PU3-07: la hora siempre dice «a. m.» / «p. m.» (con espacio), igual en todas las pantallas. Según la versión de iOS el
        // idioma daba «p.m.» o «p. m.» y el promotor y la puerta mostraban formatos distintos para la misma hora.
        f.amSymbol = "a. m."
        f.pmSymbol = "p. m."
        f.setLocalizedDateFormatFromTemplate(plantilla)
        cacheFechas[clave] = f
        return f
    }

    /// «12 dic» (en hora de México, o en la `zona` que se pida: la del recinto de un evento).
    static func diaMes(_ iso: String?, zona z: TimeZone? = nil) -> String {
        guard let d = fecha(iso) else { return "" }
        return formateador("d MMM", zona: z).string(from: d).replacingOccurrences(of: ".", with: "")
    }

    /// «sáb 12 dic · 9:00 p. m.» (en hora de México, o en la `zona` que se pida: la del recinto de un evento).
    static func fechaHora(_ iso: String?, zona z: TimeZone? = nil) -> String {
        guard let d = fecha(iso) else { return "Fecha por confirmar" }
        let dia = formateador("EEE d MMM", zona: z).string(from: d).replacingOccurrences(of: ".", with: "")
        let hora = formateador("h:mm a", zona: z).string(from: d)
        return "\(dia) · \(hora)"
    }

    /// «sábado 12 de diciembre de 2026» (en hora de México, o en la `zona` del recinto de un evento).
    static func fechaLarga(_ iso: String?, zona z: TimeZone? = nil) -> String {
        guard let d = fecha(iso) else { return "" }
        return formateador("EEEE d MMMM yyyy", zona: z).string(from: d)
    }

    /// «9:41 p. m.» (en hora de México, o en la `zona` que se pida).
    static func hora(_ d: Date, zona z: TimeZone? = nil) -> String {
        formateador("h:mm a", zona: z).string(from: d)
    }

    /// «9:41 p. m.» a partir de un texto ISO.
    static func hora(iso: String?, zona z: TimeZone? = nil) -> String {
        guard let d = fecha(iso) else { return "" }
        return hora(d, zona: z)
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
