import SwiftUI

/// Barra fija de abajo en la ficha, de UNA línea (COMP-02: antes eran tres renglones y se comía casi un tercio de la
/// pantalla): a la izquierda el total en grande con «1 boleto · General» debajo (se toca para ver el desglose) y a la
/// derecha «Comprar». Con letra grande el total va arriba y el botón debajo, a todo el ancho. Si ya hay lugares apartados
/// cambia a «Continuar al pago» con su cuenta atrás.
@MainActor
struct EventoBarraAccion: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    let modelo: EventoModelo
    let evento: EventoCatalogo
    @State private var verDesglose = false

    /// Total y «Comprar» en una fila; con letra grande, uno debajo del otro (nada se corta).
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
            // La barra no crece sin tope con la letra más grande: el precio y «Comprar» siempre caben (MAPA-R3-01).
            .dynamicTypeSize(...DynamicTypeSize.accessibility3)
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

    /// Total y apoyo a la izquierda, botón a la derecha. Tocar el total abre el desglose.
    @ViewBuilder
    private func barraDeCompra(_ oferta: Oferta) -> some View {
        let cantidad: Int = modelo.cantidadEfectiva
        let total: Double = CompradorLogica.totalVisible(oferta, cantidad: cantidad)
        let lugares: String? = modelo.asientosElegidos.isEmpty ? nil : SeleccionAsientos.resumen(modelo.asientosElegidos)
        let apoyo: String = CompradorLogica.apoyoDeCompra(
            cantidad: cantidad, zona: CompradorLogica.interpretarZona(oferta).rotulo, asientos: lugares
        )
        let apilar: Bool = Adaptable.esLetraGrande(tamano)
        disposicion {
            Button {
                verDesglose = true
            } label: {
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: Esp.mini) {
                        Text(Formato.precio(total))
                            .font(Tipografia.cifra(24, .bold))
                            .foregroundStyle(piel.tinta)
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                        Image(systemName: "info.circle")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(piel.acento)
                            .accessibilityHidden(true)
                    }
                    if lugares == nil {
                        Text(apoyo)
                            .font(Tipo.secundario)
                            .foregroundStyle(piel.tintaSuave)
                            .lineLimit(apilar ? nil : 1)
                            .fixedSize(horizontal: false, vertical: true)
                    } else {
                        // MAPA-R4-06: «2 boletos · Platea» y, debajo, cada fila en su renglón. Antes todo iba en una frase que
                        // partía en «· Fila D: 7» con el punto colgado al inicio del segundo renglón.
                        Text(CompradorLogica.apoyoSinLugares(cantidad: cantidad, zona: CompradorLogica.interpretarZona(oferta).rotulo))
                            .font(Tipo.secundario)
                            .foregroundStyle(piel.tintaSuave)
                            .fixedSize(horizontal: false, vertical: true)
                        ForEach(SeleccionAsientos.grupos(modelo.asientosElegidos), id: \.self) { (grupo: String) in
                            Text(grupo)
                                .font(Tipo.secundario)
                                .foregroundStyle(piel.tintaSuave)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                .frame(maxWidth: .infinity, minHeight: Alto.toque, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityLabel(CompradorLogica.etiquetaDelTotal(total: total, apoyo: apoyo))
            .accessibilityHint("Muestra de qué se compone el precio")
            BotonPrincipal(
                titulo: modelo.apartando ? "Apartando…" : "Comprar",
                icono: "ticket.fill",
                cargando: modelo.apartando
            ) {
                Task { await modelo.apartar(api: sesion.comprador) }
            }
            .frame(width: apilar ? nil : 168)
        }
        if modelo.apartando {
            Text("Apartando tus lugares. A veces verificamos que eres una persona; tarda un momento.")
                .font(Tipo.secundario)
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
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
            barraDeCompra(oferta)
        } else if evento.offers.contains(where: { (o: Oferta) -> Bool in !o.agotada }) {
            elegirZona
        } else {
            BotonPrincipal(titulo: "Agotado", icono: "xmark.circle.fill") {}
                .disabled(true)
        }
    }

    /// Mientras no hay zona elegida (la ficha ya no elige una de antemano): una línea con el botón APAGADO pero legible,
    /// no transparente: fondo liso y letra clara (≥ 7:1). Android: «Elige una zona».
    private var elegirZona: some View {
        Text("Elige una zona")
            .font(Tipografia.texto(16, .bold))
            .foregroundStyle(piel.tinta)
            .lineLimit(2)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity, minHeight: Alto.boton)
            .background(piel.destacado, in: RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radio.boton, style: .continuous).stroke(piel.borde, lineWidth: 1))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Elige una zona para comprar")
            .accessibilityHint("Toca una zona del mapa o de la lista")
            .accessibilityIdentifier("comprar-elige-zona")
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
