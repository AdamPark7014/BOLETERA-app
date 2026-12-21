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

struct V4MarcoEquipo<Contenido: View>: View {
    @Environment(\.piel) private var piel
    let destinos: [V4DestinoEquipo]
    @Binding var seleccion: String
    @ViewBuilder var contenido: () -> Contenido
    /// Hasta que se mide, se supone un teléfono de pie: el primer cuadro nunca queda vacío.
    @State private var ventana = CGSize(width: 390, height: 844)

    private var conRiel: Bool {
        MedidasEquipo.usaRiel(ancho: ventana.width, alto: ventana.height)
    }

    var body: some View {
        let items: [V4ItemBarra] = destinos.map { (d: V4DestinoEquipo) -> V4ItemBarra in d.itemBarra }
        let rielItems: [ItemPestana] = destinos.map { (d: V4DestinoEquipo) -> ItemPestana in d.itemRiel }
        HStack(spacing: 0) {
            if conRiel {
                AdminRielNavegacion(items: rielItems, seleccion: $seleccion)
            }
            ContenidoConBarraInferior(conRiel: conRiel) {
                V4BarraInferior(items: items, seleccion: $seleccion, fondo: piel.fondo)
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
