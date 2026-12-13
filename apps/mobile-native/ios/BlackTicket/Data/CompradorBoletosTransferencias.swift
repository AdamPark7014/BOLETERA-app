import Foundation

/// Una transferencia que la persona ofreció y que la otra todavía no acepta.
///
/// Sale de `GET tickets/transfer/mine` (`ticket-transfer.controller.ts:60`, `ticket-transfer.service.ts:199`):
/// `{ sent: [...], received: [...] }`. Mientras la oferta está viva el boleto SIGUE siendo de quien lo ofreció
/// (su QR sirve) y el servidor no deja ofrecerlo a otra persona; por eso se avisa y se deja cancelar.
struct TransferenciaPendiente: Identifiable, Hashable {
    let id: String
    let ticketId: String
    let correoDestino: String
    let estado: String
    let venceEn: String?

    /// Viva = sigue pendiente y su fecha no ha pasado.
    func estaViva(ahora: Date = Date()) -> Bool {
        guard estado.uppercased() == "PENDING" else { return false }
        guard let vence = Formato.fecha(venceEn) else { return true }
        return vence > ahora
    }
}

extension TransferenciaPendiente: Decodable {
    enum CodingKeys: String, CodingKey { case id, ticketId, toEmail, status, expiresAt }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id), let boleto = c.texto(.ticketId) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Transferencia incompleta"))
        }
        self.init(
            id: id,
            ticketId: boleto,
            correoDestino: c.texto(.toEmail) ?? "otra persona",
            estado: c.texto(.status) ?? "PENDING",
            venceEn: c.texto(.expiresAt)
        )
    }
}

fileprivate struct EnviadasTransferenciasDTO: Decodable {
    let enviadas: [TransferenciaPendiente]
    enum CodingKeys: String, CodingKey { case sent }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        enviadas = c.lista(.sent, de: TransferenciaPendiente.self)
    }
}

enum TransferenciasParser {
    /// Las ofertas vivas que la persona hizo (`sent` con estado `PENDING` y sin vencer).
    static func pendientes(_ datos: Data, ahora: Date = Date()) -> [TransferenciaPendiente] {
        guard let dto = try? JSONDecoder().decode(EnviadasTransferenciasDTO.self, from: datos) else { return [] }
        return dto.enviadas.filter { $0.estaViva(ahora: ahora) }
    }
}
