import SwiftUI

// Piezas del admin para iPad con el diseño v4 (láminas 139 a 146): el riel flotante a la izquierda y el renglón de título con sus
// acciones. El reparto de cada pestaña (columna, columna ancha o dos paneles) lo calcula `AdminTabletaV4`.

// MARK: Riel

/// El riel del admin: la misma tarjeta flotante del comprador (`V4Riel`) con las pestañas que el rol puede abrir (Hoy · Eventos ·
/// Órdenes · Reportes · Perfil), el logo arriba y las iniciales de la persona al pie. Mismos ids y nombres que la barra de abajo del
/// teléfono: las pruebas y las capturas los buscan por nombre.
struct V4AdminRiel: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    @Namespace private var espacio
    let items: [ItemPestana]
    @Binding var seleccion: String
    /// Teléfono acostado: tarjeta más angosta y sin avatar.
    let acostado: Bool
    /// Alto disponible; si las pestañas no caben (letra grande) el riel se desliza.
    let alto: CGFloat

    var body: some View {
        let c: V4Colores = piel.v4
        let anchoTarjeta: CGFloat = V4RielMedidas.ancho(acostado: acostado)
        let compacto: Bool = V4RielMedidas.compacto(acostado: acostado, alto: alto, secciones: items.count)
        let lado: CGFloat = V4RielMedidas.alturaDeItem(acostado: acostado)
        let radio: CGFloat = V4RielMedidas.radio(acostado: acostado)
        ScrollView(.vertical, showsIndicators: false) {
            VStack(spacing: compacto ? V4Espacio.s1 : V4Espacio.s2) {
                if !compacto {
                    LogoMarca(lado: acostado ? 40 : 56)
                        .shadow(color: Color.black.opacity(0.18), radius: 6, x: 0, y: 4)
                        .padding(.top, V4Espacio.s2)
                        .padding(.bottom, V4Espacio.s3)
                        .accessibilityHidden(true)
                }
                ForEach(items) { (item: ItemPestana) in
                    boton(item, lado: lado, c)
                }
                Spacer(minLength: compacto ? 0 : V4Espacio.s4)
                if !acostado, tienePerfil {
                    avatar(c)
                }
            }
            .padding(.vertical, compacto ? V4Espacio.s2 : V4Espacio.s4)
            .frame(width: anchoTarjeta)
            .frame(minHeight: alto)
        }
        .scrollBounceBehavior(.basedOnSize)
        .clipShape(RoundedRectangle(cornerRadius: radio, style: .continuous))
        .frame(width: anchoTarjeta)
        .background {
            RoundedRectangle(cornerRadius: radio, style: .continuous)
                .fill(c.card)
                .overlay(RoundedRectangle(cornerRadius: radio, style: .continuous).strokeBorder(c.line, lineWidth: 1))
                .v4Sombra(2, radio: radio, c)
        }
        .letraAcotada()
    }

    private var tienePerfil: Bool {
        items.contains { (i: ItemPestana) -> Bool in i.id == AdminDestino.perfil.rawValue }
    }

    private func boton(_ item: ItemPestana, lado: CGFloat, _ c: V4Colores) -> some View {
        let activa: Bool = seleccion == item.id
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: lado * 0.3, style: .continuous)
        let modulo: String? = V4AdminLogica.moduloDePestana(item.id)
        let fondo: AnyShapeStyle = modulo.map { (m: String) -> AnyShapeStyle in AnyShapeStyle(V4Degradado.de(m)) } ?? AnyShapeStyle(c.ink)
        return Button {
            guard !activa else { return }
            Haptica.toque(.light)
            withAnimation(V4Mov.resorte) { seleccion = item.id }
        } label: {
            VStack(spacing: 2) {
                V4Glifo(V4AdminLogica.glifoDePestana(item.id), activa ? .relleno : .regular, tam: acostado ? 22 : 26)
                Text(item.titulo)
                    .font(V4Rol.pestana.font)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .foregroundStyle(activa ? (modulo == nil ? c.onInk : Color.white) : c.tx3)
            .frame(width: lado, height: lado)
            .background {
                if activa {
                    forma
                        .fill(fondo)
                        .matchedGeometryEffect(id: "activa", in: espacio)
                }
            }
            .contentShape(forma)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(item.titulo)
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }

    /// Las iniciales de la persona al pie del riel: un atajo a Perfil (la pestaña ya está arriba, así que VoiceOver la salta).
    private func avatar(_ c: V4Colores) -> some View {
        let iniciales: String = inicialesDe(nombre: sesion.usuario?.nombreCompleto, correo: sesion.usuario?.email)
        let enPerfil: Bool = seleccion == AdminDestino.perfil.rawValue
        return Button {
            guard !enPerfil else { return }
            Haptica.toque(.light)
            withAnimation(V4Mov.resorte) { seleccion = AdminDestino.perfil.rawValue }
        } label: {
            Text(iniciales)
                .font(V4Rol.fuerte.font)
                .foregroundStyle(c.tx2)
                .frame(width: 52, height: 52)
                .background(Circle().fill(c.bg2))
                .overlay(Circle().strokeBorder(enPerfil ? c.ink : Color.clear, lineWidth: 2))
        }
        .buttonStyle(.plain)
        .padding(.bottom, V4Espacio.s2)
        .accessibilityHidden(true)
    }
}
