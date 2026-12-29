import SwiftUI
import UIKit

// La barra inferior flotante del sistema v4: una píldora de vidrio de 68 pt con 16 pt de margen, la pestaña activa en una cápsula de
// tinta con el glifo relleno y su nombre; las demás en gris con glifo de contorno. Mismos nombres en app y web móvil
// (Inicio · Buscar · Boletos · Perfil). Ocupa su PROPIO renglón (`ContenidoConBarraInferior`): nada queda debajo de ella.

struct V4ItemBarra: Identifiable, Equatable {
    let id: String
    let titulo: String
    /// Glifo Phosphor (sin `v4_`).
    let glifo: String
    /// Número en la insignia (0 = sin insignia).
    var insignia = 0
    /// Punto champaña (hay algo hoy) en lugar de un número.
    var punto = false
    /// Lo que lee VoiceOver tras el nombre.
    var valorAccesible = ""
    /// Clave del módulo (`V4Degradado`) que pinta la cápsula activa; sin ella, la tinta de siempre.
    var modulo: String? = nil
}

struct V4BarraInferior: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    @Namespace private var espacio
    @State private var ancho: CGFloat = 0
    let items: [V4ItemBarra]
    @Binding var seleccion: String
    /// El color de la franja que rodea la píldora; por omisión el fondo de pantalla v4. Con pantallas en pausa que pintan el fondo de
    /// la piel anterior, quien monta la barra pasa ese color para que no haya costura.
    var fondo: Color? = nil
    /// `false` cuando la pantalla trae su propio pie fijo pegado a la barra (el total y «Cobrar»): el desvanecido le taparía el botón.
    var desvanecer: Bool = true

    var body: some View {
        let c: V4Colores = piel.v4
        let libre: CGFloat = (ancho - 12) / CGFloat(max(1, items.count)) - 13
        let escala: CGFloat = V4BarraLetra.escala(titulos: items.map(\.titulo), libre: libre, tamano: tamanoDeLetra)
        HStack(spacing: 0) {
            ForEach(items) { (item: V4ItemBarra) in
                boton(item, c, escala: escala)
            }
        }
        .padding(6)
        .frame(height: 68)
        .background {
            Capsule(style: .continuous)
                .fill(.ultraThinMaterial)
                .overlay(Capsule(style: .continuous).fill(c.glass))
                .overlay(Capsule(style: .continuous).strokeBorder(c.glassLine, lineWidth: 1))
                .v4Sombra(2, radio: 34, c)
        }
        .background {
            GeometryReader { (geo: GeometryProxy) in
                Color.clear
                    .onAppear { ancho = geo.size.width }
                    .onChange(of: geo.size.width) { (_: CGFloat, nuevo: CGFloat) in ancho = nuevo }
            }
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.top, V4Espacio.s2)
        .padding(.bottom, V4Espacio.s2)
        .background((fondo ?? c.bg).ignoresSafeArea(edges: .bottom))
        // Lo que se desplaza se desvanece antes de la barra en vez de cortarse en seco.
        .overlay(alignment: .top) {
            LinearGradient(colors: [(fondo ?? c.bg).opacity(0), fondo ?? c.bg], startPoint: .top, endPoint: .bottom)
                .frame(height: 28)
                .offset(y: -28)
                .opacity(desvanecer ? 1 : 0)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
        .letraAcotada()
    }

    private func boton(_ item: V4ItemBarra, _ c: V4Colores, escala: CGFloat) -> some View {
        let activa: Bool = seleccion == item.id
        let color: Color = activa ? (item.modulo == nil ? c.onInk : Color.white) : c.tx3
        let fondo: AnyShapeStyle = item.modulo.map { (m: String) -> AnyShapeStyle in AnyShapeStyle(V4Degradado.de(m)) } ?? AnyShapeStyle(c.ink)
        return Button {
            guard !activa else { return }
            Haptica.toque(.light)
            withAnimation(V4Mov.resorte) { seleccion = item.id }
        } label: {
            VStack(spacing: 2) {
                V4Glifo(item.glifo, activa ? .relleno : .regular, tam: 24)
                    .overlay(alignment: .topTrailing) {
                        insignia(item, c)
                    }
                Text(item.titulo)
                    .font(Font.custom(V4Fuente.semibold, size: V4BarraLetra.tam * escala, relativeTo: .caption))
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    // Con cinco pestañas y letra grande, «Módulos» tocaba la orilla de su cápsula y «Reportes» se pegaba al de al lado.
                    .padding(.horizontal, 6)
            }
            .foregroundStyle(color)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background {
                if activa {
                    Capsule(style: .continuous)
                        .fill(fondo)
                        .matchedGeometryEffect(id: "activa", in: espacio)
                }
            }
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(item.titulo)
        .accessibilityValue(item.valorAccesible)
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }

    @ViewBuilder
    private func insignia(_ item: V4ItemBarra, _ c: V4Colores) -> some View {
        if item.insignia > 0 {
            Text(CompradorBarraRegla.textoInsignia(item.insignia))
                .font(V4Rol.pestana.font)
                .foregroundStyle(Color.white)
                .padding(.horizontal, 5)
                .frame(minWidth: 18, minHeight: 18)
                .background(Capsule(style: .continuous).fill(c.bad))
                .offset(x: 12, y: -7)
        } else if item.punto {
            Circle()
                .fill(V4Oro.c500)
                .frame(width: 9, height: 9)
                .overlay(Circle().strokeBorder(c.ink, lineWidth: 2))
                .offset(x: 6, y: -2)
        }
    }
}

/// La letra de la barra: si el nombre más largo no cabe en su cápsula, bajan todos igual (antes solo encogía ese y la barra salía con
/// tres tamaños).
enum V4BarraLetra {
    static let tam: CGFloat = 12

    static func escala(titulos: [String], libre: CGFloat, tamano: DynamicTypeSize) -> CGFloat {
        guard libre > 0, let base = UIFont(name: V4Fuente.semibold, size: tam) else { return 1 }
        let categoria = UIContentSizeCategory(min(tamano, DynamicTypeSize.xxxLarge))
        let letra: UIFont = UIFontMetrics(forTextStyle: .caption1)
            .scaledFont(for: base, compatibleWith: UITraitCollection(preferredContentSizeCategory: categoria))
        let larga: CGFloat = titulos.map { (t: String) -> CGFloat in
            (t as NSString).size(withAttributes: [NSAttributedString.Key.font: letra]).width
        }.max() ?? 0
        return escala(larga: larga, libre: libre)
    }

    static func escala(larga: CGFloat, libre: CGFloat) -> CGFloat {
        guard libre > 0, larga > libre else { return 1 }
        return max(0.7, libre / larga)
    }
}

// MARK: La barra del comprador

extension CompradorPestana {
    /// El glifo Phosphor de la pestaña en el sistema v4.
    var glifoV4: String {
        switch self {
        case .inicio: return "house"
        case .buscar: return "magnifying-glass"
        case .boletos: return "ticket"
        case .perfil: return "user-circle"
        }
    }
}

/// La barra de pestañas del comprador en el sistema v4. Mismas cuatro secciones y misma insignia/punto de Boletos que la anterior
/// (`CompradorBarraPestanas`, que se conserva sin cambios).
struct V4BarraPestanasComprador: View {
    @Binding var seleccion: CompradorPestana
    /// Boletos vigentes de eventos que no han pasado.
    let proximos: Int
    /// Hay un evento hoy: Boletos lleva UN punto champaña.
    var puntoEnBoletos = false
    var fondo: Color? = nil

    private var seleccionTexto: Binding<String> {
        Binding<String>(
            get: { seleccion.rawValue },
            set: { (nuevo: String) in
                if let pestana = CompradorPestana(rawValue: nuevo) { seleccion = pestana }
            }
        )
    }

    private var items: [V4ItemBarra] {
        CompradorPestana.allCases.map { (pestana: CompradorPestana) -> V4ItemBarra in
            let insignia: Int = CompradorBarraRegla.insignia(de: pestana, proximos: proximos)
            let punto: Bool = pestana == .boletos && puntoEnBoletos
            return V4ItemBarra(
                id: pestana.rawValue, titulo: pestana.titulo, glifo: pestana.glifoV4, insignia: insignia, punto: punto,
                valorAccesible: insignia > 0 ? "\(insignia) próximos" : (punto ? "Hay un evento hoy" : ""))
        }
    }

    var body: some View {
        V4BarraInferior(items: items, seleccion: seleccionTexto, fondo: fondo)
    }
}
