import SwiftUI
import UIKit

// Mapa del recinto del comprador (capataz §2o). Port de Android: `ui/mapa/MapaRecintoView.kt`.
//
// Va arriba de la lista de zonas en la ficha del evento:
//  - Dibuja el recinto con `Canvas` (sin WKWebView) a partir de lo que el API ya manda.
//  - Tocar una zona la elige; tocar un asiento (al acercar) lo elige; la pastilla dice precio y disponibles.
//  - Pellizco, arrastre con inercia, doble toque y «Ver todo», con límites y resortes (quietos con «Reducir movimiento»).
//  - Con un dedo y el mapa en «Ver todo», el dedo sigue moviendo la página (no se queda atrapado en el mapa).
//  - VoiceOver: un elemento por zona («Zona VIP, 1,800 pesos, 12 disponibles»).

/// Lo que se ve de una pastilla: de qué zona (y asiento) habla y un mensaje opcional.
struct EstadoPastilla: Equatable {
    var zona: Int
    var asiento: Int = -1
    var mensaje: String? = nil
}

/// La sección «mapa» de la ficha: el mapa con su leyenda, el esqueleto mientras carga o el aviso de recinto sin mapa.
/// `alto` fija el alto del lienzo (una columna); sin él, el lienzo llena el espacio que le den (dos paneles).
/// `disposicion` (`DisposicionMapa`) dice qué va debajo del plano (tarjeta, leyenda) y qué pone la ficha en otro sitio.
@MainActor
struct MapaSeccion: View {
    @Environment(\.piel) private var piel

    let ui: MapaUi
    let zonas: MapaZonas?
    let pintura: PinturaMapa?
    let ofertaElegidaId: String?
    let asientosElegidos: [AsientoElegido]
    let enfoque: EnfoqueMapa?
    let maxAsientos: Int
    /// Lo que comparten el plano y la ficha: la tarjeta de la zona tocada y si el mapa ya está acercado a los asientos.
    let panel: EstadoDelMapa
    var disposicion: DisposicionMapa = .columnaBase
    var alto: CGFloat? = nil
    let alElegirZona: (ZonaMapa) -> Void
    let alElegirAsientos: ([AsientoElegido], ZonaMapa) -> Void
    let alNecesitarAsientos: () -> Void
    let alReintentarAsientos: () -> Void
    var alAbrirHoja: () -> Void = {}
    /// Se tocó una zona agotada: la ficha suelta la zona elegida para que lista y barra de compra no digan otra cosa (MAPA-R4-02).
    var alTocarAgotada: (ZonaMapa) -> Void = { _ in }
    /// «Avisarme si se libera» de la tarjeta de una zona agotada (la lista de espera de la ficha); `nil` si no se ofrece.
    var alAvisarme: ((Oferta) -> Void)? = nil

    var body: some View {
        if ui.fase == .cargando {
            EsqueletoMapa()
                .frame(maxWidth: .infinity)
                .frame(height: alto)
                .frame(maxHeight: alto == nil ? CGFloat.infinity : nil)
                .accessibilityIdentifier("mapa.cargando")
        } else if ui.fase == .sinMapa || ui.mapa == nil || zonas == nil || (zonas?.zonas.isEmpty ?? true) || pintura == nil {
            SinMapaAviso()
                .accessibilityIdentifier("mapa.sinMapa")
        } else if let mapa = ui.mapa, let zonas, let pintura {
            VStack(spacing: 0) {
                MapaLienzo(
                    ui: ui, mapa: mapa, zonas: zonas, pintura: pintura,
                    ofertaElegidaId: ofertaElegidaId, elegidos: asientosElegidos, enfoque: enfoque,
                    maxAsientos: maxAsientos, panel: panel, disposicion: disposicion, alto: alto,
                    alElegirZona: alElegirZona, alElegirAsientos: alElegirAsientos,
                    alNecesitarAsientos: alNecesitarAsientos, alReintentarAsientos: alReintentarAsientos,
                    alAbrirHoja: alAbrirHoja, alTocarAgotada: alTocarAgotada, alAvisarme: alAvisarme
                )
                .id(ObjectIdentifier(pintura))
            }
            // Nada del mapa impone su ancho a la columna: ocupa lo que le dan y no más (MAPA-R3-01).
            .frame(maxWidth: .infinity)
        }
    }
}

/// El lienzo con su cámara, gestos y controles; debajo (o al lado, según `DisposicionMapa`) el pie con aviso, leyenda y tarjeta.
@MainActor
private struct MapaLienzo: View {
    @Environment(\.piel) private var piel
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    @ScaledMetric(relativeTo: .caption) private var letraBase: CGFloat = 12

    let ui: MapaUi
    let mapa: MapaRecinto
    let zonas: MapaZonas
    let pintura: PinturaMapa
    let ofertaElegidaId: String?
    let elegidos: [AsientoElegido]
    let enfoque: EnfoqueMapa?
    let maxAsientos: Int
    let panel: EstadoDelMapa
    let disposicion: DisposicionMapa
    /// Alto del plano (una columna, dentro del scroll); `nil`: el plano llena el espacio que le den (dos paneles).
    let alto: CGFloat?
    let alElegirZona: (ZonaMapa) -> Void
    let alElegirAsientos: ([AsientoElegido], ZonaMapa) -> Void
    let alNecesitarAsientos: () -> Void
    let alReintentarAsientos: () -> Void
    let alAbrirHoja: () -> Void
    let alTocarAgotada: (ZonaMapa) -> Void
    let alAvisarme: ((Oferta) -> Void)?

    @State private var control: ControlMapa
    @State private var lector: Bool = UIAccessibility.isVoiceOverRunning

    init(
        ui: MapaUi, mapa: MapaRecinto, zonas: MapaZonas, pintura: PinturaMapa,
        ofertaElegidaId: String?, elegidos: [AsientoElegido], enfoque: EnfoqueMapa?, maxAsientos: Int,
        panel: EstadoDelMapa, disposicion: DisposicionMapa, alto: CGFloat?,
        alElegirZona: @escaping (ZonaMapa) -> Void,
        alElegirAsientos: @escaping ([AsientoElegido], ZonaMapa) -> Void,
        alNecesitarAsientos: @escaping () -> Void,
        alReintentarAsientos: @escaping () -> Void,
        alAbrirHoja: @escaping () -> Void,
        alTocarAgotada: @escaping (ZonaMapa) -> Void,
        alAvisarme: ((Oferta) -> Void)?
    ) {
        self.ui = ui
        self.mapa = mapa
        self.zonas = zonas
        self.pintura = pintura
        self.ofertaElegidaId = ofertaElegidaId
        self.elegidos = elegidos
        self.enfoque = enfoque
        self.maxAsientos = maxAsientos
        self.panel = panel
        self.disposicion = disposicion
        self.alto = alto
        self.alElegirZona = alElegirZona
        self.alElegirAsientos = alElegirAsientos
        self.alNecesitarAsientos = alNecesitarAsientos
        self.alReintentarAsientos = alReintentarAsientos
        self.alAbrirHoja = alAbrirHoja
        self.alTocarAgotada = alTocarAgotada
        self.alAvisarme = alAvisarme
        _control = State(initialValue: ControlMapa(mapa: mapa))
    }

    private var indiceElegida: Int {
        zonas.indiceDeOferta(ofertaElegidaId) ?? -1
    }

    private var datos: DatosDeCuadro {
        DatosDeCuadro(
            zonaElegida: indiceElegida,
            zonaPastilla: panel.pastilla?.zona ?? -1,
            elegidos: elegidos,
            idsElegidos: Set(elegidos.map { (a: AsientoElegido) -> String in a.id }),
            estados: ui.faseAsientos == .lista ? ui.estados : nil,
            escalaLetra: min(max(Double(letraBase) / 12, 1), 1.3)
        )
    }

    /// Cuántos grados hay que girar una flecha que apunta hacia arriba para que apunte al escenario (arriba = 0).
    private var giroHaciaElEscenario: Double {
        (direccionDelEscenario(mapa) ?? 270) - 270
    }

    var body: some View {
        VStack(spacing: Esp.s) {
            if disposicion.controlesEnColumna {
                // Teléfono acostado o letra grande: el plano a todo lo alto y sus controles en una columna a un lado (nada de
                // barra debajo que se coma el alto, MAPA-R6-01 y MAPA-R6-02).
                HStack(alignment: .top, spacing: Esp.s) {
                    plano
                    columnaDeControles
                }
                .layoutPriority(1)
            } else {
                plano
                    .layoutPriority(1)
                barraDeControles
            }
            if disposicion.tarjetaDentro || disposicion.leyendaDentro {
                pieDelMapa
            }
        }
        .onChange(of: sinMovimiento, initial: true) { _, v in control.reducido = v }
        .onChange(of: enfoque) { _, nuevo in enfocar(nuevo) }
        .onChange(of: control.cercaDeAsientos) { _, cerca in
            // Pedir los asientos la primera vez que se acerca lo bastante para verlos.
            if cerca && mapa.tieneAsientos { alNecesitarAsientos() }
        }
        .onChange(of: control.asientosTocables, initial: true) { _, tocables in
            // El aviso de debajo del mapa cambia con el estado: sin zona, zona elegida, acercado (MAPA-R6-04).
            if panel.acercado != tocables { panel.acercado = tocables }
        }
        .onDisappear { panel.acercado = false }
        .onReceive(NotificationCenter.default.publisher(for: UIAccessibility.voiceOverStatusDidChangeNotification)) { _ in
            lector = UIAccessibility.isVoiceOverRunning
        }
    }

    /// Aviso, leyenda y tarjeta de la zona bajo el plano (lo que `DisposicionMapa` deja dentro; lo demás lo pone la ficha).
    private var pieDelMapa: some View {
        // Todo lo que el pie lee de la disposición sale de `ajustesDelPie` (se prueba en `MapaR8DisposicionTests`, MAPA-R7-01).
        let ajustes: AjustesDelPieDelMapa = disposicion.ajustesDelPie
        return PieDelMapa(
            panel: panel, ui: ui, zonas: zonas, elegidos: elegidos, ofertaElegidaId: ofertaElegidaId,
            conAsientos: mapa.tieneAsientos,
            conTarjeta: ajustes.conTarjeta, conLeyenda: ajustes.conLeyenda,
            tarjetaPrimero: ajustes.tarjetaPrimero,
            plegarLeyenda: ajustes.plegarLeyenda,
            plegarLeyendaConZona: ajustes.plegarLeyendaConZona,
            alVerAsientos: { (i: Int) -> Void in verAsientos(de: i) },
            alAvisarme: alAvisarme
        )
        .id(disposicion.tarjetaDentro ? MapaDeFicha.idDeLaHoja : "mapa-pie-leyenda")
    }

    /// «Elegir asientos» de la tarjeta de una zona: el mismo recorrido que el de la lista.
    private func verAsientos(de i: Int) {
        guard i >= 0, i < zonas.zonas.count else { return }
        alNecesitarAsientos()
        control.volarAAsientos(zonas.zonas[i])
    }

    /// El plano: solo el recinto y sus letreros. Los controles y la hoja de la zona van FUERA, debajo (MAPA-R3-05 y -06):
    /// nada se encima a los asientos ni al escenario y el recinto se ve completo.
    private var plano: some View {
        GeometryReader { geo in
            ZStack(alignment: .topLeading) {
                MapaCanvas(control: control, pintura: pintura, datos: datos)
                GestosMapa(control: control, alTocar: tocar)
                if lector {
                    NodosDeZonas(
                        control: control, zonas: zonas.zonas, indiceElegida: indiceElegida,
                        alActivar: { (i: Int) -> Void in activarZona(i) }
                    )
                }
                if ui.faseAsientos == .cargando && mapa.tieneAsientos && control.cercaDeAsientos {
                    AvisoCargandoAsientos()
                        .padding(Esp.mini)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                }
                if ui.faseAsientos == .sinSenal && mapa.tieneAsientos && control.cercaDeAsientos {
                    AvisoSinSenalAsientos(reintentar: alReintentarAsientos)
                        .frame(maxWidth: 280)
                        .padding(Esp.mini)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
            .onAppear { control.medir(geo.size) }
            .onChange(of: geo.size) { _, nuevo in control.medir(nuevo) }
        }
        .background(Color(hex: PaletaMapa.fondo))
        .frame(maxWidth: .infinity)
        .frame(height: alto)
        .frame(maxHeight: alto == nil ? CGFloat.infinity : nil)
        .clipShape(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(piel.borde, lineWidth: 1))
        .accessibilityElement(children: .contain)
        .accessibilityLabel(ZonasMapa.textoDelMapa(mapa))
    }

    /// Ver todo, escenario, alejar y acercar: una barra de 48 pt bajo el plano, con su propio margen (nada queda sobre el
    /// recinto). Si «Ver todo» y «Escenario» con texto no caben en el ancho, pasan a solo ícono (con su etiqueta para
    /// VoiceOver) en vez de cortarse («Ver to…», «Escen…», MAPA-R6-05).
    private var barraDeControles: some View {
        ViewThatFits(in: .horizontal) {
            filaDeControles(conTexto: true)
            filaDeControles(conTexto: false)
        }
        .frame(minHeight: Alto.toque)
    }

    private func filaDeControles(conTexto: Bool) -> some View {
        HStack(spacing: Esp.s) {
            ChipVerTodo(soloIcono: !conTexto) {
                panel.pastilla = nil
                control.verTodo()
            }
            if mapa.escenario != nil {
                ChipEscenario(
                    nombre: (mapa.escenario?.tipo ?? .escenario).nombre,
                    giro: giroHaciaElEscenario,
                    soloIcono: !conTexto
                ) {
                    control.volarAlEscenario()
                }
            }
            Spacer(minLength: Esp.s)
            BotonMapa(icono: "minus", descripcion: "Alejar el mapa") { control.acercar(1 / 1.8) }
            BotonMapa(icono: "plus", descripcion: "Acercar el mapa") { control.acercar(1.8) }
        }
    }

    /// Ver todo, acercar y alejar en una columna de 48 pt al lado del plano (teléfono acostado y letra grande).
    private var columnaDeControles: some View {
        VStack(spacing: Esp.s) {
            BotonMapa(icono: "arrow.up.left.and.arrow.down.right", descripcion: "Ver todo el recinto") {
                panel.pastilla = nil
                control.verTodo()
            }
            if mapa.escenario != nil {
                BotonMapa(
                    icono: "arrow.up",
                    descripcion: mapa.escenario.map { $0.tipo.sinFrente ? "Ir a \($0.tipo.conArticulo)" : "Ir al escenario" } ?? "Ir al escenario",
                    giro: giroHaciaElEscenario
                ) {
                    control.volarAlEscenario()
                }
            }
            BotonMapa(icono: "plus", descripcion: "Acercar el mapa") { control.acercar(1.8) }
            BotonMapa(icono: "minus", descripcion: "Alejar el mapa") { control.acercar(1 / 1.8) }
            Spacer(minLength: 0)
        }
        .frame(width: Alto.toque)
    }

    // MARK: Elegir

    private func enfocar(_ nuevo: EnfoqueMapa?) {
        guard let e = nuevo else { return }
        guard let i = zonas.indiceDeOferta(e.ofertaId), control.camara != nil else { return }
        if e.asientos && zonas.zonas[i].seccion.tieneAsientos {
            // «Elegir asientos» de la lista: el mismo recorrido que el botón de la tarjeta de la zona.
            alNecesitarAsientos()
            control.volarAAsientos(zonas.zonas[i])
        } else {
            control.volarAZona(zonas.zonas[i])
        }
        panel.pastilla = EstadoPastilla(zona: i)
    }

    /// Un toque del usuario en el mapa abre la hoja de la zona (o del asiento) y la ficha la trae a la vista.
    private func mostrarHoja(_ estado: EstadoPastilla) {
        panel.pastilla = estado
        alAbrirHoja()
    }

    /// Lo que hace VoiceOver al activar una zona: la misma acción que un toque.
    private func activarZona(_ i: Int) {
        guard i >= 0, i < zonas.zonas.count else { return }
        mostrarHoja(EstadoPastilla(zona: i))
        elegirOSoltar(zonas.zonas[i])
    }

    /// Una zona con lugares se elige; una agotada suelta la zona elegida (MAPA-R4-02): la tarjeta dice «Agotada», la lista no
    /// queda marcada en otra zona y la barra de compra pide elegir zona, en vez de dejar «Comprar» activo para otra.
    private func elegirOSoltar(_ z: ZonaMapa) {
        if z.elegible {
            alElegirZona(z)
        } else if z.oferta != nil && z.agotada {
            alTocarAgotada(z)
        }
    }

    private func tocarAsiento(_ idx: Int, _ i: Int) {
        let zona = zonas.zonas[idx]
        guard let a = zona.seccion.asientos, i < a.cantidad else { return }
        guard let oferta = zona.oferta, zona.elegible else {
            mostrarHoja(EstadoPastilla(zona: idx))
            elegirOSoltar(zona)
            return
        }
        let id = a.ids[i]
        let yaElegido = elegidos.contains { (e: AsientoElegido) -> Bool in e.id == id }
        if !yaElegido {
            if ui.faseAsientos != .lista {
                alNecesitarAsientos()
                mostrarHoja(EstadoPastilla(
                    zona: idx, asiento: i,
                    mensaje: ui.faseAsientos == .sinSenal
                        ? "Sin señal: no pudimos ver qué asientos están libres."
                        : "Cargando los asientos…"
                ))
                return
            }
            if ui.estados?.estado(seccion: idx, indice: i) != .disponible {
                mostrarHoja(EstadoPastilla(zona: idx, asiento: i))
                return
            }
        }
        let nuevo = AsientoElegido(
            id: id, ofertaId: oferta.id, zona: zona.nombre, fila: a.filas[i], numero: a.numeros[i],
            palco: a.palcos[i], x: a.xs[i], y: a.ys[i]
        )
        switch SeleccionAsientos.alternar(elegidos, nuevo: nuevo, maximo: maxAsientos) {
        case .cambio(let lista, _):
            Haptica.toque(.light)
            alElegirAsientos(lista, zona)
            mostrarHoja(EstadoPastilla(zona: idx, asiento: i))
        case .lleno(let maximo):
            mostrarHoja(EstadoPastilla(zona: idx, asiento: i, mensaje: "Máximo \(maximo) asientos por compra."))
        }
    }

    private func tocar(_ p: CGPoint) {
        guard let cam = control.camara else { return }
        let w = control.ancho
        let h = control.alto
        let paso = mapa.pasoAsiento * cam.escala
        let zs = zonas.zonas
        // La franja de arriba solo lleva la píldora «ESCENARIO»: el mapa de debajo está recortado, así que nada se elige desde ella.
        // Tocarla lleva al escenario (lo mismo que el chip «Escenario»).
        if FranjaDelEscenario.enLaFranja(y: Double(p.y), activa: control.franjaDelEscenario) {
            control.volarAlEscenario()
            return
        }
        // Solo se tocan asientos cuando se dibujan: con el recinto completo las zonas son bloques y un toque elige la zona.
        // El asiento MÁS CERCANO al dedo dentro de un círculo de 44 pt de diámetro como mínimo (MAPA-R6-07).
        let tocables: Bool = ModoDeAsientos.asientosTocables(
            pasoPx: paso, zoomRelativo: control.zoomRelativo, modo: control.modoDeAsientos
        )
        if mapa.tieneAsientos && tocables {
            let radio: Double = ToqueDeAsiento.radio(pasoPx: paso) * control.densidad
            if let a = ZonasMapa.asientoEnPunto(zs, camara: cam, ancho: w, alto: h, px: Double(p.x), py: Double(p.y), radioPx: radio) {
                tocarAsiento(a.zona, a.asiento)
                return
            }
        }
        guard let i = ZonasMapa.zonaEnPunto(
            zs, camara: cam, ancho: w, alto: h, px: Double(p.x), py: Double(p.y),
            radioPx: ReglasCamara.toqueMin / 2 * control.densidad
        ) else {
            panel.pastilla = nil
            return
        }
        mostrarHoja(EstadoPastilla(zona: i))
        elegirOSoltar(zs[i])
        // Con el mapa acercado, una zona a medio ver se centra al elegirla: la zona de la tarjeta siempre se ve (MAPA-R6-01).
        if i != indiceElegida && !control.enEncuadre && !VisibilidadDeZona.cabeEnMarco(
            zs[i].seccion.limites, camara: cam, ancho: w, alto: h, margen: 8
        ) {
            control.volarAZona(zs[i])
        }
    }
}

// MARK: Lienzo

/// Solo esta vista lee la cámara: cada cuadro de un pellizco la vuelve a pintar a ella y nada más.
@MainActor
private struct MapaCanvas: View {
    let control: ControlMapa
    let pintura: PinturaMapa
    let datos: DatosDeCuadro

    var body: some View {
        let cam = control.camara
        // El modo de asientos depende de la cámara: se calcula aquí, donde ya se lee, y no en la sección entera.
        let cuadro: DatosDeCuadro = datos.conModoAsientos(control.modoDeAsientos)
        Canvas { contexto, tamano in
            guard let cam else { return }
            pintura.pintar(&contexto, tamano: tamano, camara: cam, datos: cuadro)
        }
    }
}

// MARK: Vista previa

/// El plano del recinto de solo lectura, encuadrado completo y sin gestos ni controles: lo que la ficha enseña en «Elige tu lugar»
/// cuando el 3D no está a la vista (o todavía no abre). Es el mismo dibujo del mapa de la compra, no una silueta: un toque lo atiende
/// quien lo contiene (abre el mapa completo).
@MainActor
struct MapaDeVistaPrevia: View {
    let pintura: PinturaMapa
    let datos: DatosDeCuadro
    @State private var control: ControlMapa

    init(mapa: MapaRecinto, pintura: PinturaMapa, datos: DatosDeCuadro) {
        self.pintura = pintura
        self.datos = datos
        _control = State(initialValue: ControlMapa(mapa: mapa))
    }

    var body: some View {
        GeometryReader { geo in
            MapaCanvas(control: control, pintura: pintura, datos: datos)
                .frame(width: geo.size.width, height: geo.size.height)
                .onAppear { control.medir(geo.size) }
                .onChange(of: geo.size) { _, nuevo in control.medir(nuevo) }
        }
        .allowsHitTesting(false)
    }
}

// MARK: Nodos para VoiceOver

/// Un elemento invisible por zona, del tamaño de lo que se ve de ella. Solo existen con VoiceOver encendido.
@MainActor
private struct NodosDeZonas: View {
    let control: ControlMapa
    let zonas: [ZonaMapa]
    let indiceElegida: Int
    let alActivar: (Int) -> Void

    var body: some View {
        let cam = control.camara
        let ancho = control.ancho
        let alto = control.alto
        ZStack(alignment: .topLeading) {
            if let cam {
                ForEach(0..<zonas.count, id: \.self) { (i: Int) in
                    nodo(i, cam, ancho, alto)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .allowsHitTesting(false)
    }

    @ViewBuilder
    private func nodo(_ i: Int, _ cam: Camara, _ ancho: Double, _ alto: Double) -> some View {
        let z = zonas[i]
        let l = z.seccion.limites
        let x0 = max(0, CamaraMapa.mundoAPantallaX(cam, l.minX, ancho: ancho))
        let x1 = min(ancho, CamaraMapa.mundoAPantallaX(cam, l.maxX, ancho: ancho))
        // Bajo la franja del escenario el mapa está recortado: el nodo de la zona mide solo lo que se ve de ella.
        let y0 = max(FranjaDelEscenario.tope(activa: control.franjaDelEscenario), CamaraMapa.mundoAPantallaY(cam, l.minY, alto: alto))
        let y1 = min(alto, CamaraMapa.mundoAPantallaY(cam, l.maxY, alto: alto))
        let elegida = i == indiceElegida
        let rasgos: AccessibilityTraits = elegida ? [.isButton, .isSelected] : [.isButton]
        Color.clear
            .frame(width: max(1, x1 - x0), height: max(1, y1 - y0))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(ZonasMapa.textoAccesibleZona(z, elegida: elegida))
            .accessibilityAddTraits(rasgos)
            .accessibilityHint(z.elegible ? "Elegir esta zona" : "Ver su estado")
            .accessibilityAction { alActivar(i) }
            .offset(x: x0, y: y0)
    }
}
