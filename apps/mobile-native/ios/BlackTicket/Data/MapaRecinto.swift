import Foundation

// Mapa del recinto del comprador (capataz §2o). Port de Android: `data/MapaRecinto.kt`.
//
// Lo que el API ya manda en la ficha del evento (`GET discovery/events/{slug}` → `seatMap.snapshotData`):
// escenario o cancha (`venue.stage`), niveles (`venue.levels`), secciones y, si el recinto es de asientos
// numerados, cada asiento con su `x`, `y`, fila y etiqueta. Las secciones de pista (sin asientos) traen
// `shape.points`. Lo que NO manda es un polígono por sección con asientos: aquí se deriva de los asientos
// (contorno por filas; casco convexo si las filas no sirven), igual que la web (`section-shapes.ts`) y Android.
// La zona se une con la oferta por `section.slug == offer.zone`.
//
// Todo es matemática sin SwiftUI para probarla sin pantalla. Los arreglos planos evitan un objeto por asiento:
// un recinto grande trae 17,600 asientos y hasta 6 MB de JSON, así que el análisis corre fuera del hilo principal.

enum TipoEscenario {
    case escenario, cancha
    /// Pista de tierra (`kind: field` con `surface: dirt`): rodeo, palenque o motocross. Sin líneas de cancha.
    case pista

    static func de(clase: String, superficie: String) -> TipoEscenario {
        guard clase.lowercased() == "field" else { return .escenario }
        return superficie.lowercased() == "dirt" ? .pista : .cancha
    }

    /// Lo que se escribe en el plano.
    var nombre: String {
        switch self {
        case .escenario: return "Escenario"
        case .cancha: return "Cancha"
        case .pista: return "Pista"
        }
    }

    /// «el escenario», «la cancha»: para las frases que oye VoiceOver.
    var conArticulo: String { (self == .escenario ? "el " : "la ") + nombre.lowercased() }

    /// Se ve desde todos los lados: no hay un frente que marcar.
    var sinFrente: Bool { self != .escenario }
}

struct EscenarioMapa {
    let x: Double
    let y: Double
    let ancho: Double
    let fondo: Double
    let tipo: TipoEscenario
    var cx: Double { x + ancho / 2 }
    var cy: Double { y + fondo / 2 }
}

struct NivelMapa {
    let id: String
    let nombre: String
    let orden: Int
}

/// Dónde va el letrero de una fila («A», «B»…): junto al primer asiento, hacia afuera.
struct FilaMapa {
    let etiqueta: String
    let x: Double
    let y: Double
    /// Hacia afuera de la fila (vector unitario) y el primer y último asiento: con ellos la letra se queda fija al margen
    /// al acercar el mapa (`LetrasFila`). En 0 y `nil` (valores de antes) la letra va siempre en (x, y).
    var ux: Double = 0
    var uy: Double = 0
    var primeroX: Double = 0
    var primeroY: Double = 0
    var ultimoX: Double? = nil
}

struct AsientosMapa {
    let ids: [String]
    let xs: [Double]
    let ys: [Double]
    let filas: [String]
    let numeros: [String]
    /// Número de palco (metadata.box) o 0 si no es palco.
    let palcos: [Int]
    let restringido: [Bool]
    let letrerosDeFila: [FilaMapa]

    var cantidad: Int { ids.count }

    /// «Fila A · Asiento 12» o «Palco 3 · Fila A · Asiento 2»: lo que se lee al tocar un asiento.
    func descripcion(_ i: Int) -> String {
        descripcionDeAsiento(palco: palcos[i], fila: filas[i], numero: numeros[i])
    }
}

func descripcionDeAsiento(palco: Int, fila: String, numero: String) -> String {
    var partes: [String] = []
    if palco > 0 { partes.append("Palco \(palco)") }
    if !fila.trimmingCharacters(in: .whitespaces).isEmpty { partes.append("Fila \(fila)") }
    if !numero.trimmingCharacters(in: .whitespaces).isEmpty { partes.append("Asiento \(numero)") }
    return partes.joined(separator: " · ")
}

struct LimitesMapa {
    let minX: Double
    let minY: Double
    let maxX: Double
    let maxY: Double
    var ancho: Double { maxX - minX }
    var alto: Double { maxY - minY }
    var cx: Double { (minX + maxX) / 2 }
    var cy: Double { (minY + maxY) / 2 }
}

struct SeccionMapa {
    let id: String
    /// Es la `zone` de la oferta: con ella se une la zona del mapa con su precio y su disponibilidad.
    let slug: String
    let nombre: String
    let nivelId: String?
    /// Orden del nivel (0 = el más bajo): los niveles altos se dibujan con más sombra.
    let orden: Int
    /// x0, y0, x1, y1… cerrado de forma implícita.
    let poligono: [Double]
    let limites: LimitesMapa
    let cx: Double
    let cy: Double
    /// Aforo de una zona de pista (sin asientos).
    let capacidad: Int?
    let asientos: AsientosMapa?
    /// 1 = la zona más cara; `nil` si el plano no lo dice.
    var rangoDePrecio: Int? = nil

    var tieneAsientos: Bool { (asientos?.cantidad ?? 0) > 0 }
}

struct MapaRecinto {
    let escenario: EscenarioMapa?
    let secciones: [SeccionMapa]
    let niveles: [NivelMapa]
    /// Todo lo que se dibuja (secciones y escenario): de aquí sale el encuadre.
    let limites: LimitesMapa
    /// Separación entre asientos de una fila, en unidades del mapa.
    let pasoAsiento: Double
    /// Un cuadrito por lugar de cada sección (mismo orden que `secciones`); vacío si el plano trae butacas numeradas.
    let lugares: [LugaresDeZona?]

    /// ¿Hay asientos numerados? Si no, el mapa solo trabaja con zonas.
    let tieneAsientos: Bool
    let totalAsientos: Int

    init(
        escenario: EscenarioMapa?, secciones: [SeccionMapa], niveles: [NivelMapa], limites: LimitesMapa, pasoAsiento: Double,
        lugares: [LugaresDeZona?] = []
    ) {
        self.lugares = lugares
        self.escenario = escenario
        self.secciones = secciones
        self.niveles = niveles
        self.limites = limites
        self.pasoAsiento = pasoAsiento
        self.tieneAsientos = secciones.contains { (s: SeccionMapa) -> Bool in s.tieneAsientos }
        self.totalAsientos = secciones.reduce(0) { (acc: Int, s: SeccionMapa) -> Int in acc + (s.asientos?.cantidad ?? 0) }
    }
}

/// Estado de un asiento tal como lo reporta el API (`Ticket.status`), ya traducido.
enum EstadoAsiento { case disponible, apartado, vendido }

func estadoDeAsiento(_ status: String?) -> EstadoAsiento {
    switch status?.uppercased() {
    case "AVAILABLE": return .disponible
    case "HELD": return .apartado
    // Todo lo demás (vendido, usado, bloqueado, reembolsado…) no se puede apartar: se pinta como ocupado.
    default: return .vendido
    }
}

/// Una página de `GET inventory/{id}/seats`: los estados por asiento y el cursor de la siguiente.
struct PaginaAsientos {
    let estados: [String: EstadoAsiento]
    let siguiente: String?
    /// Los asientos que el servidor marca `accessible` (butacas para silla de ruedas y acompañante). Solo suma: lo que no trae el
    /// campo (un servidor viejo) queda vacío y la lista de accesibles dice que no hay.
    var accesibles: Set<String> = []
}

// MARK: Lectura de JSON suelto (el equivalente de `optString`, `optDouble`… de org.json)

enum MapaJSON {
    static func numero(_ v: Any?) -> Double? {
        if let n = v as? NSNumber {
            // Un Bool también llega como NSNumber: no es un número del mapa.
            if CFGetTypeID(n) == CFBooleanGetTypeID() { return nil }
            let d = n.doubleValue
            return d.isNaN ? nil : d
        }
        if let s = v as? String, let d = Double(s.trimmingCharacters(in: .whitespaces)), !d.isNaN { return d }
        return nil
    }

    static func entero(_ v: Any?) -> Int? {
        guard let d = numero(v), d.isFinite, abs(d) < 1e9 else { return nil }
        return Int(d)
    }

    static func texto(_ v: Any?) -> String {
        if let s = v as? String { return s }
        if let n = v as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() {
            let d = n.doubleValue
            if d == d.rounded(), abs(d) < 1e15 { return String(Int64(d)) }
            return String(d)
        }
        return ""
    }

    static func booleano(_ v: Any?) -> Bool {
        if let b = v as? Bool { return b }
        if let n = v as? NSNumber { return n.boolValue }
        if let s = v as? String { return s.lowercased() == "true" }
        return false
    }

    static func vacio(_ s: String) -> Bool { s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
}

/// Lee una página de `GET inventory/{id}/seats`. Lanza si el cuerpo no es un objeto JSON.
func parsePaginaAsientos(_ datos: Data) throws -> PaginaAsientos {
    guard let objeto = try JSONSerialization.jsonObject(with: datos) as? [String: Any] else {
        throw URLError(.cannotParseResponse)
    }
    return paginaDeAsientos(objeto)
}

func paginaDeAsientos(_ objeto: [String: Any]) -> PaginaAsientos {
    let items: [Any] = (objeto["items"] as? [Any]) ?? []
    var mapa: [String: EstadoAsiento] = [:]
    var accesibles: Set<String> = []
    mapa.reserveCapacity(items.count * 2)
    for item in items {
        guard let it = item as? [String: Any] else { continue }
        let id = MapaJSON.texto(it["seatId"])
        if MapaJSON.vacio(id) { continue }
        mapa[id] = estadoDeAsiento(MapaJSON.texto(it["status"]))
        if MapaJSON.booleano(it["accessible"]) { accesibles.insert(id) }
    }
    var siguiente: String? = nil
    if let cursor = objeto["nextCursor"], !(cursor is NSNull) {
        let texto = MapaJSON.texto(cursor)
        siguiente = MapaJSON.vacio(texto) ? nil : texto
    }
    return PaginaAsientos(estados: mapa, siguiente: siguiente, accesibles: accesibles)
}

// MARK: Lectura del `snapshotData`

private let pasoPorOmision: Double = 22

/// Lee el `snapshotData` crudo (puede pesar hasta 6 MB). Devuelve nil si no hay mapa o no se puede leer.
func parseMapaRecinto(datos: Data) -> MapaRecinto? {
    guard let raiz = try? JSONSerialization.jsonObject(with: datos) as? [String: Any] else { return nil }
    return parseMapaRecinto(raiz)
}

/// Lee el mapa que el API manda en la ficha. Devuelve nil si no hay mapa o no trae ninguna sección que se
/// pueda dibujar (sin polígono ni asientos): entonces la ficha dice «sin mapa» y la lista sigue sirviendo.
/// Con `conPistas` también se acomodan los lugares de las zonas de pie de un plano que además trae butacas (la página del recinto).
func parseMapaRecinto(_ snapshot: [String: Any]?, conPistas: Bool = false) -> MapaRecinto? {
    guard let snapshot, let seccionesJSON = snapshot["sections"] as? [Any] else { return nil }
    let venue = snapshot["venue"] as? [String: Any]

    var niveles: [NivelMapa] = []
    /// Niveles sobre el piso: sus zonas son gradas.
    var enAlto: Set<String> = []
    if let nivelesJSON = venue?["levels"] as? [Any] {
        for (i, valor) in nivelesJSON.enumerated() {
            guard let l = valor as? [String: Any] else { continue }
            let id = MapaJSON.texto(l["id"])
            if MapaJSON.vacio(id) { continue }
            let nombre = l["name"] != nil ? MapaJSON.texto(l["name"]) : id
            niveles.append(NivelMapa(id: id, nombre: nombre, orden: MapaJSON.entero(l["zIndex"]) ?? i))
            if (MapaJSON.numero(l["elevation"]) ?? 0) > 0 { enAlto.insert(id) }
        }
    }
    var ordenDe: [String: Int] = [:]
    for n in niveles { ordenDe[n.id] = n.orden }

    var paso: Double = 0
    var secciones: [SeccionMapa] = []
    secciones.reserveCapacity(seccionesJSON.count)
    for valor in seccionesJSON {
        guard let s = valor as? [String: Any] else { continue }
        let slug = MapaJSON.texto(s["slug"])
        if MapaJSON.vacio(slug) { continue }
        if paso == 0 { paso = MapaJSON.numero(s["seatPitch"]) ?? 0 }
        guard let seccion = parseSeccion(s, slug: slug, ordenDe: ordenDe, paso: paso > 0 ? paso : pasoPorOmision) else { continue }
        secciones.append(seccion)
    }
    if secciones.isEmpty { return nil }
    if paso <= 0 { paso = pasoPorOmision }

    var escenario: EscenarioMapa? = nil
    if let st = venue?["stage"] as? [String: Any] {
        let ancho = MapaJSON.numero(st["width"]) ?? 0
        let fondo = MapaJSON.numero(st["depth"]) ?? 0
        if ancho > 0, fondo > 0 {
            let clase = st["kind"] != nil ? MapaJSON.texto(st["kind"]) : "stage"
            escenario = EscenarioMapa(
                x: MapaJSON.numero(st["x"]) ?? 0,
                y: MapaJSON.numero(st["y"]) ?? 0,
                ancho: ancho,
                fondo: fondo,
                tipo: .de(clase: clase, superficie: MapaJSON.texto(st["surface"]))
            )
        }
    }

    var minX = Double.infinity
    var minY = Double.infinity
    var maxX = -Double.infinity
    var maxY = -Double.infinity
    for s in secciones {
        minX = min(minX, s.limites.minX); minY = min(minY, s.limites.minY)
        maxX = max(maxX, s.limites.maxX); maxY = max(maxY, s.limites.maxY)
    }
    if let e = escenario {
        minX = min(minX, e.x); minY = min(minY, e.y)
        maxX = max(maxX, e.x + e.ancho); maxY = max(maxY, e.y + e.fondo)
    }
    var lugares: [LugaresDeZona?] = []
    if let e = escenario, conPistas || !secciones.contains(where: { (s: SeccionMapa) -> Bool in s.tieneAsientos }) {
        let giro: Double = MapaJSON.numero((venue?["stage"] as? [String: Any])?["rotation"]) ?? 0
        let foco = FocoDeLugares(x: e.x, y: e.y, ancho: e.ancho, fondo: e.fondo, giro: giro)
        lugares = secciones.map { (s: SeccionMapa) -> LugaresDeZona? in
            guard let cupo = s.capacidad, !s.tieneAsientos else { return nil }
            let grada: Bool = s.nivelId.map { (id: String) -> Bool in enAlto.contains(id) } ?? false
            return lugaresDeZona(ZonaConCupo(poligono: s.poligono, cupo: cupo, grada: grada), foco: foco)
        }
    }
    return MapaRecinto(
        escenario: escenario,
        secciones: secciones,
        niveles: niveles,
        limites: LimitesMapa(minX: minX, minY: minY, maxX: maxX, maxY: maxY),
        pasoAsiento: paso,
        lugares: lugares
    )
}

private func parseSeccion(_ s: [String: Any], slug: String, ordenDe: [String: Int], paso: Double) -> SeccionMapa? {
    var asientos: AsientosMapa? = nil
    if let lista = s["seats"] as? [Any], !lista.isEmpty {
        var ids: [String] = []
        var xs: [Double] = []
        var ys: [Double] = []
        var filas: [String] = []
        var numeros: [String] = []
        var palcos: [Int] = []
        var restringido: [Bool] = []
        ids.reserveCapacity(lista.count)
        xs.reserveCapacity(lista.count)
        ys.reserveCapacity(lista.count)
        filas.reserveCapacity(lista.count)
        numeros.reserveCapacity(lista.count)
        palcos.reserveCapacity(lista.count)
        restringido.reserveCapacity(lista.count)
        for valor in lista {
            guard let a = valor as? [String: Any] else { continue }
            let id = MapaJSON.texto(a["id"])
            if MapaJSON.vacio(id) { continue }
            guard let x = MapaJSON.numero(a["x"]), let y = MapaJSON.numero(a["y"]) else { continue }
            ids.append(id)
            xs.append(x)
            ys.append(y)
            let fila = MapaJSON.texto(a["row"])
            filas.append(fila)
            numeros.append(numeroDeEtiqueta(MapaJSON.texto(a["label"]), fila: fila))
            palcos.append(MapaJSON.entero((a["metadata"] as? [String: Any])?["box"]) ?? 0)
            restringido.append(MapaJSON.booleano((a["visibility"] as? [String: Any])?["restrictedView"]))
        }
        if !ids.isEmpty {
            asientos = AsientosMapa(
                ids: ids, xs: xs, ys: ys, filas: filas, numeros: numeros, palcos: palcos,
                restringido: restringido,
                letrerosDeFila: letrerosDeFila(filas: filas, xs: xs, ys: ys, paso: paso)
            )
        }
    }

    var dibujado: [Double]? = nil
    if let forma = s["shape"] as? [String: Any], let puntos = forma["points"] as? [Any] {
        dibujado = puntosDeJson(puntos)
    }
    let poligono: [Double]
    if let dibujado, dibujado.count >= 6 {
        poligono = dibujado
    } else if let asientos, let derivado = poligonoDeAsientos(asientos, paso: paso) {
        poligono = derivado
    } else {
        return nil
    }

    var minX = Double.infinity
    var minY = Double.infinity
    var maxX = -Double.infinity
    var maxY = -Double.infinity
    var i = 0
    while i + 1 < poligono.count {
        minX = min(minX, poligono[i]); maxX = max(maxX, poligono[i])
        minY = min(minY, poligono[i + 1]); maxY = max(maxY, poligono[i + 1])
        i += 2
    }
    let centro = centroideDeAsientos(asientos) ?? ((minX + maxX) / 2, (minY + maxY) / 2)
    let nivelTexto = MapaJSON.texto(s["levelId"])
    let nivelId: String? = MapaJSON.vacio(nivelTexto) ? nil : nivelTexto
    let idTexto = s["id"] != nil ? MapaJSON.texto(s["id"]) : slug
    let nombreTexto = s["name"] != nil ? MapaJSON.texto(s["name"]) : slug
    var capacidad: Int? = nil
    if let c = MapaJSON.entero(s["capacity"]), c > 0 { capacidad = c }
    var rango: Int? = nil
    if let r = MapaJSON.entero(s["priceRank"]), r > 0 { rango = r }
    return SeccionMapa(
        id: MapaJSON.vacio(idTexto) ? slug : idTexto,
        slug: slug,
        nombre: MapaJSON.vacio(nombreTexto) ? slug : nombreTexto,
        nivelId: nivelId,
        orden: nivelId.flatMap { (id: String) -> Int? in ordenDe[id] } ?? 0,
        poligono: poligono,
        limites: LimitesMapa(minX: minX, minY: minY, maxX: maxX, maxY: maxY),
        cx: centro.0,
        cy: centro.1,
        capacidad: capacidad,
        asientos: asientos,
        rangoDePrecio: rango
    )
}

private func puntosDeJson(_ lista: [Any]) -> [Double]? {
    var salida: [Double] = []
    salida.reserveCapacity(lista.count * 2)
    for valor in lista {
        guard let p = valor as? [Any], p.count >= 2 else { continue }
        salida.append(MapaJSON.numero(p[0]) ?? 0)
        salida.append(MapaJSON.numero(p[1]) ?? 0)
    }
    return salida.count >= 6 ? salida : nil
}

private func centroideDeAsientos(_ a: AsientosMapa?) -> (Double, Double)? {
    guard let a, a.cantidad > 0 else { return nil }
    var sx = 0.0
    var sy = 0.0
    for i in 0..<a.cantidad { sx += a.xs[i]; sy += a.ys[i] }
    return (sx / Double(a.cantidad), sy / Double(a.cantidad))
}

/// «A-12» con fila «A» → «12». Si la etiqueta no trae la fila, se queda tal cual.
func numeroDeEtiqueta(_ etiqueta: String, fila: String) -> String {
    if MapaJSON.vacio(etiqueta) { return "" }
    if !MapaJSON.vacio(fila), etiqueta.hasPrefix(fila + "-") {
        return String(etiqueta.dropFirst(fila.count + 1))
    }
    if let corte = etiqueta.lastIndex(of: "-") {
        return String(etiqueta[etiqueta.index(after: corte)...])
    }
    return etiqueta
}

// MARK: Letreros de fila

private func letrerosDeFila(filas: [String], xs: [Double], ys: [Double], paso: Double) -> [FilaMapa] {
    var salida: [FilaMapa] = []
    var i = 0
    while i < filas.count {
        var j = i
        while j + 1 < filas.count && filas[j + 1] == filas[i] { j += 1 }
        if j > i && !MapaJSON.vacio(filas[i]) {
            // Hacia afuera de la fila: la dirección del segundo al primer asiento.
            let dx = xs[i] - xs[i + 1]
            let dy = ys[i] - ys[i + 1]
            let h = (dx * dx + dy * dy).squareRoot()
            let d = h > 0.0001 ? h : 1
            salida.append(FilaMapa(
                etiqueta: filas[i], x: xs[i] + dx / d * paso * 1.05, y: ys[i] + dy / d * paso * 1.05,
                ux: dx / d, uy: dy / d, primeroX: xs[i], primeroY: ys[i], ultimoX: xs[j]
            ))
        }
        i = j + 1
    }
    return salida
}

// MARK: Polígono de una sección con asientos

/// Contorno de la sección: fila de arriba de izquierda a derecha, borde derecho, fila de abajo de derecha a
/// izquierda y borde izquierdo. Sigue las curvas de las gradas. Si las filas no dan un contorno razonable
/// (una sola fila, filas desordenadas), se usa el casco convexo. Siempre se infla `0.7 × paso` para que la
/// mancha cubra la mitad de cada asiento del borde.
func poligonoDeAsientos(_ a: AsientosMapa, paso: Double) -> [Double]? {
    if a.cantidad == 0 { return nil }
    let pad = paso * 0.7
    var puntos = [Double](repeating: 0, count: a.cantidad * 2)
    for i in 0..<a.cantidad { puntos[2 * i] = a.xs[i]; puntos[2 * i + 1] = a.ys[i] }

    let casco = cascoConvexo(puntos)
    let areaCasco = abs(areaConSigno(casco))
    // Una sola fila o filas alineadas: el casco no tiene área. Se le da grosor con un rectángulo orientado.
    if casco.count < 6 || areaCasco < paso * paso * 0.5 { return rectanguloDeFila(puntos, pad: pad) }

    let porFilas = contornoPorFilas(a)
    let elegido: [Double]
    if let porFilas, abs(areaConSigno(porFilas)) >= areaCasco * 0.45 {
        elegido = porFilas
    } else {
        elegido = casco
    }
    return inflar(elegido, pad: pad)
}

private func contornoPorFilas(_ a: AsientosMapa) -> [Double]? {
    // Filas en orden de aparición; cada una con los índices de sus asientos en orden.
    var filas: [[Int]] = []
    var i = 0
    while i < a.cantidad {
        var j = i
        while j + 1 < a.cantidad && a.filas[j + 1] == a.filas[i] { j += 1 }
        filas.append(Array(i...j))
        i = j + 1
    }
    if filas.count < 2 { return nil }
    var pts: [Double] = []
    func agregar(_ idx: Int) { pts.append(a.xs[idx]); pts.append(a.ys[idx]) }
    for idx in filas[0] { agregar(idx) }
    if filas.count > 2 {
        for k in 1..<(filas.count - 1) { if let ultimo = filas[k].last { agregar(ultimo) } }
    }
    for idx in filas[filas.count - 1].reversed() { agregar(idx) }
    if filas.count > 2 {
        var k = filas.count - 2
        while k >= 1 {
            if let primero = filas[k].first { agregar(primero) }
            k -= 1
        }
    }
    return pts.count >= 6 ? pts : nil
}

private func rectanguloDeFila(_ p: [Double], pad: Double) -> [Double] {
    // Extremos más lejanos entre sí (en una fila son el primero y el último).
    var ia = 0
    var ib = 0
    var mejor = -1.0
    let n = p.count / 2
    let salto = max(1, n / 64)
    var a = 0
    while a < n {
        var b = a + 1
        while b < n {
            let dx = p[2 * a] - p[2 * b]
            let dy = p[2 * a + 1] - p[2 * b + 1]
            let d = (dx * dx + dy * dy).squareRoot()
            if d > mejor { mejor = d; ia = a; ib = b }
            b += salto
        }
        a += salto
    }
    let ax = p[2 * ia], ay = p[2 * ia + 1]
    let bx = p[2 * ib], by = p[2 * ib + 1]
    let dx = bx - ax
    let dy = by - ay
    let d = (dx * dx + dy * dy).squareRoot()
    if d < 0.0001 {
        return [ax - pad, ay - pad, ax + pad, ay - pad, ax + pad, ay + pad, ax - pad, ay + pad]
    }
    let ux = dx / d, uy = dy / d
    let nx = -uy * pad, ny = ux * pad
    let ex = ux * pad, ey = uy * pad
    return [
        ax - ex + nx, ay - ey + ny,
        bx + ex + nx, by + ey + ny,
        bx + ex - nx, by + ey - ny,
        ax - ex - nx, ay - ey - ny,
    ]
}

/// Casco convexo (cadena monótona). Devuelve x, y, x, y…
func cascoConvexo(_ p: [Double]) -> [Double] {
    let n = p.count / 2
    if n < 3 { return p }
    let idx: [Int] = (0..<n).sorted { (a: Int, b: Int) -> Bool in
        if p[2 * a] != p[2 * b] { return p[2 * a] < p[2 * b] }
        return p[2 * a + 1] < p[2 * b + 1]
    }
    func cruz(_ o: Int, _ a: Int, _ b: Int) -> Double {
        (p[2 * a] - p[2 * o]) * (p[2 * b + 1] - p[2 * o + 1]) - (p[2 * a + 1] - p[2 * o + 1]) * (p[2 * b] - p[2 * o])
    }
    var bajo: [Int] = []
    for k in idx {
        while bajo.count >= 2 && cruz(bajo[bajo.count - 2], bajo[bajo.count - 1], k) <= 0 { bajo.removeLast() }
        bajo.append(k)
    }
    var alto: [Int] = []
    for k in idx.reversed() {
        while alto.count >= 2 && cruz(alto[alto.count - 2], alto[alto.count - 1], k) <= 0 { alto.removeLast() }
        alto.append(k)
    }
    bajo.removeLast()
    alto.removeLast()
    let todos = bajo + alto
    var salida = [Double](repeating: 0, count: todos.count * 2)
    for (i, k) in todos.enumerated() {
        salida[2 * i] = p[2 * k]
        salida[2 * i + 1] = p[2 * k + 1]
    }
    return salida
}

/// Área con signo (fórmula del zapatero).
func areaConSigno(_ p: [Double]) -> Double {
    var s = 0.0
    let n = p.count / 2
    if n == 0 { return 0 }
    for i in 0..<n {
        let j = (i + 1) % n
        s += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]
    }
    return s / 2
}

/// Agranda el polígono `pad` unidades hacia afuera de cada lado (esquinas a inglete). Sirve cualquiera que sea el sentido
/// en que se recorre. No es privada: `MapaR7ContornoTests` la prueba.
func inflar(_ p: [Double], pad: Double) -> [Double] {
    let n = p.count / 2
    if n < 3 { return inflarDesdeElCentro(p, pad: pad) }
    // Hacia afuera de cada lado, no del centro: así los asientos de las filas de arriba y de abajo (y los de las puntas) quedan
    // DENTRO del contorno aunque la zona sea larga y baja (capataz r5, MAPA-R4-04: antes se empujaba cada vértice desde el
    // centro y las filas de los extremos sobresalían). Cada vértice se mueve por la bisectriz de sus dos lados (esquina a
    // inglete) con un tope para que una punta aguda no se dispare.
    let giro: Double = areaConSigno(p) >= 0 ? 1 : -1
    var salida = [Double](repeating: 0, count: p.count)
    for i in 0..<n {
        let a = (i + n - 1) % n
        let b = (i + 1) % n
        var d1x = p[2 * i] - p[2 * a]
        var d1y = p[2 * i + 1] - p[2 * a + 1]
        var d2x = p[2 * b] - p[2 * i]
        var d2y = p[2 * b + 1] - p[2 * i + 1]
        let l1 = (d1x * d1x + d1y * d1y).squareRoot()
        let l2 = (d2x * d2x + d2y * d2y).squareRoot()
        if l1 < 1e-9 && l2 < 1e-9 {
            salida[2 * i] = p[2 * i]
            salida[2 * i + 1] = p[2 * i + 1]
            continue
        }
        // Un lado sin largo (puntos repetidos) usa la dirección del otro.
        if l1 < 1e-9 { d1x = d2x; d1y = d2y } else { d1x /= l1; d1y /= l1 }
        if l2 < 1e-9 { d2x = d1x; d2y = d1y } else { d2x /= l2; d2y /= l2 }
        // Normal hacia afuera: a la derecha del recorrido si el polígono va con área positiva, a la izquierda si no.
        let n1x = d1y * giro
        let n1y = -d1x * giro
        let n2x = d2y * giro
        let n2y = -d2x * giro
        let coseno = n1x * n2x + n1y * n2y
        let denominador = max(1 + coseno, 0.3)
        salida[2 * i] = p[2 * i] + (n1x + n2x) / denominador * pad
        salida[2 * i + 1] = p[2 * i + 1] + (n1y + n2y) / denominador * pad
    }
    return salida
}

/// El inflado de antes, desde el centro: solo para figuras de menos de tres puntos (no tienen lados).
private func inflarDesdeElCentro(_ p: [Double], pad: Double) -> [Double] {
    let n = p.count / 2
    if n == 0 { return p }
    var cx = 0.0
    var cy = 0.0
    for i in 0..<n { cx += p[2 * i]; cy += p[2 * i + 1] }
    cx /= Double(n)
    cy /= Double(n)
    var salida = [Double](repeating: 0, count: p.count)
    for i in 0..<n {
        let dx = p[2 * i] - cx
        let dy = p[2 * i + 1] - cy
        let h = (dx * dx + dy * dy).squareRoot()
        let d = h > 0.0001 ? h : 1
        salida[2 * i] = p[2 * i] + dx / d * pad
        salida[2 * i + 1] = p[2 * i + 1] + dy / d * pad
    }
    return salida
}

/// Ángulo (en grados) del escenario visto desde el centro de los asientos: arriba = 270, abajo = 90.
/// Sirve para orientar el letrero.
func direccionDelEscenario(_ mapa: MapaRecinto) -> Double? {
    guard let e = mapa.escenario else { return nil }
    let conAsientos = mapa.secciones.filter { (s: SeccionMapa) -> Bool in s.tieneAsientos }
    let c = conAsientos.isEmpty ? mapa.secciones : conAsientos
    if c.isEmpty { return nil }
    let cx = c.reduce(0.0) { (acc: Double, s: SeccionMapa) -> Double in acc + s.cx } / Double(c.count)
    let cy = c.reduce(0.0) { (acc: Double, s: SeccionMapa) -> Double in acc + s.cy } / Double(c.count)
    var g = atan2(e.cy - cy, e.cx - cx) * 180 / Double.pi
    if g < 0 { g += 360 }
    return g
}

/// El mapa dentro de la respuesta completa de `GET discovery/events/{slug}` (`seatMap.snapshotData`).
/// nil si la ficha no trae mapa o no se puede leer. Pesa hasta 6 MB: llamar siempre fuera del hilo principal.
func parseMapaDeFicha(datos: Data) -> MapaRecinto? {
    guard let raiz = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
          let seatMap = raiz["seatMap"] as? [String: Any] else { return nil }
    var snapshot: Any? = seatMap["snapshotData"]
    if let texto = snapshot as? String, let interno = texto.data(using: .utf8) {
        snapshot = try? JSONSerialization.jsonObject(with: interno)
    }
    return parseMapaRecinto(snapshot as? [String: Any])
}

/// Lectura rápida, sin analizar el JSON: ¿la respuesta de la ficha trae un `snapshotData` que no sea nulo?
/// Así una ficha sin mapa dice «sin mapa» de inmediato en vez de enseñar el esqueleto.
func fichaTraeMapa(datos: Data) -> Bool {
    let marca = Data("\"snapshotData\"".utf8)
    guard let rango = datos.range(of: marca) else { return false }
    // Lo que sigue a la marca: ":" y luego el valor. «null» (con o sin espacios) es que no hay mapa.
    var i = rango.upperBound
    let fin = min(datos.endIndex, i + 24)
    var texto = ""
    while i < fin {
        texto.append(Character(UnicodeScalar(datos[i])))
        i += 1
    }
    let limpio = texto.filter { (c: Character) -> Bool in !c.isWhitespace && c != ":" }
    return !limpio.hasPrefix("null")
}
