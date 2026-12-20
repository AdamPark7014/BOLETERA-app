import Foundation
import Observation

// «Avísame cuando abra la venta» (`me/sale-alerts`): en un evento cuya venta aún no abre, la persona pide que le avisen
// (la API manda el correo o la notificación cuando la venta abre). Es de la cuenta: sin sesión no se pide.
//
//   GET    me/sale-alerts            → { items: [{ eventId, createdAt, notifiedAt, saleOpen, event }] }
//   POST   me/sale-alerts/:eventId   → { ok, eventId, alert, saleOpen, salesStartAt }   (si la venta ya abrió: alert=false, saleOpen=true)
//   DELETE me/sale-alerts/:eventId   → { ok, eventId, alert: false }

/// Lo que respondió la API al pedir el aviso.
struct RespuestaDeAvisoDeVenta: Equatable {
    /// El aviso quedó puesto (la venta aún no abre).
    var activo: Bool
    /// La venta ya había abierto: no hace falta avisar, ya se puede comprar.
    var ventaAbierta: Bool
}

enum ReglasDeAvisoDeVenta {

    /// Los eventos con aviso puesto, de la respuesta de `GET me/sale-alerts`. Lo mal formado se omite.
    static func ids(_ datos: Data) -> Set<String> {
        guard let raiz = try? JSONSerialization.jsonObject(with: datos) as? [String: Any],
              let items = raiz["items"] as? [Any] else { return [] }
        var salida = Set<String>()
        for crudo in items {
            guard let o = crudo as? [String: Any], let id = o["eventId"] as? String, !id.isEmpty else { continue }
            salida.insert(id)
        }
        return salida
    }

    /// La respuesta de `POST me/sale-alerts/:eventId`. Una respuesta ilegible cuenta como «aviso puesto»: el POST es idempotente
    /// y lo peor que pasa es que la persona lo quite y lo vuelva a poner.
    static func respuesta(_ datos: Data) -> RespuestaDeAvisoDeVenta {
        guard let o = try? JSONSerialization.jsonObject(with: datos) as? [String: Any] else {
            return RespuestaDeAvisoDeVenta(activo: true, ventaAbierta: false)
        }
        let abierta: Bool = (o["saleOpen"] as? Bool) ?? false
        let activo: Bool = (o["alert"] as? Bool) ?? !abierta
        return RespuestaDeAvisoDeVenta(activo: activo && !abierta, ventaAbierta: abierta)
    }

    /// Qué texto lleva el botón y qué lee VoiceOver según el estado.
    static func titulo(activo: Bool) -> String { activo ? "Te avisaremos" : "Avísame cuando abra la venta" }
    static func detalle(activo: Bool) -> String {
        activo ? "Te avisamos en cuanto abra la venta. Toca para quitar el aviso." : "Te avisamos en cuanto abra la venta."
    }
}

extension ApiComprador {
    func avisosDeVenta() async throws -> Set<String> {
        ReglasDeAvisoDeVenta.ids(try await api.get("me/sale-alerts"))
    }

    func pedirAvisoDeVenta(eventId: String) async throws -> RespuestaDeAvisoDeVenta {
        ReglasDeAvisoDeVenta.respuesta(try await api.post("me/sale-alerts/\(Self.segmento(eventId))"))
    }

    func quitarAvisoDeVenta(eventId: String) async throws {
        _ = try await api.delete("me/sale-alerts/\(Self.segmento(eventId))")
    }
}

/// El aviso de un evento en su ficha: lee si ya lo pidió, lo pide y lo quita. Un solo toque, sin confirmación (se deshace con otro toque).
@MainActor
@Observable
final class AvisoDeVentaModelo {
    enum Fase: Equatable { case desconocido, apagado, activo }

    private(set) var fase: Fase = .desconocido
    private(set) var trabajando = false
    /// Lo último que hay que decirle a la persona (un error, o «La venta ya abrió»).
    private(set) var mensaje: String?
    private(set) var ventaYaAbrio = false
    @ObservationIgnored private var evento: String?

    var activo: Bool { fase == .activo }

    /// Lee si este evento ya tiene aviso. Sin señal no estorba: se queda en «apagado» y el POST es idempotente.
    func cargar(eventId: String, api: ApiComprador) async {
        if evento != eventId {
            evento = eventId
            fase = .desconocido
            mensaje = nil
            ventaYaAbrio = false
        }
        guard api.api.tieneSesion else { fase = .apagado; return }
        do {
            let ids = try await api.avisosDeVenta()
            if evento == eventId { fase = ids.contains(eventId) ? .activo : .apagado }
        } catch {
            if esCancelacion(error) { return }
            if fase == .desconocido { fase = .apagado }
        }
    }

    func alternar(eventId: String, api: ApiComprador) async {
        guard !trabajando else { return }
        trabajando = true
        mensaje = nil
        defer { trabajando = false }
        do {
            if fase == .activo {
                try await api.quitarAvisoDeVenta(eventId: eventId)
                fase = .apagado
                Haptica.toque(.light)
            } else {
                let r = try await api.pedirAvisoDeVenta(eventId: eventId)
                ventaYaAbrio = r.ventaAbierta
                fase = r.activo ? .activo : .apagado
                if r.ventaAbierta { mensaje = "La venta ya abrió. Actualiza la pantalla para comprar." }
                if r.activo { Haptica.exito() }
            }
        } catch {
            if esCancelacion(error) { return }
            mensaje = mensajeDe(error)
            Haptica.error()
        }
    }
}
