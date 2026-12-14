import SwiftUI

/// Pedir el resumen del evento abierto y mantenerlo al día mientras la pantalla está a la vista:
/// - al aparecer, y cada 30 s, vuelve a pedirlo (`.task` se cancela solo cuando la pantalla sale);
/// - la app en segundo plano no pide nada, y al volver se pide de inmediato;
/// - jalar para actualizar vuelve a pedir el resumen y también la lista de eventos.
struct PromotorVigilante: ViewModifier {
    @Environment(\.api) private var api
    @Environment(\.scenePhase) private var fase

    let eventoId: String
    let eventos: PromotorEventosModelo
    let resumen: PromotorResumenModelo
    /// Otra cosa que se vuelve a pedir al jalar (Ventas: los tipos de comprador).
    var tambien: (() async -> Void)? = nil

    private var clave: String {
        "\(eventoId)|\(fase == .active)"
    }

    func body(content: Content) -> some View {
        content
            .refreshable {
                await resumen.cargar(api: api, eventoId: eventoId)
                if let tambien { await tambien() }
                await eventos.cargar(api: api)
            }
            .task(id: clave) {
                guard fase == .active else { return }
                await resumen.vigilar(api: api, eventoId: eventoId)
            }
    }
}

extension View {
    func promotorVigilar(
        eventoId: String,
        eventos: PromotorEventosModelo,
        resumen: PromotorResumenModelo,
        tambien: (() async -> Void)? = nil
    ) -> some View {
        modifier(PromotorVigilante(eventoId: eventoId, eventos: eventos, resumen: resumen, tambien: tambien))
    }
}
