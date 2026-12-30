import SwiftUI

// Todo lo que se dibuja del mapa, con `Canvas` de SwiftUI (sin WKWebView). Port de Android: `ui/mapa/MapaPintura.kt`.
//
// El cuadro de dibujo no crea objetos por zona: los trazos (Path), los colores y las medidas de texto se calculan una
// vez por mapa y se reutilizan en cada cuadro; la cámara se lee solo al dibujar, así que arrastrar o pellizcar no
// vuelve a armar la ficha. Los asientos se dibujan por lote: un solo trazo por estado y zona (puntos redondos).

/// Lo que cambia entre cuadros y no es la cámara.
struct DatosDeCuadro {
    var zonaElegida: Int
    var zonaPastilla: Int
    var elegidos: [AsientoElegido]
    var idsElegidos: Set<String>
    var estados: EstadosAsientos?
    /// Cuánto crece la letra con el tamaño del sistema (1 a 1.3).
    var escalaLetra: Double
    /// «Elegir asientos» dejó el mapa en su cámara y sigue cerca de ella: los asientos se dibujan por su paso en pantalla
    /// (`ModoDeAsientos`), aunque el acercamiento respecto al recinto completo sea chico (iPad, MAPA-R6-03).
    var modoAsientos: Bool = false

    /// Una copia con el modo de asientos puesto (se calcula con la cámara, que solo lee el lienzo).
    func conModoAsientos(_ modo: Bool) -> DatosDeCuadro {
        var copia: DatosDeCuadro = self
        copia.modoAsientos = modo
        return copia
    }
}

final class PinturaMapa: @unchecked Sendable {
    let mapa: MapaRecinto
    let zonas: MapaZonas

    private let rutas: [Path]
    private let rellenos: [Color]
    private let bordes: [Color]
    /// Contorno de cada zona con al menos 3:1 contra su propio bloque (`ContornoMapa`); `bordes` queda para los asientos libres.
    private let contornos: [Color]
    private let colorFondo = Color(hex: PaletaMapa.fondo)
    private let oro = Color(hex: PaletaMapa.elegida)
    private let oroMarca = Color(hex: 0xC4A882)

    // Escenario o cancha
    private let escenario: EscenarioMapa?
    private let rutaEscenario: Path?
    private let sombraEscenario: GraphicsContext.Shading?
    private let cono: Path?
    /// Los cuadritos de cada zona sin butaca numerada, un trazo por tramo de fila.
    private let cuadritos: [[Path]]
    private let rellenoCono: GraphicsContext.Shading?

    // Texto medido y guardado
    private var escalaDeCache: Double = 0
    private var variantes: [[VarianteMedida]?]
    private var textos: [String: GraphicsContext.ResolvedText] = [:]
    private var etiquetaEscenario: GraphicsContext.ResolvedText?

    struct VarianteMedida {
        let capas: [GraphicsContext.ResolvedText]
        let tamanos: [CGSize]
        let medida: VarianteLetrero
    }

    init(mapa: MapaRecinto, zonas: MapaZonas) {
        self.mapa = mapa
        self.zonas = zonas
        self.rutas = mapa.secciones.map { (s: SeccionMapa) -> Path in PinturaMapa.ruta(s.poligono) }
        self.rellenos = zonas.zonas.map { (z: ZonaMapa) -> Color in Color(hex: z.relleno) }
        self.bordes = zonas.zonas.map { (z: ZonaMapa) -> Color in Color(hex: z.borde) }
        self.contornos = zonas.zonas.map { (z: ZonaMapa) -> Color in
            Color(hex: ContornoMapa.contorno(borde: z.borde, relleno: z.relleno))
        }
        self.variantes = [[VarianteMedida]?](repeating: nil, count: zonas.zonas.count)
        self.escenario = mapa.escenario
        self.cuadritos = mapa.lugares.map { (l: LugaresDeZona?) -> [Path] in
            guard let l else { return [] }
            return l.tramos.map { (t: TramoDeLugares) -> Path in PinturaMapa.rutaDeTramo(t, media: l.lado / 2) }
        }

        if let e = mapa.escenario {
            let ruta = Path(
                roundedRect: CGRect(x: e.x, y: e.y, width: e.ancho, height: e.fondo),
                cornerRadius: min(e.ancho, e.fondo) * 0.08
            )
            self.rutaEscenario = ruta
            let colores: [Color]
            switch e.tipo {
            case .cancha: colores = [Color(hex: 0x2A5B45), Color(hex: 0x173B2C)]
            case .pista: colores = [BtMapa.pistaArriba, BtMapa.pistaAbajo]
            case .escenario: colores = [Color(hex: 0xD8C09A), Color(hex: 0x8C7554)]
            }
            self.sombraEscenario = .linearGradient(
                Gradient(colors: colores),
                startPoint: CGPoint(x: e.cx, y: e.y),
                endPoint: CGPoint(x: e.cx, y: e.y + e.fondo)
            )
        } else {
            self.rutaEscenario = nil
            self.sombraEscenario = nil
        }

        // Cono de luz del escenario hacia la grada: dice de qué lado está el frente sin escribir una palabra.
        var rutaCono: Path? = nil
        var rellenoCono: GraphicsContext.Shading? = nil
        if let e = mapa.escenario {
            let conAsientos = mapa.secciones.filter { (s: SeccionMapa) -> Bool in s.tieneAsientos }
            let grada = conAsientos.isEmpty ? mapa.secciones : conAsientos
            let cx = grada.reduce(0.0) { (acc: Double, s: SeccionMapa) -> Double in acc + s.cx } / Double(max(grada.count, 1))
            let cy = grada.reduce(0.0) { (acc: Double, s: SeccionMapa) -> Double in acc + s.cy } / Double(max(grada.count, 1))
            let dx = cx - e.cx
            let dy = cy - e.cy
            let largo = max(mapa.limites.ancho, mapa.limites.alto)
            // Escenario en medio de la grada (en redondo) o cancha: no hay frente que marcar.
            if (dx * dx + dy * dy).squareRoot() >= largo * 0.12 && !e.tipo.sinFrente {
                let alcance = largo * 0.42
                var p = Path()
                let tonos = Gradient(colors: [Color(hex: 0xC4A882, opacidad: 0.26), Color(hex: 0xC4A882, opacidad: 0)])
                if abs(dy) >= abs(dx) {
                    let y0 = dy > 0 ? e.y + e.fondo : e.y
                    let y1 = y0 + (dy > 0 ? alcance : -alcance)
                    p.move(to: CGPoint(x: e.x, y: y0))
                    p.addLine(to: CGPoint(x: e.x + e.ancho, y: y0))
                    p.addLine(to: CGPoint(x: e.x + e.ancho * 1.55, y: y1))
                    p.addLine(to: CGPoint(x: e.x - e.ancho * 0.55, y: y1))
                    rellenoCono = .linearGradient(tonos, startPoint: CGPoint(x: e.cx, y: y0), endPoint: CGPoint(x: e.cx, y: y1))
                } else {
                    let x0 = dx > 0 ? e.x + e.ancho : e.x
                    let x1 = x0 + (dx > 0 ? alcance : -alcance)
                    p.move(to: CGPoint(x: x0, y: e.y))
                    p.addLine(to: CGPoint(x: x0, y: e.y + e.fondo))
                    p.addLine(to: CGPoint(x: x1, y: e.y + e.fondo * 1.55))
                    p.addLine(to: CGPoint(x: x1, y: e.y - e.fondo * 0.55))
                    rellenoCono = .linearGradient(tonos, startPoint: CGPoint(x: x0, y: e.cy), endPoint: CGPoint(x: x1, y: e.cy))
                }
                p.closeSubpath()
                rutaCono = p
            }
        }
        self.cono = rutaCono
        self.rellenoCono = rellenoCono
    }

    private static func ruta(_ p: [Double]) -> Path {
        var r = Path()
        if p.count >= 2 {
            r.move(to: CGPoint(x: p[0], y: p[1]))
            var i = 2
            while i + 1 < p.count {
                r.addLine(to: CGPoint(x: p[i], y: p[i + 1]))
                i += 2
            }
            r.closeSubpath()
        }
        return r
    }

    // MARK: Texto

    private func fuente(_ tamano: Double, _ peso: Font.Weight, _ escala: Double) -> Font {
        Tipografia.fijo(CGFloat(tamano * escala), peso)
    }

    /// Reinicia lo medido si el tamaño de letra del sistema cambió.
    private func revisarEscala(_ escala: Double) {
        if escala == escalaDeCache { return }
        escalaDeCache = escala
        variantes = [[VarianteMedida]?](repeating: nil, count: zonas.zonas.count)
        textos.removeAll(keepingCapacity: true)
        etiquetaEscenario = nil
    }

    private func resolver(_ contexto: GraphicsContext, _ texto: Text) -> GraphicsContext.ResolvedText {
        contexto.resolve(texto)
    }

    private func medida(_ capa: GraphicsContext.ResolvedText) -> CGSize {
        capa.measure(in: CGSize(width: 4000, height: 400))
    }

    private func textoNombre(_ s: String, _ escala: Double) -> Text {
        Text(s).font(fuente(12, .semibold, escala))
    }

    private func textoPrecio(_ s: String, _ escala: Double) -> Text {
        Text(s).font(fuente(12, .medium, escala)).monospacedDigit()
    }

    private func textoNumero(_ s: String, _ escala: Double) -> Text {
        Text(s).font(fuente(11, .bold, escala)).monospacedDigit()
    }

    private func textoFila(_ s: String, _ escala: Double) -> Text {
        Text(s).font(fuente(11, .bold, escala))
    }

    /// Un texto ya resuelto y guardado, para no volver a armarlo en cada cuadro.
    private func guardado(_ contexto: GraphicsContext, _ clave: String, _ crear: () -> Text) -> GraphicsContext.ResolvedText {
        if let hecho = textos[clave] { return hecho }
        if textos.count > 1200 { textos.removeAll(keepingCapacity: true) }
        let nuevo = contexto.resolve(crear())
        textos[clave] = nuevo
        return nuevo
    }

    /// Las formas del letrero de una zona, de la más completa a la más corta. Se miden una vez.
    private func variantesDe(_ i: Int, _ contexto: GraphicsContext, _ escala: Double) -> [VarianteMedida] {
        if let hechas = variantes[i] { return hechas }
        let z = zonas.zonas[i]
        // El letrero es una píldora oscura: 7 pt de aire a cada lado y 4 arriba y abajo.
        let rellenoAncho = 14.0
        let rellenoAlto = 8.0
        var precioTxt: String? = nil
        if z.agotada {
            precioTxt = "Agotada"
        } else if let o = z.oferta {
            precioTxt = PrecioFicha.texto(o.allInPrice)
        }
        func forma(_ nombre: String, _ conPrecio: Bool) -> VarianteMedida {
            var capas: [GraphicsContext.ResolvedText] = [contexto.resolve(textoNombre(nombre, escala))]
            var lineas: [String] = [nombre]
            if conPrecio, let precioTxt {
                capas.append(contexto.resolve(textoPrecio(precioTxt, escala)))
                lineas.append(precioTxt)
            }
            let tamanos = capas.map { (c: GraphicsContext.ResolvedText) -> CGSize in medida(c) }
            let ancho = tamanos.map { (t: CGSize) -> Double in Double(t.width) }.max() ?? 0
            let alto = tamanos.reduce(0.0) { (acc: Double, t: CGSize) -> Double in acc + Double(t.height) }
            return VarianteMedida(
                capas: capas,
                tamanos: tamanos,
                medida: VarianteLetrero(lineas: lineas, ancho: ancho + rellenoAncho, alto: alto + rellenoAlto)
            )
        }
        var lista: [VarianteMedida] = []
        if let precioTxt {
            lista.append(forma(z.nombre, true))
            // Una zona ancha y bajita no da para dos renglones, pero sí para «VIP · $2,009» en uno.
            lista.append(forma("\(z.nombre) · \(precioTxt)", false))
        }
        lista.append(forma(z.nombre, false))
        if z.nombreCorto != z.nombre {
            if precioTxt != nil { lista.append(forma(z.nombreCorto, true)) }
            lista.append(forma(z.nombreCorto, false))
        }
        variantes[i] = lista
        return lista
    }

    // MARK: Utilidades

    private func suavizar(_ t: Double) -> Double {
        let x = min(max(t, 0), 1)
        return x * x * (3 - 2 * x)
    }

    private func enVentana(_ z: ZonaMapa, _ v: LimitesMapa) -> Bool {
        let l = z.seccion.limites
        return l.maxX >= v.minX && l.minX <= v.maxX && l.maxY >= v.minY && l.minY <= v.maxY
    }

    // MARK: Dibujo

    func pintar(_ contexto: inout GraphicsContext, tamano: CGSize, camara cam: Camara, datos: DatosDeCuadro) {
        revisarEscala(datos.escalaLetra)
        let w = Double(tamano.width)
        let h = Double(tamano.height)
        let s = cam.escala
        let visible = CamaraMapa.rectVisible(cam, ancho: w, alto: h)
        let margenMundo = 4 / s
        let ventana = LimitesMapa(
            minX: visible.minX - margenMundo, minY: visible.minY - margenMundo,
            maxX: visible.maxX + margenMundo, maxY: visible.maxY + margenMundo
        )
        let pasoPx = mapa.pasoAsiento * s
        // Con el recinto completo las zonas son bloques con su letrero; los asientos solo salen al acercar y entonces los
        // letreros de las zonas con asientos ya no están (`VistaAsientos`, MAPA-R4-03).
        let encuadre: Camara = CamaraMapa.encuadreDelMarco(mapa.limites, ancho: w, alto: h)
        let zoom: Double = VistaAsientos.zoomRelativo(escala: s, escalaEncuadre: encuadre.escala)
        let avance: Double = mapa.tieneAsientos
            ? ModoDeAsientos.avance(pasoPx: pasoPx, zoomRelativo: zoom, modo: datos.modoAsientos)
            : 0
        let alfaAsientos: Double = VistaAsientos.alfaAsientos(avance: avance)
        let alfaLetrero: Double = VistaAsientos.alfaLetreroConAsientos(avance: avance)
        let t: Double = alfaAsientos
        let hayElegida = datos.zonaElegida >= 0 || datos.zonaPastilla >= 0

        // Fondo: un resplandor suave en el centro para que el recinto «flote» y no se pierda en el negro.
        contexto.fill(
            Path(CGRect(origin: .zero, size: tamano)),
            with: .radialGradient(
                Gradient(colors: [Color(hex: 0x151413), Color(hex: 0x080808), colorFondo]),
                center: CGPoint(x: w / 2, y: h / 2),
                startRadius: 0,
                endRadius: max(w, h) * 0.75
            )
        )

        // Con el escenario fuera del marco, arriba va una FRANJA solo para la píldora «ESCENARIO» y el mapa se recorta debajo de ella:
        // la píldora nunca queda sobre asientos (`FranjaDelEscenario`). Con el escenario a la vista no hay franja.
        let conFranja: Bool = FranjaDelEscenario.activa(
            escenario: escenario?.limitesMundo, camara: cam, marcoAncho: w, marcoAlto: h
        )
        var cuerpo: GraphicsContext = contexto
        if conFranja {
            cuerpo.clip(to: Path(FranjaDelEscenario.contenido(marcoAncho: w, marcoAlto: h, activa: true)))
        }

        // Mundo: todo en unidades del mapa, con la cámara aplicada como transformación.
        var mundo = cuerpo
        mundo.translateBy(x: w / 2 - s * cam.cx, y: h / 2 - s * cam.cy)
        mundo.scaleBy(x: s, y: s)
        pintarMundo(&mundo, s: s, ventana: ventana, t: t, hayElegida: hayElegida, datos: datos)

        // Asientos (en pantalla, para que midan lo mismo con cualquier zoom). Con los asientos a la vista el marco reserva un carril
        // a cada lado para las letras de fila: los asientos se recortan al interior y la letra nunca queda encima de uno.
        let dibujaAsientos: Bool = mapa.tieneAsientos && alfaAsientos > 0.01 && pasoPx >= ReglasCamara.asientoVisible
        let carril: Double = CarrilesDeFila.carril(pasoPx: pasoPx, marcoAncho: w, hayAsientos: dibujaAsientos)
        if dibujaAsientos {
            var capaAsientos: GraphicsContext = cuerpo
            capaAsientos.opacity = alfaAsientos
            pintarAsientos(&capaAsientos, cam: cam, w: w, h: h, pasoPx: pasoPx, ventana: ventana, carril: carril, datos: datos)
        }
        // Los asientos elegidos se ven siempre, aunque el mapa esté alejado.
        pintarElegidos(&cuerpo, cam: cam, w: w, h: h, pasoPx: pasoPx, carril: carril, datos: datos)

        // Letreros.
        pintarLetreros(
            &cuerpo, cam: cam, w: w, h: h, alfaLetrero: alfaLetrero, alfaAsientos: alfaAsientos, conFranja: conFranja, datos: datos
        )

        // La franja y su píldora, sobre el contexto SIN recortar: lo de debajo ya quedó recortado y nada se cruza con ella.
        if conFranja {
            pintarFranjaDelEscenario(&contexto, cam: cam, w: w, h: h, datos: datos)
        }
    }

    /// La franja de arriba del plano con la píldora «▲ ESCENARIO»: una banda oscura y, dentro, la píldora pegada al lado del marco
    /// donde quedó el escenario, con su flecha girada hacia él (MAPA-R6-09). Solo existe con el escenario fuera del marco.
    private func pintarFranjaDelEscenario(_ ctx: inout GraphicsContext, cam: Camara, w: Double, h: Double, datos: DatosDeCuadro) {
        guard let e = escenario else { return }
        let escala: Double = datos.escalaLetra
        if etiquetaEscenario == nil {
            let nombre: String = e.tipo.nombre.uppercased()
            etiquetaEscenario = ctx.resolve(Text(nombre).font(fuente(12, .bold, escala)).tracking(1.2))
        }
        guard let capa = etiquetaEscenario else { return }
        let franja: CGRect = FranjaDelEscenario.franja(marcoAncho: w, activa: true)
        // Banda: negro casi liso con un filo debajo, para que el mapa recortado no parezca cortado por error.
        ctx.fill(Path(franja), with: .color(Color.black.opacity(0.94)))
        ctx.fill(
            Path(CGRect(x: 0, y: franja.maxY - 1, width: franja.width, height: 1)),
            with: .color(Color(hex: 0xC4A882, opacidad: 0.28))
        )
        let tam: CGSize = medida(capa)
        let ancho: Double = Double(tam.width) + 12 + 16
        let alto: Double = FranjaDelEscenario.altoDeLaPildora(altoDeTexto: Double(tam.height))
        let x0: Double = CamaraMapa.mundoAPantallaX(cam, e.x, ancho: w)
        let x1: Double = CamaraMapa.mundoAPantallaX(cam, e.x + e.ancho, ancho: w)
        let y0: Double = CamaraMapa.mundoAPantallaY(cam, e.y, alto: h)
        let y1: Double = CamaraMapa.mundoAPantallaY(cam, e.y + e.fondo, alto: h)
        let sitio: PuestoIndicadorEscenario = FranjaDelEscenario.puestoDeLaPildora(
            cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, marcoAncho: w, marcoAlto: h, ancho: ancho, alto: alto
        )
        let caja = CGRect(x: sitio.x - ancho / 2, y: sitio.y - alto / 2, width: ancho, height: alto)
        let placa = Path(roundedRect: caja, cornerRadius: alto / 2)
        ctx.fill(placa, with: .color(Color(hex: 0x14110D)))
        ctx.stroke(placa, with: .color(Color(hex: 0xC4A882, opacidad: 0.7)), lineWidth: 1)
        var flecha = Path()
        flecha.move(to: CGPoint(x: 0, y: -5))
        flecha.addLine(to: CGPoint(x: 4.5, y: 4))
        flecha.addLine(to: CGPoint(x: -4.5, y: 4))
        flecha.closeSubpath()
        var capaFlecha: GraphicsContext = ctx
        capaFlecha.translateBy(x: caja.minX + 14, y: sitio.y)
        capaFlecha.rotate(by: Angle.degrees(sitio.giro))
        capaFlecha.fill(flecha, with: .color(Color(hex: 0xF1E2C6)))
        var dibujo = capa
        dibujo.shading = .color(Color(hex: 0xF1E2C6))
        ctx.draw(dibujo, at: CGPoint(x: caja.minX + 24 + Double(tam.width) / 2, y: sitio.y), anchor: .center)
    }

    private func pintarMundo(_ mundo: inout GraphicsContext, s: Double, ventana: LimitesMapa, t: Double, hayElegida: Bool, datos: DatosDeCuadro) {
        // Cono de luz y escenario.
        if let cono, let rellenoCono { mundo.fill(cono, with: rellenoCono) }
        if let e = escenario, let rutaEscenario, let sombraEscenario {
            var sombra = mundo
            sombra.translateBy(x: 0, y: 3 / s)
            sombra.fill(rutaEscenario, with: .color(Color.black.opacity(0.6)))
            mundo.fill(rutaEscenario, with: sombraEscenario)
            mundo.stroke(rutaEscenario, with: .color(Color.white.opacity(0.35)), lineWidth: 1.2 / s)
            if e.tipo == .cancha { lineasDeCancha(&mundo, e, s) }
        }

        let n = zonas.zonas.count

        // Sombras por nivel: los niveles altos «flotan» más sobre el fondo.
        for i in 0..<n {
            let z = zonas.zonas[i]
            if !enVentana(z, ventana) { continue }
            let profundidad = min(1.6 + Double(z.seccion.orden) * 1.1, 6)
            var sombra = mundo
            sombra.translateBy(x: 0, y: profundidad / s)
            sombra.fill(rutas[i], with: .color(Color.black.opacity(0.55)))
        }

        // Relleno de cada zona. Con los asientos a la vista el relleno baja para que ellos se lean.
        for i in 0..<n {
            let z = zonas.zonas[i]
            if !enVentana(z, ventana) || i == datos.zonaElegida { continue }
            // Con una zona elegida las demás bajan (sistema v2: la elegida es lo único brillante del plano).
            let atenuar = (hayElegida && z.elegible) ? 0.55 : 1.0
            let conAsientos = z.seccion.tieneAsientos ? 1 - 0.74 * t : 1.0
            mundo.fill(rutas[i], with: .color(rellenos[i].opacity(atenuar * conAsientos)))
        }
        for i in 0..<n {
            let z = zonas.zonas[i]
            if !enVentana(z, ventana) || i == datos.zonaElegida { continue }
            pintarCuadritos(&mundo, i, ventana: ventana, s: s, alfa: (hayElegida || !z.elegible) ? 0.12 : 0.36)
        }
        // Trama de las agotadas: rayas diagonales, para que no dependa solo del color.
        for i in 0..<n {
            let z = zonas.zonas[i]
            if !enVentana(z, ventana) || !z.agotada { continue }
            trama(&mundo, rutas[i], z, ventana, s)
        }
        // Contornos.
        for i in 0..<n {
            let z = zonas.zonas[i]
            if !enVentana(z, ventana) || i == datos.zonaElegida { continue }
            let alfa = z.elegible ? 0.95 : 0.8
            let conAsientos = z.seccion.tieneAsientos ? 1 - 0.35 * t : 1.0
            mundo.stroke(
                rutas[i], with: .color(contornos[i].opacity(alfa * conAsientos)),
                style: StrokeStyle(lineWidth: 1.3 / s, lineJoin: .round)
            )
        }
        // La zona elegida, encima de todo: relleno entero, halo y contorno dorado.
        if datos.zonaElegida >= 0 && datos.zonaElegida < n {
            let i = datos.zonaElegida
            let z = zonas.zonas[i]
            let baja = z.seccion.tieneAsientos ? 0.72 * t : 0
            mundo.fill(rutas[i], with: .color(rellenos[i].opacity(1 - baja)))
            pintarCuadritos(&mundo, i, ventana: ventana, s: s, alfa: 0.36)
            mundo.stroke(rutas[i], with: .color(oro.opacity(0.22)), style: StrokeStyle(lineWidth: 9 / s, lineJoin: .round))
            mundo.stroke(rutas[i], with: .color(oro), style: StrokeStyle(lineWidth: 2.6 / s, lineJoin: .round))
        }
        // Una zona agotada que se tocó no se elige, pero la tarjeta habla de ella: contorno dorado de rayitas (MAPA-R6-12).
        let tocada: Int = datos.zonaPastilla
        if tocada >= 0 && tocada < n && ResaltoDeZona.agotadaTocada(
            indice: tocada, zonaPastilla: datos.zonaPastilla, zonaElegida: datos.zonaElegida, agotada: zonas.zonas[tocada].agotada
        ) {
            mundo.stroke(rutas[tocada], with: .color(oro.opacity(0.22)), style: StrokeStyle(lineWidth: 9 / s, lineJoin: .round))
            mundo.stroke(
                rutas[tocada], with: .color(oro),
                style: StrokeStyle(lineWidth: 2.6 / s, lineJoin: .round, dash: [7 / s, 4 / s])
            )
        }
    }

    /// Un trazo corto por lugar: pintado con su mismo ancho de grueso, es un cuadrito que mira al escenario.
    private static func rutaDeTramo(_ t: TramoDeLugares, media: Double) -> Path {
        var ruta = Path()
        for l in t.lugares {
            let dx: Double = l.fy * media
            let dy: Double = -l.fx * media
            ruta.move(to: CGPoint(x: l.x + dx, y: l.y + dy))
            ruta.addLine(to: CGPoint(x: l.x - dx, y: l.y - dy))
        }
        return ruta
    }

    /// Un cuadrito por lugar en una zona sin butaca numerada, en cuanto se alcanzan a distinguir. Son dibujo: se compra por cantidad.
    private func pintarCuadritos(_ mundo: inout GraphicsContext, _ i: Int, ventana: LimitesMapa, s: Double, alfa: Double) {
        guard i < mapa.lugares.count, let lugares = mapa.lugares[i] else { return }
        if lugares.paso * s < LugaresDeZona.pasoVisible { return }
        // Sobre una zona oscura el cuadrito negro no se vería.
        let tono: Color = PinturaMapa.esOscuro(zonas.zonas[i].relleno) ? Color.white : Color.black
        let tinta = GraphicsContext.Shading.color(tono.opacity(alfa))
        for (k, t) in lugares.tramos.enumerated() {
            let l: LimitesMapa = t.limites
            if l.maxX < ventana.minX || l.minX > ventana.maxX || l.maxY < ventana.minY || l.minY > ventana.maxY { continue }
            mundo.stroke(cuadritos[i][k], with: tinta, style: StrokeStyle(lineWidth: lugares.lado, lineCap: .butt))
        }
    }

    private static func esOscuro(_ hex: UInt32) -> Bool {
        let rojo: Double = Double((hex >> 16) & 0xFF)
        let verde: Double = Double((hex >> 8) & 0xFF)
        let azul: Double = Double(hex & 0xFF)
        return 0.2126 * rojo + 0.7152 * verde + 0.0722 * azul < 64
    }

    /// Centro del nombre de una zona, en el plano. En un anillo, arriba de él: su centro cae en el escenario.
    private func centroDeZona(_ i: Int) -> CGPoint {
        if i < mapa.lugares.count, let r = mapa.lugares[i]?.rotulo { return CGPoint(x: r.x, y: r.y) }
        let s: SeccionMapa = zonas.zonas[i].seccion
        return CGPoint(x: s.cx, y: s.cy)
    }

    private func lineasDeCancha(_ mundo: inout GraphicsContext, _ e: EscenarioMapa, _ s: Double) {
        let linea = GraphicsContext.Shading.color(Color.white.opacity(0.55))
        let ancho = 1.4 / s
        let m = min(e.ancho, e.fondo) * 0.05
        mundo.stroke(
            Path(CGRect(x: e.x + m, y: e.y + m, width: e.ancho - 2 * m, height: e.fondo - 2 * m)),
            with: linea, lineWidth: ancho
        )
        var medio = Path()
        if e.fondo >= e.ancho {
            medio.move(to: CGPoint(x: e.x + m, y: e.cy))
            medio.addLine(to: CGPoint(x: e.x + e.ancho - m, y: e.cy))
        } else {
            medio.move(to: CGPoint(x: e.cx, y: e.y + m))
            medio.addLine(to: CGPoint(x: e.cx, y: e.y + e.fondo - m))
        }
        mundo.stroke(medio, with: linea, lineWidth: ancho)
        let r = min(e.ancho, e.fondo) * 0.17
        mundo.stroke(Path(ellipseIn: CGRect(x: e.cx - r, y: e.cy - r, width: 2 * r, height: 2 * r)), with: linea, lineWidth: ancho)
    }

    private func trama(_ mundo: inout GraphicsContext, _ ruta: Path, _ z: ZonaMapa, _ ventana: LimitesMapa, _ s: Double) {
        let l = z.seccion.limites
        let x0 = max(l.minX, ventana.minX)
        let x1 = min(l.maxX, ventana.maxX)
        let y0 = max(l.minY, ventana.minY)
        let y1 = min(l.maxY, ventana.maxY)
        if x1 <= x0 || y1 <= y0 { return }
        let paso = 7 / s
        let alto = y1 - y0
        let total = Int((x1 - x0 + alto) / paso)
        if total > 400 { return }
        var rayas = Path()
        for k in 0...total {
            let x = x0 - alto + Double(k) * paso
            rayas.move(to: CGPoint(x: x, y: y1))
            rayas.addLine(to: CGPoint(x: x + alto, y: y0))
        }
        var capa = mundo
        capa.clip(to: ruta)
        capa.stroke(rayas, with: .color(Color(hex: PaletaMapa.agotadaBorde)), lineWidth: 1.2 / s)
    }

    // MARK: Asientos

    private func pintarAsientos(
        _ ctx: inout GraphicsContext, cam: Camara, w: Double, h: Double, pasoPx: Double, ventana: LimitesMapa,
        carril: Double, datos: DatosDeCuadro
    ) {
        // Los asientos y sus números se dibujan en una copia recortada al interior (entre los carriles); las letras de fila y sus
        // placas, en `ctx` completo: viven en los carriles y no tocan ningún asiento.
        var interior: GraphicsContext = ctx
        if carril > 0 {
            interior.clip(to: Path(CGRect(x: carril, y: 0, width: max(w - 2 * carril, 1), height: h)))
        }
        // Cada estado tiene su FORMA además de su color (MAPA-R5-01, `EstiloAsiento`): libre = disco lleno; ocupado = solo
        // contorno gris con una raya; apartado = contorno de rayitas con un reloj; elegido = disco blanco con aro dorado.
        let diametro: Double = EstiloAsiento.diametro(pasoPx: pasoPx)
        let radio: Double = diametro / 2
        let margen: Double = diametro
        let grosor: Double = EstiloAsiento.grosorDeContorno(diametro: diametro)
        let radioAro: Double = max(radio - grosor / 2, 1)
        let conMarca: Bool = diametro >= EstiloAsiento.diametroDeMarca
        let estiloPunto = StrokeStyle(lineWidth: CGFloat(diametro), lineCap: .round)
        let estiloAro = StrokeStyle(lineWidth: CGFloat(grosor), lineCap: .round, lineJoin: .round)
        let rayita: CGFloat = CGFloat(max(diametro * 0.2, 1.6))
        let estiloAroApartado = StrokeStyle(lineWidth: CGFloat(grosor), lineCap: .butt, dash: [rayita, rayita * 0.8])
        let colorOcupado = Color(hex: EstiloAsiento.ocupado)
        let colorApartado = Color(hex: EstiloAsiento.apartado)
        let verNumeros = pasoPx >= 26
        let verFilas = pasoPx >= ReglasCamara.asientoTocable
        let listos = datos.estados != nil
        let hayElegidos = !datos.idsElegidos.isEmpty
        let centroX = w / 2 - cam.escala * cam.cx
        let centroY = h / 2 - cam.escala * cam.cy
        let s = cam.escala

        for (i, z) in zonas.zonas.enumerated() {
            guard let a = z.seccion.asientos else { continue }
            if !enVentana(z, ventana) { continue }
            var libres = Path()
            var ocupados = Path()
            var apartados = Path()
            var manecillas = Path()
            var desconocidos = Path()
            var hayLibres = false, hayOcupados = false, hayApartados = false, hayDesconocidos = false
            let codigos: [UInt8]? = (datos.estados != nil && i < datos.estados!.porSeccion.count) ? datos.estados!.porSeccion[i] : nil
            for k in 0..<a.cantidad {
                let px = centroX + s * a.xs[k]
                if px < -margen || px > w + margen { continue }
                let py = centroY + s * a.ys[k]
                if py < -margen || py > h + margen { continue }
                if hayElegidos && datos.idsElegidos.contains(a.ids[k]) { continue } // se dibujan aparte, encima
                let punto = CGPoint(x: px, y: py)
                let fin = CGPoint(x: px + 0.01, y: py)
                // 0 = sin saber todavía, 1 = libre, 2 = apartado, 3 = ocupado (una zona que no se vende cuenta como ocupada).
                var codigo: UInt8 = 3
                if z.elegible {
                    if listos {
                        codigo = (codigos != nil && k < codigos!.count) ? codigos![k] : 3
                    } else {
                        codigo = 0
                    }
                }
                let caja = CGRect(x: px - radioAro, y: py - radioAro, width: 2 * radioAro, height: 2 * radioAro)
                switch codigo {
                case 0:
                    desconocidos.move(to: punto); desconocidos.addLine(to: fin); hayDesconocidos = true
                case 1:
                    libres.move(to: punto); libres.addLine(to: fin); hayLibres = true
                case 2:
                    apartados.addEllipse(in: caja)
                    if conMarca {
                        manecillas.move(to: CGPoint(x: px, y: py - radioAro * 0.55))
                        manecillas.addLine(to: punto)
                        manecillas.addLine(to: CGPoint(x: px + radioAro * 0.42, y: py))
                    }
                    hayApartados = true
                default:
                    ocupados.addEllipse(in: caja)
                    if conMarca {
                        let d: Double = radioAro * 0.7
                        ocupados.move(to: CGPoint(x: px - d, y: py + d))
                        ocupados.addLine(to: CGPoint(x: px + d, y: py - d))
                    }
                    hayOcupados = true
                }
            }
            if hayOcupados { interior.stroke(ocupados, with: .color(colorOcupado), style: estiloAro) }
            if hayApartados {
                interior.stroke(apartados, with: .color(colorApartado), style: estiloAroApartado)
                if conMarca { interior.stroke(manecillas, with: .color(colorApartado), style: estiloAro) }
            }
            if hayDesconocidos { interior.stroke(desconocidos, with: .color(bordes[i].opacity(0.45)), style: estiloPunto) }
            if hayLibres { interior.stroke(libres, with: .color(bordes[i]), style: estiloPunto) }

            if verNumeros && z.elegible {
                numerosDeSeccion(&interior, i, z, a, cam: cam, w: w, h: h, margen: margen, datos: datos)
            }
            if verFilas {
                letrasDeFila(&ctx, a, centroX: centroX, centroY: centroY, s: s, w: w, h: h, pasoPx: pasoPx, carril: carril, datos: datos)
            }
        }
    }

    /// Las letras de fila: junto al primer asiento y, al acercar, fijas al margen del marco mientras la fila siga a la vista
    /// (MAPA-R4-05). Fijas, van sobre una placa oscura para leerse encima de los asientos que pasan por debajo.
    private func letrasDeFila(
        _ ctx: inout GraphicsContext, _ a: AsientosMapa, centroX: Double, centroY: Double, s: Double,
        w: Double, h: Double, pasoPx: Double, carril: Double, datos: DatosDeCuadro
    ) {
        for f in a.letrerosDeFila {
            var lugar: PuestoLetraFila? = nil
            if f.ux == 0 && f.uy == 0 {
                let px: Double = centroX + s * f.x
                let py: Double = centroY + s * f.y
                if px >= 0 && px <= w && py >= 0 && py <= h { lugar = PuestoLetraFila(x: px, y: py, fija: false) }
            } else {
                var fin: Double? = nil
                if let u = f.ultimoX { fin = centroX + s * u }
                lugar = CarrilesDeFila.puesto(
                    asientoX: centroX + s * f.primeroX, asientoY: centroY + s * f.primeroY, ux: f.ux, uy: f.uy,
                    finX: fin, pasoPx: pasoPx, marcoAncho: w, marcoAlto: h, carril: carril
                )
            }
            guard let sitio = lugar else { continue }
            if sitio.fija {
                let placa = Path(roundedRect: CGRect(x: sitio.x - 10, y: sitio.y - 10, width: 20, height: 20), cornerRadius: 10)
                ctx.fill(placa, with: .color(Color.black.opacity(0.8)))
            }
            let capa = guardado(ctx, "f|\(f.etiqueta)") { textoFila(f.etiqueta, datos.escalaLetra) }
            var dibujo = capa
            dibujo.shading = .color(Color(hex: 0xC9C1B4))
            ctx.draw(dibujo, at: CGPoint(x: sitio.x, y: sitio.y), anchor: .center)
        }
    }

    private func numerosDeSeccion(_ ctx: inout GraphicsContext, _ i: Int, _ z: ZonaMapa, _ a: AsientosMapa, cam: Camara, w: Double, h: Double, margen: Double, datos: DatosDeCuadro) {
        let tinta = Color(hex: ZonasMapa.tintaSobre(z.borde))
        let centroX = w / 2 - cam.escala * cam.cx
        let centroY = h / 2 - cam.escala * cam.cy
        let codigos: [UInt8]? = (datos.estados != nil && i < datos.estados!.porSeccion.count) ? datos.estados!.porSeccion[i] : nil
        let hayElegidos = !datos.idsElegidos.isEmpty
        for k in 0..<a.cantidad {
            if hayElegidos && datos.idsElegidos.contains(a.ids[k]) { continue }
            if let codigos, (k < codigos.count ? codigos[k] : 3) != 1 { continue }
            let px = centroX + cam.escala * a.xs[k]
            if px < -margen || px > w + margen { continue }
            let py = centroY + cam.escala * a.ys[k]
            if py < -margen || py > h + margen { continue }
            let numero = a.numeros[k]
            if numero.isEmpty { continue }
            var capa = guardado(ctx, "n|\(numero)") { textoNumero(numero, datos.escalaLetra) }
            capa.shading = .color(tinta)
            ctx.draw(capa, at: CGPoint(x: px, y: py), anchor: .center)
        }
    }

    private func pintarElegidos(
        _ contexto: inout GraphicsContext, cam: Camara, w: Double, h: Double, pasoPx: Double, carril: Double, datos: DatosDeCuadro
    ) {
        if datos.elegidos.isEmpty { return }
        // Con los carriles de las letras de fila, los elegidos también se recortan al interior: nada queda debajo de una placa.
        var ctx: GraphicsContext = contexto
        if carril > 0 {
            ctx.clip(to: Path(CGRect(x: carril, y: 0, width: max(w - 2 * carril, 1), height: h)))
        }
        let radio = max(pasoPx * 0.46, 5)
        for e in datos.elegidos {
            let px = CamaraMapa.mundoAPantallaX(cam, e.x, ancho: w)
            let py = CamaraMapa.mundoAPantallaY(cam, e.y, alto: h)
            if px < -radio * 2 || px > w + radio * 2 || py < -radio * 2 || py > h + radio * 2 { continue }
            let rSombra = radio + 3.5
            ctx.fill(
                Path(ellipseIn: CGRect(x: px - rSombra, y: py + 1.5 - rSombra, width: 2 * rSombra, height: 2 * rSombra)),
                with: .color(Color.black.opacity(0.6))
            )
            let rAro = radio + 2.5
            ctx.stroke(
                Path(ellipseIn: CGRect(x: px - rAro, y: py - rAro, width: 2 * rAro, height: 2 * rAro)),
                with: .color(oro), lineWidth: 3
            )
            // El asiento elegido va en BLANCO con anillo dorado grueso: sobre el amarillo de «disponible» el tan casi no se
            // distinguía (MAPA-R3-08).
            ctx.fill(
                Path(ellipseIn: CGRect(x: px - radio, y: py - radio, width: 2 * radio, height: 2 * radio)),
                with: .color(Color(hex: PaletaMapa.tintaClara))
            )
            if radio >= 9 && !e.numero.isEmpty {
                var capa = guardado(ctx, "n|\(e.numero)") { textoNumero(e.numero, datos.escalaLetra) }
                capa.shading = .color(Color(hex: PaletaMapa.tintaOscura))
                ctx.draw(capa, at: CGPoint(x: px, y: py), anchor: .center)
            }
        }
    }

    // MARK: Letreros

    /// Letreros de zona y del escenario. Reglas (capataz r5, MAPA-R4-03 y MAPA-R4-05):
    ///  - Un letrero de una zona CON asientos solo existe mientras los asientos no se dibujan (`VistaAsientos`): con el recinto
    ///    completo cada zona es un bloque y su letrero va adentro; al acercar se desvanece y salen los asientos.
    ///  - Un letrero nunca va encima de un asiento elegido (se reserva su lugar).
    ///  - Las zonas sin asientos (Pista general) conservan su letrero a cualquier zoom, porque no hay asientos que tapar.
    ///  - La placa del escenario, con asientos a la vista, solo se pone si cabe entera sobre el dibujo del escenario.
    ///  - Con el escenario fuera del marco su píldora no se pinta aquí sino en la franja de arriba (`conFranja`).
    private func pintarLetreros(
        _ ctx: inout GraphicsContext, cam: Camara, w: Double, h: Double, alfaLetrero: Double, alfaAsientos: Double,
        conFranja: Bool, datos: DatosDeCuadro
    ) {
        var reservas: [ReservaLetrero] = []
        let escala = datos.escalaLetra

        // Escenario: su nombre va encima del escenario, con una placa oscura para leerse sobre cualquier cosa. Con el escenario fuera
        // del marco no se pinta aquí: su píldora vive en la franja de arriba (`pintarFranjaDelEscenario`), nunca sobre el mapa.
        if let e = escenario, !conFranja {
            let nombre = e.tipo.nombre.uppercased()
            if etiquetaEscenario == nil {
                etiquetaEscenario = ctx.resolve(Text(nombre).font(fuente(12, .bold, escala)).tracking(1.2))
            }
            if let capa = etiquetaEscenario {
                let x0 = CamaraMapa.mundoAPantallaX(cam, e.x, ancho: w)
                let x1 = CamaraMapa.mundoAPantallaX(cam, e.x + e.ancho, ancho: w)
                let y0 = CamaraMapa.mundoAPantallaY(cam, e.y, alto: h)
                let y1 = CamaraMapa.mundoAPantallaY(cam, e.y + e.fondo, alto: h)
                let tam = medida(capa)
                let ancho = Double(tam.width) + 12
                let alto = Double(tam.height) + 6
                let vx0 = max(x0, 0), vx1 = min(x1, w)
                let vy0 = max(y0, 0), vy1 = min(y1, h)
                // Con asientos a la vista la placa cabe entera sobre el escenario o no se pone: nunca cae sobre asientos.
                let cabeEnElEscenario = ancho <= vx1 - vx0 && alto <= vy1 - vy0
                if alfaAsientos <= 0 || cabeEnElEscenario {
                    let cx = min(max((x0 + x1) / 2, 0), w)
                    let cy = min(max((y0 + y1) / 2, 0), h)
                    let px = min(max(cx - ancho / 2, 2), max(2, w - ancho - 2))
                    let py = min(max(cy - alto / 2, 2), max(2, h - alto - 2))
                    let placa = Path(roundedRect: CGRect(x: px, y: py, width: ancho, height: alto), cornerRadius: alto / 2)
                    ctx.fill(placa, with: .color(Color.black.opacity(0.72)))
                    ctx.stroke(placa, with: .color(Color(hex: 0xC4A882, opacidad: 0.7)), lineWidth: 1)
                    var dibujo = capa
                    dibujo.shading = .color(Color(hex: 0xF1E2C6))
                    ctx.draw(dibujo, at: CGPoint(x: px + ancho / 2, y: py + alto / 2), anchor: .center)
                    reservas.append(ReservaLetrero(x: px + ancho / 2, y: py + alto / 2, ancho: ancho, alto: alto))
                }
            }
        }

        // Los asientos elegidos se ven siempre: ningún letrero se pone encima de ellos.
        let pasoPx: Double = mapa.pasoAsiento * cam.escala
        let radioElegido: Double = max(pasoPx * 0.46, 5) + 6
        for e in datos.elegidos {
            let ex = CamaraMapa.mundoAPantallaX(cam, e.x, ancho: w)
            let ey = CamaraMapa.mundoAPantallaY(cam, e.y, alto: h)
            reservas.append(ReservaLetrero(x: ex, y: ey, ancho: 2 * radioElegido, alto: 2 * radioElegido))
        }

        var candidatos: [CandidatoLetrero] = []
        candidatos.reserveCapacity(zonas.zonas.count)
        for (i, z) in zonas.zonas.enumerated() {
            // Una zona con asientos a la vista no lleva letrero: lo dice la tarjeta de la zona (y VoiceOver).
            if z.seccion.tieneAsientos && alfaLetrero <= 0.004 { continue }
            let l = z.seccion.limites
            let x0 = CamaraMapa.mundoAPantallaX(cam, l.minX, ancho: w)
            let x1 = CamaraMapa.mundoAPantallaX(cam, l.maxX, ancho: w)
            let y0 = CamaraMapa.mundoAPantallaY(cam, l.minY, alto: h)
            let y1 = CamaraMapa.mundoAPantallaY(cam, l.maxY, alto: h)
            let vx0 = max(x0, 0), vx1 = min(x1, w)
            let vy0 = max(y0, 0), vy1 = min(y1, h)
            if vx1 - vx0 < 14 || vy1 - vy0 < 12 { continue }
            let centro: CGPoint = centroDeZona(i)
            var cx = CamaraMapa.mundoAPantallaX(cam, Double(centro.x), ancho: w)
            var cy = CamaraMapa.mundoAPantallaY(cam, Double(centro.y), alto: h)
            if cx < vx0 || cx > vx1 || cy < vy0 || cy > vy1 || cx < 0 || cx > w || cy < 0 || cy > h {
                cx = (vx0 + vx1) / 2
                cy = (vy0 + vy1) / 2
            }
            let wx = CamaraMapa.pantallaAMundoX(cam, cx, ancho: w)
            let wy = CamaraMapa.pantallaAMundoY(cam, cy, alto: h)
            if !ZonasMapa.puntoEnPoligono(wx, wy, z.seccion.poligono) { continue }
            let areaPx = (vx1 - vx0) * (vy1 - vy0)
            var prioridad = min(areaPx / 40, 150)
            if i == datos.zonaElegida { prioridad += 1000 }
            if i == datos.zonaPastilla { prioridad += 500 }
            if z.elegible { prioridad += 200 }
            let formas = variantesDe(i, ctx, escala).map { (v: VarianteMedida) -> VarianteLetrero in v.medida }
            // La píldora entra solo si cabe ENTERA dentro de la figura de su zona (esquinas y puntos medios): un
            // letrero que cruza la frontera, o que cae sobre otra zona, no se pone (MAPA-R3-04).
            let poligono: [Double] = z.seccion.poligono
            let cabe: (Double, Double, Double, Double) -> Bool = { (px: Double, py: Double, ancho: Double, alto: Double) -> Bool in
                rectanguloDentro(cx: px, cy: py, ancho: ancho, alto: alto) { (qx: Double, qy: Double) -> Bool in
                    ZonasMapa.puntoEnPoligono(
                        CamaraMapa.pantallaAMundoX(cam, qx, ancho: w),
                        CamaraMapa.pantallaAMundoY(cam, qy, alto: h),
                        poligono
                    )
                }
            }
            candidatos.append(CandidatoLetrero(
                clave: String(i), x: cx, y: cy, prioridad: prioridad,
                cajaAncho: vx1 - vx0, cajaAlto: vy1 - vy0, variantes: formas, cabe: cabe
            ))
        }
        let puestos = colocarLetreros(
            candidatos, marcoAncho: w, marcoAlto: h, reservas: reservas, separacion: 3, margenMarco: 2, tolerancia: 1.0
        )
        for p in puestos {
            guard let i = Int(p.clave), i < zonas.zonas.count else { continue }
            let z = zonas.zonas[i]
            let hechas = variantesDe(i, ctx, escala)
            if p.variante >= hechas.count { continue }
            let v = hechas[p.variante]
            // Se desvanece al acercar (solo las zonas con asientos); las demás se quedan a plena opacidad.
            var capaLetrero: GraphicsContext = ctx
            capaLetrero.opacity = z.seccion.tieneAsientos ? alfaLetrero : 1
            // Píldora oscura detrás del texto: se lee sobre cualquier relleno.
            let caja = CGRect(
                x: p.x - v.medida.ancho / 2, y: p.y - v.medida.alto / 2, width: v.medida.ancho, height: v.medida.alto
            )
            let placa = Path(roundedRect: caja, cornerRadius: min(v.medida.alto / 2, 12))
            capaLetrero.fill(placa, with: .color(Color.black.opacity(0.82)))
            capaLetrero.stroke(placa, with: .color(bordes[i].opacity(z.elegible ? 0.95 : 0.6)), lineWidth: 1)
            var y = caja.minY + 4
            let color = Color(hex: PaletaMapa.tintaClara).opacity(z.elegible ? 1 : 0.85)
            for (k, capa) in v.capas.enumerated() {
                var dibujo = capa
                dibujo.shading = .color(color)
                capaLetrero.draw(dibujo, at: CGPoint(x: p.x, y: y), anchor: .top)
                y += Double(v.tamanos[k].height)
            }
        }
    }

    /// Punto de la pantalla donde se ancla la pastilla de una zona: su centro, o el centro de lo que se ve de ella.
    func anclaDeZona(_ i: Int, cam: Camara, w: Double, h: Double) -> CGPoint {
        let z = zonas.zonas[i]
        let l = z.seccion.limites
        let x0 = max(CamaraMapa.mundoAPantallaX(cam, l.minX, ancho: w), 0)
        let x1 = min(CamaraMapa.mundoAPantallaX(cam, l.maxX, ancho: w), w)
        let y0 = max(CamaraMapa.mundoAPantallaY(cam, l.minY, alto: h), 0)
        let y1 = min(CamaraMapa.mundoAPantallaY(cam, l.maxY, alto: h), h)
        let centro: CGPoint = centroDeZona(i)
        var cx = CamaraMapa.mundoAPantallaX(cam, Double(centro.x), ancho: w)
        var cy = CamaraMapa.mundoAPantallaY(cam, Double(centro.y), alto: h)
        if cx < x0 || cx > x1 || cy < y0 || cy > y1 {
            cx = (x0 + x1) / 2
            cy = (y0 + y1) / 2
        }
        return CGPoint(x: min(max(cx, 0), w), y: min(max(cy, 0), h))
    }
}
