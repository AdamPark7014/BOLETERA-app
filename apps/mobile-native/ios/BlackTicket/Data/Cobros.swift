import Foundation

// Comisiones e IVA: qué se cobra de más sobre el boleto, a quién y de dónde sale cada valor. Gemelo de `Cobros.kt` de Android y de
// `dinero/_ticket/charges.ts` del panel. El cálculo vive en el API (`pricing/charge-rules/preview`, el mismo del pago): aquí solo se
// lee, se arma el borrador y se escribe.
//  - GET pricing/charge-rules                       el valor vigente de cada concepto y las reglas guardadas
//  - POST pricing/charge-rules · PATCH · DELETE/:id  crear, cambiar y volver a lo heredado (ADMIN y SUPER_ADMIN)
//  - GET/PATCH pricing/rates                         IVA de los cargos
//  - GET/PATCH organization/:id                      comisión de la organización y de la reventa (las tasas, solo la plataforma)

struct EscalonDeCobro: Equatable {
    let hasta: Double?
    let porcentaje: Double
    let fijo: Double
}

struct ReglaDeCobro: Equatable {
    /// De 0 a 1, como lo guarda el API.
    let porcentaje: Double
    let fijo: Double
    let minimo: Double?
    let maximo: Double?
    let escalones: [EscalonDeCobro]
    let porOrden: Bool
    /// BUYER, PROMOTER o VENUE.
    let paga: String
    let loAbsorbeElPromotor: Bool
    let beneficiario: String
    let iva: Double
    let seDevuelve: Bool
    let opcional: Bool

    var sinCargo: Bool { escalones.isEmpty && porcentaje <= 0 && fijo <= 0 }

    init?(_ o: [String: Any]?) {
        guard let o else { return nil }
        porcentaje = AdminEvJSON.numero(o, "percent") ?? 0
        fijo = AdminEvJSON.numero(o, "fixedAmount") ?? 0
        minimo = AdminEvJSON.numero(o, "minAmount")
        maximo = AdminEvJSON.numero(o, "maxAmount")
        escalones = AdminEvJSON.lista(o, "tiers").map { (t: [String: Any]) -> EscalonDeCobro in
            EscalonDeCobro(
                hasta: AdminEvJSON.numero(t, "upTo"), porcentaje: AdminEvJSON.numero(t, "percent") ?? 0,
                fijo: AdminEvJSON.numero(t, "fixedAmount") ?? 0)
        }
        porOrden = AdminEvJSON.texto(o, "perUnit") == "ORDER"
        let quien: String = AdminEvJSON.texto(o, "payer")
        paga = quien.isEmpty ? "BUYER" : quien
        loAbsorbeElPromotor = AdminEvJSON.booleano(o, "absorbedByPromoter", siFalta: false)
        let para: String = AdminEvJSON.texto(o, "beneficiary")
        beneficiario = para.isEmpty ? "PLATFORM" : para
        iva = AdminEvJSON.numero(o, "vatRate") ?? 0
        seDevuelve = AdminEvJSON.booleano(o, "refundable", siFalta: true)
        opcional = AdminEvJSON.booleano(o, "optional", siFalta: false)
    }
}

struct ConceptoDeCobro: Equatable, Identifiable {
    let clave: String
    let nombre: String
    let vigente: ReglaDeCobro?
    let enTaquilla: ReglaDeCobro?

    var id: String { clave }

    /// El impuesto municipal se pone en cada evento, no aquí.
    var soloPorEvento: Bool { clave == "MUNICIPAL_TAX_INFO" }

    /// ¿Es un cargo del comprador (aunque hoy lo absorba el promotor)? Solo esos se pueden absorber o volver opcionales.
    var esDelComprador: Bool {
        guard let v = vigente else { return true }
        return v.paga == "BUYER" || v.loAbsorbeElPromotor
    }

    var quienPaga: String {
        if clave == "RESALE_SELLER_FEE" { return "Paga quien revende" }
        guard let r = vigente else { return "Paga el comprador" }
        if r.loAbsorbeElPromotor { return "Lo absorbe el promotor" }
        switch r.paga {
        case "BUYER": return r.opcional ? "Paga el comprador, si lo elige" : "Paga el comprador"
        case "VENUE": return "Paga el recinto"
        default: return "Paga el promotor"
        }
    }
}

struct ReglaGuardada: Equatable {
    let id: String
    let concepto: String
    /// PLATFORM, ORGANIZATION, EVENT u OFFER.
    let nivel: String
    let canal: String?
    let formaDePago: String?
    let encendida: Bool
    let regla: ReglaDeCobro
}

struct ConceptosLeidos: Equatable {
    let conceptos: [ConceptoDeCobro]
    let reglas: [ReglaGuardada]
}

struct LineaDeCobro: Equatable {
    let concepto: String
    let nombre: String
    let monto: Double
    let iva: Double
}

struct SimulacionDeCobro: Equatable {
    let delComprador: [LineaDeCobro]
    let iva: Double
    let total: Double
    let recibeElPromotor: Double
    let absorbeElPromotor: Double
}

enum FormaDeCobro: Int, CaseIterable {
    case porcentaje
    case fijo
    case mixto
    case escalones

    var etiqueta: String {
        switch self {
        case .porcentaje: return "%"
        case .fijo: return "Fijo"
        case .mixto: return "% + fijo"
        case .escalones: return "Escalones"
        }
    }
}

struct EscalonEscrito: Equatable, Hashable {
    var hasta: String
    var porcentaje: String
    var fijo: String
}

struct BorradorDeCobro: Equatable {
    /// Solo la plataforma puede cambiar la regla de todos.
    var enTodaLaPlataforma = false
    /// `nil` = todos los canales.
    var canal: String? = nil
    var forma: FormaDeCobro
    var porcentaje: String
    var fijo: String
    var minimo: String
    var maximo: String
    var escalones: [EscalonEscrito]
    var loAbsorbeElPromotor: Bool
    var iva: String
    var seDevuelve: Bool
    var opcional: Bool

    init(_ r: ReglaDeCobro?) {
        let p: Double = r?.porcentaje ?? 0
        let f: Double = r?.fijo ?? 0
        if let r, !r.escalones.isEmpty {
            forma = .escalones
        } else if p > 0 && f > 0 {
            forma = .mixto
        } else {
            forma = f > 0 ? .fijo : .porcentaje
        }
        porcentaje = Cobros.puntos(p)
        fijo = Cobros.limpio(f)
        minimo = r?.minimo.map { (n: Double) -> String in Cobros.limpio(n) } ?? ""
        maximo = r?.maximo.map { (n: Double) -> String in Cobros.limpio(n) } ?? ""
        escalones = (r?.escalones ?? []).map { (e: EscalonDeCobro) -> EscalonEscrito in
            EscalonEscrito(
                hasta: e.hasta.map { (n: Double) -> String in Cobros.limpio(n) } ?? "", porcentaje: Cobros.puntos(e.porcentaje),
                fijo: Cobros.limpio(e.fijo))
        }
        loAbsorbeElPromotor = r?.loAbsorbeElPromotor ?? false
        iva = Cobros.puntos(r?.iva ?? 0.16)
        seDevuelve = r?.seDevuelve ?? true
        opcional = r?.opcional ?? false
    }
}

struct TasasLeidas: Equatable {
    var iva: Double
    /// `nil` si la organización no se pudo leer: esas filas no se enseñan.
    let comision: Double?
    let comisionDeReventa: Double?
    let permiteReventa: Bool?
}

struct TasasEscritas: Equatable {
    var iva: String
    var comision: String
    var comisionDeReventa: String
    var permiteReventa: Bool

    init(_ t: TasasLeidas) {
        iva = Cobros.puntos(t.iva)
        comision = Cobros.puntos(t.comision ?? 0)
        comisionDeReventa = Cobros.puntos(t.comisionDeReventa ?? 0)
        permiteReventa = t.permiteReventa ?? true
    }
}

/// Una opción de un selector: su clave del API y cómo se dice.
struct OpcionDeCobro: Equatable {
    let clave: String
    let nombre: String
}

struct GrupoDeCobros: Equatable, Identifiable {
    let titulo: String
    let claves: [String]

    var id: String { titulo }
}

enum Cobros {
    /// Administración cambia los cobros. Finanzas solo los consulta.
    static func puedeCambiar(_ rol: String?) -> Bool { ["ADMIN", "SUPER_ADMIN"].contains((rol ?? "").uppercased()) }

    /// Quien los cambia siempre los ve, aunque un servidor anterior no mande el módulo.
    static func puedeVer(_ rol: String?) -> Bool { puedeCambiar(rol) || modulosDe(rol).contains("admin.comisiones") }

    /// Los porcentajes de comisión los fija la plataforma: al resto el API le contesta 403.
    static func puedeCambiarComisiones(_ rol: String?) -> Bool { (rol ?? "").uppercased() == "SUPER_ADMIN" }

    static let grupos: [GrupoDeCobros] = [
        GrupoDeCobros(titulo: "Al comprador", claves: ["SERVICE_FEE", "ORDER_FEE", "PAYMENT_METHOD_FEE", "FACILITY_FEE", "DELIVERY_FEE", "ADDON_FEE"]),
        GrupoDeCobros(titulo: "Reventa", claves: ["RESALE_BUYER_FEE", "RESALE_SELLER_FEE"]),
        GrupoDeCobros(titulo: "Al promotor", claves: ["PROMOTER_COMMISSION", "COURTESY_FEE", "CHARGEBACK_FEE", "MUNICIPAL_TAX_INFO"]),
    ]

    static let canales: [OpcionDeCobro] = [
        OpcionDeCobro(clave: "WEB", nombre: "Web"), OpcionDeCobro(clave: "MOBILE", nombre: "App"),
        OpcionDeCobro(clave: "TAQUILLA", nombre: "Taquilla"),
    ]
    static let pagos: [OpcionDeCobro] = [
        OpcionDeCobro(clave: "CARD", nombre: "Tarjeta"), OpcionDeCobro(clave: "OXXO", nombre: "OXXO"),
        OpcionDeCobro(clave: "SPEI", nombre: "SPEI"),
    ]

    private static let nombreDePago: [String: String] = [
        "CARD": "Tarjeta", "OXXO": "OXXO", "SPEI": "SPEI", "BANK_TRANSFER": "Transferencia", "CASH": "Efectivo", "PAYPAL": "PayPal",
        "APPLE_PAY": "Apple Pay", "GOOGLE_PAY": "Google Pay", "CLIP": "Terminal",
    ]

    // MARK: Leer

    static func conceptos(_ datos: Data) -> ConceptosLeidos {
        let o: [String: Any]? = AdminEvJSON.objeto(datos)
        let conceptos: [ConceptoDeCobro] = AdminEvJSON.lista(o, "concepts").map { (c: [String: Any]) -> ConceptoDeCobro in
            let nombre: String = AdminEvJSON.texto(c, "label")
            return ConceptoDeCobro(
                clave: AdminEvJSON.texto(c, "concept"), nombre: nombre.isEmpty ? "Cargo" : nombre,
                vigente: ReglaDeCobro(AdminEvJSON.objeto(c, "effective")), enTaquilla: ReglaDeCobro(AdminEvJSON.objeto(c, "taquilla")))
        }
        let reglas: [ReglaGuardada] = AdminEvJSON.lista(o, "rules").compactMap { (r: [String: Any]) -> ReglaGuardada? in
            let id: String = AdminEvJSON.texto(r, "id")
            guard !id.isEmpty, let regla = ReglaDeCobro(r) else { return nil }
            let canal: String = AdminEvJSON.texto(r, "channel")
            let pago: String = AdminEvJSON.texto(r, "paymentMethod")
            return ReglaGuardada(
                id: id, concepto: AdminEvJSON.texto(r, "concept"), nivel: AdminEvJSON.texto(r, "scope"), canal: canal.isEmpty ? nil : canal,
                formaDePago: pago.isEmpty ? nil : pago, encendida: AdminEvJSON.booleano(r, "enabled", siFalta: true), regla: regla)
        }
        return ConceptosLeidos(conceptos: conceptos, reglas: reglas)
    }

    static func simulacion(_ datos: Data) -> SimulacionDeCobro {
        let o: [String: Any]? = AdminEvJSON.objeto(datos)
        func lineas(_ llave: String) -> [LineaDeCobro] {
            AdminEvJSON.lista(o, llave).map { (l: [String: Any]) -> LineaDeCobro in
                let nombre: String = AdminEvJSON.texto(l, "label")
                return LineaDeCobro(
                    concepto: AdminEvJSON.texto(l, "concept"), nombre: nombre.isEmpty ? "Cargo" : nombre,
                    monto: AdminEvJSON.numero(l, "amount") ?? 0, iva: AdminEvJSON.numero(l, "vat") ?? 0)
            }
        }
        let descuentos: Double = lineas("promoterLines")
            .filter { (l: LineaDeCobro) -> Bool in l.concepto != "TICKET" }
            .reduce(0) { (suma: Double, l: LineaDeCobro) -> Double in suma + l.monto + l.iva }
        return SimulacionDeCobro(
            delComprador: lineas("buyerLines"), iva: AdminEvJSON.numero(o, "taxes") ?? 0, total: AdminEvJSON.numero(o, "total") ?? 0,
            recibeElPromotor: (AdminEvJSON.numero(o, "subtotal") ?? 0) - descuentos,
            absorbeElPromotor: AdminEvJSON.numero(o, "absorbedByPromoter") ?? 0)
    }

    static func cuerpoDeSimulacion(precio: Double, canal: String, pago: String, borrador: [String: Any]?) -> [String: Any] {
        let draft: Any = (borrador as Any?) ?? NSNull()
        return ["price": precio, "quantity": 1, "channel": canal, "paymentMethod": pago, "draft": draft]
    }

    // MARK: Decir

    static func limpio(_ n: Double) -> String { n == n.rounded() ? String(Int(n)) : String(n) }

    static func puntos(_ tasa: Double) -> String { limpio((tasa * 10_000).rounded() / 100) }

    /// 0.1 → «10 %», 0.029 → «2.9 %».
    static func porcentaje(_ tasa: Double) -> String { puntos(tasa) + " %" }

    /// «10 % · mín $15 · máx $250», «$150 por orden», «3 escalones», «Sin cargo».
    static func valor(_ regla: ReglaDeCobro?) -> String {
        guard let r = regla, !r.sinCargo else { return "Sin cargo" }
        if !r.escalones.isEmpty { return r.escalones.count == 1 ? "1 escalón" : "\(r.escalones.count) escalones" }
        var partes: [String] = []
        if r.porcentaje > 0 { partes.append(porcentaje(r.porcentaje)) }
        if r.fijo > 0 { partes.append(Formato.precio(r.fijo)) }
        var piezas: [String] = [partes.joined(separator: " + ") + (r.porOrden ? " por orden" : "")]
        if let m = r.minimo, m > 0 { piezas.append("mín " + Formato.precio(m)) }
        if let m = r.maximo, m > 0 { piezas.append("máx " + Formato.precio(m)) }
        return piezas.joined(separator: " · ")
    }

    /// Lo que cambia en taquilla o con una forma de pago: «Taquilla: 5 %», «OXXO: $12». La de la organización le gana a la de plataforma.
    static func excepciones(_ c: ConceptoDeCobro, _ reglas: [ReglaGuardada]) -> [String] {
        var salida: [String] = []
        if c.clave == "SERVICE_FEE", let t = c.enTaquilla, valor(t) != valor(c.vigente) { salida.append("Taquilla: " + valor(t)) }
        var vistas: Set<String> = []
        for nivel in ["ORGANIZATION", "PLATFORM"] {
            for r in reglas where r.concepto == c.clave && r.encendida && r.nivel == nivel {
                guard let pago = r.formaDePago, vistas.insert(pago).inserted else { continue }
                salida.append((nombreDePago[pago] ?? pago) + ": " + valor(r.regla))
            }
        }
        return salida
    }

    // MARK: Cambiar un concepto

    /// Solo dígitos y un punto; la coma del teclado cuenta como punto.
    static func soloNumero(_ texto: String) -> String {
        var salida = ""
        for c in texto.replacingOccurrences(of: ",", with: ".") {
            if c.isASCII, c.isNumber { salida.append(c) } else if c == ".", !salida.contains(".") { salida.append(c) }
        }
        return String(salida.prefix(9))
    }

    private static func faltaDePorcentaje(_ texto: String) -> String? {
        guard let n = Double(texto), (0...100).contains(n) else { return "Entre 0 y 100." }
        return nil
    }

    private static func faltaDeMonto(_ texto: String, opcional: Bool = false) -> String? {
        if texto.isEmpty && opcional { return nil }
        guard let n = Double(texto), (0...1_000_000).contains(n) else { return "Escribe un monto." }
        return nil
    }

    /// Qué le falta al borrador, por campo («porcentaje», «fijo», «minimo», «maximo», «iva», «escalones»); vacío = se puede guardar.
    static func faltas(_ b: BorradorDeCobro) -> [String: String] {
        var f: [String: String] = [:]
        f["iva"] = faltaDePorcentaje(b.iva)
        if b.forma == .escalones {
            f["escalones"] = faltaDeEscalones(b.escalones)
            return f
        }
        if b.forma != .fijo { f["porcentaje"] = faltaDePorcentaje(b.porcentaje) }
        if b.forma != .porcentaje { f["fijo"] = faltaDeMonto(b.fijo) }
        f["minimo"] = faltaDeMonto(b.minimo, opcional: true)
        f["maximo"] = faltaDeMonto(b.maximo, opcional: true)
        if let min = Double(b.minimo), let max = Double(b.maximo), min > max { f["maximo"] = "No puede ser menor que el mínimo." }
        return f
    }

    private static func faltaDeEscalones(_ escalones: [EscalonEscrito]) -> String? {
        if escalones.isEmpty { return "Agrega al menos un escalón." }
        for e in escalones where faltaDePorcentaje(e.porcentaje) != nil || faltaDeMonto(e.fijo) != nil || faltaDeMonto(e.hasta, opcional: true) != nil {
            return "Revisa los números de cada escalón."
        }
        var anterior: Double = -1
        for (i, e) in escalones.enumerated() {
            guard let tope = Double(e.hasta) else {
                if i == escalones.count - 1 { break }
                return "Ordena los escalones de menor a mayor; solo el último va sin tope."
            }
            if tope <= anterior { return "Ordena los escalones de menor a mayor; solo el último va sin tope." }
            anterior = tope
        }
        return nil
    }

    private static func tasa(_ texto: String) -> Double { ((Double(texto) ?? 0) * 100).rounded() / 10_000 }

    private static func numeroONulo(_ texto: String) -> Any {
        if let n = Double(texto) { return n }
        return NSNull()
    }

    static func cuerpo(_ concepto: ConceptoDeCobro, _ b: BorradorDeCobro) -> [String: Any] {
        let base: ReglaDeCobro? = concepto.vigente
        let porEscalones: Bool = b.forma == .escalones
        let usaPorcentaje: Bool = b.forma == .porcentaje || b.forma == .mixto
        let usaFijo: Bool = b.forma == .fijo || b.forma == .mixto
        var o: [String: Any] = [:]
        o["concept"] = concepto.clave
        o["scope"] = b.enTodaLaPlataforma ? "PLATFORM" : "ORGANIZATION"
        o["channel"] = (b.canal as Any?) ?? NSNull()
        o["percent"] = usaPorcentaje ? tasa(b.porcentaje) : 0
        o["fixedAmount"] = usaFijo ? (Double(b.fijo) ?? 0) : 0
        o["minAmount"] = numeroONulo(porEscalones ? "" : b.minimo)
        o["maxAmount"] = numeroONulo(porEscalones ? "" : b.maximo)
        if porEscalones {
            o["tiers"] = b.escalones.map { (e: EscalonEscrito) -> [String: Any] in
                ["upTo": numeroONulo(e.hasta), "percent": tasa(e.porcentaje), "fixedAmount": Double(e.fijo) ?? 0]
            }
        } else {
            o["tiers"] = NSNull()
        }
        o["perUnit"] = base?.porOrden == true ? "ORDER" : "TICKET"
        // El API dice que paga el promotor cuando absorbe un cargo del comprador: al guardar vuelve a ser del comprador, o dejar de
        // absorberlo no lo regresaría.
        if let base, !base.loAbsorbeElPromotor { o["payer"] = base.paga } else { o["payer"] = "BUYER" }
        o["beneficiary"] = base?.beneficiario ?? "PLATFORM"
        o["absorbedByPromoter"] = b.loAbsorbeElPromotor
        o["vatRate"] = tasa(b.iva)
        o["refundable"] = b.seDevuelve
        o["optional"] = b.opcional
        return o
    }

    /// La regla que ya existe en ese nivel y canal: se cambia esa en lugar de crear otra. Las de una forma de pago o de un evento no cuentan.
    static func reglaQueSeCambia(_ concepto: String, _ b: BorradorDeCobro, _ reglas: [ReglaGuardada]) -> ReglaGuardada? {
        let nivel: String = b.enTodaLaPlataforma ? "PLATFORM" : "ORGANIZATION"
        return reglas.first { (r: ReglaGuardada) -> Bool in
            r.concepto == concepto && r.encendida && r.formaDePago == nil && r.canal == b.canal && r.nivel == nivel
        }
    }

    // MARK: Tasas

    static func ivaDeCargos(_ datos: Data) -> Double? { AdminEvJSON.numero(AdminEvJSON.objeto(datos), "taxRate") }

    static func tasas(iva: Double, organizacion: Data?) -> TasasLeidas {
        guard let datos = organizacion, let o = AdminEvJSON.objeto(datos) else {
            return TasasLeidas(iva: iva, comision: nil, comisionDeReventa: nil, permiteReventa: nil)
        }
        return TasasLeidas(
            iva: iva, comision: AdminEvJSON.numero(o, "commissionRate") ?? 0, comisionDeReventa: AdminEvJSON.numero(o, "resaleCommission") ?? 0.08,
            permiteReventa: AdminEvJSON.booleano(o, "allowResale", siFalta: true))
    }

    static func faltas(_ e: TasasEscritas) -> [String: String] {
        var f: [String: String] = [:]
        f["iva"] = faltaDePorcentaje(e.iva)
        f["comision"] = faltaDePorcentaje(e.comision)
        f["reventa"] = faltaDePorcentaje(e.comisionDeReventa)
        return f
    }

    /// El IVA, si cambió.
    static func cuerpoDeIva(_ antes: TasasLeidas, _ e: TasasEscritas) -> [String: Any]? {
        e.iva == TasasEscritas(antes).iva ? nil : ["taxRate": tasa(e.iva)]
    }

    /// Lo que cambió de la organización; las comisiones solo van si quien guarda puede cambiarlas.
    static func cuerpoDeComisiones(_ antes: TasasLeidas, _ e: TasasEscritas, cambiaComisiones: Bool) -> [String: Any]? {
        let a: TasasEscritas = TasasEscritas(antes)
        var o: [String: Any] = [:]
        if cambiaComisiones && e.comision != a.comision { o["commissionRate"] = tasa(e.comision) }
        if cambiaComisiones && e.comisionDeReventa != a.comisionDeReventa { o["resaleCommission"] = tasa(e.comisionDeReventa) }
        if e.permiteReventa != a.permiteReventa { o["allowResale"] = e.permiteReventa }
        return o.isEmpty ? nil : o
    }
}

/// Las llamadas de Comisiones e IVA: el API fija la organización de quien entra.
struct CobrosServicio {
    let red: RecintosRed

    static func de(_ api: ApiClient) -> CobrosServicio { CobrosServicio(red: RecintosRed.de(api)) }

    private func pedir(_ metodo: String, _ ruta: String, _ json: [String: Any]? = nil) async throws -> Data {
        guard let json else { return try await red.pedir(metodo, ruta) }
        return try await red.pedir(metodo, ruta, cuerpo: try JSONSerialization.data(withJSONObject: json))
    }

    func conceptos() async throws -> ConceptosLeidos { Cobros.conceptos(try await pedir("GET", "pricing/charge-rules")) }

    /// El IVA manda; si la organización no se deja leer, se enseña lo demás.
    func tasas(organizacionId: String?) async throws -> TasasLeidas {
        guard let iva = Cobros.ivaDeCargos(try await pedir("GET", "pricing/rates")) else { throw URLError(.cannotParseResponse) }
        var organizacion: Data? = nil
        if let id = organizacionId, !id.isEmpty {
            do {
                organizacion = try await pedir("GET", "organization/\(AdminEventosServicio.enc(id))")
            } catch {
                if esCancelacion(error) { throw error }
            }
        }
        return Cobros.tasas(iva: iva, organizacion: organizacion)
    }

    func simular(_ cuerpo: [String: Any]) async throws -> SimulacionDeCobro {
        Cobros.simulacion(try await pedir("POST", "pricing/charge-rules/preview", cuerpo))
    }

    func guardar(reglaId: String?, _ cuerpo: [String: Any]) async throws {
        if let id = reglaId {
            _ = try await pedir("PATCH", "pricing/charge-rules/\(AdminEventosServicio.enc(id))", cuerpo)
        } else {
            _ = try await pedir("POST", "pricing/charge-rules", cuerpo)
        }
    }

    /// Apaga la regla propia y vuelve a valer la heredada; el API la conserva en el historial.
    func volverALoHeredado(_ reglaId: String) async throws {
        _ = try await pedir("DELETE", "pricing/charge-rules/\(AdminEventosServicio.enc(reglaId))")
    }

    func guardarIva(_ cuerpo: [String: Any]) async throws { _ = try await pedir("PATCH", "pricing/rates", cuerpo) }

    func guardarComisiones(organizacionId: String, _ cuerpo: [String: Any]) async throws {
        _ = try await pedir("PATCH", "organization/\(AdminEventosServicio.enc(organizacionId))", cuerpo)
    }
}
