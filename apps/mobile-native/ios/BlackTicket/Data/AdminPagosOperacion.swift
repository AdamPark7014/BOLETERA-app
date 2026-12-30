import Foundation
import Observation

// Dinero y operación del admin en el teléfono (ronda de la ficha del evento y del Perfil):
//
//   · Pagos a organizadores («liquidaciones»): `GET admin/payouts`, `POST admin/payouts/:id/process` y `/complete`.
//   · Pagos a vendedores de reventa: `GET admin/resale/seller-payouts` y `POST admin/resale/seller-payouts/:id/paid`.
//   · Reventa de un evento: `GET resale/events/:id/stats` y `GET resale/listings?eventId=`.
//   · Acceso en vivo de un evento: `GET metrics/access?eventId=`.
//   · Apartados y cortesías de un evento: `GET metrics/inventory?eventId=` y `GET admin/orders?channel=COURTESY&eventId=`.
//
// La regla vive en el API; aquí solo se lee y se dice en palabras. Las dos escrituras de dinero marcan un estado (no mueven
// dinero: el depósito se hace en el banco) y van sin reintento automático: un reintento a ciegas no debe marcar dos veces.

// MARK: Permisos

enum AdminOperacionPermisos {
    private static func es(_ rol: String?, _ roles: Set<String>) -> Bool {
        guard let r = rol?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased(), !r.isEmpty else { return false }
        return roles.contains(r)
    }

    /// «Pagos y liquidaciones» del Perfil: quien administra o lleva las finanzas.
    static func puedeVerPagos(_ rol: String?) -> Bool { modulosDe(rol).contains("admin.pagos") }

    /// `admin/payouts`: lo leen administración y Finanzas; marcarlo es solo de administración (`puedeLiquidar`).
    static func puedeVerLiquidaciones(_ rol: String?) -> Bool { es(rol, ["ADMIN", "SUPER_ADMIN", "FINANCE"]) }

    /// Marcar una liquidación en proceso o pagada.
    static func puedeLiquidar(_ rol: String?) -> Bool { es(rol, ["ADMIN", "SUPER_ADMIN"]) }

    /// `admin/resale/seller-payouts`: administración y finanzas.
    static func puedeVerPagosDeReventa(_ rol: String?) -> Bool { es(rol, ["ADMIN", "SUPER_ADMIN", "FINANCE"]) }

    /// Marcar un pago a vendedor como depositado.
    static func puedeMarcarReventa(_ rol: String?) -> Bool { es(rol, ["ADMIN", "SUPER_ADMIN", "FINANCE"]) }
}

// MARK: Lectura tolerante

enum AdminLecturaJSON {
    /// El cuerpo como lista de objetos: un arreglo, o un objeto que trae la lista bajo alguna de las `llaves`.
    static func filas(_ datos: Data, llaves: [String]) throws -> [[String: Any]] {
        let crudo: Any = try JSONSerialization.jsonObject(with: datos)
        if let arreglo = crudo as? [Any] { return NegJSON.lista(arreglo) }
        if let objeto = crudo as? [String: Any] {
            for llave in llaves {
                if let lista = objeto[llave] as? [Any] { return NegJSON.lista(lista) }
            }
            return []
        }
        throw URLError(.cannotParseResponse)
    }

    /// Un número que no es finito («NaN», «Infinity» que el servidor arma al dividir entre cero) no es un dato.
    static func finito(_ valor: Any?) -> Double? {
        guard let d = MapaJSON.numero(valor), d.isFinite else { return nil }
        return d
    }
}

// MARK: Liquidaciones (pagos a organizadores)

struct AdminLiquidacion: Equatable, Identifiable {
    let id: String
    let bruto: Double
    let comision: Double
    let neto: Double
    /// `nil` cuando el servidor dice que la moneda es ambigua: el importe va sin símbolo.
    let moneda: String?
    let estado: String
    let referencia: String?
    let inicio: String?
    let fin: String?

    var abierta: Bool { estado == "PENDING" || estado == "PROCESSING" }
    var pendiente: Bool { estado == "PENDING" }
    var enProceso: Bool { estado == "PROCESSING" }
}

struct AdminPagoReventa: Equatable, Identifiable {
    let id: String
    let folio: String
    /// Lo que se le deposita al vendedor.
    let neto: Double
    /// Lo que se quedó la plataforma.
    let cargo: Double
    let moneda: String
    let pagado: Bool
    /// La CLABE que manda el API ya enmascarada («••••1234»).
    let clabe: String?
    let referencia: String?
    let pagadoEl: String?
    let completadaEl: String?
    let evento: String
}

enum AdminPagosLogica {
    static func etiquetaLiquidacion(_ estado: String) -> String {
        switch estado.uppercased() {
        case "PENDING": return "Pendiente"
        case "PROCESSING": return "En proceso"
        case "COMPLETED": return "Pagada"
        case "FAILED": return "Fallida"
        case "CANCELLED": return "Cancelada"
        default: return estado.isEmpty ? "Sin estado" : estado
        }
    }

    /// El importe con su moneda, con centavos solo si los hay (igual que `importeDePago` de Android). MXN va como «$1,234.50» o «$15,640»; otra moneda lleva su código; una ambigua va sin símbolo.
    static func importe(_ valor: Double, moneda: String?) -> String {
        let conPesos: String = Formato.pesos(valor)
        guard let codigo = moneda?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased(), !codigo.isEmpty else {
            return conPesos.replacingOccurrences(of: "$", with: "")
        }
        if codigo == "MXN" { return conPesos }
        return conPesos.replacingOccurrences(of: "$", with: "") + " " + codigo
    }

    /// La suma de varios importes, solo si todos van en la misma moneda: sumar pesos con dólares no es un dato. `nil` si no hay o se mezclan.
    static func totalDeUnaMoneda(_ importes: [(valor: Double, moneda: String?)]) -> String? {
        guard let primero = importes.first else { return nil }
        let moneda: String? = primero.moneda?.uppercased()
        var suma: Double = 0
        for i in importes {
            if i.moneda?.uppercased() != moneda { return nil }
            suma += i.valor
        }
        return importe(suma, moneda: moneda)
    }

    /// La referencia que se escribió, sin espacios sobrantes y con el tope del API (120). `nil` si quedó vacía.
    static func referenciaLimpia(_ texto: String) -> String? {
        let limpia: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpia.isEmpty { return nil }
        return String(limpia.prefix(120))
    }

    /// «1 oct – 31 oct».
    static func periodo(inicio: String?, fin: String?) -> String {
        let a: String = Formato.diaMes(inicio)
        let b: String = Formato.diaMes(fin)
        if a.isEmpty && b.isEmpty { return "Periodo sin fechas" }
        if a.isEmpty { return b }
        if b.isEmpty || a == b { return a }
        return a + " – " + b
    }

    static func leerLiquidaciones(_ datos: Data) throws -> [AdminLiquidacion] {
        let filas: [[String: Any]] = try AdminLecturaJSON.filas(datos, llaves: ["payouts", "items"])
        var salida: [AdminLiquidacion] = []
        for f in filas {
            let id: String = MapaJSON.texto(f["id"])
            guard !MapaJSON.vacio(id) else { continue }
            let ambigua: Bool = MapaJSON.booleano(f["currencyAmbiguous"])
            let moneda: String? = ambigua ? nil : NegJSON.texto(f["currency"])
            salida.append(AdminLiquidacion(
                id: id,
                bruto: NegJSON.dinero(f["grossRevenue"]),
                comision: NegJSON.dinero(f["commission"]),
                neto: NegJSON.dinero(f["netAmount"]),
                moneda: moneda,
                estado: MapaJSON.texto(f["status"]).uppercased(),
                referencia: NegJSON.texto(f["referenceId"]),
                inicio: NegJSON.texto(f["periodStart"]),
                fin: NegJSON.texto(f["periodEnd"])))
        }
        return salida
    }

    static func leerPagosReventa(_ datos: Data) throws -> [AdminPagoReventa] {
        let filas: [[String: Any]] = try AdminLecturaJSON.filas(datos, llaves: ["payouts", "items", "rows"])
        var salida: [AdminPagoReventa] = []
        for f in filas {
            let id: String = MapaJSON.texto(f["id"])
            guard !MapaJSON.vacio(id) else { continue }
            let evento: [String: Any] = (f["event"] as? [String: Any]) ?? [:]
            let moneda: String = NegJSON.texto(f["currency"]) ?? "MXN"
            salida.append(AdminPagoReventa(
                id: id,
                folio: NegJSON.texto(f["publicId"]) ?? String(id.prefix(8)),
                neto: NegJSON.dinero(f["sellerPayout"]),
                cargo: NegJSON.dinero(f["fee"]),
                moneda: moneda,
                pagado: MapaJSON.texto(f["payoutStatus"]).uppercased() == "PAID",
                clabe: NegJSON.texto(f["sellerClabe"]),
                referencia: NegJSON.texto(f["payoutReference"]),
                pagadoEl: NegJSON.texto(f["payoutPaidAt"]),
                completadaEl: NegJSON.texto(f["completedAt"]),
                evento: NegJSON.texto(evento["title"]) ?? "Evento"))
        }
        return salida
    }
}

enum AdminFiltroPagosReventa: String, CaseIterable, Identifiable {
    case porPagar
    case pagados
    case todos

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .porPagar: return "Por pagar"
        case .pagados: return "Pagados"
        case .todos: return "Todos"
        }
    }

    /// El `status` que se manda al API (`nil` = todos).
    var estado: String? {
        switch self {
        case .porPagar: return "PENDING"
        case .pagados: return "PAID"
        case .todos: return nil
        }
    }
}

struct AdminPagosServicio {
    let api: ApiClient

    func liquidaciones() async throws -> [AdminLiquidacion] {
        let datos: Data = try await api.get("admin/payouts")
        return try AdminPagosLogica.leerLiquidaciones(datos)
    }

    /// PENDING → PROCESSING. La referencia es opcional en este paso.
    func procesar(id: String, referencia: String?) async throws {
        var cuerpo: [String: Any] = [:]
        if let referencia { cuerpo["referenceId"] = referencia }
        _ = try await api.post("admin/payouts/\(PromotorRutas.segmento(id))/process", json: cuerpo, reintentar503: false)
    }

    /// PROCESSING → COMPLETED. La referencia del depósito es obligatoria.
    func completar(id: String, referencia: String) async throws {
        let cuerpo: [String: Any] = ["referenceId": referencia]
        _ = try await api.post("admin/payouts/\(PromotorRutas.segmento(id))/complete", json: cuerpo, reintentar503: false)
    }

    func pagosDeReventa(estado: String?) async throws -> [AdminPagoReventa] {
        var consulta: [String: String?] = [:]
        if let estado { consulta["status"] = estado }
        let datos: Data = try await api.get("admin/resale/seller-payouts", consulta: consulta)
        return try AdminPagosLogica.leerPagosReventa(datos)
    }

    func marcarReventaPagada(id: String, referencia: String) async throws {
        let cuerpo: [String: Any] = ["reference": referencia]
        _ = try await api.post(
            "admin/resale/seller-payouts/\(PromotorRutas.segmento(id))/paid", json: cuerpo, reintentar503: false)
    }
}

// MARK: Reventa de un evento

struct AdminAnuncioReventa: Equatable, Identifiable {
    let id: String
    let zona: String
    /// «Fila C · asiento 12», o `nil` si la zona no tiene asientos numerados.
    let lugar: String?
    let pedido: Double
    let original: Double?
    let ofertas: Int

    var sobreprecio: Double? { AdminReventaLogica.sobreprecio(pedido: pedido, original: original) }
    var enAlerta: Bool { AdminReventaLogica.enAlerta(sobreprecio) }
}

struct AdminReventaEvento: Equatable {
    let activos: Int
    let vendidos: Int
    let volumen: Double
    let precioMedio: Double?
    let sobreprecioMedio: Double?
    let sobreprecioMaximo: Double?
    let anuncios: [AdminAnuncioReventa]

    var enAlerta: Int {
        var n: Int = 0
        for a in anuncios where a.enAlerta { n += 1 }
        return n
    }
}

enum AdminReventaLogica {
    /// A partir de este sobreprecio (%) un anuncio merece revisión (el mismo umbral de la web).
    static let umbral: Double = 20

    static func sobreprecio(pedido: Double, original: Double?) -> Double? {
        guard let original, original > 0, pedido.isFinite else { return nil }
        return (pedido - original) / original * 100
    }

    static func enAlerta(_ sobreprecio: Double?) -> Bool {
        guard let sobreprecio else { return false }
        return sobreprecio > umbral
    }

    /// «+25 %», «-10 %» o «igual».
    static func textoSobreprecio(_ valor: Double?) -> String {
        guard let valor, valor.isFinite else { return "Sin dato" }
        let r: Int = Int(valor.rounded())
        if r == 0 { return "Igual al original" }
        return (r > 0 ? "+" : "") + String(r) + " %"
    }

    static func rutaEstadisticas(_ eventoId: String) -> String { "resale/events/\(PromotorRutas.segmento(eventoId))/stats" }

    static func leer(estadisticas: Data, anuncios: Data) throws -> AdminReventaEvento {
        let e: [String: Any] = try NegJSON.objeto(estadisticas)
        let marca: [String: Any] = (e["markup"] as? [String: Any]) ?? [:]
        let lista: [[String: Any]] = try AdminLecturaJSON.filas(anuncios, llaves: ["listings", "items"])
        var filas: [AdminAnuncioReventa] = []
        for a in lista {
            let id: String = MapaJSON.texto(a["id"])
            guard !MapaJSON.vacio(id) else { continue }
            let boleto: [String: Any] = (a["ticket"] as? [String: Any]) ?? [:]
            let oferta: [String: Any] = (boleto["offer"] as? [String: Any]) ?? [:]
            let comparacion: [String: Any] = (a["priceComparison"] as? [String: Any]) ?? [:]
            let zona: String = NegJSON.texto(oferta["name"]) ?? NegJSON.texto(oferta["zone"]) ?? NegJSON.texto(boleto["section"]) ?? "Zona"
            let original: Double? = AdminLecturaJSON.finito(comparacion["originalPrice"]) ?? AdminLecturaJSON.finito(oferta["basePrice"])
            filas.append(AdminAnuncioReventa(
                id: id,
                zona: zona,
                lugar: lugar(fila: NegJSON.texto(boleto["row"]), asiento: NegJSON.texto(boleto["seatNumber"])),
                pedido: NegJSON.dinero(a["askingPrice"]),
                original: original,
                ofertas: NegJSON.entero(a["pendingOffers"])))
        }
        // Lo más caro (contra su precio original) arriba: es lo que hay que revisar.
        filas.sort { (a: AdminAnuncioReventa, b: AdminAnuncioReventa) -> Bool in
            (a.sobreprecio ?? -Double.infinity) > (b.sobreprecio ?? -Double.infinity)
        }
        return AdminReventaEvento(
            activos: NegJSON.entero(e["activeListings"]),
            vendidos: NegJSON.entero(e["soldListings"]),
            volumen: NegJSON.dinero(e["totalVolume"]),
            precioMedio: AdminLecturaJSON.finito(e["avgResalePrice"]).flatMap { (v: Double) -> Double? in v > 0 ? v : nil },
            sobreprecioMedio: AdminLecturaJSON.finito(marca["avg"]),
            sobreprecioMaximo: AdminLecturaJSON.finito(marca["max"]),
            anuncios: filas)
    }

    static func lugar(fila: String?, asiento: String?) -> String? {
        var partes: [String] = []
        if let fila { partes.append("Fila " + fila) }
        if let asiento { partes.append("asiento " + asiento) }
        return partes.isEmpty ? nil : partes.joined(separator: " · ")
    }
}

@MainActor
@Observable
final class AdminReventaModelo {
    var pantalla = AdminPantallaEstado<AdminReventaEvento>()

    func cargar(api: ApiClient, eventoId: String) async {
        pantalla.empezar()
        do {
            let estadisticas: Data = try await api.get(AdminReventaLogica.rutaEstadisticas(eventoId), auth: false)
            let anuncios: Data = try await api.get("resale/listings", consulta: ["eventId": eventoId, "limit": "50"], auth: false)
            pantalla.exito(try AdminReventaLogica.leer(estadisticas: estadisticas, anuncios: anuncios))
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
        }
    }
}

// MARK: Acceso en vivo de un evento

struct AdminPuntoAcceso: Equatable, Identifiable {
    let id: String
    let nombre: String
    let entradas: Int
    /// 0 a 100.
    let porcentaje: Double
}

struct AdminAcceso: Equatable {
    let entraron: Int
    let vendidos: Int
    let sinEntrar: Int
    let puntos: [AdminPuntoAcceso]

    /// 0 a 1: lo que ya entró sobre lo vendido.
    var avance: Double {
        guard vendidos > 0 else { return 0 }
        return min(max(Double(entraron) / Double(vendidos), 0), 1)
    }
}

enum AdminAccesoLogica {
    static let ruta = "metrics/access"

    /// Las últimas 48 horas: cubre la función de hoy y la de ayer sin traer meses de escaneos.
    static func consulta(eventoId: String, ahora: Date) -> [String: String?] {
        let desde: Date = ahora.addingTimeInterval(-48 * 3600)
        return NegConsulta.reporte(desde: Formato.iso(desde), hasta: Formato.iso(ahora), eventoId: eventoId)
    }

    static func leer(_ datos: Data) throws -> AdminAcceso {
        let o: [String: Any] = try NegJSON.objeto(datos)
        let vendidos: Int = NegJSON.entero(o["ticketsSold"])
        let entraron: Int = NegJSON.entero(o["ticketsCheckedIn"])
        let sinEntrar: Int = MapaJSON.entero(o["ticketsNoShow"]) ?? max(0, vendidos - entraron)
        let trafico: [String: Any] = (o["trafficByAccessPoint"] as? [String: Any]) ?? [:]
        var puntos: [AdminPuntoAcceso] = []
        for fila in NegJSON.lista(trafico["rows"]) {
            let llave: String = MapaJSON.texto(fila["key"])
            let nombre: String = NegJSON.texto(fila["label"]) ?? llave
            guard !MapaJSON.vacio(nombre) else { continue }
            puntos.append(AdminPuntoAcceso(
                id: llave.isEmpty ? nombre : llave,
                nombre: nombre,
                entradas: NegJSON.entero(fila["value"]),
                porcentaje: AdminLecturaJSON.finito(fila["percentOfTotal"]) ?? 0))
        }
        puntos.sort { (a: AdminPuntoAcceso, b: AdminPuntoAcceso) -> Bool in a.entradas > b.entradas }
        return AdminAcceso(entraron: entraron, vendidos: vendidos, sinEntrar: sinEntrar, puntos: puntos)
    }

    /// «Entró el 62 %» (sin decimales); sin boletos vendidos no hay porcentaje que decir.
    static func resumen(_ a: AdminAcceso) -> String {
        if a.vendidos == 0 { return "Todavía no hay boletos vendidos." }
        if a.entraron == 0 { return "Aún no entra nadie." }
        return "Ha entrado el \(Int((a.avance * 100).rounded())) % de lo vendido."
    }
}

@MainActor
@Observable
final class AdminAccesoModelo {
    var pantalla = AdminPantallaEstado<AdminAcceso>()
    private(set) var actualizadoEn: Date?

    func cargar(api: ApiClient, eventoId: String) async {
        pantalla.empezar()
        do {
            let datos: Data = try await api.get(
                AdminAccesoLogica.ruta, consulta: AdminAccesoLogica.consulta(eventoId: eventoId, ahora: Date()))
            pantalla.exito(try AdminAccesoLogica.leer(datos))
            actualizadoEn = Date()
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
        }
    }
}

// MARK: Apartados, bloqueos y cortesías de un evento

struct AdminApartados: Equatable {
    let capacidad: Int
    let vendidos: Int
    let apartados: Int
    let bloqueados: Int
    let disponibles: Int
    /// Las zonas que tienen algo apartado.
    let zonas: [NegOcupacionZona]
    /// Las últimas órdenes de cortesía del evento; `nil` si el rol no puede leer órdenes.
    let cortesias: [AdminOrdenFila]?
}

enum AdminApartadosLogica {
    static func leer(inventario: Data, eventoId: String, cortesias: [AdminOrdenFila]?) throws -> AdminApartados {
        let o: [String: Any] = try NegJSON.objeto(inventario)
        let r: [String: Any] = (o["summary"] as? [String: Any]) ?? [:]
        let todas: [NegOcupacionZona] = try NegOcupacionZona.leer(inventario, eventoId: eventoId)
        let conApartados: [NegOcupacionZona] = todas.filter { (z: NegOcupacionZona) -> Bool in z.apartados > 0 }
        let apartados: Int = MapaJSON.entero(r["held"]) ?? MapaJSON.entero(r["activeHolds"]) ?? 0
        return AdminApartados(
            capacidad: NegJSON.entero(r["totalCapacity"]),
            vendidos: NegJSON.entero(r["sold"]),
            apartados: apartados,
            bloqueados: NegJSON.entero(r["blocked"]),
            disponibles: NegJSON.entero(r["available"]),
            zonas: conApartados,
            cortesias: cortesias)
    }

    /// Cuánto cuesta decirlo: «3 boletos de cortesía».
    static func boletos(_ n: Int) -> String { n == 1 ? "1 boleto" : "\(n) boletos" }
}

@MainActor
@Observable
final class AdminApartadosModelo {
    var pantalla = AdminPantallaEstado<AdminApartados>()

    func cargar(api: ApiClient, eventoId: String, puedeLeerOrdenes: Bool) async {
        pantalla.empezar()
        do {
            let inventario: Data = try await api.get(
                "metrics/inventory", consulta: NegConsulta.reporte(eventoId: eventoId))
            var cortesias: [AdminOrdenFila]? = nil
            if puedeLeerOrdenes {
                // Las cortesías son un extra: si esa lectura falla, el inventario se enseña igual.
                do {
                    let pagina: AdminOrdenesPagina = try await api.get(
                        AdminConsultas.rutaOrdenes,
                        consulta: ["channel": "COURTESY", "eventId": eventoId, "limit": "20"],
                        como: AdminOrdenesPagina.self)
                    cortesias = pagina.filas
                } catch {
                    if esCancelacion(error) { return }
                }
            }
            pantalla.exito(try AdminApartadosLogica.leer(inventario: inventario, eventoId: eventoId, cortesias: cortesias))
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
        }
    }
}
