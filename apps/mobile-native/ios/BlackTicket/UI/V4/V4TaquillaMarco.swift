import SwiftUI

// El marco v4 de los equipos (Puerta, Taquilla y Promotor): el contenido arriba y la barra inferior flotante del sistema v4 en su propio
// renglón; con 600 pt de ancho o el teléfono acostado, el riel de siempre a la izquierda con los mismos destinos. Hace lo mismo que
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

    var itemBarra: V4ItemBarra {
        V4ItemBarra(id: id, titulo: titulo, glifo: glifo, insignia: insignia, punto: punto, valorAccesible: valorAccesible)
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

/// El riel lateral de un equipo (teléfono acostado y tableta): los mismos destinos y la misma selección que la barra de abajo, en
/// columna. Sin fondo propio: pinta sobre el fondo de la pantalla, así el espacio que deja el borde del teléfono (la isla) no se ve
/// como un hueco de otro color. Una línea fina lo separa del contenido.
struct V4RielEquipo: View {
    @Environment(\.piel) private var piel
    @Namespace private var espacio
    let items: [V4ItemBarra]
    @Binding var seleccion: String

    /// Ancho del riel: lo justo para «Escanear» a 12 pt con margen a los lados.
    private static let ancho: CGFloat = 88

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: V4Espacio.s2) {
            ForEach(items) { (item: V4ItemBarra) in
                boton(item, c)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, V4Espacio.s2)
        .padding(.top, V4Espacio.s4)
        .frame(width: Self.ancho)
        .frame(maxHeight: .infinity)
        .overlay(alignment: .trailing) {
            Rectangle().fill(c.line).frame(width: 1).ignoresSafeArea(edges: .vertical)
        }
        .letraAcotada()
    }

    private func boton(_ item: V4ItemBarra, _ c: V4Colores) -> some View {
        let activa: Bool = seleccion == item.id
        let color: Color = activa ? c.onInk : c.tx3
        return Button {
            guard !activa else { return }
            Haptica.toque(.light)
            withAnimation(V4Mov.resorte) { seleccion = item.id }
        } label: {
            VStack(spacing: 2) {
                V4Glifo(item.glifo, activa ? .relleno : .regular, tam: 24)
                Text(item.titulo)
                    .font(V4Rol.pestana.font)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .foregroundStyle(color)
            .frame(maxWidth: .infinity, minHeight: 64)
            .background {
                if activa {
                    RoundedRectangle(cornerRadius: 22, style: .continuous)
                        .fill(c.ink)
                        .matchedGeometryEffect(id: "activa", in: espacio)
                }
            }
            .contentShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(item.titulo)
        .accessibilityValue(item.valorAccesible)
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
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
                // El riel con el MISMO lenguaje de la barra de abajo (selección champaña, íconos en un solo tono): el de antes pintaba
                // cada módulo de un color y la selección en azul, y dejaba un hueco vacío a la izquierda.
                V4RielEquipo(items: items, seleccion: $seleccion)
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
