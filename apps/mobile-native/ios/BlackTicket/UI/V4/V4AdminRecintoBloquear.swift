import SwiftUI

// Administración v4 · bloquear y liberar lugares de un evento (láminas 133 y 134): el mapa de una zona con sus lugares, toque para
// elegir uno y toque en la letra de la fila para elegir toda la fila; abajo, «Bloquear» o «Bloqueados» y la hoja del motivo. El
// bloqueo es por evento y el servidor lo hace todo o nada (si un lugar ya se vendió, no bloquea ninguno y lo dice). Solo es
// presentación: las llamadas son las de siempre (`RecintosServicio.bloquear` y `.liberar`).

// MARK: Lógica pura

enum V4RecBloqueoLogica {
    /// Los lugares que el API deja bloquear por vez.
    static let maxPorVez = 500
    /// Letras mínimas del motivo (queda en el registro del evento).
    static let minMotivo = 8

    /// «A-12» → «12»; «12» → «12»; sin dígitos, las últimas tres letras.
    static func numero(_ etiqueta: String) -> String {
        let digitos: [Character] = Array(etiqueta.reversed().prefix { (c: Character) -> Bool in c.isNumber }.reversed())
        if digitos.isEmpty { return String(etiqueta.suffix(3)) }
        return String(digitos)
    }

    static func motivoValido(_ motivo: String) -> Bool {
        motivo.trimmingCharacters(in: .whitespacesAndNewlines).count >= minMotivo
    }

    static func errorDeMotivo(_ motivo: String) -> String? {
        motivo.isEmpty || motivoValido(motivo) ? nil : "Escribe al menos \(minMotivo) letras."
    }

    /// «1 lugar elegido», «3 lugares elegidos».
    static func elegidos(_ n: Int) -> String {
        n == 1 ? "1 lugar elegido" : "\(MotorMapa.numero(n)) lugares elegidos"
    }
}

/// Un lugar de la zona ya listo para pintar y tocar.
struct V4RecLugar {
    let id: String
    let x: CGFloat
    let y: CGFloat
    let fila: String
    let numero: String
}

/// Los lugares de una zona con su caja, el paso entre lugares y las filas (para el riel de letras).
struct V4RecLugaresListos {
    struct Fila {
        let nombre: String
        let y: CGFloat
    }

    let lugares: [V4RecLugar]
    let caja: CGRect
    let paso: CGFloat
    let filas: [Fila]
    /// Lo que separa una fila de la siguiente.
    let pasoDeFila: CGFloat

    init(zona: SeccionDoc) {
        var lista: [V4RecLugar] = []
        lista.reserveCapacity(zona.asientos.count)
        var minX = CGFloat.greatestFiniteMagnitude
        var minY = CGFloat.greatestFiniteMagnitude
        var maxX = -CGFloat.greatestFiniteMagnitude
        var maxY = -CGFloat.greatestFiniteMagnitude
        var porFila: [String: [CGFloat]] = [:]
        var ysPorFila: [String: (suma: CGFloat, cuenta: Int)] = [:]
        for a in zona.asientos {
            let x = CGFloat(a.x)
            let y = CGFloat(a.y)
            minX = min(minX, x)
            minY = min(minY, y)
            maxX = max(maxX, x)
            maxY = max(maxY, y)
            let fila: String = a.filaOA
            lista.append(V4RecLugar(id: a.id, x: x, y: y, fila: fila, numero: V4RecBloqueoLogica.numero(a.etiqueta)))
            porFila[fila, default: []].append(x)
            let previo: (suma: CGFloat, cuenta: Int) = ysPorFila[fila] ?? (0, 0)
            ysPorFila[fila] = (previo.suma + y, previo.cuenta + 1)
        }
        lugares = lista
        if lista.isEmpty {
            caja = .zero
            paso = 1
            filas = []
            pasoDeFila = 1
            return
        }
        // El paso: la mediana de la separación entre lugares vecinos de una misma fila.
        var separaciones: [CGFloat] = []
        for (_, xs) in porFila {
            let orden: [CGFloat] = xs.sorted()
            if orden.count < 2 { continue }
            for i in 1..<orden.count {
                let d: CGFloat = orden[i] - orden[i - 1]
                if d > 0.01 { separaciones.append(d) }
            }
            if separaciones.count > 4000 { break }
        }
        var estimado: CGFloat
        if separaciones.isEmpty {
            let area: CGFloat = max((maxX - minX) * (maxY - minY), 1)
            estimado = (area / CGFloat(max(lista.count, 1))).squareRoot()
        } else {
            estimado = separaciones.sorted()[separaciones.count / 2]
        }
        if !estimado.isFinite || estimado <= 0 { estimado = 1 }
        paso = estimado
        caja = CGRect(x: minX - estimado / 2, y: minY - estimado / 2, width: maxX - minX + estimado, height: maxY - minY + estimado)
        let ordenadas: [Fila] = ysPorFila
            .map { (par: (key: String, value: (suma: CGFloat, cuenta: Int))) -> Fila in
                Fila(nombre: par.key, y: par.value.suma / CGFloat(max(par.value.cuenta, 1)))
            }
            .sorted { (a: Fila, b: Fila) -> Bool in a.y < b.y }
        filas = ordenadas
        var saltos: [CGFloat] = []
        if ordenadas.count > 1 {
            for i in 1..<ordenadas.count { saltos.append(ordenadas[i].y - ordenadas[i - 1].y) }
        }
        pasoDeFila = saltos.isEmpty ? estimado : max(saltos.sorted()[saltos.count / 2], 0.01)
    }

    /// El lugar más cercano al punto (en coordenadas del mapa), si está dentro de la holgura.
    func lugar(cerca punto: CGPoint, holgura: CGFloat) -> V4RecLugar? {
        var mejor: V4RecLugar?
        var mejorD = holgura * holgura
        for l in lugares {
            let dx = l.x - punto.x
            let dy = l.y - punto.y
            let d = dx * dx + dy * dy
            if d <= mejorD {
                mejorD = d
                mejor = l
            }
        }
        return mejor
    }

    func fila(cerca y: CGFloat, holgura: CGFloat) -> Fila? {
        var mejor: Fila?
        var mejorD = holgura
        for f in filas {
            let d = abs(f.y - y)
            if d <= mejorD {
                mejorD = d
                mejor = f
            }
        }
        return mejor
    }
}

// MARK: El mapa de lugares

/// El mapa de UNA zona con sus lugares: zoom, arrastre, toque en un lugar y toque en la letra de una fila. No sabe de red ni de reglas.
struct V4RecMapaDeLugares: View {
    @Environment(\.piel) private var piel

    let zona: SeccionDoc
    /// Lugares ya bloqueados en el evento.
    let bloqueados: Set<String>
    let elegidos: Set<String>
    /// En «liberar» solo los bloqueados se pueden elegir; el resto se atenúa.
    let liberando: Bool
    let alTocarLugar: (String) -> Void
    let alTocarFila: (String) -> Void
    var zoomMas = 0
    var zoomMenos = 0
    var verTodoMarca = 0
    /// Cuando la zona es ancha y baja, encuadrada a lo ancho ocupa una franja: aquí se avisa qué alto necesita el marco para que no
    /// le sobre un mar de puntos arriba y abajo. `nil` = la zona llena el alto disponible (que el marco lo use todo).
    var alAjustar: ((CGFloat?) -> Void)? = nil

    @State private var listos: V4RecLugaresListos?
    @State private var escala: CGFloat = 1
    @State private var origen: CGPoint = .zero
    @State private var tam: CGSize = .zero
    @State private var escalaAjuste: CGFloat = 1
    /// La persona ya movió o acercó el mapa: mientras no lo haga, cualquier cambio de tamaño lo vuelve a encuadrar entero.
    @State private var movidoPorLaPersona = false
    @State private var ultimaTraslacion: CGSize = .zero
    @State private var ultimaMagnificacion: CGFloat = 1
    @State private var pellizcando = false
    @State private var arrastrando = false

    private static let riel: CGFloat = 38

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            Canvas { (contexto: inout GraphicsContext, tamano: CGSize) in
                pintar(&contexto, tamano)
            }
            .contentShape(Rectangle())
            .gesture(arrastre)
            .simultaneousGesture(pellizco)
            .accessibilityRepresentation {
                List(zona.asientos.prefix(300), id: \.id) { (a: AsientoDoc) in
                    Button("Lugar \(a.etiqueta)\(bloqueados.contains(a.id) ? ", bloqueado" : "")\(elegidos.contains(a.id) ? ", elegido" : "")") {
                        alTocarLugar(a.id)
                    }
                }
            }
            .onAppear { medir(geo.size) }
            .onChange(of: geo.size) { _, nuevo in medir(nuevo) }
        }
        .onChange(of: zona.id, initial: true) { _, _ in
            listos = V4RecLugaresListos(zona: zona)
            ajustar(animado: false)
        }
        .onChange(of: zoomMas) { _, _ in
            withAnimation(V4Mov.suave) { zoomear(factor: 1.7, ancla: CGPoint(x: tam.width / 2, y: tam.height / 2)) }
        }
        .onChange(of: zoomMenos) { _, _ in
            withAnimation(V4Mov.suave) { zoomear(factor: 1 / 1.7, ancla: CGPoint(x: tam.width / 2, y: tam.height / 2)) }
        }
        .onChange(of: verTodoMarca) { _, _ in ajustar(animado: true) }
        .clipped()
    }

    // MARK: Encuadre

    private func medir(_ nuevo: CGSize) {
        if nuevo.width <= 0 || nuevo.height <= 0 { return }
        let antes = tam
        tam = nuevo
        if antes == .zero || !movidoPorLaPersona { ajustar(animado: false) }
    }

    private func ajustar(animado: Bool) {
        guard tam.width > 0, tam.height > 0, let listos, !listos.lugares.isEmpty else { return }
        let caja = listos.caja
        // Los controles de zoom flotan a la derecha: se les deja su columna para que ningún lugar quede debajo.
        let disponibleAncho = max(tam.width - Self.riel - 16 - V4RecControlesZoom.reserva, 40)
        let disponibleAlto = max(tam.height - 24, 40)
        let eAncho: CGFloat = disponibleAncho / max(caja.width, 0.01)
        let eAlto: CGFloat = disponibleAlto / max(caja.height, 0.01)
        let e = min(eAncho, eAlto)
        // Limitada por el ancho: el mapa sobra de alto. Se pide un marco que apenas lo rodee (con aire para respirar).
        alAjustar?(eAncho <= eAlto ? caja.height * e + 40 : nil)
        let nuevo = CGPoint(
            x: Self.riel + (disponibleAncho + 16 - caja.width * e) / 2 - caja.minX * e,
            y: (tam.height - caja.height * e) / 2 - caja.minY * e)
        movidoPorLaPersona = false
        escalaAjuste = e
        if animado {
            withAnimation(V4Mov.suave) {
                escala = e
                origen = nuevo
            }
        } else {
            escala = e
            origen = nuevo
        }
    }

    private func zoomear(factor: CGFloat, ancla: CGPoint) {
        let minimo = escalaAjuste * 0.7
        let maximo = max(escalaAjuste * 60, 8)
        let nueva = min(max(escala * factor, minimo), maximo)
        let real = nueva / escala
        origen = CGPoint(x: ancla.x - (ancla.x - origen.x) * real, y: ancla.y - (ancla.y - origen.y) * real)
        escala = nueva
        movidoPorLaPersona = true
    }

    // MARK: Gestos

    private var arrastre: some Gesture {
        DragGesture(minimumDistance: 0)
            .onChanged { (v: DragGesture.Value) in
                let delta = CGSize(width: v.translation.width - ultimaTraslacion.width, height: v.translation.height - ultimaTraslacion.height)
                ultimaTraslacion = v.translation
                if hypot(v.translation.width, v.translation.height) > 8 { arrastrando = true }
                if arrastrando && !pellizcando {
                    origen = CGPoint(x: origen.x + delta.width, y: origen.y + delta.height)
                    movidoPorLaPersona = true
                }
            }
            .onEnded { (v: DragGesture.Value) in
                let fueToque = !arrastrando && !pellizcando
                ultimaTraslacion = .zero
                arrastrando = false
                if fueToque { tocar(v.location) }
            }
    }

    private var pellizco: some Gesture {
        MagnifyGesture()
            .onChanged { (v: MagnifyGesture.Value) in
                pellizcando = true
                let factor = v.magnification / ultimaMagnificacion
                ultimaMagnificacion = v.magnification
                if factor.isFinite && factor > 0 { zoomear(factor: factor, ancla: v.startLocation) }
            }
            .onEnded { (_: MagnifyGesture.Value) in
                ultimaMagnificacion = 1
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { pellizcando = false }
            }
    }

    private func tocar(_ punto: CGPoint) {
        guard let listos, escala > 0 else { return }
        if punto.x < Self.riel && muestraRiel(listos) {
            let y = (punto.y - origen.y) / escala
            if let f = listos.fila(cerca: y, holgura: max(listos.pasoDeFila / 2, 14 / escala)) { alTocarFila(f.nombre) }
            return
        }
        let mundo = CGPoint(x: (punto.x - origen.x) / escala, y: (punto.y - origen.y) / escala)
        // El dedo mide unos 20 pt de radio, pero nunca más de 0.9 pasos: así no se elige el lugar de al lado.
        let holgura = min(max(listos.paso * 0.55, 10 / escala), listos.paso * 0.9)
        if let l = listos.lugar(cerca: mundo, holgura: holgura) { alTocarLugar(l.id) }
    }

    private func muestraRiel(_ listos: V4RecLugaresListos) -> Bool {
        listos.filas.count > 1 && listos.pasoDeFila * escala >= 15
    }

    // MARK: Dibujo

    private func pintar(_ contexto: inout GraphicsContext, _ tamano: CGSize) {
        guard let listos, escala > 0 else { return }
        let c: V4Colores = piel.v4
        let color: Color = ColorZona.de(zona.color)
        let paso: CGFloat = listos.paso * escala
        let radio: CGFloat = max(paso * 0.40, 1.2)
        let conNumero: Bool = paso >= 21
        let sencillo: Bool = radio < 2.2
        let tinta: Color = c.ink
        let halo: Color = V4Oro.c400
        for l in listos.lugares {
            let px = l.x * escala + origen.x
            let py = l.y * escala + origen.y
            if px < -radio - 4 || py < -radio - 4 || px > tamano.width + radio + 4 || py > tamano.height + radio + 4 { continue }
            let bloqueado: Bool = bloqueados.contains(l.id)
            let elegido: Bool = elegidos.contains(l.id)
            let atenuado: Bool = liberando ? !bloqueado : false
            let caja = CGRect(x: px - radio, y: py - radio, width: radio * 2, height: radio * 2)
            if sencillo {
                let relleno: Color = elegido ? tinta : (bloqueado ? c.tx3 : color)
                contexto.opacity = atenuado ? 0.25 : 1
                contexto.fill(Path(caja), with: .color(relleno))
                contexto.opacity = 1
                continue
            }
            let forma = Path(ellipseIn: caja)
            contexto.opacity = atenuado ? 0.3 : 1
            if elegido {
                contexto.stroke(Path(ellipseIn: caja.insetBy(dx: -3, dy: -3)), with: .color(halo), lineWidth: 2)
                contexto.fill(forma, with: .color(tinta))
            } else if bloqueado {
                contexto.fill(forma, with: .color(c.bg2))
                contexto.stroke(forma, with: .color(liberando ? c.warn : c.line2), lineWidth: 1.2)
                var raya = Path()
                raya.move(to: CGPoint(x: caja.minX + radio * 0.3, y: caja.maxY - radio * 0.3))
                raya.addLine(to: CGPoint(x: caja.maxX - radio * 0.3, y: caja.minY + radio * 0.3))
                contexto.stroke(raya, with: .color(c.tx3), lineWidth: 1.4)
            } else {
                contexto.fill(forma, with: .color(color.opacity(0.18)))
                contexto.stroke(forma, with: .color(color), lineWidth: 1.2)
            }
            if conNumero && !bloqueado || (conNumero && elegido) {
                let t = contexto.resolve(
                    Text(l.numero).font(.system(size: min(radio * 0.95, 15), weight: .semibold)).foregroundStyle(elegido ? c.onInk : c.tx))
                contexto.draw(t, at: CGPoint(x: px, y: py), anchor: .center)
            }
            contexto.opacity = 1
        }

        if muestraRiel(listos) {
            let riel = CGRect(x: 0, y: 0, width: Self.riel, height: tamano.height)
            contexto.fill(Path(riel), with: .color(c.card.opacity(0.97)))
            contexto.fill(Path(CGRect(x: Self.riel - 1, y: 0, width: 1, height: tamano.height)), with: .color(c.line2))
            for f in listos.filas {
                let y = f.y * escala + origen.y
                if y < -10 || y > tamano.height + 10 { continue }
                let t = contexto.resolve(Text(f.nombre).font(.system(size: 13, weight: .bold)).foregroundStyle(c.tx))
                contexto.draw(t, at: CGPoint(x: Self.riel / 2, y: y), anchor: .center)
            }
        }
    }
}

// MARK: La pantalla

struct V4AdminRecintoBloquear: View {
    enum Modo: Hashable {
        case bloquear
        case liberar
    }

    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let recinto: RecintoResumen
    let servicio: RecintosServicio
    @Bindable var modelo: RecintoEditorModelo
    var eventoInicial: String? = nil

    @State private var eventos: EstadoCarga<[EventoDelRecinto]> = .inicial
    @State private var evento: EventoDelRecinto?
    @State private var bloqueos: [BloqueoLugar] = []
    @State private var cargandoBloqueos = false
    @State private var zonaId: String?
    @State private var modo: Modo = .bloquear
    @State private var elegidos: Set<String> = []
    @State private var pidiendoMotivo = false
    @State private var verLista = false
    /// El alto que necesita el marco del mapa según la zona elegida (`nil` mientras no se sabe o si llena el alto).
    @State private var alturaMapa: CGFloat? = nil
    @State private var enviando = false
    @State private var categoria: CategoriaBloqueo = .cortesia
    @State private var motivo = ""
    @State private var nota = ""
    @State private var avisoTexto: String?
    @State private var avisoTono: V4AdminTonoAviso = .ok
    @State private var errorDeEnvio: String?
    @State private var zoomMas = 0
    @State private var zoomMenos = 0
    @State private var verTodo = 0

    private var capa: MapaDoc? { modelo.docActual }
    private var layoutId: String? { modelo.capa?.layoutId }

    private var zonasConLugares: [SeccionDoc] {
        (capa?.secciones ?? []).filter { (z: SeccionDoc) -> Bool in !z.asientos.isEmpty }
    }

    private var zona: SeccionDoc? {
        let lista: [SeccionDoc] = zonasConLugares
        return lista.first { (z: SeccionDoc) -> Bool in z.id == zonaId } ?? lista.first
    }

    private var idsBloqueados: Set<String> {
        Set(bloqueos.map { (b: BloqueoLugar) -> String in b.asientoId })
    }

    private var bloqueoPorLugar: [String: BloqueoLugar] {
        Dictionary(bloqueos.map { (b: BloqueoLugar) -> (String, BloqueoLugar) in (b.asientoId, b) }, uniquingKeysWith: { (a: BloqueoLugar, _: BloqueoLugar) -> BloqueoLugar in a })
    }

    var body: some View {
        contenido
            .toolbar(.hidden, for: .navigationBar)
            .task { await arrancar() }
    }

    // MARK: Estados

    @ViewBuilder private var contenido: some View {
        switch eventos {
        case .inicial, .cargando:
            V4AdminCrearMarco(titulo: "Bloquear lugares", subtitulo: recinto.nombre, alAtras: { cerrar() }) { (_: Bool) in
                V4AdminCargando(texto: "Buscando los eventos del recinto…")
            }
        case .fallo(let mensaje, let sinSenal):
            V4AdminCrearMarco(titulo: "Bloquear lugares", subtitulo: recinto.nombre, alAtras: { cerrar() }) { (_: Bool) in
                V4AdminMensaje(
                    glifo: sinSenal ? "wifi-slash" : "warning", titulo: sinSenal ? "Sin señal" : "No se pudieron leer los eventos",
                    detalle: mensaje, tono: .aviso, accionTitulo: "Reintentar", accion: { Task { await cargarEventos() } })
            }
        case .listo(let lista):
            if lista.isEmpty {
                V4AdminCrearMarco(titulo: "Bloquear lugares", subtitulo: recinto.nombre, alAtras: { cerrar() }) { (_: Bool) in
                    V4AdminMensaje(
                        glifo: "calendar-blank", titulo: "Este recinto no tiene eventos",
                        detalle: "Los lugares se bloquean por evento. Crea uno y vuelve aquí.")
                }
            } else if let evento {
                mapaDelEvento(evento, hayVarios: lista.count > 1)
            } else {
                elegirEvento(lista)
            }
        }
    }

    private func elegirEvento(_ lista: [EventoDelRecinto]) -> some View {
        let c: V4Colores = piel.v4
        return V4AdminCrearMarco(titulo: "Bloquear lugares", subtitulo: "¿De qué evento?", alAtras: { cerrar() }) { (_: Bool) in
            V4AdminCrearTarjeta {
                VStack(spacing: 0) {
                    ForEach(Array(lista.enumerated()), id: \.element.id) { (par: (offset: Int, element: EventoDelRecinto)) in
                        if par.offset > 0 { Rectangle().fill(c.line).frame(height: 1) }
                        Button {
                            Haptica.toque(.light)
                            elegirEventoDeLaLista(par.element)
                        } label: {
                            HStack(spacing: V4Espacio.s3) {
                                V4AdminCartel(arte: par.element.arte, imagen: par.element.imagen, iso: par.element.fecha, ancho: 52, radio: 14, conFecha: false)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(par.element.titulo.isEmpty ? "Evento sin título" : par.element.titulo)
                                        .font(V4Rol.fuerte.font).foregroundStyle(c.tx).lineLimit(2).multilineTextAlignment(.leading)
                                    Text(V4RecLogica.fechaCorta(par.element.fecha)).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2)
                                }
                                Spacer(minLength: 0)
                                V4Glifo("caret-right", .regular, tam: 18).foregroundStyle(c.tx3).accessibilityHidden(true)
                            }
                            .padding(.vertical, V4Espacio.s3)
                            .frame(maxWidth: .infinity, minHeight: 64, alignment: .leading)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    // MARK: Mapa (133)

    private func mapaDelEvento(_ ev: EventoDelRecinto, hayVarios: Bool) -> some View {
        GeometryReader { (geo: GeometryProxy) in
            let lateral: Bool = geo.size.width >= 640 && geo.size.width > geo.size.height * 1.1
            Group {
                if capa == nil {
                    sinMapa
                } else if zonasConLugares.isEmpty {
                    sinLugares
                } else if lateral {
                    dosColumnas(ev, hayVarios: hayVarios, tam: geo.size)
                } else {
                    unaColumna(ev, hayVarios: hayVarios)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .v4Fondo()
        .sheet(isPresented: $pidiendoMotivo) { hojaDelMotivo(ev) }
        .sheet(isPresented: $verLista) { hojaDeLaLista }
    }

    private var sinMapa: some View {
        V4AdminCrearMarco(titulo: "Bloquear lugares", subtitulo: recinto.nombre, alAtras: { cerrar() }) { (_: Bool) in
            switch modelo.carga {
            case .fallo(let m, let sinSenal):
                V4AdminMensaje(
                    glifo: sinSenal ? "wifi-slash" : "warning", titulo: "No se pudo abrir el mapa", detalle: m, tono: .aviso,
                    accionTitulo: "Reintentar", accion: { Task { await modelo.cargar() } })
            case .listo:
                V4AdminMensaje(
                    glifo: "map-trifold", titulo: "Todavía no tiene mapa",
                    detalle: "Crea el mapa del recinto y después podrás bloquear lugares.")
            default:
                V4AdminCargando(texto: "Abriendo el mapa…")
            }
        }
    }

    private var sinLugares: some View {
        V4AdminCrearMarco(titulo: "Bloquear lugares", subtitulo: recinto.nombre, alAtras: { cerrar() }) { (_: Bool) in
            V4AdminMensaje(
                glifo: "seat", titulo: "No hay lugares sueltos",
                detalle: "Las zonas de este mapa son de pie o no tienen butacas guardadas: no hay lugares que bloquear.")
        }
    }

    private func cabecera(_ ev: EventoDelRecinto, hayVarios: Bool, compacta: Bool) -> some View {
        let c: V4Colores = piel.v4
        let textos: some View = VStack(alignment: .leading, spacing: V4Espacio.s1) {
            Text("Bloquear lugares")
                .v4(compacta ? .seccion : .titulo)
                .foregroundStyle(c.tx)
                .accessibilityAddTraits(.isHeader)
            Text(ev.titulo.isEmpty ? recinto.nombre : ev.titulo)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx2)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
        }
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            HStack(alignment: .center, spacing: V4Espacio.s3) {
                V4BotonRedondo(glifo: "caret-left", etiqueta: "Atrás", peso: .negrita, lado: 44) { cerrar() }
                if compacta { textos.frame(maxWidth: .infinity, alignment: .leading) } else { Spacer(minLength: 0) }
                if hayVarios {
                    V4AdminBotonTexto(titulo: "Cambiar evento") {
                        evento = nil
                        elegidos = []
                    }
                }
                V4BotonRedondo(glifo: "table", etiqueta: "Ver los lugares bloqueados", lado: 44) { verLista = true }
            }
            if !compacta { textos }
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s2)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func unaColumna(_ ev: EventoDelRecinto, hayVarios: Bool) -> some View {
        VStack(spacing: V4Espacio.s3) {
            cabecera(ev, hayVarios: hayVarios, compacta: false)
            carruselDeZonas.padding(.horizontal, V4Espacio.margen)
            tarjetaDeLugares
                .padding(.horizontal, V4Espacio.margen)
                .layoutPriority(1)
            Spacer(minLength: 0)
            V4RecHojaDeAbajo { controles(ev) }
        }
    }

    private func dosColumnas(_ ev: EventoDelRecinto, hayVarios: Bool, tam: CGSize) -> some View {
        VStack(spacing: V4Espacio.s2) {
            cabecera(ev, hayVarios: hayVarios, compacta: true)
            HStack(alignment: .top, spacing: V4Espacio.s4) {
                VStack(spacing: V4Espacio.s3) {
                    carruselDeZonas
                    tarjetaDeLugares
                }
                ScrollView {
                    VStack(spacing: V4Espacio.s3) { controles(ev) }
                        .padding(.bottom, V4Espacio.s6)
                }
                .frame(width: min(400, tam.width * 0.38))
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.bottom, V4Espacio.s2)
        }
    }

    private var carruselDeZonas: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: V4Espacio.s2) {
                ForEach(zonasConLugares) { (z: SeccionDoc) in
                    V4RecChipZona(zona: z, elegido: z.id == zona?.id) {
                        zonaId = z.id
                    }
                }
            }
            .padding(.vertical, 2)
            .padding(.trailing, V4FilaDeLado.aire)
        }
        .v4SigueDeLado()
    }

    private var tarjetaDeLugares: some View {
        V4RecMarcoDeMapa {
            if let z = zona {
                V4RecMapaDeLugares(
                    zona: z, bloqueados: idsBloqueados, elegidos: elegidos, liberando: modo == .liberar,
                    alTocarLugar: { (id: String) in tocarLugar(id) }, alTocarFila: { (fila: String) in tocarFila(fila) },
                    zoomMas: zoomMas, zoomMenos: zoomMenos, verTodoMarca: verTodo,
                    alAjustar: { (ideal: CGFloat?) in
                        if alturaMapa != ideal { alturaMapa = ideal }
                    })
                    .accessibilityLabel("Lugares de \(z.nombre)")
            }
            if cargandoBloqueos {
                ProgressView().controlSize(.large)
            }
        }
        // Con una zona ancha y baja el marco rodea el mapa (sin franja de puntos vacía); los botones de zoom piden su alto mínimo.
        .frame(maxWidth: .infinity, maxHeight: alturaMapa.map { (a: CGFloat) -> CGFloat in max(a, 210) } ?? CGFloat.infinity)
        .overlay(alignment: .topTrailing) {
            V4RecControlesZoom(acercar: { zoomMas += 1 }, alejar: { zoomMenos += 1 }, ajustar: { verTodo += 1 })
                .padding(V4Espacio.s3)
        }
    }

    // MARK: Controles de abajo

    private func controles(_ ev: EventoDelRecinto) -> some View {
        let c: V4Colores = piel.v4
        let n: Int = elegidos.count
        let lugaresBloqueados: Int = bloqueos.count
        return VStack(spacing: V4Espacio.s3) {
            selectorDeModo(bloqueados: lugaresBloqueados)
            if let avisoTexto {
                V4AdminAvisoCaja(lineas: [avisoTexto], tono: avisoTono)
            }
            Text(n == 0 ? (modo == .bloquear ? "Elige lugares en el mapa" : "Elige lugares bloqueados") : V4RecBloqueoLogica.elegidos(n))
                .font(V4Rol.fuerte.font)
                .foregroundStyle(n > V4RecBloqueoLogica.maxPorVez ? c.bad : c.tx)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(modo == .bloquear
                ? "Toca un lugar, o la letra de una fila para elegirla toda."
                : "Los lugares con raya ya están bloqueados. Elige los que vuelven a la venta.")
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx2)
                .frame(maxWidth: .infinity, alignment: .leading)
            V4AdminBotonConGlifo(
                titulo: modo == .bloquear ? "Bloquear lugares" : "Liberar lugares", glifo: modo == .bloquear ? "prohibit" : "lock-open",
                peso: modo == .bloquear ? .relleno : .regular
            ) { pidiendoMotivo = true }
                .disabled(n == 0 || n > V4RecBloqueoLogica.maxPorVez || enviando || cargandoBloqueos)
            if n > 0 {
                V4AdminBotonTexto(titulo: "Quitar la selección") { elegidos = [] }
            }
        }
    }

    private func selectorDeModo(bloqueados n: Int) -> some View {
        let c: V4Colores = piel.v4
        return HStack(spacing: 0) {
            segmento("Bloquear", .bloquear, c)
            segmento("Bloqueados (\(MotorMapa.numero(n)))", .liberar, c)
        }
        .padding(4)
        .background(Capsule().fill(c.bg2))
    }

    private func segmento(_ texto: String, _ valor: Modo, _ c: V4Colores) -> some View {
        let activo: Bool = modo == valor
        return Button {
            Haptica.toque(.light)
            if modo != valor {
                modo = valor
                elegidos = []
                avisoTexto = nil
            }
        } label: {
            Text(texto)
                .font(V4Rol.fuerte.font)
                .foregroundStyle(activo ? c.tx : c.tx2)
                .lineLimit(1)
                .minimumScaleFactor(0.85)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(Capsule().fill(activo ? c.card : Color.clear))
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(texto)
        .accessibilityAddTraits(activo ? .isSelected : [])
    }

    // MARK: Hoja del motivo (134)

    private func hojaDelMotivo(_ ev: EventoDelRecinto) -> some View {
        let n: Int = elegidos.count
        let bloqueando: Bool = modo == .bloquear
        let titulo: String = (bloqueando ? "Bloquear" : "Liberar") + " " + (n == 1 ? "1 lugar" : "\(MotorMapa.numero(n)) lugares")
        let nombre: String = ev.titulo.isEmpty ? "este evento" : "«\(ev.titulo)»"
        let sub: String = bloqueando
            ? "Dejan de estar a la venta para \(nombre) hasta que los devuelvas."
            : "Vuelven a estar a la venta para \(nombre)."
        return V4AdminHoja(titulo: titulo, subtitulo: sub) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4AdminEtiquetaDeCampo(titulo: "Categoría")
                AdminFlujoChips(espacio: V4Espacio.s2) {
                    ForEach(CategoriaBloqueo.allCases) { (cat: CategoriaBloqueo) in
                        chipDeCategoria(cat)
                    }
                }
            }
            V4AdminCampoLargo(
                titulo: "Motivo (queda en el registro)", texto: $motivo, marcador: bloqueando ? "Cortesías del patrocinador" : "Ya no se usan",
                error: V4RecBloqueoLogica.errorDeMotivo(motivo), ayuda: "Mínimo \(V4RecBloqueoLogica.minMotivo) letras.",
                lineasMinimas: 3, lineasMaximas: 6, maximoDeLetras: 300)
            if bloqueando {
                V4AdminCampoTexto(titulo: "Nota corta (opcional)", texto: $nota, marcador: "Ej. Patrocinador", mayusculas: .sentences)
            }
            if let errorDeEnvio {
                V4AdminAvisoCaja(lineas: [errorDeEnvio], tono: .malo)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            V4AdminPieDeHoja {
                V4AdminBotonConGlifo(
                    titulo: titulo, glifo: bloqueando ? "prohibit" : "lock-open", peso: bloqueando ? .relleno : .regular,
                    cargando: enviando
                ) { Task { await ejecutar(ev) } }
                    .disabled(!V4RecBloqueoLogica.motivoValido(motivo) || enviando)
            }
        }
        .presentationDetents([.large])
        .pielRecintos()
    }

    private func chipDeCategoria(_ cat: CategoriaBloqueo) -> some View {
        let c: V4Colores = piel.v4
        let activa: Bool = cat == categoria
        return Button {
            Haptica.toque(.light)
            categoria = cat
        } label: {
            Text(cat.titulo)
                .font(V4Rol.fuerte.font)
                .foregroundStyle(activa ? c.onInk : c.tx)
                .lineLimit(1)
                .padding(.horizontal, V4Espacio.s4)
                .frame(minHeight: V4Espacio.toqueMinimo)
                .background(Capsule(style: .continuous).fill(activa ? c.ink : c.bg))
                .overlay(Capsule(style: .continuous).strokeBorder(activa ? c.ink : c.line2, lineWidth: 1))
                .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado())
        .accessibilityAddTraits(activa ? .isSelected : [])
    }

    // MARK: La lista de bloqueados

    private var hojaDeLaLista: some View {
        let c: V4Colores = piel.v4
        let porZona: [(zona: String, lugares: [BloqueoLugar])] = agrupadosPorZona()
        return V4AdminHoja(titulo: "Lugares bloqueados", subtitulo: evento?.titulo) {
            if bloqueos.isEmpty {
                V4AdminMensaje(glifo: "lock", titulo: "Nada bloqueado", detalle: "Este evento no tiene lugares bloqueados.")
            } else {
                ForEach(Array(porZona.enumerated()), id: \.offset) { (par: (offset: Int, element: (zona: String, lugares: [BloqueoLugar]))) in
                    V4AdminCrearTarjeta(titulo: par.element.zona, subtitulo: V4RecLogica.lugares(par.element.lugares.count)) {
                        VStack(spacing: 0) {
                            ForEach(Array(par.element.lugares.prefix(80).enumerated()), id: \.element.id) { (f: (offset: Int, element: BloqueoLugar)) in
                                if f.offset > 0 { Rectangle().fill(c.line).frame(height: 1) }
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(f.element.etiqueta.isEmpty ? "Lugar" : f.element.etiqueta).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                                    if !f.element.motivo.isEmpty {
                                        Text(f.element.motivo).font(V4Rol.meta.font).foregroundStyle(c.tx2).lineLimit(2)
                                    }
                                }
                                .padding(.vertical, V4Espacio.s2)
                                .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
                            }
                            if par.element.lugares.count > 80 {
                                Text("Se muestran los primeros 80.").font(V4Rol.meta.font).foregroundStyle(c.tx3).padding(.top, V4Espacio.s2)
                            }
                        }
                    }
                }
            }
        }
        .presentationDetents([.large])
        .pielRecintos()
    }

    private func agrupadosPorZona() -> [(zona: String, lugares: [BloqueoLugar])] {
        let nombres: [String: String] = Dictionary(
            (capa?.secciones ?? []).map { (z: SeccionDoc) -> (String, String) in (z.id, z.nombre) },
            uniquingKeysWith: { (a: String, _: String) -> String in a })
        var grupos: [String: [BloqueoLugar]] = [:]
        for b in bloqueos { grupos[b.seccionId, default: []].append(b) }
        return grupos
            .map { (par: (key: String, value: [BloqueoLugar])) -> (zona: String, lugares: [BloqueoLugar]) in
                (zona: nombres[par.key] ?? "Otra zona", lugares: par.value)
            }
            .sorted { (a: (zona: String, lugares: [BloqueoLugar]), b: (zona: String, lugares: [BloqueoLugar])) -> Bool in
                a.zona.localizedStandardCompare(b.zona) == .orderedAscending
            }
    }

    // MARK: Toques

    private func tocarLugar(_ id: String) {
        let bloqueado: Bool = idsBloqueados.contains(id)
        if modo == .bloquear && bloqueado { return }
        if modo == .liberar && !bloqueado { return }
        Haptica.toque(.light)
        avisoTexto = nil
        if elegidos.contains(id) {
            elegidos.remove(id)
        } else if elegidos.count >= V4RecBloqueoLogica.maxPorVez {
            avisoTexto = "Máximo \(V4RecBloqueoLogica.maxPorVez) lugares por vez. Hazlo en varias veces."
            avisoTono = .aviso
        } else {
            elegidos.insert(id)
        }
    }

    private func tocarFila(_ fila: String) {
        guard let z = zona else { return }
        let bloqueados: Set<String> = idsBloqueados
        let ids: [String] = z.asientos
            .filter { (a: AsientoDoc) -> Bool in a.filaOA == fila }
            .map { (a: AsientoDoc) -> String in a.id }
            .filter { (id: String) -> Bool in modo == .bloquear ? !bloqueados.contains(id) : bloqueados.contains(id) }
        if ids.isEmpty { return }
        Haptica.toque(.light)
        avisoTexto = nil
        if ids.allSatisfy({ (id: String) -> Bool in elegidos.contains(id) }) {
            for id in ids { elegidos.remove(id) }
        } else {
            let faltan: [String] = ids.filter { (id: String) -> Bool in !elegidos.contains(id) }
            let hueco: Int = max(V4RecBloqueoLogica.maxPorVez - elegidos.count, 0)
            for id in faltan.prefix(hueco) { elegidos.insert(id) }
            if faltan.count > hueco {
                avisoTexto = "Máximo \(V4RecBloqueoLogica.maxPorVez) lugares por vez. Hazlo en varias veces."
                avisoTono = .aviso
            }
        }
    }

    private func elegirEventoDeLaLista(_ e: EventoDelRecinto) {
        evento = e
        elegidos = []
        bloqueos = []
        avisoTexto = nil
        Task { await cargarBloqueos() }
    }

    // MARK: Datos

    private func arrancar() async {
        if case .inicial = modelo.carga { await modelo.cargar() }
        await cargarEventos()
    }

    private func cargarEventos() async {
        eventos = .cargando
        do {
            let lista = try await servicio.eventos(delRecinto: recinto.id)
            eventos = .listo(lista)
            if let id = eventoInicial, let e = lista.first(where: { (x: EventoDelRecinto) -> Bool in x.id == id }) {
                evento = e
            } else if lista.count == 1 {
                evento = lista[0]
            }
            if evento != nil { await cargarBloqueos() }
        } catch {
            if esCancelacion(error) { return }
            eventos = EstadoCarga<[EventoDelRecinto]>.desde(error)
        }
    }

    private func cargarBloqueos() async {
        guard let evento else { return }
        cargandoBloqueos = true
        defer { cargandoBloqueos = false }
        do {
            bloqueos = try await servicio.bloqueos(deEvento: evento.id)
        } catch {
            if esCancelacion(error) { return }
            bloqueos = []
            avisoTexto = "No se pudieron leer los bloqueos: \(mensajeDe(error))"
            avisoTono = .malo
        }
    }

    private func ejecutar(_ ev: EventoDelRecinto) async {
        guard let layoutId else { return }
        enviando = true
        errorDeEnvio = nil
        defer { enviando = false }
        let motivoLimpio: String = motivo.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            if modo == .bloquear {
                let ids: [String] = Array(elegidos)
                try await servicio.bloquear(
                    layoutId: layoutId, eventoId: ev.id, asientos: ids, motivo: motivoLimpio, categoria: categoria,
                    etiqueta: String(nota.trimmingCharacters(in: .whitespacesAndNewlines).prefix(80)))
                avisoTexto = "\(V4RecLogica.lugares(ids.count)) ya no se venden en este evento."
            } else {
                let porLugar: [String: BloqueoLugar] = bloqueoPorLugar
                let ids: [String] = elegidos.compactMap { (id: String) -> String? in porLugar[id]?.id }
                try await servicio.liberar(
                    layoutId: layoutId, eventoId: ev.id, bloqueos: ids, motivo: motivoLimpio, categoria: categoria)
                avisoTexto = "\(V4RecLogica.lugares(ids.count)) vuelven a venderse."
            }
            avisoTono = .ok
            elegidos = []
            motivo = ""
            nota = ""
            pidiendoMotivo = false
            await cargarBloqueos()
        } catch {
            if esCancelacion(error) { return }
            errorDeEnvio = mensajeDe(error)
        }
    }
}
