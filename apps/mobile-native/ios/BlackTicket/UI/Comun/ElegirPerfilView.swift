import SwiftUI

/// Cómo se presenta cada perfil en «Elige tu perfil».
extension Perfil {
    /// Su ícono 3D y su color (`V4IconoModulo`, `V4Degradado`).
    var claveDeModulo: String {
        switch self {
        case .comprador: return "boletos"
        case .admin: return "reportes"
        case .promotor: return "promotor"
        case .taquilla: return "taquilla"
        case .puerta: return "puerta"
        }
    }

    var tituloParaElegir: String { self == .admin ? "Administración" : etiqueta }

    var detalleParaElegir: String {
        switch self {
        case .comprador: return "Cartelera y tus boletos"
        case .admin: return "Eventos, ventas y reportes"
        case .promotor: return "Las ventas de tus eventos"
        case .taquilla: return "Vender y cobrar en ventanilla"
        case .puerta: return "Escanear boletos en el acceso"
        }
    }
}

/// «Elige tu perfil»: la pantalla que separa los perfiles. Está fuera de todos ellos: se ve al entrar (si la cuenta administra y además
/// vende o escanea) y desde «Cambiar de perfil». Gemela de `ElegirPerfil.kt`.
struct ElegirPerfilView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    /// El perfil abierto, si se llegó desde adentro.
    var actual: Perfil? = nil
    var alCerrar: (() -> Void)? = nil
    let alElegir: (Perfil) -> Void

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            let dosColumnas: Bool = geo.size.width >= 600 && !tamanoLetra.isAccessibilitySize
            let columnas: [GridItem] = Array(
                repeating: GridItem(.flexible(), spacing: V4Espacio.s3, alignment: .top), count: dosColumnas ? 2 : 1)
            ScrollView {
                VStack(alignment: .leading, spacing: V4Espacio.s6) {
                    VStack(alignment: .leading, spacing: V4Espacio.s4) {
                        LogoMarca(lado: 72)
                        Text("Elige tu perfil")
                            .v4(.titulo)
                            .foregroundStyle(Color.white)
                            .accessibilityAddTraits(.isHeader)
                    }
                    LazyVGrid(columns: columnas, spacing: V4Espacio.s3) {
                        ForEach(sesion.perfilesAlcanzables) { (p: Perfil) in tarjeta(p) }
                    }
                }
                .padding(.horizontal, V4Espacio.margen)
                .padding(.vertical, V4Espacio.s8)
                .frame(maxWidth: 760, minHeight: geo.size.height, alignment: .center)
                .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .overlay(alignment: .topTrailing) {
            if let alCerrar {
                V4BotonRedondo(glifo: "x", etiqueta: "Cerrar", accion: alCerrar)
                    .padding(.trailing, V4Espacio.margen)
                    .padding(.top, V4Espacio.s2)
            }
        }
        .background {
            ZStack {
                V4Negro.marca
                RadialGradient(
                    colors: [V4Oro.c600.opacity(0.45), V4Oro.c600.opacity(0)], center: .top, startRadius: 0, endRadius: 420)
            }
            .ignoresSafeArea()
        }
        .environment(\.piel, Pieles.comprador)
        .preferredColorScheme(.dark)
        .accessibilityIdentifier("elegir-perfil")
    }

    private func tarjeta(_ p: Perfil) -> some View {
        let esActual: Bool = p == actual
        return Button {
            Haptica.toque(.medium)
            alElegir(p)
        } label: {
            V4Tarjeta(relleno: V4Espacio.s4, radio: V4Radio.xl) {
                HStack(spacing: V4Espacio.s4) {
                    V4IconoModulo(p.claveDeModulo, lado: tamanoLetra.isAccessibilitySize ? 56 : 72)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(p.tituloParaElegir)
                            .font(Font.custom(V4Fuente.anchoBold, size: 22, relativeTo: .title2))
                            .foregroundStyle(Color.white)
                            .lineLimit(1)
                            .minimumScaleFactor(0.6)
                        Text(p.detalleParaElegir)
                            .font(V4Rol.etiqueta.font)
                            .foregroundStyle(V4Paleta.sobreColor.tx2)
                            .lineLimit(3)
                    }
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    V4Glifo(esActual ? "check" : "caret-right", .negrita, tam: 20)
                        .foregroundStyle(Color.white)
                }
                .frame(minHeight: 84)
            }
            .v4SobreColor(p.claveDeModulo)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(p.tituloParaElegir)
        .accessibilityValue(esActual ? "Abierto ahora" : p.detalleParaElegir)
        .accessibilityAddTraits(esActual ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }
}

/// Abre «Elige tu perfil» a pantalla completa. El cambio se hace cuando la pantalla ya se cerró: al cambiar de perfil se va también
/// la vista que la abrió.
private struct AbreElegirPerfil: ViewModifier {
    @Environment(SessionStore.self) private var sesion
    @Binding var abierto: Bool
    @State private var elegido: Perfil?

    func body(content: Content) -> some View {
        content.fullScreenCover(isPresented: $abierto, onDismiss: {
            guard let p = elegido else { return }
            elegido = nil
            sesion.elegirPerfil(p)
        }) {
            ElegirPerfilView(
                actual: sesion.perfilActivo,
                alCerrar: { abierto = false },
                alElegir: { (p: Perfil) in
                    elegido = p == sesion.perfilActivo ? nil : p
                    abierto = false
                })
                .environment(sesion)
        }
    }
}

extension View {
    func elegirPerfil(_ abierto: Binding<Bool>) -> some View { modifier(AbreElegirPerfil(abierto: abierto)) }
}
