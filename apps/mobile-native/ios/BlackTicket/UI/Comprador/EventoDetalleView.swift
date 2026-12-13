import SwiftUI

/// Ficha del evento: cartel, datos, artistas, zonas y el botón para apartar.
/// Si el evento tiene fila virtual, primero se espera turno (no se puede apartar sin pase).
@MainActor
struct EventoDetalleView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @State private var modelo: EventoModelo

    init(slug: String, ofertaSugerida: String? = nil) {
        _modelo = State(initialValue: EventoModelo(slug: slug, ofertaSugerida: ofertaSugerida))
    }

    var body: some View {
        contenido
            .background(piel.fondo.ignoresSafeArea())
            .navigationTitle("Evento")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(piel.fondo, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { botonCompartir }
            }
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
@MainActor
struct EventoContenido: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Bindable var modelo: EventoModelo
    let evento: EventoCatalogo
    @State private var espera: EsperaPeticion?

    private var puedeElegir: Bool {
        if case .libre = modelo.fila { return true }
        return false
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                EventoEncabezado(evento: evento)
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
                            pedirEspera: { (oferta: Oferta?) in espera = EsperaPeticion(oferta: oferta) }
                        )
                    }
                    EventoReventa(evento: evento)
                }
                .padding(.horizontal, Esp.margen)
                .padding(.top, Esp.s)
                .padding(.bottom, Esp.l)
            }
            // La ficha es una columna centrada de 720 pt: en iPad y en iPhone acostado no se estira de lado a lado.
            .compradorAnchoLegible(Adaptable.anchoPanel)
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await modelo.cargar(api: sesion.comprador) }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            EventoBarraAccion(modelo: modelo, evento: evento)
        }
        .sheet(item: $espera) { (peticion: EsperaPeticion) in
            EventoListaEsperaHoja(evento: evento, oferta: peticion.oferta, cantidad: modelo.cantidad)
        }
    }
}

// MARK: Encabezado

struct EventoEncabezado: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Color.clear
                .frame(maxWidth: .infinity)
                .frame(height: 250)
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
                if grande, let accion {
                    Text(accion + " ↗")
                        .font(Tipografia.texto(13, .semibold))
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
