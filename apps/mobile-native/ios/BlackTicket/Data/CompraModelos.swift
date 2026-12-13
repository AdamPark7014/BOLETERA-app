import Foundation

// Modelos del camino de compra: apartar lugares, pagar, fila virtual, reventa y lista de espera.
// Port de Android: `data/BuyerApi.kt`.

/// Lugares apartados por unos minutos (`POST inventory/holds` o `holds/best-available`).
struct ApartadoResultado: Hashable {
    let holdIds: [String]
    let expiresAt: String?
    let seatLabels: [String]
}

extension ApartadoResultado: Decodable {
    enum CodingKeys: String, CodingKey { case holds, holdIds, id, expiresAt, seats }

    private struct HoldId: Decodable {
        let id: String?
        enum CodingKeys: String, CodingKey { case id }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = c.texto(.id)
        }
    }

    private struct Lugar: Decodable {
        let section: String?
        let row: String?
        let seatNumber: String?
        let label: String?
        enum CodingKeys: String, CodingKey { case section, row, seatNumber, label }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            section = c.texto(.section)
            row = c.texto(.row)
            seatNumber = c.texto(.seatNumber)
            label = c.texto(.label)
        }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        var ids: [String] = c.lista(.holds, de: HoldId.self).compactMap { $0.id }
        if ids.isEmpty { ids = c.lista(.holdIds, de: String.self) }
        if ids.isEmpty, let uno = c.texto(.id) { ids = [uno] }
        let lugares = c.lista(.seats, de: Lugar.self)
        var etiquetas: [String] = []
        for (i, lugar) in lugares.enumerated() {
            let partes = [
                lugar.section,
                lugar.row.map { "Fila \($0)" },
                lugar.seatNumber.map { "Asiento \($0)" },
            ].compactMap { $0 }
            if !partes.isEmpty {
                etiquetas.append(partes.joined(separator: " · "))
            } else {
                etiquetas.append(lugar.label ?? "Lugar \(i + 1)")
            }
        }
        self.init(holdIds: ids, expiresAt: c.texto(.expiresAt), seatLabels: etiquetas)
    }
}

/// Lo que hay que hacer para pagar: abrir el banco, o dar una referencia (SPEI / OXXO).
struct AccionDePago: Hashable {
    let gateway: String?
    let intentId: String?
    let redirectUrl: String?
    let reference: String?
    let clabe: String?
    let concept: String?
    let status: String?
}

extension AccionDePago: Decodable {
    enum CodingKeys: String, CodingKey { case gateway, intentId, redirectUrl, reference, status, metadata }

    private struct Meta: Decodable {
        let clabe: String?
        let concept: String?
        enum CodingKeys: String, CodingKey { case clabe, concept }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            clabe = c.texto(.clabe)
            concept = c.texto(.concept)
        }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let meta = c.objeto(.metadata, de: Meta.self)
        self.init(
            gateway: c.texto(.gateway),
            intentId: c.texto(.intentId),
            redirectUrl: c.texto(.redirectUrl),
            reference: c.texto(.reference),
            clabe: meta?.clabe,
            concept: meta?.concept,
            status: c.texto(.status)
        )
    }
}

/// Respuesta de `POST orders`.
struct OrdenCreada: Hashable {
    let publicId: String
    let accessToken: String?
    let totalAmount: String?
    let paymentAction: AccionDePago?
}

extension OrdenCreada: Decodable {
    enum CodingKeys: String, CodingKey { case publicId, accessToken, totalAmount, paymentAction }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.publicId) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Orden sin folio"))
        }
        self.init(
            publicId: id,
            accessToken: c.texto(.accessToken),
            totalAmount: c.texto(.totalAmount),
            paymentAction: c.objeto(.paymentAction, de: AccionDePago.self)
        )
    }
}

/// Métodos de pago y meses sin intereses del evento.
struct ConfigPago: Hashable {
    let methods: [String]
    /// El servidor está en modo demostración: no se cobra de verdad.
    let demo: Bool
    let msiMinTotal: Double
    let plans: [Int]

    static let planesPorOmision = [1, 3, 6, 9, 12]
    static let metodosPorOmision = ["CARD", "SPEI", "OXXO"]
    static let minimoMsiPorOmision = 1500.0

    static let respaldo = ConfigPago(
        methods: metodosPorOmision, demo: true, msiMinTotal: minimoMsiPorOmision, plans: planesPorOmision
    )
}

/// `GET payments/config`.
struct RespuestaConfigPago: Decodable {
    let methods: [String]
    let demo: Bool

    enum CodingKeys: String, CodingKey { case methods, demo }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let lista = c.lista(.methods, de: String.self).filter { !$0.isEmpty }
        methods = lista.isEmpty ? ConfigPago.metodosPorOmision : lista
        demo = c.booleano(.demo) ?? false
    }
}

/// `GET payments/msi`.
struct RespuestaMsi: Decodable {
    let minTotal: Double
    let plans: [Int]

    enum CodingKeys: String, CodingKey { case minTotal, plans }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let validos = c.lista(.plans, de: Int.self).filter { ConfigPago.planesPorOmision.contains($0) }
        plans = validos.isEmpty ? ConfigPago.planesPorOmision : validos
        let minimo = c.numero(.minTotal) ?? ConfigPago.minimoMsiPorOmision
        minTotal = minimo > 0 ? minimo : ConfigPago.minimoMsiPorOmision
    }
}

/// `GET waiting-room/{eventId}`.
struct SalaEsperaConfig: Decodable, Hashable {
    let enabled: Bool
    let opensAt: String?

    enum CodingKeys: String, CodingKey { case enabled, opensAt }

    init(enabled: Bool, opensAt: String?) {
        self.enabled = enabled
        self.opensAt = opensAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(enabled: c.booleano(.enabled) ?? false, opensAt: c.texto(.opensAt))
    }
}

/// Lugar en la fila virtual.
struct EstadoFila: Decodable, Hashable {
    let eventId: String
    let position: Int?
    let ahead: Int
    let total: Int
    let admitted: Bool
    let estimatedWaitSeconds: Int
    let opensAt: String?
    /// Pase que se manda al apartar cuando ya se puede entrar.
    let pass: String?

    enum CodingKeys: String, CodingKey {
        case eventId, position, ahead, total, admitted, estimatedWaitSeconds, opensAt, pass
    }

    init(eventId: String, position: Int?, ahead: Int, total: Int, admitted: Bool, estimatedWaitSeconds: Int, opensAt: String?, pass: String?) {
        self.eventId = eventId
        self.position = position
        self.ahead = ahead
        self.total = total
        self.admitted = admitted
        self.estimatedWaitSeconds = estimatedWaitSeconds
        self.opensAt = opensAt
        self.pass = pass
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            eventId: c.texto(.eventId) ?? "",
            position: c.entero(.position),
            ahead: c.entero(.ahead) ?? 0,
            total: c.entero(.total) ?? 0,
            admitted: c.booleano(.admitted) ?? false,
            estimatedWaitSeconds: c.entero(.estimatedWaitSeconds) ?? 0,
            opensAt: c.texto(.opensAt),
            pass: c.texto(.pass)
        )
    }
}

/// Anuncio de reventa oficial.
struct AnuncioReventa: Identifiable, Hashable {
    let id: String
    let askingPrice: Double
    let currency: String
    let eventTitle: String?
    let seatLabel: String?
    let status: String?
}

extension AnuncioReventa: Decodable {
    enum CodingKeys: String, CodingKey { case id, askingPrice, currency, event, eventTitle, ticket, seatLabel, status }

    private struct EventoMin: Decodable {
        let title: String?
        enum CodingKeys: String, CodingKey { case title }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            title = c.texto(.title)
        }
    }

    private struct BoletoMin: Decodable {
        let section: String?
        let row: String?
        let seatNumber: String?
        enum CodingKeys: String, CodingKey { case section, row, seatNumber }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            section = c.texto(.section)
            row = c.texto(.row)
            seatNumber = c.texto(.seatNumber)
        }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Anuncio sin id"))
        }
        let boleto = c.objeto(.ticket, de: BoletoMin.self)
        let partes = [
            boleto?.section,
            boleto?.row.map { "Fila \($0)" },
            boleto?.seatNumber.map { "Asiento \($0)" },
        ].compactMap { $0 }
        let lugar = partes.isEmpty ? c.texto(.seatLabel) : partes.joined(separator: " · ")
        self.init(
            id: id,
            askingPrice: c.numero(.askingPrice) ?? 0,
            currency: c.texto(.currency) ?? "MXN",
            eventTitle: c.objeto(.event, de: EventoMin.self)?.title ?? c.texto(.eventTitle),
            seatLabel: lugar,
            status: c.texto(.status)
        )
    }
}

/// `GET resale/listings`: el servidor responde `{items}`, `{listings}` o un arreglo suelto.
enum ReventaParser {
    private struct Sobre: Decodable {
        let items: [AnuncioReventa]
        enum CodingKeys: String, CodingKey { case items, listings }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            let a = c.lista(.items, de: AnuncioReventa.self)
            items = a.isEmpty ? c.lista(.listings, de: AnuncioReventa.self) : a
        }
    }

    static func anuncios(_ datos: Data) -> [AnuncioReventa] {
        if let sobre = try? JSONDecoder().decode(Sobre.self, from: datos) { return sobre.items }
        if let arreglo = try? JSONDecoder().decode([AnuncioReventa].self, from: datos) { return arreglo }
        return []
    }
}

/// Cobro de una compra de reventa.
struct ReventaCheckout: Hashable {
    let publicId: String
    let status: String
    let redirectUrl: String?
    let reference: String?
}

extension ReventaCheckout: Decodable {
    enum CodingKeys: String, CodingKey { case publicId, id, status, paymentAction }

    private struct Accion: Decodable {
        let redirectUrl: String?
        let reference: String?
        enum CodingKeys: String, CodingKey { case redirectUrl, reference }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            redirectUrl = c.texto(.redirectUrl)
            reference = c.texto(.reference)
        }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let accion = c.objeto(.paymentAction, de: Accion.self)
        self.init(
            publicId: c.texto(.publicId) ?? c.texto(.id) ?? "",
            status: c.texto(.status) ?? "PENDING",
            redirectUrl: accion?.redirectUrl,
            reference: accion?.reference
        )
    }
}

/// Una venta propia de reventa («Mis ventas»).
struct VentaReventa: Identifiable, Hashable {
    let id: String
    let eventTitle: String?
    let askingPrice: Double
    let status: String?
    /// Estado del depósito al vendedor (`PAID`, `PENDING`…), si ya se vendió.
    let payoutStatus: String?
    let netAmount: Double?
}

extension VentaReventa: Decodable {
    enum CodingKeys: String, CodingKey {
        case id, event, eventTitle, askingPrice, status, payoutStatus, payout, netAmount, sellerNet
    }

    private struct EventoMin: Decodable {
        let title: String?
        enum CodingKeys: String, CodingKey { case title }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            title = c.texto(.title)
        }
    }

    private struct Deposito: Decodable {
        let status: String?
        enum CodingKeys: String, CodingKey { case status }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            status = c.texto(.status)
        }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Venta sin id"))
        }
        self.init(
            id: id,
            eventTitle: c.objeto(.event, de: EventoMin.self)?.title ?? c.texto(.eventTitle),
            askingPrice: c.numero(.askingPrice) ?? 0,
            status: c.texto(.status),
            payoutStatus: c.texto(.payoutStatus) ?? c.objeto(.payout, de: Deposito.self)?.status,
            netAmount: c.numero(.netAmount) ?? c.numero(.sellerNet)
        )
    }
}

enum VentasReventaParser {
    private struct Sobre: Decodable {
        let items: [VentaReventa]
        enum CodingKeys: String, CodingKey { case items }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            items = c.lista(.items, de: VentaReventa.self)
        }
    }

    /// `GET resale/mine`: arreglo suelto o `{items}`.
    static func ventas(_ datos: Data) -> [VentaReventa] {
        if let arreglo = try? JSONDecoder().decode([VentaReventa].self, from: datos) { return arreglo }
        if let sobre = try? JSONDecoder().decode(Sobre.self, from: datos) { return sobre.items }
        return []
    }
}

/// CLABE para el depósito de las ventas de reventa.
struct ClabeVendedor: Decodable, Hashable {
    let clabe: String?

    enum CodingKeys: String, CodingKey { case clabe }

    init(clabe: String?) { self.clabe = clabe }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(clabe: c.texto(.clabe))
    }
}

/// Lugar apartado desde la lista de espera (`GET waitlist/claim/{token}`).
struct ReclamoListaEspera: Hashable {
    let token: String
    let eventTitle: String?
    let expiresAt: String?
    let status: String?
    let holdIds: [String]
    let offerId: String?
    let eventId: String?
}

extension ReclamoListaEspera: Decodable {
    enum CodingKeys: String, CodingKey {
        case token, event, eventTitle, expiresAt, claimExpiresAt, status, holdIds, holds, offerId, eventId
    }

    private struct EventoMin: Decodable {
        let id: String?
        let title: String?
        enum CodingKeys: String, CodingKey { case id, title }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = c.texto(.id)
            title = c.texto(.title)
        }
    }

    /// Cada apartado llega como texto o como objeto con `id`.
    private struct ApartadoSuelto: Decodable {
        let id: String?
        init(from decoder: Decoder) throws {
            let un = try decoder.singleValueContainer()
            if let texto = try? un.decode(String.self) {
                id = texto
            } else if let obj = try? decoder.container(keyedBy: ClaveDinamica.self) {
                id = obj.texto("id")
            } else {
                id = nil
            }
        }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let evento = c.objeto(.event, de: EventoMin.self)
        var ids = c.lista(.holdIds, de: ApartadoSuelto.self).compactMap { $0.id }
        if ids.isEmpty { ids = c.lista(.holds, de: ApartadoSuelto.self).compactMap { $0.id } }
        self.init(
            token: c.texto(.token) ?? "",
            eventTitle: evento?.title ?? c.texto(.eventTitle),
            expiresAt: c.texto(.expiresAt) ?? c.texto(.claimExpiresAt),
            status: c.texto(.status),
            holdIds: ids,
            offerId: c.texto(.offerId),
            eventId: c.texto(.eventId) ?? evento?.id
        )
    }
}

/// Sesión de invitado para apartar: `POST inventory/session`.
struct SesionInvitado: Decodable {
    let sessionId: String
    let expiresAt: String?

    enum CodingKeys: String, CodingKey { case sessionId, expiresAt }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.sessionId) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Sin sesión de invitado"))
        }
        sessionId = id
        expiresAt = c.texto(.expiresAt)
    }
}
