import SwiftUI

// El marco v4 de los equipos (Puerta, Taquilla y Promotor): el contenido arriba y la barra inferior flotante del sistema v4 en su propio
// renglón; con 600 pt de ancho o el teléfono acostado, el riel flotante a la izquierda con los mismos destinos. Hace lo mismo que
// `MarcoConBarra` (UI/Comun, que no se toca): mismas reglas de riel, de teclado y de pantallas que piden esconder la barra.

/// Un destino de la barra de un equipo: nombre, glifo Phosphor (barra v4) y símbolo (riel de iPad y de teléfono acostado).
struct V4DestinoEquipo: Identifiable, Equatable {
    let id: String
    let titulo: String
    /// Glifo Phosphor sin `v4_` (regular de inactivo y relleno de activo).
    let glifo: String
    /// Símbolo del sistema que usa el riel.
    let simbolo: String
    /// Color del riel (el del módulo).
    let colorRiel: Color
    var insignia: Int = 0
    var punto: Bool = false
    var valorAccesible: String = ""
    /// Clave del módulo que pinta el destino elegido; sin ella, la tinta de siempre.
    var modulo: String? = nil

    var itemBarra: V4ItemBarra {
        V4ItemBarra(id: id, titulo: titulo, glifo: glifo, insignia: insignia, punto: punto, valorAccesible: valorAccesible, modulo: modulo)
    }

    var itemRiel: ItemPestana {
        ItemPestana(id: id, titulo: titulo, icono: simbolo, color: colorRiel)
    }
}

/// Lo que mide la ventana donde vive el marco (sin el teclado: que se abra no cambia el acomodo).
private struct V4VentanaEquipoClave: PreferenceKey {
    static let defaultValue = CGSize.zero

    static func reduce(value: inout CGSize, nextValue: () -> CGSize) {
        let siguiente: CGSize = nextValue()
        if siguiente.width > 0 { value = siguiente }
    }
}

/// El riel de un equipo (tableta y teléfono acostado): la misma tarjeta flotante del comprador y del admin (`V4Riel`, `V4AdminRiel`),
/// con el logo arriba, los destinos del perfil y, en tableta, las iniciales de la persona al pie. Mismos nombres que la barra de abajo.
struct V4RielEquipo: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    @Namespace private var espacio
    let items: [V4ItemBarra]
    @Binding var seleccion: String
    /// Teléfono acostado: tarjeta más angosta y sin iniciales.
    let acostado: Bool
    /// Alto disponible; si los destinos no caben (letra grande) el riel se desliza.
    let alto: CGFloat

    private static let perfil = "perfil"

    var body: some View {
        let c: V4Colores = piel.v4
        let anchoTarjeta: CGFloat = V4RielMedidas.ancho(acostado: acostado)
        let compacto: Bool = V4RielMedidas.compacto(acostado: acostado, alto: alto, secciones: items.count)
        let forma = RoundedRectangle(cornerRadius: V4RielMedidas.radio(acostado: acostado), style: .continuous)
        ScrollView(.vertical, showsIndicators: false) {
            VStack(spacing: compacto ? V4Espacio.s1 : V4Espacio.s2) {
                if !compacto {
                    LogoMarca(lado: acostado ? 40 : 56)
                        .shadow(color: Color.black.opacity(0.18), radius: 6, x: 0, y: 4)
                        .padding(.top, V4Espacio.s2)
                        .padding(.bottom, V4Espacio.s3)
                        .accessibilityHidden(true)
                }
                ForEach(items) { (item: V4ItemBarra) in
                    boton(item, c)
                }
                Spacer(minLength: compacto ? 0 : V4Espacio.s4)
                if !acostado, items.contains(where: { (i: V4ItemBarra) -> Bool in i.id == Self.perfil }) {
                    avatar(c)
                }
            }
            .padding(.vertical, compacto ? V4Espacio.s2 : V4Espacio.s4)
            .frame(width: anchoTarjeta)
            .frame(minHeight: alto)
        }
        .scrollBounceBehavior(.basedOnSize)
        .clipShape(forma)
        .frame(width: anchoTarjeta)
        .background {
            forma
                .fill(c.card)
                .overlay(forma.strokeBorder(c.line, lineWidth: 1))
                .v4Sombra(2, radio: V4RielMedidas.radio(acostado: acostado), c)
        }
        .letraAcotada()
    }

    private func boton(_ item: V4ItemBarra, _ c: V4Colores) -> some View {
        let activa: Bool = seleccion == item.id
        let lado: CGFloat = V4RielMedidas.alturaDeItem(acostado: acostado)
        let forma = RoundedRectangle(cornerRadius: lado * 0.3, style: .continuous)
        let fondo: AnyShapeStyle = item.modulo.map { (m: String) -> AnyShapeStyle in AnyShapeStyle(V4Degradado.de(m)) } ?? AnyShapeStyle(c.ink)
        let letra: Color = item.modulo == nil ? c.onInk : Color.white
        return Button {
            guard !activa else { return }
            Haptica.toque(.light)
            withAnimation(V4Mov.resorte) { seleccion = item.id }
        } label: {
            VStack(spacing: 2) {
                V4Glifo(item.glifo, activa ? .relleno : .regular, tam: acostado ? 22 : 26)
                Text(item.titulo)
                    .font(V4Rol.pestana.font)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .foregroundStyle(activa ? letra : c.tx3)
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
        .accessibilityValue(item.valorAccesible)
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }

    /// Un atajo a Perfil (el destino ya está arriba, así que VoiceOver lo salta).
    private func avatar(_ c: V4Colores) -> some View {
        let iniciales: String = inicialesDe(nombre: sesion.usuario?.nombreCompleto, correo: sesion.usuario?.email)
        let enPerfil: Bool = seleccion == Self.perfil
        return Button {
            guard !enPerfil else { return }
            Haptica.toque(.light)
            withAnimation(V4Mov.resorte) { seleccion = Self.perfil }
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

struct V4MarcoEquipo<Contenido: View>: View {
    @Environment(\.piel) private var piel
    let destinos: [V4DestinoEquipo]
    @Binding var seleccion: String
    /// La pantalla abierta trae su propio pie fijo sobre la barra: la barra no lo desvanece.
    var pieFijo: Bool = false
    @ViewBuilder var contenido: () -> Contenido
    /// Hasta que se mide, se supone un teléfono de pie: el primer cuadro nunca queda vacío.
    @State private var ventana = CGSize(width: 390, height: 844)

    private var conRiel: Bool {
        MedidasEquipo.usaRiel(ancho: ventana.width, alto: ventana.height)
    }

    var body: some View {
        let items: [V4ItemBarra] = destinos.map { (d: V4DestinoEquipo) -> V4ItemBarra in d.itemBarra }
        HStack(spacing: 0) {
            if conRiel {
                let acostado: Bool = V4RielMedidas.esTelefonoAcostado(alto: ventana.height)
                V4RielEquipo(
                    items: items, seleccion: $seleccion, acostado: acostado,
                    alto: ventana.height
                        - V4RielMedidas.margenSuperior(acostado: acostado) - V4RielMedidas.margenInferior(acostado: acostado)
                )
                .padding(.horizontal, V4RielMedidas.aire)
                .padding(.top, V4RielMedidas.margenSuperior(acostado: acostado))
                .padding(.bottom, V4RielMedidas.margenInferior(acostado: acostado))
                .frame(maxHeight: .infinity)
                .ignoresSafeArea(.keyboard)
            }
            ContenidoConBarraInferior(conRiel: conRiel) {
                V4BarraInferior(items: items, seleccion: $seleccion, fondo: piel.fondo, desvanecer: !pieFijo)
            } contenido: {
                contenido()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(piel.fondo.ignoresSafeArea())
        .background(
            GeometryReader { (geo: GeometryProxy) in
                Color.clear.preference(key: V4VentanaEquipoClave.self, value: geo.size)
            }
            .ignoresSafeArea(.keyboard)
        )
        .onPreferenceChange(V4VentanaEquipoClave.self) { (nueva: CGSize) in
            if nueva.width > 0 && nueva != ventana { ventana = nueva }
        }
    }
}
