import SwiftUI

/// El mapa del recinto ya conectado al modelo de la ficha: lo que se elige en él se ve elegido en la lista y al revés.
/// `alto` fija el alto (una columna, dentro del scroll); sin él, el mapa llena el espacio que le den (dos paneles).
@MainActor
struct MapaDeFicha: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    /// Lo que mide la fila «Plano · 3D» (con la letra grande crece): al plano se le quita para que el bloque no cambie de alto.
    @ScaledMetric(relativeTo: .subheadline) private var altoFilaVista: CGFloat = 58
    let modelo: EventoModelo
    var alto: CGFloat? = nil
    /// Qué va dentro de la sección del mapa (controles al lado o debajo, leyenda, tarjeta) y qué pone la ficha en otro sitio.
    /// OBLIGATORIA, sin valor por omisión: con uno, una llamada que la olvidaba (`cuerpoConMapa`) usaba `.columnaBase` y las banderas
    /// de letra grande nunca llegaban al pie (MAPA-R7-01). Quien no tenga una propia pasa `.columnaBase` a propósito.
    let disposicion: DisposicionMapa
    /// Abre la lista de espera de una zona agotada («Avisarme si se libera» de la tarjeta de la zona). `nil`: no se ofrece.
    var pedirEspera: ((Oferta?) -> Void)? = nil
    /// Esta es la pantalla completa del mapa: su visor 3D es el que vale mientras ella está abierta (el de la ficha se suelta).
    var enPantallaCompleta: Bool = false
    /// «Desde tu asiento» en la pantalla completa: la fila «Plano · 3D» y las capas se esconden (la pantalla dueña lleva su propio panel).
    var ocultarFilaDeVista: Bool = false
    /// La escena 3D a sangre, sin esquinas redondas (v4 «Desde tu asiento»: llena la pantalla y lleva sus controles encima).
    var escenaPlena: Bool = false

    /// Identificador de la hoja de la zona dentro del scroll de la ficha: se usa para traerla a la vista al tocar una zona.
    static let idDeLaHoja: String = "mapa-hoja-de-zona"
    /// Identificador del mapa entero (plano, controles, leyenda y tarjeta): la ficha lo pega arriba al tocar una zona.
    static let idDelMapa: String = "mapa-del-recinto"

    var body: some View {
        Group {
            if modelo.mapaUi.fase == .sinMapa, let evento = modelo.evento, !evento.offers.isEmpty {
                // Sin mapa: no se disculpa, enseña las zonas como un plano esquemático que se toca (ver `ZonasSinMapa.swift`).
                ZonasSinMapaView(modelo: modelo, evento: evento)
            } else {
                conMapa
            }
        }
        .id(Self.idDelMapa)
    }

    @ViewBuilder
    private var conMapa: some View {
        // «Plano · 3D» (M-3D): solo si el evento trae mapa y el 3D no falló. Sin mapa 3D la fila no existe y esto es el plano de siempre.
        let conVista3D: Bool = modelo.puedeVer3D
        let en3D: Bool = conVista3D && modelo.vista3D.activa
        // Con la fila arriba, el mapa (plano o 3D) cede su alto: el bloque entero mide lo mismo que sin ella.
        let altoDelMapa: CGFloat? = conVista3D ? alto.map { (a: CGFloat) -> CGFloat in max(a - altoFilaVista, 120) } : alto
        VStack(spacing: 0) {
            // El 3D no abrió o se veía en negro y la ficha pasó sola al plano: se dice por qué, sin tecnicismos.
            if let aviso = modelo.vista3D.avisoDeFallo {
                BannerAviso(texto: aviso, tipo: .aviso)
                    .padding(.bottom, Esp.s)
                    // Se lee y se va: dejado fijo le quitaba alto al plano durante toda la compra.
                    .task(id: aviso) {
                        try? await Task.sleep(nanoseconds: 7_000_000_000)
                        guard !Task.isCancelled else { return }
                        withAnimation(V4Mov.suave) { modelo.vista3D.olvidarAvisoDeFallo() }
                    }
            }
            if conVista3D && !ocultarFilaDeVista {
                filaDeVista(en3D: en3D)
                    .frame(minHeight: altoFilaVista - Esp.s, alignment: .top)
                    .padding(.bottom, Esp.s)
            }
            if en3D {
                // En la pantalla completa los controles (capas, restablecer, vecinos) van fuera del recinto, en la pantalla dueña.
                Mapa3DDeFicha(modelo: modelo, alto: altoDelMapa, esPantallaCompleta: enPantallaCompleta, conControles: !enPantallaCompleta, esquinas: !escenaPlena)
            } else {
                plano(alto: altoDelMapa)
            }
        }
        // El 3D es la entrada principal del recinto: en cuanto el mapa está listo y el evento trae 3D, se abre solo (una vez por
        // ficha y nunca si la persona ya eligió «Plano»). Si no abre, la ficha se queda con el plano de siempre.
        .task(id: conVista3D) {
            guard conVista3D else { return }
            modelo.abrir3DPorOmision(api: sesion.comprador, oscuro: piel.oscura)
        }
        // Lo que midió el visor, para las capturas de CI (solo DEBUG, invisible).
        .overlay(alignment: .topLeading) { DiagnosticoVisor3DOculto() }
    }

    /// «Plano · 3D» (y, en la pantalla completa con 3D, los chips de capa a su lado; «Desde tu asiento» vive en la hoja de abajo).
    @ViewBuilder
    private func filaDeVista(en3D: Bool) -> some View {
        let alPlano: () -> Void = { modelo.vista3D.elegirPlano() }
        let alVer3D: () -> Void = { modelo.abrir3D(api: sesion.comprador, oscuro: piel.oscura) }
        let alDesdeAsiento: () -> Void = {
            modelo.abrir3D(api: sesion.comprador, oscuro: piel.oscura, desdeAsiento: modelo.asientosElegidos.last?.id)
        }
        if enPantallaCompleta && en3D {
            FilaVistaConCapas(
                control: modelo.vista3D.control, alPlano: alPlano, alVer3D: alVer3D, alDesdeAsiento: alDesdeAsiento
            )
        } else {
            FilaVistaMapa(
                en3D: en3D,
                conAsiento: !enPantallaCompleta && !modelo.asientosElegidos.isEmpty,
                alPlano: alPlano,
                alVer3D: alVer3D,
                alDesdeAsiento: alDesdeAsiento
            )
        }
    }

    private func plano(alto: CGFloat?) -> some View {
        MapaSeccion(
            ui: modelo.mapaUi,
            zonas: modelo.zonasMapa,
            pintura: modelo.pintura,
            ofertaElegidaId: modelo.ofertaId,
            asientosElegidos: modelo.asientosElegidos,
            enfoque: modelo.enfoque,
            maxAsientos: modelo.maximoAsientos,
            panel: modelo.mapaPanel,
            disposicion: disposicion,
            alto: alto,
            alElegirZona: { (zona: ZonaMapa) in modelo.elegirDelMapa(zona) },
            alElegirAsientos: { (lista: [AsientoElegido], zona: ZonaMapa) in
                modelo.elegirAsientos(lista, zona: zona)
            },
            alNecesitarAsientos: { modelo.cargarAsientos(api: sesion.comprador) },
            alReintentarAsientos: { modelo.cargarAsientos(api: sesion.comprador, forzar: true) },
            alAbrirHoja: { modelo.hojaAbierta() },
            alTocarAgotada: { (zona: ZonaMapa) in modelo.soltarPorAgotada(zona) },
            alAvisarme: pedirEspera == nil ? nil : { (oferta: Oferta) in pedirEspera?(oferta) }
        )
    }
}

/// Lo que va debajo del plano cuando la ficha lo pone FUERA de la sección del mapa (`DisposicionMapa`): la tarjeta de la zona
/// tocada y, si toca, el aviso y la leyenda. En iPad la tarjeta queda fija arriba de la lista; con el teléfono acostado y con
/// letra grande va al principio de lo que se desplaza, para que el plano siga a la vista (MAPA-R6-01 y MAPA-R6-02).
@MainActor
struct PieDelMapaDeFicha: View {
    @Environment(SessionStore.self) private var sesion
    let modelo: EventoModelo
    var conTarjeta: Bool = true
    var conLeyenda: Bool = false
    var tarjetaPrimero: Bool = false
    var plegarLeyenda: Bool = false
    /// Abre la lista de espera de una zona agotada; `nil`: no se ofrece.
    var pedirEspera: ((Oferta?) -> Void)? = nil

    var body: some View {
        if modelo.mapaUi.fase == .listo, let mapa = modelo.mapaUi.mapa, let zonas = modelo.zonasMapa, !zonas.zonas.isEmpty {
            PieDelMapa(
                panel: modelo.mapaPanel, ui: modelo.mapaUi, zonas: zonas, elegidos: modelo.asientosElegidos,
                ofertaElegidaId: modelo.ofertaId, conAsientos: mapa.tieneAsientos,
                conTarjeta: conTarjeta, conLeyenda: conLeyenda,
                tarjetaPrimero: tarjetaPrimero, plegarLeyenda: plegarLeyenda,
                alVerAsientos: { (i: Int) -> Void in verAsientos(de: i, zonas: zonas) },
                alAvisarme: pedirEspera == nil ? nil : { (oferta: Oferta) -> Void in pedirEspera?(oferta) }
            )
            .id(MapaDeFicha.idDeLaHoja)
        }
    }

    /// «Elegir asientos» de la tarjeta: el mapa se acerca a los asientos de esa zona (el mismo camino que el botón de la lista).
    private func verAsientos(de i: Int, zonas: MapaZonas) {
        guard i >= 0, i < zonas.zonas.count, let oferta = zonas.zonas[i].oferta else { return }
        if modelo.ofertaId != oferta.id { modelo.elegirOferta(oferta.id) }
        modelo.pedirAsientosEnElMapa()
    }
}
