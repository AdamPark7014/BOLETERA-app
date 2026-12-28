import Foundation

// Cajas: lo que ve quien supervisa la taquilla. Las cajas abiertas, los cortes ya cerrados, las ventas sin red que esperan decisión y las
// reglas del corte. Gemelo de `Cajas.kt` de Android y del módulo Taquilla del panel. Las cuentas las hace el API.
//  - GET  taquilla/sessions/open            cajas con turno abierto
//  - GET  taquilla/z-reports                los últimos 30 cortes
//  - GET  taquilla/pendientes               ventas cobradas sin red que el servidor no tiene
//  - POST taquilla/pendientes/:id/atendida  qué se hizo con una de ellas
//  - GET/POST taquilla/settings             reglas del corte

struct CajaAbierta: Identifiable, Equatable {
    let id: String
    let caja: String
    let cajero: String
    let inicio: String
    let fondo: Double
    let ventas: Int
    let vendido: Double
}

struct CuantasYMonto: Equatable {
    let cuantas: Int
    let monto: Double
}

struct VendidoPorForma: Equatable, Identifiable {
    let clave: String
    let nombre: String
    let monto: Double
    var id: String { clave }
}

/// Un turno cerrado. `diferencia` nil = se cerró sin contar el efectivo.
struct CorteDeCaja: Identifiable, Equatable {
    let id: String
    let caja: String
    let cajero: String
    let inicio: String
    let fin: String
    let vendido: Double?
    let operaciones: Int?
    let fondo: Double?
    let efectivo: Double?
    let retiros: Double?
    let esperado: Double?
    let contado: Double?
    let diferencia: Double?
    let porForma: [VendidoPorForma]
    let sinRegistrar: CuantasYMonto?
    let motivo: String
    let subieronDespues: CuantasYMonto?
    let devueltas: CuantasYMonto?

    enum Resultado { case cuadro, faltan, sobran, sinConteo }

    var resultado: Resultado {
        guard let d = diferencia else { return .sinConteo }
        if d <= -0.005 { return .faltan }
        return d >= 0.005 ? .sobran : .cuadro
    }

    var textoDeResultado: String {
        let monto: String = Formato.pesos(abs(diferencia ?? 0))
        switch resultado {
        case .cuadro: return "Cuadró"
        case .faltan: return "Faltan \(monto)"
        case .sobran: return "Sobran \(monto)"
        case .sinConteo: return "Sin conteo"
        }
    }

    var huboSinRed: Bool { sinRegistrar != nil || subieronDespues != nil || devueltas != nil || !motivo.isEmpty }
}

struct VentaSinRed: Identifiable, Equatable {
    let id: String
    let total: Double
    let forma: String
    let creada: String
    let cliente: String
    let detalle: String
    let razon: String
    let caja: String
    let cajero: String
}

struct ReglasDelCorte: Equatable {
    var umbral: Double
    var horas: Int
    var ciego: Bool
}

struct CajasLeidas: Equatable {
    let abiertas: [CajaAbierta]
    let cortes: [CorteDeCaja]
    let sinRed: [VentaSinRed]
    let reglas: ReglasDelCorte

    var vendido: Double { abiertas.reduce(0) { (a: Double, c: CajaAbierta) -> Double in a + c.vendido } }
    var ventas: Int { abiertas.reduce(0) { (a: Int, c: CajaAbierta) -> Int in a + c.ventas } }
}

enum Cajas {
    // MARK: Permisos

    private static func es(_ rol: String?, _ roles: Set<String>) -> Bool {
        roles.contains((rol ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased())
    }

    /// Los mismos roles que el API deja leer `taquilla/sessions/open` y `taquilla/pendientes`.
    static func puedeVer(_ rol: String?) -> Bool {
        modulosDe(rol).contains("admin.cajas") || es(rol, ["TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN"])
    }

    /// El corte ciego vigila también a quien supervisa: solo administración lo prende o lo apaga.
    static func puedeCambiarCorteCiego(_ rol: String?) -> Bool { es(rol, ["ADMIN", "SUPER_ADMIN"]) }

    // MARK: Leer

    /// Una respuesta que no es una lista es un error: enseñarla como «ninguna caja» sería mentir.
    private static func filas(_ datos: Data) throws -> [[String: Any]] {
        guard let lista = (try? JSONSerialization.jsonObject(with: datos)) as? [Any] else { throw CocoaError(.coderInvalidValue) }
        return lista.compactMap { (e: Any) -> [String: Any]? in e as? [String: Any] }
    }

    private static func o(_ texto: String, siFalta: String) -> String { texto.isEmpty ? siFalta : texto }

    static func forma(_ clave: String) -> String {
        switch clave {
        case "CASH": return "Efectivo"
        case "CARD": return "Tarjeta"
        case "TRANSFER", "SPEI": return "Transferencia"
        case "MIXED": return "Mixto"
        case "COURTESY": return "Cortesía"
        default: return clave
        }
    }

    static func abiertas(_ datos: Data) throws -> [CajaAbierta] {
        try filas(datos).compactMap { (f: [String: Any]) -> CajaAbierta? in
            let id: String = AdminEvJSON.texto(f, "sessionId")
            if id.isEmpty { return nil }
            return CajaAbierta(
                id: id, caja: o(AdminEvJSON.texto(f, "terminalName"), siFalta: "Caja"),
                cajero: o(AdminEvJSON.texto(f, "cashierName"), siFalta: "Sin nombre"), inicio: AdminEvJSON.texto(f, "startedAt"),
                fondo: AdminEvJSON.numero(f, "openingCash") ?? 0, ventas: AdminEvJSON.entero(f, "salesCount") ?? 0,
                vendido: AdminEvJSON.numero(f, "salesTotal") ?? 0)
        }
    }

    private static func par(_ f: [String: Any]?, _ llave: String, _ monto: String) -> CuantasYMonto? {
        guard let p = AdminEvJSON.objeto(f, llave), let n = AdminEvJSON.entero(p, "cuantas"), n > 0 else { return nil }
        return CuantasYMonto(cuantas: n, monto: AdminEvJSON.numero(p, monto) ?? 0)
    }

    static func cortes(_ datos: Data) throws -> [CorteDeCaja] {
        try filas(datos).compactMap { (f: [String: Any]) -> CorteDeCaja? in
            let id: String = AdminEvJSON.texto(f, "sessionId")
            if id.isEmpty { return nil }
            let r: [String: Any]? = AdminEvJSON.objeto(f, "report")
            let metodos: [String: Any] = AdminEvJSON.objeto(r, "byMethod") ?? [:]
            let porForma: [VendidoPorForma] = metodos.keys
                .map { (k: String) -> VendidoPorForma in
                    VendidoPorForma(clave: k, nombre: forma(k), monto: AdminEvJSON.numero(metodos, k) ?? 0)
                }
                .filter { (v: VendidoPorForma) -> Bool in v.monto > 0 }
                .sorted { (a: VendidoPorForma, b: VendidoPorForma) -> Bool in a.monto > b.monto }
            let pendientes: [String: Any]? = AdminEvJSON.objeto(r, "pendientes")
            // Si el teléfono de la caja no pudo leer su cola, el número no dice nada: no se enseña como cero.
            let sinLeer: Bool = AdminEvJSON.booleano(pendientes, "sinLeer", siFalta: false)
            return CorteDeCaja(
                id: id, caja: o(AdminEvJSON.texto(f, "terminalName"), siFalta: "Caja"),
                cajero: o(AdminEvJSON.texto(f, "cashierName"), siFalta: "Sin nombre"),
                inicio: AdminEvJSON.texto(f, "startedAt"), fin: AdminEvJSON.texto(f, "endedAt"),
                vendido: AdminEvJSON.numero(r, "totalRevenue"), operaciones: AdminEvJSON.entero(r, "totalTransactions"),
                fondo: AdminEvJSON.numero(r, "openingCash"), efectivo: AdminEvJSON.numero(r, "cashSales"),
                retiros: AdminEvJSON.numero(r, "dropsTotal"), esperado: AdminEvJSON.numero(r, "expectedCash"),
                contado: AdminEvJSON.numero(r, "closingCashCounted"), diferencia: AdminEvJSON.numero(r, "variance"),
                porForma: porForma, sinRegistrar: sinLeer ? nil : par(r, "pendientes", "total"),
                motivo: AdminEvJSON.texto(pendientes, "motivo"), subieronDespues: par(f, "registradasDespues", "efectivo"),
                devueltas: par(f, "resueltas", "total"))
        }
    }

    static func sinRed(_ datos: Data) throws -> [VentaSinRed] {
        try filas(datos).compactMap { (f: [String: Any]) -> VentaSinRed? in
            let id: String = AdminEvJSON.texto(f, "clientSaleId")
            if id.isEmpty { return nil }
            return VentaSinRed(
                id: id, total: AdminEvJSON.numero(f, "total") ?? 0, forma: forma(o(AdminEvJSON.texto(f, "forma"), siFalta: "CASH")),
                creada: AdminEvJSON.texto(f, "creada"), cliente: AdminEvJSON.texto(f, "cliente"), detalle: AdminEvJSON.texto(f, "detalle"),
                razon: AdminEvJSON.texto(f, "razon"), caja: AdminEvJSON.texto(f, "caja"), cajero: AdminEvJSON.texto(f, "cajero"))
        }
    }

    static func reglas(_ datos: Data) throws -> ReglasDelCorte {
        let base: TaquillaAjustesCaja = try TaquillaAjustesReglas.leer(datos)
        return ReglasDelCorte(
            umbral: base.umbral, horas: base.horas,
            ciego: AdminEvJSON.booleano(AdminEvJSON.objeto(datos), "blindCount", siFalta: false))
    }

    /// Solo lo que cambió; `nil` si no cambió nada.
    static func cuerpo(antes: ReglasDelCorte, ahora: ReglasDelCorte) -> [String: Any]? {
        var c: [String: Any] = [:]
        if ahora.umbral != antes.umbral { c["posCashVariancePinThreshold"] = ahora.umbral }
        if ahora.horas != antes.horas { c["posEventsLookbackHours"] = ahora.horas }
        if ahora.ciego != antes.ciego { c["posBlindCount"] = ahora.ciego }
        return c.isEmpty ? nil : c
    }

    // MARK: Palabras

    /// Letras mínimas de la nota (el API pide las mismas).
    static let letrasDeNota = 8

    static func notaValida(_ nota: String) -> Bool {
        nota.trimmingCharacters(in: .whitespacesAndNewlines).count >= letrasDeNota
    }

    /// Más de 16 horas casi siempre es una caja que nadie cerró.
    static func olvidada(_ inicio: String, ahora: Date) -> Bool {
        guard let d = Formato.fecha(inicio) else { return false }
        return ahora.timeIntervalSince(d) > 16 * 3600
    }

    /// «6 h 32 min», «45 min», «3 días».
    static func tiempo(_ inicio: String, ahora: Date) -> String {
        guard let d = Formato.fecha(inicio) else { return "Abierta" }
        let min: Int = max(0, Int(ahora.timeIntervalSince(d) / 60))
        let h: Int = min / 60
        if h >= 48 { return "\(h / 24) días" }
        if h > 0 { return min % 60 > 0 ? "\(h) h \(min % 60) min" : "\(h) h" }
        return "\(min) min"
    }

    private static func esHoy(_ d: Date, _ ahora: Date) -> Bool {
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = TimeZone(identifier: "America/Mexico_City") ?? .current
        return calendario.isDate(d, inSameDayAs: ahora)
    }

    /// «19:07», y con su día si no fue hoy: «24 dic, 19:07».
    static func momento(_ iso: String, ahora: Date) -> String {
        guard let d = Formato.fecha(iso) else { return "" }
        let hora: String = Formato.hora(iso: iso)
        return esHoy(d, ahora) ? hora : "\(Formato.diaMes(iso)), \(hora)"
    }

    /// «Mariana Ortega · desde las 10:58» o «· desde el 24 dic, 10:58».
    static func quienYDesde(_ c: CajaAbierta, ahora: Date) -> String {
        let m: String = momento(c.inicio, ahora: ahora)
        if m.isEmpty { return c.cajero }
        // Espacios que no se parten: la hora no se queda sola en otro renglón.
        let desde: String = "desde \(m.contains(",") ? "el" : "las") \(m)".replacingOccurrences(of: " ", with: "\u{00A0}")
        return "\(c.cajero) · \(desde)"
    }

    static func ventas(_ n: Int) -> String { n == 1 ? "1 venta" : "\(Formato.entero(n)) ventas" }

    static func vendidoEn(_ n: Int) -> String { n == 1 ? "Vendido en 1 caja abierta" : "Vendido en \(n) cajas abiertas" }

    static func unir(_ piezas: [String]) -> String {
        piezas.filter { (s: String) -> Bool in !s.isEmpty }.joined(separator: " · ")
    }

    /// Las cajas de donde vienen las ventas sin red, sin repetir.
    static func cajas(de lista: [VentaSinRed]) -> String {
        var vistas: [String] = []
        for v in lista where !v.caja.isEmpty && !vistas.contains(v.caja) { vistas.append(v.caja) }
        return vistas.joined(separator: " · ")
    }
}

struct CajasServicio {
    let red: RecintosRed

    static func de(_ api: ApiClient) -> CajasServicio { CajasServicio(red: RecintosRed.de(api)) }

    private func leer(_ ruta: String, _ org: String) async throws -> Data {
        try await red.pedir("GET", "\(ruta)?organizationId=\(AdminEventosServicio.enc(org))")
    }

    func todo(_ org: String) async throws -> CajasLeidas {
        async let abiertas: Data = leer("taquilla/sessions/open", org)
        async let cortes: Data = leer("taquilla/z-reports", org)
        async let sinRed: Data = leer("taquilla/pendientes", org)
        async let reglas: Data = red.pedir("GET", "taquilla/settings")
        return CajasLeidas(
            abiertas: try Cajas.abiertas(try await abiertas), cortes: try Cajas.cortes(try await cortes),
            sinRed: try Cajas.sinRed(try await sinRed), reglas: try Cajas.reglas(try await reglas))
    }

    func atender(_ org: String, venta: String, nota: String) async throws {
        let cuerpo: [String: Any] = ["organizationId": org, "nota": nota.trimmingCharacters(in: .whitespacesAndNewlines)]
        _ = try await red.pedir(
            "POST", "taquilla/pendientes/\(AdminEventosServicio.enc(venta))/atendida", cuerpo: try JSONSerialization.data(withJSONObject: cuerpo))
    }

    func guardar(_ cuerpo: [String: Any]) async throws {
        _ = try await red.pedir("POST", "taquilla/settings", cuerpo: try JSONSerialization.data(withJSONObject: cuerpo))
    }
}
