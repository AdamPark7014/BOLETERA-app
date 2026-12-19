import SwiftUI

// Piezas de vista de la ronda 8 del comprador (capataz r6): medir el ancho REAL de lo que se está dibujando. Las hojas
// no heredan `medidasComprador` (las abre la raíz de la app, no el comprador), y la clase de tamaño no dice el ancho en
// Split View: lo que manda es lo que mide la pantalla en ese momento.

private struct AnchoMedidoClave: PreferenceKey {
    static let defaultValue: CGFloat = 0

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = max(value, nextValue())
    }
}

extension View {

    /// Entrega el ancho que de verdad ocupa esta vista (cada vez que cambia: girar el iPad, Split View, Stage Manager).
    func midiAncho(_ alCambiar: @escaping (CGFloat) -> Void) -> some View {
        self
            .background(
                GeometryReader { (geo: GeometryProxy) in
                    Color.clear.preference(key: AnchoMedidoClave.self, value: geo.size.width)
                }
            )
            .onPreferenceChange(AnchoMedidoClave.self) { (ancho: CGFloat) in
                alCambiar(ancho)
            }
    }
}
