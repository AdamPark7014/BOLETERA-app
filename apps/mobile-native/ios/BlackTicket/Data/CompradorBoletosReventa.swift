import Foundation

// Modelos de la reventa oficial leídos con la forma REAL que arma el servidor
// (`resale.service.ts` y `resale-checkout.service.ts`). Los de `CompraModelos.swift`
// (`AnuncioReventa`, `ReventaCheckout`, `VentaReventa`) leen `event` y `paymentAction` en la raíz y el
// servidor los manda en `ticket.event` y `payment`: con ellos el anuncio saldría sin nombre de evento, la
// compra sin liga de pago y «Mis ventas» sin importe ni asiento. Estos los reemplazan solo en estas pantallas.

// MARK: Anuncios (Comprar)

fileprivate struct EventoDeAnuncioMin: Decodable {
    let id: String?
    let title: String?
    let startsAt: String?
    /// Zona horaria IANA del evento (`event.timezone`): la hora se lee en ella.
    let timezone: String?

    enum CodingKeys: String, CodingKey { case id, title, startsAt, timezone }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.texto(.id)
        title = c.texto(.title)
        startsAt = c.texto(.startsAt)
        timezone = c.texto(.timezone)
    }
}

fileprivate struct BoletoDeAnuncioMin: Decodable {
    let section: String?
    let row: String?
    let seatNumber: String?
    let eventId: String?
    let event: EventoDeAnuncioMin?

    enum CodingKeys: String, CodingKey { case section, row, seatNumber, eventId, event }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        section = c.texto(.section)
        row = c.texto(.row)
        seatNumber = c.texto(.seatNumber)
        eventId = c.texto(.eventId)
        event = c.objeto(.event, de: EventoDeAnuncioMin.self)
    }
}

fileprivate struct ComparacionPrecioMin: Decodable {
    let originalPrice: Double?

    enum CodingKeys: String, CodingKey { case originalPrice }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        originalPrice = c.numero(.originalPrice)
    }
}

/// Un boleto a la venta. Los importes están en pesos (el servidor los manda como texto decimal).
struct ReventaAnuncio: Identifiable, Hashable {
    let id: String
    /// Precio que pide quien vende.
    let precio: Double
    let moneda: String
    /// Cargo por servicio que el servidor suma al pagar (`fee`); no se calcula aquí.
    let cargo: Double?
    /// Precio de lista del boleto (`priceComparison.originalPrice`).
    let precioOriginal: Double?
    let evento: String?
    let eventoId: String?
    let empiezaEn: String?
    let lugar: String?
    let vendedorId: String?
    /// Zona horaria IANA del evento: `empiezaEn` se lee en ella. `nil`: la de México.
    var zonaHorariaId: String? = nil
}

extension ReventaAnuncio: Decodable {
    enum CodingKeys: String, CodingKey {
        case id, askingPrice, currency, fee, sellerId, ticket, event, eventTitle, seatLabel, priceComparison
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Anuncio sin id"))
        }
        let boleto = c.objeto(.ticket, de: BoletoDeAnuncioMin.self)
        let evento = boleto?.event ?? c.objeto(.event, de: EventoDeAnuncioMin.self)
        let partes = [
            boleto?.section,
            boleto?.row.map { "Fila \($0)" },
            boleto?.seatNumber.map { "Asiento \($0)" },
        ].compactMap { $0 }
        let lugar = partes.isEmpty ? c.texto(.seatLabel) : partes.joined(separator: " · ")
        self.init(
            id: id,
            precio: c.numero(.askingPrice) ?? 0,
            moneda: c.texto(.currency) ?? "MXN",
            cargo: c.numero(.fee),
            precioOriginal: c.objeto(.priceComparison, de: ComparacionPrecioMin.self)?.originalPrice,
            evento: evento?.title ?? c.texto(.eventTitle),
            eventoId: evento?.id ?? boleto?.eventId,
            empiezaEn: evento?.startsAt,
            lugar: lugar,
            vendedorId: c.texto(.sellerId),
            zonaHorariaId: evento?.timezone
        )
    }
}

enum ReventaAnunciosParser {
    /// `GET resale/listings`: el servidor responde un arreglo; también se acepta `{items}` o `{listings}`.
    /// Con una respuesta que no es una lista lanza error (la pantalla enseña «reintentar», no «vacío»).
    static func leer(_ datos: Data) throws -> [ReventaAnuncio] {
        try ListaTolerante<ReventaAnuncio>.leer(datos, llaves: ["items", "listings", "data"])
    }

    /// Igual que `leer`, pero una respuesta ilegible sale como lista vacía.
    static func anuncios(_ datos: Data) -> [ReventaAnuncio] {
        (try? leer(datos)) ?? []
    }

    /// Lo que se le enseña a quien compra: sin los propios y sin eventos que ya empezaron
    /// (el servidor cierra la reventa en cuanto empieza el evento).
    static func visibles(_ anuncios: [ReventaAnuncio], usuarioId: String?, ahora: Date = Date()) -> [ReventaAnuncio] {
        anuncios.filter { anuncio in
            if let usuarioId, let vendedor = anuncio.vendedorId, vendedor == usuarioId { return false }
            if let inicio = Formato.fecha(anuncio.empiezaEn), inicio <= ahora { return false }
            return true
        }
    }
}

// MARK: Compra

fileprivate struct PagoReventaMin: Decodable {
    let redirectUrl: String?
    let demo: Bool

    enum CodingKeys: String, CodingKey { case redirectUrl, demo }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        redirectUrl = c.texto(.redirectUrl)
        demo = c.booleano(.demo) ?? false
    }
}

/// Respuesta de `POST resale/listings/:id/buy` (`resale-checkout.service.ts:246`): el cobro empezó
/// y hay que pagar en la página del banco (`payment.redirectUrl`).
struct ReventaCompraIniciada: Hashable {
    let publicId: String
    let estado: String
    let evento: String?
    /// Lo que cobrará el servidor (precio + cargo), tal cual lo calculó.
    let total: Double?
    let cargo: Double?
    let moneda: String?
    let urlPago: String?
    /// El servidor está en modo demostración: no se cobra de verdad.
    let demo: Bool
}

extension ReventaCompraIniciada: Decodable {
    enum CodingKeys: String, CodingKey {
        case publicId, id, status, eventTitle, amount, fee, currency, payment, paymentAction
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let folio = c.texto(.publicId) ?? c.texto(.id) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Compra sin folio"))
        }
        let pago = c.objeto(.payment, de: PagoReventaMin.self)
        let accion = c.objeto(.paymentAction, de: PagoReventaMin.self)
        self.init(
            publicId: folio,
            estado: c.texto(.status) ?? "PENDING",
            evento: c.texto(.eventTitle),
            total: c.numero(.amount),
            cargo: c.numero(.fee),
            moneda: c.texto(.currency),
            urlPago: pago?.redirectUrl ?? accion?.redirectUrl,
            demo: pago?.demo ?? false
        )
    }
}

// MARK: Mis ventas

fileprivate struct DepositoVentaMin: Decodable {
    let amount: Double?
    let status: String?
    let soldAt: String?

    enum CodingKeys: String, CodingKey { case amount, status, soldAt }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        amount = c.numero(.amount)
        status = c.texto(.status)
        soldAt = c.texto(.soldAt)
    }
}

/// Un anuncio propio de `GET resale/mine` (`resale-checkout.service.ts:207`).
struct ReventaMiVenta: Identifiable, Hashable {
    let id: String
    let evento: String?
    let lugar: String?
    let empiezaEn: String?
    /// Estado del anuncio: `ACTIVE`, `SOLD`, `CANCELLED`, `DELISTED`, `EXPIRED`.
    let estado: String
    let precio: Double
    /// Lo que recibe quien vende (`payout.amount`), cuando ya se vendió.
    let neto: Double?
    /// Estado del depósito: `PENDING` o `PAID`.
    let estadoDeposito: String?
    let publicadoEn: String?
    let vendidoEn: String?
    /// Zona horaria IANA del evento: `empiezaEn` se lee en ella. `nil`: la de México.
    var zonaHorariaId: String? = nil

    var estaActiva: Bool { estado.uppercased() == "ACTIVE" }
}

extension ReventaMiVenta: Decodable {
    enum CodingKeys: String, CodingKey {
        case id, status, askingPrice, listedAt, soldAt, event, eventTitle, seat, payout, payoutStatus
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Venta sin id"))
        }
        let evento = c.objeto(.event, de: EventoDeAnuncioMin.self)
        let deposito = c.objeto(.payout, de: DepositoVentaMin.self)
        self.init(
            id: id,
            evento: evento?.title ?? c.texto(.eventTitle),
            lugar: c.texto(.seat),
            empiezaEn: evento?.startsAt,
            estado: c.texto(.status) ?? "",
            precio: c.numero(.askingPrice) ?? 0,
            neto: deposito?.amount,
            estadoDeposito: deposito?.status ?? c.texto(.payoutStatus),
            publicadoEn: c.texto(.listedAt),
            vendidoEn: c.texto(.soldAt) ?? deposito?.soldAt,
            zonaHorariaId: evento?.timezone
        )
    }
}

enum ReventaMisVentasParser {
    /// `GET resale/mine`: arreglo suelto (también se acepta `{items}`). Los dañados se saltan.
    /// Con una respuesta que no es una lista lanza error.
    static func leer(_ datos: Data) throws -> [ReventaMiVenta] {
        try ListaTolerante<ReventaMiVenta>.leer(datos, llaves: ["items", "data"])
    }

    /// Igual que `leer`, pero una respuesta ilegible sale como lista vacía.
    static func ventas(_ datos: Data) -> [ReventaMiVenta] {
        (try? leer(datos)) ?? []
    }
}

/// Respuesta de `GET resale/checkouts/:publicId` (`resale-checkout.service.ts:177`): el estado del pago de
/// una compra de reventa y, cuando ya se pagó, el folio de la orden nueva del comprador.
struct ReventaPagoEstado: Hashable {
    let estado: String
    let ordenPublicId: String?
}

extension ReventaPagoEstado: Decodable {
    enum CodingKeys: String, CodingKey { case status, orderPublicId }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            estado: c.texto(.status) ?? "PENDING",
            ordenPublicId: c.texto(.orderPublicId)
        )
    }
}
