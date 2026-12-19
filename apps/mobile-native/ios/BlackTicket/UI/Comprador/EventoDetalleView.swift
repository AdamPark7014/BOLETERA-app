import SwiftUI

/// Ficha del evento: cartel, datos, artistas, zonas y el botón para apartar.
/// Si el evento tiene fila virtual, primero se espera turno (no se puede apartar sin pase).
@MainActor
struct EventoDetalleView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @State private var modelo: EventoModelo
    /// El servidor tiene el asistente encendido (`GET smart-search/status`): solo entonces aparece su botón.
    @State private var asistenteActivo = false
    @State private var verAsistente = false

    /// `ofertaSugerida` y `cantidadSugerida` vienen del aviso de la lista de espera: la ficha abre con esa zona y esos
    /// boletos elegidos, y la compra sigue el flujo de siempre (con «¿Quiénes van?»).
    init(slug: String, ofertaSugerida: String? = nil, cantidadSugerida: Int? = nil) {
        _modelo = State(
            initialValue: EventoModelo(slug: slug, ofertaSugerida: ofertaSugerida, cantidadSugerida: cantidadSugerida)
        )
    }

    var body: some View {
        contenido
            .background(piel.fondo.ignoresSafeArea())
            // El detalle va a pantalla completa: sin la barra de pestañas, la barra de compra queda sola abajo (COMP-02).
            .ocultaBarraInferior()
            .navigationTitle(modelo.evento?.title ?? "Evento")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(piel.fondo, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    botonAsistente
                    botonCompartir
                }
            }
            .sheet(isPresented: $verAsistente) {
                if let evento = modelo.evento {
                    AsistenteHoja(eventoId: evento.id, eventoTitulo: evento.title)
                }
            }
            .task { asistenteActivo = await AsistenteDisponibilidad.consultar(api: sesion.comprador) }
            .task { await modelo.cargarSiHaceFalta(api: sesion.comprador) }
            .task(id: modelo.sondeoActivo) { await modelo.sondear(api: sesion.comprador) }
            .task(id: modelo.apartado?.id) { await modelo.vigilarApartado() }
            .navigationDestination(item: $modelo.irAPago) { (apartado: CompraApartado) in
                CheckoutView(
                    apartado: apartado,
                    alCrearOrden: { modelo.apartadoConsumido() },
                    alTerminar: { modelo.pagoTerminado() },
                    alVencer: { modelo.apartadoVencido() }
                )
            }
    }

    @ViewBuilder
    private var contenido: some View {
        switch modelo.estado {
        case .inicial, .cargando:
            CompradorEsqueletoFicha()
        case .fallo(let mensaje, let sinSenal):
            ScrollView {
                EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                    Task { await modelo.cargar(api: sesion.comprador) }
                })
                .compradorAnchoLegible(Adaptable.anchoForma)
            }
        case .listo(let evento):
            EventoContenido(modelo: modelo, evento: evento)
        }
    }

    /// «Preguntar sobre este evento»: discreto, a la izquierda de Compartir, y solo con el asistente encendido.
    @ViewBuilder
    private var botonAsistente: some View {
        if asistenteActivo, modelo.evento != nil {
            Button {
                verAsistente = true
            } label: {
                Image(systemName: "sparkles")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(piel.acento)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("Preguntar sobre este evento")
            .accessibilityHint("Abre una conversación con el asistente de Black Ticket")
        }
    }

    @ViewBuilder
    private var botonCompartir: some View {
        if let evento = modelo.evento {
            ShareLink(
                item: Configuracion.urlEvento(slug: evento.slug),
                subject: Text(evento.title),
                message: Text(CompraEnlaces.textoCompartir(evento))
            ) {
                Image(systemName: "square.and.arrow.up")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(piel.acento)
                    .frame(width: 44, height: 44)
            }
            .accessibilityLabel("Compartir evento")
        }
    }
}

/// Una petición de lista de espera: de qué zona (o de cualquiera).
struct EsperaPeticion: Identifiable {
    let id = UUID()
    let oferta: Oferta?
}

/// La ficha ya cargada: encabezado, avisos, datos, artistas, zonas y barra de acción.
///
/// Con mapa del recinto hay dos disposiciones (capataz §2o):
///  - Una columna (teléfono vertical): el mapa va arriba de la lista de zonas, a media pantalla (entre 300 y 480 pt).
///  - Dos paneles (iPad, teléfono acostado): el mapa a la izquierda, a todo lo alto; a la derecha el cartel
///    compacto, los datos, las zonas y la barra de compra. Al elegir una zona en el mapa, la lista se desplaza a ella.
/// Sin mapa del recinto: una columna en teléfono vertical y en iPad vertical; en iPad horizontal y teléfono acostado,
/// DOS columnas (COMP-03): a la izquierda el cartel, los datos y los artistas; a la derecha las zonas con la barra de
/// compra. Antes en horizontal quedaba una columna estrecha de 720 pt con el cartel de 250 comiéndose la pantalla.
@MainActor
struct EventoContenido: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    @Environment(\.verticalSizeClass) private var claseVertical
    @Bindable var modelo: EventoModelo
    let evento: EventoCatalogo
    @State private var espera: EsperaPeticion?
    @State private var medida: CGSize = .zero

    private var puedeElegir: Bool {
        if case .libre = modelo.fila { return true }
        return false
    }

    private var hayDisponibles: Bool {
        evento.offers.contains { (o: Oferta) -> Bool in !o.agotada }
    }

    /// Dos columnas desde 600 pt de ancho (iPad, también vertical) o con el teléfono acostado.
    private var dosColumnas: Bool {
        medida.width >= Adaptable.corteMedia || Adaptable.dosPaneles(ancho: medida.width, alto: medida.height)
    }

    /// La ficha tiene un mapa que mostrar (o que se está leyendo): el mapa va en la primera pantalla.
    private var mapaALaVista: Bool {
        puedeElegir && hayDisponibles && !evento.offers.isEmpty && modelo.mapaUi.fase != .sinMapa
    }

    private var conPanelDeMapa: Bool {
        dosColumnas && mapaALaVista
    }

    /// Sin mapa, en horizontal ancho: cartel y datos a un lado, zonas y compra al otro.
    private var columnasSinMapa: Bool {
        !conPanelDeMapa && CompradorMedidas.fichaEnDosColumnas(ancho: medida.width, alto: medida.height)
    }

    /// Una columna sin mapa del recinto: el aviso «Este recinto no tiene mapa» ocupa su lugar (entre 300 y 480 pt).
    private var altoDelMapa: CGFloat {
        min(max(medida.height * 0.5, 300), 480)
    }

    /// Una columna con mapa: el 55 % del alto de la pantalla (entre 300 y 520 pt), justo bajo el cartel compacto.
    private var altoMapaFicha: CGFloat {
        CompradorMedidas.altoMapaEnFicha(alto: medida.height)
    }

    var body: some View {
        Group {
            if conPanelDeMapa {
                dosPaneles
            } else if columnasSinMapa {
                dosColumnasSinMapa
            } else {
                unaColumna
            }
        }
        .background {
            GeometryReader { (geo: GeometryProxy) in
                Color.clear
                    .onAppear { medida = geo.size }
                    .onChange(of: geo.size) { _, nueva in medida = nueva }
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await modelo.cargar(api: sesion.comprador) }
        .sheet(item: $espera) { (peticion: EsperaPeticion) in
            EventoListaEsperaHoja(evento: evento, oferta: peticion.oferta, cantidad: modelo.cantidad)
        }
    }

    // MARK: Una columna

    private var unaColumna: some View {
        ScrollViewReader { (lector: ScrollViewProxy) in
            unaColumnaConDesplazamiento
                .onChange(of: modelo.aperturasDeHoja) { _, _ in
                    // La hoja de la zona queda bajo el mapa: al tocar una zona (también una agotada) se trae a la vista.
                    if mapaALaVista { traerLaHoja(lector, altoMapa: altoMapaFicha) }
                }
        }
    }

    /// Desplaza la ficha al mapa y su tarjeta sin dejar el cartel del evento cortado a la mitad (MAPA-R5-03): si caben juntos,
    /// el mapa queda pegado arriba; si no, el fondo de la tarjeta queda encima de la barra de compra (`FichaConMapa`).
    private func traerLaHoja(_ lector: ScrollViewProxy, altoMapa: CGFloat) {
        let animar: Bool = !sinMovimiento
        let ancla: AnclaDeLaHoja = FichaConMapa.ancla(altoMapa: Double(altoMapa), altoVisible: Double(medida.height))
        let destino: String = ancla == .mapaArriba ? MapaDeFicha.idDelMapa : MapaDeFicha.idDeLaHoja
        let punto: UnitPoint = ancla == .mapaArriba ? .top : .bottom
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 140_000_000)
            if animar {
                withAnimation(.easeOut(duration: 0.25)) { lector.scrollTo(destino, anchor: punto) }
            } else {
                lector.scrollTo(destino, anchor: punto)
            }
        }
    }

    private var unaColumnaConDesplazamiento: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if mapaALaVista {
                    // Cartel bajo, una línea de cuándo y dónde y el MAPA en la primera pantalla; la información completa
                    // baja debajo de la lista de zonas (MAPA-R3-03).
                    EventoEncabezadoCompacto(evento: evento)
                    cuerpoConMapa(altoMapa: altoMapaFicha)
                } else {
                    EventoEncabezado(evento: evento)
                    cuerpo(altoMapa: altoDelMapa)
                }
            }
            // La ficha es una columna del ancho de la pantalla con tope de 720 pt, centrada: ningún hijo le impone un ancho
            // mayor (antes, con letra grande, la columna quedaba más ancha que la pantalla y se cortaba por los dos lados:
            // «úsica», «onas», el «$» del precio, MAPA-R3-01) y en iPad no se estira de lado a lado.
            .containerRelativeFrame(.horizontal) { (ancho: CGFloat, _: Axis) -> CGFloat in
                min(ancho, Adaptable.anchoPanel)
            }
            .frame(maxWidth: .infinity, alignment: .top)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            EventoBarraAccion(modelo: modelo, evento: evento)
        }
    }

    // MARK: Dos paneles

    private var dosPaneles: some View {
        HStack(alignment: .top, spacing: 0) {
            panelDelMapa
                .padding(.leading, Esp.margen)
                .padding(.trailing, Esp.s)
                .padding(.vertical, Esp.s)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            VStack(spacing: 0) {
                ScrollViewReader { (lector: ScrollViewProxy) in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 0) {
                            EventoEncabezado(evento: evento, altoCartel: 150)
                            cuerpo(altoMapa: nil)
                        }
                    }
                    .onChange(of: modelo.eleccionDelMapa) { _, _ in
                        irALaZona(modelo.ofertaId, lector: lector)
                    }
                }
                EventoBarraAccion(modelo: modelo, evento: evento)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    /// El mapa del panel izquierdo. En iPad llena todo el alto. Con el teléfono acostado casi no hay alto: el plano ocupa el
    /// alto del panel y la hoja de la zona y la leyenda quedan debajo, en un scroll del panel (la hoja se trae a la vista
    /// al tocar una zona), para que el plano no se encoja a una tira (capataz r4, horizontal).
    @ViewBuilder
    private var panelDelMapa: some View {
        if claseVertical == .compact {
            ScrollViewReader { (lector: ScrollViewProxy) in
                ScrollView {
                    MapaDeFicha(modelo: modelo, alto: max(medida.height - 2 * Esp.s, 200), pedirEspera: pedirEsperaDelMapa)
                }
                .onChange(of: modelo.aperturasDeHoja) { _, _ in
                    traerLaHoja(lector, altoMapa: max(medida.height - 2 * Esp.s, 200))
                }
            }
        } else {
            MapaDeFicha(modelo: modelo, pedirEspera: pedirEsperaDelMapa)
        }
    }

    /// «Avisarme si se libera» desde la tarjeta de una zona agotada del mapa: la misma lista de espera que la de la lista.
    private var pedirEsperaDelMapa: (Oferta?) -> Void {
        return { (oferta: Oferta?) in espera = EsperaPeticion(oferta: oferta) }
    }

    // MARK: Dos columnas, sin mapa

    private var dosColumnasSinMapa: some View {
        HStack(alignment: .top, spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: Esp.m) {
                    EventoEncabezado(
                        evento: evento,
                        altoCartel: CompradorMedidas.altoCartelEnColumna(alto: medida.height)
                    )
                    VStack(alignment: .leading, spacing: 18) {
                        EventoDatos(evento: evento)
                        EventoArtistas(artistas: evento.artists)
                    }
                    .padding(.horizontal, Esp.margen)
                    .padding(.bottom, Esp.l)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            VStack(spacing: 0) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        if let aviso = modelo.avisoRefresco {
                            BannerAviso(texto: aviso + " Se muestra la última información.", tipo: .aviso)
                        }
                        EventoFilaView(modelo: modelo)
                        if puedeElegir {
                            EventoZonasView(
                                modelo: modelo,
                                evento: evento,
                                altoMapa: nil,
                                pedirEspera: { (oferta: Oferta?) in espera = EsperaPeticion(oferta: oferta) }
                            )
                        }
                        EventoReventa(evento: evento)
                    }
                    .padding(.horizontal, Esp.margen)
                    .padding(.top, Esp.s)
                    .padding(.bottom, Esp.l)
                }
                EventoBarraAccion(modelo: modelo, evento: evento)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    /// La zona se tocó en el mapa: la lista la trae a la vista (si se eligió en la lista, ya está a la vista).
    private func irALaZona(_ id: String?, lector: ScrollViewProxy) {
        guard let id else { return }
        let animar: Bool = !sinMovimiento
        Task { @MainActor in
            // El nivel de la zona se abre con la misma elección: se espera a que exista su fila.
            try? await Task.sleep(nanoseconds: 260_000_000)
            if animar {
                withAnimation(.easeOut(duration: 0.3)) { lector.scrollTo(EventoZonasView.idDeFila(id), anchor: .center) }
            } else {
                lector.scrollTo(EventoZonasView.idDeFila(id), anchor: .center)
            }
        }
    }

    // MARK: Lo de debajo del cartel

    /// Con mapa en una columna: el mapa primero (con su hoja y sus controles), luego la lista de zonas con cantidad y
    /// código, y al final los datos completos del evento, los artistas y la reventa.
    private func cuerpoConMapa(altoMapa: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            if let aviso = modelo.avisoRefresco {
                BannerAviso(texto: aviso + " Se muestra la última información.", tipo: .aviso)
            }
            EventoFilaView(modelo: modelo)
            MapaDeFicha(modelo: modelo, alto: altoMapa, pedirEspera: pedirEsperaDelMapa)
            EventoZonasView(
                modelo: modelo,
                evento: evento,
                altoMapa: nil,
                mapaAparte: true,
                pedirEspera: { (oferta: Oferta?) in espera = EsperaPeticion(oferta: oferta) }
            )
            EventoDatos(evento: evento)
            EventoArtistas(artistas: evento.artists)
            EventoReventa(evento: evento)
        }
        .padding(.horizontal, Esp.margen)
        .padding(.top, Esp.s)
        .padding(.bottom, Esp.l)
    }

    private func cuerpo(altoMapa: CGFloat?) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            if let aviso = modelo.avisoRefresco {
                BannerAviso(texto: aviso + " Se muestra la última información.", tipo: .aviso)
            }
            EventoFilaView(modelo: modelo)
            EventoDatos(evento: evento)
            EventoArtistas(artistas: evento.artists)
            if puedeElegir {
                EventoZonasView(
                    modelo: modelo,
                    evento: evento,
                    altoMapa: altoMapa,
                    pedirEspera: { (oferta: Oferta?) in espera = EsperaPeticion(oferta: oferta) }
                )
            }
            EventoReventa(evento: evento)
        }
        .padding(.horizontal, Esp.margen)
        .padding(.top, Esp.s)
        .padding(.bottom, Esp.l)
    }
}

// MARK: Encabezado compacto (con el mapa a la vista)

/// El cartel bajo de la ficha con mapa: 120 pt como mínimo (crece lo que pida el título, hasta tres renglones) con el
/// nombre del evento encima, y debajo UNA línea de cuándo y dónde. Así el mapa entra en la primera pantalla.
struct EventoEncabezadoCompacto: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo

    private var linea: String? {
        CompradorLogica.lineaCuandoYDonde(inicio: evento.startsAt, recinto: evento.venueName, ciudad: evento.city)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text(evento.title.uppercased())
                .font(Tipo.titulo)
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.leading)
                .lineLimit(3)
                .minimumScaleFactor(0.7)
                .padding(.horizontal, Esp.margen)
                .padding(.top, 36)
                .padding(.bottom, Esp.s)
                .frame(maxWidth: .infinity, minHeight: CompradorMedidas.altoCartelCompacto, alignment: .bottomLeading)
                .background {
                    ZStack {
                        CarteleraCartel(url: Configuracion.urlImagen(evento.image), categoria: evento.category, id: evento.id)
                        LinearGradient(
                            colors: [Color.black.opacity(0.1), piel.fondo.opacity(0.95)],
                            startPoint: .top,
                            endPoint: .bottom
                        )
                    }
                }
                .clipped()
                .accessibilityAddTraits(.isHeader)
            if let linea {
                Text(linea)
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.leading)
                    .lineLimit(3)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, Esp.margen)
            }
        }
    }
}

// MARK: Encabezado

struct EventoEncabezado: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo
    /// Alto del cartel: 250 pt en una columna, 150 pt en dos paneles (el mapa se queda con el resto).
    var altoCartel: CGFloat = 250

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Color.clear
                .frame(maxWidth: .infinity)
                .frame(height: altoCartel)
                .overlay {
                    CarteleraCartel(url: Configuracion.urlImagen(evento.image), categoria: evento.category, id: evento.id)
                }
                .overlay(alignment: .bottom) {
                    LinearGradient(
                        colors: [Color.clear, piel.fondo],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                    .frame(height: 90)
                }
                .clipped()
            VStack(alignment: .leading, spacing: 8) {
                CompradorFlujo {
                    Insignia(
                        texto: CategoriaEvento.nombre(evento.category),
                        color: CarteleraEstilo.color(evento.category),
                        tamano: 12
                    )
                    if let genero = evento.genre, !genero.isEmpty {
                        Insignia(texto: genero.capitalized, color: ColorModulo.morado, tamano: 12)
                    }
                }
                Text(evento.title.uppercased())
                    .font(Tipografia.titulo(34))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                    .accessibilityAddTraits(.isHeader)
            }
            .padding(.horizontal, Esp.margen)
        }
    }
}

// MARK: Datos del evento

/// Una fila de la tarjeta de datos: ícono de color, texto y, si lleva, una flecha de acción.
struct EventoInfoFila: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    let icono: String
    let color: Color
    let titulo: String
    var detalle: String? = nil
    var accion: String? = nil

    private var grande: Bool { Adaptable.esLetraGrande(tamano) }

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            IconoCuadro(sistema: icono, color: color, lado: 38)
            VStack(alignment: .leading, spacing: 2) {
                // La fecha, la hora y la dirección llevan cifras tabulares y, con letra grande, bajan de renglón.
                Text(titulo)
                    .font(Tipografia.cifra(16, .semibold))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                if let detalle, !detalle.isEmpty {
                    Text(detalle)
                        .font(Tipografia.cifra(14, .regular))
                        .foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                // Con letra grande «Cómo llegar» pasa debajo del texto: ya no le quita el ancho.
                // COMP-R4-03: la flecha es un símbolo del sistema, no el carácter «↗» (en iOS sale como emoji).
                if grande, let accion {
                    HStack(spacing: 4) {
                        Text(accion)
                            .font(Tipografia.texto(13, .semibold))
                        Image(systemName: "arrow.up.right")
                            .font(.system(size: 13, weight: .bold))
                            .accessibilityHidden(true)
                    }
                    .foregroundStyle(piel.acento)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !grande, let accion {
                Text(accion)
                    .font(Tipografia.texto(13, .semibold))
                    .foregroundStyle(piel.acento)
                Image(systemName: "arrow.up.right")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(piel.acento)
                    .accessibilityHidden(true)
            }
        }
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
}

struct EventoDatos: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo

    private var fecha: String {
        let larga = CompraTextos.primeraMayuscula(Formato.fechaLarga(evento.startsAt))
        return larga.isEmpty ? "Fecha por confirmar" : larga
    }

    private var hora: String? {
        let texto = Formato.hora(iso: evento.startsAt)
        return texto.isEmpty ? nil : texto
    }

    /// «Av. Río Churubusco, Ciudad de México»: la dirección y, solo si la dirección no la trae ya, la ciudad.
    private var detalleRecinto: String? {
        CompradorLogica.direccionSinRepetir(evento.venueAddress, evento.city)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            EventoInfoFila(icono: "calendar", color: ColorModulo.azul, titulo: fecha, detalle: hora)
            recinto
            if let horario = evento.boxOfficeHours, !horario.isEmpty {
                EventoInfoFila(icono: "clock.fill", color: ColorModulo.ambar, titulo: "Taquilla", detalle: horario)
            }
            if let edad = evento.ageSummary, !edad.isEmpty {
                EventoInfoFila(icono: "person.fill.checkmark", color: ColorModulo.morado, titulo: edad)
            }
            whatsapp
        }
        .tarjeta(piel)
    }

    @ViewBuilder
    private var recinto: some View {
        if let nombre = evento.venueName, !nombre.isEmpty {
            if let url = CompraEnlaces.urlMaps(
                recinto: evento.venueName,
                ciudad: evento.city,
                latitud: evento.venueLat,
                longitud: evento.venueLng
            ) {
                Link(destination: url) {
                    EventoInfoFila(
                        icono: "mappin.and.ellipse",
                        color: ColorModulo.coral,
                        titulo: nombre,
                        detalle: detalleRecinto,
                        accion: "Cómo llegar"
                    )
                }
                .accessibilityHint("Abre el mapa")
            } else {
                EventoInfoFila(icono: "mappin.and.ellipse", color: ColorModulo.coral, titulo: nombre, detalle: detalleRecinto)
            }
        }
    }

    @ViewBuilder
    private var whatsapp: some View {
        if let url = CompraEnlaces.urlWhatsapp(numero: evento.supportWhatsapp, titulo: evento.title, inicio: evento.startsAt) {
            Link(destination: url) {
                EventoInfoFila(
                    icono: "message.fill",
                    color: ColorModulo.verde,
                    titulo: "¿Dudas? Escríbenos por WhatsApp",
                    detalle: "Te contesta el equipo del evento.",
                    accion: "Abrir"
                )
            }
        }
    }
}

// MARK: Artistas

struct EventoArtistas: View {
    @Environment(\.piel) private var piel
    let artistas: [ArtistaRef]

    var body: some View {
        if !artistas.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                Text("Con".uppercased())
                    .font(Tipografia.titulo(22))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                VStack(spacing: 0) {
                    ForEach(artistas, id: \.slug) { (artista: ArtistaRef) in
                        NavigationLink {
                            ArtistaView(slug: artista.slug)
                        } label: {
                            EventoArtistaFila(artista: artista)
                        }
                        .buttonStyle(EstiloPresionado())
                    }
                }
                .tarjeta(piel, relleno: 8)
            }
        }
    }
}

struct EventoArtistaFila: View {
    @Environment(\.piel) private var piel
    let artista: ArtistaRef

    private var detalle: String? {
        var partes: [String] = []
        if (artista.role ?? "").uppercased() == "HEADLINER" { partes.append("Estelar") }
        if let genero = artista.genre, !genero.isEmpty { partes.append(genero) }
        return partes.isEmpty ? nil : partes.joined(separator: " · ")
    }

    var body: some View {
        HStack(spacing: 12) {
            FotoArtista(ruta: artista.image, lado: 48)
            VStack(alignment: .leading, spacing: 2) {
                Text(artista.name)
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(piel.tinta)
                if let detalle {
                    Text(detalle)
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Image(systemName: "chevron.right")
                .font(.system(size: 13, weight: .bold))
                .foregroundStyle(piel.acento)
                .accessibilityHidden(true)
        }
        .padding(.horizontal, 8)
        .frame(minHeight: 56)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre la página del artista")
    }
}

/// Foto redonda de un artista; sin foto, un ícono de color sobre la tinta de la marca.
struct FotoArtista: View {
    @Environment(\.piel) private var piel
    let ruta: String?
    let lado: CGFloat

    var body: some View {
        ZStack {
            Circle().fill(piel.destacado)
            Image(systemName: "person.fill")
                .font(.system(size: lado * 0.42, weight: .semibold))
                .foregroundStyle(piel.acento)
                .accessibilityHidden(true)
            if let url = enlaceSeguro(ruta) ?? Configuracion.urlImagen(ruta) {
                AsyncImage(url: url) { (fase: AsyncImagePhase) in
                    switch fase {
                    case .success(let imagen):
                        imagen.resizable().scaledToFill()
                    default:
                        Color.clear
                    }
                }
            }
        }
        .frame(width: lado, height: lado)
        .clipShape(Circle())
    }
}

// MARK: Reventa

struct EventoReventa: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo

    var body: some View {
        if evento.allowResale {
            NavigationLink {
                ReventaView(eventId: evento.id, tituloEvento: evento.title)
            } label: {
                HStack(spacing: 12) {
                    IconoCuadro(sistema: "arrow.triangle.2.circlepath", color: ColorModulo.turquesa, lado: 40)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Comprar en reventa")
                            .font(Tipografia.texto(16, .semibold))
                            .foregroundStyle(piel.tinta)
                        Text("Boletos de otros compradores, verificados, con QR nuevo al comprar.")
                            .font(Tipografia.texto(13))
                            .foregroundStyle(piel.tintaSuave)
                            .multilineTextAlignment(.leading)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(piel.acento)
                        .accessibilityHidden(true)
                }
                .frame(minHeight: 44)
                .tarjeta(piel)
            }
            .buttonStyle(EstiloPresionado())
        }
    }
}
