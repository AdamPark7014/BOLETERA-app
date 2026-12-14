import SwiftUI

/// «Busca por categoría» como rejilla de mosaicos con el ícono de color de cada categoría (COMP-09): antes eran chips en
/// una fila que se deslizaba de lado y dejaba la mitad de las categorías fuera de la pantalla. Dos columnas en teléfono
/// vertical, tres desde 600 pt y cuatro desde 900; con letra grande, una columna para que el nombre no se parta.
struct BuscarCategoriasRejilla: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    @Environment(\.medidasComprador) private var medidas

    let categorias: [String]
    @Binding var seleccion: String?

    private var columnas: Int {
        Adaptable.esLetraGrande(tamano) ? 1 : CompradorMedidas.columnasDeCategorias(panel: medidas.ancho)
    }

    var body: some View {
        LazyVGrid(
            columns: Array(repeating: GridItem(.flexible(), spacing: Esp.s, alignment: .top), count: columnas),
            alignment: .leading,
            spacing: Esp.s
        ) {
            ForEach(categorias, id: \.self) { (clave: String) in
                mosaico(clave)
            }
        }
    }

    private func mosaico(_ clave: String) -> some View {
        let activo: Bool = seleccion == clave
        let nombre: String = CategoriaEvento.nombre(clave)
        return Button {
            seleccion = clave
        } label: {
            HStack(spacing: Esp.s + Esp.mini) {
                IconoCuadro(sistema: CategoriaEvento.icono(clave), color: CarteleraEstilo.color(clave), lado: 36)
                Text(nombre)
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                    .lineLimit(Adaptable.esLetraGrande(tamano) ? nil : 2)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, Esp.s + Esp.mini)
            .padding(.vertical, Esp.s)
            .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Radio.boton, style: .continuous)
                    .stroke(activo ? piel.acento : piel.borde, lineWidth: activo ? 2 : 1)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(nombre)
        .accessibilityAddTraits(activo ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }
}
