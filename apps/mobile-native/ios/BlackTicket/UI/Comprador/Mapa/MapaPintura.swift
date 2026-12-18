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
}

final class PinturaMapa: @unchecked Sendable {
    let mapa: MapaRecinto
    let zonas: MapaZonas

    private let rutas: [Path]
    private let rellenos: [Color]
    private let bordes: [Color]
    private let colorFondo = Color(hex: PaletaMapa.fondo)
    private let oro = Color(hex: PaletaMapa.elegida)
    private let oroMarca = Color(hex: 0xC4A882)

    // Escenario o cancha
    private let escenario: EscenarioMapa?
    private let rutaEscenario: Path?
    private let sombraEscenario: GraphicsContext.Shading?
    private let cono: Path?
    private let rellenoCono: GraphicsContext.Shading?

    // Texto medido y guardado
    private var escalaDeCache: Double = 0
    private var variantes: [[VarianteMedida]?]
    private var textos: [String: GraphicsContext.ResolvedText] = [:]
    private var etiquetaEscenario: GraphicsContext.ResolvedText?
    private var etiquetaFlecha: GraphicsContext.ResolvedText?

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
        self.variantes = [[VarianteMedida]?](repeating: nil, count: zonas.zonas.count)
        self.escenario = mapa.escenario

        if let e = mapa.escenario {
            let ruta = Path(
                roundedRect: CGRect(x: e.x, y: e.y, width: e.ancho, height: e.fondo),
                cornerRadius: min(e.ancho, e.fondo) * 0.08
            )
            self.rutaEscenario = ruta
            let colores: [Color] = e.tipo == .cancha
                ? [Color(hex: 0x2A5B45), Color(hex: 0x173B2C)]
                : [Color(hex: 0xD8C09A), Color(hex: 0x8C7554)]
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
            if (dx * dx + dy * dy).squareRoot() >= largo * 0.12 && e.tipo != .cancha {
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
        etiquetaFlecha = nil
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
            precioTxt = CompradorLogica.precio(o.allInPrice)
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
        if precioTxt != nil { lista.append(forma(z.nombre, true)) }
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
        let t: Double = mapa.tieneAsientos ? suavizar((pasoPx - ReglasCamara.asientoVisible) / 9) : 0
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

        // Mundo: todo en unidades del mapa, con la cámara aplicada como transformación.
        var mundo = contexto
        mundo.translateBy(x: w / 2 - s * cam.cx, y: h / 2 - s * cam.cy)
        mundo.scaleBy(x: s, y: s)
        pintarMundo(&mundo, s: s, ventana: ventana, t: t, hayElegida: hayElegida, datos: datos)

        // Asientos (en pantalla, para que midan lo mismo con cualquier zoom).
        if mapa.tieneAsientos && pasoPx >= ReglasCamara.asientoVisible {
            pintarAsientos(&contexto, cam: cam, w: w, h: h, pasoPx: pasoPx, ventana: ventana, datos: datos)
        }
        // Los asientos elegidos se ven siempre, aunque el mapa esté alejado.
        pintarElegidos(&contexto, cam: cam, w: w, h: h, pasoPx: pasoPx, datos: datos)

        // Letreros.
        pintarLetreros(&contexto, cam: cam, w: w, h: h, t: t, datos: datos)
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
            let atenuar = (hayElegida && z.elegible) ? 0.8 : 1.0
            let conAsientos = z.seccion.tieneAsientos ? 1 - 0.74 * t : 1.0
            mundo.fill(rutas[i], with: .color(rellenos[i].opacity(atenuar * conAsientos)))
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
                rutas[i], with: .color(bordes[i].opacity(alfa * conAsientos)),
                style: StrokeStyle(lineWidth: 1.1 / s, lineJoin: .round)
            )
        }
        // La zona elegida, encima de todo: relleno entero, halo y contorno dorado.
        if datos.zonaElegida >= 0 && datos.zonaElegida < n {
            let i = datos.zonaElegida
            let z = zonas.zonas[i]
            let baja = z.seccion.tieneAsientos ? 0.72 * t : 0
            mundo.fill(rutas[i], with: .color(rellenos[i].opacity(1 - baja)))
            mundo.stroke(rutas[i], with: .color(oro.opacity(0.22)), style: StrokeStyle(lineWidth: 9 / s, lineJoin: .round))
            mundo.stroke(rutas[i], with: .color(oro), style: StrokeStyle(lineWidth: 2.6 / s, lineJoin: .round))
        }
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

    private func pintarAsientos(_ ctx: inout GraphicsContext, cam: Camara, w: Double, h: Double, pasoPx: Double, ventana: LimitesMapa, datos: DatosDeCuadro) {
        let diametro = max(pasoPx * 0.74, 2.4)
        let margen = diametro
        let estiloPunto = StrokeStyle(lineWidth: CGFloat(diametro), lineCap: .round)
        let ocupado = Color(hex: 0x2E2E2E)
        let apartado = Color(hex: 0xE6C07B, opacidad: 0.5)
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
                if !z.elegible {
                    ocupados.move(to: punto); ocupados.addLine(to: fin); hayOcupados = true
                    continue
                }
                if listos {
                    let codigo: UInt8 = (codigos != nil && k < codigos!.count) ? codigos![k] : 3
                    switch codigo {
                    case 1: libres.move(to: punto); libres.addLine(to: fin); hayLibres = true
                    case 2: apartados.move(to: punto); apartados.addLine(to: fin); hayApartados = true
                    default: ocupados.move(to: punto); ocupados.addLine(to: fin); hayOcupados = true
                    }
                } else {
                    desconocidos.move(to: punto); desconocidos.addLine(to: fin); hayDesconocidos = true
                }
            }
            if hayOcupados { ctx.stroke(ocupados, with: .color(ocupado), style: estiloPunto) }
            if hayApartados { ctx.stroke(apartados, with: .color(apartado), style: estiloPunto) }
            if hayDesconocidos { ctx.stroke(desconocidos, with: .color(bordes[i].opacity(0.45)), style: estiloPunto) }
            if hayLibres { ctx.stroke(libres, with: .color(bordes[i]), style: estiloPunto) }

            if verNumeros && z.elegible {
                numerosDeSeccion(&ctx, i, z, a, cam: cam, w: w, h: h, margen: margen, datos: datos)
            }
            if verFilas {
                for f in a.letrerosDeFila {
                    let px = centroX + s * f.x
                    let py = centroY + s * f.y
                    if px < 0 || px > w || py < 0 || py > h { continue }
                    let capa = guardado(ctx, "f|\(f.etiqueta)") { textoFila(f.etiqueta, datos.escalaLetra) }
                    var dibujo = capa
                    dibujo.shading = .color(Color(hex: 0xB8B0A4))
                    ctx.draw(dibujo, at: CGPoint(x: px, y: py), anchor: .center)
                }
            }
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

    private func pintarElegidos(_ ctx: inout GraphicsContext, cam: Camara, w: Double, h: Double, pasoPx: Double, datos: DatosDeCuadro) {
        if datos.elegidos.isEmpty { return }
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

    /// Letreros de zona y del escenario, más la flecha hacia el escenario cuando se salió del marco.
    private func pintarLetreros(_ ctx: inout GraphicsContext, cam: Camara, w: Double, h: Double, t: Double, datos: DatosDeCuadro) {
        var reservas: [ReservaLetrero] = []
        let escala = datos.escalaLetra

        // Escenario: su nombre va encima del escenario, con una placa oscura para leerse sobre cualquier cosa.
        if let e = escenario {
            let nombre = e.tipo == .cancha ? "CANCHA" : "ESCENARIO"
            let corto = e.tipo == .cancha ? "Cancha" : "Escenario"
            if etiquetaEscenario == nil {
                etiquetaEscenario = ctx.resolve(Text(nombre).font(fuente(12, .bold, escala)).tracking(1.2))
            }
            if etiquetaFlecha == nil {
                etiquetaFlecha = ctx.resolve(textoNombre(corto, escala))
            }
            if let capa = etiquetaEscenario, let flecha = etiquetaFlecha {
                let x0 = CamaraMapa.mundoAPantallaX(cam, e.x, ancho: w)
                let x1 = CamaraMapa.mundoAPantallaX(cam, e.x + e.ancho, ancho: w)
                let y0 = CamaraMapa.mundoAPantallaY(cam, e.y, alto: h)
                let y1 = CamaraMapa.mundoAPantallaY(cam, e.y + e.fondo, alto: h)
                let dentro = x1 >= 0 && x0 <= w && y1 >= 0 && y0 <= h
                if dentro {
                    let tam = medida(capa)
                    let cx = min(max((x0 + x1) / 2, 0), w)
                    let cy = min(max((y0 + y1) / 2, 0), h)
                    let ancho = Double(tam.width) + 12
                    let alto = Double(tam.height) + 6
                    let px = min(max(cx - ancho / 2, 2), max(2, w - ancho - 2))
                    let py = min(max(cy - alto / 2, 2), max(2, h - alto - 2))
                    let placa = Path(roundedRect: CGRect(x: px, y: py, width: ancho, height: alto), cornerRadius: alto / 2)
                    ctx.fill(placa, with: .color(Color.black.opacity(0.72)))
                    ctx.stroke(placa, with: .color(Color(hex: 0xC4A882, opacidad: 0.7)), lineWidth: 1)
                    var dibujo = capa
                    dibujo.shading = .color(Color(hex: 0xF1E2C6))
                    ctx.draw(dibujo, at: CGPoint(x: px + ancho / 2, y: py + alto / 2), anchor: .center)
                    reservas.append(ReservaLetrero(x: px + ancho / 2, y: py + alto / 2, ancho: ancho, alto: alto))
                } else {
                    flechaAlEscenario(&ctx, cam: cam, w: w, h: h, e: e, capa: flecha)
                }
            }
        }

        // Con los asientos al alcance del dedo (mapa acercado) los nombres de zona estorban: los dice la hoja de la zona.
        // Antes de eso, aunque ya se vean los puntos de los asientos, cada zona lleva su letrero en una píldora oscura
        // (capataz r3, MAPA-R3-04: «solo puntos y colores, sin nombres»). Antes se ocultaban en cuanto había asientos.
        let encuadre: Camara = CamaraMapa.encuadre(mapa.limites, ancho: w, alto: h)
        if !LetrerosMapa.visibles(
            conAsientos: mapa.tieneAsientos, pasoPx: mapa.pasoAsiento * cam.escala,
            escala: cam.escala, escalaEncuadre: encuadre.escala
        ) { return }

        var candidatos: [CandidatoLetrero] = []
        candidatos.reserveCapacity(zonas.zonas.count)
        for (i, z) in zonas.zonas.enumerated() {
            let l = z.seccion.limites
            let x0 = CamaraMapa.mundoAPantallaX(cam, l.minX, ancho: w)
            let x1 = CamaraMapa.mundoAPantallaX(cam, l.maxX, ancho: w)
            let y0 = CamaraMapa.mundoAPantallaY(cam, l.minY, alto: h)
            let y1 = CamaraMapa.mundoAPantallaY(cam, l.maxY, alto: h)
            let vx0 = max(x0, 0), vx1 = min(x1, w)
            let vy0 = max(y0, 0), vy1 = min(y1, h)
            if vx1 - vx0 < 14 || vy1 - vy0 < 12 { continue }
            var cx = CamaraMapa.mundoAPantallaX(cam, z.seccion.cx, ancho: w)
            var cy = CamaraMapa.mundoAPantallaY(cam, z.seccion.cy, alto: h)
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
            // Píldora oscura detrás del texto: se lee sobre cualquier relleno y sobre los puntos de asiento.
            let caja = CGRect(
                x: p.x - v.medida.ancho / 2, y: p.y - v.medida.alto / 2, width: v.medida.ancho, height: v.medida.alto
            )
            let placa = Path(roundedRect: caja, cornerRadius: min(v.medida.alto / 2, 12))
            ctx.fill(placa, with: .color(Color.black.opacity(0.82)))
            ctx.stroke(placa, with: .color(bordes[i].opacity(z.elegible ? 0.95 : 0.6)), lineWidth: 1)
            var y = caja.minY + 4
            let color = Color(hex: PaletaMapa.tintaClara).opacity(z.elegible ? 1 : 0.85)
            for (k, capa) in v.capas.enumerated() {
                var dibujo = capa
                dibujo.shading = .color(color)
                ctx.draw(dibujo, at: CGPoint(x: p.x, y: y), anchor: .top)
                y += Double(v.tamanos[k].height)
            }
        }
    }

    /// Una flecha en el borde del marco que apunta al escenario cuando no se ve («Escenario»).
    private func flechaAlEscenario(_ ctx: inout GraphicsContext, cam: Camara, w: Double, h: Double, e: EscenarioMapa, capa: GraphicsContext.ResolvedText) {
        let ex = CamaraMapa.mundoAPantallaX(cam, e.cx, ancho: w)
        let ey = CamaraMapa.mundoAPantallaY(cam, e.cy, alto: h)
        let cx = w / 2
        let cy = h / 2
        let ang = atan2(ey - cy, ex - cx)
        let tam = medida(capa)
        let ancho = Double(tam.width) + 28
        let alto = Double(tam.height) + 10
        // Punto del borde del marco en esa dirección, con el rótulo adentro.
        let mx = w / 2 - ancho / 2 - 6
        let my = h / 2 - alto / 2 - 6
        let dx = cos(ang)
        let dy = sin(ang)
        let kx = abs(dx) < 1e-4 ? Double.greatestFiniteMagnitude : mx / abs(dx)
        let ky = abs(dy) < 1e-4 ? Double.greatestFiniteMagnitude : my / abs(dy)
        let k = min(kx, ky)
        let px = cx + dx * k
        let py = cy + dy * k
        let placa = Path(roundedRect: CGRect(x: px - ancho / 2, y: py - alto / 2, width: ancho, height: alto), cornerRadius: alto / 2)
        ctx.fill(placa, with: .color(Color.black.opacity(0.78)))
        ctx.stroke(placa, with: .color(Color(hex: 0xC4A882, opacidad: 0.8)), lineWidth: 1)
        var dibujo = capa
        dibujo.shading = .color(Color(hex: 0xF1E2C6))
        ctx.draw(dibujo, at: CGPoint(x: px - ancho / 2 + 20, y: py), anchor: .leading)
        // Triángulo que apunta hacia el escenario.
        let tx = px - ancho / 2 + 11
        let r = 5.0
        var punta = Path()
        punta.move(to: CGPoint(x: tx + dx * r, y: py + dy * r))
        punta.addLine(to: CGPoint(x: tx - dy * r * 0.8 - dx * r * 0.5, y: py + dx * r * 0.8 - dy * r * 0.5))
        punta.addLine(to: CGPoint(x: tx + dy * r * 0.8 - dx * r * 0.5, y: py - dx * r * 0.8 - dy * r * 0.5))
        punta.closeSubpath()
        ctx.fill(punta, with: .color(oroMarca))
    }

    /// Punto de la pantalla donde se ancla la pastilla de una zona: su centro, o el centro de lo que se ve de ella.
    func anclaDeZona(_ i: Int, cam: Camara, w: Double, h: Double) -> CGPoint {
        let z = zonas.zonas[i]
        let l = z.seccion.limites
        let x0 = max(CamaraMapa.mundoAPantallaX(cam, l.minX, ancho: w), 0)
        let x1 = min(CamaraMapa.mundoAPantallaX(cam, l.maxX, ancho: w), w)
        let y0 = max(CamaraMapa.mundoAPantallaY(cam, l.minY, alto: h), 0)
        let y1 = min(CamaraMapa.mundoAPantallaY(cam, l.maxY, alto: h), h)
        var cx = CamaraMapa.mundoAPantallaX(cam, z.seccion.cx, ancho: w)
        var cy = CamaraMapa.mundoAPantallaY(cam, z.seccion.cy, alto: h)
        if cx < x0 || cx > x1 || cy < y0 || cy > y1 {
            cx = (x0 + x1) / 2
            cy = (y0 + y1) / 2
        }
        return CGPoint(x: min(max(cx, 0), w), y: min(max(cy, 0), h))
    }
}
