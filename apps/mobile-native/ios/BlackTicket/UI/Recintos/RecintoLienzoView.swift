import SwiftUI

// El lienzo del mapa: dibuja el recinto en 2D con un `Canvas`, se mueve con un dedo, se acerca pellizcando, se ajusta con doble
// toque o con «Ver todo», y un toque elige la zona. A lo lejos se ven las zonas como manchas de su color; de cerca, cada butaca.
//
// Es propio del editor (no reutiliza el dibujo del comprador): el del comprador pinta precios y disponibilidad por oferta, y aquí lo
// que importa es el color de la zona, su nombre y lo que se está proponiendo. Comparte con él la idea: orientación siempre visible
// (escenario), 48 pt tocables, pellizco, arrastre, doble toque y «Ver todo».

/// Lo que el lienzo dibuja, preparado una sola vez por cada cambio del mapa (no por cada cuadro).
final class PreparadoMapa {
    struct Zona: Identifiable {
        let id: String
        let nombre: String
        let colorHex: String
        let bloqueada: Bool
        let lugares: Int
        let conButacas: Bool
        /// Las butacas como círculos, en coordenadas del plano.
        let asientos: Path
        /// El contorno de la zona (el dibujado, o el casco de sus butacas) y su polígono para saber qué se tocó.
        let contorno: Path
        let poligono: [CGPoint]
        let centro: CGPoint
        let caja: CGRect
        let area: Double
        /// Cada fila de butacas con la altura media de sus lugares (para el riel de letras del diseño v4).
        var filas: [FilaZona] = []
    }

    struct FilaZona {
        let nombre: String
        let y: CGFloat
    }

    let zonas: [Zona]
    let escenario: CGRect?
    let esCancha: Bool
    let esPista: Bool
    let radio: CGFloat
    let paso: CGFloat

    init(doc: MapaDoc) {
        let paso = CGFloat(doc.escala * MotorMapa.pasoButacaM)
        let radio = max(paso * 0.36, 0.5)
        var zonas: [Zona] = []
        zonas.reserveCapacity(doc.secciones.count)
        for s in doc.secciones {
            var puntos: [CGPoint] = []
            var asientos = Path()
            if s.asientos.isEmpty {
                for p in s.forma ?? [] where p.count >= 2 { puntos.append(CGPoint(x: p[0], y: p[1])) }
            } else {
                puntos.reserveCapacity(s.asientos.count)
                for a in s.asientos {
                    asientos.addEllipse(in: CGRect(x: a.x - Double(radio), y: a.y - Double(radio), width: Double(radio) * 2, height: Double(radio) * 2))
                    puntos.append(CGPoint(x: a.x, y: a.y))
                }
            }
            let poligono: [CGPoint]
            if s.asientos.isEmpty {
                poligono = puntos
            } else {
                poligono = PreparadoMapa.casco(puntos, holgura: paso * 0.45)
            }
            var contorno = Path()
            if let primero = poligono.first {
                contorno.move(to: primero)
                for p in poligono.dropFirst() { contorno.addLine(to: p) }
                contorno.closeSubpath()
            }
            let caja = contorno.boundingRect
            var cx = 0.0
            var cy = 0.0
            for p in puntos {
                cx += Double(p.x)
                cy += Double(p.y)
            }
            let n = Double(max(puntos.count, 1))
            var porFila: [String: (suma: Double, cuenta: Int)] = [:]
            if !s.asientos.isEmpty && s.asientos.count <= 4000 {
                for a in s.asientos {
                    let previo: (suma: Double, cuenta: Int) = porFila[a.filaOA] ?? (0, 0)
                    porFila[a.filaOA] = (previo.suma + a.y, previo.cuenta + 1)
                }
            }
            let filas: [FilaZona] = porFila
                .map { (par: (key: String, value: (suma: Double, cuenta: Int))) -> FilaZona in
                    FilaZona(nombre: par.key, y: CGFloat(par.value.suma / Double(max(par.value.cuenta, 1))))
                }
                .sorted { (a: FilaZona, b: FilaZona) -> Bool in a.y < b.y }
            zonas.append(Zona(
                id: s.id, nombre: s.nombre, colorHex: s.color, bloqueada: s.bloqueada, lugares: s.lugares,
                conButacas: !s.asientos.isEmpty, asientos: asientos, contorno: contorno, poligono: poligono,
                centro: puntos.isEmpty ? CGPoint(x: caja.midX, y: caja.midY) : CGPoint(x: cx / n, y: cy / n),
                caja: caja, area: PreparadoMapa.area(poligono), filas: filas))
        }
        self.zonas = zonas
        self.paso = paso
        self.radio = radio
        if let e = doc.escenario {
            self.escenario = CGRect(x: e.x, y: e.y, width: e.ancho, height: e.fondo ?? 20)
            self.esCancha = e.esCancha
            self.esPista = e.esPista
        } else {
            self.escenario = nil
            self.esCancha = false
            self.esPista = false
        }
    }

    // MARK: Geometría

    static func area(_ p: [CGPoint]) -> Double {
        if p.count < 3 { return 0 }
        var a = 0.0
        for i in 0..<p.count {
            let q = p[(i + 1) % p.count]
            a += Double(p[i].x * q.y - q.x * p[i].y)
        }
        return abs(a) / 2
    }

    private static func cruz(_ o: CGPoint, _ a: CGPoint, _ b: CGPoint) -> CGFloat {
        (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
    }

    /// El casco convexo de unos puntos, un poco más grande (`holgura`) para que las butacas de la orilla queden adentro.
    static func casco(_ entrada: [CGPoint], holgura: CGFloat) -> [CGPoint] {
        if entrada.count < 3 { return entrada }
        // Con decenas de miles de butacas basta una muestra: el casco sale casi igual.
        let salto = max(1, entrada.count / 6000)
        var pts: [CGPoint] = []
        pts.reserveCapacity(entrada.count / salto + 1)
        var i = 0
        while i < entrada.count {
            pts.append(entrada[i])
            i += salto
        }
        let orden = pts.sorted { (a: CGPoint, b: CGPoint) -> Bool in a.x < b.x || (a.x == b.x && a.y < b.y) }
        var inferior: [CGPoint] = []
        for p in orden {
            while inferior.count >= 2 && cruz(inferior[inferior.count - 2], inferior[inferior.count - 1], p) <= 0 { inferior.removeLast() }
            inferior.append(p)
        }
        var superior: [CGPoint] = []
        for p in orden.reversed() {
            while superior.count >= 2 && cruz(superior[superior.count - 2], superior[superior.count - 1], p) <= 0 { superior.removeLast() }
            superior.append(p)
        }
        inferior.removeLast()
        superior.removeLast()
        let casco = inferior + superior
        if casco.count < 3 { return entrada.count >= 3 ? Array(entrada.prefix(3)) : entrada }
        var cx: CGFloat = 0
        var cy: CGFloat = 0
        for p in casco {
            cx += p.x
            cy += p.y
        }
        cx /= CGFloat(casco.count)
        cy /= CGFloat(casco.count)
        return casco.map { (p: CGPoint) -> CGPoint in
            let dx = p.x - cx
            let dy = p.y - cy
            let largo = max(hypot(dx, dy), 0.0001)
            return CGPoint(x: p.x + dx / largo * holgura, y: p.y + dy / largo * holgura)
        }
    }

    static func contiene(_ poligono: [CGPoint], _ p: CGPoint) -> Bool {
        if poligono.count < 3 { return false }
        var dentro = false
        var j = poligono.count - 1
        for i in 0..<poligono.count {
            let a = poligono[i]
            let b = poligono[j]
            if (a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x { dentro.toggle() }
            j = i
        }
        return dentro
    }

    /// La zona bajo un punto del plano; si dos se encimen, la más chica. Con `holgura` también acepta lo cercano (el dedo no es un punto).
    func zona(en p: CGPoint, holgura: CGFloat) -> Zona? {
        var mejor: Zona?
        for z in zonas where z.caja.insetBy(dx: -holgura, dy: -holgura).contains(p) {
            if PreparadoMapa.contiene(z.poligono, p) {
                if mejor == nil || z.area < (mejor?.area ?? .infinity) { mejor = z }
            }
        }
        if mejor != nil { return mejor }
        var cercana: Zona?
        var distancia = holgura
        for z in zonas {
            let d = hypot(z.centro.x - p.x, z.centro.y - p.y)
            if d < distancia {
                distancia = d
                cercana = z
            }
        }
        return cercana
    }
}

struct RecintoLienzoView: View {
    @Environment(\.piel) private var piel

    let doc: MapaDoc
    let revision: Int
    /// Cambia cuando hay que volver a encuadrar todo (se abrió otro mapa, llegó una propuesta del plano…).
    let claveEncuadre: Int
    let seleccion: String?
    let enPropuesta: Bool
    let alTocar: (String?) -> Void
    /// Diseño v4: sin el botón «Ver todo» propio (lo pone la pantalla), fondo transparente, escenario gris, letreros blancos y riel
    /// de filas al acercarse a una zona.
    var estiloV4 = false
    /// Suben cuando la pantalla toca «+» o «−».
    var zoomMas = 0
    var zoomMenos = 0
    /// Sube cuando la pantalla toca «Ver todo el mapa».
    var verTodoMarca = 0
    /// Sin el nombre de cada zona sobre el mapa (la vista chica de la ficha).
    var sinLetreros = false

    @State private var preparado: PreparadoMapa?
    @State private var escala: CGFloat = 1
    @State private var origen: CGPoint = .zero
    @State private var tam: CGSize = .zero
    @State private var escalaAjuste: CGFloat = 1
    @State private var encuadrado = false
    /// La persona ya movió o acercó el mapa: mientras no lo haga, cualquier cambio de tamaño lo vuelve a encuadrar entero.
    @State private var movidoPorLaPersona = false
    @State private var ultimaTraslacion: CGSize = .zero
    @State private var ultimaMagnificacion: CGFloat = 1
    @State private var pellizcando = false
    @State private var arrastrando = false
    @State private var ultimoToque: Date = .distantPast
    @State private var ultimoPunto: CGPoint = .zero

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .bottomTrailing) {
                Canvas { (contexto: inout GraphicsContext, tamano: CGSize) in
                    pintar(&contexto, tamano)
                }
                .contentShape(Rectangle())
                .gesture(arrastre)
                .simultaneousGesture(pellizco)
                .accessibilityRepresentation {
                    List(preparado?.zonas ?? []) { (z: PreparadoMapa.Zona) in
                        Button("\(z.nombre), \(MotorMapa.numero(z.lugares)) lugares") { alTocar(z.id) }
                    }
                }

                if !estiloV4 {
                    Button {
                        ajustar(animado: true)
                    } label: {
                        IconoBT("ph_arrows_out", tam: 22)
                            .foregroundStyle(piel.bt.text1)
                            .frame(width: BtTamano.tactilMinimo, height: BtTamano.tactilMinimo)
                            .btVidrio()
                    }
                    .buttonStyle(.plain)
                    .padding(BtEspacio.s3)
                    .accessibilityLabel("Ver todo el mapa")
                }
            }
            .onAppear { medir(geo.size) }
            .onChange(of: geo.size) { _, nuevo in medir(nuevo) }
        }
        .background(estiloV4 ? Color.clear : piel.bt.surface1)
        .clipped()
        .onChange(of: verTodoMarca) { _, _ in ajustar(animado: true) }
        .onChange(of: zoomMas) { _, _ in
            withAnimation(BtMov.standard(BtMov.base)) { zoomear(factor: 1.7, ancla: CGPoint(x: tam.width / 2, y: tam.height / 2)) }
        }
        .onChange(of: zoomMenos) { _, _ in
            withAnimation(BtMov.standard(BtMov.base)) { zoomear(factor: 1 / 1.7, ancla: CGPoint(x: tam.width / 2, y: tam.height / 2)) }
        }
        .onChange(of: revision, initial: true) { _, _ in
            preparado = PreparadoMapa(doc: doc)
            if !encuadrado || !movidoPorLaPersona { ajustar(animado: false) }
        }
        .onChange(of: claveEncuadre) { _, _ in
            encuadrado = false
            ajustar(animado: false)
        }
    }

    // MARK: Encuadre

    private func medir(_ nuevo: CGSize) {
        if nuevo.width <= 0 || nuevo.height <= 0 { return }
        let antes = tam
        tam = nuevo
        if !encuadrado || antes == .zero || !movidoPorLaPersona { ajustar(animado: false) }
    }

    /// El ancho que se queda para los controles de zoom (solo en el estilo v4, donde flotan sobre el mapa). La miniatura de la ficha
    /// no los lleva: sin esto el plano quedaba corrido a la izquierda.
    private var reservaDerecha: CGFloat { estiloV4 && !sinLetreros ? V4RecControlesZoom.reserva : 0 }

    /// El ancho que se queda por la izquierda para el nombre de las zonas con butacas (v4): ahí van sus letreros, nunca sobre las butacas.
    private var reservaIzquierda: CGFloat {
        guard estiloV4, !sinLetreros, doc.secciones.contains(where: { (s: SeccionDoc) -> Bool in !s.asientos.isEmpty }) else { return 0 }
        return V4RecRotulos.reserva(paraAncho: tam.width)
    }

    private func ajustar(animado: Bool) {
        guard tam.width > 0, tam.height > 0 else { return }
        let l = MotorMapa.limites(doc, relleno: 18)
        let ancho = CGFloat(l.ancho)
        let alto = CGFloat(l.alto)
        let izquierda = reservaIzquierda
        let util = max(tam.width - reservaDerecha - izquierda, 40)
        let e = min(util / ancho, tam.height / alto) * 0.94
        let nuevoOrigen = CGPoint(
            x: izquierda + (util - ancho * e) / 2 - CGFloat(l.minX) * e,
            y: (tam.height - alto * e) / 2 - CGFloat(l.minY) * e)
        encuadrado = true
        movidoPorLaPersona = false
        escalaAjuste = e
        if animado {
            withAnimation(BtMov.standard(BtMov.base)) {
                escala = e
                origen = nuevoOrigen
            }
        } else {
            escala = e
            origen = nuevoOrigen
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
                // Un momento para que el dedo que queda no cuente como toque.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { pellizcando = false }
            }
    }

    private func tocar(_ punto: CGPoint) {
        let ahora = Date()
        let esDoble = ahora.timeIntervalSince(ultimoToque) < 0.32 && hypot(punto.x - ultimoPunto.x, punto.y - ultimoPunto.y) < 40
        ultimoToque = ahora
        ultimoPunto = punto
        if esDoble {
            ultimoToque = .distantPast
            if escala > escalaAjuste * 1.4 {
                ajustar(animado: true)
            } else {
                withAnimation(BtMov.standard(BtMov.base)) { zoomear(factor: 2.6, ancla: punto) }
            }
            return
        }
        guard let preparado, escala > 0 else { return }
        let mundo = CGPoint(x: (punto.x - origen.x) / escala, y: (punto.y - origen.y) / escala)
        // El dedo mide unos 24 pt de radio: en el plano son 24 / escala.
        let zona = preparado.zona(en: mundo, holgura: 24 / escala)
        alTocar(zona?.id == seleccion ? nil : zona?.id)
    }

    // MARK: Dibujo

    private func pintar(_ contexto: inout GraphicsContext, _ tamano: CGSize) {
        guard let preparado, escala > 0 else { return }
        let colores = piel.bt
        let pasoPantalla = preparado.paso * escala
        let verButacas = pasoPantalla >= 3.4
        var mundo = contexto
        mundo.translateBy(x: origen.x, y: origen.y)
        mundo.scaleBy(x: escala, y: escala)
        let visible = CGRect(x: -origen.x / escala, y: -origen.y / escala, width: tamano.width / escala, height: tamano.height / escala)
        let hayElegida = seleccion != nil

        // El escenario: la referencia para orientarse.
        if let e = preparado.escenario {
            let ruta = Path(roundedRect: e, cornerRadius: min(e.height, e.width) * 0.12)
            mundo.opacity = hayElegida ? 0.55 : 1
            if estiloV4 {
                mundo.fill(ruta, with: .color(piel.v4.bg2))
                mundo.stroke(ruta, with: .color(piel.v4.line2), lineWidth: 1 / escala)
            } else {
                let degradado = Gradient(colors: [colores.goldSoft, colores.goldDeep])
                mundo.fill(ruta, with: .linearGradient(degradado, startPoint: CGPoint(x: e.midX, y: e.minY), endPoint: CGPoint(x: e.midX, y: e.maxY)))
            }
            mundo.opacity = 1
        }

        for z in preparado.zonas where z.caja.intersects(visible) {
            let elegida = z.id == seleccion
            let atenuada = hayElegida && !elegida
            let color = ColorZona.de(z.colorHex)
            mundo.opacity = atenuada ? (estiloV4 ? 0.28 : 0.35) : 1
            if z.conButacas {
                if verButacas {
                    mundo.fill(z.asientos, with: .color(color))
                } else {
                    mundo.fill(z.contorno, with: .color(ColorZona.de(z.colorHex, opacidad: 0.9)))
                }
            } else {
                mundo.fill(z.contorno, with: .color(ColorZona.de(z.colorHex, opacidad: 0.5)))
                mundo.stroke(z.contorno, with: .color(color), lineWidth: 1.5 / escala)
            }
            mundo.opacity = 1
            if elegida && estiloV4 {
                mundo.stroke(z.contorno, with: .color(color), style: StrokeStyle(lineWidth: 2.6 / escala, lineJoin: .round))
            } else if elegida {
                mundo.fill(z.contorno, with: .color(BtMapa.aroElegida.opacity(0.14)))
                mundo.stroke(z.contorno, with: .color(BtMapa.aroElegida), style: StrokeStyle(lineWidth: BtMapa.aroAncho / escala, lineJoin: .round))
            } else if enPropuesta {
                mundo.stroke(z.contorno, with: .color(colores.gold.opacity(0.55)), style: StrokeStyle(lineWidth: 1.2 / escala, dash: [5 / escala, 4 / escala]))
            }
        }

        // Letreros (en pantalla, no en el plano): solo en las zonas que ya son lo bastante grandes para llevarlo.
        let colorLetra = colores.text1
        if let e = preparado.escenario, e.width * escala > 70 {
            let titulo = preparado.esPista ? "PISTA" : preparado.esCancha ? "CANCHA" : "ESCENARIO"
            let t = estiloV4
                ? contexto.resolve(Text(titulo.map { String($0) }.joined(separator: "\u{2009}")).font(.system(size: 11, weight: .bold)).foregroundStyle(piel.v4.tx2))
                : contexto.resolve(Text(titulo).font(BtFuente.captionSemibold).foregroundStyle(BtMapa.escenarioTexto))
            let centro = CGPoint(x: e.midX * escala + origen.x, y: e.midY * escala + origen.y)
            contexto.draw(t, at: centro, anchor: .center)
        }
        // v4: el nombre de cada zona lo coloca `V4RecRotulos` (dentro de la zona de pie, a la izquierda de las de butacas).
        let hayRiel: Bool = hayRielDeFilas(pasoPantalla, preparado)
        if estiloV4 { pintarLetrerosV4(&contexto, tamano, preparado, hayElegida: hayElegida, hayRiel: hayRiel) }
        let paraLetrero: [PreparadoMapa.Zona] = estiloV4 ? [] : preparado.zonas
        for z in paraLetrero where !sinLetreros && z.caja.intersects(visible) {
            if z.caja.width * escala < 64 || z.caja.height * escala < 26 { continue }
            let atenuada = hayElegida && z.id != seleccion
            let centro = CGPoint(x: z.centro.x * escala + origen.x, y: z.centro.y * escala + origen.y)
            if centro.x < -40 || centro.y < -20 || centro.x > tamano.width + 40 || centro.y > tamano.height + 20 { continue }
            let t = contexto.resolve(Text(z.nombre).font(BtFuente.captionSemibold).foregroundStyle(colorLetra))
            let medida = t.measure(in: CGSize(width: 160, height: 30))
            let caja = CGRect(x: centro.x - medida.width / 2 - 7, y: centro.y - medida.height / 2 - 3, width: medida.width + 14, height: medida.height + 6)
            contexto.opacity = atenuada ? 0.35 : 1
            contexto.fill(Path(roundedRect: caja, cornerRadius: caja.height / 2), with: .color(colores.canvas.opacity(0.78)))
            contexto.draw(t, at: CGPoint(x: caja.midX, y: caja.midY), anchor: .center)
            contexto.opacity = 1
        }

        // Riel de filas (v4): con una zona elegida y ya muy cerca, la letra de cada fila a la izquierda.
        if hayRiel, let id = seleccion, let z = preparado.zonas.first(where: { (x: PreparadoMapa.Zona) -> Bool in x.id == id }), !z.filas.isEmpty {
            let riel = CGRect(x: 0, y: 0, width: 36, height: tamano.height)
            contexto.fill(Path(riel), with: .color(piel.v4.card.opacity(0.96)))
            contexto.fill(Path(CGRect(x: 35, y: 0, width: 1, height: tamano.height)), with: .color(piel.v4.line2))
            for f in z.filas {
                let y = f.y * escala + origen.y
                if y < -10 || y > tamano.height + 10 { continue }
                let t = contexto.resolve(Text(f.nombre).font(.system(size: 13, weight: .bold)).foregroundStyle(piel.v4.tx))
                contexto.draw(t, at: CGPoint(x: 18, y: y), anchor: .center)
            }
        }
    }

    /// ¿Se ve el riel de letras de las filas (v4)? Con una zona elegida con butacas y ya muy cerca.
    private func hayRielDeFilas(_ pasoPantalla: CGFloat, _ preparado: PreparadoMapa) -> Bool {
        guard estiloV4, pasoPantalla >= 14, let id = seleccion else { return false }
        guard let z = preparado.zonas.first(where: { (x: PreparadoMapa.Zona) -> Bool in x.id == id }) else { return false }
        return !z.filas.isEmpty
    }

    /// v4: el nombre de cada zona, donde lo pone `V4RecRotulos`: una zona de pie lo lleva dentro de su rectángulo, una con butacas a la
    /// izquierda de su bloque centrado en su altura (o el lado libre más cercano), y nunca sobre butacas ni pegado a otra zona.
    private func pintarLetrerosV4(_ contexto: inout GraphicsContext, _ tamano: CGSize, _ preparado: PreparadoMapa, hayElegida: Bool, hayRiel: Bool) {
        if sinLetreros { return }
        let reserva: CGFloat = V4RecRotulos.reserva(paraAncho: tamano.width)
        let maximoFuera: CGFloat = V4RecRotulos.anchoMaximoFuera(reserva: reserva)
        let relleno: CGSize = CGSize(width: 14, height: 6)
        let pantalla = CGRect(x: 0, y: 0, width: tamano.width, height: tamano.height)
        let ordenadas: [PreparadoMapa.Zona] = preparado.zonas.sorted { (a: PreparadoMapa.Zona, b: PreparadoMapa.Zona) -> Bool in
            if a.id == seleccion { return b.id != seleccion }
            if b.id == seleccion { return false }
            return a.area > b.area
        }
        var entradas: [V4RecRotulos.Entrada] = []
        var obstaculos: [CGRect] = []
        var textos: [String: (largo: GraphicsContext.ResolvedText, corto: GraphicsContext.ResolvedText)] = [:]
        if let e = preparado.escenario {
            obstaculos.append(CGRect(x: e.minX * escala + origen.x, y: e.minY * escala + origen.y, width: e.width * escala, height: e.height * escala))
        }
        for z in ordenadas {
            let caja = CGRect(x: z.caja.minX * escala + origen.x, y: z.caja.minY * escala + origen.y, width: z.caja.width * escala, height: z.caja.height * escala)
            if !caja.intersects(pantalla) { continue }
            // Una zona que ya es una manchita no lleva letrero, pero su lugar no se puede tapar.
            if caja.width < 8 || caja.height < 8 {
                obstaculos.append(caja)
                continue
            }
            let fuente: Font = .system(size: 12, weight: .semibold)
            let largo = contexto.resolve(Text(z.nombre).font(fuente).foregroundStyle(piel.v4.tx))
            let medidaLarga: CGSize = largo.measure(in: CGSize(width: 400, height: 30))
            let nombreCorto: String = V4RecRotulos.nombreCorto(z.nombre, ancho: maximoFuera - relleno.width) { (texto: String) -> CGFloat in
                contexto.resolve(Text(texto).font(fuente)).measure(in: CGSize(width: 400, height: 30)).width
            }
            let corto = nombreCorto == z.nombre ? largo : contexto.resolve(Text(nombreCorto).font(fuente).foregroundStyle(piel.v4.tx))
            let medidaCorta: CGSize = corto.measure(in: CGSize(width: 400, height: 30))
            textos[z.id] = (largo, corto)
            entradas.append(V4RecRotulos.Entrada(
                id: z.id, caja: caja, dePie: !z.conButacas,
                tamano: CGSize(width: medidaLarga.width + relleno.width, height: medidaLarga.height + relleno.height),
                tamanoFuera: CGSize(width: medidaCorta.width + relleno.width, height: medidaCorta.height + relleno.height),
                contorno: z.poligono.map { (p: CGPoint) -> CGPoint in CGPoint(x: p.x * escala + origen.x, y: p.y * escala + origen.y) }))
        }
        let izquierda: CGFloat = hayRiel ? 40 : 6
        let area = CGRect(x: izquierda, y: 4, width: max(tamano.width - reservaDerecha - izquierda, 0), height: max(tamano.height - 8, 0))
        for s in V4RecRotulos.colocar(entradas, area: area, obstaculos: obstaculos) {
            guard let par = textos[s.id] else { continue }
            contexto.opacity = hayElegida && s.id != seleccion ? 0.35 : 1
            contexto.fill(Path(roundedRect: s.caja, cornerRadius: s.caja.height / 2), with: .color(piel.v4.card.opacity(0.96)))
            contexto.stroke(Path(roundedRect: s.caja, cornerRadius: s.caja.height / 2), with: .color(piel.v4.line2), lineWidth: 1)
            contexto.draw(s.usaNombreCorto ? par.corto : par.largo, at: CGPoint(x: s.caja.midX, y: s.caja.midY), anchor: .center)
            contexto.opacity = 1
        }
    }
}
