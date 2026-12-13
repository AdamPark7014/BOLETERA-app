import Observation
import SwiftUI

/// Pestañas del comprador.
enum CompradorPestana: String, Hashable, CaseIterable {
    case inicio, buscar, boletos, perfil
}

/// Estado compartido entre las pestañas del comprador: cuál está abierta y qué hay que refrescar
/// cuando otra pestaña cambió algo (por ejemplo, una compra nueva o un boleto transferido).
@MainActor
@Observable
final class CompradorNavegacion {
    var pestana: CompradorPestana = .inicio

    /// Sube cada vez que Boletos debe volver a pedir la cartera (después de pagar, transferir o revender).
    private(set) var versionBoletos = 0

    /// Folio de una orden recién pagada: Boletos la abre al aparecer.
    var ordenParaAbrir: String?

    /// Cambia a Boletos y avisa que hay que recargar. `publicId` opcional: abre esa orden.
    func irABoletos(abrirOrden publicId: String? = nil) {
        ordenParaAbrir = publicId
        versionBoletos += 1
        pestana = .boletos
    }

    /// Pide recargar Boletos sin cambiar de pestaña.
    func boletosCambiaron() {
        versionBoletos += 1
    }
}
