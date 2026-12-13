import SwiftUI

/// Lo que va arriba en Ventas y Entradas: qué evento estás viendo y cómo cambiarlo.
/// Con varios eventos dice «1 de 3 eventos» y es botón; con uno solo dice «Tu evento» y no hace nada.
struct PromotorSelectorEvento: View {
    @Environment(\.piel) private var piel

    let evento: PromotorEvento
    /// «1 de 3 eventos»; `nil` con un solo evento.
    var posicion: String? = nil
    let puedeCambiar: Bool
    let accion: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            if puedeCambiar {
                Button(action: accion) {
                    contenido
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityLabel("Evento: \(evento.titulo). \(posicion ?? ""). Toca para cambiar de evento.")
            } else {
                contenido
                    .accessibilityElement(children: .combine)
            }
            PromotorSeparador()
        }
        .background(piel.superficie)
    }

    private var contenido: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(encabezado)
                    .font(Tipografia.texto(12))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(1)
                Text(evento.titulo)
                    .font(Tipografia.texto(18, .bold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(2)
                Text(detalle)
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            AdminEtiquetita(texto: evento.etiquetaEstado, color: colorDelEstado)
            if puedeCambiar {
                Image(systemName: "chevron.up.chevron.down")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(piel.acento)
                    .accessibilityHidden(true)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .frame(minHeight: 64)
        .contentShape(Rectangle())
        // Centrado con el resto del contenido (720 pt); el fondo y el separador siguen de lado a lado.
        .columnaCentrada(maximo: MedidasEquipo.promotorMax, alineacion: .center)
    }

    private var encabezado: String {
        guard puedeCambiar else { return "Tu evento" }
        if let posicion { return "\(posicion) · toca para cambiar" }
        return "Evento · toca para cambiar"
    }

    /// «sáb 12 dic, 9:00 p. m. · mañana», y la sede si la hay.
    private var detalle: String {
        let cuando = PromotorSelectorTexto.cuando(evento, ahora: Date())
        let lugar = evento.lugar
        return lugar.isEmpty ? cuando : "\(cuando) · \(lugar)"
    }

    private var colorDelEstado: Color {
        switch evento.estado.uppercased() {
        case "LIVE": return piel.exito
        case "SCHEDULED": return piel.acento
        case "CANCELLED": return piel.peligro
        case "RESCHEDULED": return piel.aviso
        default: return piel.tintaSuave
        }
    }
}

/// Hoja inferior para cambiar de evento: próximos arriba, pasados abajo. Un toque elige y cierra.
struct PromotorHojaEventos: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let lista: [PromotorEvento]
    let actualId: String
    let alElegir: (String) -> Void

    var body: some View {
        let grupos = PromotorSeleccion.separar(lista, ahora: Date())
        NavigationStack {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    seccion("Próximos", grupos.proximos)
                    seccion("Pasados", grupos.pasados)
                }
                .padding(.bottom, 24)
            }
            .background(piel.fondo.ignoresSafeArea())
            .navigationTitle("Elige un evento")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cerrar") { cerrar() }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    @ViewBuilder
    private func seccion(_ titulo: String, _ eventos: [PromotorEvento]) -> some View {
        if !eventos.isEmpty {
            Text(titulo.uppercased())
                .font(Tipografia.texto(12, .bold))
                .foregroundStyle(piel.tintaSuave)
                .padding(.horizontal, 20)
                .padding(.top, 16)
                .padding(.bottom, 6)
                .accessibilityAddTraits(.isHeader)
            ForEach(eventos) { evento in
                fila(evento)
                PromotorSeparador()
                    .padding(.horizontal, 20)
            }
        }
    }

    private func fila(_ evento: PromotorEvento) -> some View {
        let activo = evento.id == actualId
        return Button {
            alElegir(evento.id)
        } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(evento.titulo)
                        .font(Tipografia.texto(16, .semibold))
                        .foregroundStyle(piel.tinta)
                        .lineLimit(1)
                    Text(detalleDe(evento))
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if activo {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 22))
                        .foregroundStyle(piel.acento)
                        .accessibilityHidden(true)
                }
            }
            .padding(.horizontal, 20)
            .frame(minHeight: 64)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("\(evento.titulo). \(detalleDe(evento))")
        .accessibilityAddTraits(activo ? .isSelected : [])
    }

    private func detalleDe(_ evento: PromotorEvento) -> String {
        let partes = [
            PromotorSelectorTexto.cuando(evento, ahora: Date()),
            "\(Formato.pctTexto(evento.porcentajeVendido)) vendido",
        ]
        return partes.joined(separator: " · ")
    }
}
