import SwiftUI

// El selector de evento de arriba de Ventas y Entradas ahora es `V4PromotorSelector` (UI/V4/V4PromotorComponentes.swift): con varios
// eventos dice «1 de 3 eventos» en su etiqueta de VoiceOver y es botón; con uno solo no hace nada. Aquí queda la hoja para cambiar de evento.

/// Hoja inferior para cambiar de evento: próximos arriba, pasados abajo. Un toque elige y cierra.
struct PromotorHojaEventos: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let lista: [PromotorEvento]
    let actualId: String
    let alElegir: (String) -> Void

    var body: some View {
        let grupos = PromotorSeleccion.separar(lista, ahora: Date())
        // La hoja mide lo que mide su lista (no media pantalla con un hueco debajo) y se puede subir a pantalla completa; en un
        // iPhone acostado la lista es una columna de lectura centrada, no de borde a borde.
        let secciones: Int = (grupos.proximos.isEmpty ? 0 : 1) + (grupos.pasados.isEmpty ? 0 : 1)
        let alto: CGFloat = PromotorHojaMedidas.altoAjustado(
            secciones: secciones, filas: lista.count, escala: Adaptable.escalaDeLetra(tamanoLetra))
        NavigationStack {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    seccion("Próximos", grupos.proximos)
                    seccion("Pasados", grupos.pasados)
                }
                .padding(.bottom, V4Espacio.s6)
                .columnaCentrada(maximo: PromotorHojaMedidas.anchoMaximo)
            }
            .v4Fondo()
            .navigationTitle("Elige un evento")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cerrar") { cerrar() }
                }
            }
        }
        .presentationDetents([.height(alto), .large])
        .presentationDragIndicator(.visible)
    }

    @ViewBuilder
    private func seccion(_ titulo: String, _ eventos: [PromotorEvento]) -> some View {
        if !eventos.isEmpty {
            Text(titulo.uppercased())
                .font(Font.custom(V4Fuente.semibold, size: 12, relativeTo: .caption))
                .tracking(0.6)
                .foregroundStyle(piel.v4.tx3)
                .padding(.horizontal, V4Espacio.margen)
                .padding(.top, V4Espacio.s4)
                .padding(.bottom, 6)
                .accessibilityAddTraits(.isHeader)
            ForEach(eventos) { (evento: PromotorEvento) in
                fila(evento)
                Rectangle()
                    .fill(piel.v4.line)
                    .frame(height: 1)
                    .padding(.horizontal, V4Espacio.margen)
                    .accessibilityHidden(true)
            }
        }
    }

    private func fila(_ evento: PromotorEvento) -> some View {
        let c: V4Colores = piel.v4
        let activo: Bool = evento.id == actualId
        return Button {
            alElegir(evento.id)
        } label: {
            HStack(spacing: V4Espacio.s3) {
                V4Arte(url: Configuracion.urlImagen(evento.imagen), glifo: "ticket")
                    .frame(width: 40, height: 44)
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                VStack(alignment: .leading, spacing: 3) {
                    Text(evento.titulo)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                    Text(detalleDe(evento))
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx3)
                        .lineLimit(3)
                        .multilineTextAlignment(.leading)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if activo {
                    V4Glifo("check-circle", .relleno, tam: 24)
                        .foregroundStyle(c.ok)
                }
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.vertical, V4Espacio.s2)
            .frame(minHeight: 64)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .accessibilityLabel("\(evento.titulo). \(detalleDe(evento))")
        .accessibilityAddTraits(activo ? .isSelected : [])
    }

    private func detalleDe(_ evento: PromotorEvento) -> String {
        let partes: [String] = [
            V4Hora.a24(PromotorSelectorTexto.cuando(evento, ahora: Date())),
            "\(Formato.pctTexto(evento.porcentajeVendido)) vendido",
        ]
        return PromotorTextoLinea.pegarSeparadores(partes.joined(separator: " · "))
    }
}
