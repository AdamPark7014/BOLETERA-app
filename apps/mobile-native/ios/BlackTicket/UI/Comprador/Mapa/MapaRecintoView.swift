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
        } else if ui.fase == .sinMapa || ui.mapa == nil || zonas == nil || (zonas?.zonas.isEmpty ?? true) || pintura == nil {
            SinMapaAviso()
        } else if let mapa = ui.mapa, let zonas, let pintura {
            VStack(spacing: 0) {
                MapaLienzo(
                    ui: ui, mapa: mapa, zonas: zonas, pintura: pintura,
                    ofertaElegidaId: ofertaElegidaId, elegidos: asientosElegidos, enfoque: enfoque,
                    maxAsientos: maxAsientos, alto: alto,
                    leyenda: LeyendaMapa(
                        tramos: zonas.tramos, hayAgotadas: zonas.hayAgotadas, conAsientos: mapa.tieneAsientos,
                        hayEleccion: !asientosElegidos.isEmpty
                    ),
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

/// El lienzo con su cámara, gestos, controles y pastilla.
@MainActor
private struct MapaLienzo: View {
    @Environment(\.piel) private var piel
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @ScaledMetric(relativeTo: .caption) private var letraBase: CGFloat = 12

    let ui: MapaUi
    let mapa: MapaRecinto
    let zonas: MapaZonas
    let pintura: PinturaMapa
    let ofertaElegidaId: String?
    let elegidos: [AsientoElegido]
    let enfoque: EnfoqueMapa?
    let maxAsientos: Int
    /// Alto del plano (una columna, dentro del scroll); `nil`: el plano llena el espacio que le den (dos paneles).
    let alto: CGFloat?
    /// La leyenda va pegada al plano y sus controles, ANTES de la tarjeta de la zona: así no queda separada de él por el
    /// lugar reservado de la tarjeta en iPad (MAPA-R4-09).
    let leyenda: LeyendaMapa
    let alElegirZona: (ZonaMapa) -> Void
    let alElegirAsientos: ([AsientoElegido], ZonaMapa) -> Void
    let alNecesitarAsientos: () -> Void
    let alReintentarAsientos: () -> Void
    let alAbrirHoja: () -> Void
    let alTocarAgotada: (ZonaMapa) -> Void
    let alAvisarme: ((Oferta) -> Void)?

    @State private var control: ControlMapa
    @State private var pastilla: EstadoPastilla?
    @State private var lector: Bool = UIAccessibility.isVoiceOverRunning

    init(
        ui: MapaUi, mapa: MapaRecinto, zonas: MapaZonas, pintura: PinturaMapa,
        ofertaElegidaId: String?, elegidos: [AsientoElegido], enfoque: EnfoqueMapa?, maxAsientos: Int, alto: CGFloat?,
        leyenda: LeyendaMapa,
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
        self.alto = alto
        self.leyenda = leyenda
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
            zonaPastilla: pastilla?.zona ?? -1,
            elegidos: elegidos,
            idsElegidos: Set(elegidos.map { (a: AsientoElegido) -> String in a.id }),
            estados: ui.faseAsientos == .lista ? ui.estados : nil,
            escalaLetra: min(max(Double(letraBase) / 12, 1), 1.3)
        )
    }

    /// iPhone acostado: casi no hay alto. Los controles pasan a una columna a la derecha del plano y la hoja de la zona no
    /// reserva su lugar (el plano se acomoda cuando aparece); así el recinto sigue a la vista (capataz r4, horizontal).
    private var pantallaBaja: Bool { claseVertical == .compact }

    /// Cuántos grados hay que girar una flecha que apunta hacia arriba para que apunte al escenario (arriba = 0).
    private var giroHaciaElEscenario: Double {
        (direccionDelEscenario(mapa) ?? 270) - 270
    }

    var body: some View {
        VStack(spacing: Esp.s) {
            if pantallaBaja {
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
            leyenda
            hojaDeZona
        }
        .onChange(of: sinMovimiento, initial: true) { _, v in control.reducido = v }
        .onChange(of: enfoque) { _, nuevo in enfocar(nuevo) }
        .onChange(of: control.cercaDeAsientos) { _, cerca in
            // Pedir los asientos la primera vez que se acerca lo bastante para verlos.
            if cerca && mapa.tieneAsientos { alNecesitarAsientos() }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIAccessibility.voiceOverStatusDidChangeNotification)) { _ in
            lector = UIAccessibility.isVoiceOverRunning
        }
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

    /// Ver todo, alejar y acercar: una barra de 48 pt bajo el plano, con su propio margen (nada queda sobre el recinto).
    private var barraDeControles: some View {
        HStack(spacing: Esp.s) {
            ChipVerTodo {
                pastilla = nil
                control.verTodo()
            }
            if mapa.escenario != nil {
                ChipEscenario(
                    nombre: mapa.escenario?.tipo == .cancha ? "Cancha" : "Escenario",
                    giro: giroHaciaElEscenario,
                    soloIcono: Adaptable.esLetraGrande(tamanoLetra)
                ) {
                    control.volarAlEscenario()
                }
            }
            Spacer(minLength: Esp.s)
            BotonMapa(icono: "minus", descripcion: "Alejar el mapa") { control.acercar(1 / 1.8) }
            BotonMapa(icono: "plus", descripcion: "Acercar el mapa") { control.acercar(1.8) }
        }
        .frame(minHeight: Alto.toque)
    }

    /// Ver todo, acercar y alejar en una columna de 48 pt al lado del plano (teléfono acostado).
    private var columnaDeControles: some View {
        VStack(spacing: Esp.s) {
            BotonMapa(icono: "arrow.up.left.and.arrow.down.right", descripcion: "Ver todo el recinto") {
                pastilla = nil
                control.verTodo()
            }
            if mapa.escenario != nil {
                BotonMapa(
                    icono: "arrow.up",
                    descripcion: mapa.escenario?.tipo == .cancha ? "Ir a la cancha" : "Ir al escenario",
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

    /// La zona (o el asiento) tocado: una hoja opaca bajo el plano. En dos paneles el lugar de la hoja queda reservado
    /// para que el plano no cambie de tamaño (y la cámara no se vuelva a medir) al tocar una zona.
    @ViewBuilder
    private var hojaDeZona: some View {
        Group {
            if let p = pastilla, p.zona >= 0, p.zona < zonas.zonas.count {
                HojaDeZona(
                    zona: zonas.zonas[p.zona], zonaIdx: p.zona, estado: p, ui: ui, elegidos: elegidos,
                    control: control,
                    colorTramo: tramoColor(zonas.zonas[p.zona]),
                    alCerrar: { pastilla = nil },
                    alVerAsientos: {
                        alNecesitarAsientos()
                        control.volarAAsientos(zonas.zonas[p.zona])
                    },
                    alAvisarme: avisarmeDe(zonas.zonas[p.zona])
                )
                .id("\(p.zona)|\(p.asiento)")
                .transition(.opacity)
            } else if alto == nil && !pantallaBaja {
                Text("Toca una zona del mapa para ver su precio y cuántos quedan.")
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.top, Esp.s)
            }
        }
        .frame(minHeight: (alto == nil && !pantallaBaja) ? CompradorMedidas.altoHojaReservada : 0, alignment: .top)
        .id(MapaDeFicha.idDeLaHoja)
        .animation(sinMovimiento ? nil : Animation.easeOut(duration: 0.2), value: pastilla)
    }

    /// «Avisarme si se libera» de una zona agotada, si la ficha lo ofrece.
    private func avisarmeDe(_ z: ZonaMapa) -> (() -> Void)? {
        guard let oferta = z.oferta, z.agotada, let alAvisarme else { return nil }
        return { alAvisarme(oferta) }
    }

    private func tramoColor(_ z: ZonaMapa) -> Color {
        if z.tramo >= 0, z.tramo < zonas.tramos.count { return Color(hex: zonas.tramos[z.tramo].color) }
        return Color(hex: z.borde)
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
        pastilla = EstadoPastilla(zona: i)
    }

    /// Un toque del usuario en el mapa abre la hoja de la zona (o del asiento) y la ficha la trae a la vista.
    private func mostrarHoja(_ estado: EstadoPastilla) {
        pastilla = estado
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
        // Solo se tocan asientos cuando se dibujan: con el recinto completo las zonas son bloques y un toque elige la zona.
        if mapa.tieneAsientos && VistaAsientos.asientosTocables(pasoPx: paso, zoomRelativo: control.zoomRelativo) {
            let radio = ZonasMapa.radioDeToqueAsiento(pasoPx: paso, densidad: control.densidad)
            if let a = ZonasMapa.asientoEnPunto(zs, camara: cam, ancho: w, alto: h, px: Double(p.x), py: Double(p.y), radioPx: radio) {
                tocarAsiento(a.zona, a.asiento)
                return
            }
        }
        guard let i = ZonasMapa.zonaEnPunto(
            zs, camara: cam, ancho: w, alto: h, px: Double(p.x), py: Double(p.y),
            radioPx: ReglasCamara.toqueMin / 2 * control.densidad
        ) else {
            pastilla = nil
            return
        }
        mostrarHoja(EstadoPastilla(zona: i))
        elegirOSoltar(zs[i])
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
        Canvas { contexto, tamano in
            guard let cam else { return }
            pintura.pintar(&contexto, tamano: tamano, camara: cam, datos: datos)
        }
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
        let y0 = max(0, CamaraMapa.mundoAPantallaY(cam, l.minY, alto: alto))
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

// MARK: Hoja de la zona

/// La zona o el asiento tocado, en una hoja OPACA bajo el plano (capataz r3, MAPA-R3-05): nombre, precio y cuántos quedan,
/// y, si la zona tiene asientos numerados, el botón «Elegir asientos» (relleno, 48 pt). Antes era una pastilla translúcida
/// sobre el mapa que tapaba filas y el escenario y dejaba ver puntos a través del texto.
@MainActor
private struct HojaDeZona: View {
    @Environment(\.piel) private var piel

    let zona: ZonaMapa
    let zonaIdx: Int
    let estado: EstadoPastilla
    let ui: MapaUi
    let elegidos: [AsientoElegido]
    let control: ControlMapa
    let colorTramo: Color
    let alCerrar: () -> Void
    let alVerAsientos: () -> Void
    /// «Avisarme si se libera» (zona agotada con lista de espera); `nil` si la ficha no lo ofrece.
    let alAvisarme: (() -> Void)?

    private var textos: (titulo: String, linea2: String, linea3: String?, delAsiento: Bool) {
        let nombre: String = ZonasMapa.nombreDeNegocio(zona)
        if estado.asiento >= 0, let a = zona.seccion.asientos, estado.asiento < a.cantidad {
            let id = a.ids[estado.asiento]
            let elegido = elegidos.contains { (e: AsientoElegido) -> Bool in e.id == id }
            let estadoAsiento: EstadoAsiento? = ui.faseAsientos == .lista
                ? ui.estados?.estado(seccion: zonaIdx, indice: estado.asiento)
                : nil
            var partes: [String] = [nombre]
            if let o = zona.oferta { partes.append(PrecioFicha.texto(o.allInPrice)) }
            // Con varios asientos elegidos la tarjeta dice todos, no solo el último que se tocó (MAPA-R4-06).
            var estadoTexto: String = SeleccionAsientos.textoDeEstado(estadoAsiento, elegido: elegido)
            if elegido && elegidos.count > 1 {
                estadoTexto = "Elegido · tus asientos: " + TextoBarraMapa.asientosCompactos(elegidos)
            }
            return (
                a.descripcion(estado.asiento),
                partes.joined(separator: " · "),
                estado.mensaje ?? estadoTexto,
                true
            )
        }
        return (
            nombre,
            ZonasMapa.resumenDePastilla(zona),
            estado.mensaje ?? MapaTarjetaReglas.nota(
                elegible: zona.elegible, agotada: zona.agotada, tieneOferta: zona.oferta != nil,
                tieneAsientos: zona.seccion.tieneAsientos, visibilidadLimitada: zona.visibilidadLimitada
            ),
            false
        )
    }

    /// Lo que ofrece la tarjeta de la zona (MAPA-R4-01 y MAPA-R4-02).
    private var accion: AccionDeTarjetaDeZona {
        MapaTarjetaReglas.accion(
            elegible: zona.elegible, agotada: zona.agotada, tieneOferta: zona.oferta != nil,
            tieneAsientos: zona.seccion.tieneAsientos, esDeAsiento: estado.asiento >= 0
        )
    }

    var body: some View {
        let t = textos
        VStack(alignment: .leading, spacing: Esp.s) {
            HStack(alignment: .top, spacing: Esp.s) {
                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                        if zona.tramo >= 0 {
                            Circle().fill(colorTramo).frame(width: 10, height: 10)
                        }
                        Text(t.titulo)
                            .font(Tipo.cuerpoSemi)
                            .foregroundStyle(piel.tinta)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Text(t.linea2)
                        .font(Tipo.secundarioNegrita)
                        .monospacedDigit()
                        .foregroundStyle(zona.agotada ? piel.tintaSuave : Marca.doradoSuave)
                        .fixedSize(horizontal: false, vertical: true)
                    if let linea3 = t.linea3 {
                        Text(linea3)
                            .font(Tipo.etiqueta)
                            .foregroundStyle(estado.mensaje != nil ? piel.aviso : piel.tintaSuave)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(.top, Esp.mini)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)

                Button(action: alCerrar) {
                    Image(systemName: "xmark")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(piel.tintaSuave)
                        .frame(width: Alto.toque, height: Alto.toque)
                        .contentShape(Rectangle())
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityLabel("Cerrar")
            }
            // «Elegir asientos» sale SIEMPRE que la zona tiene asientos numerados, aunque el mapa ya esté lo bastante cerca
            // para tocarlos: llevar el mapa a ellos es la acción clara de zona a asientos en toda variante (MAPA-R4-01).
            switch accion {
            case .elegirAsientos:
                BotonBT(titulo: "Elegir asientos", estilo: .primario, alto: Alto.toque, tamano: 16) {
                    alVerAsientos()
                }
                .accessibilityIdentifier("mapa.zona.elegirAsientos")
            case .avisarmeSiSeLibera:
                if let alAvisarme {
                    BotonBT(titulo: "Avisarme si se libera", estilo: .secundario, icono: "bell.badge.fill", color: ColorModulo.ambar, alto: Alto.toque, tamano: 16) {
                        alAvisarme()
                    }
                    .accessibilityIdentifier("mapa.zona.avisarme")
                }
            case .ninguna:
                EmptyView()
            }
        }
        .padding(.leading, Esp.m)
        .padding(.top, Esp.s)
        .padding(.bottom, Esp.m)
        .padding(.trailing, Esp.mini)
        .frame(maxWidth: .infinity, alignment: .leading)
        // Opaca: sin transparencia, nada se ve a través del texto.
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(colorTramo.opacity(0.7), lineWidth: 1))
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
        .onAppear { anunciar(t) }
    }

    /// Con VoiceOver, la pastilla se lee sola al aparecer (es una región viva, como en Android).
    private func anunciar(_ t: (titulo: String, linea2: String, linea3: String?, delAsiento: Bool)) {
        guard UIAccessibility.isVoiceOverRunning else { return }
        var partes = [t.titulo, t.linea2]
        if let l3 = t.linea3 { partes.append(l3) }
        AccessibilityNotification.Announcement(partes.joined(separator: ". ")).post()
    }
}
