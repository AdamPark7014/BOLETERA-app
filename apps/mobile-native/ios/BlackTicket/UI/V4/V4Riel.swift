import SwiftUI

// El riel del sistema v4 (maquetas 90 a 93, «Tablet y teléfono acostado»): una tarjeta flotante a la izquierda con el logo, las cuatro
// secciones de siempre (Inicio · Buscar · Boletos · Perfil) y, en tablet, el avatar al pie. Reemplaza al riel de superficie plana en
// cuanto hay ancho de sobra (600 pt o más). Mismas secciones, mismos nombres y misma insignia de Boletos que la barra de abajo.

// MARK: Medidas

enum V4RielMedidas {

    /// Teléfono acostado: ancho de sobra pero poco alto (un iPad apaisado más bajo mide 744). Lo demás con riel es tablet.
    static func esTelefonoAcostado(alto: CGFloat) -> Bool { alto < 600 }

    /// Ancho de la tarjeta del riel: 88 en tablet, 72 en teléfono acostado.
    static func ancho(acostado: Bool) -> CGFloat { acostado ? 72 : 88 }

    /// Radio de la tarjeta: 32 en tablet, 26 en teléfono acostado.
    static func radio(acostado: Bool) -> CGFloat { acostado ? 26 : 32 }

    /// Alto de cada sección: 72 en tablet, 58 en teléfono acostado.
    static func alturaDeItem(acostado: Bool) -> CGFloat { acostado ? 58 : 72 }

    /// Teléfono acostado con más secciones de las que caben junto al logo (el admin trae cinco): se quita el logo y se cierra el aire.
    /// Si no, la última («Más») quedaba fuera de la vista y nada decía que el riel se desliza. Tolera 24 pt: es aire del pie.
    static func compacto(acostado: Bool, alto: CGFloat, secciones: Int) -> Bool {
        guard acostado else { return false }
        let logo: CGFloat = V4Espacio.s2 + 40 + V4Espacio.s3
        let n = CGFloat(secciones)
        let ocupa: CGFloat = V4Espacio.s4 * 2 + logo + n * alturaDeItem(acostado: true) + (n + 1) * V4Espacio.s2
        return ocupa - 24 > alto
    }

    /// Aire entre el riel y el borde de la ventana, y entre el riel y el contenido.
    static let aire: CGFloat = 16

    /// Margen de arriba y de abajo (sobre el área segura): la barra de estado y el indicador de inicio dejan su propio hueco.
    static func margenSuperior(acostado: Bool) -> CGFloat { acostado ? 14 : 22 }
    static func margenInferior(acostado: Bool) -> CGFloat { acostado ? 18 : 26 }

    /// Lo que el riel le quita al ancho de la ventana: el aire de la izquierda, la tarjeta y el aire de su derecha. El contenido
    /// conserva su propio margen de 20, así que entre el riel y el contenido quedan ~36 pt, como en la maqueta.
    static func ocupado(acostado: Bool) -> CGFloat { aire + ancho(acostado: acostado) + aire }
}

// MARK: Riel

struct V4Riel: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    @Namespace private var espacio
    @Binding var seleccion: CompradorPestana
    /// Boletos vigentes de eventos que no han pasado: el número de la insignia de Boletos.
    let proximos: Int
    /// Hay un evento hoy: Boletos lleva UN punto champaña (en lugar del número).
    var puntoEnBoletos = false
    /// Teléfono acostado: tarjeta más angosta, sin avatar.
    let acostado: Bool
    /// Alto disponible: la tarjeta lo llena; si las secciones no caben (letra grande) se desliza.
    let alto: CGFloat

    var body: some View {
        let c: V4Colores = piel.v4
        let anchoTarjeta: CGFloat = V4RielMedidas.ancho(acostado: acostado)
        let lado: CGFloat = V4RielMedidas.alturaDeItem(acostado: acostado)
        ScrollView(.vertical, showsIndicators: false) {
            VStack(spacing: V4Espacio.s2) {
                LogoMarca(lado: acostado ? 40 : 56)
                    .shadow(color: Color.black.opacity(0.18), radius: 6, x: 0, y: 4)
                    .padding(.top, V4Espacio.s2)
                    .padding(.bottom, V4Espacio.s3)
                    .accessibilityHidden(true)
                ForEach(CompradorPestana.allCases, id: \.self) { (pestana: CompradorPestana) in
                    boton(pestana, lado: lado, c)
                }
                Spacer(minLength: V4Espacio.s4)
                if !acostado {
                    avatar(c)
                }
            }
            .padding(.vertical, V4Espacio.s4)
            .frame(width: anchoTarjeta)
            .frame(minHeight: alto)
        }
        .scrollBounceBehavior(.basedOnSize)
        .clipShape(RoundedRectangle(cornerRadius: V4RielMedidas.radio(acostado: acostado), style: .continuous))
        .frame(width: anchoTarjeta)
        .background {
            RoundedRectangle(cornerRadius: V4RielMedidas.radio(acostado: acostado), style: .continuous)
                .fill(c.card)
                .overlay(
                    RoundedRectangle(cornerRadius: V4RielMedidas.radio(acostado: acostado), style: .continuous)
                        .strokeBorder(c.line, lineWidth: 1))
                .v4Sombra(2, radio: V4RielMedidas.radio(acostado: acostado), c)
        }
        .letraAcotada()
    }

    private func boton(_ pestana: CompradorPestana, lado: CGFloat, _ c: V4Colores) -> some View {
        let activa: Bool = seleccion == pestana
        let insignia: Int = CompradorBarraRegla.insignia(de: pestana, proximos: proximos)
        let punto: Bool = pestana == .boletos && puntoEnBoletos
        return Button {
            guard !activa else { return }
            Haptica.toque(.light)
            withAnimation(V4Mov.resorte) { seleccion = pestana }
        } label: {
            VStack(spacing: 2) {
                V4Glifo(pestana.glifoV4, activa ? .relleno : .regular, tam: acostado ? 22 : 26)
                    .overlay(alignment: .topTrailing) { marca(insignia: insignia, punto: punto, c) }
                Text(pestana.titulo)
                    .font(V4Rol.pestana.font)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .foregroundStyle(activa ? c.onInk : c.tx3)
            .frame(width: lado, height: lado)
            .background {
                if activa {
                    RoundedRectangle(cornerRadius: lado * 0.3, style: .continuous)
                        .fill(c.ink)
                        .matchedGeometryEffect(id: "activa", in: espacio)
                }
            }
            .contentShape(RoundedRectangle(cornerRadius: lado * 0.3, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(pestana.titulo)
        .accessibilityValue(insignia > 0 ? "\(insignia) próximos" : (punto ? "Hay un evento hoy" : ""))
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }

    @ViewBuilder
    private func marca(insignia: Int, punto: Bool, _ c: V4Colores) -> some View {
        if insignia > 0 {
            Text(CompradorBarraRegla.textoInsignia(insignia))
                .font(V4Rol.pestana.font)
                .foregroundStyle(Color.white)
                .padding(.horizontal, 5)
                .frame(minWidth: 18, minHeight: 18)
                .background(Capsule(style: .continuous).fill(c.bad))
                .offset(x: 12, y: -7)
        } else if punto {
            Circle()
                .fill(V4Oro.c500)
                .frame(width: 9, height: 9)
                .overlay(Circle().strokeBorder(c.ink, lineWidth: 2))
                .offset(x: 6, y: -2)
        }
    }

    /// Las iniciales de la persona al pie del riel: un atajo a Perfil (la sección ya está arriba, así que VoiceOver la salta).
    private func avatar(_ c: V4Colores) -> some View {
        let iniciales: String = inicialesDe(nombre: sesion.usuario?.nombreCompleto, correo: sesion.usuario?.email)
        return Button {
            guard seleccion != .perfil else { return }
            Haptica.toque(.light)
            withAnimation(V4Mov.resorte) { seleccion = .perfil }
        } label: {
            Text(iniciales)
                .font(V4Rol.fuerte.font)
                .foregroundStyle(c.tx2)
                .frame(width: 52, height: 52)
                .background(Circle().fill(c.bg2))
                .overlay(Circle().strokeBorder(seleccion == .perfil ? c.ink : Color.clear, lineWidth: 2))
        }
        .buttonStyle(.plain)
        .padding(.bottom, V4Espacio.s2)
        .accessibilityHidden(true)
    }
}
