import Foundation

// Las reglas del catálogo de artistas y de los promotores de un evento. Gemelo de `AdminCatalogo.kt` de Android.

/// Una respuesta que no es lo que se pidió es un error: enseñarla como «no hay nada» sería mentir.
enum OrgLectura {
    static func filas(_ datos: Data) throws -> [[String: Any]] {
        let crudo: Any? = try? JSONSerialization.jsonObject(with: datos)
        let o: [String: Any]? = crudo as? [String: Any]
        guard let lista = (crudo as? [Any]) ?? (o?["data"] as? [Any]) ?? (o?["items"] as? [Any]) else { throw CocoaError(.coderInvalidValue) }
        return lista.compactMap { (e: Any) -> [String: Any]? in e as? [String: Any] }
    }

    static func objeto(_ datos: Data) throws -> [String: Any] {
        guard let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else { throw CocoaError(.coderInvalidValue) }
        return o
    }

    static func siHay(_ texto: String) -> String? { texto.isEmpty ? nil : texto }
}

// MARK: Artistas

struct OrgArtista: Equatable, Identifiable {
    let id: String
    let nombre: String
    let genero: String
    let bio: String
    let imagen: String
    let sitio: String
    let instagram: String
    let spotify: String
    let eventos: Int
    let proximos: Int

    /// El API solo borra a quien no está en ningún evento.
    var sePuedeBorrar: Bool { eventos == 0 }

    var resumen: String {
        let agenda: String
        if eventos == 0 {
            agenda = "Sin eventos"
        } else if proximos > 0 {
            agenda = MiOrganizacion.cuantos(proximos, "evento próximo", "eventos próximos")
        } else {
            agenda = MiOrganizacion.cuantos(eventos, "evento pasado", "eventos pasados")
        }
        return genero.isEmpty ? agenda : "\(genero) · \(agenda)"
    }
}

struct OrgArtistaEscrito: Equatable {
    var nombre = ""
    var genero = ""
    var bio = ""
    var imagen = ""
    var sitio = ""
    var instagram = ""
    var spotify = ""

    init() {}

    init(_ a: OrgArtista?) {
        guard let a else { return }
        nombre = a.nombre
        genero = a.genero
        bio = a.bio
        imagen = a.imagen
        sitio = a.sitio
        instagram = a.instagram
        spotify = a.spotify
    }
}

private struct OrgCampo {
    let clave: String
    let nuevo: String
    let viejo: String
}

enum OrgArtistas {
    static func lista(_ datos: Data) throws -> [OrgArtista] {
        try OrgLectura.filas(datos).compactMap { (a: [String: Any]) -> OrgArtista? in
            let id: String = AdminEvJSON.texto(a, "id")
            if id.isEmpty { return nil }
            return OrgArtista(
                id: id, nombre: AdminEvJSON.texto(a, "name"), genero: AdminEvJSON.texto(a, "genre"), bio: AdminEvJSON.texto(a, "bio"),
                imagen: AdminEvJSON.texto(a, "image"), sitio: AdminEvJSON.texto(a, "website"), instagram: AdminEvJSON.texto(a, "instagram"),
                spotify: AdminEvJSON.texto(a, "spotify"), eventos: AdminEvJSON.entero(a, "eventCount") ?? 0,
                proximos: AdminEvJSON.entero(a, "upcomingCount") ?? 0)
        }
    }

    static func filtrar(_ lista: [OrgArtista], _ texto: String) -> [OrgArtista] {
        lista.filter { (a: OrgArtista) -> Bool in AdminTexto.coincide(a.nombre, texto) || AdminTexto.coincide(a.genero, texto) }
    }

    private static let enlace = "^(https?://\\S+|/\\S*)$"

    /// Los mismos límites que revisa el API; vacío = se puede mandar.
    static func faltas(_ f: OrgArtistaEscrito) -> [String: String] {
        var e: [String: String] = [:]
        let n: Int = MiOrganizacion.limpio(f.nombre).count
        if n < 2 || n > 80 { e["nombre"] = "El nombre va de 2 a 80 letras." }
        if MiOrganizacion.limpio(f.genero).count > 40 { e["genero"] = "El género cabe en 40 letras." }
        if MiOrganizacion.limpio(f.bio).count > 2000 { e["bio"] = "La biografía cabe en 2,000 letras." }
        for (clave, valor) in ["imagen": f.imagen, "sitio": f.sitio, "spotify": f.spotify] {
            let t: String = MiOrganizacion.limpio(valor)
            if !t.isEmpty && (t.count > 300 || !MiOrganizacion.coincide(t, enlace)) { e[clave] = "Va como un enlace que empiece con https://." }
        }
        let ig: String = MiOrganizacion.limpio(f.instagram)
        let esUsuario: Bool = MiOrganizacion.coincide(ig, "^@?[a-z0-9._]{1,30}$")
        if !ig.isEmpty && !esUsuario && (ig.count > 300 || !MiOrganizacion.coincide(ig, enlace)) {
            e["instagram"] = "Escribe @usuario o el enlace de su perfil."
        }
        return e
    }

    private static func campos(_ f: OrgArtistaEscrito, _ a: OrgArtista?) -> [OrgCampo] {
        [
            OrgCampo(clave: "genre", nuevo: MiOrganizacion.limpio(f.genero), viejo: a?.genero ?? ""),
            OrgCampo(clave: "bio", nuevo: MiOrganizacion.limpio(f.bio), viejo: a?.bio ?? ""),
            OrgCampo(clave: "image", nuevo: MiOrganizacion.limpio(f.imagen), viejo: a?.imagen ?? ""),
            OrgCampo(clave: "website", nuevo: MiOrganizacion.limpio(f.sitio), viejo: a?.sitio ?? ""),
            OrgCampo(clave: "instagram", nuevo: MiOrganizacion.limpio(f.instagram), viejo: a?.instagram ?? ""),
            OrgCampo(clave: "spotify", nuevo: MiOrganizacion.limpio(f.spotify), viejo: a?.spotify ?? ""),
        ]
    }

    static func cuerpoNuevo(_ f: OrgArtistaEscrito) -> [String: Any] {
        var o: [String: Any] = ["name": MiOrganizacion.limpio(f.nombre)]
        for c in campos(f, nil) where !c.nuevo.isEmpty { o[c.clave] = c.nuevo }
        return o
    }

    /// Solo lo que cambió; un dato vaciado viaja como texto vacío (el API lo guarda sin dato). `nil` = nada que mandar.
    static func cuerpoEditado(_ a: OrgArtista, _ f: OrgArtistaEscrito) -> [String: Any]? {
        var o: [String: Any] = [:]
        let nombre: String = MiOrganizacion.limpio(f.nombre)
        if nombre != a.nombre { o["name"] = nombre }
        for c in campos(f, a) where c.nuevo != c.viejo { o[c.clave] = c.nuevo }
        return o.isEmpty ? nil : o
    }
}

// MARK: Promotores de un evento

struct OrgPromotor: Equatable, Identifiable {
    /// El id de su cuenta.
    let id: String
    let correo: String
    let nombre: String
    let ultimoAcceso: String?
    let desde: String?
    let quitado: Bool

    var resumen: String {
        if quitado { return "Se le quitó este evento" }
        guard let ultimoAcceso else { return "Todavía no entra" }
        return "Entró \(Formato.fechaHora(ultimoAcceso))"
    }
}

struct OrgPromotorEscrito: Equatable {
    var correo = ""
    var nombre = ""
    var apellido = ""
    var clave = ""

    init() {}

    init(_ p: OrgPromotor?) {
        guard let p else { return }
        correo = p.correo
        if p.nombre == p.correo { return }
        let partes: [Substring] = p.nombre.split(separator: " ", maxSplits: 1)
        nombre = partes.first.map { (s: Substring) -> String in String(s) } ?? ""
        apellido = partes.count > 1 ? String(partes[1]) : ""
    }
}

/// El acceso recién dado. La contraseña solo existe aquí, una vez; `nil` si ya tenía cuenta y solo se le sumó el evento.
struct OrgAcceso: Equatable, CustomStringConvertible, CustomDebugStringConvertible {
    let correo: String
    let clave: String?

    // Nunca se imprime la contraseña por accidente.
    var description: String { "OrgAcceso" }
    var debugDescription: String { description }
}

enum OrgPromotores {
    /// Los que siguen con acceso primero; los quitados al final, para poder volver a darles el evento.
    static func lista(_ datos: Data) throws -> [OrgPromotor] {
        try OrgLectura.filas(datos).compactMap { (p: [String: Any]) -> OrgPromotor? in
            let id: String = AdminEvJSON.texto(p, "id")
            if id.isEmpty { return nil }
            let correo: String = AdminEvJSON.texto(p, "email")
            let nombre: String = [AdminEvJSON.texto(p, "firstName"), AdminEvJSON.texto(p, "lastName")]
                .filter { (s: String) -> Bool in !s.isEmpty }.joined(separator: " ")
            return OrgPromotor(
                id: id, correo: correo, nombre: nombre.isEmpty ? correo : nombre,
                ultimoAcceso: OrgLectura.siHay(AdminEvJSON.texto(p, "lastLogin")), desde: OrgLectura.siHay(AdminEvJSON.texto(p, "grantedAt")),
                quitado: !AdminEvJSON.texto(p, "revokedAt").isEmpty)
        }
        .sorted { (a: OrgPromotor, b: OrgPromotor) -> Bool in
            a.quitado == b.quitado ? a.nombre.localizedCaseInsensitiveCompare(b.nombre) == .orderedAscending : !a.quitado
        }
    }

    static func faltas(_ f: OrgPromotorEscrito) -> [String: String] {
        var e: [String: String] = [:]
        if !MiOrganizacion.correoValido(f.correo) { e["correo"] = "Escribe un correo válido." }
        if MiOrganizacion.limpio(f.nombre).count < 2 { e["nombre"] = "Escribe el nombre del promotor." }
        if !f.clave.isEmpty && f.clave.count < 10 { e["clave"] = "Lleva al menos 10 caracteres. Vacía, se genera una." }
        return e
    }

    static func cuerpo(_ f: OrgPromotorEscrito) -> [String: Any] {
        var o: [String: Any] = ["email": MiOrganizacion.limpio(f.correo).lowercased(), "firstName": MiOrganizacion.limpio(f.nombre)]
        let apellido: String = MiOrganizacion.limpio(f.apellido)
        if !apellido.isEmpty { o["lastName"] = apellido }
        if !f.clave.isEmpty { o["password"] = f.clave }
        return o
    }

    static func acceso(_ datos: Data) throws -> OrgAcceso {
        let o: [String: Any] = try OrgLectura.objeto(datos)
        // Tal cual llega: recortarla daría una contraseña que no entra.
        let clave: String = (o["password"] as? String) ?? ""
        return OrgAcceso(correo: AdminEvJSON.texto(o, "email"), clave: OrgLectura.siHay(clave))
    }

    static func mensaje(_ a: OrgAcceso, evento: String) -> String {
        let inicio = "Ya tienes acceso como promotor de «\(evento)» en Black Ticket.\nCorreo: \(a.correo)"
        guard let clave = a.clave else { return inicio + "\nEntra con tu contraseña de siempre." }
        return inicio + "\nContraseña: \(clave)\nCámbiala al entrar."
    }

    /// Los próximos primero, del más cercano al más lejano, y los diez pasados más recientes.
    static func eventos(_ lista: [AdminEvento], texto: String, ahora: Date) -> (proximos: [AdminEvento], pasados: [AdminEvento]) {
        let proximos: [AdminEvento] = AdminEventosLogica.visibles(lista, proximos: true, texto: texto, ahora: ahora)
        let pasados: [AdminEvento] = AdminEventosLogica.visibles(lista, proximos: false, texto: texto, ahora: ahora)
        return (proximos, Array(pasados.prefix(10)))
    }
}
