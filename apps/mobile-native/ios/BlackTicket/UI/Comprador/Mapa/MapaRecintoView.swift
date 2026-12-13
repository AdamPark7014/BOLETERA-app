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
                    maxAsientos: maxAsientos,
                    alElegirZona: alElegirZona, alElegirAsientos: alElegirAsientos,
                    alNecesitarAsientos: alNecesitarAsientos, alReintentarAsientos: alReintentarAsientos
                )
                .id(ObjectIdentifier(pintura))
                .frame(maxWidth: .infinity)
                .frame(height: alto)
                .frame(maxHeight: alto == nil ? CGFloat.infinity : nil)
                .clipShape(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(piel.borde, lineWidth: 1))
                LeyendaMapa(tramos: zonas.tramos, hayAgotadas: zonas.hayAgotadas, conAsientos: mapa.tieneAsientos)
            }
        }
    }
}

/// El lienzo con su cámara, gestos, controles y pastilla.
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
    let alElegirZona: (ZonaMapa) -> Void
    let alElegirAsientos: ([AsientoElegido], ZonaMapa) -> Void
    let alNecesitarAsientos: () -> Void
    let alReintentarAsientos: () -> Void

    @State private var control: ControlMapa
    @State private var pastilla: EstadoPastilla?
    @State private var lector: Bool = UIAccessibility.isVoiceOverRunning

    init(
        ui: MapaUi, mapa: MapaRecinto, zonas: MapaZonas, pintura: PinturaMapa,
        ofertaElegidaId: String?, elegidos: [AsientoElegido], enfoque: EnfoqueMapa?, maxAsientos: Int,
        alElegirZona: @escaping (ZonaMapa) -> Void,
        alElegirAsientos: @escaping ([AsientoElegido], ZonaMapa) -> Void,
        alNecesitarAsientos: @escaping () -> Void,
        alReintentarAsientos: @escaping () -> Void
    ) {
        self.ui = ui
        self.mapa = mapa
        self.zonas = zonas
        self.pintura = pintura
        self.ofertaElegidaId = ofertaElegidaId
        self.elegidos = elegidos
        self.enfoque = enfoque
        self.maxAsientos = maxAsientos
        self.alElegirZona = alElegirZona
        self.alElegirAsientos = alElegirAsientos
        self.alNecesitarAsientos = alNecesitarAsientos
        self.alReintentarAsientos = alReintentarAsientos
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

    var body: some View {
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
                controles
                if ui.faseAsientos == .sinSenal && mapa.tieneAsientos && control.cercaDeAsientos {
                    AvisoSinSenalAsientos(reintentar: alReintentarAsientos)
                        .frame(maxWidth: 280)
                        .padding(Esp.mini)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                }
                if let p = pastilla, p.zona >= 0, p.zona < zonas.zonas.count {
                    PastillaAnclada(
                        control: control, pintura: pintura, zonaIdx: p.zona, zona: zonas.zonas[p.zona],
                        asiento: p.asiento, reducido: sinMovimiento, lector: lector
                    ) {
                        ContenidoPastilla(
                            zona: zonas.zonas[p.zona], zonaIdx: p.zona, estado: p, ui: ui, elegidos: elegidos,
                            control: control,
                            colorTramo: tramoColor(zonas.zonas[p.zona]),
                            alCerrar: { pastilla = nil },
                            alVerAsientos: {
                                alNecesitarAsientos()
                                control.volarAAsientos(zonas.zonas[p.zona])
                            }
                        )
                    }
                    .id("\(p.zona)|\(p.asiento)")
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
            .onAppear { control.medir(geo.size) }
            .onChange(of: geo.size) { _, nuevo in control.medir(nuevo) }
        }
        .background(Color(hex: PaletaMapa.fondo))
        .onChange(of: sinMovimiento, initial: true) { _, v in control.reducido = v }
        .onChange(of: enfoque) { _, nuevo in enfocar(nuevo) }
        .onChange(of: control.cercaDeAsientos) { _, cerca in
            // Pedir los asientos la primera vez que se acerca lo bastante para verlos.
            if cerca && mapa.tieneAsientos { alNecesitarAsientos() }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIAccessibility.voiceOverStatusDidChangeNotification)) { _ in
            lector = UIAccessibility.isVoiceOverRunning
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(ZonasMapa.textoDelMapa(mapa))
    }

    private var controles: some View {
        ZStack {
            ChipVerTodo {
                pastilla = nil
                control.verTodo()
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
            .padding(Esp.mini)

            VStack(spacing: 0) {
                BotonMapa(icono: "plus", descripcion: "Acercar el mapa") { control.acercar(1.8) }
                BotonMapa(icono: "minus", descripcion: "Alejar el mapa") { control.acercar(1 / 1.8) }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
            .padding(Esp.mini)
        }
    }

    private func tramoColor(_ z: ZonaMapa) -> Color {
        if z.tramo >= 0, z.tramo < zonas.tramos.count { return Color(hex: zonas.tramos[z.tramo].color) }
        return Color(hex: z.borde)
    }

    // MARK: Elegir

    private func enfocar(_ nuevo: EnfoqueMapa?) {
        guard let e = nuevo else { return }
        guard let i = zonas.indiceDeOferta(e.ofertaId), control.camara != nil else { return }
        control.volarAZona(zonas.zonas[i])
        pastilla = EstadoPastilla(zona: i)
    }

    /// Lo que hace VoiceOver al activar una zona: la misma acción que un toque.
    private func activarZona(_ i: Int) {
        guard i >= 0, i < zonas.zonas.count else { return }
        pastilla = EstadoPastilla(zona: i)
        if zonas.zonas[i].elegible { alElegirZona(zonas.zonas[i]) }
    }

    private func tocarAsiento(_ idx: Int, _ i: Int) {
        let zona = zonas.zonas[idx]
        guard let a = zona.seccion.asientos, i < a.cantidad else { return }
        guard let oferta = zona.oferta, zona.elegible else {
            pastilla = EstadoPastilla(zona: idx)
            return
        }
        let id = a.ids[i]
        let yaElegido = elegidos.contains { (e: AsientoElegido) -> Bool in e.id == id }
        if !yaElegido {
            if ui.faseAsientos != .lista {
                alNecesitarAsientos()
                pastilla = EstadoPastilla(
                    zona: idx, asiento: i,
                    mensaje: ui.faseAsientos == .sinSenal
                        ? "Sin señal: no pudimos ver qué asientos están libres."
                        : "Cargando los asientos…"
                )
                return
            }
            if ui.estados?.estado(seccion: idx, indice: i) != .disponible {
                pastilla = EstadoPastilla(zona: idx, asiento: i)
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
            pastilla = EstadoPastilla(zona: idx, asiento: i)
        case .lleno(let maximo):
            pastilla = EstadoPastilla(zona: idx, asiento: i, mensaje: "Máximo \(maximo) asientos por compra.")
        }
    }

    private func tocar(_ p: CGPoint) {
        guard let cam = control.camara else { return }
        let w = control.ancho
        let h = control.alto
        let paso = mapa.pasoAsiento * cam.escala
        let zs = zonas.zonas
        if mapa.tieneAsientos && paso >= ReglasCamara.asientoTocable {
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
        pastilla = EstadoPastilla(zona: i)
        if zs[i].elegible { alElegirZona(zs[i]) }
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

// MARK: Pastilla

/// Pone la pastilla encima de la zona (o del asiento) tocada: arriba si hay lugar y abajo si no.
private struct DisposicionPastilla: Layout {
    var ancla: CGPoint

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        proposal.replacingUnspecifiedDimensions()
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let hijo = subviews.first else { return }
        let margen: CGFloat = 8
        let separacion: CGFloat = 14
        let maxAncho = max(0, min(bounds.width - 16, 300))
        let tam = hijo.sizeThatFits(ProposedViewSize(width: maxAncho, height: max(0, bounds.height - 16)))
        let x = min(max(ancla.x - tam.width / 2, margen), max(margen, bounds.width - tam.width - margen))
        let arriba = ancla.y - tam.height - separacion
        let y = arriba >= margen ? arriba : min(ancla.y + separacion, max(margen, bounds.height - tam.height - margen))
        hijo.place(
            at: CGPoint(x: bounds.minX + x, y: bounds.minY + y), anchor: .topLeading,
            proposal: ProposedViewSize(width: tam.width, height: tam.height)
        )
    }
}

@MainActor
private struct PastillaAnclada<Contenido: View>: View {
    let control: ControlMapa
    let pintura: PinturaMapa
    let zonaIdx: Int
    let zona: ZonaMapa
    let asiento: Int
    let reducido: Bool
    let lector: Bool
    @ViewBuilder let contenido: () -> Contenido

    @State private var aparece: Bool = false

    var body: some View {
        let cam = control.camara
        let w = control.ancho
        let h = control.alto
        DisposicionPastilla(ancla: ancla(cam, w, h)) {
            contenido()
                .opacity(aparece || reducido ? 1 : 0)
                .scaleEffect(aparece || reducido ? 1 : 0.92)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onAppear {
            if reducido {
                aparece = true
            } else {
                withAnimation(.spring(response: 0.3, dampingFraction: 0.7)) { aparece = true }
            }
        }
    }

    private func ancla(_ cam: Camara?, _ w: Double, _ h: Double) -> CGPoint {
        guard let cam else { return CGPoint(x: w / 2, y: h / 2) }
        if asiento >= 0, let a = zona.seccion.asientos, asiento < a.cantidad {
            let x = min(max(CamaraMapa.mundoAPantallaX(cam, a.xs[asiento], ancho: w), 0), w)
            let y = min(max(CamaraMapa.mundoAPantallaY(cam, a.ys[asiento], alto: h), 0), h)
            return CGPoint(x: x, y: y)
        }
        return pintura.anclaDeZona(zonaIdx, cam: cam, w: w, h: h)
    }
}

@MainActor
private struct ContenidoPastilla: View {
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

    private var textos: (titulo: String, linea2: String, linea3: String?, delAsiento: Bool) {
        if estado.asiento >= 0, let a = zona.seccion.asientos, estado.asiento < a.cantidad {
            let id = a.ids[estado.asiento]
            let elegido = elegidos.contains { (e: AsientoElegido) -> Bool in e.id == id }
            let estadoAsiento: EstadoAsiento? = ui.faseAsientos == .lista
                ? ui.estados?.estado(seccion: zonaIdx, indice: estado.asiento)
                : nil
            var partes: [String] = [zona.nombre]
            if let o = zona.oferta { partes.append(CompradorLogica.precio(o.allInPrice)) }
            return (
                a.descripcion(estado.asiento),
                partes.joined(separator: " · "),
                estado.mensaje ?? SeleccionAsientos.textoDeEstado(estadoAsiento, elegido: elegido),
                true
            )
        }
        return (
            zona.nombre,
            ZonasMapa.resumenDePastilla(zona),
            estado.mensaje ?? (zona.visibilidadLimitada ? "Visibilidad limitada" : nil),
            false
        )
    }

    var body: some View {
        let t = textos
        let verAsientos = !t.delAsiento && zona.elegible && zona.seccion.tieneAsientos && !control.asientosTocables
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 0) {
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: Esp.s) {
                        if zona.tramo >= 0 {
                            Circle().fill(colorTramo).frame(width: 10, height: 10)
                        }
                        Text(t.titulo)
                            .font(Tipo.cuerpoSemi)
                            .foregroundStyle(piel.tinta)
                            .lineLimit(3)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Text(t.linea2)
                        .font(Tipo.secundarioNegrita)
                        .monospacedDigit()
                        .foregroundStyle(zona.agotada ? piel.tintaSuave : Marca.doradoSuave)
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
            if verAsientos {
                Button(action: alVerAsientos) {
                    Text("Elegir asientos")
                        .font(Tipo.secundarioSemi)
                        .foregroundStyle(Marca.doradoSuave)
                        .padding(.horizontal, Esp.s)
                        .frame(minHeight: Alto.toque)
                        .contentShape(Rectangle())
                }
                .buttonStyle(EstiloPresionado())
                .padding(.trailing, Esp.s)
            }
        }
        .padding(.leading, Esp.m)
        .padding(.vertical, Esp.s)
        .padding(.trailing, Esp.mini)
        .frame(minWidth: 200, alignment: .leading)
        .background(Color(hex: 0x141414, opacidad: 0.96), in: RoundedRectangle(cornerRadius: Radio.campo, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radio.campo, style: .continuous).stroke(Color(hex: 0x3A3A3A), lineWidth: 1))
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
