import Foundation

// Recintos y mapas desde el teléfono (agente M-RECINTOS). Aquí viven los modelos de la lista, del flujo de publicación y de las
// plantillas. La regla de negocio vive en el API: la app solo enseña lo que contesta y manda lo que la persona pide.
// Gemelo web: `apps/admin/app/(platform)/venues/**` y `LayoutPublishPanel.tsx`.

/// En qué paso está el mapa de un recinto, con los nombres de la web: Borrador, En revisión, Publicado, Archivo.
enum EstadoMapaRecinto: String, CaseIterable {
    case sinMapa
    case borrador
    case revision
    case publicado
    case archivo

    /// `publishStatus` del API: DRAFT, IN_REVIEW, PUBLISHED, ARCHIVED. Cualquier otra cosa (o nada) es «sin mapa».
    init(servidor: String?) {
        switch (servidor ?? "").uppercased() {
        case "DRAFT": self = .borrador
        case "IN_REVIEW": self = .revision
        case "PUBLISHED": self = .publicado
        case "ARCHIVED": self = .archivo
        default: self = .sinMapa
        }
    }

    var titulo: String {
        switch self {
        case .sinMapa: return "Sin mapa"
        case .borrador: return "Borrador"
        case .revision: return "En revisión"
        case .publicado: return "Publicado"
        case .archivo: return "Archivo"
        }
    }

    /// Una frase que dice qué significa y qué sigue.
    var ayuda: String {
        switch self {
        case .sinMapa: return "Todavía no tiene mapa. Créalo con una plantilla, una descripción o la foto de un plano."
        case .borrador: return "Lo estás armando. Todavía no se puede usar en un evento publicado."
        case .revision: return "Espera la revisión. Si hay que cambiar algo, regrésalo a borrador."
        case .publicado: return "Es el mapa que ven los compradores en los eventos que lo usan."
        case .archivo: return "Ya no se usa. Puedes restaurar una versión anterior."
        }
    }
}

/// Un recinto de la lista (`GET admin/venues`), con lo justo para la tarjeta.
struct RecintoResumen: Identifiable, Hashable {
    let id: String
    var nombre: String
    var ciudad: String
    var direccion: String
    var capacidad: Int
    var layoutId: String?
    var version: Int
    var estado: EstadoMapaRecinto
    var zonas: Int
    var eventos: Int
    /// `updatedAt` del mapa tal cual lo manda el API: sirve de llave para la miniatura guardada en el disco.
    var actualizado: String

    var tieneMapa: Bool { layoutId != nil && zonas > 0 && estado != .sinMapa }

    /// «Puebla, Puebla» o la dirección si no hay ciudad.
    var lugar: String {
        if !ciudad.isEmpty { return ciudad }
        return direccion
    }

    static func desde(_ j: [String: Any]) -> RecintoResumen? {
        let id = MapaJSON.texto(j["id"])
        if MapaJSON.vacio(id) { return nil }
        let nombre = MapaJSON.texto(j["name"])
        let layouts = (j["layouts"] as? [Any]) ?? []
        let primero = layouts.first as? [String: Any]
        let cuenta = primero?["_count"] as? [String: Any]
        let zonas = MapaJSON.entero(cuenta?["sections"]) ?? 0
        let layoutId = primero.flatMap { (p: [String: Any]) -> String? in
            let t = MapaJSON.texto(p["id"])
            return MapaJSON.vacio(t) ? nil : t
        }
        var estado = EstadoMapaRecinto(servidor: primero.map { (p: [String: Any]) -> String in MapaJSON.texto(p["publishStatus"]) })
        if layoutId == nil || zonas == 0 { estado = .sinMapa }
        let ciudad = [MapaJSON.texto(j["city"]), MapaJSON.texto(j["state"])]
            .filter { (t: String) -> Bool in !MapaJSON.vacio(t) }
            .joined(separator: ", ")
        return RecintoResumen(
            id: id,
            nombre: MapaJSON.vacio(nombre) ? "Recinto sin nombre" : nombre,
            ciudad: ciudad,
            direccion: MapaJSON.texto(j["address"]),
            capacidad: MapaJSON.entero(j["totalCapacity"]) ?? 0,
            layoutId: layoutId,
            version: MapaJSON.entero(primero?["version"]) ?? 1,
            estado: estado,
            zonas: zonas,
            eventos: MapaJSON.entero((j["_count"] as? [String: Any])?["events"]) ?? 0,
            actualizado: MapaJSON.texto(primero?["updatedAt"])
        )
    }

    /// Lista completa: descarta lo que no trae `id` y ordena por nombre.
    static func lista(_ datos: Data) throws -> [RecintoResumen] {
        let crudo = try JSONSerialization.jsonObject(with: datos)
        var arreglo: [Any] = []
        if let a = crudo as? [Any] {
            arreglo = a
        } else if let o = crudo as? [String: Any] {
            arreglo = (o["data"] as? [Any]) ?? (o["items"] as? [Any]) ?? (o["venues"] as? [Any]) ?? []
        }
        let recintos: [RecintoResumen] = arreglo.compactMap { (v: Any) -> RecintoResumen? in
            guard let o = v as? [String: Any] else { return nil }
            return RecintoResumen.desde(o)
        }
        return recintos.sorted { (a: RecintoResumen, b: RecintoResumen) -> Bool in
            a.nombre.localizedCaseInsensitiveCompare(b.nombre) == .orderedAscending
        }
    }
}

/// Las plantillas del motor (`from-template`). «Vacío» no es una plantilla del mapa: es crear el recinto sin mapa.
enum PlantillaRecinto: String, CaseIterable, Identifiable {
    case arena
    case theater
    case stadium
    case festival

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .arena: return "Arena"
        case .theater: return "Teatro"
        case .stadium: return "Estadio"
        case .festival: return "Festival"
        }
    }

    var detalle: String {
        switch self {
        case .arena: return "Escenario al centro del fondo y gradas alrededor."
        case .theater: return "Platea, palcos y balcón frente al escenario."
        case .stadium: return "Cancha al centro y tribunas por niveles."
        case .festival: return "Escenario abierto con zonas de pie y áreas con lugar."
        }
    }

    var icono: String {
        switch self {
        case .arena: return "ph_microphone_stage"
        case .theater: return "ph_mask_happy"
        case .stadium: return "ph_soccer_ball"
        case .festival: return "ph_confetti"
        }
    }

    /// El aforo con el que se propone empezar; la persona lo cambia.
    var capacidadSugerida: Int {
        switch self {
        case .arena: return 8_000
        case .theater: return 1_200
        case .stadium: return 30_000
        case .festival: return 5_000
        }
    }
}

enum LimitesRecinto {
    /// El API acepta de 20 a 120,000 lugares (`from-plan`).
    static let minLugares = 20
    static let maxLugares = 120_000
    /// El API rechaza un plano cuyo texto base64 pase de 7,000,000 de caracteres (unos 5 MB).
    static let maxBase64 = 7_000_000

    static func capacidadValida(_ n: Int) -> Bool { n >= minLugares && n <= maxLugares }
}

// MARK: Flujo Borrador → Revisión → Publicado → Archivo

struct VersionMapa: Identifiable, Hashable {
    let id: String
    var version: Int
    var estado: EstadoMapaRecinto
    var etiqueta: String
    var creadoPor: String
    var fecha: String

    static func desde(_ j: [String: Any]) -> VersionMapa? {
        let id = MapaJSON.texto(j["id"])
        if MapaJSON.vacio(id) { return nil }
        let etiqueta = MapaJSON.texto(j["label"])
        return VersionMapa(
            id: id,
            version: MapaJSON.entero(j["version"]) ?? 0,
            estado: EstadoMapaRecinto(servidor: MapaJSON.texto(j["publishStatus"])),
            etiqueta: MapaJSON.vacio(etiqueta) ? "Versión \(MapaJSON.entero(j["version"]) ?? 0)" : etiqueta,
            creadoPor: MapaJSON.texto(j["createdBy"]),
            fecha: MapaJSON.texto(j["createdAt"])
        )
    }
}

/// `GET venues/:id/layout/workflow` y la respuesta de cada paso del flujo.
struct FlujoMapa: Hashable {
    var layoutId: String
    var version: Int
    var estado: EstadoMapaRecinto
    var publicadoEn: String
    var enviadoARevision: String
    /// Hay boletos vendidos de eventos que usan este mapa: no se puede archivar ni restaurar una versión.
    var ventasBloqueadas: Bool
    var boletosVendidos: Int
    var eventosLigados: Int
    var versiones: [VersionMapa]

    static func desde(_ datos: Data) throws -> FlujoMapa {
        guard let j = try JSONSerialization.jsonObject(with: datos) as? [String: Any] else {
            throw URLError(.cannotParseResponse)
        }
        return desde(j)
    }

    static func desde(_ j: [String: Any]) -> FlujoMapa {
        let versiones: [VersionMapa] = ((j["snapshots"] as? [Any]) ?? []).compactMap { (v: Any) -> VersionMapa? in
            guard let o = v as? [String: Any] else { return nil }
            return VersionMapa.desde(o)
        }
        return FlujoMapa(
            layoutId: MapaJSON.texto(j["layoutId"]),
            version: MapaJSON.entero(j["version"]) ?? 1,
            estado: EstadoMapaRecinto(servidor: MapaJSON.texto(j["publishStatus"])),
            publicadoEn: MapaJSON.texto(j["publishedAt"]),
            enviadoARevision: MapaJSON.texto(j["reviewSubmittedAt"]),
            ventasBloqueadas: MapaJSON.booleano(j["salesLocked"]),
            boletosVendidos: MapaJSON.entero(j["soldTicketCount"]) ?? 0,
            eventosLigados: MapaJSON.entero(j["linkedEventCount"]) ?? 0,
            versiones: versiones
        )
    }
}

/// Lo que se puede hacer con el mapa según su paso y las ventas. Una sola función para que la pantalla y las pruebas
/// digan lo mismo que la web (`LayoutPublishPanel.tsx`).
enum AccionFlujo: String, Hashable {
    case enviarARevision
    case publicar
    case volverABorrador
    case archivar

    var titulo: String {
        switch self {
        case .enviarARevision: return "Enviar a revisión"
        case .publicar: return "Publicar mapa"
        case .volverABorrador: return "Volver a borrador"
        case .archivar: return "Archivar"
        }
    }

    /// Ruta del API: `venues/:id/layout/<ruta>`.
    var ruta: String {
        switch self {
        case .enviarARevision: return "submit-review"
        case .publicar: return "publish-map"
        case .volverABorrador: return "revert-draft"
        case .archivar: return "archive"
        }
    }

    /// Publicar y archivar cambian lo que ven los compradores: pasan por una hoja de confirmación.
    var pideConfirmacion: Bool { self == .publicar || self == .archivar }

    static func disponibles(estado: EstadoMapaRecinto, ventasBloqueadas: Bool) -> [AccionFlujo] {
        switch estado {
        case .borrador: return [.enviarARevision, .publicar]
        case .revision: return [.publicar, .volverABorrador]
        case .publicado: return ventasBloqueadas ? [] : [.archivar]
        case .archivo, .sinMapa: return []
        }
    }
}

/// Un recinto que la persona va a crear (`POST admin/venues`). El mapa se crea después, desde la pantalla del recinto.
struct RecintoBorrador {
    var nombre: String = ""
    var direccion: String = ""
    var ciudad: String = ""
    var estado: String = ""
    /// El aforo aproximado, tal cual se escribe; vacío = 0 (el mapa lo define después).
    var aforo: String = ""

    private static func limpio(_ t: String) -> String { t.trimmingCharacters(in: .whitespacesAndNewlines) }

    var nombreLimpio: String { Self.limpio(nombre) }
    /// El API pide nombre, dirección, ciudad y estado (`POST admin/venues`); el aforo es un número desde 0.
    var valido: Bool {
        nombreLimpio.count >= 2 && !Self.limpio(direccion).isEmpty && !Self.limpio(ciudad).isEmpty && !Self.limpio(estado).isEmpty
            && aforoNumero != nil
    }

    var aforoNumero: Int? {
        let digitos = aforo.filter { (c: Character) -> Bool in c.isNumber }
        if digitos.isEmpty { return 0 }
        guard let n = Int(digitos), n >= 0, n <= LimitesRecinto.maxLugares else { return nil }
        return n
    }

    func json() -> [String: Any] {
        [
            "name": nombreLimpio,
            "address": Self.limpio(direccion),
            "city": Self.limpio(ciudad),
            "state": Self.limpio(estado),
            "totalCapacity": aforoNumero ?? 0,
        ]
    }
}
