import SwiftUI

// Las piezas del promotor ahora son las de v4 (`UI/V4/V4PromotorComponentes.swift`). Aquí queda solo lo que mide la pantalla.

/// Lo que mide la zona de contenido de Ventas y Entradas (sin el riel): con eso se decide si van en dos columnas.
struct PromotorAnchoClave: PreferenceKey {
    static let defaultValue: CGFloat = 0

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        let siguiente: CGFloat = nextValue()
        if siguiente > 0 { value = siguiente }
    }
}
