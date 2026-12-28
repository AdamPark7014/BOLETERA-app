import Foundation
import Observation

// Ventas cruzadas del promotor (`GET promoter/events/:eventId/sales-matrix`) y lo que queda por vender.
// Las mismas reglas que Android (`data/VentasCruzadas.kt`, `data/PorVender.kt`) y que la web del promotor: la cuenta de cada celda la
// hace el API; aquí solo se agrupa por familia de zonas y por canal, tipo de comprador o día.

// MARK: Respuesta

struct PromotorCruceZona: Decodable, Equatable {
    let id: String
    let nombre: String
    let precio: Double
    let cupo: Int?

    private enum CodingKeys: String, CodingKey { case offerId, name, price, capacity }

    init(id: String, nombre: String, precio: Double = 0, cupo: Int? = nil) {
        self.id = id
        self.nombre = nombre
        self.precio = precio
        self.cupo = cupo
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            id: c.texto(.offerId) ?? "", nombre: c.texto(.name) ?? "Sin nombre",
            precio: c.numero(.price) ?? 0, cupo: c.entero(.capacity)
        )
    }
}

struct PromotorCruceCelda: Decodable, Equatable {
    let zonaId: String
    let dia: String
    let canal: String
    let tipo: String
    let boletos: Int
    let ingreso: Double

    private enum CodingKeys: String, CodingKey { case offerId, day, channel, buyerType, tickets, revenue }

    init(zonaId: String, dia: String, canal: String, tipo: String = "General", boletos: Int, ingreso: Double) {
        self.zonaId = zonaId
        self.dia = dia
        self.canal = canal
        self.tipo = tipo
        self.boletos = boletos
        self.ingreso = ingreso
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            zonaId: c.texto(.offerId) ?? "", dia: c.texto(.day) ?? "", canal: c.texto(.channel) ?? "",
            tipo: c.texto(.buyerType) ?? "General", boletos: c.entero(.tickets) ?? 0, ingreso: c.numero(.revenue) ?? 0
        )
    }
}

struct PromotorCruce: Decodable, Equatable {
    let zonas: [PromotorCruceZona]
    let celdas: [PromotorCruceCelda]

    private enum CodingKeys: String, CodingKey { case zones, cells }

    init(zonas: [PromotorCruceZona], celdas: [PromotorCruceCelda]) {
        self.zonas = zonas
        self.celdas = celdas
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            zonas: c.lista(.zones, de: PromotorCruceZona.self).filter { (z: PromotorCruceZona) -> Bool in !z.id.isEmpty },
            celdas: c.lista(.cells, de: PromotorCruceCelda.self).filter { (x: PromotorCruceCelda) -> Bool in
                !x.zonaId.isEmpty && !x.dia.isEmpty
            }
        )
    }

    /// Sin ventas no hay nada que cruzar: se queda la lista simple de zonas.
    var seMuestra: Bool { celdas.contains { (x: PromotorCruceCelda) -> Bool in x.boletos > 0 } }
}

// MARK: Tabla

enum PromotorCruceDimension: Int, CaseIterable {
    case canal, tipo, dia

    var titulo: String {
        switch self {
        case .canal: return "Canal"
        case .tipo: return "Tipo"
        case .dia: return "Día"
        }
    }

    var descripcion: String {
        switch self {
        case .canal: return "canal de venta"
        case .tipo: return "tipo de comprador"
        case .dia: return "día"
        }
    }
}

struct PromotorCruceColumna: Equatable {
    let clave: String
    let etiqueta: String
    let total: Double
}

struct PromotorCruceFila: Equatable {
    let zona: String
    let total: Double
    /// En el mismo orden que las columnas.
    let porColumna: [Double]
    let aforo: Int
    let vendidos: Int
}

struct PromotorCruceTabla: Equatable {
    let columnas: [PromotorCruceColumna]
    let filas: [PromotorCruceFila]
    let boletos: Int
    let ingreso: Double

    var total: Double { columnas.reduce(0) { (s: Double, c: PromotorCruceColumna) -> Double in s + c.total } }
    /// Todo cayó en una sola columna: se dice con palabras y no se pinta el reparto.
    var unica: PromotorCruceColumna? { columnas.count == 1 ? columnas.first : nil }
}

enum PromotorCruceLogica {
    /// Cuántos días se enseñan al cruzar por día: los últimos con ventas.
    static let dias = 7

    /// «Platea 103 · Visibilidad limitada» es «Platea» y «Nivel 300 · 301» es «Nivel 300»: la misma regla de la web y de Android.
    static func familia(_ nombre: String) -> String {
        let partes: [String] = nombre.components(separatedBy: " · ").filter { (p: String) -> Bool in
            p.range(of: "visibilidad|vista (limitada|parcial)", options: [.regularExpression, .caseInsensitive]) == nil
        }
        if partes.count > 1 { return partes.dropLast().joined(separator: " · ") }
        let primera: String = partes.first ?? nombre
        guard let corte = primera.range(of: "(?<=\\D)\\s+\\d{2,4}[A-Z]?$", options: .regularExpression) else { return primera }
        let base: String = String(primera[..<corte.lowerBound]).trimmingCharacters(in: .whitespaces)
        return base.isEmpty ? primera : base
    }

    static func canal(_ clave: String) -> String {
        switch clave.uppercased() {
        case "WEB": return "En línea"
        case "MOBILE": return "App"
        case "TAQUILLA": return "Taquilla"
        case "PHONE": return "Teléfono"
        case "ADMIN": return "Oficina"
        case "PROMOTER": return "Promotor"
        case "CORPORATE": return "Empresas"
        case "API": return "Aliados"
        case "AFFILIATE": return "Afiliados"
        case "INVITATION": return "Invitación"
        case "VIP": return "VIP"
        case "": return "Sin canal"
        default: return clave.prefix(1).uppercased() + clave.dropFirst().lowercased()
        }
    }

    /// Una fila por familia (también las que van en cero) y una columna por canal, tipo o día. El aforo y los vendidos salen del resumen.
    static func tabla(
        _ cruce: PromotorCruce, por dimension: PromotorCruceDimension, enDinero: Bool, zonas: [PromotorZona]
    ) -> PromotorCruceTabla {
        func clave(_ x: PromotorCruceCelda) -> String {
            switch dimension {
            case .canal: return x.canal
            case .tipo: return x.tipo
            case .dia: return x.dia
            }
        }
        func valor(_ x: PromotorCruceCelda) -> Double { enDinero ? x.ingreso : Double(x.boletos) }

        var boletosPorClave: [String: Int] = [:]
        for x in cruce.celdas { boletosPorClave[clave(x), default: 0] += x.boletos }
        let claves: [String]
        if dimension == .dia {
            claves = Array(boletosPorClave.keys.sorted().suffix(dias))
        } else {
            claves = boletosPorClave.keys.sorted { (a: String, b: String) -> Bool in
                let va: Int = boletosPorClave[a] ?? 0
                let vb: Int = boletosPorClave[b] ?? 0
                return va == vb ? a < b : va > vb
            }
        }
        let visibles: Set<String> = Set(claves)
        let celdas: [PromotorCruceCelda] = cruce.celdas.filter { (x: PromotorCruceCelda) -> Bool in visibles.contains(clave(x)) }

        var familiaDe: [String: String] = [:]
        for z in cruce.zonas { familiaDe[z.id] = familia(z.nombre) }

        var aforo: [String: Int] = [:]
        var vendidos: [String: Int] = [:]
        var precio: [String: Double] = [:]
        var dinero: [String: Double] = [:]
        var suma: [String: [String: Double]] = [:]
        for z in zonas {
            let f: String = familia(z.nombre)
            aforo[f, default: 0] += z.capacidad
            vendidos[f, default: 0] += z.vendidos
            precio[f] = max(precio[f] ?? 0, z.precio)
        }
        var totales: [String: Double] = [:]
        for x in celdas {
            let f: String = familiaDe[x.zonaId] ?? "Otra zona"
            suma[f, default: [:]][clave(x), default: 0] += valor(x)
            totales[clave(x), default: 0] += valor(x)
            dinero[f, default: 0] += x.ingreso
        }

        let nombres: Set<String> = Set(aforo.keys).union(suma.keys)
        // La que más dinero dejó primero; a igual dinero, la más cara. Las que van en cero quedan al final, a la vista.
        let ordenadas: [String] = nombres.sorted { (a: String, b: String) -> Bool in
            let da: Double = dinero[a] ?? 0
            let db: Double = dinero[b] ?? 0
            if da != db { return da > db }
            let pa: Double = precio[a] ?? 0
            let pb: Double = precio[b] ?? 0
            return pa == pb ? a < b : pa > pb
        }
        let filas: [PromotorCruceFila] = ordenadas.map { (f: String) -> PromotorCruceFila in
            let porColumna: [Double] = claves.map { (k: String) -> Double in suma[f]?[k] ?? 0 }
            return PromotorCruceFila(
                zona: f, total: porColumna.reduce(0, +), porColumna: porColumna, aforo: aforo[f] ?? 0, vendidos: vendidos[f] ?? 0)
        }
        let columnas: [PromotorCruceColumna] = claves.map { (k: String) -> PromotorCruceColumna in
            let etiqueta: String
            switch dimension {
            case .canal: etiqueta = canal(k)
            case .tipo: etiqueta = k
            case .dia: etiqueta = Formato.diaCorto(k)
            }
            return PromotorCruceColumna(clave: k, etiqueta: etiqueta, total: totales[k] ?? 0)
        }
        return PromotorCruceTabla(
            columnas: columnas, filas: filas,
            boletos: celdas.reduce(0) { (s: Int, x: PromotorCruceCelda) -> Int in s + x.boletos },
            ingreso: celdas.reduce(0) { (s: Double, x: PromotorCruceCelda) -> Double in s + x.ingreso }
        )
    }

    static func explicacion(_ t: PromotorCruceTabla, _ dimension: PromotorCruceDimension) -> String {
        guard let unica = t.unica else {
            switch dimension {
            case .canal: return "Cada zona por canal de venta."
            case .tipo: return "Cada zona por tipo de comprador."
            case .dia: return "Cada zona por día, los últimos \(dias) con ventas."
            }
        }
        switch dimension {
        case .canal: return "Todo se vendió por \(unica.etiqueta)."
        case .tipo: return "Un solo tipo de comprador: \(unica.etiqueta)."
        case .dia: return "Todo se vendió el \(unica.etiqueta)."
        }
    }
}

// MARK: Lo que queda por vender

struct PromotorZonaPorVender: Equatable, Identifiable {
    let zona: String
    let disponibles: Int
    let vendidos: Int
    let aforo: Int
    /// Disponibles por precio de lista.
    let importe: Double

    var id: String { zona }
}

struct PromotorPorVender: Equatable {
    let disponibles: Int
    let apartados: Int
    let importe: Double
    /// La que más dinero tiene pendiente, primero.
    let zonas: [PromotorZonaPorVender]

    static func de(_ zonas: [PromotorZona]) -> PromotorPorVender {
        var orden: [String] = []
        var grupos: [String: [PromotorZona]] = [:]
        for z in zonas {
            let f: String = PromotorCruceLogica.familia(z.nombre)
            if grupos[f] == nil { orden.append(f) }
            grupos[f, default: []].append(z)
        }
        let filas: [PromotorZonaPorVender] = orden.map { (f: String) -> PromotorZonaPorVender in
            let g: [PromotorZona] = grupos[f] ?? []
            var disponibles = 0, vendidos = 0, aforo = 0
            var importe = 0.0
            for z in g {
                disponibles += z.disponibles
                vendidos += z.vendidos
                aforo += z.capacidad
                importe += Double(z.disponibles) * z.precio
            }
            return PromotorZonaPorVender(zona: f, disponibles: disponibles, vendidos: vendidos, aforo: aforo, importe: importe)
        }
        return PromotorPorVender(
            disponibles: zonas.reduce(0) { (s: Int, z: PromotorZona) -> Int in s + z.disponibles },
            apartados: zonas.reduce(0) { (s: Int, z: PromotorZona) -> Int in s + z.apartados },
            importe: filas.reduce(0) { (s: Double, z: PromotorZonaPorVender) -> Double in s + z.importe },
            zonas: filas.sorted { (a: PromotorZonaPorVender, b: PromotorZonaPorVender) -> Bool in
                a.importe == b.importe ? a.zona < b.zona : a.importe > b.importe
            }
        )
    }

    /// «203 boletos a precio de lista · 4 apartados ahora».
    var detalle: String {
        let base = "\(Formato.boletos(disponibles)) a precio de lista"
        if apartados == 0 { return base }
        return base + (apartados == 1 ? " · 1 apartado ahora" : " · \(Formato.entero(apartados)) apartados ahora")
    }
}

// MARK: Carga

/// El cruce del evento abierto. Es un dato de apoyo: mientras carga o si falla, la pantalla enseña la lista simple de zonas.
@MainActor
@Observable
final class PromotorCruceModelo {
    private(set) var datos: PromotorCruce?
    private(set) var eventoId: String?

    func cargar(api: ApiClient, eventoId: String) async {
        if self.eventoId != eventoId {
            self.eventoId = eventoId
            datos = nil
        }
        guard let nuevo = try? await api.get(PromotorRutas.cruce(eventoId), como: PromotorCruce.self) else { return }
        guard self.eventoId == eventoId else { return }
        datos = nuevo
    }

    /// Se refresca al mismo paso que el resumen y se corta sola cuando la tarea se cancela.
    func vigilar(api: ApiClient, eventoId: String) async {
        while !Task.isCancelled {
            await cargar(api: api, eventoId: eventoId)
            do {
                try await Task.sleep(nanoseconds: UInt64(PromotorAjustes.segundosRefresco) * 1_000_000_000)
            } catch {
                return
            }
        }
    }
}
