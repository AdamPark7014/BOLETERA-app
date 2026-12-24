import SwiftUI

// MARK: Elige tu fecha

/// Un evento con varias fechas (el mismo cartel en otros días o recintos): tarjetas que se deslizan de lado. La que se está viendo va
/// con contorno del color del evento y no se toca; las demás abren su propia ficha, con su recinto y sus precios.
struct V4EventoFechas: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    let evento: EventoCatalogo
    let alElegir: (String) -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            HStack(alignment: .firstTextBaseline) {
                Text("Elige tu fecha")
                    .v4(.seccion)
                    .foregroundStyle(c.tx)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: V4Espacio.s3)
                Text("\(evento.fechas.count) fechas")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx3)
            }
            ScrollViewReader { (lector: ScrollViewProxy) in
                ScrollView(.horizontal) {
                    HStack(alignment: .top, spacing: V4Espacio.s2) {
                        ForEach(evento.fechas) { (f: FechaEvento) in
                            tarjeta(f, actual: f.id == evento.id, c)
                                .id(f.id)
                        }
                    }
                    // El contorno de 2 pt de la fecha actual no se corta en las orillas.
                    // El contorno de 2 pt de la fecha actual no se corta, y la fila corre hasta la orilla de la pantalla.
                    .padding(.vertical, 2)
                    .padding(.horizontal, V4Espacio.margen)
                }
                .scrollIndicators(.hidden)
                .padding(.horizontal, -V4Espacio.margen)
                // Entrando por la tercera fecha, esa queda a la vista.
                .onAppear { lector.scrollTo(evento.id, anchor: .center) }
            }
        }
    }

    private func tarjeta(_ f: FechaEvento, actual: Bool, _ c: V4Colores) -> some View {
        Button {
            guard !actual else { return }
            Haptica.toque(.light)
            alElegir(f.slug)
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(FechasDelEvento.cuando(f))
                    .font(Font.custom(V4Fuente.anchoSemibold, size: 16, relativeTo: .headline))
                    .foregroundStyle(f.soldOut ? c.tx3 : c.tx)
                    .monospacedDigit()
                    .lineLimit(2)
                let lugar: String = FechasDelEvento.donde(f)
                if !lugar.isEmpty {
                    Text(lugar)
                        .font(Font.custom(V4Fuente.regular, size: 14, relativeTo: .subheadline))
                        .foregroundStyle(c.tx2)
                        .lineLimit(2)
                }
                if let nota = FechasDelEvento.nota(f) {
                    Text(nota)
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(f.soldOut ? c.tx3 : tinte.evInk)
                        .padding(.top, 2)
                }
            }
            .multilineTextAlignment(.leading)
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, V4Espacio.s3)
            .frame(minWidth: 168, maxWidth: 240, minHeight: V4Espacio.toque, alignment: .topLeading)
            .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(actual ? tinte.evSoft : c.card))
            .overlay(
                RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
                    .strokeBorder(actual ? tinte.ev : c.line, lineWidth: actual ? 2 : 1)
            )
            .contentShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
        }
        .buttonStyle(V4PresionSuave())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(FechasDelEvento.etiquetaAccesible(f, actual: actual))
        .accessibilityAddTraits(actual ? .isSelected : .isButton)
        .accessibilityHint(actual ? "" : "Abre esta fecha")
    }
}

/// Al presionar, la tarjeta se hunde un poco: en el teléfono se nota que se tocó.
private struct V4PresionSuave: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.9 : 1)
            .animation(.easeOut(duration: V4Mov.t1), value: configuration.isPressed)
    }
}
