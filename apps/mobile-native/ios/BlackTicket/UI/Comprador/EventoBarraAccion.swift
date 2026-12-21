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
    /// «Elegir boletos» (sistema v2, todavía sin zona): lleva al mapa o a la lista de zonas. Los demás perfiles no lo usan.
    var alElegirBoletos: () -> Void = {}
    @State private var verDesglose = false
    /// Lo que mide de verdad la fila del total y «Comprar» (0 = todavía sin medir): con él se decide si caben en una fila.
    @State private var anchoDeLaFila: CGFloat = 0

    /// Total y «Comprar» en una fila; con letra grande o si el total no cabe junto al botón, uno debajo del otro (nada se corta).
    private func disposicion(apilar: Bool) -> AnyLayout {
        CompradorMedidas.filaOColumna(apilar: apilar, horizontal: .leading, vertical: .center, espacio: Esp.s)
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
        let zonaRotulo: String = CompradorLogica.interpretarZona(oferta).rotulo
        let apoyo: String = CompradorLogica.apoyoDeCompra(cantidad: cantidad, zona: zonaRotulo, asientos: lugares)
        // UNA línea, con o sin asientos: «2 boletos · Platea · C7, D7» (MAPA-R4-06). VoiceOver conserva la frase larga.
        let lineaApoyo: String = TextoBarraMapa.linea(cantidad: cantidad, zona: zonaRotulo, asientos: modelo.asientosElegidos)
        // El total NUNCA se corta («$2,455…» en iPad con el panel angosto, ronda 7): el bloque del total toma el ancho que necesita, el
        // botón cede hasta su mínimo y, si ni así caben, el total va en su renglón y el botón debajo (`BarraDeCompraAncha`).
        let forma: BarraDeCompraAncha.Forma = BarraDeCompraAncha.forma(
            anchoDeLaFila: Double(anchoDeLaFila), total: PrecioFicha.texto(total), apoyo: lineaApoyo,
            escalaLetra: Double(Adaptable.escalaDeLetra(tamano)), letraGrande: Adaptable.esLetraGrande(tamano)
        )
        let apilar: Bool = forma.esApilada
        let capa: AnyLayout = disposicion(apilar: apilar)
        capa {
            Button {
                verDesglose = true
            } label: {
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: Esp.mini) {
                        Text(PrecioFicha.texto(total))
                            .font(Tipografia.cifra(24, .bold))
                            .foregroundStyle(piel.tinta)
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                            .layoutPriority(1)
                        IconoBT("info.circle", tam: 15)
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(piel.acento)
                            .accessibilityHidden(true)
                    }
                    // Con letra grande o con muchos asientos baja a otro renglón (dos como mucho junto al botón), pero nunca se corta.
                    Text(lineaApoyo)
                        .font(Tipo.secundario)
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(apilar || lugares != nil ? nil : 2)
                        .fixedSize(horizontal: false, vertical: true)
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
            .frame(width: forma.anchoDelBoton.map { (ancho: Double) -> CGFloat in CGFloat(ancho) })
        }
        .midiAncho { (ancho: CGFloat) in anchoDeLaFila = ancho }
        if modelo.apartando {
            Text("Apartando tus lugares. A veces verificamos que eres una persona; tarda un momento.")
                .font(Tipo.secundario)
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
        }
    }

    @ViewBuilder
    private var accionApartar: some View {
        if evento.cancelado {
            BotonPrincipal(titulo: "Evento cancelado", icono: "xmark.circle.fill") {}
                .disabled(true)
        } else if CompraZonas.ventaAunNoAbre(evento) {
            // Aún no se vende: en lugar de un botón apagado, «Avísame cuando abra la venta» (me/sale-alerts).
            AvisoDeVentaAccion(
                eventId: evento.id,
                cuando: CompradorLogica.etiquetaVenta(evento.salesStartAt, ahora: Date(), zona: Formato.zonaDelEvento(evento.timezone))
                    ?? "La venta abre el " + Formato.fechaHoraDelEvento(evento.salesStartAt, zonaId: evento.timezone)
            )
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
    /// no transparente: relleno gris liso (3:1 contra la barra) y letra clara (4.5:1), MAPA-R5-04. Android: «Elige una zona».
    @ViewBuilder
    private var elegirZona: some View {
        if piel.v2 {
            EventoElegirBoletosV2(evento: evento, zonaAgotada: modelo.zonaAgotadaTocada, accion: alElegirBoletos)
        } else {
            elegirZonaClasica
        }
    }

    private var elegirZonaClasica: some View {
        Text("Elige una zona")
            .font(Tipografia.texto(16, .bold))
            .foregroundStyle(Color(hex: BotonApagado.tinta))
            .lineLimit(2)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity, minHeight: Alto.boton)
            .background(Color(hex: BotonApagado.relleno), in: RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Elige una zona para comprar")
            .accessibilityHint("Toca una zona del mapa o de la lista")
            .accessibilityIdentifier("comprar-elige-zona")
    }
}

/// «Avísame cuando abra la venta»: un botón que se enciende (campana rellena, «Te avisaremos») y se apaga con otro toque.
/// Debajo, cuándo abre la venta. Gemelo de la lista de avisos de la cuenta.
@MainActor
struct AvisoDeVentaAccion: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    let eventId: String
    let cuando: String
    @State private var modelo = AvisoDeVentaModelo()

    var body: some View {
        let activo: Bool = modelo.activo
        VStack(spacing: 6) {
            BotonBT(
                titulo: ReglasDeAvisoDeVenta.titulo(activo: activo),
                estilo: activo ? .secundario : .primario,
                icono: activo ? "ph_bell_ringing" : "ph_bell",
                cargando: modelo.trabajando
            ) {
                Task { await modelo.alternar(eventId: eventId, api: sesion.comprador) }
            }
            .accessibilityHint(ReglasDeAvisoDeVenta.detalle(activo: activo))
            .accessibilityIdentifier("venta-avisame")
            Text(cuando)
                .font(Tipo.secundario)
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
            if let mensaje = modelo.mensaje {
                Text(mensaje)
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.peligro)
                    .multilineTextAlignment(.center)
                    .accessibilityAddTraits(.updatesFrequently)
            }
        }
        .task(id: eventId) { await modelo.cargar(eventId: eventId, api: sesion.comprador) }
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
            IconoBT("timer", tam: 22)
                .foregroundStyle(BtAccion.marca)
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
