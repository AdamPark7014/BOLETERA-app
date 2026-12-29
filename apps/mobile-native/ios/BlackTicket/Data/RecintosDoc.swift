import Foundation

// El documento del mapa (`SeatMapData` de la web, versión 3) en Swift, SIN perder nada al guardarlo.
//
// El editor solo entiende lo que dibuja y edita (id, nombre, color, butacas con su fila y su lugar). Todo lo demás que trae el
// mapa del servidor (niveles, escalones, rotaciones, `blocks`, `tier`, `metadata`, `visibility`…) se guarda tal cual en `resto` y
// vuelve idéntico en el `PUT`. Así un mapa que se abre y se guarda sin cambios no cambia ni un byte de lo que importa.

/// Un punto en 3D (`position` y `coord3d` de la butaca).
struct Vec3D: @unchecked Sendable {
    var x: Double
    var y: Double
    var z: Double

    init(x: Double, y: Double, z: Double) {
        self.x = x
        self.y = y
        self.z = z
    }

    init?(json: Any?) {
        guard let o = json as? [String: Any],
              let x = MapaJSON.numero(o["x"]), let y = MapaJSON.numero(o["y"]), let z = MapaJSON.numero(o["z"]) else { return nil }
        self.init(x: x, y: y, z: z)
    }

    func json(base: [String: Any]? = nil) -> [String: Any] {
        var o: [String: Any] = base ?? [:]
        o["x"] = x
        o["y"] = y
        o["z"] = z
        return o
    }
}

struct AsientoDoc: @unchecked Sendable {
    var id: String
    var etiqueta: String
    var fila: String?
    var x: Double
    var y: Double
    var elevacion: Double?
    var posicion: Vec3D?
    var coord3d: Vec3D?
    /// Lo demás que trae la butaca (rotation, tier, rotation3d, levelId, metadata, visibility…), sin tocar.
    var resto: [String: Any]

    init(id: String, etiqueta: String, fila: String?, x: Double, y: Double, elevacion: Double? = nil,
         posicion: Vec3D? = nil, coord3d: Vec3D? = nil, resto: [String: Any] = [:]) {
        self.id = id
        self.etiqueta = etiqueta
        self.fila = fila
        self.x = x
        self.y = y
        self.elevacion = elevacion
        self.posicion = posicion
        self.coord3d = coord3d
        self.resto = resto
    }

    init?(json j: [String: Any]) {
        let id = MapaJSON.texto(j["id"])
        guard !MapaJSON.vacio(id), let x = MapaJSON.numero(j["x"]), let y = MapaJSON.numero(j["y"]) else { return nil }
        var resto = j
        for clave in ["id", "label", "row", "x", "y", "elevation", "position", "coord3d"] { resto.removeValue(forKey: clave) }
        self.id = id
        self.etiqueta = MapaJSON.texto(j["label"])
        let fila = j["row"] != nil ? MapaJSON.texto(j["row"]) : nil
        self.fila = (fila?.isEmpty ?? true) ? nil : fila
        self.x = x
        self.y = y
        self.elevacion = MapaJSON.numero(j["elevation"])
        self.posicion = Vec3D(json: j["position"])
        self.coord3d = Vec3D(json: j["coord3d"])
        self.resto = resto
    }

    func json(original: [String: Any]? = nil) -> [String: Any] {
        var o: [String: Any] = resto
        o["id"] = id
        o["label"] = etiqueta
        if let fila { o["row"] = fila }
        o["x"] = x
        o["y"] = y
        if let elevacion { o["elevation"] = elevacion }
        if let posicion { o["position"] = posicion.json() }
        if let coord3d { o["coord3d"] = coord3d.json() }
        return o
    }

    /// La fila con el valor que usa el motor cuando falta («A»).
    var filaOA: String { fila ?? "A" }
}

struct SeccionDoc: Identifiable, @unchecked Sendable {
    var id: String
    var nombre: String
    var slug: String
    var color: String
    var capacidad: Int?
    var bloqueada: Bool
    var nivelId: String?
    /// `shape.points`: el contorno dibujado (zonas de pie). `nil` si la zona se dibuja con sus butacas.
    var forma: [[Double]]?
    var formaResto: [String: Any]
    var asientos: [AsientoDoc]
    /// Lo demás de la sección (`blocks`, `priceRank`, `seatPitch`, `metadata`…), sin tocar.
    var resto: [String: Any]

    init(id: String, nombre: String, slug: String, color: String, capacidad: Int? = nil, bloqueada: Bool = false,
         nivelId: String? = nil, forma: [[Double]]? = nil, formaResto: [String: Any] = [:], asientos: [AsientoDoc] = [],
         resto: [String: Any] = [:]) {
        self.id = id
        self.nombre = nombre
        self.slug = slug
        self.color = color
        self.capacidad = capacidad
        self.bloqueada = bloqueada
        self.nivelId = nivelId
        self.forma = forma
        self.formaResto = formaResto
        self.asientos = asientos
        self.resto = resto
    }

    init?(json j: [String: Any]) {
        let id = MapaJSON.texto(j["id"])
        let slugCrudo = MapaJSON.texto(j["slug"])
        if MapaJSON.vacio(id) && MapaJSON.vacio(slugCrudo) { return nil }
        var resto = j
        for clave in ["id", "name", "slug", "color", "capacity", "locked", "levelId", "shape", "seats"] { resto.removeValue(forKey: clave) }
        self.id = MapaJSON.vacio(id) ? slugCrudo : id
        let nombre = MapaJSON.texto(j["name"])
        self.nombre = MapaJSON.vacio(nombre) ? (MapaJSON.vacio(slugCrudo) ? id : slugCrudo) : nombre
        self.slug = slugCrudo
        let color = MapaJSON.texto(j["color"])
        self.color = MapaJSON.vacio(color) ? "#8fa3b8" : color
        if let c = MapaJSON.entero(j["capacity"]), c > 0 { self.capacidad = c } else { self.capacidad = nil }
        self.bloqueada = MapaJSON.booleano(j["locked"])
        let nivel = MapaJSON.texto(j["levelId"])
        self.nivelId = MapaJSON.vacio(nivel) ? nil : nivel
        var puntos: [[Double]]? = nil
        var formaResto: [String: Any] = [:]
        if let forma = j["shape"] as? [String: Any] {
            formaResto = forma
            formaResto.removeValue(forKey: "points")
            if let lista = forma["points"] as? [Any] {
                var salida: [[Double]] = []
                salida.reserveCapacity(lista.count)
                for p in lista {
                    guard let par = p as? [Any], par.count >= 2,
                          let x = MapaJSON.numero(par[0]), let y = MapaJSON.numero(par[1]) else { continue }
                    salida.append([x, y])
                }
                puntos = salida
            }
        }
        self.forma = puntos
        self.formaResto = formaResto
        var asientos: [AsientoDoc] = []
        if let lista = j["seats"] as? [Any] {
            asientos.reserveCapacity(lista.count)
            for v in lista {
                guard let o = v as? [String: Any], let a = AsientoDoc(json: o) else { continue }
                asientos.append(a)
            }
        }
        self.asientos = asientos
        self.resto = resto
    }

    func json() -> [String: Any] {
        var o: [String: Any] = resto
        o["id"] = id
        o["name"] = nombre
        o["slug"] = slug
        o["color"] = color
        if let capacidad { o["capacity"] = capacidad }
        if bloqueada { o["locked"] = true }
        if let nivelId { o["levelId"] = nivelId }
        if let forma {
            var s: [String: Any] = formaResto
            s["points"] = forma
            o["shape"] = s
        }
        o["seats"] = asientos.map { (a: AsientoDoc) -> [String: Any] in a.json() }
        return o
    }

    /// Lugares de la zona: sus butacas, o el aforo si es de pie.
    var lugares: Int { asientos.isEmpty ? (capacidad ?? 0) : asientos.count }
    var conButacas: Bool { !asientos.isEmpty }

    /// Nivel de precio sugerido (1 = la zona más cara). Solo orienta; el precio real vive en cada evento.
    var nivelPrecio: Int? {
        get { MapaJSON.entero(resto["priceRank"]) }
        set {
            if let n = newValue { resto["priceRank"] = n } else { resto.removeValue(forKey: "priceRank") }
        }
    }

    /// Filas distintas de la zona.
    var filas: Int { Set(asientos.map { (a: AsientoDoc) -> String in a.filaOA }).count }

    /// Saca `blocks`: al cambiar las butacas, el dibujo por bloques ya no vale (igual que el motor web).
    mutating func soltarBloques() { resto.removeValue(forKey: "blocks") }
}

/// El escenario (`venue.stage`).
struct EscenarioDoc: Hashable {
    var x: Double
    var y: Double
    var ancho: Double
    var fondo: Double?
    var esCancha: Bool
    /// Pista de tierra (`surface: dirt`): se nombra «Pista» y no «Cancha».
    var esPista = false
}

struct MapaDoc: @unchecked Sendable {
    var secciones: [SeccionDoc]
    /// Todo lo de la raíz menos `sections`: `version`, `viewport`, `venue` (escala, escenario, niveles, pasillos)…
    var raiz: [String: Any]

    init(secciones: [SeccionDoc], raiz: [String: Any]) {
        self.secciones = secciones
        self.raiz = raiz
    }

    /// `nil` si el JSON no es un mapa (no trae `sections`).
    init?(json j: [String: Any]) {
        guard let lista = j["sections"] as? [Any] else { return nil }
        var secciones: [SeccionDoc] = []
        secciones.reserveCapacity(lista.count)
        for v in lista {
            guard let o = v as? [String: Any], let s = SeccionDoc(json: o) else { continue }
            secciones.append(s)
        }
        var raiz = j
        raiz.removeValue(forKey: "sections")
        self.secciones = secciones
        self.raiz = raiz
    }

    func json() -> [String: Any] {
        var o: [String: Any] = raiz
        o["sections"] = secciones.map { (s: SeccionDoc) -> [String: Any] in s.json() }
        if o["version"] == nil { o["version"] = 3 }
        return o
    }

    /// Para mandarlo al servidor: falla si algún número no es finito (JSONSerialization lanzaría una excepción de Objective-C).
    func datosJSON() throws -> Data {
        let objeto = json()
        guard JSONSerialization.isValidJSONObject(objeto) else {
            throw ApiError(
                codigo: 422, mensaje: "El mapa tiene un valor que no se puede guardar. Deshaz el último cambio.",
                mensajeServidor: nil, razon: "MAPA_INVALIDO", codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil)
        }
        return try JSONSerialization.data(withJSONObject: objeto)
    }

    private var venue: [String: Any] { (raiz["venue"] as? [String: Any]) ?? [:] }

    /// Pixeles del plano por metro (`venue.scale`); 40 si falta.
    var escala: Double {
        let e = MapaJSON.numero(venue["scale"]) ?? 0
        return e > 0 ? e : MotorMapa.escalaPorOmision
    }

    var escenario: EscenarioDoc? {
        guard let s = venue["stage"] as? [String: Any] else { return nil }
        guard let ancho = MapaJSON.numero(s["width"]) else { return nil }
        let clase = s["kind"] != nil ? MapaJSON.texto(s["kind"]).lowercased() : "stage"
        return EscenarioDoc(
            x: MapaJSON.numero(s["x"]) ?? 0, y: MapaJSON.numero(s["y"]) ?? 0, ancho: ancho,
            fondo: MapaJSON.numero(s["depth"]), esCancha: clase == "field",
            esPista: clase == "field" && MapaJSON.texto(s["surface"]).lowercased() == "dirt")
    }

    var primerNivel: String? {
        let niveles = venue["levels"] as? [Any]
        let primero = niveles?.first as? [String: Any]
        let id = MapaJSON.texto(primero?["id"])
        return MapaJSON.vacio(id) ? nil : id
    }

    /// Puntos de pasillos, obstáculos y escaleras (cuentan para las orillas del mapa).
    var puntosExtra: [[Double]] {
        var salida: [[Double]] = []
        for clave in ["aisles", "obstacles", "stairs"] {
            guard let lista = venue[clave] as? [Any] else { continue }
            for e in lista {
                guard let o = e as? [String: Any], let pts = o["points"] as? [Any] else { continue }
                for p in pts {
                    guard let par = p as? [Any], par.count >= 2,
                          let x = MapaJSON.numero(par[0]), let y = MapaJSON.numero(par[1]) else { continue }
                    salida.append([x, y])
                }
            }
        }
        return salida
    }

    var totalLugares: Int { secciones.reduce(0) { (suma: Int, s: SeccionDoc) -> Int in suma + s.lugares } }

    func seccion(id: String) -> SeccionDoc? {
        secciones.first { (s: SeccionDoc) -> Bool in s.id == id }
    }

    func indice(id: String) -> Int? {
        secciones.firstIndex { (s: SeccionDoc) -> Bool in s.id == id }
    }

    /// El mapa que se dibuja: ¿hay algo?
    var vacio: Bool { secciones.isEmpty }
}
