import SwiftUI

/// Qué altura toma la hoja de abajo del mapa en pantalla completa según lo que pasa. Pura, para probarla sin pantalla.
///
/// Tres alturas (`BtHojaAltura`): en reposo solo se ve la barra de compra, a media altura la tarjeta de la zona tocada y
/// arriba la lista de zonas con su precio.
enum AlturaDeHojaDelMapa {
    static var reposo: PresentationDetent { .height(BtHojaAltura.reposo) }
    static var media: PresentationDetent { .height(BtHojaAltura.media) }
    static var alta: PresentationDetent { .fraction(BtHojaAltura.altaFraccion) }

    /// Se tocó una zona en el mapa: sube a media altura para enseñar su tarjeta; si ya estaba arriba, se queda.
    static func alTocarZona(actual: PresentationDetent) -> PresentationDetent {
        actual == alta ? alta : media
    }

    /// «Elegir asientos»: el mapa se acerca a los asientos, así que la hoja baja para dejarlo ver.
    static func alElegirAsientos() -> PresentationDetent { reposo }

    /// Se eligió una zona desde la lista: a media altura se ven la zona y el plano a la vez.
    static func alElegirZonaDeLaLista() -> PresentationDetent { media }

    /// «Elegir boletos» de la barra: sube a la lista de zonas.
    static func alElegirBoletos() -> PresentationDetent { alta }
}

/// «Elegir lugares»: el mapa del recinto a pantalla completa con una hoja de tres alturas debajo (la tarjeta de la zona, la lista y la
/// barra de compra). Es la misma elección que la de la ficha: lo que se toca aquí se ve elegido allá (`EventoModelo` compartido).
///
/// Sistema v4: arriba, volver, «Plano · 3D» y el título; debajo del recinto, las capas del 3D y «Desde tu asiento», los chips de zona
/// (o la leyenda de la capa «Ocupación») y la hoja con el resumen de lo elegido y la barra de compra. Nada se encima al recinto. La hoja
/// es la del sistema (`presentationDetents` con `BtHojaAltura`): deja tocar el mapa mientras está en reposo o a media altura. Al apartar,
/// el cobro se abre en la ficha, así que esta pantalla se cierra sola.
@MainActor
struct MapaPantallaCompleta: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @Bindable var modelo: EventoModelo
    let evento: EventoCatalogo

    @State private var hojaPuesta = false
    /// La hoja abre en su altura baja (solo la barra de compra): el recinto se ve entero y se elige sobre él. Sube sola al tocar una zona.
    @State private var detente: PresentationDetent = AlturaDeHojaDelMapa.reposo
    @State private var espera: EsperaPeticion?
    /// Lo que mide la pantalla: con tableta o teléfono acostado la hoja de abajo se vuelve un panel al lado del plano (maqueta 92).
    @State private var medida: CGSize = .zero

    /// `nil`: teléfono vertical (la hoja de tres alturas de siempre) o letra de accesibilidad.
    private var disposicionAncha: V4EventoDisposicion? {
        guard !Adaptable.esLetraGrande(tamanoLetra) else { return nil }
        return V4EventoDisposicion.para(ancho: medida.width, alto: medida.height)
    }

    /// El plano llena el espacio, con los controles en una columna a un lado y sin tarjeta ni leyenda debajo (van en la hoja).
    private static let disposicion = DisposicionMapa(
        modo: .columna, altoPlano: nil, controlesEnColumna: true, tarjetaDentro: false, leyendaDentro: false,
        leyendaPlegada: false, tarjetaPrimero: false, leyendaPlegadaConZona: false
    )

    private var pedirEspera: (Oferta?) -> Void {
        return { (oferta: Oferta?) in espera = EsperaPeticion(oferta: oferta) }
    }

    private var tinte: V4Tinte {
        V4Tinte(evento: modelo.evento ?? evento, oscuro: piel.v4.oscuro)
    }

    var body: some View {
        // El control del visor es un `ObservableObject`: este puente hace que la pantalla cambie sola al entrar y salir de «Desde tu asiento».
        ConControlDelVisor(control: modelo.vista3D.control) { (control: ControlVisor3D) -> AnyView in
            AnyView(pantalla(control))
        }
    }

    private func pantalla(_ control: ControlVisor3D) -> some View {
        let c: V4Colores = piel.v4
        let en3D: Bool = modelo.vista3D.activa
        let enAsiento: Bool = en3D && control.modo == .seat
        let ofertas: [Oferta] = (modelo.evento ?? evento).offers
        let chips: [V4ChipDeZona] = V4MapaLogica.chips(ofertas: ofertas, zonas: modelo.zonasMapa, ofertaElegidaId: modelo.ofertaId)
        // Una sola pila para «Elegir lugares» y «Desde tu asiento»: el visor 3D queda en el mismo sitio de la jerarquía y no se vuelve a crear
        // al entrar y salir de la butaca (solo cambian el marco, los márgenes y lo que lleva encima).
        // Tableta o teléfono acostado: la hoja no se desliza, es un panel fijo (a la derecha; en tableta vertical, abajo).
        let ancha: V4EventoDisposicion? = enAsiento ? nil : disposicionAncha
        let abajo: Bool = ancha == V4EventoDisposicion.tabletaVertical
        let anchoPanel: CGFloat = V4EventoDisposicion.anchoDelPanelDeLugares(ancho: medida.width)
        let altoPanel: CGFloat = V4EventoDisposicion.altoDelPanelDeLugares(alto: medida.height)
        let pila = VStack(spacing: 0) {
            if !enAsiento {
                cabecera(enAsiento: false, en3D: en3D, control: control)
            }
            ZStack {
                MapaDeFicha(
                    modelo: modelo, alto: nil, disposicion: Self.disposicion, pedirEspera: pedirEspera,
                    enPantallaCompleta: true, ocultarFilaDeVista: true, escenaPlena: enAsiento
                )
                .padding(.horizontal, enAsiento ? 0 : V4Espacio.margen)
                .padding(.bottom, enAsiento ? 0 : V4Espacio.s2)
                .ignoresSafeArea(edges: enAsiento ? Edge.Set.top : Edge.Set())
                if enAsiento {
                    V4AsientoMandos(modelo: modelo, control: control)
                    VStack(spacing: 0) {
                        V4AsientoSuperior(alVerGeneral: { control.verRecinto() })
                        Spacer(minLength: 0)
                    }
                }
            }
            if enAsiento {
                V4AsientoPanel(modelo: modelo, control: control)
            } else {
                // Con la hoja arriba del reposo, las capas y los chips quedaban asomando a sus lados: se esconden sin mover el mapa.
                let tapados: Bool = ancha == nil && detente != AlturaDeHojaDelMapa.reposo
                Group {
                    V4MapaCapas(
                        control: control, en3D: en3D, conAsiento: modelo.puedeVer3D && !modelo.asientosElegidos.isEmpty,
                        alDesdeAsiento: { desdeTuAsiento() }
                    )
                    if en3D && control.capa == CapaVisor3D.ocupacion {
                        V4MapaLeyendaOcupacion(resumen: V4MapaLogica.ocupacion(V4EventoLogica.niveles(ofertas: ofertas, zonas: modelo.zonasMapa)))
                    } else if !chips.isEmpty {
                        V4MapaZonasChips(chips: chips, colorDe: { (chip: V4ChipDeZona) -> Color in colorDeLaZona(chip, c) }) { (chip: V4ChipDeZona) in
                            if let id = chip.ofertaAElegir { modelo.elegirOferta(id) }
                        }
                    }
                }
                .opacity(tapados ? 0 : 1)
                .accessibilityHidden(tapados)
                .allowsHitTesting(!tapados)
                // Lo que ocupa la hoja en reposo se reserva debajo (con el panel fijo no hay hoja que reservar).
                if ancha == nil {
                    Color.clear.frame(height: BtHojaAltura.reposo)
                }
            }
        }
        return ZStack(alignment: abajo ? Alignment.bottom : Alignment.trailing) {
            pila
                .padding(.trailing, (ancha != nil && !abajo) ? anchoPanel + V4Espacio.margen + V4Espacio.s3 : 0)
                .padding(.bottom, abajo ? altoPanel + V4Espacio.s3 : 0)
            if ancha != nil {
                hoja
                    .clipShape(RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous).strokeBorder(c.line, lineWidth: 1))
                    .frame(width: abajo ? nil : anchoPanel, height: abajo ? altoPanel : nil)
                    .frame(maxWidth: abajo ? CGFloat.infinity : nil)
                    .padding(.horizontal, abajo ? V4Espacio.margen : 0)
                    .padding(.trailing, abajo ? 0 : V4Espacio.margen)
                    .padding(.vertical, V4Espacio.s3)
            }
        }
        .background(GeometryReader { (geo: GeometryProxy) in
            Color.clear
                .onAppear { medida = geo.size }
                .onChange(of: geo.size) { _, nueva in medida = nueva }
        })
        .background((enAsiento ? V4Negro.boleto : c.bg).ignoresSafeArea())
        .preferredColorScheme((enAsiento && !piel.oscura) ? ColorScheme.dark : nil)
        .environment(\.v4Tinte, tinte)
        .task {
            // La hoja se pone cuando la pantalla ya terminó de abrirse; presentar las dos a la vez la deja sin abrir.
            try? await Task.sleep(for: .milliseconds(500))
            hojaPuesta = true
        }
        // En «Desde tu asiento» la hoja de abajo se va (el panel del asiento ocupa su lugar) y vuelve al regresar a la vista general.
        // El sistema avisa «ya no está» al esconderla: eso NO la apaga para siempre (defecto 2 de las capturas reales).
        .sheet(isPresented: Binding<Bool>(
            get: { () -> Bool in hojaPuesta && !enAsiento && disposicionAncha == nil },
            set: { (nuevo: Bool) -> Void in hojaPuesta = V4MapaLogica.hojaPuesta(actual: hojaPuesta, nuevo: nuevo) }
        )) { hoja }
        .onChange(of: modelo.aperturasDeHoja) { _, _ in
            withAnimation(.easeOut(duration: 0.2)) { detente = AlturaDeHojaDelMapa.alTocarZona(actual: detente) }
        }
        .onChange(of: modelo.enfoque) { _, nuevo in
            guard let nuevo else { return }
            withAnimation(.easeOut(duration: 0.2)) {
                detente = nuevo.asientos ? AlturaDeHojaDelMapa.alElegirAsientos() : AlturaDeHojaDelMapa.alElegirZonaDeLaLista()
            }
        }
        // Con un asiento elegido la hoja sube a media altura: ahí está lo que se va a pagar.
        .onChange(of: modelo.asientosElegidos.count) { anterior, nuevo in
            if nuevo > anterior, detente == AlturaDeHojaDelMapa.reposo {
                withAnimation(.easeOut(duration: 0.2)) { detente = AlturaDeHojaDelMapa.media }
            }
        }
        .onChange(of: modelo.irAPago) { _, destino in
            // El cobro se abre en la pila de la ficha, debajo de esta pantalla: se cierra para dejarlo ver.
            if destino != nil { cerrarTodo() }
        }
        .onChange(of: modelo.sinJuntos) { _, aviso in
            // El aviso de «no hay lugares juntos» vive en la ficha, debajo de esta pantalla: se cierra para dejarlo ver.
            if aviso != nil { cerrarTodo() }
        }
    }

    private func cerrarTodo() {
        hojaPuesta = false
        cerrar()
    }

    /// Con asientos elegidos: verlos desde su butaca (el 3D se abre en esa vista).
    private func desdeTuAsiento() {
        guard let ultimo = modelo.asientosElegidos.last else { return }
        modelo.abrir3D(api: sesion.comprador, oscuro: piel.oscura, desdeAsiento: ultimo.id)
    }

    /// El color con el que el plano pinta la zona del chip (así el chip y el plano dicen lo mismo).
    private func colorDeLaZona(_ chip: V4ChipDeZona, _ c: V4Colores) -> Color {
        if let zonas = modelo.zonasMapa, let id = chip.ofertaIds.first, let i = zonas.indiceDeOferta(id), i < zonas.zonas.count {
            return V4Plano.color(zonas.zonas[i].borde)
        }
        return chip.nivel.agotado ? c.seatOff : tinte.zona(chip.nivel.puesto)
    }

    // MARK: Cabecera

    /// «Elegir lugares» con el evento, el día y la hora debajo; en «Desde tu asiento», ese título y «Vista general» a la derecha.
    private func cabecera(enAsiento: Bool, en3D: Bool, control: ControlVisor3D) -> some View {
        let actual: EventoCatalogo = modelo.evento ?? evento
        let donde: String = actual.venueName ?? ""
        var restablecer: (() -> Void)? = nil
        if en3D { restablecer = { control.recentrar() } }
        let alRestablecer: (() -> Void)? = restablecer
        return Group {
            if enAsiento {
                V4MapaCabecera(
                    titulo: "Desde tu asiento",
                    subtitulo: V4MapaLogica.subtitulo(titulo: actual.title, detalle: donde),
                    alVolver: { control.verRecinto() }, alVerGeneral: { control.verRecinto() }
                )
            } else {
                V4MapaCabecera(
                    titulo: "Elegir lugares",
                    subtitulo: V4MapaLogica.subtitulo(titulo: actual.title, detalle: CompradorLogica.diaYHora(actual.startsAt, zona: Formato.zonaDelEvento(actual.timezone))),
                    conSelector: modelo.puedeVer3D, en3D: en3D,
                    alVolver: {
                        Haptica.toque(.light)
                        cerrarTodo()
                    },
                    alPlano: { modelo.vista3D.elegirPlano() },
                    alVer3D: { modelo.abrir3D(api: sesion.comprador, oscuro: piel.oscura) },
                    alRestablecer: alRestablecer
                )
            }
        }
    }

    // MARK: La hoja

    private var hoja: some View {
        let c: V4Colores = piel.v4
        return ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                V4MapaResumen(modelo: modelo)
                // Sin leyenda: los chips de zona de arriba ya dicen color y precio, y en reposo su renglón salía cortado bajo la barra.
                PieDelMapaDeFicha(
                    modelo: modelo, conTarjeta: true, conLeyenda: false, tarjetaPrimero: true, pedirEspera: pedirEspera
                )
                EventoZonasView(
                    modelo: modelo, evento: evento, altoMapa: nil, mapaAparte: true, conTarjetaDelMapa: true,
                    pedirEspera: pedirEspera
                )
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s3)
            .padding(.bottom, V4Espacio.s6)
        }
        .scrollIndicators(.hidden)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            V4EventoBarraAccion(
                modelo: modelo, evento: evento,
                alElegirLugares: {
                    withAnimation(.easeOut(duration: 0.2)) { detente = AlturaDeHojaDelMapa.alElegirBoletos() }
                },
                embebida: true
            )
        }
        .background(c.card.ignoresSafeArea())
        .environment(\.v4Tinte, tinte)
        .presentationDetents(BtHojaAltura.detentes, selection: $detente)
        .presentationDragIndicator(.visible)
        .presentationBackgroundInteraction(.enabled(upThrough: AlturaDeHojaDelMapa.media))
        .presentationBackground(c.card)
        .presentationCornerRadius(V4Radio.xl)
        .interactiveDismissDisabled()
        .sheet(item: $espera) { (peticion: EsperaPeticion) in
            EventoListaEsperaHoja(evento: evento, oferta: peticion.oferta, cantidad: modelo.cantidad)
        }
        .accessibilityIdentifier("mapa.completo.hoja")
    }
}

/// La invitación a abrir el mapa a pantalla completa, justo debajo del plano de la ficha.
struct BotonMapaPantallaCompleta: View {
    let accion: () -> Void

    var body: some View {
        BotonBT(
            titulo: "Ver el mapa en pantalla completa",
            estilo: .secundario,
            icono: "arrow.up.left.and.arrow.down.right",
            accion: accion
        )
        .accessibilityIdentifier("mapa.completo.abrir")
    }
}
