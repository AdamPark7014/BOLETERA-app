import SwiftUI

// «Mejor lugar» sin lugares juntos (paridad con la web 401d84d8 y Android `V4SinJuntosHoja`): el servidor apartó los lugares más
// cercanos y lo dice con `together: false`. Antes de pagar se le dice a quien compra y decide: seguir con esos lugares o buscar otra
// zona. La lógica (qué se avisa, cuándo se suelta, qué revisa «Continuar») vive en `CompraJuntos` y en `EventoModelo`; aquí solo se dibuja.

@MainActor
struct V4SinJuntosHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let pendiente: SinJuntos
    /// «Continuar»: revisa que el apartado siga vigente y manda a pagar.
    let alContinuar: () -> Void
    /// «Buscar otra zona»: suelta los lugares apartados y abre la lista de zonas.
    let alOtraZona: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                HStack(alignment: .top, spacing: V4Espacio.s3) {
                    V4Glifo("warning", .relleno, tam: 28)
                        .foregroundStyle(c.warn)
                    V4TextoSinCortes(CompraJuntos.aviso, rol: .titulo, maxLineas: Adaptable.esLetraGrande(tamanoDeLetra) ? 8 : 4, minimo: 0.8)
                        .foregroundStyle(c.tx)
                        .accessibilityAddTraits(.isHeader)
                }
                .padding(.top, V4Espacio.s6)

                if !pendiente.lineas.isEmpty {
                    V4Tarjeta(relleno: V4Espacio.s3) {
                        VStack(alignment: .leading, spacing: V4Espacio.s3) {
                            ForEach(0..<pendiente.lineas.count, id: \.self) { (posicion: Int) in
                                HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
                                    V4Glifo("armchair", .regular, tam: 20)
                                        .foregroundStyle(c.goldText)
                                    Text(pendiente.lineas[posicion])
                                        .v4(.cuerpo)
                                        .foregroundStyle(c.tx)
                                        .fixedSize(horizontal: false, vertical: true)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                }
                            }
                        }
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("sin-juntos.lugares")
                }

                TimelineView(.periodic(from: Date(), by: 1)) { (contexto: TimelineViewDefaultContext) in
                    let restantes: Int? = CompraReloj.segundosRestantes(expiraEn: pendiente.apartado.expiresAt, ahora: contexto.date)
                    HStack(spacing: V4Espacio.s2) {
                        V4Glifo("clock-countdown", .relleno, tam: 18)
                            .foregroundStyle(c.tx2)
                        Text(restantes.map { (r: Int) -> String in "Apartados · vencen en " + CompraReloj.texto(r) } ?? "Apartados")
                            .font(V4Rol.meta.font.monospacedDigit())
                            .foregroundStyle(restantes.map { (r: Int) -> Bool in CompraReloj.estaPorVencer(r) } == true ? c.bad : c.tx2)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.bottom, V4Espacio.s4)
        }
        .scrollIndicators(.hidden)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: V4Espacio.s2) {
                V4Boton(titulo: "Continuar", glifo: "check-circle", estilo: .principal) { alContinuar() }
                    .accessibilityIdentifier("sin-juntos.continuar")
                V4Boton(titulo: "Buscar otra zona", glifo: "map-trifold", estilo: .secundario) { alOtraZona() }
                    .accessibilityIdentifier("sin-juntos.otra-zona")
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s3)
            .padding(.bottom, V4Espacio.s3)
            .v4PieFundido()
        }
        .background(c.bg.ignoresSafeArea())
        .presentationDetents(Adaptable.esLetraGrande(tamanoDeLetra) ? [.large] : [.medium, .large])
        .presentationDragIndicator(.visible)
        // Hay que decidir: los lugares siguen apartados mientras tanto.
        .interactiveDismissDisabled()
    }
}
