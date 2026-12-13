import SwiftUI

/// Barra fija de abajo en la ficha: «Apartar», o «Continuar al pago» si ya hay lugares apartados.
@MainActor
struct EventoBarraAccion: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    let modelo: EventoModelo
    let evento: EventoCatalogo

    var body: some View {
        if case .libre = modelo.fila {
            VStack(spacing: 8) {
                if let aviso = modelo.avisoVencido {
                    BannerAviso(texto: aviso, tipo: .aviso)
                }
                if let error = modelo.errorApartar {
                    BannerAviso(texto: error, tipo: .error)
                }
                if let apartado = modelo.apartado {
                    EventoApartadoActivo(modelo: modelo, apartado: apartado)
                } else {
                    accionApartar
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .padding(.bottom, 8)
            .background(piel.superficie.ignoresSafeArea(edges: .bottom))
            .overlay(alignment: .top) { Rectangle().fill(piel.borde).frame(height: 1) }
        }
    }

    @ViewBuilder
    private var accionApartar: some View {
        if CompraZonas.ventaAunNoAbre(evento) {
            BotonPrincipal(titulo: "La venta aún no abre", icono: "clock.fill") {}
                .disabled(true)
            Text("La venta abre el " + Formato.fechaHora(evento.salesStartAt))
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
        } else if let oferta = modelo.ofertaElegida {
            BotonPrincipal(
                titulo: modelo.apartando ? "Apartando…" : "Apartar \(CompraTextos.boletos(modelo.cantidad))",
                icono: "ticket.fill",
                cargando: modelo.apartando
            ) {
                Task { await modelo.apartar(api: sesion.comprador) }
            }
            if modelo.apartando {
                Text("Apartando tus lugares. A veces verificamos que eres una persona; tarda un momento.")
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
            } else {
                Text("\(oferta.name) · \(Formato.moneda(oferta.allInPrice, centavos: false)) por boleto, con cargos e IVA")
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
            }
        } else {
            BotonPrincipal(titulo: "Agotado", icono: "xmark.circle.fill") {}
                .disabled(true)
        }
    }
}

/// Lugares ya apartados: cuenta atrás y salida al pago.
@MainActor
struct EventoApartadoActivo: View {
    @Environment(\.piel) private var piel
    let modelo: EventoModelo
    let apartado: CompraApartado

    var body: some View {
        VStack(spacing: 6) {
            TimelineView(.periodic(from: Date(), by: 1)) { contexto in
                let restantes: Int? = CompraReloj.segundosRestantes(expiraEn: apartado.expiresAt, ahora: contexto.date)
                cuenta(restantes)
            }
            BotonPrincipal(titulo: "Continuar al pago", icono: "creditcard.fill") {
                modelo.continuarAlPago()
            }
            BotonTexto(titulo: "Elegir otra vez", color: piel.tintaSuave, tamano: 14) {
                modelo.olvidarApartado()
            }
        }
    }

    @ViewBuilder
    private func cuenta(_ restantes: Int?) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "timer")
                .foregroundStyle(ColorModulo.ambar)
                .accessibilityHidden(true)
            if let restantes {
                Text("Apartado: \(apartado.resumen) · vence en \(CompraReloj.texto(restantes))")
                    .font(Tipografia.texto(14, .semibold))
                    .foregroundStyle(CompraReloj.estaPorVencer(restantes) ? piel.peligro : piel.tinta)
            } else {
                Text("Apartado: \(apartado.resumen)")
                    .font(Tipografia.texto(14, .semibold))
                    .foregroundStyle(piel.tinta)
            }
        }
        .accessibilityElement(children: .combine)
    }
}
