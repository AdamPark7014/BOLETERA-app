import SwiftUI

/// La barra de pestañas de abajo del comprador (menos de 600 pt de ancho). Es propia y OPACA: la del sistema, en iOS 26, es
/// una cápsula de cristal que flota sobre el contenido y deja ver a través lo que pasa por debajo (COMP-05). Esta ocupa su
/// propio renglón (`ContenidoConBarraInferior`), así que ninguna lista ni barra de compra queda debajo de ella.
///
/// Mismas cuatro secciones, mismos íconos y mismo dorado vivo en la activa que el riel de iPad (`CompradorRiel`). La
/// insignia de Boletos cuenta los boletos vigentes de eventos que no han pasado. Las etiquetas crecen con la letra del
/// sistema solo hasta 1.3 veces (`letraAcotada`): más, y «Boletos» no cabría.
struct CompradorBarraPestanas: View {
    @Environment(\.piel) private var piel
    @Binding var seleccion: CompradorPestana
    /// Boletos vigentes de eventos que no han pasado: el número que lleva Boletos.
    let proximos: Int

    var body: some View {
        HStack(spacing: Esp.mini) {
            ForEach(CompradorPestana.allCases, id: \.self) { (pestana: CompradorPestana) in
                boton(pestana)
            }
        }
        .padding(.horizontal, Esp.s)
        .padding(.top, 6)
        .padding(.bottom, 2)
        .background(piel.superficie.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(piel.borde).frame(height: 1) }
        .letraAcotada()
    }

    private func boton(_ pestana: CompradorPestana) -> some View {
        let activa: Bool = seleccion == pestana
        let insignia: Int = CompradorBarraRegla.insignia(de: pestana, proximos: proximos)
        let color: Color = activa ? piel.acento : piel.tintaSuave
        return Button {
            if !activa { Haptica.toque(.light) }
            seleccion = pestana
        } label: {
            VStack(spacing: 3) {
                Image(systemName: pestana.icono)
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(color)
                    .frame(height: 26)
                    .overlay(alignment: .topTrailing) {
                        if insignia > 0 { distintivo(insignia) }
                    }
                Text(pestana.titulo)
                    .font(Tipografia.texto(11, activa ? .bold : .medium))
                    .foregroundStyle(color)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity, minHeight: 54)
            .background(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(activa ? piel.acento.opacity(0.16) : Color.clear)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(pestana.titulo)
        .accessibilityValue(insignia > 0 ? "\(insignia) próximos" : "")
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }

    private func distintivo(_ cuantos: Int) -> some View {
        Text(CompradorBarraRegla.textoInsignia(cuantos))
            .font(Tipografia.texto(11, .bold))
            .foregroundStyle(piel.sobreAcento)
            .padding(.horizontal, 5)
            .padding(.vertical, 1)
            .background(piel.acento, in: Capsule())
            .offset(x: 14, y: -5)
            .accessibilityHidden(true)
    }
}

/// Cuentas de la barra del comprador. Funciones puras: se prueban sin pantalla.
enum CompradorBarraRegla {
    /// El número que lleva la insignia de una pestaña: solo Boletos lleva, y solo si hay boletos próximos.
    static func insignia(de pestana: CompradorPestana, proximos: Int) -> Int {
        pestana == .boletos ? max(0, proximos) : 0
    }

    /// «3», «99+».
    static func textoInsignia(_ cuantos: Int) -> String {
        cuantos > 99 ? "99+" : String(cuantos)
    }
}
