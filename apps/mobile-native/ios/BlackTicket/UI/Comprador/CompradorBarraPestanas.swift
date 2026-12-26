import SwiftUI

/// La barra de pestañas de abajo del comprador (menos de 600 pt de ancho), en el sistema v2: una sola barra, glifos Phosphor. Es propia y OPACA: la del sistema, en iOS 26, es
/// una cápsula de cristal que flota sobre el contenido y deja ver a través lo que pasa por debajo (COMP-05). Esta ocupa su
/// propio renglón (`ContenidoConBarraInferior`), así que ninguna lista ni barra de compra queda debajo de ella.
///
/// Mismas cuatro secciones, mismos íconos y mismo dorado vivo en la activa que el riel de iPad (`CompradorRiel`). La
/// insignia de Boletos cuenta los boletos vigentes de eventos que no han pasado. Las etiquetas crecen con la letra del
/// sistema solo hasta 1.3 veces (`letraAcotada`): más, y «Boletos» no cabría.
struct CompradorBarraPestanas: View {
    @Environment(\.piel) private var piel
    @Binding var seleccion: CompradorPestana
    /// Boletos vigentes de eventos que no han pasado: lo lee VoiceOver («3 próximos»).
    let proximos: Int
    /// Hay un evento hoy (en menos de 24 h): Boletos lleva UN PUNTO dorado, no un número (SISTEMA-V2 §3.4).
    var puntoEnBoletos = false

    var body: some View {
        let colores: BtColores = piel.bt
        HStack(spacing: 0) {
            ForEach(CompradorPestana.allCases, id: \.self) { (pestana: CompradorPestana) in
                boton(pestana, colores: colores)
            }
        }
        .padding(.horizontal, Esp.s)
        .padding(.top, 6)
        .padding(.bottom, 2)
        .background(colores.surface1.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(colores.hairline).frame(height: 1) }
        .letraAcotada()
    }

    /// Activa = glifo relleno en oro sobre un lavado de 56 × 32 y la etiqueta en gold-soft; inactiva = contorno gris claro.
    private func boton(_ pestana: CompradorPestana, colores: BtColores) -> some View {
        let activa: Bool = seleccion == pestana
        let insignia: Int = CompradorBarraRegla.insignia(de: pestana, proximos: proximos)
        let punto: Bool = pestana == .boletos && puntoEnBoletos
        let colorGlifo: Color = activa ? colores.acentoGlifo : colores.text2
        return Button {
            if !activa { Haptica.toque(.light) }
            seleccion = pestana
        } label: {
            VStack(spacing: 2) {
                IconoBT(pestana.phIcono, tam: BtTamano.iconoAccion, relleno: activa)
                    .foregroundStyle(colorGlifo)
                    .frame(width: BtTamano.pildoraPestanaAncho, height: BtTamano.pildoraPestanaAlto)
                    .background(activa ? colores.goldWash : Color.clear, in: Capsule())
                    .overlay(alignment: .topTrailing) {
                        if punto {
                            Circle()
                                .fill(colores.gold)
                                .frame(width: 9, height: 9)
                                .overlay(Circle().stroke(colores.surface1, lineWidth: 2))
                                .offset(x: -8, y: 2)
                                .accessibilityHidden(true)
                        }
                    }
                Text(pestana.titulo)
                    .font(activa ? BtFuente.captionSemibold : BtLetra.caption.v4Font)
                    .foregroundStyle(activa ? colores.goldText : colores.text2)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity, minHeight: BtTamano.barraPestanas - 4)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(pestana.titulo)
        .accessibilityValue(insignia > 0 ? "\(insignia) próximos" : (punto ? "Hay un evento hoy" : ""))
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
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
