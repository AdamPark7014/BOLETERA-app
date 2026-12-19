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

// MARK: Frases tocables escritas completas

/// Un grupo de frases tocables (ejemplos de búsqueda, búsquedas recientes) que se escriben ENTERAS, en los renglones que
/// hagan falta. `GrupoBT` corta el título a 2 renglones y con letra grande una frase larga terminaba en «…» (COMP-R4-08 /
/// R5-02). Misma tarjeta, ícono y divisor que `GrupoBT`; se usa solo con letra grande.
struct GrupoFrasesCompletasBT: View {
    @Environment(\.piel) private var piel

    let frases: [String]
    let icono: String
    /// Color del círculo del ícono; `nil` = círculo de tinta de la piel.
    let colorIcono: Color?
    let alTocar: (String) -> Void

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(frases.enumerated()), id: \.offset) { indice, frase in
                fila(frase, divisor: indice < frases.count - 1)
            }
        }
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(piel.borde, lineWidth: 1))
        .clipShape(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
    }

    private func fila(_ frase: String, divisor: Bool) -> some View {
        let fondoIcono: Color = colorIcono ?? piel.tinta.opacity(0.10)
        let tintaIcono: Color = colorIcono != nil ? Color.white : piel.tinta
        return Button {
            alTocar(frase)
        } label: {
            HStack(alignment: .center, spacing: Esp.m) {
                Image(systemName: icono)
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(tintaIcono)
                    .frame(width: 36, height: 36)
                    .background(fondoIcono, in: Circle())
                    .accessibilityHidden(true)
                Text(frase)
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, Esp.m)
            .padding(.vertical, Esp.s)
            .frame(maxWidth: .infinity, minHeight: Alto.fila, alignment: .leading)
            .contentShape(Rectangle())
            .overlay(alignment: .bottom) {
                if divisor {
                    Rectangle().fill(piel.borde).frame(height: 1)
                        .padding(.leading, Esp.m + 36 + Esp.m)
                }
            }
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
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
