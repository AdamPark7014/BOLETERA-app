import SwiftUI

/// Las tres pestañas de Reventa.
enum ReventaPestana: String, CaseIterable, Identifiable {
    case comprar
    case vender
    case ventas

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .comprar: return "Comprar"
        case .vender: return "Vender"
        case .ventas: return "Mis ventas"
        }
    }
}

/// Las hojas inferiores de Reventa. Una sola para que nunca haya dos a la vez.
enum ReventaHoja: Identifiable {
    case comprar(ReventaAnuncio)
    case publicar(BoletoResumen)
    case mensaje(MensajeHoja)

    var id: String {
        switch self {
        case .comprar(let anuncio): return "comprar-\(anuncio.id)"
        case .publicar(let boleto): return "publicar-\(boleto.id)"
        case .mensaje(let mensaje): return "mensaje-\(mensaje.id.uuidString)"
        }
    }
}

/// Reventa oficial: comprar boletos que otra persona vende, vender los propios y ver las ventas.
///
/// No lleva su propio `NavigationStack`: la empuja la pestaña Boletos (botón «Reventa») o la ficha de un
/// evento, con `eventId` para ver solo los boletos de ese evento.
/// Port de Android: `ui/ResaleScreens.kt`.
@MainActor
struct ReventaView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion
    @Environment(CompradorNavegacion.self) private var nav
    @Environment(\.dynamicTypeSize) private var tamano
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.verticalSizeClass) private var claseVertical

    let eventId: String?
    let tituloEvento: String?

    @State private var modelo = ReventaModelo()
    @State private var pestana: ReventaPestana
    @State private var hoja: ReventaHoja?
    @State private var porQuitar: ReventaMiVenta?
    @State private var pagoCompletado = false
    @State private var ordenPagada: String?
    /// Los carteles de la cartelera (v4): por id de evento, para ponerle su imagen a cada anuncio.
    @State private var carteles: [String: EventoCatalogo] = [:]

    /// `pestanaInicial` deja abrir directo en «Mis ventas» (desde el Perfil).
    init(eventId: String? = nil, tituloEvento: String? = nil, pestanaInicial: ReventaPestana = .comprar) {
        self.eventId = eventId
        self.tituloEvento = tituloEvento
        _pestana = State(initialValue: pestanaInicial)
    }

    private var subtitulo: String {
        if let titulo = tituloEvento, !titulo.isEmpty, eventId != nil {
            return "Solo boletos de \(titulo)"
        }
        return ""
    }

    /// Reventa v4 (teléfono vertical, letra normal); en iPad, iPhone acostado o letra enorme sigue la de siempre.
    private var usaV4: Bool {
        piel.v2 && V4InicioContenido.aplica(ancho: medidas.ancho) && claseVertical != .compact && !Adaptable.esLetraGrande(tamano)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: usaV4 ? V4Espacio.s4 : 14) {
                if usaV4 {
                    V4PantallaTitulo(titulo: "Reventa", subtitulo: subtitulo, alVolver: { cerrar() })
                    selectorV4
                } else {
                    EncabezadoPantalla(titulo: "Reventa", subtitulo: subtitulo)
                    selector
                }
                if let problema = modelo.errorRefresco {
                    if usaV4 {
                        V4PagoAviso(texto: "No pudimos actualizar. \(problema)", tono: .error)
                    } else {
                        BannerAviso(texto: "No pudimos actualizar. \(problema)", tipo: .error)
                    }
                }
                contenido
            }
            .padding(.horizontal, usaV4 ? V4Espacio.margen : Esp.margen)
            .padding(.top, usaV4 ? V4Espacio.s2 : Esp.mini)
            .padding(.bottom, usaV4 ? V4Espacio.s8 : Esp.xl)
            .compradorAnchoLegible()
        }
        .scrollIndicators(.hidden)
        .refreshable { await recargar(pestana) }
        .background((usaV4 ? piel.v4.bg : piel.fondo).ignoresSafeArea())
        .ocultaBarraInferior()
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(piel.fondo, for: .navigationBar)
        .toolbarColorScheme(piel.esquema, for: .navigationBar)
        .toolbar(usaV4 ? Visibility.hidden : Visibility.visible, for: .navigationBar)
        .background { if usaV4 { HabilitarGestoDeVolver() } }
        .task(id: pestana) { await recargar(pestana) }
        .task(id: usaV4) { await cargarCarteles() }
        .sheet(item: $hoja, onDismiss: { alCerrarHoja() }) { destino in
            hojaContenido(destino)
        }
        .hojaConfirmacionV4(
            quitarPresentado,
            v4: usaV4,
            titulo: "¿Quitar este anuncio?",
            mensaje: "El boleto deja de estar a la venta y regresa a tu lista de boletos.",
            textoAccion: "Quitar anuncio",
            textoCancelar: "No, dejarlo",
            peligro: true,
            alConfirmar: { [venta = porQuitar] in
                if let venta { quitar(venta) }
            }
        )
    }

    private var quitarPresentado: Binding<Bool> {
        Binding(
            get: { porQuitar != nil },
            set: { presentado in
                if !presentado { porQuitar = nil }
            }
        )
    }

    // MARK: Selector

    /// Las tres pestañas en una pista (v4).
    private var selectorV4: some View {
        let todas: [ReventaPestana] = ReventaPestana.allCases
        let titulos: [String] = todas.map { (opcion: ReventaPestana) -> String in opcion.titulo }
        let indice: Binding<Int> = Binding<Int>(
            get: { () -> Int in todas.firstIndex(of: pestana) ?? 0 },
            set: { (nuevo: Int) -> Void in
                if nuevo >= 0 && nuevo < todas.count { pestana = todas[nuevo] }
            }
        )
        return V4Segmentado(opciones: titulos, seleccion: indice, alto: 56)
    }

    /// Tres pestañas en una fila; con letra grande, una debajo de otra para que «Mis ventas» no se encoja ni se corte.
    private var selector: some View {
        let disposicion: AnyLayout = CompradorMedidas.filaOColumna(
            apilar: Adaptable.esLetraGrande(tamano),
            horizontal: .leading,
            vertical: .center,
            espacio: Esp.mini
        )
        return disposicion {
            ForEach(ReventaPestana.allCases) { opcion in
                let activa: Bool = opcion == pestana
                Button {
                    if !activa {
                        Haptica.toque(.light)
                        pestana = opcion
                    }
                } label: {
                    Text(opcion.titulo)
                        .font(Tipografia.texto(14, activa ? .bold : .semibold))
                        .foregroundStyle(activa ? piel.sobreAcento : piel.tinta)
                        .lineLimit(Adaptable.esLetraGrande(tamano) ? 2 : 1)
                        .minimumScaleFactor(Adaptable.esLetraGrande(tamano) ? 1 : 0.8)
                        .frame(maxWidth: .infinity, minHeight: Alto.toque)
                        .background(
                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                .fill(activa ? piel.acento : Color.clear)
                        )
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(opcion.titulo)
                .accessibilityAddTraits(activa ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
            }
        }
        .padding(Esp.mini)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(piel.borde, lineWidth: 1)
        )
    }

    // MARK: Contenido por pestaña

    /// Columnas de las tarjetas: 1 en teléfono vertical, 2 o 3 desde 600 pt de ancho.
    private var columnasDeLista: Int { CompradorMedidas.columnas(panel: medidas.ancho) }

    @ViewBuilder
    private var contenido: some View {
        switch pestana {
        case .comprar:
            pestanaComprar
        case .vender:
            pestanaVender
        case .ventas:
            pestanaVentas
        }
    }

    // Comprar

    @ViewBuilder
    private var pestanaComprar: some View {
        switch modelo.anuncios {
        case .inicial, .cargando:
            EsqueletoLista(filas: 3, alto: 96)
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal) {
                Task { await recargar(.comprar) }
            }
        case .listo(let lista):
            if lista.isEmpty && usaV4 {
                V4EstadoPantalla(
                    clave: "reventa", glifo: "ticket", color: V4Modulos.turquesa,
                    titulo: "Nadie está revendiendo ahora",
                    detalle: "Cuando alguien ponga un boleto a la venta, lo verás aquí con su precio."
                )
            } else if lista.isEmpty {
                EstadoVacioView(
                    icono: "tag.fill",
                    titulo: "Nadie está revendiendo ahora",
                    detalle: eventId != nil
                        ? "Cuando alguien ponga a la venta un boleto de este evento, lo verás aquí."
                        : "Cuando alguien ponga un boleto a la venta, lo verás aquí con su precio.",
                    color: BtAccion.marca
                )
            } else {
                CompradorRejilla(elementos: lista, columnas: columnasDeLista, separacion: usaV4 ? V4Espacio.s3 : Esp.s + Esp.mini) { (anuncio: ReventaAnuncio) in
                    if usaV4 {
                        V4ReventaAnuncio(anuncio: anuncio, evento: anuncio.eventoId.flatMap { (id: String) -> EventoCatalogo? in carteles[id] }) {
                            hoja = .comprar(anuncio)
                        }
                    } else {
                        ReventaTarjetaAnuncio(anuncio: anuncio) {
                            hoja = .comprar(anuncio)
                        }
                    }
                }
            }
        }
    }

    // Vender

    @ViewBuilder
    private var pestanaVender: some View {
        ReventaClabeTarjeta(modelo: modelo, v4: usaV4)
            .frame(maxWidth: Adaptable.anchoPanel, alignment: .leading)
        Text("Tus boletos")
            .font(usaV4 ? V4Rol.seccion.font : Tipografia.texto(17, .bold))
            .foregroundStyle(usaV4 ? piel.v4.tx : piel.tinta)
            .padding(.top, usaV4 ? V4Espacio.s2 : 6)
            .accessibilityAddTraits(.isHeader)
        if let aviso = modelo.avisoVendibles {
            BannerAviso(texto: aviso, tipo: .aviso)
        }
        switch modelo.vendibles {
        case .inicial, .cargando:
            EsqueletoLista(filas: 3, alto: 72)
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal) {
                Task { await recargar(.vender) }
            }
        case .listo(let lista):
            if lista.isEmpty {
                EstadoVacioView(
                    icono: "ticket.fill",
                    titulo: "No tienes boletos para vender",
                    detalle: eventId != nil
                        ? "No tienes boletos vigentes de este evento."
                        : "Aquí aparecen tus boletos vigentes de eventos que aún no pasan.",
                    color: BtAccion.marca
                )
            } else {
                CompradorRejilla(elementos: lista, columnas: columnasDeLista, separacion: usaV4 ? V4Espacio.s3 : Esp.s + Esp.mini) { (vendible: ReventaVendible) in
                    if usaV4 {
                        V4ReventaVendible(vendible: vendible) {
                            hoja = .publicar(vendible.resumen)
                        }
                    } else {
                        ReventaFilaVendible(vendible: vendible) {
                            hoja = .publicar(vendible.resumen)
                        }
                    }
                }
            }
        }
    }

    // Mis ventas

    @ViewBuilder
    private var pestanaVentas: some View {
        switch modelo.ventas {
        case .inicial, .cargando:
            EsqueletoLista(filas: 3, alto: 96)
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal) {
                Task { await recargar(.ventas) }
            }
        case .listo(let lista):
            if CompradorBoletosLogica.requiereClabe(ventas: lista, clabeGuardada: clabeGuardada) {
                if usaV4 {
                    V4PagoAviso(
                        texto: "Tienes ventas por depositar y todavía no guardas tu CLABE. "
                            + "Guárdala en la pestaña Vender para recibir tu dinero.",
                        tono: .aviso
                    )
                } else {
                    BannerAviso(
                        texto: "Tienes ventas por depositar y todavía no guardas tu CLABE. "
                            + "Guárdala en la pestaña Vender para recibir tu dinero.",
                        tipo: .aviso
                    )
                }
            }
            if lista.isEmpty {
                if usaV4 {
                    V4EstadoPantalla(
                        clave: "reventa", glifo: "tag", color: V4Modulos.esmeralda,
                        titulo: "Aún no vendes boletos",
                        detalle: "Para vender uno, ábrelo en Boletos y toca «Revender»."
                    )
                } else {
                    EstadoVacioView(
                        icono: "dollarsign.circle.fill",
                        titulo: "Todavía no vendes boletos",
                        detalle: "Cuando pongas un boleto en venta, lo verás aquí con su estado y su depósito.",
                        color: BtAccion.marca
                    )
                }
            } else {
                CompradorRejilla(elementos: lista, columnas: columnasDeLista, separacion: usaV4 ? V4Espacio.s3 : Esp.s + Esp.mini) { (venta: ReventaMiVenta) in
                    if usaV4 {
                        V4ReventaVenta(
                            venta: venta,
                            quitando: modelo.quitando == venta.id,
                            alQuitar: { porQuitar = venta }
                        )
                    } else {
                        ReventaTarjetaVenta(
                            venta: venta,
                            quitando: modelo.quitando == venta.id,
                            alQuitar: { porQuitar = venta }
                        )
                    }
                }
            }
        }
    }

    private var clabeGuardada: Bool {
        if case .guardada = modelo.clabe { return true }
        return false
    }

    // MARK: Hojas

    @ViewBuilder
    private func hojaContenido(_ destino: ReventaHoja) -> some View {
        switch destino {
        case .comprar(let anuncio):
            ReventaComprarHoja(anuncio: anuncio, alPagarse: { orden in
                alPagarse(orden)
            })
        case .publicar(let boleto):
            ReventaPublicarHoja(boleto: boleto, alPublicar: { alPublicar() })
        case .mensaje(let mensaje):
            HojaMensajeView(mensaje: mensaje)
        }
    }

    /// El pago quedó confirmado: Boletos empieza a actualizarse de una vez. Al cerrar la hoja (con el
    /// «¡Listo!» ya leído) se pasa a Boletos, se abre la orden nueva si se conoce y esta pantalla se quita.
    private func alPagarse(_ ordenPublicId: String?) {
        ordenPagada = ordenPublicId
        pagoCompletado = true
        nav.boletosCambiaron()
    }

    private func alPublicar() {
        nav.boletosCambiaron()
        Task {
            await modelo.cargarVendibles(comprador: sesion.comprador, eventId: eventId)
            await modelo.cargarVentas(comprador: sesion.comprador)
        }
    }

    private func alCerrarHoja() {
        if pagoCompletado {
            let orden: String? = ordenPagada
            pagoCompletado = false
            ordenPagada = nil
            nav.irABoletos(abrirOrden: orden)
            cerrar()
        } else if pestana == .comprar {
            // Una compra que no se hizo puede haber dejado la lista vieja (otro ya se lo llevó).
            Task { await recargar(.comprar) }
        }
    }

    // MARK: Carga y acciones

    private func recargar(_ cual: ReventaPestana) async {
        let comprador: ApiComprador = sesion.comprador
        switch cual {
        case .comprar:
            await modelo.cargarAnuncios(comprador: comprador, eventId: eventId, usuarioId: sesion.usuario?.id)
        case .vender:
            await modelo.cargarClabe(comprador: comprador)
            await modelo.cargarVendibles(comprador: comprador, eventId: eventId)
        case .ventas:
            await modelo.cargarClabe(comprador: comprador)
            await modelo.cargarVentas(comprador: comprador)
        }
    }

    /// Los carteles de la cartelera para ponerle imagen a cada anuncio (v4). Un fallo no molesta: la tarjeta lleva su glifo.
    private func cargarCarteles() async {
        guard usaV4, carteles.isEmpty else { return }
        guard let lista = try? await sesion.comprador.eventos(limite: 40) else { return }
        carteles = V4ReventaLogica.catalogoPorId(lista)
    }

    private func quitar(_ venta: ReventaMiVenta) {
        Task {
            let problema: String? = await modelo.quitarDeVenta(comprador: sesion.comprador, id: venta.id)
            if let problema {
                Haptica.error()
                hoja = .mensaje(.error(problema, titulo: "No se pudo quitar"))
            } else {
                Haptica.exito()
                nav.boletosCambiaron()
            }
            await modelo.cargarVentas(comprador: sesion.comprador)
            await modelo.cargarVendibles(comprador: sesion.comprador, eventId: eventId)
        }
    }
}
