import Foundation

// M-ADMIN-2 (iOS) · Compradores y calendario de eventos.
//
// Gemelo de `data/AdminClientes.kt` de Android. El panel web arma su CRM en el navegador con `admin/orders` (no existe un
// `GET /crm`): aquí se hace igual. Se leen las órdenes más recientes, se agrupan por correo y se enseña quién compró, cuánto y
// qué boletos tiene. «Reenviar boletos» es el de la orden (`POST admin/orders/:id/resend-email`).

// MARK: Compradores

/// Quien compró: una o varias órdenes con el mismo correo (o el mismo nombre si el correo es de relleno de la taquilla).
struct NegComprador: Identifiable, Equatable {
    let clave: String
    let nombre: String?
    let correo: String?
    let ordenes: [AdminOrdenFila]

    var id: String { clave }

    var titulo: String {
        if let n = nombre, !n.trimmingCharacters(in: .whitespaces).isEmpty { return n }
        return correo ?? "Sin nombre"
    }

    private static func cobro(_ estado: String) -> Bool {
        let e: String = estado.uppercased()
        return e == "COMPLETED" || e == "PARTIALLY_REFUNDED"
    }

    /// Lo que gastó: las órdenes que sí cobraron (completadas o con reembolso parcial).
    var gastado: Double {
        var suma: Double = 0
        for o in ordenes where Self.cobro(o.estado) { suma += o.esperado }
        return suma
    }

    /// Boletos en órdenes que cobraron.
    var boletos: Int {
        var suma: Int = 0
        for o in ordenes where Self.cobro(o.estado) { suma += o.boletos }
        return suma
    }

    /// Las órdenes de la más nueva a la más vieja.
    var ordenesRecientes: [AdminOrdenFila] {
        ordenes.sorted { (a: AdminOrdenFila, b: AdminOrdenFila) -> Bool in
            (Formato.fecha(a.creada)?.timeIntervalSince1970 ?? 0) > (Formato.fecha(b.creada)?.timeIntervalSince1970 ?? 0)
        }
    }

    var ultimaCompra: String? { ordenesRecientes.first?.creada }

    /// ¿Tiene a dónde reenviarle los boletos? Un correo de relleno de taquilla no cuenta.
    var sePuedeEscribir: Bool {
        guard AdminCorreoRelleno.real(correo) != nil else { return false }
        for o in ordenes where !o.correoEsRelleno { return true }
        return false
    }
}

enum NegOrdenDeCompradores: String, CaseIterable, Identifiable {
    case recientes
    case gasto

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .recientes: return "Más recientes"
        case .gasto: return "Mayor gasto"
        }
    }
}

struct NegDirectorio: Equatable {
    let compradores: [NegComprador]
    let sinIdentificar: Int
}

enum NegCompradoresLogica {
    private static func sinAcentos(_ s: String) -> String {
        s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "es_MX"))
    }

    /// Junta las órdenes por comprador. La clave es el correo en minúsculas; con correo de relleno (venta de taquilla) se usa el
    /// nombre; sin ninguno de los dos la orden no se puede atribuir a nadie y solo se cuenta en `sinIdentificar`.
    static func agrupar(_ ordenes: [AdminOrdenFila], orden: NegOrdenDeCompradores = .recientes) -> NegDirectorio {
        var claves: [String] = []
        var grupos: [String: [AdminOrdenFila]] = [:]
        var sin: Int = 0
        for o in ordenes {
            var clave: String? = nil
            if let correo = AdminCorreoRelleno.real(o.correo)?.lowercased(), !correo.isEmpty {
                clave = "c:" + correo
            } else if let nombre = o.comprador?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(), !nombre.isEmpty {
                clave = "n:" + nombre
            }
            guard let k = clave else {
                sin += 1
                continue
            }
            if grupos[k] == nil {
                grupos[k] = []
                claves.append(k)
            }
            grupos[k]?.append(o)
        }
        var lista: [NegComprador] = []
        for k in claves {
            let os: [AdminOrdenFila] = grupos[k] ?? []
            var nombre: String? = nil
            for o in os {
                if let n = o.comprador?.trimmingCharacters(in: .whitespacesAndNewlines), !n.isEmpty { nombre = n; break }
            }
            var correo: String? = nil
            for o in os {
                if let c = AdminCorreoRelleno.real(o.correo) { correo = c; break }
            }
            lista.append(NegComprador(clave: k, nombre: nombre, correo: correo, ordenes: os))
        }
        switch orden {
        case .recientes:
            lista.sort { (a: NegComprador, b: NegComprador) -> Bool in
                let ta: Double = Formato.fecha(a.ultimaCompra)?.timeIntervalSince1970 ?? 0
                let tb: Double = Formato.fecha(b.ultimaCompra)?.timeIntervalSince1970 ?? 0
                return ta > tb
            }
        case .gasto:
            lista.sort { (a: NegComprador, b: NegComprador) -> Bool in a.gastado > b.gastado }
        }
        return NegDirectorio(compradores: lista, sinIdentificar: sin)
    }

    /// El comprador contiene el texto en nombre, correo o folio de alguna de sus órdenes (sin acentos ni mayúsculas).
    static func coincide(_ c: NegComprador, _ texto: String) -> Bool {
        let q: String = sinAcentos(texto.trimmingCharacters(in: .whitespacesAndNewlines))
        if q.isEmpty { return true }
        if sinAcentos(c.titulo).contains(q) { return true }
        if sinAcentos(c.correo ?? "").contains(q) { return true }
        for o in c.ordenes where sinAcentos(o.folio).contains(q) { return true }
        return false
    }

    /// El CSV de los compradores para Excel: una fila por comprador.
    static func csv(_ compradores: [NegComprador]) -> String {
        var f: [String] = [NegCSV.fila(["nombre", "correo", "ordenes", "boletos", "gastado", "ultima_compra"])]
        for c in compradores {
            f.append(NegCSV.fila([c.nombre ?? "", c.correo ?? "", c.ordenes.count, c.boletos, c.gastado, c.ultimaCompra ?? ""]))
        }
        return f.joined(separator: "\n") + "\n"
    }
}

// MARK: Calendario

struct NegEventoCalendario: Identifiable, Equatable {
    let id: String
    let titulo: String
    let empieza: String?
    let hora: String
    let recinto: String?
    let aforo: Int
    let estado: String
    /// `single` o `series` (un evento con muchas fechas).
    let tipo: String

    var esSerie: Bool { tipo.lowercased() == "series" }
}

/// Un día de la agenda del mes con sus eventos.
struct NegDiaDeAgenda: Identifiable, Equatable {
    let dia: String
    let eventos: [NegEventoCalendario]

    var id: String { dia }
}

struct NegCalendarioMes: Equatable {
    let anio: Int
    let mes: Int
    /// «yyyy-MM-dd» en la hora del evento.
    let porDia: [String: [NegEventoCalendario]]

    var total: Int {
        var n: Int = 0
        for (_, eventos) in porDia { n += eventos.count }
        return n
    }

    /// Los eventos del mes en orden de fecha y hora.
    var agenda: [NegDiaDeAgenda] {
        var salida: [NegDiaDeAgenda] = []
        for dia in porDia.keys.sorted() {
            let eventos: [NegEventoCalendario] = (porDia[dia] ?? []).sorted { (a: NegEventoCalendario, b: NegEventoCalendario) -> Bool in
                a.hora < b.hora
            }
            salida.append(NegDiaDeAgenda(dia: dia, eventos: eventos))
        }
        return salida
    }

    /// `GET events/manage/calendar/:mes/:año`.
    static func leer(_ datos: Data, anio: Int, mes: Int) throws -> NegCalendarioMes {
        let o: [String: Any] = try NegJSON.objeto(datos)
        var dias: [String: [NegEventoCalendario]] = [:]
        if let cal = o["calendar"] as? [String: Any] {
            for (dia, valor) in cal {
                var eventos: [NegEventoCalendario] = []
                for e in NegJSON.lista(valor) {
                    eventos.append(NegEventoCalendario(
                        id: MapaJSON.texto(e["id"]), titulo: MapaJSON.texto(e["title"]), empieza: NegJSON.texto(e["startsAt"]),
                        hora: MapaJSON.texto(e["startTime"]), recinto: NegJSON.texto(e["venue"]), aforo: NegJSON.entero(e["capacity"]),
                        estado: MapaJSON.texto(e["status"]), tipo: NegJSON.texto(e["kind"]) ?? "single"))
                }
                if !eventos.isEmpty { dias[dia] = eventos }
            }
        }
        return NegCalendarioMes(anio: MapaJSON.entero(o["year"]) ?? anio, mes: MapaJSON.entero(o["month"]) ?? mes, porDia: dias)
    }
}

enum NegCalendarioLogica {
    private static let meses: [String] = [
        "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"
    ]

    static func nombreDeMes(_ mes: Int) -> String {
        (1...12).contains(mes) ? meses[mes - 1] : ""
    }

    /// «diciembre 2026».
    static func titulo(anio: Int, mes: Int) -> String { "\(nombreDeMes(mes)) \(anio)" }

    /// El mes de antes o el de después: `delta` = -1 o +1. Pasa de diciembre a enero cambiando el año.
    static func vecino(anio: Int, mes: Int, delta: Int) -> (anio: Int, mes: Int) {
        let indice: Int = anio * 12 + (mes - 1) + delta
        let a: Int = Int((Double(indice) / 12).rounded(.down))
        let m: Int = indice - a * 12 + 1
        return (anio: a, mes: m)
    }

    /// El año y el mes de hoy en México.
    static func actual(_ ahora: Date) -> (anio: Int, mes: Int) {
        let c = Formato.calendarioMx.dateComponents([.year, .month], from: ahora)
        return (anio: c.year ?? 2026, mes: c.month ?? 1)
    }

    /// Las casillas de un mes en filas de siete empezando en lunes: `nil` son los huecos antes del día 1 y después del último;
    /// el resto es «yyyy-MM-dd». Siempre un múltiplo de siete.
    static func casillas(anio: Int, mes: Int) -> [String?] {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "UTC") ?? .current
        var partes = DateComponents()
        partes.year = anio
        partes.month = mes
        partes.day = 1
        guard let primero = c.date(from: partes), let rango = c.range(of: .day, in: .month, for: primero) else { return [] }
        let diaSemana: Int = c.component(.weekday, from: primero)
        let huecos: Int = (diaSemana + 5) % 7
        var lista: [String?] = Array(repeating: nil, count: huecos)
        for d in rango { lista.append(String(format: "%04d-%02d-%02d", anio, mes, d)) }
        while lista.count % 7 != 0 { lista.append(nil) }
        return lista
    }

    /// «15 dic» o «Hoy» para el encabezado de un día de la agenda.
    static func tituloDeDia(_ iso: String, hoy: String) -> String {
        if iso == hoy { return "Hoy · " + NegPeriodoLogica.etiquetaDeDia(iso) }
        return NegPeriodoLogica.etiquetaDeDia(iso)
    }

    static func etiquetaDeEstado(_ estado: String) -> String {
        switch estado.uppercased() {
        case "DRAFT": return "Borrador"
        case "PUBLISHED", "ON_SALE": return "A la venta"
        case "SOLD_OUT": return "Agotado"
        case "CANCELLED": return "Cancelado"
        case "COMPLETED": return "Terminado"
        case "POSTPONED": return "Pospuesto"
        case "": return "Sin estado"
        default: return AdminEtiquetas.humanizar(estado)
        }
    }
}
