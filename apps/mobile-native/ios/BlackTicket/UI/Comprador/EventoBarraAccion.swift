import SwiftUI

/// Barra fija de abajo en la ficha: un solo botón principal, «Comprar · 2 boletos · $1,965.60», con la zona elegida y
/// «Ver desglose» debajo. Si ya hay lugares apartados cambia a «Continuar al pago» con su cuenta atrás.
@MainActor
struct EventoBarraAccion: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    let modelo: EventoModelo
    let evento: EventoCatalogo
    @State private var verDesglose = false

    /// Zona y «Ver desglose» en una fila; con letra grande, una debajo de la otra (nada se corta).
    private var disposicion: AnyLayout {
        CompradorMedidas.filaOColumna(
            apilar: Adaptable.esLetraGrande(tamano), horizontal: .leading, vertical: .center, espacio: Esp.s
        )
    }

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
            // El botón y el resumen no se estiran en iPad ni en iPhone acostado: columna centrada de 640 pt.
            .compradorAnchoLegible(Adaptable.anchoForma)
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
                        lineas: CompradorLogica.lineasDesglose(oferta, cantidad: modelo.cantidadEfectiva)
                    )
                }
            }
        }
    }

    /// «Fila A: 1–3 · Platea 1 · $982.80 por boleto» con asientos elegidos; «Platea 1 · $982.80 por boleto» sin ellos.
    private func resumenDeCompra(_ oferta: Oferta) -> String {
        let zona: String = CompradorLogica.interpretarZona(oferta).rotulo
        let precio: String = Formato.precio(oferta.allInPrice) + " por boleto"
        if modelo.asientosElegidos.isEmpty { return zona + " · " + precio }
        return SeleccionAsientos.resumen(modelo.asientosElegidos) + " · " + zona + " · " + precio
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
                        cantidad: modelo.cantidadEfectiva,
                        total: CompradorLogica.totalVisible(oferta, cantidad: modelo.cantidadEfectiva)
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
                disposicion {
                    Text(resumenDeCompra(oferta))
                        .font(Tipografia.cifra(14, .regular))
                        .foregroundStyle(piel.tintaSuave)
                        // Con asientos elegidos el resumen va más largo y no se corta (hasta cuatro renglones).
                        .lineLimit(
                            Adaptable.esLetraGrande(tamano) ? nil : (modelo.asientosElegidos.isEmpty ? 2 : 4)
                        )
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Button {
                        verDesglose = true
                    } label: {
                        Text("Ver desglose")
                            .font(Tipo.secundarioSemi)
                            .foregroundStyle(piel.acento)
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
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: "timer")
                .foregroundStyle(ColorModulo.ambar)
                .accessibilityHidden(true)
            if let restantes {
                Text("Apartado: \(apartado.resumen) · vence en \(CompraReloj.texto(restantes))")
                    .font(Tipografia.cifra(14, .semibold))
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
