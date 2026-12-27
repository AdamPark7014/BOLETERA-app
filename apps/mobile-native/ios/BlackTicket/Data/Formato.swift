import Foundation

/// Cómo se escriben el dinero y las fechas en toda la app: pesos mexicanos, español de México
/// y hora de la Ciudad de México (la misma que usa el servidor para sus cortes del día).
enum Formato {
    static let zona = TimeZone(identifier: "America/Mexico_City") ?? .current
    static let idioma = Locale(identifier: "es_MX")

    private static let cerrojo = NSLock()
    private static var cacheFechas: [String: DateFormatter] = [:]
    private static var cacheMoneda: [Int: NumberFormatter] = [:]

    // Crear un formateador cuesta mucho más que usarlo: con cientos de eventos en una lista, hacerlos en cada renglón la trababa.
    private static let deEnteros: NumberFormatter = {
        let f = NumberFormatter()
        f.locale = idioma
        f.numberStyle = .decimal
        f.maximumFractionDigits = 0
        return f
    }()
    private static let isoConFracciones: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    private static let isoSimple: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()
    private static let diaSolo: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = zona
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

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

    /// EL formateador de precios del comprador, con la regla de montos del sistema v4: «$983», «$982.80», «$1,965.60». Los centavos
    /// se escriben solo si los hay. Se redondea al centavo antes de decidir (982.9999999 son «$983»).
    static func precio(_ valor: Double) -> String {
        return pesos((valor * 100).rounded() / 100)
    }

    /// «1,234» (miles con coma).
    static func entero(_ valor: Int) -> String {
        cerrojo.lock(); defer { cerrojo.unlock() }
        let f: NumberFormatter = deEnteros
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
        if let d = isoConFracciones.date(from: iso) { return d }
        if let d = isoSimple.date(from: iso) { return d }
        // «2026-12-12»: el día solo, a las 12 del día para que la zona horaria no lo mueva.
        if iso.count == 10 {
            if let d = diaSolo.date(from: iso) { return d.addingTimeInterval(12 * 3600) }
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
        f.setLocalizedDateFormatFromTemplate(plantilla)
        cacheFechas[clave] = f
        return f
    }

    /// «mié 30 dic»: la plantilla del sistema en español escribe «mié., 30 de dic.» y en la misma pantalla salían las dos formas.
    static func corta(_ texto: String) -> String {
        texto.replacingOccurrences(of: ".", with: "").replacingOccurrences(of: ",", with: "").replacingOccurrences(of: " de ", with: " ")
    }

    /// «12 dic» (en hora de México, o en la `zona` que se pida: la del recinto de un evento).
    static func diaMes(_ iso: String?, zona z: TimeZone? = nil) -> String {
        guard let d = fecha(iso) else { return "" }
        return corta(formateador("d MMM", zona: z).string(from: d))
    }

    /// «sáb 12 dic · 21:00» (en hora de México, o en la `zona` que se pida: la del recinto de un evento).
    static func fechaHora(_ iso: String?, zona z: TimeZone? = nil) -> String {
        guard let d = fecha(iso) else { return "Fecha por confirmar" }
        let dia = corta(formateador("EEE d MMM", zona: z).string(from: d))
        return "\(dia) · \(hora(d, zona: z))"
    }

    /// «sábado 12 de diciembre de 2026» (en hora de México, o en la `zona` del recinto de un evento).
    static func fechaLarga(_ iso: String?, zona z: TimeZone? = nil) -> String {
        guard let d = fecha(iso) else { return "" }
        return formateador("EEEE d MMMM yyyy", zona: z).string(from: d)
    }

    /// LA hora de la app: «21:41», en 24 horas con dos cifras y sin segundos (en hora de México, o en la `zona` que se pida). No
    /// depende del idioma ni del reloj de 12 horas del teléfono.
    static func hora(_ d: Date, zona z: TimeZone? = nil) -> String {
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = z ?? zona
        let partes: DateComponents = calendario.dateComponents([.hour, .minute], from: d)
        return String(format: "%02d:%02d", partes.hour ?? 0, partes.minute ?? 0)
    }

    /// «21:41» a partir de un texto ISO.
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
        isoConFracciones.string(from: d)
    }

    /// Tiempo restante «m:ss».
    static func minutosSegundos(_ segundos: Int) -> String {
        let s = max(0, segundos)
        return String(format: "%d:%02d", s / 60, s % 60)
    }
}
