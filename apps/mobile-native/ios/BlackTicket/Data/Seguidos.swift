import Foundation
import Observation

// Seguir artistas y recintos (paridad con la tienda web y con Android, 20-12-2026). La regla de negocio vive en la API; aquí solo se
// piden y se leen sus respuestas.
//
//   GET    me/follows                → { items: [{ kind, targetId, followedAt, target: { id, name, slug, image | city } }] }
//   GET    me/follows/events         → { items: [{ id, slug, title, startsAt, venue, city, because }] }   (próximas fechas de lo que sigues)
//   GET    me/follows/:kind/:id      → { following, followers }
//   POST   me/follows/:kind/:id      → { following: true, followers }
//   DELETE me/follows/:kind/:id      → { following: false }
//
// `kind` es ARTIST o VENUE. Todo es de la cuenta: sin sesión no se sigue a nadie (se invita a entrar).

/// A quién se puede seguir desde la app; `rawValue` es el `kind` que espera la API.
enum TipoSeguido: String, Equatable {
    case artista = "ARTIST"
    case recinto = "VENUE"
}

/// Cómo está el botón «Seguir» de un artista o recinto. `seguidores` es `nil` si la API no lo dijo.
struct EstadoSeguir: Equatable {
    var siguiendo: Bool
    var seguidores: Int?
}

/// A quién sigue la persona (`GET me/follows`).
struct Seguido: Identifiable, Equatable {
    let tipo: TipoSeguido
    let id: String
    let nombre: String
    let slug: String?
    /// Foto del artista.
    let imagen: String?
    /// Ciudad del recinto.
    let ciudad: String?
}

/// Una fecha próxima de alguien a quien se sigue (`GET me/follows/events`). `porque` es el nombre de a quién sigue.
struct FechaDeSeguido: Identifiable, Equatable {
    let id: String
    let slug: String
    let titulo: String
    let inicio: String?
    let recinto: String?
    let ciudad: String?
    let porque: String?
    /// Zona horaria IANA del evento (`timezone`): la hora se lee en ella. `nil`: la de México.
    var zonaHorariaId: String? = nil
}

/// Un «Avísame cuando abra la venta» de la persona (`GET me/sale-alerts`).
struct AvisoDeVentaPropio: Identifiable, Equatable {
    let eventId: String
    let slug: String
    let titulo: String
    let inicio: String?
    /// Cuándo abre la venta, si se sabe.
    let abreVenta: String?
    /// La venta ya abrió: ya se puede comprar.
    let ventaAbierta: Bool

    var id: String { eventId }
}

enum ReglasDeSeguir {

    /// `me/follows/ARTIST/:id`, con el id codificado por si trae caracteres raros.
    static func ruta(_ tipo: TipoSeguido, id: String) -> String {
        "me/follows/\(tipo.rawValue)/\(segmento(id))"
    }

    private static func segmento(_ texto: String) -> String {
        let limpio = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? limpio
    }

    /// Respuesta de `GET`, `POST` o `DELETE me/follows/:kind/:id`. Un texto roto no tira la pantalla: queda «sin seguir».
    static func estado(_ datos: Data) -> EstadoSeguir {
        guard let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else {
            return EstadoSeguir(siguiendo: false, seguidores: nil)
        }
        return EstadoSeguir(siguiendo: (o["following"] as? Bool) ?? false, seguidores: entero(o["followers"]))
    }

    /// «1 seguidor», «2,310 seguidores»; `nil` si no hay cifra o es cero (no se enseña un «0 seguidores»).
    static func textoDeSeguidores(_ n: Int?) -> String? {
        guard let n, n > 0 else { return nil }
        return n == 1 ? "1 seguidor" : "\(Formato.entero(n)) seguidores"
    }

    static func titulo(siguiendo: Bool) -> String { siguiendo ? "Siguiendo" : "Seguir" }

    static func etiquetaAccesible(siguiendo: Bool, nombre: String) -> String {
        siguiendo ? "Dejar de seguir a \(nombre)" : "Seguir a \(nombre)"
    }

    /// A quién sigue (`GET me/follows`). Lo mal formado se omite.
    static func seguidos(_ datos: Data) -> [Seguido] {
        guard let raiz = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let items = raiz["items"] as? [Any] else { return [] }
        return items.compactMap { (crudo: Any) -> Seguido? in
            guard let o = crudo as? [String: Any],
                  let tipo = TipoSeguido(rawValue: texto(o["kind"]) ?? ""),
                  let t = o["target"] as? [String: Any],
                  let id = texto(o["targetId"]) ?? texto(t["id"]),
                  let nombre = texto(t["name"]) else { return nil }
            return Seguido(tipo: tipo, id: id, nombre: nombre, slug: texto(t["slug"]), imagen: texto(t["image"]), ciudad: texto(t["city"]))
        }
    }

    /// Las próximas fechas (`GET me/follows/events`). Lo mal formado se omite.
    static func fechas(_ datos: Data) -> [FechaDeSeguido] {
        guard let raiz = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let items = raiz["items"] as? [Any] else { return [] }
        return items.compactMap { (crudo: Any) -> FechaDeSeguido? in
            guard let o = crudo as? [String: Any], let id = texto(o["id"]), let titulo = texto(o["title"]) else { return nil }
            return FechaDeSeguido(
                id: id, slug: texto(o["slug"]) ?? id, titulo: titulo, inicio: texto(o["startsAt"]),
                recinto: texto(o["venue"]), ciudad: texto(o["city"]), porque: texto(o["because"]),
                zonaHorariaId: texto(o["timezone"])
            )
        }
    }

    /// Los avisos de venta puestos (`GET me/sale-alerts`). Lo mal formado se omite.
    static func avisos(_ datos: Data) -> [AvisoDeVentaPropio] {
        guard let raiz = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let items = raiz["items"] as? [Any] else { return [] }
        return items.compactMap { (crudo: Any) -> AvisoDeVentaPropio? in
            guard let o = crudo as? [String: Any], let eventId = texto(o["eventId"]),
                  let e = o["event"] as? [String: Any], let titulo = texto(e["title"]) else { return nil }
            return AvisoDeVentaPropio(
                eventId: eventId, slug: texto(e["slug"]) ?? eventId, titulo: titulo, inicio: texto(e["startsAt"]),
                abreVenta: texto(e["salesStartAt"]), ventaAbierta: (o["saleOpen"] as? Bool) ?? false
            )
        }
    }

    /// El id que trae `GET discovery/venues/:slug`.
    static func idDeRecinto(_ datos: Data) -> String? {
        guard let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else { return nil }
        return texto(o["id"])
    }

    private static func texto(_ valor: Any?) -> String? {
        guard let t = valor as? String else { return nil }
        let limpio = t.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.isEmpty ? nil : limpio
    }

    private static func entero(_ valor: Any?) -> Int? {
        // Un `true` de JSON también es un NSNumber: se distingue por su tipo, no por su valor (así `1` seguidor sí cuenta).
        if let n = valor as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() { return n.intValue }
        return nil
    }
}

extension ApiComprador {
    func estadoDeSeguir(_ tipo: TipoSeguido, id: String) async throws -> EstadoSeguir {
        ReglasDeSeguir.estado(try await api.get(ReglasDeSeguir.ruta(tipo, id: id)))
    }

    func seguir(_ tipo: TipoSeguido, id: String) async throws -> EstadoSeguir {
        ReglasDeSeguir.estado(try await api.post(ReglasDeSeguir.ruta(tipo, id: id)))
    }

    func dejarDeSeguir(_ tipo: TipoSeguido, id: String) async throws -> EstadoSeguir {
        ReglasDeSeguir.estado(try await api.delete(ReglasDeSeguir.ruta(tipo, id: id)))
    }

    func seguidos() async throws -> [Seguido] {
        ReglasDeSeguir.seguidos(try await api.get("me/follows"))
    }

    func fechasDeSeguidos() async throws -> [FechaDeSeguido] {
        ReglasDeSeguir.fechas(try await api.get("me/follows/events"))
    }

    func avisosPropios() async throws -> [AvisoDeVentaPropio] {
        ReglasDeSeguir.avisos(try await api.get("me/sale-alerts"))
    }

    /// El id del recinto, que el API pide para seguirlo, a partir de su slug (la ficha vieja no lo traía). `nil` si no se pudo.
    func idDeRecinto(slug: String) async -> String? {
        guard let datos = try? await api.get("discovery/venues/\(Self.segmento(slug))", auth: false) else { return nil }
        return ReglasDeSeguir.idDeRecinto(datos)
    }
}

/// El botón «Seguir» de un artista o recinto: lee si ya lo sigue, lo sigue y lo deja de seguir. Un solo toque, sin confirmación (se
/// deshace con otro toque).
@MainActor
@Observable
final class SeguirModelo {
    private(set) var estado = EstadoSeguir(siguiendo: false, seguidores: nil)
    private(set) var trabajando = false
    /// Lo último que hay que decirle a la persona (un error, o que entre a su cuenta).
    private(set) var mensaje: String?
    @ObservationIgnored private var clave: String?

    func cargar(_ tipo: TipoSeguido, id: String, api: ApiComprador) async {
        let nueva = tipo.rawValue + ":" + id
        if clave != nueva {
            clave = nueva
            estado = EstadoSeguir(siguiendo: false, seguidores: nil)
            mensaje = nil
        }
        // El estado es de la cuenta: sin sesión no hay nada que leer (el botón sigue ahí y, al tocarlo, invita a entrar).
        guard api.api.tieneSesion else { return }
        do {
            let leido = try await api.estadoDeSeguir(tipo, id: id)
            if clave == nueva { estado = leido }
        } catch {
            // Sin señal el botón queda como estaba; el POST/DELETE es idempotente.
        }
    }

    func alternar(_ tipo: TipoSeguido, id: String, api: ApiComprador) async {
        guard !trabajando else { return }
        guard api.api.tieneSesion else {
            mensaje = "Entra a tu cuenta para seguir."
            Haptica.aviso()
            return
        }
        trabajando = true
        mensaje = nil
        defer { trabajando = false }
        do {
            let antes = estado
            let nuevo: EstadoSeguir
            if antes.siguiendo {
                nuevo = try await api.dejarDeSeguir(tipo, id: id)
            } else {
                nuevo = try await api.seguir(tipo, id: id)
            }
            estado = EstadoSeguir(siguiendo: nuevo.siguiendo, seguidores: nuevo.seguidores ?? antes.seguidores)
            if nuevo.siguiendo { Haptica.exito() } else { Haptica.toque(.light) }
        } catch {
            if esCancelacion(error) { return }
            mensaje = mensajeDe(error)
            Haptica.error()
        }
    }
}
