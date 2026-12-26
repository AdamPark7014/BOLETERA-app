import Observation
import SwiftUI

// El visor 3D dentro de la ficha del evento y de la elección de lugares (Plano · 3D). Sigue `INTEGRAR.md` de M-3D:
// el visor es un componente aparte (`UI/Visor3D`) y aquí solo se conecta a la compra.
//
// Reglas de la integración:
//  - La app manda. Un asiento tocado en el 3D pasa por las MISMAS reglas que el plano 2D (`SeleccionAsientos`: máximo por
//    compra, una sola zona, asiento libre). Si la compra lo rechaza, el 3D se corrige con `control.fijarSeleccion`.
//  - El visor no recalcula precios ni disponibilidad: la compra cotiza y aparta con `basePrice`/`allInPrice` del API.
//  - Si el evento no tiene mapa 3D (o el visor no lo puede armar), el selector «Plano · 3D» no se ofrece: nada de errores.
//  - El plano 2D y el 3D comparten lo elegido: `modelo.asientosElegidos` es la única fuente.

/// El estado del 3D de UNA ficha: si está abierto, los datos armados, el control del visor y los avisos. Vive dentro de
/// `EventoModelo` (`modelo.vista3D`); el modelo conecta los toques del 3D con la selección de asientos.
@MainActor
@Observable
final class Vista3DDeFicha {
    /// El visor está a la vista (en lugar del plano).
    private(set) var activa = false
    /// Mientras se piden los estados de asiento y se arma la escena.
    private(set) var cargando = false
    /// Lo que se le da al visor. `nil` hasta que se arma.
    private(set) var datos: DatosVisor3D?
    /// El evento no tiene mapa 3D (o no se pudo armar): no se vuelve a ofrecer.
    private(set) var noDisponible = false
    /// Un visor nuevo por cada vez que se abre: el estado del puente de una página anterior no sirve para la nueva.
    private(set) var control = ControlVisor3D()
    /// «Máximo 6 asientos por compra.»: se dice bajo el visor unos segundos.
    private(set) var aviso: String?
    /// La persona tocó «Plano»: el 3D deja de abrirse solo en esta ficha.
    private(set) var prefierePlano = false
    /// La pantalla completa del mapa está abierta: la ficha suelta su visor (dos escenas 3D a la vez no caben en el teléfono).
    private(set) var enPantallaCompleta = false
    /// El 3D no abrió o se veía en negro y la ficha pasó sola al plano: esto es lo que se le dice a la persona (hasta que vuelva a tocar «3D»).
    private(set) var avisoDeFallo: String?

    @ObservationIgnored private var abiertoSolo = false
    @ObservationIgnored private var eventoCrudo: Data?
    @ObservationIgnored private var eventId: String?
    @ObservationIgnored private var tarea: Task<Void, Never>?
    @ObservationIgnored private var tareaAviso: Task<Void, Never>?

    /// El evento trae mapa y el 3D no falló: el selector se ofrece.
    var ofrece: Bool { eventoCrudo != nil && !noDisponible }

    /// Guarda la respuesta cruda de `GET discovery/events/:slug` (de ahí salen el mapa, las ofertas y la moneda).
    func recordar(evento datos: Data?, eventId: String) {
        if self.eventId != eventId {
            cerrar()
            noDisponible = false
            prefierePlano = false
            abiertoSolo = false
            avisoDeFallo = nil
        }
        self.eventId = eventId
        eventoCrudo = datos
    }

    /// Abre el 3D. `desdeAsiento`: entra directo a la vista desde ese asiento («Desde tu asiento»).
    func abrir(api: ApiComprador, seleccion: [String], oscuro: Bool, desdeAsiento: String? = nil) {
        guard ofrece, let crudo = eventoCrudo, let id = eventId else { return }
        if activa && (cargando || datos != nil) {
            if let desdeAsiento, datos != nil { control.verDesdeAsiento(desdeAsiento) }
            return
        }
        tarea?.cancel()
        // Calidad de arranque: la más baja que trae el visor si el teléfono pide menos movimiento, está caliente o ahorra energía.
        let calidadDeArranque: CalidadVisor3D = Visor3DEstilo.calidadActual()
        activa = true
        cargando = true
        datos = nil
        avisoDeFallo = nil
        DiagnosticoVisor3D.compartido.reiniciar()
        control = ControlVisor3D()
        tarea = Task { [weak self] in
            // Los asientos vendidos y apartados: si no llegan, el 3D abre igual (el apartado rechaza lo que ya no esté libre).
            let interactivo: String? = try? await api.estadoInteractivo3D(eventId: id)
            let armado: DatosVisor3D? = await Task.detached(priority: .userInitiated) { () -> DatosVisor3D? in
                guard let texto = String(data: crudo, encoding: .utf8) else { return nil }
                // «Desde tu asiento» abre ya mirando desde esa butaca; si no, el recinto entero.
                return DatosVisor3D.desdeEvento(
                    texto, interactiveJson: interactivo, tema: oscuro ? .noche : .marfil, calidad: calidadDeArranque,
                    seleccion: seleccion, modo: desdeAsiento == nil ? .orbit : .seat, asientoId: desdeAsiento
                )
            }.value
            guard let self, !Task.isCancelled, self.activa else { return }
            self.cargando = false
            if let armado {
                self.datos = armado
            } else {
                // Sin mapa 3D: el visor se oculta para siempre en esta ficha, sin errores.
                self.noDisponible = true
                self.activa = false
            }
        }
    }

    /// El 3D es la entrada principal de la ficha: se abre solo, UNA vez por ficha, y nunca si la persona ya eligió el plano.
    /// Si no abre (sin WebGL, sin memoria, tarda), la ficha se queda con el plano como siempre y sin avisos de error.
    func abrirPorOmision(api: ApiComprador, seleccion: [String], oscuro: Bool) {
        guard ofrece, !activa, !prefierePlano, !abiertoSolo else { return }
        abiertoSolo = true
        abrir(api: api, seleccion: seleccion, oscuro: oscuro)
    }

    /// «Plano»: la persona prefiere el plano; el 3D no vuelve a abrirse solo (sigue a un toque en «3D»).
    func elegirPlano() {
        prefierePlano = true
        cerrar()
    }

    /// La pantalla completa del mapa se abrió o se cerró. Con ella abierta, el visor de la ficha se suelta (libera la escena); al
    /// volver se arma otra vez, con su estado limpio (la página anterior ya no existe).
    ///
    /// En cada cambio el control es NUEVO, no el mismo «reintentado»: `reintentar()` no borra el modo («Desde tu asiento» de la pantalla
    /// completa se colaba a la ficha), la capa ni la calidad, y reusar el control de una página que ya no existe dejaba a la ficha con
    /// el estado del visor anterior. Quien llama avisa del cierre cuando la pantalla completa YA terminó de irse (`onDismiss`).
    func fijarPantallaCompleta(_ abierta: Bool) {
        guard enPantallaCompleta != abierta else { return }
        enPantallaCompleta = abierta
        guard Self.debeRehacerElControl(activa: activa, hayDatos: datos != nil) else { return }
        control = ControlVisor3D()
        DiagnosticoVisor3D.compartido.anotar("[app] control nuevo del visor al \(abierta ? "abrir" : "cerrar") el mapa completo")
    }

    /// Solo hay un visor que rearmar si el 3D está a la vista y ya tenía sus datos.
    static func debeRehacerElControl(activa: Bool, hayDatos: Bool) -> Bool { activa && hayDatos }

    /// Este teléfono no puede dibujar el 3D (sin WebGL): se vuelve al plano y no se ofrece otra vez en esta ficha, sin avisos de error.
    func retirar() {
        cerrar()
        noDisponible = true
    }

    /// El 3D no abrió (sin WebGL, sin memoria, tardó) o abrió y se ve en negro: NUNCA se deja un rectángulo negro ni un respaldo a medias.
    /// La ficha pasa sola al plano y dice por qué, con palabras de persona. Sin WebGL ya no se ofrece «3D»; con lo demás se puede reintentar.
    func caerAlPlano(codigo: String) {
        let aviso: String = PuenteVisor3D.avisoAlCaer(codigo: codigo, aparato: TextosSalida.aparatoActual())
        DiagnosticoVisor3D.compartido.anotar("[app] la ficha pasa al plano: \(codigo)")
        cerrar()
        prefierePlano = true
        if codigo == "sin-webgl" { noDisponible = true }
        avisoDeFallo = aviso
    }

    /// El aviso ya se leyó.
    func olvidarAvisoDeFallo() { avisoDeFallo = nil }

    /// Vuelve al plano 2D.
    func cerrar() {
        tarea?.cancel()
        tareaAviso?.cancel()
        activa = false
        cargando = false
        datos = nil
        aviso = nil
    }

    func decir(_ texto: String) {
        aviso = texto
        tareaAviso?.cancel()
        tareaAviso = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 3_500_000_000)
            guard !Task.isCancelled else { return }
            self?.aviso = nil
        }
    }
}

// MARK: Toques del 3D → compra

extension EventoModelo {

    /// El selector «Plano · 3D» se ofrece: el evento trae mapa y el mapa 2D ya se leyó.
    var puedeVer3D: Bool { vista3D.ofrece && mapaUi.fase == .listo }

    /// Lo que avisa el visor: un asiento o la pista tocada.
    func atender3D(_ evento: EventoVisor3D) {
        switch evento {
        case let .asientoTocado(id, _, _, _, _, _, seleccionado):
            tocarAsiento3D(id: id, quedoElegido: seleccionado)
        case let .zonaTocada(id, _):
            tocarZona3D(id: id)
        case .sinWebGL:
            vista3D.retirar()
        default:
            break
        }
    }

    /// Dónde está un asiento en las zonas del mapa (por su id del API).
    private func ubicarAsiento(_ id: String) -> (zona: Int, indice: Int)? {
        guard let zonas = zonasMapa else { return nil }
        for (i, z) in zonas.zonas.enumerated() {
            guard let a = z.seccion.asientos, let j = a.ids.firstIndex(of: id) else { continue }
            return (i, j)
        }
        return nil
    }

    private func tocarAsiento3D(id: String, quedoElegido: Bool) {
        defer { vista3D.control.fijarSeleccion(asientosElegidos.map { (a: AsientoElegido) -> String in a.id }) }
        guard let zonas = zonasMapa, let sitio = ubicarAsiento(id) else { return }
        let zona: ZonaMapa = zonas.zonas[sitio.zona]
        guard let a = zona.seccion.asientos, let oferta = zona.oferta, zona.elegible else {
            vista3D.decir("Esa zona no está a la venta.")
            return
        }
        let yaElegido: Bool = asientosElegidos.contains { (e: AsientoElegido) -> Bool in e.id == id }
        // El visor ya marcó (o desmarcó) el asiento: solo se actúa si la compra no lo tenía igual.
        if quedoElegido == yaElegido { return }
        if quedoElegido {
            // Un asiento que ya no está libre no se elige (si los estados del 2D ya se leyeron, mandan ellos).
            if mapaUi.faseAsientos == .lista, mapaUi.estados?.estado(seccion: sitio.zona, indice: sitio.indice) != .disponible {
                vista3D.decir("Ese asiento ya no está libre.")
                return
            }
        }
        let nuevo = AsientoElegido(
            id: id, ofertaId: oferta.id, zona: zona.nombre, fila: a.filas[sitio.indice], numero: a.numeros[sitio.indice],
            palco: a.palcos[sitio.indice], x: a.xs[sitio.indice], y: a.ys[sitio.indice]
        )
        switch SeleccionAsientos.alternar(asientosElegidos, nuevo: nuevo, maximo: maximoAsientosDe(oferta)) {
        case .cambio(let lista, _):
            Haptica.toque(.light)
            elegirAsientos(lista, zona: zona)
        case .lleno(let maximo):
            Haptica.aviso()
            vista3D.decir("Máximo \(maximo) asientos por compra.")
        }
    }

    /// Una pista general (de pie) no tiene asientos: tocar su piso elige la zona y la lista abre su cantidad.
    private func tocarZona3D(id: String) {
        guard let zonas = zonasMapa else { return }
        let encontrada: ZonaMapa? = zonas.zonas.first { (z: ZonaMapa) -> Bool in
            z.oferta?.id == id || z.seccion.id == id || z.seccion.slug == id
        }
        guard let zona = encontrada else { return }
        if zona.elegible {
            Haptica.toque(.light)
            elegirDelMapa(zona)
        } else if zona.agotada {
            soltarPorAgotada(zona)
            vista3D.decir("Esa zona está agotada.")
        }
    }

    /// Lo que el panel de «Desde tu asiento» dice de un asiento: zona, fila, número, precio final y cuántos quedan en la zona.
    /// `nil` si el mapa todavía no trae ese asiento.
    func infoDeAsiento(_ id: String) -> InfoDeAsientoVista? {
        guard let sitio = ubicarAsiento(id), let zonas = zonasMapa,
              let a = zonas.zonas[sitio.zona].seccion.asientos else { return nil }
        let zona: ZonaMapa = zonas.zonas[sitio.zona]
        let oferta: Oferta? = zona.oferta
        let precio: Double? = oferta.map { (o: Oferta) -> Double in CompradorLogica.totalVisible(o, cantidad: 1) }
        let elegido: Bool = asientosElegidos.contains { (e: AsientoElegido) -> Bool in e.id == id }
        return InfoDeAsientoVista(
            id: id, zona: zona.nombre, fila: a.filas[sitio.indice], numero: a.numeros[sitio.indice],
            palco: a.palcos[sitio.indice], precio: precio, disponibles: oferta?.remainingQuantity, elegido: elegido
        )
    }

    /// «Elegir este lugar» de «Desde tu asiento»: lo mismo que tocar ese asiento en el 3D (con sus mismas reglas: zona a la venta, asiento
    /// libre, tope por compra). Si ya estaba elegido no hace nada: no se quita desde aquí.
    func elegirEsteLugar(_ id: String) {
        let yaElegido: Bool = asientosElegidos.contains { (e: AsientoElegido) -> Bool in e.id == id }
        if yaElegido { return }
        tocarAsiento3D(id: id, quedoElegido: true)
    }

    /// El tope de asientos de una zona (el mismo que usa el plano).
    private func maximoAsientosDe(_ oferta: Oferta) -> Int {
        CompraZonas.maximoCantidad(oferta)
    }

    /// Abre el 3D por sí solo al llegar a la ficha (una vez, y nunca si la persona eligió el plano).
    func abrir3DPorOmision(api: ApiComprador, oscuro: Bool) {
        vista3D.abrirPorOmision(
            api: api,
            seleccion: asientosElegidos.map { (a: AsientoElegido) -> String in a.id },
            oscuro: oscuro
        )
    }

    /// Abre el 3D (plano → 3D). `desdeAsiento` entra directo a esa butaca.
    func abrir3D(api: ApiComprador, oscuro: Bool, desdeAsiento: String? = nil) {
        vista3D.abrir(
            api: api,
            seleccion: asientosElegidos.map { (a: AsientoElegido) -> String in a.id },
            oscuro: oscuro,
            desdeAsiento: desdeAsiento
        )
    }
}

// MARK: Pantalla

/// La fila de arriba del mapa: «Plano · 3D» y, con asientos elegidos, «Desde tu asiento». Va FUERA del plano (nada se encima a los
/// asientos ni al escenario, MAPA-R3-05) y se queda en el mismo sitio en el plano y en el 3D: el cambio no mueve nada. Dentro del
/// scroll de la ficha el visor esconde sus controles hasta «Explorar en 3D», así que el camino de vuelta al plano vive aquí y
/// el visor no lleva el suyo (`alVerPlano: nil`). Si las dos piezas no caben en el ancho (letra grande), queda solo el segmentado.
struct FilaVistaMapa: View {
    let en3D: Bool
    let conAsiento: Bool
    let alPlano: () -> Void
    let alVer3D: () -> Void
    let alDesdeAsiento: () -> Void
    /// En el 3D de la pantalla completa: la capa de color puesta («Precio», «Ocupación» o ninguna) y cómo cambiarla. Los chips van
    /// aquí, FUERA del recinto y junto al «Plano · 3D»; ya no están en una barra bajo la escena. `nil` = sin chips.
    var capaActiva: CapaVisor3D? = nil
    var alElegirCapa: ((CapaVisor3D) -> Void)? = nil

    var body: some View {
        if let alElegirCapa, en3D {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Esp.s) {
                    SegmentadoVistaMapa(en3D: en3D, alPlano: alPlano, alVer3D: alVer3D)
                    Spacer(minLength: Esp.s)
                    chipsDeCapa(alElegirCapa)
                }
                VStack(alignment: .leading, spacing: Esp.s) {
                    SegmentadoVistaMapa(en3D: en3D, alPlano: alPlano, alVer3D: alVer3D)
                    HStack(spacing: Esp.s) {
                        chipsDeCapa(alElegirCapa)
                        Spacer(minLength: 0)
                    }
                }
            }
        } else {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Esp.s) {
                    SegmentadoVistaMapa(en3D: en3D, alPlano: alPlano, alVer3D: alVer3D)
                    Spacer(minLength: Esp.s)
                    if conAsiento { ChipDesdeTuAsiento(accion: alDesdeAsiento) }
                }
                HStack(spacing: 0) {
                    SegmentadoVistaMapa(en3D: en3D, alPlano: alPlano, alVer3D: alVer3D)
                    Spacer(minLength: 0)
                }
            }
        }
    }

    @ViewBuilder
    private func chipsDeCapa(_ elegir: @escaping (CapaVisor3D) -> Void) -> some View {
        let precioEncendido: Bool = capaActiva == CapaVisor3D.precio
        let ocupacionEncendida: Bool = capaActiva == CapaVisor3D.ocupacion
        ChipCapaMapa(titulo: "Precio", activo: precioEncendido) {
            elegir(precioEncendido ? CapaVisor3D.zonas : CapaVisor3D.precio)
        }
        ChipCapaMapa(titulo: "Ocupación", activo: ocupacionEncendida) {
            elegir(ocupacionEncendida ? CapaVisor3D.zonas : CapaVisor3D.ocupacion)
        }
    }
}

/// «Precio» y «Ocupación»: capas de color del recinto en 3D. Mismo aspecto que los chips del visor (44 pt, dorado al encender).
struct ChipCapaMapa: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let activo: Bool
    let accion: () -> Void

    var body: some View {
        let colores: BtColores = piel.bt
        Button(action: accion) {
            Text(titulo)
                .font(BtFuente.calloutSemibold)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .foregroundStyle(activo ? colores.goldText : colores.text1)
                .padding(.horizontal, Esp.m)
                .frame(minHeight: 44)
                .background(activo ? colores.goldWash : colores.glass, in: Capsule())
                .overlay(Capsule().strokeBorder(activo ? colores.goldDeep : colores.line, lineWidth: 1))
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(titulo)
        .accessibilityValue(activo ? "Encendido" : "Apagado")
        .accessibilityAddTraits(activo ? [.isButton, .isSelected] : .isButton)
    }
}

/// «Desde tu asiento»: abre el 3D ya mirando el escenario desde la butaca elegida.
struct ChipDesdeTuAsiento: View {
    @Environment(\.piel) private var piel
    let accion: () -> Void

    var body: some View {
        let colores: BtColores = piel.bt
        Button(action: accion) {
            HStack(spacing: Esp.mini + 2) {
                IconoBT("ph_eye", tam: 18)
                Text("Desde tu asiento")
                    .font(BtFuente.calloutSemibold)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
            }
            .foregroundStyle(colores.goldText)
            .padding(.horizontal, Esp.m)
            .frame(minHeight: 44)
            .background(colores.goldWash, in: Capsule())
            .overlay(Capsule().strokeBorder(colores.goldDeep, lineWidth: 1))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Ver el recinto desde tu asiento")
        .accessibilityAddTraits(.isButton)
    }
}

/// «Plano · 3D»: el mismo aspecto que el segmentado del visor.
struct SegmentadoVistaMapa: View {
    @Environment(\.piel) private var piel
    let en3D: Bool
    let alPlano: () -> Void
    let alVer3D: () -> Void

    var body: some View {
        let colores: BtColores = piel.bt
        HStack(spacing: 2) {
            segmento("Plano", activo: !en3D, colores: colores, accion: alPlano)
            segmento("3D", activo: en3D, colores: colores, accion: alVer3D)
        }
        .padding(3)
        .background(colores.glass, in: Capsule())
        .overlay(Capsule().strokeBorder(colores.line, lineWidth: 1))
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Vista del recinto")
    }

    private func segmento(_ titulo: String, activo: Bool, colores: BtColores, accion: @escaping () -> Void) -> some View {
        // Sin `.disabled(activo)`: un botón deshabilitado atenúa su texto y el segmento elegido se veía apagado, igual que el otro
        // (captura de iPhone: «ambos se ven apagados»). El toque sobre el que ya está elegido simplemente no hace nada.
        Button(action: { if !activo { accion() } }) {
            Text(titulo)
                .font(BtFuente.calloutSemibold)
                .foregroundStyle(activo ? colores.goldText : colores.text2)
                .padding(.horizontal, Esp.m)
                .frame(minWidth: 56, minHeight: 44)
                .background(activo ? colores.goldWash : Color.clear, in: Capsule())
                .overlay(Capsule().strokeBorder(activo ? colores.goldDeep : Color.clear, lineWidth: 1))
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(activo ? [.isButton, .isSelected] : .isButton)
    }
}

/// El visor 3D de la ficha, ya conectado a la compra: lo tocado se elige igual que en el plano y lo elegido en el plano se ve
/// elegido aquí. `alto` fija el alto (una columna, dentro del scroll: el scroll no pelea hasta «Explorar en 3D»); sin él, el
/// visor llena el espacio (dos paneles, gestos siempre).
@MainActor
struct Mapa3DDeFicha: View {
    @Environment(\.piel) private var piel
    let modelo: EventoModelo
    var alto: CGFloat? = nil
    /// Esta es la pantalla completa del mapa (no la ficha): la ficha se aparta mientras ella está abierta.
    var esPantallaCompleta = false
    /// Con `false` el visor no pinta su barra de controles (la pantalla dueña ya los lleva fuera del recinto: la ficha y el mapa completo).
    var conControles = true
    /// La escena con esquinas redondas (tarjeta) o a sangre (la portada de la ficha).
    var esquinas = true
    /// Un toque en la escena dormida de la ficha: abre el mapa completo en vez de despertar el 3D dentro del scroll.
    var alTocarEscena: (() -> Void)? = nil

    @State private var visible = true

    /// El visor con sus conexiones a la compra. Aparte del `body` y con cada cierre tipado: armado de un golpe, el compilador no
    /// llegaba a resolver la expresión en un tiempo razonable (CI, run 50718323274).
    private func visor(_ datos: DatosVisor3D, vista: Vista3DDeFicha) -> Visor3D {
        let alEvento: (EventoVisor3D) -> Void = { (e: EventoVisor3D) in modelo.atender3D(e) }
        let alSalirAlPlano: () -> Void = { vista.elegirPlano() }
        let alFallar: (String, String) -> Void = { (codigo: String, _: String) in vista.caerAlPlano(codigo: codigo) }
        let gestos: GestosVisor3D = alto == nil ? .siempre : .tocarParaExplorar
        let conAsientos: Bool = !modelo.asientosElegidos.isEmpty
        var visor = Visor3D(datos: datos, control: vista.control)
        visor.alEvento = alEvento
        visor.puedeVerDesdeAsiento = conAsientos
        visor.gestos = gestos
        visor.pausado = !visible
        visor.alSalirAlPlano = alSalirAlPlano
        visor.alFallar = alFallar
        visor.mostrarControles = conControles
        visor.alTocarEscena = alTocarEscena
        return visor
    }

    var body: some View {
        let vista: Vista3DDeFicha = modelo.vista3D
        // La pantalla completa trae su propio visor: el de la ficha se suelta mientras tanto.
        let cedido: Bool = vista.enPantallaCompleta && !esPantallaCompleta
        Group {
            Group {
                if let datos = vista.datos, !cedido {
                    visor(datos, vista: vista)
                } else {
                    EsqueletoMapa()
                        .accessibilityLabel("Abriendo el recinto en 3D")
                }
            }
            .frame(maxWidth: .infinity)
            .frame(height: alto)
            .frame(maxHeight: alto == nil ? CGFloat.infinity : nil)
            .clipShape(RoundedRectangle(cornerRadius: esquinas ? Radio.tarjeta : 0, style: .continuous))
            // El aviso va ENCIMA del visor (unos segundos) para no empujar la ficha.
            .overlay(alignment: .bottom) {
                if let aviso = vista.aviso {
                    BannerAviso(texto: aviso, tipo: .aviso)
                        .background(piel.superficie, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .padding(Esp.s)
                        .transition(.opacity)
                }
            }
        }
        // Lo elegido en el plano o en el carrito se refleja en el 3D sin reiniciar la escena.
        .onChange(of: modelo.asientosElegidos) { _, lista in
            vista.control.fijarSeleccion(lista.map { (a: AsientoElegido) -> String in a.id })
        }
        .onAppear { visible = true }
        .onDisappear { visible = false }
        // Un 3D que no da su primer cuadro con imagen en `segundosParaElPrimerCuadro` s no se queda como un hueco negro: la ficha pasa
        // al plano del recinto y lo dice. Solo cuentan los segundos con el visor a la vista (no en segundo plano ni cedido al mapa
        // completo) y cada vez que la escena se rearma (al volver del mapa completo) se empieza de cero.
        .task(id: ObjectIdentifier(vista.control)) { await vigilarElPrimerCuadro(vista) }
    }

    /// Segundos a la vista que se le dan al 3D para dibujar algo antes de volver al plano.
    static let segundosParaElPrimerCuadro = 6

    /// El simulador de las capturas dibuja el 3D por software y tarda más que un teléfono: solo en DEBUG, `-BT_SEGUNDOS_3D 60` le da más
    /// tiempo para poder fotografiarlo. La app de la gente usa siempre los 6 s.
    private static var topeDeSegundos: Int {
        #if DEBUG
        let deLaPrueba: Int = UserDefaults.standard.integer(forKey: "BT_SEGUNDOS_3D")
        if deLaPrueba > 0 { return deLaPrueba }
        #endif
        return segundosParaElPrimerCuadro
    }

    @MainActor
    private func vigilarElPrimerCuadro(_ vista: Vista3DDeFicha) async {
        var activos = 0
        var generacion: Int = vista.control.generacion
        while !Task.isCancelled {
            try? await Task.sleep(nanoseconds: 1_000_000_000)
            if Task.isCancelled { return }
            let control: ControlVisor3D = vista.control
            if control.generacion != generacion {
                generacion = control.generacion
                activos = 0
            }
            if control.hayPrimerCuadro || control.capturaConEscena {
                activos = 0
                continue
            }
            if case .fallo = control.fase { return }
            let cedido: Bool = vista.enPantallaCompleta && !esPantallaCompleta
            guard vista.activa, vista.datos != nil, visible, !cedido else { continue }
            activos += 1
            if activos >= Self.topeDeSegundos {
                vista.caerAlPlano(codigo: "sin-primer-cuadro")
                return
            }
        }
    }
}
