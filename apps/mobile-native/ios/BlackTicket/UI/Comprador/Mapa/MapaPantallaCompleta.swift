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
        VStack(spacing: 0) {
            barraSuperior
            MapaDeFicha(modelo: modelo, alto: nil, disposicion: Self.disposicion, pedirEspera: pedirEspera, enPantallaCompleta: true)
                .padding(.horizontal, Esp.margen)
                // Lo que ocupa la hoja en reposo (asa y barra de compra): el plano termina justo arriba de ella.
                .padding(.bottom, BtHojaAltura.reposo + Esp.s)
        }
        .background(piel.fondo.ignoresSafeArea())
        .task {
            // La hoja se pone cuando la pantalla ya terminó de abrirse; presentar las dos a la vez la deja sin abrir.
            try? await Task.sleep(for: .milliseconds(500))
            hojaPuesta = true
        }
        .sheet(isPresented: $hojaPuesta) { hoja }
        .onChange(of: modelo.aperturasDeHoja) { _, _ in
            withAnimation(.easeOut(duration: 0.2)) { detente = AlturaDeHojaDelMapa.alTocarZona(actual: detente) }
        }
        .onChange(of: modelo.enfoque) { _, nuevo in
            guard let nuevo else { return }
            withAnimation(.easeOut(duration: 0.2)) {
                detente = nuevo.asientos ? AlturaDeHojaDelMapa.alElegirAsientos() : AlturaDeHojaDelMapa.alElegirZonaDeLaLista()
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

    // MARK: Barra de arriba

    private var barraSuperior: some View {
        HStack(spacing: Esp.s) {
            VStack(alignment: .leading, spacing: 2) {
                Text(evento.title)
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
                Text("Mapa del recinto")
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
            }
            Spacer(minLength: Esp.s)
            Button {
                Haptica.toque(.light)
                cerrarTodo()
            } label: {
                IconoBT("xmark", tam: 18)
                    .foregroundStyle(piel.tinta)
                    .frame(width: Alto.toque, height: Alto.toque)
                    .background(piel.superficie, in: Circle())
                    .overlay(Circle().stroke(piel.borde, lineWidth: 1))
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Cerrar el mapa")
            .accessibilityIdentifier("mapa.completo.cerrar")
        }
        .padding(.horizontal, Esp.margen)
        .padding(.vertical, Esp.s)
        .frame(minHeight: Alto.toque + Esp.s)
    }

    // MARK: La hoja

    private var hoja: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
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
