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
    /// Sistema v2: el cartel va a sangre y los botones flotan sobre él; la barra de navegación del sistema se oculta
    /// (lo decide `EventoContenido`, que sabe cómo se reparte la ficha).
    @State private var conHeroe = false
    /// El arte ya salió de la pantalla: los botones de arriba van sobre la franja clara (blancos con ícono de tinta), no de vidrio.
    @State private var plegada = false
    /// Tableta o teléfono acostado (v4, pantalla 91): la ficha trae sus propios botones de arriba, así que la barra del sistema se oculta.
    @State private var conTabletaV4 = false
    @Environment(\.dismiss) private var cerrar
    /// Otra fecha del mismo evento que el comprador eligió en «Elige tu fecha»: se abre su ficha encima.
    @State private var otraFecha: String?

    /// `ofertaSugerida` y `cantidadSugerida` vienen del aviso de la lista de espera: la ficha abre con esa zona y esos
    /// boletos elegidos, y la compra sigue el flujo de siempre (con «¿Quiénes van?»).
    init(slug: String, ofertaSugerida: String? = nil, cantidadSugerida: Int? = nil) {
        _modelo = State(
            initialValue: EventoModelo(slug: slug, ofertaSugerida: ofertaSugerida, cantidadSugerida: cantidadSugerida)
        )
    }

    var body: some View {
        contenido
            // Teléfono vertical (sistema v4): el fondo es el de Marfil o Noche del v4; el resto de las pantallas conserva el suyo.
            .background(((conHeroe || conTabletaV4) ? piel.v4.bg : piel.fondo).ignoresSafeArea())
            // El detalle va a pantalla completa: sin la barra de pestañas, la barra de compra queda sola abajo (COMP-02).
            .ocultaBarraInferior()
            .navigationTitle(modelo.evento?.title ?? "Evento")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(piel.fondo, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbar((conHeroe || conTabletaV4) ? .hidden : .visible, for: .navigationBar)
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    botonAsistente
                    botonCompartir
                }
            }
            .background { if conHeroe || conTabletaV4 { HabilitarGestoDeVolver() } }
            .overlay(alignment: .top) {
                if conHeroe, let evento = modelo.evento {
                    V4EventoBarraSuperior(
                        evento: evento, conAsistente: asistenteActivo, plegada: plegada,
                        alVolver: { cerrar() }, alAsistente: { verAsistente = true }
                    )
                    .padding(.top, Esp.mini)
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
            .navigationDestination(item: $otraFecha) { (slug: String) in EventoDetalleView(slug: slug) }
            .navigationDestination(item: $modelo.irAPago) { (apartado: CompraApartado) in
                CheckoutView(
                    apartado: apartado,
                    rechazos: modelo.rechazos,
                    alCrearOrden: { modelo.apartadoConsumido() },
                    alTerminar: { modelo.pagoTerminado() },
                    alVencer: { modelo.apartadoVencido() },
                    alElegirDeNuevo: { modelo.olvidarApartado() },
                    alSoltarse: { modelo.apartadoConsumido() }
                )
            }
            // «Mejor lugar» sin lugares juntos: se avisa antes de pagar. Al cerrarse la hoja se atiende lo que se eligió.
            .sheet(item: $modelo.sinJuntos, onDismiss: { _ = modelo.atenderDecisionDelAviso() }) { (pendiente: SinJuntos) in
                V4SinJuntosHoja(
                    pendiente: pendiente,
                    alContinuar: { modelo.continuarSinJuntos() },
                    alOtraZona: { modelo.buscarOtraZona() }
                )
            }
            // Salir de la ficha con el aviso abierto suelta los lugares (si no, quedarían apartados hasta vencer).
            .onDisappear { modelo.liberarSinJuntosSiHay() }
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
            EventoContenido(
                modelo: modelo, evento: evento,
                alHeroe: { (activo: Bool) in conHeroe = activo },
                alPlegar: { (valor: Bool) in plegada = valor },
                alTableta: { (activo: Bool) in conTabletaV4 = activo },
                alVolver: { cerrar() },
                alAsistente: { verAsistente = true },
                alElegirFecha: { (slug: String) in otraFecha = slug },
                conAsistente: asistenteActivo
            )
        }
    }

    /// «Preguntar sobre este evento»: discreto, a la izquierda de Compartir, y solo con el asistente encendido.
    @ViewBuilder
    private var botonAsistente: some View {
        if asistenteActivo, modelo.evento != nil {
            Button {
                verAsistente = true
            } label: {
                IconoBT("sparkles", tam: 19)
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
                IconoBT("square.and.arrow.up", tam: 19)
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
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @Bindable var modelo: EventoModelo
    let evento: EventoCatalogo
    /// Avisa a la pantalla si la ficha se dibuja con el cartel a sangre (sistema v2): ella oculta la barra de navegación.
    var alHeroe: (Bool) -> Void = { _ in }
    /// Avisa cuándo el arte sale de la pantalla (y la franja clara toma su lugar) y cuándo vuelve.
    var alPlegar: (Bool) -> Void = { _ in }
    /// Avisa cuándo la ficha se dibuja en tableta o con el teléfono acostado (v4): ella oculta la barra de navegación y pone sus botones.
    var alTableta: (Bool) -> Void = { _ in }
    /// «Volver» y «Preguntar sobre este evento» de los botones de arriba que la ficha de tableta lleva dentro.
    var alVolver: () -> Void = {}
    var alAsistente: () -> Void = {}
    /// Otra fecha del mismo evento (su slug), elegida en «Elige tu fecha».
    var alElegirFecha: (String) -> Void = { _ in }
    /// El asistente está encendido: hay un botón de vidrio más a la derecha (el título de la franja le deja su lugar).
    var conAsistente = false
    @State private var espera: EsperaPeticion?
    /// El mapa a pantalla completa (teléfono vertical): «Ver el mapa en pantalla completa» bajo el plano.
    @State private var mapaCompleto = false
    @State private var medida: CGSize = .zero
    /// «Elegir boletos» de la barra de abajo: cada toque lleva al mapa (o a la lista de zonas).
    @State private var pulsoElegirBoletos = 0
    /// El cartel ya salió de la pantalla: aparece la franja de arriba (con el título) tras los botones de vidrio.
    @State private var heroeFuera = false
    /// Dónde termina el cartel en la pantalla (y global, en pt) mientras la franja ya está puesta pero el cartel todavía asoma bajo
    /// ella: la franja baja hasta ahí para tapar ese resto (en Marfil quedaba una cinta negra de ~10 pt bajo la franja).
    @State private var bajoDelHeroe: CGFloat = 0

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

    /// Cómo se reparte la ficha con mapa según el tamaño de la ventana, la clase de tamaño y la letra (`DisposicionMapa`): una
    /// columna, una columna con el plano fijo (letra grande), dos paneles en iPad o dos paneles con el teléfono acostado.
    private var disposicion: DisposicionMapa {
        DisposicionMapa.calcular(
            ancho: Double(medida.width), alto: Double(medida.height),
            claseCompacta: claseVertical == .compact,
            escalaLetra: Double(Adaptable.escalaDeLetra(tamanoLetra))
        )
    }

    /// El cartel a sangre (v2) solo en la columna del teléfono vertical: con dos paneles o dos columnas los botones flotantes
    /// taparían el mapa, así que ahí se queda la barra de navegación del sistema.
    private var usaHeroe: Bool {
        guard piel.v2, medida.width > 0, medida.width < Adaptable.corteMedia else { return false }
        if disposicionV4 != nil { return false }
        if conPanelDeMapa || columnasSinMapa { return false }
        if mapaALaVista && disposicion.modo == .columnaLetraGrande { return false }
        return true
    }

    /// Alto del cartel a sangre: la mitad de la pantalla, entre 380 y 480 pt, contando la barra de estado.
    private var altoHeroe: CGFloat {
        min(max(medida.height * 0.5, 380), 480)
    }

    /// La portada de la ficha ES el recinto en 3D (maqueta 02): teléfono vertical con el sistema v2, mapa a la vista y 3D disponible.
    /// Si el 3D no abre o se ve en negro, `prefierePlano` se enciende solo y la ficha vuelve al cartel y al plano: nunca un cuadro negro.
    private var conEscena3D: Bool {
        usaHeroe && mapaALaVista && modelo.vista3D.ofrece && !modelo.vista3D.prefierePlano
    }

    /// Alto de la escena 3D de la portada (sin la franja de los botones de vidrio): el 42 % de la pantalla, entre 300 y 420 pt.
    private var altoEscena3D: CGFloat {
        min(max(medida.height * 0.42, 300), 420)
    }

    /// La escena de la portada ya salió de la pantalla (su borde de abajo quedó bajo los botones de vidrio): aparece la franja de arriba.
    private func medirEscena3D(_ bajo: CGFloat) {
        let fuera: Bool = usaHeroe && bajo < superiorDelHeroe + 64
        if fuera != heroeFuera { heroeFuera = fuera }
        if fuera, bajo.rounded() != bajoDelHeroe { bajoDelHeroe = bajo.rounded() }
    }

    private var superiorDelHeroe: CGFloat {
        MainActor.assumeIsolated { AreaSegura.arriba }
    }

    var body: some View {
        Group {
            if let disposicion = disposicionV4 {
                fichaV4(disposicion)
            } else if conPanelDeMapa {
                dosPaneles
            } else if columnasSinMapa {
                dosColumnasSinMapa
            } else if mapaALaVista && disposicion.modo == .columnaLetraGrande {
                columnaLetraGrande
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
        .onChange(of: usaHeroe, initial: true) { _, activo in alHeroe(activo) }
        .onChange(of: disposicionV4 != nil, initial: true) { _, activo in alTableta(activo) }
        .onChange(of: heroeFuera, initial: true) { _, fuera in alPlegar(fuera) }
        // Con el arte arriba, la hora y la batería van CLARAS (el arte es oscuro); al plegarse la franja es del color de la pantalla y
        // vuelven a la tinta. En Noche ya son claras. Con el mapa a pantalla completa abierto no se fuerza nada.
        .preferredColorScheme((usaHeroe && !heroeFuera && !mapaCompleto && !piel.oscura) ? ColorScheme.dark : nil)
        // Con el 3D de portada, la ficha lo abre ella (el mapa de abajo ya no está en la ficha para hacerlo).
        .task(id: conEscena3D && modelo.puedeVer3D) {
            guard conEscena3D, modelo.puedeVer3D else { return }
            modelo.abrir3DPorOmision(api: sesion.comprador, oscuro: piel.oscura)
        }
        .refreshable { await modelo.cargar(api: sesion.comprador) }
        .sheet(item: $espera) { (peticion: EsperaPeticion) in
            EventoListaEsperaHoja(
                evento: evento, oferta: peticion.oferta, cantidad: modelo.cantidad,
                alApuntarse: { modelo.apuntadoEnLaLista = true }
            )
        }
        // Mientras la pantalla completa está abierta, el visor 3D de la ficha se suelta; al volver se arma de nuevo, con un control NUEVO.
        // `onDismiss` avisa cuando la pantalla completa YA terminó de irse: el visor de la ficha nace con su tamaño real y no a mitad de la
        // animación (sin tamaño, o peleando el contexto WebGL con el visor que se desarma), que era lo que dejaba la ficha en «El 3D no se
        // dibujó bien en este teléfono». Sin relojes: no depende de lo rápido o lento que sea el teléfono.
        .fullScreenCover(isPresented: $mapaCompleto, onDismiss: { modelo.vista3D.fijarPantallaCompleta(false) }) {
            MapaPantallaCompleta(modelo: modelo, evento: evento)
        }
        .onChange(of: mapaCompleto) { _, abierta in
            if abierta { modelo.vista3D.fijarPantallaCompleta(true) }
        }
    }

    /// El mapa completo se puede abrir desde «Elegir lugares»: hay 3D en la ficha o el plano ya cargó.
    private var puedeAbrirMapaCompleto: Bool {
        mapaALaVista && (conEscena3D || modelo.mapaUi.fase == .listo)
    }

    // MARK: Una columna

    private var unaColumna: some View {
        ScrollViewReader { (lector: ScrollViewProxy) in
            unaColumnaConDesplazamiento
                .onChange(of: modelo.aperturasDeHoja) { _, _ in
                    // La tarjeta de la zona queda bajo el mapa: al tocar una zona (también una agotada) el mapa se pega arriba y
                    // la tarjeta, la leyenda y los controles caen en la misma pantalla (el alto del plano ya los cuenta).
                    if mapaALaVista { traerAlMapa(lector, destino: MapaDeFicha.idDelMapa, ancla: .top) }
                }
                .onChange(of: pulsoElegirBoletos + modelo.pulsoOtraZona) { _, _ in
                    // Teléfono vertical (v4): «Elegir lugares» abre el mapa a pantalla completa (donde se eligen zona y asientos).
                    if usaHeroe && puedeAbrirMapaCompleto {
                        mapaCompleto = true
                    } else {
                        // En v4 el mapa vive a pantalla completa: si todavía no cargó, «Elegir lugares» lleva a la lista de zonas.
                        traerAlMapa(lector, destino: (mapaALaVista && !usaHeroe) ? MapaDeFicha.idDelMapa : Self.idDeLasZonas, ancla: .top)
                    }
                }
        }
    }

    /// La lista de zonas dentro del scroll de la ficha (a donde lleva «Elegir boletos» cuando el recinto no tiene mapa).
    static let idDeLasZonas: String = "ficha-zonas"

    /// Desplaza la ficha hasta `destino` sin dejar el cartel del evento cortado a la mitad (MAPA-R5-03): siempre se pega el
    /// mapa arriba; el cartel sale entero de la pantalla en vez de quedar como una tira.
    private func traerAlMapa(_ lector: ScrollViewProxy, destino: String, ancla: UnitPoint) {
        let animar: Bool = !sinMovimiento
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 140_000_000)
            if animar {
                withAnimation(.easeOut(duration: 0.25)) { lector.scrollTo(destino, anchor: ancla) }
            } else {
                lector.scrollTo(destino, anchor: ancla)
            }
        }
    }

    private var unaColumnaConDesplazamiento: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if usaHeroe {
                    // v4: el arte a sangre con el título; cuándo y dónde, «Elige tu lugar» con la escena del recinto y sus zonas, y debajo
                    // lo de siempre (zonas con cantidad y código, datos, artistas, reventa).
                    V4EventoCabecera(evento: evento, alto: altoHeroeV4, superior: superiorDelHeroe, ancho: medida.width)
                        .background { vigiaDelCartel }
                    cuerpoV4
                } else if mapaALaVista {
                    // Cartel bajo, una línea de cuándo y dónde y el MAPA en la primera pantalla; la información completa
                    // baja debajo de la lista de zonas (MAPA-R3-03).
                    EventoEncabezadoCompacto(evento: evento)
                    cuerpoConMapa(altoMapa: CGFloat(disposicion.altoPlano ?? Double(altoMapaFicha)))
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
        .overlay(alignment: .top) { if usaHeroe { franjaSuperior } }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if usaHeroe {
                V4EventoBarraAccion(modelo: modelo, evento: evento, alElegirLugares: { pulsoElegirBoletos += 1 })
            } else {
                EventoBarraAccion(modelo: modelo, evento: evento, alElegirBoletos: { pulsoElegirBoletos += 1 })
            }
        }
    }

    /// Hay algo que decir entre la tarjeta de cuándo y dónde y el recinto: cambio de fecha o cancelación, información de respaldo, o la
    /// fila virtual (la de «Es tu turno» o la que espera).
    private var hayAvisosDeLaFicha: Bool {
        AvisoDeEventoLogica.de(ficha: evento) != nil || modelo.avisoRefresco != nil || !puedeElegir || modelo.conFila
    }

    /// Alto del arte de la ficha v4: casi dos tercios de la pantalla, contando la barra de estado; la tarjeta de fecha asoma.
    private var altoHeroeV4: CGFloat {
        min(max((medida.height + superiorDelHeroe) * 0.60, 460), 600)
    }

    /// Lo de debajo del arte en la ficha v4. Cada pieza de siempre sigue aquí: avisos, fila virtual, zonas (cantidad, modo, código de
    /// preventa, lista de espera), datos, artistas y reventa.
    private var cuerpoV4: some View {
        VStack(alignment: .leading, spacing: V4Espacio.seccion) {
            V4EventoInfo(evento: evento)
                // Montada sobre el borde de la foto.
                .padding(.horizontal, V4Espacio.s4 - V4Espacio.margen)
            if FechasDelEvento.hayVarias(evento) { V4EventoFechas(evento: evento, alElegir: alElegirFecha) }
            // Sin avisos, el bloque ni existe: antes dejaba un hueco de ~70 pt (dos separaciones de sección y una interna) entre la
            // tarjeta de cuándo y dónde y «Elige tu lugar».
            if hayAvisosDeLaFicha {
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    EventoAvisoDeCambio(evento: evento)
                    if let aviso = modelo.avisoRefresco {
                        BannerAviso(texto: aviso + " Se muestra la última información.", tipo: .aviso)
                    }
                    EventoFilaView(modelo: modelo)
                }
            }
            if mapaALaVista {
                V4EventoRecinto(
                    modelo: modelo, evento: evento, alAbrirMapa: { if puedeAbrirMapaCompleto { mapaCompleto = true } }, conLeyenda: false)
                EventoZonasView(
                    modelo: modelo,
                    evento: evento,
                    altoMapa: nil,
                    mapaAparte: true,
                    pedirEspera: { (oferta: Oferta?) in espera = EsperaPeticion(oferta: oferta) }
                )
                .id(Self.idDeLasZonas)
            } else if puedeElegir {
                EventoZonasView(
                    modelo: modelo,
                    evento: evento,
                    altoMapa: altoDelMapa,
                    conTarjetaDelMapa: false,
                    pedirEspera: { (oferta: Oferta?) in espera = EsperaPeticion(oferta: oferta) }
                )
                .id(Self.idDeLasZonas)
            }
            EventoDatos(evento: evento, parte: .resto)
            EventoArtistas(artistas: evento.artists)
            EventoReventa(evento: evento)
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, -V4EventoCabecera.solape)
        .padding(.bottom, V4Espacio.s8)
        // Las barras de color de las zonas son las del evento.
        .environment(\.v4Tinte, V4Tinte(evento: evento, oscuro: piel.v4.oscuro))
    }

    /// Mide dónde termina el cartel en la pantalla (espacio global, sin línea base que recordar): cuando su borde de abajo ya
    /// quedó bajo la barra de estado, el cartel salió y aparece la franja. `initial` lee la posición de reposo al montarse.
    private var vigiaDelCartel: some View {
        GeometryReader { (g: GeometryProxy) in
            Color.clear
                .onChange(of: g.frame(in: .global).maxY - V4EventoCabecera.solape, initial: true) { _, bajo in
                    // El título del cartel mide ~130 pt y vive al pie: la franja tiene que estar ANTES de que llegue a los botones de vidrio.
                    let fuera: Bool = usaHeroe && bajo < superiorDelHeroe + 140
                    if fuera != heroeFuera { heroeFuera = fuera }
                    // Solo mientras asoma (unos 80 pt de desplazamiento) y de punto en punto: no redibuja la pantalla en cada cuadro.
                    if fuera, bajo.rounded() != bajoDelHeroe { bajoDelHeroe = bajo.rounded() }
                }
        }
    }

    /// Con el cartel fuera de la pantalla, los botones de vidrio y la hora ya no flotan sobre el contenido (tapaban el ícono de la
    /// fecha y el título del cartel pasaba bajo el reloj): una franja del color de la pantalla, con el título del evento al centro.
    private var franjaSuperior: some View {
        let c: V4Colores = piel.v4
        let base: CGFloat = superiorDelHeroe + Esp.mini + 48 + Esp.s
        // Hasta donde llega el cartel mientras todavía asoma bajo la franja (nunca menos que la franja, nunca más que donde empieza
        // a mostrarse); el título y la línea no se mueven: el título va a su sitio de siempre y la línea cierra el conjunto.
        let cubre: CGFloat = max(base, min(bajoDelHeroe, superiorDelHeroe + 140))
        return ZStack(alignment: .top) {
            Rectangle().fill(c.bg)
            // El título se queda entre el botón de volver (a la izquierda) y los botones de vidrio de la derecha (guardar y compartir, y el
            // asistente si está): antes tenía 72 pt a cada lado y el corazón le tapaba el final («Concierto de Prueba 202»).
            Text(evento.title)
                .font(Font.custom(V4Fuente.anchoSemibold, size: 17, relativeTo: .headline))
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.leading, FranjaDeFicha.margenIzquierdo)
                .padding(.trailing, FranjaDeFicha.margenDerecho(botones: conAsistente ? 3 : 2))
                .frame(height: 48)
                .padding(.top, superiorDelHeroe + Esp.mini)
            Rectangle().fill(c.line).frame(height: 1)
                .frame(maxHeight: .infinity, alignment: .bottom)
        }
        .frame(height: cubre)
        .padding(.top, -superiorDelHeroe)
        .opacity(heroeFuera ? 1 : 0)
        .animation(sinMovimiento ? nil : .easeOut(duration: 0.18), value: heroeFuera)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    // MARK: Tableta y teléfono acostado (v4, pantalla 91)

    /// La ficha en tableta o con el teléfono acostado, en el sistema v4 (maquetas 91): `nil` en el teléfono vertical, con letra grande
    /// o sin el sistema v2 (ahí siguen la columna y los paneles de siempre).
    private var disposicionV4: V4EventoDisposicion? {
        guard piel.v2, !Adaptable.esLetraGrande(tamanoLetra) else { return nil }
        return V4EventoDisposicion.para(ancho: medida.width, alto: medida.height)
    }

    /// «Elegir lugares»: abre el mapa a pantalla completa (donde se eligen zona y asientos); si el mapa todavía no cargó o el recinto no
    /// tiene, lleva a la lista de zonas.
    private func elegirLugaresV4() {
        if puedeAbrirMapaCompleto {
            mapaCompleto = true
        } else {
            pulsoElegirBoletos += 1
        }
    }

    @ViewBuilder
    private func fichaV4(_ disposicion: V4EventoDisposicion) -> some View {
        Group {
            switch disposicion {
            case .tabletaVertical:
                columnaTabletaV4
            case .tabletaHorizontal, .telefonoAcostado:
                panelesV4(disposicion)
            }
        }
        .environment(\.v4Tinte, V4Tinte(evento: evento, oscuro: piel.v4.oscuro))
        .background(piel.v4.bg.ignoresSafeArea())
    }

    /// Los avisos entre cuándo y dónde y el recinto (cambio de fecha, información de respaldo, fila virtual): los mismos del teléfono.
    @ViewBuilder
    private var avisosV4: some View {
        if hayAvisosDeLaFicha {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                EventoAvisoDeCambio(evento: evento)
                if let aviso = modelo.avisoRefresco {
                    BannerAviso(texto: aviso + " Se muestra la última información.", tipo: .aviso)
                }
                EventoFilaView(modelo: modelo)
            }
        }
    }

    /// Las zonas con su precio y lo que sigue de la ficha (datos, artistas, reventa): lo mismo que en el teléfono, en la columna de datos.
    @ViewBuilder
    private var zonasYRestoV4: some View {
        if mapaALaVista {
            EventoZonasView(
                modelo: modelo, evento: evento, altoMapa: nil, mapaAparte: true,
                pedirEspera: { (oferta: Oferta?) in espera = EsperaPeticion(oferta: oferta) }
            )
            .id(Self.idDeLasZonas)
        } else if puedeElegir {
            EventoZonasView(
                modelo: modelo, evento: evento, altoMapa: altoDelMapa, conTarjetaDelMapa: false,
                pedirEspera: { (oferta: Oferta?) in espera = EsperaPeticion(oferta: oferta) }
            )
            .id(Self.idDeLasZonas)
        }
        EventoDatos(evento: evento, parte: .resto)
        EventoArtistas(artistas: evento.artists)
        EventoReventa(evento: evento)
    }

    /// Tableta horizontal y teléfono acostado: a la izquierda el recinto (tableta) o el cartel (teléfono); a la derecha, los botones, el
    /// título, cuándo y dónde, las zonas y la barra de compra.
    private func panelesV4(_ disposicion: V4EventoDisposicion) -> some View {
        let acostado: Bool = disposicion == .telefonoAcostado
        let derecha: CGFloat = V4EventoDisposicion.anchoDeDatos(disposicion, ancho: medida.width)
        let anchoCartel: CGFloat = V4EventoDisposicion.anchoDelCartel(ancho: medida.width)
        let altoEscena: CGFloat = V4EventoDisposicion.altoDeLaEscena(alto: medida.height, vertical: false)
        let conRecinto: Bool = !acostado && mapaALaVista
        return HStack(alignment: .top, spacing: V4Espacio.s5) {
            Group {
                if conRecinto {
                    ScrollView {
                        V4EventoRecinto(
                            modelo: modelo, evento: evento,
                            alAbrirMapa: { if puedeAbrirMapaCompleto { mapaCompleto = true } },
                            altoEscena: altoEscena
                        )
                        .padding(.bottom, V4Espacio.s4)
                    }
                    .scrollIndicators(.hidden)
                    .frame(maxWidth: .infinity)
                } else {
                    V4EventoCartelLateral(evento: evento, ancho: anchoCartel)
                        .overlay(alignment: .topLeading) {
                            if acostado {
                                V4EventoBarraSuperior(
                                    evento: evento, conAsistente: false, conAcciones: false, margen: V4Espacio.s2,
                                    alVolver: alVolver, alAsistente: alAsistente
                                )
                                .padding(.top, V4Espacio.s2)
                            }
                        }
                        .frame(width: acostado ? anchoCartel : nil)
                        .frame(maxWidth: acostado ? nil : CGFloat.infinity)
                        .padding(.bottom, V4Espacio.s4)
                }
            }
            VStack(spacing: 0) {
                V4EventoBarraSuperior(
                    evento: evento, conAsistente: conAsistente, plegada: true, conVolver: !acostado, margen: 0,
                    alVolver: alVolver, alAsistente: alAsistente
                )
                ScrollViewReader { (lector: ScrollViewProxy) in
                    ScrollView {
                        VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                            V4EventoTitular(
                                evento: evento,
                                miniatura: conRecinto ? CGSize(width: 88, height: 118) : nil,
                                rol: V4Rol.titulo
                            )
                            V4EventoInfo(evento: evento)
                            if FechasDelEvento.hayVarias(evento) { V4EventoFechas(evento: evento, alElegir: alElegirFecha) }
                            avisosV4
                            zonasYRestoV4
                        }
                        .padding(.top, V4Espacio.s3)
                        .padding(.bottom, V4Espacio.s6)
                    }
                    .scrollIndicators(.hidden)
                    .onChange(of: pulsoElegirBoletos + modelo.pulsoOtraZona) { _, _ in
                        traerAlMapa(lector, destino: Self.idDeLasZonas, ancla: .top)
                    }
                }
                V4EventoBarraAccion(modelo: modelo, evento: evento, alElegirLugares: { elegirLugaresV4() })
                    .padding(.horizontal, -V4Espacio.s4)
            }
            .frame(width: derecha)
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s2)
    }

    /// Tableta vertical: una sola columna centrada (la banda con el cartel, el título con los botones, cuándo y dónde, el recinto y las
    /// zonas), con la barra de compra abajo.
    private var columnaTabletaV4: some View {
        let ancho: CGFloat = min(medida.width, 840)
        let botones: CGFloat = CGFloat(conAsistente ? 3 : 2) * V4Espacio.toque + CGFloat(conAsistente ? 2 : 1) * V4Espacio.s1
        return VStack(spacing: 0) {
            ScrollViewReader { (lector: ScrollViewProxy) in
                ScrollView {
                    VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                        V4EventoBanda(evento: evento, ancho: ancho)
                            .overlay(alignment: .topLeading) {
                                V4EventoBarraSuperior(
                                    evento: evento, conAsistente: false, conAcciones: false, margen: V4Espacio.s3,
                                    alVolver: alVolver, alAsistente: alAsistente
                                )
                                .padding(.top, V4Espacio.s3)
                            }
                        HStack(alignment: .top, spacing: V4Espacio.s3) {
                            V4EventoTitular(evento: evento, rol: V4Rol.display)
                            V4EventoBarraSuperior(
                                evento: evento, conAsistente: conAsistente, plegada: true, conVolver: false, margen: 0,
                                alVolver: alVolver, alAsistente: alAsistente
                            )
                            .frame(width: botones)
                        }
                        V4EventoInfo(evento: evento)
                        if FechasDelEvento.hayVarias(evento) { V4EventoFechas(evento: evento, alElegir: alElegirFecha) }
                        avisosV4
                        if mapaALaVista {
                            V4EventoRecinto(
                                modelo: modelo, evento: evento,
                                alAbrirMapa: { if puedeAbrirMapaCompleto { mapaCompleto = true } },
                                altoEscena: V4EventoDisposicion.altoDeLaEscena(alto: medida.height, vertical: true)
                            )
                        }
                        zonasYRestoV4
                    }
                    .padding(.horizontal, V4Espacio.margen)
                    .padding(.top, V4Espacio.s2)
                    .padding(.bottom, V4Espacio.s6)
                    .frame(maxWidth: ancho)
                    .frame(maxWidth: .infinity)
                }
                .scrollIndicators(.hidden)
                // La barra de estado queda limpia: lo que se desliza se corta bajo ella (sin esto el título y el plano pasaban por detrás
                // del reloj en el iPad vertical).
                .safeAreaInset(edge: .top, spacing: 0) {
                    Color.clear.frame(height: 0).background(piel.v4.bg)
                }
                .onChange(of: pulsoElegirBoletos + modelo.pulsoOtraZona) { _, _ in
                    traerAlMapa(lector, destino: Self.idDeLasZonas, ancla: .top)
                }
            }
            V4EventoBarraAccion(modelo: modelo, evento: evento, alElegirLugares: { elegirLugaresV4() })
                .frame(maxWidth: ancho)
        }
    }

    // MARK: Una columna con letra grande

    /// Letra grande (sin ser de accesibilidad) en el teléfono y con el 40 % del alto libre debajo del plano y la barra
    /// (`DisposicionMapa.fijaElPlano`): el plano queda FIJO arriba, al 38 % del alto, con sus controles en una columna a un lado,
    /// y la tarjeta de la zona, la leyenda, la lista y los datos se desplazan debajo. Con letra de accesibilidad o con menos espacio
    /// libre el mapa NO se fija: entra en el scroll de `unaColumna` (misma altura de plano) para que la tarjeta, «Tus asientos»
    /// y la leyenda se lean enteros al desplazar (captura de CI de la ronda 7: AX5, mapa fijo al 55 % y rendija de 25 %).
    private var columnaLetraGrande: some View {
        ScrollViewReader { (lector: ScrollViewProxy) in
            VStack(spacing: 0) {
                MapaDeFicha(
                    modelo: modelo, alto: CGFloat(disposicion.altoPlano ?? 300), disposicion: disposicion,
                    pedirEspera: pedirEsperaDelMapa
                )
                .padding(.horizontal, Esp.margen)
                .padding(.vertical, Esp.s)
                .frame(maxWidth: Adaptable.anchoPanel)
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        PieDelMapaDeFicha(
                            modelo: modelo, conTarjeta: true, conLeyenda: true, tarjetaPrimero: true,
                            plegarLeyenda: disposicion.leyendaPlegada, pedirEspera: pedirEsperaDelMapa
                        )
                        EventoAvisoDeCambio(evento: evento)
                        if let aviso = modelo.avisoRefresco {
                            BannerAviso(texto: aviso + " Se muestra la última información.", tipo: .aviso)
                        }
                        EventoFilaView(modelo: modelo)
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
                    .frame(maxWidth: Adaptable.anchoPanel)
                    .frame(maxWidth: .infinity, alignment: .top)
                }
            }
            .onChange(of: modelo.aperturasDeHoja) { _, _ in
                traerAlMapa(lector, destino: MapaDeFicha.idDeLaHoja, ancla: .top)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            EventoBarraAccion(modelo: modelo, evento: evento, alElegirBoletos: { pulsoElegirBoletos += 1 })
        }
    }

    // MARK: Dos paneles

    /// iPad (vertical y horizontal) y teléfono acostado: el plano llena su panel de alto a alto. La tarjeta de la zona no vive
    /// bajo el plano (antes reservaba un hueco de 184 pt que dejaba un agujero negro): en iPad va fija arriba de la lista, en el
    /// panel de la derecha; con el teléfono acostado, al principio de lo que se desplaza a la derecha.
    private var dosPaneles: some View {
        let d: DisposicionMapa = disposicion
        return HStack(alignment: .top, spacing: 0) {
            MapaDeFicha(modelo: modelo, disposicion: d, pedirEspera: pedirEsperaDelMapa)
                .padding(.leading, Esp.margen)
                .padding(.trailing, Esp.s)
                .padding(.vertical, Esp.s)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            VStack(spacing: 0) {
                if d.modo == .panelesTableta && modelo.mapaPanel.pastilla != nil {
                    PieDelMapaDeFicha(modelo: modelo, conTarjeta: true, conLeyenda: false, pedirEspera: pedirEsperaDelMapa)
                        .padding(.horizontal, Esp.margen)
                        .padding(.vertical, Esp.s)
                }
                ScrollViewReader { (lector: ScrollViewProxy) in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 0) {
                            if d.modo == .panelesTelefono {
                                PieDelMapaDeFicha(
                                    modelo: modelo, conTarjeta: true, conLeyenda: true, tarjetaPrimero: true,
                                    pedirEspera: pedirEsperaDelMapa
                                )
                                .padding(.horizontal, Esp.margen)
                                .padding(.top, Esp.s)
                            }
                            EventoEncabezado(evento: evento, altoCartel: 150)
                            cuerpo(altoMapa: nil, conTarjetaDelMapa: d.modo == .panelesTableta)
                        }
                    }
                    .onChange(of: modelo.eleccionDelMapa) { _, _ in
                        // La zona se tocó en el mapa: en iPad la lista la trae a la vista. Con el teléfono acostado el panel
                        // enseña la tarjeta de la zona, no la fila.
                        if d.modo == .panelesTableta { irALaZona(modelo.ofertaId, lector: lector) }
                    }
                    .onChange(of: modelo.aperturasDeHoja) { _, _ in
                        if d.modo == .panelesTelefono {
                            traerAlMapa(lector, destino: MapaDeFicha.idDeLaHoja, ancla: .top)
                        }
                    }
                }
                EventoBarraAccion(modelo: modelo, evento: evento, alElegirBoletos: { pulsoElegirBoletos += 1 })
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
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
                        EventoAvisoDeCambio(evento: evento)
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
                EventoBarraAccion(modelo: modelo, evento: evento, alElegirBoletos: { pulsoElegirBoletos += 1 })
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    /// La zona se tocó en el mapa: la lista la trae a la vista (si se eligió en la lista, ya está a la vista). La fila se pega ARRIBA
    /// de lo que se desplaza (R5-03, 7b): centrada, el cartel del evento quedaba cortado como una tira bajo la tarjeta fija de la
    /// zona en iPad; pegada arriba, el cartel sale entero de la vista (y la fila, con su nivel abierto, tiene todo el alto debajo).
    private func irALaZona(_ id: String?, lector: ScrollViewProxy) {
        guard let id else { return }
        let animar: Bool = !sinMovimiento
        Task { @MainActor in
            // El nivel de la zona se abre con la misma elección: se espera a que exista su fila.
            try? await Task.sleep(nanoseconds: 260_000_000)
            if animar {
                withAnimation(.easeOut(duration: 0.3)) { lector.scrollTo(EventoZonasView.idDeFila(id), anchor: .top) }
            } else {
                lector.scrollTo(EventoZonasView.idDeFila(id), anchor: .top)
            }
        }
    }

    // MARK: Lo de debajo del cartel

    /// Con mapa en una columna: el mapa primero (con su hoja y sus controles), luego la lista de zonas con cantidad y
    /// código, y al final los datos completos del evento, los artistas y la reventa.
    private func cuerpoConMapa(altoMapa: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            if usaHeroe && !conEscena3D { EventoDatos(evento: evento, parte: .cuandoDonde) }
            if FechasDelEvento.hayVarias(evento) { V4EventoFechas(evento: evento, alElegir: alElegirFecha) }
            EventoAvisoDeCambio(evento: evento)
            if let aviso = modelo.avisoRefresco {
                BannerAviso(texto: aviso + " Se muestra la última información.", tipo: .aviso)
            }
            EventoFilaView(modelo: modelo)
            // MAPA-R7-01: la disposición se pasa SIEMPRE. Sin ella el mapa usaba `.columnaBase` y, con letra grande o de accesibilidad,
            // la tarjeta seguía después de la leyenda (sin plegar) y «Elegir asientos» quedaba bajo la barra. Con letra normal la
            // disposición de una columna es igual a `.columnaBase` (banderas en `false`), así que iPhone vertical no cambia.
            if !conEscena3D {
                MapaDeFicha(modelo: modelo, alto: altoMapa, disposicion: disposicion, pedirEspera: pedirEsperaDelMapa)
                // Con teléfono vertical y letra normal, el mapa también se ve a pantalla completa, con la elección y la compra en una hoja
                // de tres alturas. Debajo del plano: no le quita alto al plano de la primera pantalla.
                if modelo.mapaUi.fase == .listo, disposicion.modo == .columna {
                    BotonMapaPantallaCompleta { mapaCompleto = true }
                }
            }
            EventoZonasView(
                modelo: modelo,
                evento: evento,
                altoMapa: nil,
                mapaAparte: true,
                pedirEspera: { (oferta: Oferta?) in espera = EsperaPeticion(oferta: oferta) }
            )
            .id(Self.idDeLasZonas)
            // Con el 3D de portada, cuándo y dónde (y «Seguir» al recinto) bajan aquí con el resto de los datos: nada se pierde.
            EventoDatos(evento: evento, parte: (usaHeroe && !conEscena3D) ? .resto : .todo)
            EventoArtistas(artistas: evento.artists)
            EventoReventa(evento: evento)
        }
        .padding(.horizontal, Esp.margen)
        .padding(.top, conEscena3D ? Esp.m : Esp.s)
        .padding(.bottom, Esp.l)
    }

    private func cuerpo(altoMapa: CGFloat?, conTarjetaDelMapa: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            if FechasDelEvento.hayVarias(evento) { V4EventoFechas(evento: evento, alElegir: alElegirFecha) }
            EventoAvisoDeCambio(evento: evento)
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
                    conTarjetaDelMapa: conTarjetaDelMapa,
                    pedirEspera: { (oferta: Oferta?) in espera = EsperaPeticion(oferta: oferta) }
                )
                .id(Self.idDeLasZonas)
            }
            EventoReventa(evento: evento)
        }
        .padding(.horizontal, Esp.margen)
        .padding(.top, Esp.s)
        .padding(.bottom, Esp.l)
    }
}

/// Cancelado o con nueva fecha: arriba del cuerpo de la ficha, antes de elegir nada.
struct EventoAvisoDeCambio: View {
    let evento: EventoCatalogo

    var body: some View {
        if let aviso = AvisoDeEventoLogica.de(ficha: evento) {
            AvisoDeEventoView(aviso: aviso)
        }
    }
}

// MARK: Encabezado compacto (con el mapa a la vista)

/// El cartel bajo de la ficha con mapa: 120 pt como mínimo (crece lo que pida el título, hasta tres renglones) con el
/// nombre del evento encima, y debajo UNA línea de cuándo y dónde. Así el mapa entra en la primera pantalla.
struct EventoEncabezadoCompacto: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo

    private var linea: String? {
        CompradorLogica.lineaCuandoYDonde(inicio: evento.startsAt, recinto: evento.venueName, ciudad: evento.city, zonaId: evento.timezone)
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
                        Insignia(texto: genero.capitalized, color: BtAccion.marca, tamano: 12)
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
    /// Clave del ícono 3D; sin ella, el plano.
    var modulo: String? = nil

    private var grande: Bool { Adaptable.esLetraGrande(tamano) }

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            if let modulo, V4IconoModulo.tieneImagen(modulo) {
                V4IconoModulo(modulo, lado: 38)
            } else {
                IconoCuadro(sistema: icono, color: color, lado: 38)
            }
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
                        IconoBT("arrow.up.right", tam: 14)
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
                IconoBT("arrow.up.right", tam: 14)
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(piel.acento)
                    .accessibilityHidden(true)
            }
        }
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
}

/// Las condiciones que escribió el organizador. Las largas salen en cuatro renglones, con «Leer todo».
struct EventoReembolsos: View {
    @Environment(\.piel) private var piel
    let texto: String
    @State private var completo = false

    private var largo: Bool { texto.count > 180 || texto.filter { (c: Character) -> Bool in c == "\n" }.count > 3 }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            V4IconoModulo("reembolsos", lado: 38)
            VStack(alignment: .leading, spacing: 2) {
                Text("Reembolsos")
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(piel.tinta)
                Text(texto)
                    .font(Tipografia.texto(14))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(largo && !completo ? 4 : nil)
                    .fixedSize(horizontal: false, vertical: true)
                if largo {
                    Button(completo ? "Leer menos" : "Leer todo") { completo.toggle() }
                        .font(Tipografia.texto(14, .semibold))
                        .foregroundStyle(piel.acento)
                        .frame(minHeight: 44)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

struct EventoDatos: View {
    /// Qué parte de la tarjeta de datos se dibuja: todo (lo de siempre), solo cuándo y dónde (v2: va ANTES del mapa) o el resto
    /// (taquilla, edad, WhatsApp: va al final).
    enum Parte { case todo, cuandoDonde, resto }

    @Environment(\.piel) private var piel
    let evento: EventoCatalogo
    var parte: Parte = .todo

    private var hayResto: Bool {
        let horario: Bool = !(evento.boxOfficeHours ?? "").isEmpty
        let edad: Bool = !(evento.ageSummary ?? "").isEmpty
        let wa: Bool = CompraEnlaces.urlWhatsapp(numero: evento.supportWhatsapp, titulo: evento.title, inicio: evento.startsAt, zonaId: evento.timezone) != nil
        return horario || edad || wa || evento.condicionesDeReembolso != nil
    }

    private var fecha: String {
        let larga = CompraTextos.primeraMayuscula(Formato.fechaLarga(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone)))
        return larga.isEmpty ? "Fecha por confirmar" : larga
    }

    private var hora: String? {
        // La hora del recinto, con «· hora de Cancún» detrás si no es la de la Ciudad de México.
        let texto = Formato.horaDelEvento(evento.startsAt, zonaId: evento.timezone, conNota: true)
        return texto.isEmpty ? nil : texto
    }

    /// «Av. Río Churubusco, Ciudad de México»: la dirección y, solo si la dirección no la trae ya, la ciudad.
    private var detalleRecinto: String? {
        CompradorLogica.direccionSinRepetir(evento.venueAddress, evento.city)
    }

    var body: some View {
        if parte == .resto && !hayResto {
            EmptyView()
        } else {
            VStack(alignment: .leading, spacing: 8) {
                if parte != .resto {
                    EventoInfoFila(icono: "calendar", color: BtAccion.marca, titulo: fecha, detalle: hora)
                    recinto
                    seguirRecinto
                }
                if parte != .cuandoDonde {
                    if let horario = evento.boxOfficeHours, !horario.isEmpty {
                        EventoInfoFila(icono: "clock.fill", color: BtAccion.marca, titulo: "Taquilla", detalle: horario, modulo: "taquilla")
                    }
                    if let edad = evento.ageSummary, !edad.isEmpty {
                        EventoInfoFila(icono: "person.fill.checkmark", color: BtAccion.marca, titulo: edad)
                    }
                    if let condiciones = evento.condicionesDeReembolso {
                        EventoReembolsos(texto: condiciones)
                    }
                    whatsapp
                }
            }
            .tarjeta(piel)
        }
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
                        color: BtAccion.marca,
                        titulo: nombre,
                        detalle: detalleRecinto,
                        accion: "Cómo llegar"
                    )
                }
                .accessibilityHint("Abre el mapa")
            } else {
                EventoInfoFila(icono: "mappin.and.ellipse", color: BtAccion.marca, titulo: nombre, detalle: detalleRecinto)
            }
        }
    }

    /// «Seguir» al recinto, debajo de su renglón y alineado con el texto (no con el ícono): te avisamos cuando anuncie fechas.
    @ViewBuilder
    private var seguirRecinto: some View {
        if let nombre = evento.venueName, !nombre.isEmpty, evento.venueId != nil || evento.venueSlug != nil {
            SeguirRecinto(nombre: nombre, idConocido: evento.venueId, slug: evento.venueSlug)
                .padding(.leading, 38 + 12)
        }
    }

    @ViewBuilder
    private var whatsapp: some View {
        if let url = CompraEnlaces.urlWhatsapp(numero: evento.supportWhatsapp, titulo: evento.title, inicio: evento.startsAt, zonaId: evento.timezone) {
            Link(destination: url) {
                EventoInfoFila(
                    icono: "message.fill",
                    color: BtAccion.marca,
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
                Text("Artistas")
                    .font(V4Rol.seccion.font)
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
            FotoArtista(ruta: artista.image, lado: 48, nombre: artista.name)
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
            IconoBT("chevron.right", tam: 14)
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
    /// Con el nombre, sin foto se ven sus iniciales y no una silueta igual para todos.
    var nombre: String? = nil
    /// Módulo cuyo color va detrás de las iniciales; `nil` = superficie neutra.
    var modulo: String? = nil

    var body: some View {
        ZStack {
            if let nombre, !nombre.isEmpty {
                Circle().fill(modulo.map { (m: String) -> AnyShapeStyle in AnyShapeStyle(V4Degradado.de(m)) } ?? AnyShapeStyle(piel.bt.surface3))
                Text(inicialesDe(nombre: nombre))
                    .font(.custom(V4Fuente.semibold, fixedSize: lado * 0.34))
                    .foregroundStyle(modulo == nil ? piel.tinta : Color.white)
                    .accessibilityHidden(true)
            } else {
                Circle().fill(piel.destacado)
                IconoBT("person.fill", tam: 22)
                    .font(.system(size: lado * 0.42, weight: .semibold))
                    .foregroundStyle(piel.acento)
                    .accessibilityHidden(true)
            }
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
        if evento.allowResale, piel.v2, V4EsperaLogica.todoAgotado(evento) {
            // Con todo agotado, la invitación a la reventa ya va en la tarjeta de «Agotado» (maqueta 86): aquí no se repite.
            EmptyView()
        } else if evento.allowResale, piel.v2 {
            NavigationLink {
                ReventaView(eventId: evento.id, tituloEvento: evento.title)
            } label: {
                V4Tarjeta(relleno: V4Espacio.s3) {
                    HStack(spacing: V4Espacio.s3) {
                        V4IconoModulo("reventa", lado: 40)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Comprar en reventa")
                                .font(V4Rol.fuerte.font)
                                .foregroundStyle(piel.v4.tx)
                            Text("Boletos de otros compradores, verificados, con QR nuevo al comprar.")
                                .font(Font.custom(V4Fuente.regular, size: 14, relativeTo: .footnote))
                                .foregroundStyle(piel.v4.tx2)
                                .multilineTextAlignment(.leading)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        V4Glifo("caret-right", .regular, tam: 16)
                            .foregroundStyle(piel.v4.tx3)
                            .accessibilityHidden(true)
                    }
                    .frame(minHeight: V4Espacio.toque)
                }
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        } else if evento.allowResale {
            NavigationLink {
                ReventaView(eventId: evento.id, tituloEvento: evento.title)
            } label: {
                HStack(spacing: 12) {
                    IconoCuadro(sistema: "arrow.triangle.2.circlepath", color: BtAccion.marca, lado: 40)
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
                    IconoBT("chevron.right", tam: 14)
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

/// Lo que mide la franja de arriba de la ficha con el cartel a sangre: dónde deja lugar a los botones de vidrio.
enum FranjaDeFicha {
    /// Lado de cada botón de vidrio y espacio entre ellos y con el borde (`EventoBotonVidrio`, `EventoBarraFlotante`).
    nonisolated static let botonDeVidrio: CGFloat = 48
    nonisolated static let separacion: CGFloat = 8

    /// Volver, a la izquierda: borde + botón + aire.
    nonisolated static var margenIzquierdo: CGFloat { separacion + botonDeVidrio + separacion }

    /// A la derecha: borde + los botones (guardar y compartir; con asistente, uno más) + aire. El título termina donde empiezan.
    nonisolated static func margenDerecho(botones: Int) -> CGFloat {
        let n = CGFloat(max(botones, 0))
        return separacion + n * botonDeVidrio + max(n - 1, 0) * separacion + separacion
    }
}
