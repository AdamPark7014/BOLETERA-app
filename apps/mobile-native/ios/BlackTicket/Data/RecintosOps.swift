import Foundation

// Las ediciones del mapa que la IA propone («quita la última fila de VIP»), aplicadas en el teléfono.
//
// Port de `packages/venue-engine/src/ai-edit.ts` (`applyMapEdits`, `summarizeMapForEdit`) y de `computeMapBounds`
// (`map-utils.ts`). El servidor ya limpió las operaciones (`sanitizeEditOps`): aquí solo se leen con cuidado y se ejecutan sobre
// una COPIA del mapa; nada se guarda hasta que la persona toca «Guardar». Las claves `z1…zN` hablan del mapa que se mandó a la IA.
//
// Lo que NO se porta (y se dice con honestidad en «No se hizo»): `accessible` (necesita el módulo de accesibilidad de la web) y
// `rebuild` (rehacer todo con otra plantilla: para eso está «Crear mapa» → Plantilla).

enum LadoFila: String {
    case frente = "front"
    case fondo = "back"
}

enum LadoMover: String {
    case haciaEscenario = "to_stage"
    case alejarDelEscenario = "from_stage"
    case izquierda = "left"
    case derecha = "right"
}

enum LadoZona: String {
    case frente = "front"
    case fondo = "back"
    case izquierda = "left"
    case derecha = "right"
}

enum OpMapa {
    case renombrar(zona: String, nombre: String)
    case quitar(zona: String)
    case capacidad(zona: String, cantidad: Int)
    case agregarFilas(zona: String, cantidad: Int, lado: LadoFila)
    case quitarFilas(zona: String, cantidad: Int, lado: LadoFila)
    case mover(zona: String, lado: LadoMover, metros: Double)
    case convertir(zona: String, sentada: Bool, cantidad: Int?)
    case unir(zonas: [String], nombre: String)
    case color(zona: String, color: String)
    case agregarZona(nombre: String, sentada: Bool, cantidad: Int, cerca: String?, lado: LadoZona, color: String?)
    /// Plazas de silla de ruedas: no se hace en el teléfono.
    case accesible
    /// Rehacer todo el mapa con otra plantilla: no se hace aquí.
    case reconstruir

    /// La zona sobre la que trabaja la operación (si trabaja sobre una sola).
    var zonaRef: String? {
        switch self {
        case .renombrar(let z, _), .quitar(let z), .capacidad(let z, _), .agregarFilas(let z, _, _), .quitarFilas(let z, _, _),
             .mover(let z, _, _), .convertir(let z, _, _), .color(let z, _):
            return z
        case .unir, .agregarZona, .accesible, .reconstruir:
            return nil
        }
    }

    /// Lee una operación del JSON de `ai-edit`. `nil` si no se entiende (se descarta, nunca se adivina).
    static func desde(json o: [String: Any]) -> OpMapa? {
        let op = MapaJSON.texto(o["op"])
        let zona = MapaJSON.texto(o["zone"])
        let nombre = MapaJSON.texto(o["name"]).trimmingCharacters(in: .whitespacesAndNewlines)
        let cantidad = MapaJSON.entero(o["count"])
        let lado = MapaJSON.texto(o["side"])
        switch op {
        case "rename":
            if zona.isEmpty || nombre.isEmpty { return nil }
            return .renombrar(zona: zona, nombre: nombre)
        case "remove":
            if zona.isEmpty { return nil }
            return .quitar(zona: zona)
        case "set_capacity":
            guard !zona.isEmpty, let c = cantidad, c > 0 else { return nil }
            return .capacidad(zona: zona, cantidad: c)
        case "add_rows", "remove_rows":
            guard !zona.isEmpty, let c = cantidad, c > 0 else { return nil }
            let l: LadoFila = lado == "front" ? .frente : .fondo
            return op == "add_rows" ? .agregarFilas(zona: zona, cantidad: c, lado: l) : .quitarFilas(zona: zona, cantidad: c, lado: l)
        case "move":
            guard !zona.isEmpty, let l = LadoMover(rawValue: lado), let m = MapaJSON.numero(o["meters"]), m > 0 else { return nil }
            return .mover(zona: zona, lado: l, metros: m)
        case "convert":
            guard !zona.isEmpty, o["seated"] != nil else { return nil }
            return .convertir(zona: zona, sentada: MapaJSON.booleano(o["seated"]), cantidad: cantidad)
        case "merge":
            let zonas = ((o["zones"] as? [Any]) ?? []).map { (v: Any) -> String in MapaJSON.texto(v) }.filter { (t: String) -> Bool in !t.isEmpty }
            if zonas.count < 2 || nombre.isEmpty { return nil }
            return .unir(zonas: zonas, nombre: nombre)
        case "recolor":
            let color = MapaJSON.texto(o["color"])
            if zona.isEmpty || !MotorMapa.esColorHex(color) { return nil }
            return .color(zona: zona, color: color)
        case "add_zone":
            guard !nombre.isEmpty, let c = cantidad, c > 0, o["seated"] != nil else { return nil }
            var cerca: String? = nil
            if !MapaJSON.texto(o["near"]).isEmpty {
                cerca = MapaJSON.texto(o["near"])
            } else if !zona.isEmpty {
                cerca = zona
            }
            let colorTexto = MapaJSON.texto(o["color"])
            return .agregarZona(
                nombre: nombre, sentada: MapaJSON.booleano(o["seated"]), cantidad: c, cerca: cerca,
                lado: LadoZona(rawValue: lado) ?? .fondo, color: MotorMapa.esColorHex(colorTexto) ? colorTexto : nil)
        case "accessible":
            return .accesible
        case "rebuild":
            return .reconstruir
        default:
            return nil
        }
    }

    static func lista(_ crudo: Any?) -> [OpMapa] {
        guard let arreglo = crudo as? [Any] else { return [] }
        return arreglo.prefix(40).compactMap { (v: Any) -> OpMapa? in
            guard let o = v as? [String: Any] else { return nil }
            return OpMapa.desde(json: o)
        }
    }
}

struct ResultadoEdicion {
    var doc: MapaDoc
    var hechas: [String]
    var omitidas: [String]

    var huboCambio: Bool { !hechas.isEmpty }
}

struct PuntoMapa: Hashable {
    var x: Double
    var y: Double
}

struct CajaMapa {
    var minX: Double
    var minY: Double
    var maxX: Double
    var maxY: Double
}

struct LimitesDoc {
    var minX: Double
    var minY: Double
    var maxX: Double
    var maxY: Double
    var ancho: Double
    var alto: Double
}

struct FilaDoc {
    var etiqueta: String
    var asientos: [AsientoDoc]
    var centro: PuntoMapa
}

/// Las siguientes etiquetas de fila libres, con el estilo de la zona (números o letras).
final class GeneradorFilas {
    private var usadas: Set<String>
    private let numerico: Bool
    private var i: Int

    init(_ asientos: [AsientoDoc]) {
        let usadas = Set(asientos.map { (a: AsientoDoc) -> String in a.filaOA })
        let soloNumeros: Bool = !usadas.isEmpty && usadas.allSatisfy { (s: String) -> Bool in
            !s.isEmpty && s.unicodeScalars.allSatisfy { (c: Unicode.Scalar) -> Bool in c.value >= 48 && c.value <= 57 }
        }
        self.usadas = usadas
        self.numerico = soloNumeros
        self.i = soloNumeros ? (usadas.compactMap { (s: String) -> Int? in Int(s) }.max() ?? 0) : 0
    }

    func siguiente() -> String {
        while true {
            let etiqueta: String
            if numerico {
                i += 1
                etiqueta = String(i)
            } else {
                etiqueta = MotorMapa.letras(i)
                i += 1
            }
            if usadas.contains(etiqueta) { continue }
            usadas.insert(etiqueta)
            return etiqueta
        }
    }
}

final class GeneradorIds {
    private let prefijo: String
    private var cuenta = 0

    init(prefijo: String) {
        self.prefijo = prefijo
    }

    func siguiente() -> String {
        cuenta += 1
        return "\(prefijo)-\(cuenta)"
    }
}

enum MotorMapa {
    static let escalaPorOmision: Double = 40
    static let pasoButacaM: Double = 0.55
    static let pasoFilaM: Double = 0.9
    static let maxLugares: Int = 120_000
    static let colores: [String] = ["#d4af37", "#5b8def", "#e0627a", "#3fb58f", "#a678f0", "#f08c3c", "#8fa3b8"]

    // MARK: Utilidades

    static func esColorHex(_ t: String) -> Bool {
        guard t.count == 7, t.hasPrefix("#") else { return false }
        return t.dropFirst().allSatisfy { (c: Character) -> Bool in c.isHexDigit }
    }

    /// «8,000»: miles con coma, como en la web (`toLocaleString('es-MX')`).
    static func numero(_ n: Int) -> String {
        let f = NumberFormatter()
        f.locale = Locale(identifier: "es_MX")
        f.numberStyle = .decimal
        f.usesGroupingSeparator = true
        return f.string(from: NSNumber(value: n)) ?? String(n)
    }

    /// «Platea Alta» → «platea-alta». Sin acentos; si queda vacío, «zona».
    static func slugify(_ texto: String) -> String {
        var salida = ""
        var separador = false
        for escalar in texto.decomposedStringWithCanonicalMapping.unicodeScalars {
            if escalar.value >= 0x0300 && escalar.value <= 0x036F { continue }
            let minuscula = String(escalar).lowercased()
            if let c = minuscula.unicodeScalars.first, minuscula.unicodeScalars.count == 1,
               (c.value >= 97 && c.value <= 122) || (c.value >= 48 && c.value <= 57) {
                if separador && !salida.isEmpty { salida.append("-") }
                separador = false
                salida.unicodeScalars.append(c)
            } else {
                separador = true
            }
        }
        return salida.isEmpty ? "zona" : salida
    }

    /// 0 → «A», 25 → «Z», 26 → «AA».
    static func letras(_ indice: Int) -> String {
        var salida = ""
        var i = indice + 1
        while i > 0 {
            let resto = (i - 1) % 26
            salida = String(Character(Unicode.Scalar(UInt8(65 + resto)))) + salida
            i = (i - 1) / 26
        }
        return salida
    }

    static func punto(_ a: AsientoDoc) -> PuntoMapa { PuntoMapa(x: a.x, y: a.y) }

    static func centroide(_ pts: [PuntoMapa]) -> PuntoMapa {
        if pts.isEmpty { return PuntoMapa(x: 0, y: 0) }
        var x = 0.0
        var y = 0.0
        for p in pts {
            x += p.x
            y += p.y
        }
        return PuntoMapa(x: x / Double(pts.count), y: y / Double(pts.count))
    }

    /// Los puntos que dibujan la zona: sus butacas, o su contorno si es de pie.
    static func puntosDe(_ z: SeccionDoc) -> [PuntoMapa] {
        if !z.asientos.isEmpty { return z.asientos.map { (a: AsientoDoc) -> PuntoMapa in punto(a) } }
        return (z.forma ?? []).filter { (p: [Double]) -> Bool in p.count >= 2 }.map { (p: [Double]) -> PuntoMapa in PuntoMapa(x: p[0], y: p[1]) }
    }

    static func caja(_ pts: [PuntoMapa]) -> CajaMapa {
        var b = CajaMapa(minX: .infinity, minY: .infinity, maxX: -.infinity, maxY: -.infinity)
        for p in pts {
            b.minX = min(b.minX, p.x)
            b.minY = min(b.minY, p.y)
            b.maxX = max(b.maxX, p.x)
            b.maxY = max(b.maxY, p.y)
        }
        return b
    }

    static func rectangulo(_ b: CajaMapa) -> [[Double]] {
        [[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]]
    }

    static func traslapan(_ a: CajaMapa, _ b: CajaMapa) -> Bool {
        a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY
    }

    // MARK: Orillas del mapa (`computeMapBounds`)

    static func limites(_ doc: MapaDoc, relleno: Double = 24) -> LimitesDoc {
        var hayAlgo = false
        var minX = Double.infinity
        var minY = Double.infinity
        var maxX = -Double.infinity
        var maxY = -Double.infinity
        for s in doc.secciones {
            for a in s.asientos {
                hayAlgo = true
                minX = min(minX, a.x); minY = min(minY, a.y)
                maxX = max(maxX, a.x); maxY = max(maxY, a.y)
            }
            for p in s.forma ?? [] where p.count >= 2 {
                hayAlgo = true
                minX = min(minX, p[0]); minY = min(minY, p[1])
                maxX = max(maxX, p[0]); maxY = max(maxY, p[1])
            }
        }
        for p in doc.puntosExtra {
            hayAlgo = true
            minX = min(minX, p[0]); minY = min(minY, p[1])
            maxX = max(maxX, p[0]); maxY = max(maxY, p[1])
        }
        if !hayAlgo {
            return LimitesDoc(minX: 0, minY: 0, maxX: 400, maxY: 300, ancho: 400, alto: 300)
        }
        if let e = doc.escenario {
            minX = min(minX, e.x); minY = min(minY, e.y)
            maxX = max(maxX, e.x + e.ancho); maxY = max(maxY, e.y + (e.fondo ?? 40))
        }
        minX -= relleno; minY -= relleno
        maxX += relleno; maxY += relleno
        return LimitesDoc(
            minX: minX, minY: minY, maxX: maxX, maxY: maxY,
            ancho: max(maxX - minX, 80), alto: max(maxY - minY, 80))
    }

    // MARK: Dirección respecto al escenario

    static func centroEscenario(_ doc: MapaDoc) -> PuntoMapa {
        if let e = doc.escenario { return PuntoMapa(x: e.x + e.ancho / 2, y: e.y + (e.fondo ?? 20) / 2) }
        let b = limites(doc, relleno: 0)
        return PuntoMapa(x: (b.minX + b.maxX) / 2, y: b.minY)
    }

    /// La dirección que se aleja del escenario, alineada a un eje del plano.
    static func alejarDe(_ escenario: PuntoMapa, _ en: PuntoMapa) -> PuntoMapa {
        let dx = en.x - escenario.x
        let dy = en.y - escenario.y
        if abs(dx) > abs(dy) { return PuntoMapa(x: dx > 0 ? 1 : -1, y: 0) }
        return PuntoMapa(x: 0, y: dy == 0 ? 1 : (dy > 0 ? 1 : -1))
    }

    /// La derecha del público cuando mira al escenario (y crece hacia abajo en el plano).
    static func derechaDe(_ alejar: PuntoMapa) -> PuntoMapa {
        PuntoMapa(x: alejar.y + 0, y: 0 - alejar.x)
    }

    static func distancia(_ a: PuntoMapa, _ b: PuntoMapa) -> Double { hypot(a.x - b.x, a.y - b.y) }

    /// Las filas de una zona, de la más cercana al escenario a la más lejana.
    static func filasDe(_ z: SeccionDoc, _ escenario: PuntoMapa) -> [FilaDoc] {
        var orden: [String] = []
        var porEtiqueta: [String: [AsientoDoc]] = [:]
        for a in z.asientos {
            let e = a.filaOA
            if porEtiqueta[e] == nil {
                orden.append(e)
                porEtiqueta[e] = [a]
            } else {
                porEtiqueta[e]?.append(a)
            }
        }
        var filas: [FilaDoc] = []
        for e in orden {
            let asientos: [AsientoDoc] = porEtiqueta[e] ?? []
            let centro = centroide(asientos.map { (a: AsientoDoc) -> PuntoMapa in punto(a) })
            filas.append(FilaDoc(etiqueta: e, asientos: asientos, centro: centro))
        }
        let numeradas = Array(filas.enumerated())
        let ordenadas = numeradas.sorted { (a: (offset: Int, element: FilaDoc), b: (offset: Int, element: FilaDoc)) -> Bool in
            let da = distancia(a.element.centro, escenario)
            let db = distancia(b.element.centro, escenario)
            if da != db { return da < db }
            return a.offset < b.offset
        }
        return ordenadas.map { (p: (offset: Int, element: FilaDoc)) -> FilaDoc in p.element }
    }

    // MARK: Mover y crecer

    static func desplazar(_ a: AsientoDoc, dx: Double, dy: Double, dz: Double = 0) -> AsientoDoc {
        var n = a
        n.x += dx
        n.y += dy
        if let e = a.elevacion { n.elevacion = e + dz }
        if let p = a.posicion { n.posicion = Vec3D(x: p.x + dx, y: p.y + dz, z: p.z + dy) }
        if let c = a.coord3d { n.coord3d = Vec3D(x: c.x + dx, y: c.y + dz, z: c.z + dy) }
        return n
    }

    static func desplazarZona(_ z: SeccionDoc, dx: Double, dy: Double) -> SeccionDoc {
        var n = z
        n.soltarBloques()
        n.asientos = z.asientos.map { (a: AsientoDoc) -> AsientoDoc in desplazar(a, dx: dx, dy: dy) }
        if let forma = z.forma {
            n.forma = forma.map { (p: [Double]) -> [Double] in p.count >= 2 ? [p[0] + dx, p[1] + dy] : p }
        }
        return n
    }

    /// `cantidad` filas nuevas, copiando la forma de la fila de la orilla (las curvas siguen curvas).
    static func filasCrecidas(
        _ z: SeccionDoc, cantidad: Int, lado: LadoFila, escenario: PuntoMapa, escala: Double, ids: GeneradorIds
    ) -> [AsientoDoc] {
        let filas = filasDe(z, escenario)
        guard let primera = filas.first, let ultima = filas.last, cantidad >= 1 else { return [] }
        let orilla: FilaDoc = lado == .fondo ? ultima : primera
        var interior: FilaDoc? = nil
        if filas.count >= 2 { interior = lado == .fondo ? filas[filas.count - 2] : filas[1] }
        let alejar = alejarDe(escenario, orilla.centro)
        let signo: Double = lado == .fondo ? 1 : -1
        let paso = pasoFilaM * escala * signo
        var salto = PuntoMapa(x: alejar.x * paso, y: alejar.y * paso)
        var subida = 0.0
        if let interior {
            let entre = PuntoMapa(x: orilla.centro.x - interior.centro.x, y: orilla.centro.y - interior.centro.y)
            let tam = hypot(entre.x, entre.y)
            // Un pasillo ancho o dos bloques con la misma letra dan pasos absurdos: ahí manda el paso normal.
            if tam > 0.5 * escala && tam < 2 * escala {
                salto = entre
                subida = (orilla.asientos.first?.elevacion ?? 0) - (interior.asientos.first?.elevacion ?? 0)
            }
        }
        let siguiente = GeneradorFilas(z.asientos)
        var salida: [AsientoDoc] = []
        for i in 1...cantidad {
            let fila = siguiente.siguiente()
            for (j, a) in orilla.asientos.enumerated() {
                let numero: String = a.etiqueta.contains("-") ? (a.etiqueta.components(separatedBy: "-").last ?? "") : String(j + 1)
                var n = desplazar(a, dx: salto.x * Double(i), dy: salto.y * Double(i), dz: subida * Double(i))
                n.id = ids.siguiente()
                n.fila = fila
                n.etiqueta = "\(fila)-\(numero)"
                salida.append(n)
            }
        }
        return salida
    }

    static func redimensionar(
        _ z: SeccionDoc, cantidad: Int, escenario: PuntoMapa, escala: Double, ids: GeneradorIds
    ) -> SeccionDoc {
        var nueva = z
        if z.asientos.isEmpty {
            nueva.capacidad = cantidad
            return nueva
        }
        let filas = filasDe(z, escenario)
        if cantidad <= z.asientos.count {
            var quedan = Set<String>()
            var tomados = 0
            for f in filas {
                for a in f.asientos {
                    if tomados >= cantidad { break }
                    quedan.insert(a.id)
                    tomados += 1
                }
            }
            nueva.soltarBloques()
            nueva.asientos = z.asientos.filter { (a: AsientoDoc) -> Bool in quedan.contains(a.id) }
            return nueva
        }
        let faltan = cantidad - z.asientos.count
        let porFila = max(1, filas.last?.asientos.count ?? 1)
        let filasNecesarias = Int((Double(faltan) / Double(porFila)).rounded(.up))
        let crecidas = filasCrecidas(z, cantidad: filasNecesarias, lado: .fondo, escenario: escenario, escala: escala, ids: ids)
        nueva.soltarBloques()
        nueva.asientos = z.asientos + Array(crecidas.prefix(faltan))
        return nueva
    }

    /// Retícula de butacas centrada en `centro`, con la fila A del lado del escenario.
    static func rejilla(
        centro: PuntoMapa, alejar: PuntoMapa, columnas: Int, cantidad: Int, escala: Double, elevacion: Double, ids: GeneradorIds
    ) -> [AsientoDoc] {
        let columnas = max(1, columnas)
        let derecha = derechaDe(alejar)
        let pasoB = pasoButacaM * escala
        let pasoF = pasoFilaM * escala
        let ancho = Double(columnas - 1) * pasoB
        let filasTotal = (cantidad + columnas - 1) / columnas
        let fondo = Double(max(filasTotal - 1, 0)) * pasoF
        var salida: [AsientoDoc] = []
        salida.reserveCapacity(max(cantidad, 0))
        var i = 0
        while i < cantidad {
            let r = i / columnas
            let a = Double(i % columnas) * pasoB - ancho / 2
            let atras = Double(r) * pasoF - fondo / 2
            let x = centro.x + derecha.x * a + alejar.x * atras
            let y = centro.y + derecha.y * a + alejar.y * atras
            let fila = letras(r)
            salida.append(AsientoDoc(
                id: ids.siguiente(), etiqueta: "\(fila)-\(i % columnas + 1)", fila: fila, x: x, y: y,
                elevacion: elevacion, posicion: Vec3D(x: x, y: elevacion, z: y), coord3d: nil, resto: [:]))
            i += 1
        }
        return salida
    }

    // MARK: Choques

    private struct Celda: Hashable {
        let i: Int
        let j: Int
    }

    /// ¿Alguna butaca queda encima de otra zona? Las de pie se comparan por su caja.
    static func colisiona(_ a: SeccionDoc, _ b: SeccionDoc, escala: Double) -> Bool {
        let pa = puntosDe(a)
        let pb = puntosDe(b)
        if pa.isEmpty || pb.isEmpty { return false }
        let ba = caja(pa)
        let bb = caja(pb)
        let alcance = 0.4 * escala
        let bbCrecida = CajaMapa(minX: bb.minX - alcance, minY: bb.minY - alcance, maxX: bb.maxX + alcance, maxY: bb.maxY + alcance)
        if !traslapan(ba, bbCrecida) { return false }
        func dentro(_ p: PuntoMapa, _ r: CajaMapa) -> Bool { p.x > r.minX && p.x < r.maxX && p.y > r.minY && p.y < r.maxY }
        if a.asientos.isEmpty && b.asientos.isEmpty { return traslapan(ba, bb) }
        if a.asientos.isEmpty { return pb.contains { (p: PuntoMapa) -> Bool in dentro(p, ba) } }
        if b.asientos.isEmpty { return pa.contains { (p: PuntoMapa) -> Bool in dentro(p, bb) } }
        func celda(_ v: Double) -> Int { v.isFinite && alcance > 0 ? Int((v / alcance).rounded(.down)) : 0 }
        var celdas: [Celda: [PuntoMapa]] = [:]
        for p in pb { celdas[Celda(i: celda(p.x), j: celda(p.y)), default: []].append(p) }
        for p in pa {
            let ci = celda(p.x)
            let cj = celda(p.y)
            for di in -1...1 {
                for dj in -1...1 {
                    guard let cerca = celdas[Celda(i: ci + di, j: cj + dj)] else { continue }
                    for q in cerca where hypot(q.x - p.x, q.y - p.y) < alcance { return true }
                }
            }
        }
        return false
    }

    /// Los pares de zonas que se encinan, con la frase que se le enseña a la persona.
    static func choques(_ doc: MapaDoc, escala: Double) -> [(clave: String, texto: String)] {
        var salida: [(clave: String, texto: String)] = []
        let z = doc.secciones
        if z.count < 2 { return salida }
        for i in 0..<(z.count - 1) {
            for j in (i + 1)..<z.count where colisiona(z[i], z[j], escala: escala) {
                salida.append((clave: "\(z[i].id)|\(z[j].id)", texto: "«\(z[i].nombre)» y «\(z[j].nombre)»"))
            }
        }
        return salida
    }

    // MARK: Zona nueva

    static func construirZona(
        _ doc: MapaDoc, nombre: String, sentada: Bool, cantidad: Int, cerca: SeccionDoc?, lado: LadoZona, color: String?,
        ids: GeneradorIds
    ) -> SeccionDoc {
        let escala = doc.escala
        let escenario = centroEscenario(doc)
        let ptsCerca: [PuntoMapa] = cerca.map { (z: SeccionDoc) -> [PuntoMapa] in puntosDe(z) } ?? []
        let ref: CajaMapa
        if !ptsCerca.isEmpty {
            ref = caja(ptsCerca)
        } else {
            let l = limites(doc, relleno: 0)
            ref = CajaMapa(minX: l.minX, minY: l.minY, maxX: l.maxX, maxY: l.maxY)
        }
        let centro = PuntoMapa(x: (ref.minX + ref.maxX) / 2, y: (ref.minY + ref.maxY) / 2)
        let alejar = alejarDe(escenario, centro)
        let derecha = derechaDe(alejar)
        let dir: PuntoMapa
        switch lado {
        case .fondo: dir = alejar
        case .frente: dir = PuntoMapa(x: -alejar.x, y: -alejar.y)
        case .derecha: dir = derecha
        case .izquierda: dir = PuntoMapa(x: -derecha.x, y: -derecha.y)
        }
        let atravesadoX = derecha.x != 0
        let tramo = atravesadoX ? ref.maxX - ref.minX : ref.maxY - ref.minY
        let natural = max(1, Int(sqrt(Double(cantidad) * 1.8).rounded(.up)))
        let lateral = lado == .izquierda || lado == .derecha
        let cabe = lateral ? natural : max(8, Int((tramo / (pasoButacaM * escala)).rounded(.down)) + 1)
        let columnas = min(cantidad, cabe, natural * 2, 60)
        // De pie: dos personas por metro cuadrado, en un rectángulo más ancho que hondo.
        let area = (Double(cantidad) / 2) * escala * escala
        let ancho: Double = sentada ? Double(columnas - 1) * pasoButacaM * escala : sqrt(area * 1.8)
        let hondo: Double = sentada
            ? Double(max((cantidad + columnas - 1) / columnas - 1, 0)) * pasoFilaM * escala
            : area / ancho
        let mitad: PuntoMapa = atravesadoX ? PuntoMapa(x: ancho / 2, y: hondo / 2) : PuntoMapa(x: hondo / 2, y: ancho / 2)

        let hueco = 1.4 * escala
        var en = PuntoMapa(
            x: centro.x + dir.x * ((ref.maxX - ref.minX) / 2 + mitad.x + hueco),
            y: centro.y + dir.y * ((ref.maxY - ref.minY) / 2 + mitad.y + hueco))
        var ocupado: [CajaMapa] = []
        for s in doc.secciones {
            let pts = puntosDe(s)
            if !pts.isEmpty { ocupado.append(caja(pts)) }
        }
        if let e = doc.escenario {
            ocupado.append(CajaMapa(minX: e.x, minY: e.y, maxX: e.x + e.ancho, maxY: e.y + (e.fondo ?? 20)))
        }
        func alrededor(_ p: PuntoMapa, _ margen: Double) -> CajaMapa {
            CajaMapa(minX: p.x - mitad.x - margen, minY: p.y - mitad.y - margen, maxX: p.x + mitad.x + margen, maxY: p.y + mitad.y + margen)
        }
        // Hacia el escenario no siempre cabe: si choca, se busca lugar hacia atrás.
        let empuje: PuntoMapa = lado == .frente ? alejar : dir
        for _ in 0..<1000 {
            let propio = alrededor(en, 0.5 * escala)
            if !ocupado.contains(where: { (r: CajaMapa) -> Bool in traslapan(propio, r) }) { break }
            en = PuntoMapa(x: en.x + empuje.x * escala, y: en.y + empuje.y * escala)
        }

        var elevacion = 0.0
        if let c = cerca, !c.asientos.isEmpty {
            elevacion = c.asientos.reduce(0.0) { (suma: Double, a: AsientoDoc) -> Double in suma + (a.elevacion ?? 0) } / Double(c.asientos.count)
        }
        let usados = Set(doc.secciones.map { (s: SeccionDoc) -> String in s.color })
        let colorFinal: String = color ?? colores.first(where: { (c: String) -> Bool in !usados.contains(c) }) ?? colores[0]
        let id = ids.siguiente()
        var zona = SeccionDoc(
            id: id, nombre: nombre, slug: slugify(nombre), color: colorFinal,
            nivelId: cerca?.nivelId ?? doc.primerNivel)
        if sentada {
            zona.asientos = rejilla(centro: en, alejar: alejar, columnas: columnas, cantidad: cantidad, escala: escala, elevacion: elevacion, ids: ids)
        } else {
            zona.capacidad = cantidad
            zona.forma = rectangulo(alrededor(en, 0))
        }
        return zona
    }

    // MARK: Hacer lugar

    /// Cambia una zona que creció y recorre hacia atrás las que estorban, en cadena y todas lo mismo, para que el plano
    /// conserve sus separaciones. Las que ya estaban encimadas antes no se tocan.
    static func ponerConLugar(
        _ doc: MapaDoc, crecida: SeccionDoc, lado: LadoFila, escenario: PuntoMapa, escala: Double
    ) -> (doc: MapaDoc, movidas: [String]) {
        guard let antes = doc.seccion(id: crecida.id) else { return (doc, []) }
        let viejas = Set(antes.asientos.map { (a: AsientoDoc) -> String in a.id })
        let agregadas = crecida.asientos.filter { (a: AsientoDoc) -> Bool in !viejas.contains(a.id) }
        let alejar = alejarDe(escenario, centroide(antes.asientos.map { (a: AsientoDoc) -> PuntoMapa in punto(a) }))
        func a_lo_largo(_ p: PuntoMapa) -> Double { p.x * alejar.x + p.y * alejar.y }
        func alcance(_ pts: [PuntoMapa], maximo: Bool) -> Double {
            var mejor: Double = maximo ? -.infinity : .infinity
            for p in pts { mejor = maximo ? max(mejor, a_lo_largo(p)) : min(mejor, a_lo_largo(p)) }
            return mejor
        }
        let ptsAntes = antes.asientos.map { (a: AsientoDoc) -> PuntoMapa in punto(a) }
        let ptsNuevos = agregadas.map { (a: AsientoDoc) -> PuntoMapa in punto(a) }
        let paso: Double = lado == .fondo
            ? alcance(ptsNuevos, maximo: true) - alcance(ptsAntes, maximo: true)
            : alcance(ptsAntes, maximo: false) - alcance(ptsNuevos, maximo: false)
        let dx = alejar.x * paso
        let dy = alejar.y * paso
        let otras = doc.secciones.filter { (z: SeccionDoc) -> Bool in z.id != crecida.id }
        let cajaEscenario = doc.escenario
        func choca(_ z: SeccionDoc, _ lista: [SeccionDoc]) -> [SeccionDoc] {
            lista.filter { (o: SeccionDoc) -> Bool in colisiona(z, o, escala: escala) && !colisiona(antes, o, escala: escala) }
        }
        var extra = crecida
        extra.asientos = agregadas
        var enEscenario = false
        if let e = cajaEscenario {
            enEscenario = agregadas.contains { (p: AsientoDoc) -> Bool in
                p.x > e.x && p.x < e.x + e.ancho && p.y > e.y && p.y < e.y + (e.fondo ?? 20)
            }
        }
        var colocadas: [String: SeccionDoc] = [:]
        var ordenColocadas: [String] = []
        var inicio = extra
        // Hacia el escenario no se empuja a nadie: si no hay hueco, la zona entera se recorre hacia atrás.
        if lado == .frente && paso > 0 && (enEscenario || !choca(extra, otras).isEmpty) {
            inicio = desplazarZona(crecida, dx: dx, dy: dy)
            colocadas[crecida.id] = inicio
            ordenColocadas.append(crecida.id)
        } else {
            colocadas[crecida.id] = crecida
            ordenColocadas.append(crecida.id)
        }
        var cola: [SeccionDoc] = paso > 0 ? [inicio] : []
        while !cola.isEmpty {
            let actual = cola.removeFirst()
            for otra in otras {
                if otra.bloqueada || colocadas[otra.id] != nil { continue }
                if !colisiona(actual, otra, escala: escala) || colisiona(antes, otra, escala: escala) { continue }
                guard let original = doc.seccion(id: actual.id) else { continue }
                if colisiona(original, otra, escala: escala) { continue }
                let corrida = desplazarZona(otra, dx: dx, dy: dy)
                colocadas[otra.id] = corrida
                ordenColocadas.append(otra.id)
                cola.append(corrida)
            }
        }
        let movidas: [String] = ordenColocadas.filter { (id: String) -> Bool in id != crecida.id }.compactMap { (id: String) -> String? in
            colocadas[id]?.nombre
        }
        var nuevo = doc
        nuevo.secciones = doc.secciones.map { (z: SeccionDoc) -> SeccionDoc in colocadas[z.id] ?? z }
        return (nuevo, movidas)
    }

    // MARK: Convertir y unir

    static func convertirZona(
        _ z: SeccionDoc, sentada: Bool, cantidad: Int, escenario: PuntoMapa, escala: Double, ids: GeneradorIds
    ) -> SeccionDoc {
        let b = caja(puntosDe(z))
        var n = z
        if !sentada {
            let relleno = 0.3 * escala
            n.asientos = []
            n.soltarBloques()
            n.capacidad = cantidad
            n.forma = rectangulo(CajaMapa(minX: b.minX - relleno, minY: b.minY - relleno, maxX: b.maxX + relleno, maxY: b.maxY + relleno))
            return n
        }
        let centro = PuntoMapa(x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2)
        let alejar = alejarDe(escenario, centro)
        let atravesadoX = alejar.y != 0
        let ancho = atravesadoX ? b.maxX - b.minX : b.maxY - b.minY
        let hondo = atravesadoX ? b.maxY - b.minY : b.maxX - b.minX
        let porFila = max(1, Int((ancho / (pasoButacaM * escala)).rounded(.down)))
        let cabe = porFila * max(1, Int((hondo / (pasoFilaM * escala)).rounded(.down)))
        // Si no caben a paso normal, crece parejo en ancho y fondo en vez de alargarse.
        let columnas: Int = cabe < cantidad ? Int((Double(porFila) * sqrt(Double(cantidad) / Double(cabe))).rounded(.up)) : porFila
        n.asientos = rejilla(centro: centro, alejar: alejar, columnas: min(columnas, cantidad), cantidad: cantidad, escala: escala, elevacion: 0, ids: ids)
        n.soltarBloques()
        n.capacidad = nil
        n.forma = nil
        n.formaResto = [:]
        return n
    }

    static func unirAsientos(_ zonas: [SeccionDoc]) -> [AsientoDoc] {
        // Dos zonas pueden tener fila A: la segunda recibe otra etiqueta para que no haya butacas repetidas.
        let siguiente = GeneradorFilas(zonas.flatMap { (z: SeccionDoc) -> [AsientoDoc] in z.asientos })
        var usadas = Set<String>()
        var salida: [AsientoDoc] = []
        for z in zonas {
            var propias: [String: String] = [:]
            var orden: [String] = []
            for a in z.asientos {
                let fila = a.filaOA
                if propias[fila] == nil {
                    propias[fila] = usadas.contains(fila) ? siguiente.siguiente() : fila
                    orden.append(fila)
                }
                let etiqueta = propias[fila] ?? fila
                if etiqueta == fila {
                    salida.append(a)
                } else {
                    var n = a
                    n.fila = etiqueta
                    n.etiqueta = "\(etiqueta)-\(a.etiqueta.components(separatedBy: "-").last ?? "")"
                    salida.append(n)
                }
            }
            for f in orden { if let e = propias[f] { usadas.insert(e) } }
        }
        return salida
    }

    /// Al guardar, dos zonas con el mismo identificador de texto se confundirían entre sí.
    static func slugsUnicos(_ doc: MapaDoc) -> MapaDoc {
        var usados = Set<String>()
        var nuevo = doc
        nuevo.secciones = doc.secciones.map { (z: SeccionDoc) -> SeccionDoc in
            let base = z.slug.isEmpty ? slugify(z.nombre) : z.slug
            var slug = base
            var i = 2
            while usados.contains(slug) {
                slug = "\(base)-\(i)"
                i += 1
            }
            usados.insert(slug)
            if slug == z.slug { return z }
            var n = z
            n.slug = slug
            return n
        }
        return nuevo
    }

    /// Recalcula el cuadro que se ve del mapa (`viewport`) con las orillas nuevas.
    static func conVistaAjustada(_ doc: MapaDoc) -> MapaDoc {
        if doc.secciones.isEmpty { return doc }
        let b = limites(doc, relleno: 40)
        var nuevo = doc
        nuevo.raiz["viewport"] = ["minX": b.minX, "minY": b.minY, "width": b.ancho, "height": b.alto] as [String: Any]
        return nuevo
    }

    // MARK: Lo que ve la IA

    /// Una línea por zona. Las claves `z1…` siguen el orden de `doc.secciones` (igual que `summarizeMapForEdit`).
    static func resumenParaIA(_ doc: MapaDoc) -> [[String: Any]] {
        let escenario = centroEscenario(doc)
        let centros: [PuntoMapa] = doc.secciones.map { (z: SeccionDoc) -> PuntoMapa in
            let pts = puntosDe(z)
            return pts.isEmpty ? escenario : centroide(pts)
        }
        let dists: [Double] = centros.map { (c: PuntoMapa) -> Double in distancia(c, escenario) }
        let ordenadas = dists.sorted()
        let b = limites(doc, relleno: 0)
        let medio = PuntoMapa(x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2)
        let derecha = derechaDe(alejarDe(escenario, medio))
        let ancho = derecha.x != 0 ? b.ancho : b.alto
        var salida: [[String: Any]] = []
        for (i, z) in doc.secciones.enumerated() {
            let c = centros[i]
            let rango: Double = ordenadas.count > 1
                ? Double(ordenadas.firstIndex(of: dists[i]) ?? 0) / Double(ordenadas.count - 1)
                : 0
            let hondura = rango < 0.34 ? "cerca del escenario" : (rango < 0.67 ? "en medio" : "al fondo")
            let desvio = (c.x - escenario.x) * derecha.x + (c.y - escenario.y) * derecha.y
            let lado = abs(desvio) <= ancho * 0.15 ? "centro" : (desvio > 0 ? "derecha" : "izquierda")
            var fila: [String: Any] = [
                "ref": "z\(i + 1)",
                "name": z.nombre,
                "seated": !z.asientos.isEmpty,
                "capacity": z.lugares,
                "rows": z.filas,
                "place": "\(hondura), \(lado)",
            ]
            if z.bloqueada { fila["locked"] = true }
            salida.append(fila)
        }
        return salida
    }

    // MARK: Aplicar

    /// Aplica las operaciones sobre una copia. Las claves siempre hablan del mapa original.
    static func aplicar(_ fuente: MapaDoc, _ ops: [OpMapa], prefijo: String? = nil) -> ResultadoEdicion {
        let ids = GeneradorIds(prefijo: prefijo ?? "ia" + String(UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "").prefix(8)))
        var refs: [String: String] = [:]
        for (i, z) in fuente.secciones.enumerated() { refs["z\(i + 1)"] = z.id }
        var hechas: [String] = []
        var omitidas: [String] = []
        var corridas: [String] = []
        var mapa = fuente

        func buscar(_ ref: String?) -> SeccionDoc? {
            guard let ref, let id = refs[ref] else { return nil }
            return mapa.seccion(id: id)
        }
        func poner(_ z: SeccionDoc) {
            mapa.secciones = mapa.secciones.map { (o: SeccionDoc) -> SeccionDoc in o.id == z.id ? z : o }
        }

        for op in ops {
            switch op {
            case .reconstruir:
                omitidas.append("Rehacer todo el mapa se hace desde «Crear mapa», con una plantilla.")
                continue
            case .accesible:
                omitidas.append("Las plazas de silla de ruedas se marcan desde la web por ahora.")
                continue
            case .agregarZona(let nombre, let sentada, let cantidad, let cerca, let lado, let color):
                let nueva = construirZona(
                    mapa, nombre: nombre, sentada: sentada, cantidad: cantidad, cerca: buscar(cerca), lado: lado, color: color, ids: ids)
                mapa.secciones.append(nueva)
                hechas.append("Zona nueva «\(nombre)» con \(numero(cantidad)) lugares")
                continue
            case .unir(let zonas, let nombre):
                let encontradas: [SeccionDoc] = zonas.compactMap { (r: String) -> SeccionDoc? in buscar(r) }
                let nombres = encontradas.map { (z: SeccionDoc) -> String in "«\(z.nombre)»" }.joined(separator: " y ")
                if encontradas.count < 2 {
                    omitidas.append("No se pudo formar «\(nombre)»: falta una zona.")
                } else if encontradas.contains(where: { (z: SeccionDoc) -> Bool in z.bloqueada }) {
                    omitidas.append("\(nombres): hay una zona bloqueada.")
                } else if encontradas.contains(where: { (z: SeccionDoc) -> Bool in z.asientos.isEmpty }) {
                    omitidas.append("\(nombres): solo se unen zonas con butacas.")
                } else {
                    let sobran = Set(encontradas.dropFirst().map { (z: SeccionDoc) -> String in z.id })
                    var union = encontradas[0]
                    union.nombre = nombre
                    union.slug = slugify(nombre)
                    union.soltarBloques()
                    union.asientos = unirAsientos(encontradas)
                    poner(union)
                    mapa.secciones = mapa.secciones.filter { (z: SeccionDoc) -> Bool in !sobran.contains(z.id) }
                    hechas.append("\(nombres) ahora son «\(nombre)»")
                }
                continue
            default:
                break
            }

            guard let zona = buscar(op.zonaRef) else {
                omitidas.append("Una de las zonas ya no está en el mapa.")
                continue
            }
            var esColor = false
            if case .color = op { esColor = true }
            if zona.bloqueada && !esColor {
                omitidas.append("«\(zona.nombre)» está bloqueada.")
                continue
            }
            let escala = mapa.escala
            let escenario = centroEscenario(mapa)
            let antes = zona.lugares

            func crecer(_ de: SeccionDoc, _ a: SeccionDoc, _ lado: LadoFila) {
                if a.asientos.count <= de.asientos.count {
                    poner(a)
                    return
                }
                let r = ponerConLugar(mapa, crecida: a, lado: lado, escenario: escenario, escala: escala)
                mapa = r.doc
                for n in r.movidas where !corridas.contains(n) { corridas.append(n) }
            }

            switch op {
            case .renombrar(_, let nombre):
                var n = zona
                n.nombre = nombre
                n.slug = slugify(nombre)
                poner(n)
                hechas.append("«\(zona.nombre)» ahora se llama «\(nombre)»")
            case .color(_, let color):
                var n = zona
                n.color = color
                poner(n)
                hechas.append("Color nuevo en «\(zona.nombre)»")
            case .quitar:
                mapa.secciones = mapa.secciones.filter { (z: SeccionDoc) -> Bool in z.id != zona.id }
                hechas.append("Se quitó «\(zona.nombre)» (\(numero(antes)) lugares)")
            case .capacidad(_, let cantidad):
                crecer(zona, redimensionar(zona, cantidad: cantidad, escenario: escenario, escala: escala, ids: ids), .fondo)
                hechas.append("«\(zona.nombre)»: de \(numero(antes)) a \(numero(cantidad)) lugares")
            case .agregarFilas(_, let cantidad, let lado):
                if zona.asientos.isEmpty {
                    omitidas.append("«\(zona.nombre)» es de pie: no tiene filas.")
                    break
                }
                let nuevas = filasCrecidas(zona, cantidad: cantidad, lado: lado, escenario: escenario, escala: escala, ids: ids)
                var crecida = zona
                crecida.soltarBloques()
                crecida.asientos = zona.asientos + nuevas
                crecer(zona, crecida, lado)
                hechas.append("«\(zona.nombre)»: \(cantidad) \(cantidad == 1 ? "fila" : "filas") más (\(numero(antes + nuevas.count)) lugares)")
            case .quitarFilas(_, let cantidad, let lado):
                let filas = filasDe(zona, escenario)
                if filas.count <= cantidad {
                    omitidas.append("«\(zona.nombre)» tiene \(filas.count) filas: no se quitaron \(cantidad).")
                    break
                }
                let corte: [FilaDoc] = lado == .fondo ? Array(filas.suffix(cantidad)) : Array(filas.prefix(cantidad))
                var fuera = Set<String>()
                for f in corte { for a in f.asientos { fuera.insert(a.id) } }
                var n = zona
                n.soltarBloques()
                n.asientos = zona.asientos.filter { (a: AsientoDoc) -> Bool in !fuera.contains(a.id) }
                poner(n)
                hechas.append("«\(zona.nombre)»: \(cantidad) \(cantidad == 1 ? "fila" : "filas") menos (\(numero(n.asientos.count)) lugares)")
            case .mover(_, let lado, let metros):
                let pts = puntosDe(zona)
                if pts.isEmpty {
                    omitidas.append("«\(zona.nombre)» no tiene dibujo que mover.")
                    break
                }
                let alejar = alejarDe(escenario, centroide(pts))
                let derecha = derechaDe(alejar)
                let dir: PuntoMapa
                switch lado {
                case .alejarDelEscenario: dir = alejar
                case .haciaEscenario: dir = PuntoMapa(x: -alejar.x, y: -alejar.y)
                case .derecha: dir = derecha
                case .izquierda: dir = PuntoMapa(x: -derecha.x, y: -derecha.y)
                }
                poner(desplazarZona(zona, dx: dir.x * metros * escala, dy: dir.y * metros * escala))
                let metrosTexto: String = metros == metros.rounded() ? String(Int(metros)) : String(format: "%.1f", metros)
                hechas.append("«\(zona.nombre)» se movió \(metrosTexto) m")
            case .convertir(_, let sentada, let cantidad):
                if zona.asientos.isEmpty != sentada {
                    omitidas.append("«\(zona.nombre)» ya es \(sentada ? "con butacas" : "de pie").")
                    break
                }
                let total = cantidad ?? antes
                if puntosDe(zona).isEmpty || total == 0 {
                    omitidas.append("«\(zona.nombre)» no tiene dibujo.")
                    break
                }
                poner(convertirZona(zona, sentada: sentada, cantidad: total, escenario: escenario, escala: escala, ids: ids))
                hechas.append("«\(zona.nombre)» ahora es \(sentada ? "con butacas" : "de pie") (\(numero(total)) lugares)")
            default:
                break
            }
        }

        let total = mapa.totalLugares
        if total > maxLugares {
            return ResultadoEdicion(doc: fuente, hechas: [], omitidas: ["El mapa pasaría de \(numero(maxLugares)) lugares."])
        }
        if hechas.isEmpty { return ResultadoEdicion(doc: fuente, hechas: hechas, omitidas: omitidas) }
        if !corridas.isEmpty {
            let nombres = corridas.map { (n: String) -> String in "«\(n)»" }.joined(separator: ", ")
            hechas.append("Se \(corridas.count == 1 ? "recorrió" : "recorrieron") \(nombres) para hacer lugar")
        }
        let escala = mapa.escala
        let antesChoques = Set(choques(fuente, escala: fuente.escala).map { (c: (clave: String, texto: String)) -> String in c.clave })
        for c in choques(mapa, escala: escala) where !antesChoques.contains(c.clave) {
            omitidas.append("Revisa \(c.texto): quedaron encimadas.")
        }
        mapa = slugsUnicos(mapa)
        mapa = conVistaAjustada(mapa)
        return ResultadoEdicion(doc: mapa, hechas: hechas, omitidas: omitidas)
    }
}
