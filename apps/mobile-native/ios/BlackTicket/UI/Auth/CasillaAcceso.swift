import SwiftUI

/// La casilla de las pantallas de acceso (términos, avisos de preventas). Hace lo mismo que `CasillaBT` (el cuadro es el
/// botón, de 48 pt de alto; los enlaces del texto abren su página sin cambiar la casilla; el error lleva ícono), pero con el
/// cuadro pegado a su texto: en `CasillaBT` el cuadro de 26 pt va dentro de una zona de 48 pt y entre el cuadro y el texto
/// queda un hueco de ≈ 40 pt (AUTH-R3-07). Aquí el hueco visible es de 16 pt y la zona táctil sigue siendo de 44 × 48 pt.
struct CasillaAcceso: View {
    @Environment(\.piel) private var piel

    @Binding var marcada: Bool
    let texto: AttributedString
    let etiquetaAccesible: String
    var error: String? = nil
    var alAbrirEnlace: ((URL) -> Void)? = nil

    @State private var toques = 0

    /// Lado del cuadro dibujado.
    static let ladoCuadro: CGFloat = 28
    /// Ancho de la zona táctil del cuadro: el cuadro y 16 pt de aire hasta el texto.
    static let anchoZonaTactil: CGFloat = 44

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.mini) {
            HStack(alignment: .center, spacing: 0) {
                cuadro
                Text(texto)
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(piel.v4.tx2)
                    .tint(piel.v4.tx)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .environment(\.openURL, OpenURLAction { (url: URL) -> OpenURLAction.Result in
                        if let alAbrirEnlace {
                            alAbrirEnlace(url)
                            return .handled
                        }
                        return .systemAction
                    })
            }
            .frame(minHeight: Alto.toque)
            .sensoryFeedback(.selection, trigger: toques)
            if let error {
                // Con ícono: el error no depende solo del color rojo. El ícono crece con la letra pero con tope (AUTH-R6-02:
                // con el `Label` de antes salía gigante con la letra grande) y se lee «Error: …».
                ErrorDeCampo(texto: error, sangria: Self.anchoZonaTactil)
            }
        }
    }

    /// El filo del cuadro sin marcar: gris, o rojo si falta marcarlo.
    private var filoCuadro: Color {
        error != nil ? piel.v4.bad : piel.v4.line2
    }

    private var cuadro: some View {
        Button {
            marcada.toggle()
            toques += 1
        } label: {
            // Marcada: cuadro de tinta (negro en Marfil, champaña en Noche) con la palomita del color de la letra de los botones.
            ZStack {
                RoundedRectangle(cornerRadius: V4Radio.xs, style: .continuous)
                    .fill(marcada ? piel.v4.ink : piel.v4.card)
                RoundedRectangle(cornerRadius: V4Radio.xs, style: .continuous)
                    .strokeBorder(marcada ? Color.clear : filoCuadro, lineWidth: error != nil ? 2 : 1.5)
                if marcada {
                    V4Glifo("check", .negrita, tam: 16)
                        .foregroundStyle(piel.v4.onInk)
                }
            }
            .frame(width: Self.ladoCuadro, height: Self.ladoCuadro)
            .frame(width: Self.anchoZonaTactil, height: Alto.toque, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(etiquetaAccesible)
        .accessibilityValue(marcada ? "Marcada" : "Sin marcar")
        .accessibilityAddTraits(.isButton)
    }
}
