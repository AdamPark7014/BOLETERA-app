import Foundation

// Imprimir boletos desde el teléfono en una impresora térmica de la misma red. El servidor arma los bytes para cada modelo
// (`taquilla/impresion`); el teléfono solo los lleva a la impresora (`ImpresoraRed`) y avisa cómo acabó.

/// Una impresora dada de alta en la organización.
struct Impresora: Decodable, Identifiable, Equatable {
    let id: String
    let nombre: String
    let ubicacion: String?
    let host: String
    let puerto: Int
    let perfil: String
    let activa: Bool
    let predeterminada: Bool
    let ultimoError: String?

    /// El 9100 es el de siempre: solo se enseña cuando es otro.
    var direccion: String { return puerto == ImpresionReglas.puerto ? host : "\(host):\(puerto)" }
}

/// Un tipo de impresora del catálogo del servidor.
struct TipoDeImpresora: Decodable, Equatable {
    let clave: String
    let nombre: String
}

enum TipoDeImpresion: String {
    case boletos = "BOLETOS"
    case prueba = "PRUEBA"
}

/// Lo que contesta el servidor al pedir una impresión. `datos` es `nil` si ese papel ya salió (o pudo salir).
struct TrabajoDeImpresion: Decodable {
    struct Destino: Decodable {
        let host: String
        let puerto: Int
    }

    let id: String
    let estado: String
    let boletos: Int
    let impresora: Destino?
    let consultaEstado: Bool
    /// Se devuelve al avisar: un «no salió» atrasado no tapa el intento siguiente.
    var intento: Int?
    /// `JSONDecoder` lee el base64 solo.
    let datos: Data?
}

/// Un renglón de lo que ya se imprimió de una venta.
struct ImpresionHecha: Decodable {
    let tipo: String
    let estado: String
}

enum ImpresionReglas {
    static let puerto = 9100

    /// Quién da de alta o cambia impresoras: los mismos roles que acepta el servidor.
    static func puedeAdministrar(rol: String?) -> Bool {
        let roles: Set<String> = ["TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN", "VENUE_MANAGER", "ADMIN", "SUPER_ADMIN"]
        return roles.contains((rol ?? "").uppercased())
    }

    /// «192.168.1.50» o «192.168.1.50:9101» → dirección y puerto. `nil` si no se entiende; que sea de la red local lo decide el servidor.
    static func leerDireccion(_ texto: String) -> (host: String, puerto: Int)? {
        let partes: [Substring] = texto.trimmingCharacters(in: .whitespacesAndNewlines)
            .split(separator: ":", omittingEmptySubsequences: false)
        guard let host = partes.first, !host.isEmpty, partes.count <= 2 else { return nil }
        if host.contains(where: { (c: Character) -> Bool in c.isWhitespace || c == "/" }) { return nil }
        if partes.count == 1 { return (String(host), puerto) }
        guard let otro = Int(partes[1]), (1...65535).contains(otro) else { return nil }
        return (String(host), otro)
    }

    /// Cuántas veces salió ya el papel de los boletos (o pudo salir).
    static func veces(_ hechas: [ImpresionHecha]) -> Int {
        return hechas.filter { (h: ImpresionHecha) -> Bool in h.tipo == "BOLETOS" && h.estado != "FALLO" }.count
    }
}

/// Lo que `ImpresionModelo` necesita del servidor (aparte para probarlo sin red).
protocol ServidorDeImpresion {
    func impresoras() async throws -> [Impresora]
    func tiposDeImpresora() async throws -> [TipoDeImpresora]
    func guardarImpresora(id: String?, nombre: String, host: String, puerto: Int, perfil: String) async throws -> Impresora
    func hacerPredeterminada(impresoraId: String) async throws
    func quitarImpresora(id: String) async throws
    func prepararImpresion(
        llave: String, tipo: TipoDeImpresion, impresoraId: String, orderId: String?
    ) async throws -> TrabajoDeImpresion
    func avisarImpresion(_ trabajo: TrabajoDeImpresion, resultado: ResultadoDeImpresion) async throws
    func vecesImpresa(orderId: String) async throws -> Int
}

extension TaquillaServicio: ServidorDeImpresion {
    func impresoras() async throws -> [Impresora] {
        return try await api.get("taquilla/impresion/impresoras", como: [Impresora].self)
    }

    func tiposDeImpresora() async throws -> [TipoDeImpresora] {
        return try await api.get("taquilla/impresion/perfiles", como: [TipoDeImpresora].self)
    }

    func guardarImpresora(id: String?, nombre: String, host: String, puerto: Int, perfil: String) async throws -> Impresora {
        let cuerpo: [String: Any] = ["nombre": nombre, "host": host, "puerto": puerto, "perfil": perfil]
        let datos: Data
        if let id {
            datos = try await api.patch("taquilla/impresion/impresoras/\(id)", json: cuerpo)
        } else {
            datos = try await api.post("taquilla/impresion/impresoras", json: cuerpo)
        }
        return try api.decodificar(Impresora.self, de: datos)
    }

    func hacerPredeterminada(impresoraId: String) async throws {
        _ = try await api.patch("taquilla/impresion/impresoras/\(impresoraId)", json: ["predeterminada": true])
    }

    func quitarImpresora(id: String) async throws {
        _ = try await api.delete("taquilla/impresion/impresoras/\(id)")
    }

    func prepararImpresion(
        llave: String, tipo: TipoDeImpresion, impresoraId: String, orderId: String?
    ) async throws -> TrabajoDeImpresion {
        var cuerpo: [String: Any] = ["llave": llave, "tipo": tipo.rawValue, "impresoraId": impresoraId]
        if let orderId { cuerpo["orderId"] = orderId }
        return try await api.post("taquilla/impresion/trabajos", json: cuerpo, como: TrabajoDeImpresion.self)
    }

    func avisarImpresion(_ trabajo: TrabajoDeImpresion, resultado: ResultadoDeImpresion) async throws {
        var cuerpo: [String: Any] = ["estado": resultado.estado]
        if let intento = trabajo.intento { cuerpo["intento"] = intento }
        if let detalle = resultado.detalle { cuerpo["detalle"] = String(detalle.prefix(200)) }
        _ = try await api.post("taquilla/impresion/trabajos/\(trabajo.id)/resultado", json: cuerpo)
    }

    func vecesImpresa(orderId: String) async throws -> Int {
        let hechas = try await api.get(
            "taquilla/impresion/trabajos", consulta: ["orderId": orderId], como: [ImpresionHecha].self
        )
        return ImpresionReglas.veces(hechas)
    }
}
