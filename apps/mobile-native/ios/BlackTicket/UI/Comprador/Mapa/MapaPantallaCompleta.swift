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

/// El mapa del recinto a pantalla completa, con una hoja de tres alturas debajo (la tarjeta de la zona, la lista y la barra de
/// compra). Es la misma elección que la de la ficha: lo que se toca aquí se ve elegido allá (`EventoModelo` compartido).
///
/// Sin nada encima del plano: arriba va una barra con el nombre del evento y «Cerrar», y el plano deja abajo el alto de la hoja en
/// reposo. La hoja es la del sistema (`presentationDetents` con `BtHojaAltura`): deja tocar el mapa mientras está en reposo o a
/// media altura. Al apartar, el cobro se abre en la ficha, así que esta pantalla se cierra sola.
@MainActor
struct MapaPantallaCompleta: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Bindable var modelo: EventoModelo
    let evento: EventoCatalogo

    @State private var hojaPuesta = false
    @State private var detente: PresentationDetent = AlturaDeHojaDelMapa.media
    @State private var espera: EsperaPeticion?

    /// El plano llena el espacio, con los controles en una columna a un lado y sin tarjeta ni leyenda debajo (van en la hoja).
    private static let disposicion = DisposicionMapa(
        modo: .columna, altoPlano: nil, controlesEnColumna: true, tarjetaDentro: false, leyendaDentro: false,
        leyendaPlegada: false, tarjetaPrimero: false, leyendaPlegadaConZona: false
    )

    private var pedirEspera: (Oferta?) -> Void {
        return { (oferta: Oferta?) in espera = EsperaPeticion(oferta: oferta) }
    }

    var body: some View {
        // El control del visor es un `ObservableObject`: este puente hace que la pantalla cambie sola al entrar y salir de «Desde tu asiento».
        ConControlDelVisor(control: modelo.vista3D.control) { (control: ControlVisor3D) -> AnyView in
            AnyView(pantalla(control))
        }
    }

    private func pantalla(_ control: ControlVisor3D) -> some View {
        let en3D: Bool = modelo.vista3D.activa
        let enAsiento: Bool = en3D && control.modo == .seat
        return VStack(spacing: 0) {
            cabecera(enAsiento: enAsiento, control: control)
            MapaDeFicha(
                modelo: modelo, alto: nil, disposicion: Self.disposicion, pedirEspera: pedirEspera,
                enPantallaCompleta: true, ocultarFilaDeVista: enAsiento
            )
            // El 3D llena el ancho (a sangre); el plano lleva su margen. Lo que ocupa la hoja en reposo se reserva debajo.
            .padding(.horizontal, en3D ? 0 : Esp.margen)
            .padding(.bottom, (en3D || enAsiento) ? 0 : BtHojaAltura.reposo + Esp.s)
            if enAsiento {
                PanelDesdeTuAsiento(modelo: modelo, control: control)
            } else if en3D {
                LeyendaDelMapa3D(rango: FichaTresD.rangoDePrecios(evento.offers), alRestablecer: { control.recentrar() })
                    .padding(.bottom, BtHojaAltura.reposo)
            }
        }
        .background(piel.fondo.ignoresSafeArea())
        .task {
            // La hoja se pone cuando la pantalla ya terminó de abrirse; presentar las dos a la vez la deja sin abrir.
            try? await Task.sleep(for: .milliseconds(500))
            hojaPuesta = true
        }
        // En «Desde tu asiento» la hoja de abajo se va (el panel del asiento ocupa su lugar) y vuelve al regresar a la vista general.
        .sheet(isPresented: Binding(get: { hojaPuesta && !enAsiento }, set: { (nuevo: Bool) in hojaPuesta = nuevo })) { hoja }
        .onChange(of: modelo.aperturasDeHoja) { _, _ in
            withAnimation(.easeOut(duration: 0.2)) { detente = AlturaDeHojaDelMapa.alTocarZona(actual: detente) }
        }
        .onChange(of: modelo.enfoque) { _, nuevo in
            guard let nuevo else { return }
            withAnimation(.easeOut(duration: 0.2)) {
                detente = nuevo.asientos ? AlturaDeHojaDelMapa.alElegirAsientos() : AlturaDeHojaDelMapa.alElegirZonaDeLaLista()
            }
        }
        // Con un asiento elegido la hoja sube a media altura: ahí está «Desde tu asiento» y lo que se va a pagar.
        .onChange(of: modelo.asientosElegidos.count) { anterior, nuevo in
            if nuevo > anterior, detente == AlturaDeHojaDelMapa.reposo {
                withAnimation(.easeOut(duration: 0.2)) { detente = AlturaDeHojaDelMapa.media }
            }
        }
        .onChange(of: modelo.irAPago) { _, destino in
            // El cobro se abre en la pila de la ficha, debajo de esta pantalla: se cierra para dejarlo ver.
            if destino != nil { cerrarTodo() }
        }
    }

    private func cerrarTodo() {
        hojaPuesta = false
        cerrar()
    }

    // MARK: Cabecera

    /// «Gala en el Foro» con cuándo y dónde debajo; en «Desde tu asiento», ese título y «Vista general» a la derecha.
    private func cabecera(enAsiento: Bool, control: ControlVisor3D) -> some View {
        let cuando: String = CompradorLogica.diaYHora(evento.startsAt)
        let donde: String = evento.venueName ?? ""
        let subtituloDelEvento: String = [cuando, donde].filter { (t: String) -> Bool in !t.isEmpty }.joined(separator: " · ")
        let subtituloDelAsiento: String = [evento.title, donde].filter { (t: String) -> Bool in !t.isEmpty }.joined(separator: " · ")
        return Group {
            if enAsiento {
                CabeceraDelMapaCompleto(
                    titulo: "Desde tu asiento", subtitulo: subtituloDelAsiento,
                    alVolver: { control.verRecinto() }, alVerGeneral: { control.verRecinto() }
                )
            } else {
                CabeceraDelMapaCompleto(
                    titulo: evento.title, subtitulo: subtituloDelEvento,
                    alVolver: {
                        Haptica.toque(.light)
                        cerrarTodo()
                    }
                )
            }
        }
    }

    // MARK: La hoja

    private var hoja: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                // Con asientos elegidos: verlos desde su butaca (el 3D se abre en esa vista). Va arriba de la hoja, no sobre el recinto.
                if modelo.puedeVer3D, let ultimo = modelo.asientosElegidos.last {
                    ChipDesdeTuAsiento {
                        modelo.abrir3D(api: sesion.comprador, oscuro: piel.oscura, desdeAsiento: ultimo.id)
                    }
                    .accessibilityIdentifier("mapa.completo.desde-asiento")
                }
                PieDelMapaDeFicha(
                    modelo: modelo, conTarjeta: true, conLeyenda: true, tarjetaPrimero: true, pedirEspera: pedirEspera
                )
                EventoZonasView(
                    modelo: modelo, evento: evento, altoMapa: nil, mapaAparte: true, conTarjetaDelMapa: true,
                    pedirEspera: pedirEspera
                )
            }
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.s)
            .padding(.bottom, Esp.l)
        }
        .scrollIndicators(.hidden)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            EventoBarraAccion(
                modelo: modelo, evento: evento,
                alElegirBoletos: {
                    withAnimation(.easeOut(duration: 0.2)) { detente = AlturaDeHojaDelMapa.alElegirBoletos() }
                }
            )
        }
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents(BtHojaAltura.detentes, selection: $detente)
        .presentationDragIndicator(.visible)
        .presentationBackgroundInteraction(.enabled(upThrough: AlturaDeHojaDelMapa.media))
        .presentationBackground(piel.fondo)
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
