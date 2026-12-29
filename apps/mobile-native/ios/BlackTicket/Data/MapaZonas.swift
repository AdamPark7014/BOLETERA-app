import Foundation

// Zonas del mapa: la sección dibujada unida con su oferta (precio, disponibles), el color por precio, el texto que
// lee VoiceOver y el «¿qué toqué?» con objetivo táctil de 48 pt. Port de Android: `ui/mapa/MapaZonas.kt`.
// La regla de negocio vive en el API: aquí no se calcula ningún precio ni ninguna disponibilidad, solo se enseñan los
// de la oferta. Colores como 0xRRGGBB (UInt32), sin transparencia: la transparencia se aplica al dibujar.

/// Colores de la maqueta del mapa, de la zona más barata (azul) a la más cara (rosa), pensados para fondo negro.
enum PaletaMapa {
    static let niveles: [UInt32] = [
        0x6C8EBF, // azul acero
        0x45B3A6, // turquesa
        0x93C56A, // verde
        0xE8B84D, // ámbar
        0xF08A5D, // coral
        0xE67AA3, // rosa (más claro que el primer intento: con D95F8D ninguna tinta llegaba a 4.5:1)
    ]
    /// Sistema v2 (comprador): una sola rampa dorada, de la zona más barata (marrón oscuro) a la más cara (champaña claro). El color
    /// ya no cambia de tono: la marca es una sola y el precio se lee por la claridad. Es `BtHex.mapaRampa`, la misma que `BtMapa.rampa`.
    static let oro: [UInt32] = BtHex.mapaRampa
    static let fondo: UInt32 = 0x050505
    static let agotada: UInt32 = 0x1C1C1C
    static let agotadaBorde: UInt32 = 0x3A3A3A
    static let sinVenta: UInt32 = 0x161616
    static let tintaClara: UInt32 = 0xF5F2EB
    static let tintaOscura: UInt32 = 0x0B0B0B
    /// El contorno de lo elegido: el dorado claro de la marca.
    static let elegida: UInt32 = 0xF5E6C8
}

/// Un tramo de precio de la leyenda («$450» o «$780 – $1,150») y su color.
struct TramoPrecio {
    let indice: Int
    let desde: Double
    let hasta: Double
    let color: UInt32

    /// Siempre con centavos y el mismo formato que el letrero, la tarjeta, la lista y la barra (`PrecioFicha`).
    var etiqueta: String {
        PrecioFicha.rango(desde: desde, hasta: hasta)
    }
}

struct ZonaMapa {
    let seccion: SeccionMapa
    let oferta: Oferta?
    /// Nombre completo, el de la oferta («Platea 103») o el de la sección si no hay oferta.
    let nombre: String
    /// Lo que distingue la zona dentro de su nivel («103»); igual al nombre si no hay nada más corto.
    let nombreCorto: String
    /// Tramo de precio al que pertenece (−1 si no se vende).
    let tramo: Int
    let agotada: Bool
    let sinVenta: Bool
    let visibilidadLimitada: Bool
    /// Relleno opaco ya mezclado con el fondo: sirve para calcular el contraste del letrero.
    let relleno: UInt32
    let borde: UInt32
    let tinta: UInt32
    /// Área del polígono en unidades del mapa: de dos zonas bajo el dedo gana la más chica.
    let area: Double

    /// Se puede elegir: tiene oferta y le quedan lugares.
    var elegible: Bool { oferta != nil && !agotada }
    var ofertaId: String? { oferta?.id }
}

struct MapaZonas {
    let zonas: [ZonaMapa]
    let tramos: [TramoPrecio]
    let hayAgotadas: Bool
    private let porOferta: [String: Int]

    init(zonas: [ZonaMapa], tramos: [TramoPrecio]) {
        self.zonas = zonas
        self.tramos = tramos
        self.hayAgotadas = zonas.contains { (z: ZonaMapa) -> Bool in z.agotada }
        var indice: [String: Int] = [:]
        for (i, z) in zonas.enumerated() {
            if let id = z.ofertaId { indice[id] = i }
        }
        self.porOferta = indice
    }

    func deOferta(_ ofertaId: String?) -> ZonaMapa? {
        guard let ofertaId, let i = porOferta[ofertaId] else { return nil }
        return zonas[i]
    }

    func indiceDeOferta(_ ofertaId: String?) -> Int? {
        guard let ofertaId else { return nil }
        return porOferta[ofertaId]
    }
}

enum ZonasMapa {

    /// Une cada sección del mapa con su oferta (`slug == zone`) y reparte los colores por precio.
    /// `paleta` es la rampa de colores por precio: el arcoíris de siempre (promotor y pruebas) o `PaletaMapa.oro` (comprador v2).
    static func construir(_ mapa: MapaRecinto, ofertas: [Oferta], paleta: [UInt32] = PaletaMapa.niveles) -> MapaZonas {
        var porZona: [String: Oferta] = [:]
        for o in ofertas {
            guard let zona = o.zone, !MapaJSON.vacio(zona) else { continue }
            // Como `associateBy` de Kotlin: si dos ofertas comparten zona, gana la última.
            porZona[zona] = o
        }
        let unidas: [(SeccionMapa, Oferta?)] = mapa.secciones.map { (s: SeccionMapa) -> (SeccionMapa, Oferta?) in (s, porZona[s.slug]) }
        // Los colores salen de los precios de las zonas que se ven en el mapa y todavía se venden.
        var precios: [Double] = []
        for (_, o) in unidas {
            if let o, !o.agotada { precios.append(o.allInPrice) }
        }
        let tramos = tramosDePrecio(precios, paleta: paleta)

        var zonas: [ZonaMapa] = []
        zonas.reserveCapacity(unidas.count)
        for (sec, oferta) in unidas {
            let agotada = oferta?.agotada ?? false
            let sinVenta = oferta == nil
            let tramo: Int = (oferta == nil || agotada) ? -1 : tramoDe(tramos, precio: oferta?.allInPrice ?? 0)
            let base: UInt32
            if sinVenta {
                base = PaletaMapa.sinVenta
            } else if agotada {
                base = PaletaMapa.agotada
            } else {
                base = mezclar(tramos[tramo].color, fraccion: 0.86, fondo: PaletaMapa.fondo)
            }
            let borde: UInt32 = (sinVenta || agotada) ? PaletaMapa.agotadaBorde : aclarar(tramos[tramo].color, fraccion: 0.28)
            var nombre = sec.nombre
            if let o = oferta, !MapaJSON.vacio(o.name) { nombre = o.name }
            var corto = nombre
            var limitada = false
            if let o = oferta {
                let interpretada = CompradorLogica.interpretarZona(o)
                if !MapaJSON.vacio(interpretada.detalle) { corto = interpretada.detalle }
                limitada = interpretada.visibilidadLimitada
            }
            zonas.append(ZonaMapa(
                seccion: sec,
                oferta: oferta,
                nombre: nombre,
                nombreCorto: corto,
                tramo: tramo,
                agotada: agotada,
                sinVenta: sinVenta,
                visibilidadLimitada: limitada,
                relleno: base,
                borde: borde,
                tinta: tintaSobre(base),
                area: abs(areaConSigno(sec.poligono))
            ))
        }
        return MapaZonas(zonas: zonas, tramos: tramos)
    }

    /// Hasta seis tramos de precio. Con seis precios distintos o menos, cada uno es su tramo; con más, se reparten
    /// parejo (misma cantidad de precios por tramo) del más barato al más caro. Sin zonas a la venta, ningún tramo.
    static func tramosDePrecio(_ precios: [Double], paleta: [UInt32] = PaletaMapa.niveles) -> [TramoPrecio] {
        var vistos = Set<Int>()
        var distintos: [Double] = []
        for p in precios {
            let centavos = Int((p * 100).rounded())
            if vistos.insert(centavos).inserted { distintos.append(Double(centavos) / 100) }
        }
        distintos.sort()
        if distintos.isEmpty { return [] }
        let n = min(distintos.count, paleta.count)
        var tramos: [TramoPrecio] = []
        for i in 0..<n {
            let desde = i * distintos.count / n
            let hasta = (i + 1) * distintos.count / n
            let fin = max(hasta, desde + 1)
            let grupo = Array(distintos[desde..<min(fin, distintos.count)])
            let color: UInt32
            if n == 1 {
                color = paleta[min(3, paleta.count - 1)]
            } else {
                let paso = Double(i * (paleta.count - 1)) / Double(n - 1)
                color = paleta[Int(paso.rounded())]
            }
            tramos.append(TramoPrecio(indice: i, desde: grupo.first ?? 0, hasta: grupo.last ?? 0, color: color))
        }
        return tramos
    }

    /// El tramo de un precio: el que lo contiene o, si no hay, el de `desde` más cercano. −1 si no hay tramos.
    static func tramoDe(_ tramos: [TramoPrecio], precio: Double) -> Int {
        if tramos.isEmpty { return -1 }
        let p = (precio * 100).rounded() / 100
        if let i = tramos.firstIndex(where: { (t: TramoPrecio) -> Bool in p >= t.desde - 0.005 && p <= t.hasta + 0.005 }) {
            return i
        }
        var mejor = 0
        var distancia = Double.greatestFiniteMagnitude
        for (i, t) in tramos.enumerated() {
            let d = abs(t.desde - p)
            if d < distancia { distancia = d; mejor = i }
        }
        return mejor
    }

    // MARK: Color y contraste

    private static func canal(_ c: UInt32, _ desplazamiento: UInt32) -> Double {
        Double((c >> desplazamiento) & 0xFF)
    }

    static func rgb(_ r: Int, _ g: Int, _ b: Int) -> UInt32 {
        (UInt32(r) << 16) | (UInt32(g) << 8) | UInt32(b)
    }

    /// `fraccion` del color `a` sobre `fondo`, opaco.
    static func mezclar(_ a: UInt32, fraccion: Double, fondo: UInt32) -> UInt32 {
        func m(_ d: UInt32) -> Int {
            let v = (canal(a, d) * fraccion + canal(fondo, d) * (1 - fraccion)).rounded()
            return Int(min(max(v, 0), 255))
        }
        return rgb(m(16), m(8), m(0))
    }

    static func aclarar(_ a: UInt32, fraccion: Double) -> UInt32 {
        mezclar(0xFFFFFF, fraccion: fraccion, fondo: a)
    }

    /// Luminancia relativa de WCAG (0 negro, 1 blanco).
    static func luminancia(_ c: UInt32) -> Double {
        func lin(_ d: UInt32) -> Double {
            let v = canal(c, d) / 255
            return v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * lin(16) + 0.7152 * lin(8) + 0.0722 * lin(0)
    }

    /// Razón de contraste de WCAG entre dos colores (1 a 21).
    static func contraste(_ a: UInt32, _ b: UInt32) -> Double {
        let la = luminancia(a)
        let lb = luminancia(b)
        return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
    }

    /// La tinta (clara u oscura) que mejor se lee sobre `fondo`.
    static func tintaSobre(_ fondo: UInt32) -> UInt32 {
        contraste(PaletaMapa.tintaClara, fondo) >= contraste(PaletaMapa.tintaOscura, fondo)
            ? PaletaMapa.tintaClara
            : PaletaMapa.tintaOscura
    }

    // MARK: Texto para VoiceOver

    /// «1,800 pesos», «982.80 pesos»: como se dice en voz alta (miles con coma, punto decimal, sin depender del idioma).
    static func pesosHablados(_ valor: Double) -> String {
        let centavos = Int((valor * 100).rounded())
        let enteros = centavos / 100
        let resto = centavos % 100
        let miles = agruparMiles(enteros)
        if resto == 0 { return "\(miles) pesos" }
        return "\(miles).\(resto < 10 ? "0" : "")\(resto) pesos"
    }

    private static func agruparMiles(_ n: Int) -> String {
        let negativo = n < 0
        let digitos = Array(String(abs(n)))
        var salida = ""
        for (i, d) in digitos.enumerated() {
            if i > 0 && (digitos.count - i) % 3 == 0 { salida.append(",") }
            salida.append(d)
        }
        return negativo ? "-" + salida : salida
    }

    static func textoDisponibles(_ n: Int) -> String { n == 1 ? "1 disponible" : Formato.entero(n) + " disponibles" }

    /// «Zona VIP, 1,800 pesos, 12 disponibles»: lo que dice VoiceOver de cada zona del mapa.
    static func textoAccesibleZona(_ z: ZonaMapa, elegida: Bool = false) -> String {
        let nombre = z.nombre.lowercased().hasPrefix("zona") ? z.nombre : "Zona \(z.nombre)"
        var texto = nombre
        if let o = z.oferta {
            if z.agotada {
                texto += ", agotada"
            } else {
                texto += ", " + pesosHablados(o.allInPrice)
                if let resta = o.remainingQuantity { texto += ", " + textoDisponibles(resta) }
                if z.visibilidadLimitada { texto += ", visibilidad limitada" }
                if elegida { texto += ", elegida" }
            }
        } else {
            texto += ", sin boletos a la venta"
        }
        return texto
    }

    /// Una línea para la pastilla: «$2,457 · 168 disponibles» (el precio ya trae cargos e impuestos).
    static func resumenDePastilla(_ z: ZonaMapa) -> String {
        guard let o = z.oferta else { return "Sin boletos a la venta" }
        if z.agotada { return "Agotada" }
        var partes: [String] = [PrecioFicha.texto(o.allInPrice)]
        if let resta = o.remainingQuantity { partes.append(textoDisponibles(resta)) }
        return partes.joined(separator: " · ")
    }

    // MARK: ¿Qué tocó el dedo?

    static func puntoEnPoligono(_ x: Double, _ y: Double, _ p: [Double]) -> Bool {
        var dentro = false
        let n = p.count / 2
        if n == 0 { return false }
        var j = n - 1
        for i in 0..<n {
            let xi = p[2 * i], yi = p[2 * i + 1]
            let xj = p[2 * j], yj = p[2 * j + 1]
            if (yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi { dentro.toggle() }
            j = i
        }
        return dentro
    }

    /// Distancia del punto al contorno del polígono; 0 si está adentro.
    static func distanciaAPoligono(_ x: Double, _ y: Double, _ p: [Double]) -> Double {
        if puntoEnPoligono(x, y, p) { return 0 }
        var mejor = Double.greatestFiniteMagnitude
        let n = p.count / 2
        if n == 0 { return mejor }
        var j = n - 1
        for i in 0..<n {
            mejor = min(mejor, distanciaASegmento(x, y, p[2 * j], p[2 * j + 1], p[2 * i], p[2 * i + 1]))
            j = i
        }
        return mejor
    }

    private static func distanciaASegmento(_ px: Double, _ py: Double, _ ax: Double, _ ay: Double, _ bx: Double, _ by: Double) -> Double {
        let dx = bx - ax
        let dy = by - ay
        let l2 = dx * dx + dy * dy
        let t: Double = l2 == 0 ? 0 : min(max(((px - ax) * dx + (py - ay) * dy) / l2, 0), 1)
        let ex = px - (ax + t * dx)
        let ey = py - (ay + t * dy)
        return (ex * ex + ey * ey).squareRoot()
    }

    /// La zona que se tocó. Una zona chica no se pierde: responde dentro de un círculo de `radioPx` (24 pt = objetivo
    /// de 48 pt) alrededor del dedo. Gana la que tiene el dedo adentro; si hay varias, la más chica (la más
    /// específica); si ninguna, la más cercana dentro del radio. nil si el dedo cayó en el vacío.
    /// Devuelve el índice dentro de `zonas`.
    static func zonaEnPunto(_ zonas: [ZonaMapa], camara c: Camara, ancho: Double, alto: Double, px: Double, py: Double, radioPx: Double) -> Int? {
        let wx = CamaraMapa.pantallaAMundoX(c, px, ancho: ancho)
        let wy = CamaraMapa.pantallaAMundoY(c, py, alto: alto)
        let radio = radioPx / c.escala
        var mejor: Int? = nil
        var mejorDist = Double.greatestFiniteMagnitude
        for (i, z) in zonas.enumerated() {
            let l = z.seccion.limites
            if wx < l.minX - radio || wx > l.maxX + radio || wy < l.minY - radio || wy > l.maxY + radio { continue }
            let d = distanciaAPoligono(wx, wy, z.seccion.poligono)
            if d > radio { continue }
            let gana: Bool
            if let m = mejor {
                if d == 0 && mejorDist == 0 {
                    gana = z.area < zonas[m].area
                } else {
                    gana = d < mejorDist
                }
            } else {
                gana = true
            }
            if gana { mejor = i; mejorDist = d }
        }
        return mejor
    }

    /// El asiento más cercano al dedo, dentro de `radioPx`. Solo mira las secciones con asientos cuyo rectángulo
    /// (más el radio) contiene el punto, así que no recorre los 17,600 asientos. Devuelve (índice de zona, índice de asiento).
    static func asientoEnPunto(_ zonas: [ZonaMapa], camara c: Camara, ancho: Double, alto: Double, px: Double, py: Double, radioPx: Double) -> (zona: Int, asiento: Int)? {
        let wx = CamaraMapa.pantallaAMundoX(c, px, ancho: ancho)
        let wy = CamaraMapa.pantallaAMundoY(c, py, alto: alto)
        let radio = radioPx / c.escala
        var mejor: (zona: Int, asiento: Int)? = nil
        var mejorD = Double.greatestFiniteMagnitude
        for (zi, z) in zonas.enumerated() {
            guard let a = z.seccion.asientos else { continue }
            let l = z.seccion.limites
            if wx < l.minX - radio || wx > l.maxX + radio || wy < l.minY - radio || wy > l.maxY + radio { continue }
            for i in 0..<a.cantidad {
                let dx = a.xs[i] - wx
                if dx > radio || dx < -radio { continue }
                let dy = a.ys[i] - wy
                if dy > radio || dy < -radio { continue }
                let d = (dx * dx + dy * dy).squareRoot()
                if d <= radio && d < mejorD { mejorD = d; mejor = (zi, i) }
            }
        }
        return mejor
    }

    /// Radio de toque (pt) para un asiento: 24 pt cuando están lejos, 60 % de la separación cuando están juntos.
    static func radioDeToqueAsiento(pasoPx: Double, densidad: Double) -> Double {
        min(24 * densidad, max(pasoPx * 0.6, 10 * densidad))
    }

    /// Dónde está el escenario (o la cancha) respecto a la grada, en palabras: «arriba», «abajo», «a la izquierda»,
    /// «a la derecha» o «en el centro». Lo usa VoiceOver y el texto del mapa; nil si no hay escenario.
    static func ubicacionDelEscenario(_ mapa: MapaRecinto) -> String? {
        guard let e = mapa.escenario else { return nil }
        let conAsientos = mapa.secciones.filter { (s: SeccionMapa) -> Bool in s.tieneAsientos }
        let c = conAsientos.isEmpty ? mapa.secciones : conAsientos
        if c.isEmpty { return nil }
        let cx = c.reduce(0.0) { (acc: Double, s: SeccionMapa) -> Double in acc + s.cx } / Double(c.count)
        let cy = c.reduce(0.0) { (acc: Double, s: SeccionMapa) -> Double in acc + s.cy } / Double(c.count)
        let mayor = max(mapa.limites.ancho, mapa.limites.alto)
        let dx = e.cx - cx
        let dy = e.cy - cy
        if (dx * dx + dy * dy).squareRoot() < mayor * 0.12 { return "en el centro" }
        guard let g = direccionDelEscenario(mapa) else { return nil }
        if g >= 225 && g < 315 { return "arriba" }
        if g >= 45 && g < 135 { return "abajo" }
        if g >= 135 && g < 225 { return "a la izquierda" }
        return "a la derecha"
    }

    /// El texto del mapa para VoiceOver: dónde está el escenario y qué se puede hacer.
    static func textoDelMapa(_ mapa: MapaRecinto) -> String {
        var texto = "Mapa del recinto. "
        if let donde = ubicacionDelEscenario(mapa) {
            let nombre = (mapa.escenario?.tipo ?? .escenario).conArticulo
            texto += "\(nombre.prefix(1).uppercased())\(nombre.dropFirst()) está \(donde). "
        }
        texto += "Cada zona se puede elegir. Hay botones para acercar, alejar y ver todo."
        return texto
    }
}
