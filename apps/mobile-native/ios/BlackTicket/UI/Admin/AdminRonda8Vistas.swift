import SwiftUI

// Piezas nuevas del Admin de la ronda 8. Las reglas viven en `Data/AdminRonda8.swift`; aquí solo se dibujan.

// MARK: Búsqueda de Órdenes (ADM-R3-09)

/// El campo de búsqueda de Órdenes, fijo debajo del título (no se desplaza con la lista). Lleva UNA sola «x» (borrar), que
/// solo aparece si hay texto: la búsqueda del sistema dibujaba además su botón de cancelar y en un teléfono acostado el
/// teclado la tapaba. El marcador va con el contraste que pide la piel (`marcadorCampo`).
struct AdminCampoBusqueda: View {
    @Environment(\.piel) private var piel
    @Binding var texto: String
    var enfocado: FocusState<Bool>.Binding
    let marcador: String

    var body: some View {
        HStack(spacing: Esp.s) {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(piel.tintaSuave)
                .accessibilityHidden(true)
            TextField(
                "",
                text: $texto,
                prompt: Text(marcador).foregroundStyle(piel.marcadorCampo)
            )
            .font(Tipografia.texto(16))
            .foregroundStyle(piel.tinta)
            .focused(enfocado)
            .submitLabel(.search)
            // «Buscar» en el teclado lo baja (como hacía la búsqueda del sistema): la lista ya se actualiza al escribir.
            .onSubmit { enfocado.wrappedValue = false }
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .accessibilityLabel("Buscar órdenes")
            .accessibilityIdentifier("admin-ordenes-busqueda")
            if AdminBusquedaR8.muestraBorrar(texto: texto) {
                Button {
                    texto = ""
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .font(.system(size: 18))
                        .foregroundStyle(piel.tintaSuave)
                        .frame(width: Alto.toque, height: Alto.toque)
                        .contentShape(Rectangle())
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityLabel("Borrar búsqueda")
                .accessibilityIdentifier("admin-ordenes-busqueda-borrar")
            }
        }
        .padding(.leading, 14)
        .padding(.trailing, AdminBusquedaR8.muestraBorrar(texto: texto) ? 2 : 14)
        .frame(minHeight: Alto.toque)
        .background(piel.superficie, in: Capsule())
        .overlay(Capsule().stroke(piel.borde, lineWidth: 1))
    }
}

// MARK: Chips que se acomodan en varios renglones (ADM-R6-05, ADM-R4-07)

/// Acomoda sus hijos de izquierda a derecha y salta de renglón cuando ya no caben: con letra grande o en tableta los chips
/// de estado se ven completos, ninguno queda partido a la mitad por el borde de la pantalla.
struct AdminFlujoChips: Layout {
    var espacio: CGFloat = Esp.s

    /// El tamaño de un hijo: el suyo; si es más ancho que el renglón, el que le quepa.
    private func tamano(_ sub: LayoutSubview, ancho: CGFloat) -> CGSize {
        let ideal: CGSize = sub.sizeThatFits(ProposedViewSize.unspecified)
        if ancho.isFinite, ideal.width > ancho {
            return sub.sizeThatFits(ProposedViewSize(width: ancho, height: nil))
        }
        return ideal
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let ancho: CGFloat = proposal.width ?? CGFloat.infinity
        var x: CGFloat = 0
        var y: CGFloat = 0
        var altoFila: CGFloat = 0
        var anchoMaximo: CGFloat = 0
        for sub in subviews {
            let medida: CGSize = tamano(sub, ancho: ancho)
            if x > 0, x + medida.width > ancho {
                x = 0
                y += altoFila + espacio
                altoFila = 0
            }
            x += medida.width + espacio
            altoFila = max(altoFila, medida.height)
            anchoMaximo = max(anchoMaximo, x - espacio)
        }
        return CGSize(width: ancho.isFinite ? min(anchoMaximo, ancho) : anchoMaximo, height: y + altoFila)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x: CGFloat = bounds.minX
        var y: CGFloat = bounds.minY
        var altoFila: CGFloat = 0
        for sub in subviews {
            let medida: CGSize = tamano(sub, ancho: bounds.width)
            if x > bounds.minX, x + medida.width > bounds.maxX {
                x = bounds.minX
                y += altoFila + espacio
                altoFila = 0
            }
            sub.place(at: CGPoint(x: x, y: y), anchor: .topLeading, proposal: ProposedViewSize(medida))
            x += medida.width + espacio
            altoFila = max(altoFila, medida.height)
        }
    }
}

/// Opaco en el centro y transparente en los últimos puntos de cada borde: la fila que se desliza deja ver que hay más.
struct AdminDesvanecidoDeBordes: View {
    var body: some View {
        HStack(spacing: 0) {
            LinearGradient(
                colors: [Color.black.opacity(0), Color.black], startPoint: .leading, endPoint: .trailing)
                .frame(width: AdminChipsR8.anchoDelDegradado)
            Rectangle().fill(Color.black)
            LinearGradient(
                colors: [Color.black, Color.black.opacity(0)], startPoint: .leading, endPoint: .trailing)
                .frame(width: AdminChipsR8.anchoDelDegradadoFinal)
        }
    }
}

/// La cara de un botón con menú que se ve como un chip (ADM-R4-07): texto, flecha y el filo de los controles. Con
/// `activo` (hay un filtro puesto) lleva el relleno de selección, igual que un chip elegido.
struct AdminEtiquetaDeMenu: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var activo = false

    var body: some View {
        HStack(spacing: 6) {
            Text(titulo)
                .font(Tipografia.texto(14, activo ? .bold : .medium))
                .lineLimit(2)
                .multilineTextAlignment(.leading)
            Image(systemName: "chevron.down")
                .font(Tipografia.texto(12, .bold))
                .accessibilityHidden(true)
        }
        .foregroundStyle(activo ? piel.seleccionTexto : piel.tinta)
        .padding(.horizontal, 14)
        .padding(.vertical, Esp.mini)
        .frame(minHeight: 44)
        .background(activo ? piel.seleccionRelleno : piel.superficie, in: Capsule())
        .overlay(Capsule().stroke(activo ? piel.seleccionRelleno : piel.borde, lineWidth: activo ? 2 : 1))
        .contentShape(Capsule())
    }
}

// MARK: Orden sin elegir (dos paneles)

/// El panel de la derecha cuando todavía no hay una orden elegida (o la lista quedó vacía).
struct AdminOrdenSinElegir: View {
    @Environment(\.piel) private var piel

    var body: some View {
        EstadoVacioView(
            icono: "doc.text",
            titulo: "Elige una orden",
            detalle: "Toca una de la lista para ver quién compró, qué boletos son y cómo se pagó.",
            color: ColorModulo.azul)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(piel.fondo.ignoresSafeArea())
    }
}
