import SwiftUI

// Piezas de pantalla del Admin que nacen de la ronda 3 del capataz:
//  - `AdminLineaDeDatos`: datos separados por «·» que saltan de renglón SIN dejar el punto colgado (ADM-R3-03),
//  - `AdminPestanasEventoBarra`: las pestañas del detalle del evento, legibles con letra grande (ADM-R3-01).

// MARK: Línea de datos

/// Una línea de datos («sáb 14 dic · 20:00 · en 3 días»). Se prueba cada forma de acomodar las piezas, de la que menos
/// renglones usa a la que más, y se queda la primera que cabe: el «·» solo existe ENTRE dos piezas de un mismo
/// renglón, así que nunca queda colgado al final de un renglón ni abre el siguiente. La última forma, una pieza por
/// renglón, es la única que puede partir una pieza larga por sus espacios («Ciudad de México»).
struct AdminLineaDeDatos: View {
    @Environment(\.piel) private var piel
    let piezas: [String]
    let fuente: Font
    /// `nil` = el gris suave de la piel.
    var color: Color? = nil

    private var colorTexto: Color { color ?? piel.tintaSuave }

    private func renglon(_ texto: String, parteable: Bool) -> some View {
        Text(texto)
            .font(fuente)
            .foregroundStyle(colorTexto)
            .multilineTextAlignment(.leading)
            .lineLimit(parteable ? nil : 1)
            .tnum()
    }

    private func forma(_ renglones: [String], parteable: Bool) -> some View {
        VStack(alignment: .leading, spacing: Esp.mini / 2) {
            ForEach(Array(renglones.enumerated()), id: \.offset) { _, texto in
                renglon(texto, parteable: parteable)
            }
        }
    }

    @ViewBuilder private var contenido: some View {
        let formas: [[String]] = AdminLineaDeDatosLogica.candidatos(piezas)
        if formas.isEmpty {
            EmptyView()
        } else if formas.count == 1 {
            forma(formas[0], parteable: true)
        } else if formas.count == 2 {
            ViewThatFits(in: .horizontal) {
                forma(formas[0], parteable: false)
                forma(formas[1], parteable: true)
            }
        } else if formas.count == 3 {
            ViewThatFits(in: .horizontal) {
                forma(formas[0], parteable: false)
                forma(formas[1], parteable: false)
                forma(formas[2], parteable: true)
            }
        } else {
            ViewThatFits(in: .horizontal) {
                forma(formas[0], parteable: false)
                forma(formas[1], parteable: false)
                forma(formas[2], parteable: false)
                forma(formas[3], parteable: true)
            }
        }
    }

    var body: some View {
        contenido
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(AdminLineaDeDatosLogica.limpiar(piezas).joined(separator: ", "))
    }
}

// MARK: Pestañas del detalle del evento

/// Resumen, Zonas, Días y Dinero. Con la letra normal las cuatro van a la vista, repartidas en partes iguales; con
/// letra grande (o poco ancho) la fila se desplaza de lado. El texto de cada píldora es RÍGIDO (nunca «Resum…»): si el
/// reparto parejo no alcanza, la píldora más larga toma lo que necesita y, si ni así caben, la fila se desplaza con la
/// pestaña activa al centro. La fila que se desplaza deja aire arriba y abajo (el filo de la activa ya no se recorta) y
/// se desvanece en los dos bordes para que se note que hay más pestañas (ADM-R3-01 y ADM-R4-02).
struct AdminPestanasEventoBarra: View {
    @Environment(\.piel) private var piel
    let pestanas: [AdminSeccionEvento]
    let activa: AdminSeccionEvento
    /// Margen de la izquierda: el de toda la pantalla.
    var margenInicial: CGFloat = Esp.margen
    /// Margen de la derecha: 0 si al lado va el botón de cerrar; el de la pantalla si la barra llega al borde.
    var margenFinal: CGFloat = 0
    let alElegir: (AdminSeccionEvento) -> Void

    /// Ancho del desvanecido de cada borde de la fila que se desplaza (cabe dentro del margen de 16).
    private let anchoDelDesvanecido: CGFloat = Esp.m - 2
    /// Aire arriba y abajo para que el filo de 2 pt de la píldora activa no se recorte.
    private let aireVertical: CGFloat = 2

    private func pildora(_ pestana: AdminSeccionEvento, repartida: Bool) -> some View {
        let elegida: Bool = pestana == activa
        return Button {
            alElegir(pestana)
        } label: {
            Text(pestana.titulo)
                .font(Tipografia.texto(14, elegida ? .bold : .medium))
                .foregroundStyle(elegida ? piel.seleccionTexto : piel.tinta)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .padding(.horizontal, repartida ? Esp.s : Esp.m)
                .frame(maxWidth: repartida ? CGFloat.infinity : nil, minHeight: Alto.toque)
                .background(elegida ? piel.seleccionRelleno : piel.superficie, in: Capsule())
                .overlay(
                    Capsule().stroke(elegida ? piel.seleccionRelleno : piel.borde, lineWidth: elegida ? 2 : 1)
                )
                .contentShape(Capsule())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityIdentifier("admin-seccion-" + pestana.rawValue)
        .accessibilityAddTraits(elegida ? AccessibilityTraits.isSelected : AccessibilityTraits())
    }

    private var repartidas: some View {
        HStack(spacing: 6) {
            ForEach(pestanas) { (pestana: AdminSeccionEvento) in
                pildora(pestana, repartida: true)
            }
        }
        .padding(.leading, margenInicial)
        .padding(.trailing, margenFinal)
        .padding(.vertical, aireVertical)
    }

    /// Opaco en el centro y transparente en los últimos puntos de cada borde.
    private var desvanecidoDeBordes: some View {
        HStack(spacing: 0) {
            LinearGradient(
                colors: [Color.black.opacity(0), Color.black], startPoint: .leading, endPoint: .trailing)
                .frame(width: anchoDelDesvanecido)
            Rectangle().fill(Color.black)
            LinearGradient(
                colors: [Color.black, Color.black.opacity(0)], startPoint: .leading, endPoint: .trailing)
                .frame(width: anchoDelDesvanecido)
        }
    }

    private var desplazables: some View {
        ScrollViewReader { (lector: ScrollViewProxy) in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: Esp.s) {
                    ForEach(pestanas) { (pestana: AdminSeccionEvento) in
                        pildora(pestana, repartida: false)
                            .fixedSize(horizontal: true, vertical: false)
                            .id(pestana.rawValue)
                    }
                }
                .padding(.leading, margenInicial)
                .padding(.trailing, max(margenFinal, Esp.s))
                .padding(.vertical, aireVertical)
            }
            .mask { desvanecidoDeBordes }
            .onAppear { lector.scrollTo(activa.rawValue, anchor: .center) }
            .onChange(of: activa) { _, nueva in
                withAnimation { lector.scrollTo(nueva.rawValue, anchor: .center) }
            }
        }
    }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            repartidas
            desplazables
        }
    }
}

// MARK: Nota de «sin referencia»

/// «Sin dato de ayer a esta hora», dicho una sola vez debajo de la rejilla de indicadores (ADM-R3-05).
struct AdminNotaSinReferencia: View {
    @Environment(\.piel) private var piel
    let texto: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Esp.mini) {
            Image(systemName: "minus")
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(piel.tintaSuave)
                .accessibilityHidden(true)
            Text(texto)
                .font(Tipografia.texto(12, .semibold))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }
}
