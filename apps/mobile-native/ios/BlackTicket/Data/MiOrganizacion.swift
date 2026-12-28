import Foundation

// «Mi organización» desde Más: marca y tienda, artistas, promotores de un evento, abonos y membresías. Gemelo de `AdminOrganizacion.kt` y
// `AdminOrganizacionApi.kt` de Android. Cada módulo sale solo a los roles que el API acepta; el API vuelve a revisar cada llamada.

/// Los módulos de «Mi organización» que abre Más.
enum MiOrganizacionModulo: String, Identifiable {
    case marca, artistas, promotores, abonos
    var id: String { rawValue }
}

enum MiOrganizacion {
    private static func es(_ rol: String?, _ roles: Set<String>) -> Bool {
        roles.contains((rol ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased())
    }

    private static let administra: Set<String> = ["ADMIN", "SUPER_ADMIN"]
    private static func ve(_ rol: String?, _ modulo: String) -> Bool { modulosDe(rol).contains("admin." + modulo) }

    static func puedeEditarArtistas(_ rol: String?) -> Bool { es(rol, administra) }
    static func puedeEditarAbonos(_ rol: String?) -> Bool { es(rol, administra) }

    /// La plataforma puede mirar otra organización; los demás, solo la suya.
    static func puedeElegirOrganizacion(_ rol: String?) -> Bool { es(rol, ["SUPER_ADMIN"]) }

    private static func hay(_ org: String?) -> Bool { !(org ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    static func veMarca(_ rol: String?, org: String?) -> Bool { ve(rol, "marca") && (hay(org) || puedeElegirOrganizacion(rol)) }

    /// Artistas y promotores salen de la organización del token: sin una propia no hay nada que enseñar.
    static func veArtistas(_ rol: String?, org: String?) -> Bool { ve(rol, "artistas") && hay(org) }
    static func vePromotores(_ rol: String?, org: String?) -> Bool { ve(rol, "promotores") && hay(org) }
    static func veAbonos(_ rol: String?, org: String?) -> Bool { ve(rol, "abonos") && (hay(org) || puedeElegirOrganizacion(rol)) }

    /// `?organizationId=…` solo cuando la elegida no es la propia.
    static func consulta(propia: String?, elegida: String) -> String {
        if elegida.isEmpty || elegida == propia { return "" }
        return "?organizationId=\(AdminEventosServicio.enc(elegida))"
    }

    // MARK: Textos que se revisan igual en varias pantallas

    static func limpio(_ texto: String) -> String { texto.trimmingCharacters(in: .whitespacesAndNewlines) }

    static func coincide(_ texto: String, _ patron: String) -> Bool {
        texto.range(of: patron, options: [.regularExpression, .caseInsensitive]) != nil
    }

    static func correoValido(_ texto: String) -> Bool { coincide(limpio(texto), "^[^@\\s]+@[^@\\s]+\\.[^@\\s]{2,}$") }

    /// «1,500.50» → 1500.5; `nil` si no es un número escrito con dígitos.
    static func numero(_ texto: String) -> Double? {
        let t: String = limpio(texto).replacingOccurrences(of: ",", with: "")
        if !coincide(t, "^[0-9]+(\\.[0-9]*)?$") { return nil }
        return Double(t)
    }

    /// Solo dígitos y un punto: lo que se teclea en un precio.
    static func soloPrecio(_ texto: String) -> String {
        var conPunto = false
        var salida = ""
        for c in texto {
            if c >= "0" && c <= "9" { salida.append(c) }
            if c == "." && !conPunto {
                conPunto = true
                salida.append(c)
            }
        }
        return String(salida.prefix(11))
    }

    /// `slug-de-un-nombre`: sin acentos, en minúsculas y con guiones.
    static func slug(_ nombre: String) -> String {
        let plano: String = nombre.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "es_MX")).lowercased()
        let guiones: CharacterSet = CharacterSet(charactersIn: "-")
        let unido: String = plano.replacingOccurrences(of: "[^a-z0-9]+", with: "-", options: .regularExpression).trimmingCharacters(in: guiones)
        return String(unido.prefix(60)).trimmingCharacters(in: guiones)
    }

    static func cuantos(_ n: Int, _ uno: String, _ varios: String) -> String { "\(Formato.entero(n)) \(n == 1 ? uno : varios)" }
}

struct MiOrganizacionServicio {
    let red: RecintosRed

    static func de(_ api: ApiClient) -> MiOrganizacionServicio { MiOrganizacionServicio(red: RecintosRed.de(api)) }

    // `RecintosRed` no reintenta ni sin señal ni con un 503: repetir un alta crearía dos y una contraseña solo se ve una vez.
    @discardableResult
    private func pedir(_ metodo: String, _ ruta: String, _ json: [String: Any]? = nil) async throws -> Data {
        guard let json else { return try await red.pedir(metodo, ruta) }
        return try await red.pedir(metodo, ruta, cuerpo: try JSONSerialization.data(withJSONObject: json))
    }

    private func enc(_ s: String) -> String { AdminEventosServicio.enc(s) }

    func organizaciones() async throws -> [NegOrganizacion] {
        try NegOrganizacion.leer(try await pedir("GET", "platform/super/overview"))
    }

    func eventos() async throws -> [AdminEvento] {
        try JSONDecoder().decode(AdminListaEventos.self, from: try await pedir("GET", "admin/events")).eventos
    }

    // MARK: Marca y tienda

    func marca(_ org: String, propia: String?) async throws -> OrgMarcaLeida {
        let q: String = MiOrganizacion.consulta(propia: propia, elegida: org)
        async let tema: Data = pedir("GET", "admin/branding\(q)")
        async let contenido: Data = pedir("GET", "admin/site-content\(q)")
        async let ficha: Data = pedir("GET", "organization/\(enc(org))")
        return OrgMarcaLeida(
            tema: try OrgMarca.tema(try await tema), contenido: try OrgMarca.contenido(try await contenido),
            ficha: try OrgMarca.ficha(try await ficha))
    }

    /// Guarda solo lo que cambió, cada parte en su ruta. Si una falla después de que otra quedó, el mensaje dice cuál. Los textos se mandan
    /// sobre el contenido más reciente: esa ruta lo reemplaza todo y así no se pisa un cambio hecho mientras tanto desde el panel.
    func guardarMarca(_ org: String, propia: String?, _ original: OrgMarcaLeida, _ f: OrgMarcaEscrita) async throws {
        let q: String = MiOrganizacion.consulta(propia: propia, elegida: org)
        var hechos: [String] = []
        do {
            if let cuerpo = OrgMarca.cuerpoDeFicha(original.ficha, f) {
                try await pedir("PATCH", "organization/\(enc(org))", cuerpo)
                hechos.append("los datos de la organización")
            }
            if let cuerpo = OrgMarca.cuerpoDeTema(original.tema, f) {
                try await pedir("POST", "admin/branding\(q)", cuerpo)
                hechos.append("la marca")
            }
            if OrgMarca.cambios(original, f).contenido {
                let fresco: OrgContenido = try OrgMarca.contenido(try await pedir("GET", "admin/site-content\(q)"))
                try await pedir("POST", "admin/site-content\(q)", OrgMarca.cuerpoDeContenido(fresco, f))
            }
        } catch {
            if esCancelacion(error) || hechos.isEmpty { throw error }
            throw ApiError(
                codigo: 400, mensaje: "Se guardó \(hechos.joined(separator: " y ")), pero lo demás no. \(AdminErrores.mensaje(error))",
                mensajeServidor: nil, razon: nil, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil)
        }
    }

    // MARK: Artistas

    /// Sube la foto de un artista o el logo y devuelve la ruta que se guarda en su ficha. `uso`: «artista» o «logo».
    func subirImagen(_ uso: String, _ imagen: AdminEvImagen) async throws -> String {
        var cuerpo: [String: Any] = imagen.json
        cuerpo["use"] = uso
        let o = try JSONSerialization.jsonObject(with: try await pedir("POST", "admin/media/images", cuerpo)) as? [String: Any]
        guard let url = o?["url"] as? String, !url.isEmpty else { throw URLError(.cannotParseResponse) }
        return url
    }

    func artistas() async throws -> [OrgArtista] { try OrgArtistas.lista(try await pedir("GET", "artists")) }

    func crearArtista(_ f: OrgArtistaEscrito) async throws { try await pedir("POST", "artists", OrgArtistas.cuerpoNuevo(f)) }

    func editarArtista(_ original: OrgArtista, _ f: OrgArtistaEscrito) async throws {
        guard let cuerpo = OrgArtistas.cuerpoEditado(original, f) else { return }
        try await pedir("PATCH", "artists/\(enc(original.id))", cuerpo)
    }

    /// Solo uno sin eventos: con eventos el servidor responde 409.
    func borrarArtista(_ id: String) async throws { try await pedir("DELETE", "artists/\(enc(id))") }

    // MARK: Promotores de un evento

    func promotores(_ evento: String) async throws -> [OrgPromotor] {
        try OrgPromotores.lista(try await pedir("GET", "events/\(enc(evento))/promoters"))
    }

    /// La contraseña vuelve una sola vez. Con un fallo dudoso hay que mirar la lista y, si ya está, pedir una nueva.
    func darAcceso(_ evento: String, _ f: OrgPromotorEscrito) async throws -> OrgAcceso {
        try OrgPromotores.acceso(try await pedir("POST", "events/\(enc(evento))/promoters", OrgPromotores.cuerpo(f)))
    }

    func contrasenaNueva(_ evento: String, _ usuario: String) async throws -> OrgAcceso {
        try OrgPromotores.acceso(try await pedir("POST", "events/\(enc(evento))/promoters/\(enc(usuario))/password", [:]))
    }

    func quitarAcceso(_ evento: String, _ usuario: String) async throws {
        try await pedir("DELETE", "events/\(enc(evento))/promoters/\(enc(usuario))")
    }

    // MARK: Abonos

    private func rutaDeAbonos(_ org: String) -> String { "season/org/\(enc(org))" }
    private func rutaDeSocios(_ org: String) -> String { "memberships/organization/\(enc(org))" }

    func abonos(_ org: String) async throws -> [OrgAbono] { try OrgAbonos.lista(try await pedir("GET", rutaDeAbonos(org))) }

    func crearAbono(_ org: String, _ f: OrgAbonoEscrito) async throws { try await pedir("POST", rutaDeAbonos(org), OrgAbonos.cuerpoNuevo(f)) }

    func editarAbono(_ org: String, _ id: String, _ cuerpo: [String: Any]) async throws {
        try await pedir("PATCH", "\(rutaDeAbonos(org))/\(enc(id))", cuerpo)
    }

    // MARK: Membresías

    func planes(_ org: String) async throws -> [OrgPlan] { try OrgPlanes.lista(try await pedir("GET", "\(rutaDeSocios(org))/plans")) }

    func cifras(_ org: String) async throws -> OrgCifrasDeSocios { try OrgPlanes.cifras(try await pedir("GET", "\(rutaDeSocios(org))/metrics")) }

    func crearPlan(_ org: String, _ f: OrgPlanEscrito) async throws { try await pedir("POST", "\(rutaDeSocios(org))/plans", OrgPlanes.cuerpo(f)) }

    /// No cobra: deja constancia de un cobro hecho por fuera. Solo con quien ya tiene cuenta.
    func altaDeSocio(_ org: String, plan: String, correo: String) async throws {
        try await pedir("POST", "\(rutaDeSocios(org))/members", ["planId": plan, "userEmail": MiOrganizacion.limpio(correo).lowercased()])
    }
}
