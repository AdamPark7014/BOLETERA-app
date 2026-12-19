import SwiftUI

/// Lo que va arriba en Ventas y Entradas: qué evento estás viendo y cómo cambiarlo.
/// Con varios eventos dice «1 de 3 eventos» y es botón; con uno solo dice «Tu evento» y no hace nada.
struct PromotorSelectorEvento: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let evento: PromotorEvento
    /// «1 de 3 eventos»; `nil` con un solo evento.
    var posicion: String? = nil
    /// Con el teléfono acostado el título de la pantalla («VENTAS») va aquí, en el mismo renglón, y no encima (PR-11).
    var titulo: String? = nil
    /// Ancho de la columna centrada (el mismo del título y del contenido de la pantalla que lo muestra).
    var columnaMax: CGFloat = PromotorMedidas.anchoMaximo
    let puedeCambiar: Bool
    let accion: () -> Void

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoLetra) }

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
        }
        // El fondo Y la línea de abajo llegan a las áreas seguras de los lados: con el teléfono acostado no queda una costura
        // (PR3-03). Antes la línea era un hijo de la pila, se quedaba dentro del área segura y terminaba antes que la franja.
        .background {
            ZStack(alignment: .bottom) {
                piel.superficie
                Rectangle()
                    .fill(piel.borde)
                    .frame(height: 1)
            }
            .ignoresSafeArea(edges: .horizontal)
            .accessibilityHidden(true)
        }
    }

    private var contenido: some View {
        Group {
            if letraGrande {
                // Letra grande: los textos ocupan todo el ancho y la etiqueta de estado baja con la flecha (PR-04).
                VStack(alignment: .leading, spacing: Esp.s) {
                    textos
                    HStack(spacing: 12) {
                        etiquetaEstado
                        Spacer(minLength: 0)
                        flecha
                    }
                    // La pista no se pierde con letra grande: va apilada, en su propio renglón (PR3-05).
                    if let pista = PromotorEncabezadoTexto.pistaApilada(puedeCambiar: puedeCambiar, letraGrande: letraGrande) {
                        Text(pista)
                            .font(Tipo.secundario)
                            .foregroundStyle(piel.tintaSuave)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            } else {
                HStack(spacing: 12) {
                    if let titulo {
                        Text(titulo.uppercased())
                            .font(Tipografia.titulo(24))
                            .foregroundStyle(piel.tinta)
                            .lineLimit(1)
                            .fixedSize()
                            .accessibilityAddTraits(.isHeader)
                    }
                    textos
                    etiquetaEstado
                    flecha
                }
            }
        }
        .padding(.horizontal, 16)
        // Con el título en el mismo renglón (teléfono acostado) el texto ya no queda a 13 pt del borde de arriba (PR3-03).
        .padding(.vertical, titulo == nil ? 10 : 12)
        .frame(minHeight: titulo == nil ? 64 : 60)
        .contentShape(Rectangle())
        // Centrado con el resto del contenido; el fondo y el separador siguen de lado a lado.
        .columnaCentrada(maximo: columnaMax, alineacion: .center)
    }

    private var textos: some View {
        // PR4-03: con letra grande el selector pegado arriba se queda con lo que identifica al evento (ver `PromotorSelectorLineas`).
        let limites: PromotorSelectorLineas.Limites = PromotorSelectorLineas.limites(letraGrande: letraGrande)
        return VStack(alignment: .leading, spacing: 3) {
            Text(encabezado)
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(limites.encabezado)
            Text(evento.titulo)
                .font(Tipografia.texto(18, .bold))
                .foregroundStyle(piel.tinta)
                .lineLimit(limites.titulo)
            // La fecha y el lugar van en renglones propios: el lugar no se pierde al cortar la fecha.
            Text(cuando)
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(limites.fecha)
            if !lugar.isEmpty && limites.lugar > 0 {
                Text(lugar)
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(limites.lugar)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var etiquetaEstado: some View {
        AdminEtiquetita(texto: evento.etiquetaEstado, color: colorDelEstado)
    }

    @ViewBuilder
    private var flecha: some View {
        if puedeCambiar {
            Image(systemName: "chevron.up.chevron.down")
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(piel.acento)
                .accessibilityHidden(true)
        }
    }

    private var encabezado: String {
        PromotorEncabezadoTexto.texto(posicion: posicion, puedeCambiar: puedeCambiar, letraGrande: letraGrande)
    }

    /// «sáb 12 dic, 9:00 p. m. · mañana», con los puntos pegados a sus palabras.
    private var cuando: String {
        PromotorTextoLinea.pegarSeparadores(PromotorSelectorTexto.cuando(evento, ahora: Date()))
    }

    private var lugar: String { evento.lugar }

    private var colorDelEstado: Color {
        switch evento.estado.uppercased() {
        case "LIVE": return piel.exito
        case "SCHEDULED": return piel.acento
        case "CANCELLED": return piel.peligroTexto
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
                        .lineLimit(2)
                    Text(detalleDe(evento))
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(3)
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
        return PromotorTextoLinea.pegarSeparadores(partes.joined(separator: " · "))
    }
}
