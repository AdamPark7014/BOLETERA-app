import Foundation

// Cuando el evento de un boleto cambia: se canceló o se pasó a otra fecha. Gemelo de `avisoDeEvento` de Android
// (`ui/comprador/LogicaComprador.kt`, API 6ca7af58: `event.notice` = CANCELLED | RESCHEDULED).

/// Lo que se le dice a la persona: una frase corta de título y el detalle. `cancelado` decide el color (rojo) y que el boleto ya no sirva.
struct AvisoDeEvento: Equatable {
    let titulo: String
    let detalle: String
    let cancelado: Bool
}

enum AvisoDeEventoLogica {

    /// El aviso del evento, o `nil` si no hay nada que avisar.
    static func de(_ evento: WalletEvent) -> AvisoDeEvento? {
        if evento.cancelado {
            let partes: [String] = [
                conPunto(evento.cancellationReason),
                "Tu boleto ya no sirve para entrar. Revisa tu correo para ver tu reembolso.",
            ].compactMap { (t: String?) -> String? in t }
            return AvisoDeEvento(titulo: "Evento cancelado", detalle: partes.joined(separator: " "), cancelado: true)
        }
        if evento.reprogramado {
            let ahora: String = CompradorLogica.diaYHoraDelEvento(evento.startsAt, zonaId: evento.timezone)
            let antes: String = CompradorLogica.diaYHoraDelEvento(evento.rescheduledFrom, zonaId: evento.timezone, conNota: false)
            let partes: [String] = [
                ahora.isEmpty ? nil : conPunto("Ahora: " + ahora),
                antes.isEmpty ? nil : conPunto("Antes: " + antes),
                "Tu boleto sigue valiendo.",
            ].compactMap { (t: String?) -> String? in t }
            return AvisoDeEvento(titulo: "Nueva fecha", detalle: partes.joined(separator: " "), cancelado: false)
        }
        return nil
    }

    /// El aviso en la ficha del evento (quien aún no compra): se dice que ya no se vende, o la nueva fecha.
    static func de(ficha evento: EventoCatalogo) -> AvisoDeEvento? {
        if evento.cancelado {
            let partes: [String] = [
                conPunto(evento.cancellationReason),
                "Ya no se venden boletos. Si ya tienes uno, revisa tu correo para ver tu reembolso.",
            ].compactMap { (t: String?) -> String? in t }
            return AvisoDeEvento(titulo: "Evento cancelado", detalle: partes.joined(separator: " "), cancelado: true)
        }
        if evento.reprogramado {
            let ahora: String = CompradorLogica.diaYHoraDelEvento(evento.startsAt, zonaId: evento.timezone)
            let antes: String = CompradorLogica.diaYHoraDelEvento(evento.rescheduledFrom, zonaId: evento.timezone, conNota: false)
            let partes: [String] = [
                ahora.isEmpty ? nil : conPunto("Ahora: " + ahora),
                antes.isEmpty ? nil : conPunto("Antes: " + antes),
                "Si ya tienes boleto, sigue valiendo.",
            ].compactMap { (t: String?) -> String? in t }
            return AvisoDeEvento(titulo: "Nueva fecha", detalle: partes.joined(separator: " "), cancelado: false)
        }
        return nil
    }

    /// Un boleto vendido de un evento cancelado ya no abre la puerta: se trata como cancelado en toda la app (QR, conteos, acciones).
    static func sinBoletosDeEventoCancelado(_ boletos: [WalletTicket], evento: WalletEvent) -> [WalletTicket] {
        guard evento.cancelado else { return boletos }
        return boletos.map { (b: WalletTicket) -> WalletTicket in
            guard b.esUtilizable else { return b }
            var copia: WalletTicket = b
            copia.status = "CANCELLED"
            return copia
        }
    }

    /// Cierra una frase con punto si no termina en signo; vacío o solo espacios = nada.
    static func conPunto(_ texto: String?) -> String? {
        guard let t = texto?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty else { return nil }
        guard let ultimo = t.last else { return nil }
        return ".!?…:;".contains(ultimo) ? t : t + "."
    }
}
