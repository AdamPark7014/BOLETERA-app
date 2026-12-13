import SwiftUI

/// Barra fija de abajo en la ficha: un solo botón principal, «Comprar · 2 boletos · $1,965.60», con la zona elegida y
/// «Ver desglose» debajo. Si ya hay lugares apartados cambia a «Continuar al pago» con su cuenta atrás.
@MainActor
struct EventoBarraAccion: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    let modelo: EventoModelo
    let evento: EventoCatalogo
    @State private var verDesglose = false

    var body: some View {
        if case .libre = modelo.fila {
            VStack(spacing: Esp.s) {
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
            .compradorAnchoLegible()
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.s)
            .padding(.bottom, Esp.s)
            .frame(maxWidth: .infinity)
            .background(piel.superficie.ignoresSafeArea(edges: .bottom))
            .overlay(alignment: .top) { Rectangle().fill(piel.borde).frame(height: 1) }
            .sheet(isPresented: $verDesglose) {
                if let oferta = modelo.ofertaElegida {
                    CompradorHojaDesglose(
                        zona: CompradorLogica.interpretarZona(oferta).rotulo,
                        lineas: CompradorLogica.lineasDesglose(oferta, cantidad: modelo.cantidad)
                    )
                }
            }
        }
    }

    @ViewBuilder
    private var accionApartar: some View {
        if CompraZonas.ventaAunNoAbre(evento) {
            BotonPrincipal(titulo: "La venta aún no abre", icono: "clock.fill") {}
                .disabled(true)
            Text(CompradorLogica.etiquetaVenta(evento.salesStartAt, ahora: Date()) ?? "La venta abre el " + Formato.fechaHora(evento.salesStartAt))
                .font(Tipo.secundario)
                .foregroundStyle(piel.tintaSuave)
        } else if let oferta = modelo.ofertaElegida {
            BotonPrincipal(
                titulo: modelo.apartando
                    ? "Apartando…"
                    : CompradorLogica.textoComprar(
                        cantidad: modelo.cantidad,
                        total: CompradorLogica.totalVisible(oferta, cantidad: modelo.cantidad)
                    ),
                icono: "ticket.fill",
                cargando: modelo.apartando
            ) {
                Task { await modelo.apartar(api: sesion.comprador) }
            }
            if modelo.apartando {
                Text("Apartando tus lugares. A veces verificamos que eres una persona; tarda un momento.")
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
            } else {
                HStack(spacing: Esp.s) {
                    Text(CompradorLogica.interpretarZona(oferta).rotulo + " · " + Formato.precio(oferta.allInPrice) + " por boleto")
                        .font(Tipo.secundario)
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(2)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Button {
                        verDesglose = true
                    } label: {
                        Text("Ver desglose")
                            .font(Tipo.secundarioSemi)
                            .foregroundStyle(Marca.doradoSuave)
                            .frame(minHeight: Alto.toque)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(EstiloPresionado())
                    .accessibilityHint("Muestra de qué se compone el precio")
                }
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
