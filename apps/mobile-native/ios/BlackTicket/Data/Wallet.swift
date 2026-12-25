import Foundation

/// Un boleto de la cartera. Sale de `GET /orders/:publicId/wallet` y `GET /orders/mine/wallet`
/// (port de Android: `data/Wallet.kt`).
struct WalletTicket: Identifiable, Hashable, Decodable {
    let id: String
    let code: String
    let section: String?
    let row: String?
    let seatNumber: String?
    /// `var` solo para una cosa: el boleto vendido de un evento cancelado pasa a CANCELLED al leer la cartera
    /// (`AvisoDeEventoLogica.sinBoletosDeEventoCancelado`).
    var status: String
    /// Clave por boleto con la que se firma el QR rotativo. ES LA CREDENCIAL DE ENTRADA:
    /// solo en el Llavero, nunca en logs ni en UserDefaults.
    let signingKey: String
    /// Titular si el API lo manda; si no, la pantalla usa el nombre de la sesión.
    let holderName: String?
    /// Puerta o acceso asignado cuando el API lo incluye.
    let gate: String?
    let ticketType: String?
    var orderPublicId: String?
    /// Tipo de comprador («Niño», «INAPAM»); `nil` = boleto general.
    let buyerType: String?

    enum CodingKeys: String, CodingKey {
        case id, code, section, row, seatNumber, status, signingKey
        case holderName, buyerName, gate, entryGate, door
        case ticketType, offerName, orderPublicId, buyerType
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id), let code = c.texto(.code), let clave = c.texto(.signingKey) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Boleto incompleto"))
        }
        self.id = id
        self.code = code
        self.section = c.texto(.section)
        self.row = c.texto(.row)
        self.seatNumber = c.texto(.seatNumber)
        self.status = c.texto(.status) ?? "SOLD"
        self.signingKey = clave
        self.holderName = c.texto(.holderName) ?? c.texto(.buyerName)
        self.gate = c.texto(.gate) ?? c.texto(.entryGate) ?? c.texto(.door)
        self.ticketType = c.texto(.ticketType) ?? c.texto(.offerName)
        self.orderPublicId = c.texto(.orderPublicId)
        self.buyerType = c.texto(.buyerType)
    }

    /// «Platea · Fila B · Asiento 12», saltando lo que no aplique.
    var ubicacion: String {
        // Admisión general: el API manda la fila «GENERAL» y un asiento corrido; no son una fila ni un asiento de verdad.
        if CompradorBoletosLogica.esFilaDeAdmisionGeneral(row) {
            if let nombre = CompradorBoletosLogica.zonaConNombre(section) { return nombre + " · Admisión general" }
            return "Admisión general"
        }
        let partes = [
            section,
            row.map { "Fila \($0)" },
            seatNumber.map { "Asiento \($0)" },
        ].compactMap { $0 }
        return partes.isEmpty ? "Admisión general" : partes.joined(separator: " · ")
    }

    /// Solo un boleto vendido abre la puerta.
    var esUtilizable: Bool { status.caseInsensitiveCompare("SOLD") == .orderedSame }

    /// Texto del estado para boletos que ya no sirven.
    var etiquetaEstado: String {
        switch status.uppercased() {
        case "USED": return "Ya usado"
        case "REFUNDED": return "Reembolsado"
        case "CANCELLED": return "Cancelado"
        case "TRANSFERRED": return "Transferido"
        default: return status.prefix(1).uppercased() + status.dropFirst().lowercased()
        }
    }
}

struct WalletEvent: Hashable, Decodable {
    let id: String
    let title: String
    let startsAt: String?
    let venue: String?
    /// Estado del evento en el API (PUBLISHED, CANCELLED…); las copias guardadas antes no lo traen.
    let status: String?
    /// Aviso ya listo del API (6ca7af58): «CANCELLED», «RESCHEDULED» o nada.
    let notice: String?
    /// Lo que escribió el organizador al cancelar.
    let cancellationReason: String?
    /// La fecha anterior, si el evento se reprogramó.
    let rescheduledFrom: String?
    /// Zona horaria IANA del evento (`timezone`, o la de su recinto): la hora se lee en ella. `nil` si el API todavía no la manda
    /// en la cartera: entonces la de México, como hasta ahora.
    let timezone: String?

    enum CodingKeys: String, CodingKey { case id, title, startsAt, venue, status, notice, cancellationReason, rescheduledFrom, timezone }

    /// El evento se canceló: el QR ya no sirve para entrar. Sale de `notice` y, en copias viejas, del estado.
    var cancelado: Bool {
        notice?.uppercased() == "CANCELLED" || status?.uppercased() == "CANCELLED"
    }

    /// Cambió de fecha y sigue en pie: el boleto vale para la nueva.
    var reprogramado: Bool { !cancelado && notice?.uppercased() == "RESCHEDULED" }

    private struct Recinto: Decodable {
        let name: String?
        let timezone: String?
        enum CodingKeys: String, CodingKey { case name, timezone }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = c.texto(.name)
            timezone = c.texto(.timezone)
        }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id), let titulo = c.texto(.title) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Evento incompleto"))
        }
        self.id = id
        self.title = titulo
        self.startsAt = c.texto(.startsAt)
        let recinto: Recinto? = c.objeto(.venue, de: Recinto.self)
        self.venue = c.texto(.venue) ?? recinto?.name
        self.timezone = c.texto(.timezone) ?? recinto?.timezone
        self.status = c.texto(.status)
        self.notice = c.texto(.notice)
        self.cancellationReason = c.texto(.cancellationReason)
        self.rescheduledFrom = c.texto(.rescheduledFrom)
    }
}

/// Los boletos de un evento (o de una orden).
struct Wallet: Identifiable, Hashable {
    let publicId: String
    let event: WalletEvent
    let rotationSeconds: Int
    let tickets: [WalletTicket]

    var id: String { publicId }

    /// La cartera sintética «mine:<eventId>» agrupa por evento y no corresponde a una orden.
    var esDeLaCuenta: Bool { publicId.hasPrefix("mine:") }
}

/// Lee las respuestas del API de cartera. Los boletos dañados se saltan; si no queda ninguno bueno
/// y la respuesta traía boletos, la cartera sale vacía en vez de romper toda la pantalla.
enum WalletParser {

    private struct OrdenDTO: Decodable {
        let publicId: String
        let rotationSeconds: Int
        let event: WalletEvent
        let tickets: [WalletTicket]

        enum CodingKeys: String, CodingKey { case publicId, rotationSeconds, event, tickets }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            guard let id = c.texto(.publicId) else {
                throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Orden sin folio"))
            }
            self.publicId = id
            self.rotationSeconds = c.entero(.rotationSeconds) ?? RotatingTicketCode.rotationSeconds
            self.event = try c.decode(WalletEvent.self, forKey: .event)
            self.tickets = c.lista(.tickets, de: WalletTicket.self)
        }
    }

    private struct GrupoDTO: Decodable {
        let event: WalletEvent
        let tickets: [WalletTicket]

        enum CodingKeys: String, CodingKey { case event, tickets }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            self.event = try c.decode(WalletEvent.self, forKey: .event)
            self.tickets = c.lista(.tickets, de: WalletTicket.self)
        }
    }

    private struct MiasDTO: Decodable {
        let rotationSeconds: Int
        let events: [GrupoDTO]
        let faltaCorreo: Bool

        enum CodingKeys: String, CodingKey { case rotationSeconds, events, emailVerificationRequired }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            self.rotationSeconds = c.entero(.rotationSeconds) ?? RotatingTicketCode.rotationSeconds
            self.events = c.lista(.events, de: GrupoDTO.self)
            self.faltaCorreo = (try? c.decodeIfPresent(Bool.self, forKey: .emailVerificationRequired)) ?? false
        }
    }

    /// `GET /orders/:publicId/wallet`.
    static func orden(_ datos: Data) throws -> Wallet {
        let dto = try JSONDecoder().decode(OrdenDTO.self, from: datos)
        var boletos = dto.tickets
        for i in boletos.indices { boletos[i].orderPublicId = dto.publicId }
        boletos = AvisoDeEventoLogica.sinBoletosDeEventoCancelado(boletos, evento: dto.event)
        return Wallet(publicId: dto.publicId, event: dto.event, rotationSeconds: dto.rotationSeconds, tickets: boletos)
    }

    /// `emailVerificationRequired` de la cartera: falta confirmar el correo para ver lo que llegó a él.
    static func faltaCorreo(_ datos: Data) -> Bool {
        (try? JSONDecoder().decode(MiasDTO.self, from: datos))?.faltaCorreo ?? false
    }

    /// `GET /orders/mine/wallet`: agrupado por evento, con folio sintético `mine:<eventId>`.
    static func mias(_ datos: Data) throws -> [Wallet] {
        let dto = try JSONDecoder().decode(MiasDTO.self, from: datos)
        return dto.events.map {
            Wallet(
                publicId: "mine:\($0.event.id)",
                event: $0.event,
                rotationSeconds: dto.rotationSeconds,
                tickets: AvisoDeEventoLogica.sinBoletosDeEventoCancelado($0.tickets, evento: $0.event)
            )
        }
    }
}
