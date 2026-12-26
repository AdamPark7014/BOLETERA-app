import Foundation

// Facturación: los datos fiscales de la organización, sus comprobantes y timbrar la factura de una orden. Gemelo de `Facturacion.kt`
// de Android y de `billing/cfdi` del panel.
//  - GET/POST billing/:org/fiscal-profile   datos fiscales (la clave del proveedor solo se escribe: nunca se enseña)
//  - GET billing/:org/cfdi                  los últimos 100 comprobantes
//  - POST billing/:org/cfdi/stamp           timbra una orden pagada; si ya tenía factura, contesta la misma

struct PerfilFiscal: Equatable {
    let rfc: String
    let razonSocial: String
    let regimen: String
    let codigoPostal: String
    let serie: String
    /// `pacMode = production`.
    let real: Bool
    let proveedor: String
    /// Si hay clave guardada. La clave misma no se lee.
    let conClave: Bool
}

enum EstadoDeComprobante: String {
    case timbrada = "Timbrada"
    case prueba = "Prueba"
    case error = "Con error"
    case cancelada = "Cancelada"
    case borrador = "Borrador"
}

struct Comprobante: Identifiable, Equatable {
    let id: String
    let serie: String
    let folio: Int
    /// DRAFT, STAMPED, CANCELLED o ERROR.
    let estadoCrudo: String
    let esEgreso: Bool
    let rfc: String
    let receptor: String
    let uso: String
    let subtotal: Double
    let iva: Double
    let total: Double
    let folioFiscal: String?
    let fecha: String?
    let ordenId: String?
    /// Se timbró en pruebas: no vale ante el SAT.
    let sinValidez: Bool
    let error: String?

    /// «A-0148».
    var nombre: String { serie + "-" + String(format: "%04d", folio) }

    var estado: EstadoDeComprobante {
        switch estadoCrudo {
        case "STAMPED": return sinValidez ? .prueba : .timbrada
        case "ERROR": return .error
        case "CANCELLED": return .cancelada
        default: return .borrador
        }
    }
}

/// Lo que se está escribiendo en el formulario de datos fiscales.
struct DatosFiscalesEscritos: Equatable {
    var razonSocial = ""
    var rfc = ""
    var codigoPostal = ""
    var regimen = "601"
    var serie = "A"
    var proveedor = ""
    var real = false
    /// Vacía = se queda la que ya estaba.
    var claveNueva = ""

    init() {}

    init(_ p: PerfilFiscal?) {
        guard let p else { return }
        razonSocial = p.razonSocial
        rfc = p.rfc
        codigoPostal = p.codigoPostal
        regimen = p.regimen
        serie = p.serie
        proveedor = p.proveedor
        real = p.real
    }
}

struct ReceptorEscrito: Equatable {
    var rfc = ""
    var nombre = ""
    var uso = "G03"

    /// Quien no da su RFC: el genérico del SAT, que solo admite «Sin efectos fiscales».
    static let publicoEnGeneral = ReceptorEscrito(rfc: "XAXX010101000", nombre: "PUBLICO EN GENERAL", uso: "S01")
}

struct UsoDeFactura: Identifiable, Equatable {
    let clave: String
    let nombre: String
    var id: String { clave }
}

enum Facturacion {
    /// El API entrega cuando mucho estos comprobantes, del más nuevo al más viejo.
    static let tope = 100

    /// Finanzas solo consulta.
    static func puedeVer(_ rol: String?) -> Bool { puedeFacturar(rol) || modulosDe(rol).contains("admin.facturacion") }

    /// Los mismos roles que `billing.controller.ts` deja escribir y timbrar.
    static func puedeFacturar(_ rol: String?) -> Bool {
        let limpio: String = (rol ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        return ["PROMOTER", "ADMIN", "SUPER_ADMIN"].contains(limpio)
    }

    // MARK: Leer

    /// `nil` cuando la organización todavía no captura sus datos (el API contesta `null` o vacío).
    static func perfil(_ datos: Data) -> PerfilFiscal? {
        guard let o = AdminEvJSON.objeto(datos) else { return nil }
        let rfc: String = AdminEvJSON.texto(o, "rfc")
        if rfc.isEmpty { return nil }
        let regimen: String = AdminEvJSON.texto(o, "regimenFiscal")
        let serie: String = AdminEvJSON.texto(o, "serie")
        return PerfilFiscal(
            rfc: rfc, razonSocial: AdminEvJSON.texto(o, "legalName"), regimen: regimen.isEmpty ? "601" : regimen,
            codigoPostal: AdminEvJSON.texto(o, "codigoPostal"), serie: serie.isEmpty ? "A" : serie,
            real: AdminEvJSON.texto(o, "pacMode") == "production", proveedor: AdminEvJSON.texto(o, "pacProvider"),
            conClave: !AdminEvJSON.texto(o, "pacApiKey").isEmpty)
    }

    static func comprobante(_ o: [String: Any]) -> Comprobante? {
        let id: String = AdminEvJSON.texto(o, "id")
        if id.isEmpty { return nil }
        let serie: String = AdminEvJSON.texto(o, "serie")
        let timbrada: String? = siHay(AdminEvJSON.texto(o, "stampedAt"))
        let pac: [String: Any]? = AdminEvJSON.objeto(o, "pacRaw")
        let deMuestra: Bool = AdminEvJSON.booleano(pac, "withoutFiscalValidity", siFalta: false)
            || AdminEvJSON.booleano(o, "withoutFiscalValidity", siFalta: false)
        return Comprobante(
            id: id, serie: serie.isEmpty ? "A" : serie, folio: AdminEvJSON.entero(o, "folio") ?? 0,
            estadoCrudo: AdminEvJSON.texto(o, "status"), esEgreso: AdminEvJSON.texto(o, "tipo") == "E",
            rfc: AdminEvJSON.texto(o, "receptorRfc"), receptor: AdminEvJSON.texto(o, "receptorNombre"),
            uso: AdminEvJSON.texto(o, "receptorUsoCfdi"), subtotal: AdminEvJSON.numero(o, "subtotal") ?? 0,
            iva: AdminEvJSON.numero(o, "iva") ?? 0, total: AdminEvJSON.numero(o, "total") ?? 0,
            folioFiscal: siHay(AdminEvJSON.texto(o, "uuid")), fecha: timbrada ?? siHay(AdminEvJSON.texto(o, "createdAt")),
            ordenId: siHay(AdminEvJSON.texto(o, "orderId")), sinValidez: deMuestra, error: siHay(AdminEvJSON.texto(o, "errorMessage")))
    }

    static func comprobantes(_ datos: Data) -> [Comprobante] {
        AdminEvJSON.arreglo(datos).compactMap { (o: [String: Any]) -> Comprobante? in comprobante(o) }
    }

    private static func siHay(_ texto: String) -> String? { texto.isEmpty ? nil : texto }

    /// «148 en total»; con el tope del API no se sabe cuántos hay, así que se dice «Últimos 100».
    static func cuenta(_ cuantos: Int) -> String? {
        if cuantos == 0 { return nil }
        return cuantos >= tope ? "Últimos \(tope)" : "\(cuantos) en total"
    }

    /// Las órdenes que ya tienen factura vigente.
    static func ordenesFacturadas(_ lista: [Comprobante]) -> Set<String> {
        Set(lista.compactMap { (c: Comprobante) -> String? in c.estadoCrudo == "STAMPED" && !c.esEgreso ? c.ordenId : nil })
    }

    // MARK: Datos fiscales

    /// Los regímenes del SAT que más se usan: el número solo no le dice nada a nadie.
    private static let regimenes: [String: String] = [
        "601": "General de Ley Personas Morales",
        "603": "Personas Morales con Fines no Lucrativos",
        "605": "Sueldos y Salarios",
        "606": "Arrendamiento",
        "612": "Personas Físicas con Actividad Empresarial",
        "616": "Sin obligaciones fiscales",
        "621": "Incorporación Fiscal",
        "625": "Plataformas Tecnológicas",
        "626": "Régimen Simplificado de Confianza",
    ]

    static func nombreDeRegimen(_ clave: String) -> String? { regimenes[clave] }

    static func soloRfc(_ texto: String) -> String {
        let validas: Set<Character> = Set("ABCDEFGHIJKLMNOPQRSTUVWXYZÑ&0123456789")
        return String(texto.uppercased().filter { (c: Character) -> Bool in validas.contains(c) }.prefix(13))
    }

    static func soloDigitos(_ texto: String, _ maximo: Int) -> String {
        let validos: Set<Character> = Set("0123456789")
        return String(texto.filter { (c: Character) -> Bool in validos.contains(c) }.prefix(maximo))
    }

    static func faltas(_ d: DatosFiscalesEscritos) -> [String: String] {
        var f: [String: String] = [:]
        if limpio(d.razonSocial).isEmpty { f["razonSocial"] = "Escribe la razón social, como en la constancia fiscal." }
        if !ReglasDeCompra.rfcValido(d.rfc) { f["rfc"] = "El RFC lleva 12 o 13 caracteres, con homoclave." }
        if limpio(d.codigoPostal).count != 5 { f["codigoPostal"] = "El código postal lleva 5 números." }
        if limpio(d.regimen).count != 3 { f["regimen"] = "El régimen es una clave de 3 números, como 601." }
        return f
    }

    static func cuerpo(_ d: DatosFiscalesEscritos) -> [String: Any] {
        let serie: String = limpio(d.serie)
        let proveedor: String = limpio(d.proveedor)
        let clave: String = limpio(d.claveNueva)
        var o: [String: Any] = [
            "rfc": limpio(d.rfc).uppercased(),
            "legalName": limpio(d.razonSocial),
            "regimenFiscal": limpio(d.regimen),
            "codigoPostal": limpio(d.codigoPostal),
            "serie": serie.isEmpty ? "A" : serie,
            "pacMode": d.real ? "production" : "sandbox",
        ]
        if proveedor.isEmpty { o["pacProvider"] = NSNull() } else { o["pacProvider"] = proveedor }
        if !clave.isEmpty { o["pacApiKey"] = clave }
        return o
    }

    // MARK: Facturar una orden

    /// Los usos que más se piden: los mismos tres que ve el comprador y la web.
    static let usos: [UsoDeFactura] = [
        UsoDeFactura(clave: "G03", nombre: "Gastos en general"),
        UsoDeFactura(clave: "S01", nombre: "Sin efectos fiscales"),
        UsoDeFactura(clave: "P01", nombre: "Por definir"),
    ]

    static func faltas(_ r: ReceptorEscrito) -> [String: String] {
        var f: [String: String] = [:]
        if !ReglasDeCompra.rfcValido(r.rfc) { f["rfc"] = "El RFC lleva 12 o 13 caracteres, con homoclave." }
        if limpio(r.nombre).count < 3 { f["nombre"] = "Escribe el nombre o razón social, como en la constancia fiscal." }
        return f
    }

    static func cuerpoDeTimbrado(ordenId: String, _ r: ReceptorEscrito) -> [String: Any] {
        [
            "orderId": ordenId, "receptorRfc": limpio(r.rfc).uppercased(), "receptorNombre": limpio(r.nombre), "receptorUsoCfdi": r.uso,
        ]
    }

    /// Qué se le dice a quien facturó. `yaEstaban` son los comprobantes que ya se veían: el API devuelve el mismo si la orden ya tenía uno.
    static func aviso(_ c: Comprobante, yaEstaban: Set<String>) -> String {
        if yaEstaban.contains(c.id) { return "Esa orden ya tenía la factura \(c.nombre)." }
        return c.sinValidez ? "Factura \(c.nombre) de prueba, sin validez fiscal." : "Factura \(c.nombre) timbrada."
    }

    /// El motivo en español cuando no se pudo timbrar; `nil` si el error se explica solo (sin señal, sesión vencida).
    static func motivo(codigo: Int, mensaje: String) -> String? {
        let bajo: String = mensaje.lowercased()
        if codigo == 403 && bajo.contains("muestra") { return "Las compras de muestra no se facturan." }
        if codigo == 404 { return "Esa orden no se puede facturar: no está pagada o es de otra organización." }
        if codigo == 400 && bajo.contains("fiscal profile") { return "Primero guarda los datos fiscales." }
        if codigo >= 500 { return "No se pudo timbrar. Revisa el RFC y el nombre, e inténtalo de nuevo." }
        return nil
    }

    private static func limpio(_ texto: String) -> String { texto.trimmingCharacters(in: .whitespacesAndNewlines) }
}

struct FacturacionServicio {
    let red: RecintosRed

    static func de(_ api: ApiClient) -> FacturacionServicio { FacturacionServicio(red: RecintosRed.de(api)) }

    private func pedir(_ metodo: String, _ ruta: String, _ json: [String: Any]? = nil) async throws -> Data {
        guard let json else { return try await red.pedir(metodo, ruta) }
        return try await red.pedir(metodo, ruta, cuerpo: try JSONSerialization.data(withJSONObject: json))
    }

    private func enc(_ s: String) -> String { AdminEventosServicio.enc(s) }

    func perfil(_ org: String) async throws -> PerfilFiscal? {
        Facturacion.perfil(try await pedir("GET", "billing/\(enc(org))/fiscal-profile"))
    }

    func comprobantes(_ org: String) async throws -> [Comprobante] {
        Facturacion.comprobantes(try await pedir("GET", "billing/\(enc(org))/cfdi"))
    }

    func guardar(_ org: String, _ datos: DatosFiscalesEscritos) async throws {
        _ = try await pedir("POST", "billing/\(enc(org))/fiscal-profile", Facturacion.cuerpo(datos))
    }

    /// Órdenes pagadas que coinciden con lo escrito, las más nuevas primero.
    func ordenesPagadas(_ org: String, texto: String) async throws -> [AdminOrdenFila] {
        var ruta: String = "admin/orders?limit=30&status=COMPLETED&organizationId=\(enc(org))"
        if !texto.isEmpty { ruta += "&search=\(enc(texto))" }
        return try JSONDecoder().decode(AdminOrdenesPagina.self, from: try await pedir("GET", ruta)).filas
    }

    func timbrar(_ org: String, ordenId: String, _ receptor: ReceptorEscrito) async throws -> Comprobante {
        let datos: Data
        do {
            datos = try await pedir("POST", "billing/\(enc(org))/cfdi/stamp", Facturacion.cuerpoDeTimbrado(ordenId: ordenId, receptor))
        } catch let e as ApiError {
            guard let motivo = Facturacion.motivo(codigo: e.codigo, mensaje: e.mensajeServidor ?? e.mensaje) else { throw e }
            throw Self.fallo(motivo)
        }
        guard let o = AdminEvJSON.objeto(datos), let c = Facturacion.comprobante(o) else {
            throw Self.fallo("No llegó la factura. Revisa la lista antes de intentarlo de nuevo.")
        }
        return c
    }

    private static func fallo(_ mensaje: String) -> ApiError {
        ApiError(codigo: 400, mensaje: mensaje, mensajeServidor: nil, razon: nil, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil)
    }
}
