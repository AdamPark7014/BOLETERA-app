import Foundation

// Marca y tienda: tres partes, cada una en su ruta. La marca (`admin/branding`), los textos de la portada (`admin/site-content`, que
// REEMPLAZA todo el contenido) y los datos de la organización (`organization/:id`). Gemelo de `AdminMarca.kt` de Android.

struct OrgTema: Equatable {
    let color: String
    let logo: String
    let subdominio: String
}

struct OrgContenido: Equatable {
    let titular: String
    let subtitulo: String
    let whatsapp: String
    let foto: String?
    /// El contenido completo como llegó, para devolverlo entero al guardar.
    let crudo: Data
}

struct OrgFicha: Equatable {
    let nombre: String
    let descripcion: String
    let sitio: String
    let correo: String
    let telefono: String
}

struct OrgMarcaLeida: Equatable {
    let tema: OrgTema
    let contenido: OrgContenido
    let ficha: OrgFicha
}

struct OrgMarcaEscrita: Equatable {
    var color: String
    var logo: String
    var subdominio: String
    var titular: String
    var subtitulo: String
    var whatsapp: String
    var nombre: String
    var descripcion: String
    var sitio: String
    var correo: String
    var telefono: String

    init(_ m: OrgMarcaLeida) {
        color = m.tema.color
        logo = m.tema.logo
        subdominio = m.tema.subdominio
        titular = m.contenido.titular
        subtitulo = m.contenido.subtitulo
        whatsapp = m.contenido.whatsapp
        nombre = m.ficha.nombre
        descripcion = m.ficha.descripcion
        sitio = m.ficha.sitio
        correo = m.ficha.correo
        telefono = m.ficha.telefono
    }
}

struct OrgCambiosDeMarca: Equatable {
    let tema: Bool
    let contenido: Bool
    let ficha: Bool
    var hay: Bool { tema || contenido || ficha }
}

struct OrgColor: Equatable, Identifiable {
    let nombre: String
    let hex: String
    var id: String { hex }
}

enum OrgMarca {
    static let colorPorOmision = "#171717"
    /// Lo que la tienda enseña cuando no se escribe nada.
    static let titularPorOmision = "Vive la emoción en vivo"
    static let subtituloPorOmision = "Boletos oficiales para conciertos, festivales y deportes en todo México. Precio final con cargos incluidos."
    static let maximoTitular = 70
    static let maximoSubtitulo = 160

    /// Oscuros y de buen contraste con letra blanca.
    static let sugeridos: [OrgColor] = [
        OrgColor(nombre: "Negro", hex: "#171717"), OrgColor(nombre: "Rojo", hex: "#B3261E"), OrgColor(nombre: "Vino", hex: "#7A1F3D"),
        OrgColor(nombre: "Naranja", hex: "#C2410C"), OrgColor(nombre: "Dorado", hex: "#8A6A00"), OrgColor(nombre: "Verde", hex: "#1B6E3E"),
        OrgColor(nombre: "Azul", hex: "#1D4ED8"), OrgColor(nombre: "Morado", hex: "#6D28D9"),
    ]

    private static let reservados: Set<String> = [
        "www", "admin", "api", "app", "apps", "taquilla", "boletos", "tienda", "panel", "portero", "acceso", "puerta", "auth", "login",
        "cuenta", "cuentas", "mail", "correo", "smtp", "static", "cdn", "assets", "media", "docs", "status", "monitor", "soporte", "ayuda",
        "help", "blog", "pagos", "pago", "checkout", "staging", "dev", "test", "demo", "ia", "blackticket", "black-ticket", "root",
        "administrador", "superadmin", "webhook", "webhooks",
    ]

    // MARK: Leer

    static func tema(_ datos: Data) throws -> OrgTema {
        let o: [String: Any] = try OrgLectura.objeto(datos)
        return OrgTema(
            color: color(AdminEvJSON.texto(o, "primaryColor")) ?? colorPorOmision, logo: AdminEvJSON.texto(o, "logoUrl"),
            subdominio: AdminEvJSON.texto(o, "subdomain"))
    }

    static func contenido(_ datos: Data) throws -> OrgContenido {
        let o: [String: Any] = try OrgLectura.objeto(datos)
        return OrgContenido(
            titular: AdminEvJSON.texto(o, "heroHeadline"), subtitulo: AdminEvJSON.texto(o, "heroSubcopy"),
            whatsapp: AdminEvJSON.texto(o, "supportWhatsapp"),
            foto: OrgLectura.siHay(AdminEvJSON.texto(AdminEvJSON.lista(o, "heroSlides").first, "url")), crudo: datos)
    }

    static func ficha(_ datos: Data) throws -> OrgFicha {
        let o: [String: Any] = try OrgLectura.objeto(datos)
        return OrgFicha(
            nombre: AdminEvJSON.texto(o, "name"), descripcion: AdminEvJSON.texto(o, "description"), sitio: AdminEvJSON.texto(o, "website"),
            correo: AdminEvJSON.texto(o, "email"), telefono: AdminEvJSON.texto(o, "phone"))
    }

    // MARK: Revisar

    /// «#abc», «abc» o «#aabbcc» → «#AABBCC»; `nil` si no es un color.
    static func color(_ texto: String) -> String? {
        var t: String = MiOrganizacion.limpio(texto)
        if t.hasPrefix("#") { t.removeFirst() }
        if t.count == 3 { t = t.map { (c: Character) -> String in "\(c)\(c)" }.joined() }
        return MiOrganizacion.coincide(t, "^[0-9a-f]{6}$") ? "#" + t.uppercased() : nil
    }

    /// Como lo guarda el servidor: solo dígitos con lada de país; `nil` si no parece un teléfono.
    static func whatsapp(_ texto: String) -> String? {
        var d: String = Facturacion.soloDigitos(texto, 20)
        if d.count == 10 { d = "52" + d }
        if d.count == 13 && d.hasPrefix("521") { d = "52" + d.dropFirst(3) }
        return (11...15).contains(d.count) ? d : nil
    }

    /// «+52 222 123 4567».
    static func whatsappLegible(_ digitos: String) -> String {
        let d: [Character] = Array(digitos)
        guard d.count == 12, digitos.hasPrefix("52") else { return "+" + digitos }
        return "+52 \(String(d[2..<5])) \(String(d[5..<8])) \(String(d[8...]))"
    }

    /// `direccionGuardada`: la que ya tiene la tienda no se revisa (no se manda si no cambia); si no, una organización con un nombre
    /// hoy reservado no podía guardar ni el color.
    static func faltas(_ f: OrgMarcaEscrita, direccionGuardada: String = "") -> [String: String] {
        var e: [String: String] = [:]
        if color(f.color) == nil { e["color"] = "El color va como #RRGGBB, por ejemplo #B3261E." }
        let logo: String = MiOrganizacion.limpio(f.logo)
        let logoBien: Bool = logo.range(of: "^(https://[^\\s\"'<>]+|/[^/\\s\"'<>][^\\s\"'<>]*)$", options: .regularExpression) != nil
        if !logo.isEmpty && (logo.count > 1000 || !logoBien) { e["logo"] = "El logo va como un enlace que empiece con https://." }
        let sub: String = MiOrganizacion.limpio(f.subdominio).lowercased()
        if !sub.isEmpty && sub != direccionGuardada {
            if !MiOrganizacion.coincide(sub, "^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$") {
                e["subdominio"] = "De 3 a 40 letras minúsculas, números o guiones, sin empezar ni terminar en guion."
            } else if reservados.contains(sub) {
                e["subdominio"] = "Ese nombre está reservado: elige otro."
            }
        }
        if MiOrganizacion.limpio(f.titular).count > maximoTitular { e["titular"] = "Cabe en \(maximoTitular) letras." }
        if MiOrganizacion.limpio(f.subtitulo).count > maximoSubtitulo { e["subtitulo"] = "Cabe en \(maximoSubtitulo) letras." }
        if !MiOrganizacion.limpio(f.whatsapp).isEmpty && whatsapp(f.whatsapp) == nil {
            e["whatsapp"] = "Escribe 10 dígitos o el número con lada de país."
        }
        let nombre: String = MiOrganizacion.limpio(f.nombre)
        if nombre.isEmpty { e["nombre"] = "Pon el nombre de la organización." } else if nombre.count > 500 { e["nombre"] = "Es demasiado largo." }
        if MiOrganizacion.limpio(f.descripcion).count > 500 { e["descripcion"] = "Cabe en 500 letras." }
        let sitio: String = MiOrganizacion.limpio(f.sitio)
        if !sitio.isEmpty && !MiOrganizacion.coincide(sitio, "^https?://\\S+$") { e["sitio"] = "Va como un enlace que empiece con https://." }
        if !MiOrganizacion.limpio(f.correo).isEmpty && !MiOrganizacion.correoValido(f.correo) { e["correo"] = "Revisa el correo." }
        if MiOrganizacion.limpio(f.telefono).count > 500 { e["telefono"] = "Es demasiado largo." }
        return e
    }

    // MARK: Mandar solo lo que cambió

    static func cambios(_ m: OrgMarcaLeida, _ f: OrgMarcaEscrita) -> OrgCambiosDeMarca {
        let c: OrgContenido = m.contenido
        let deWhatsapp: Bool = (whatsapp(f.whatsapp) ?? MiOrganizacion.limpio(f.whatsapp)) != (whatsapp(c.whatsapp) ?? c.whatsapp)
        // Un color a medio escribir también es un cambio: así el botón se enciende y dice qué falta.
        let deColor: Bool = (color(f.color) ?? f.color) != m.tema.color
        return OrgCambiosDeMarca(
            tema: deColor || cuerpoDeTema(m.tema, f) != nil,
            contenido: deWhatsapp || MiOrganizacion.limpio(f.titular) != c.titular || MiOrganizacion.limpio(f.subtitulo) != c.subtitulo,
            ficha: cuerpoDeFicha(m.ficha, f) != nil)
    }

    /// Vacío borra el logo o el subdominio. `nil` = nada que mandar.
    static func cuerpoDeTema(_ t: OrgTema, _ f: OrgMarcaEscrita) -> [String: Any]? {
        var o: [String: Any] = [:]
        if let nuevo = color(f.color), nuevo != t.color { o["primaryColor"] = nuevo }
        let logo: String = MiOrganizacion.limpio(f.logo)
        if logo != t.logo { o["logoUrl"] = logo }
        let sub: String = MiOrganizacion.limpio(f.subdominio).lowercased()
        if sub != t.subdominio { o["subdomain"] = sub }
        return o.isEmpty ? nil : o
    }

    /// El contenido que llegó, intacto, con solo el titular, el subtítulo y el WhatsApp cambiados. Vacío los quita.
    static func cuerpoDeContenido(_ c: OrgContenido, _ f: OrgMarcaEscrita) throws -> [String: Any] {
        var o: [String: Any] = try OrgLectura.objeto(c.crudo)
        func poner(_ clave: String, _ valor: String) {
            if valor.isEmpty { o.removeValue(forKey: clave) } else { o[clave] = valor }
        }
        poner("heroHeadline", MiOrganizacion.limpio(f.titular))
        poner("heroSubcopy", MiOrganizacion.limpio(f.subtitulo))
        poner("supportWhatsapp", whatsapp(f.whatsapp) ?? "")
        return ["siteContent": o]
    }

    /// Un dato opcional vaciado se manda como `null`. `nil` = nada que mandar.
    static func cuerpoDeFicha(_ a: OrgFicha, _ f: OrgMarcaEscrita) -> [String: Any]? {
        var o: [String: Any] = [:]
        let nombre: String = MiOrganizacion.limpio(f.nombre)
        if nombre != a.nombre { o["name"] = nombre }
        func opcional(_ clave: String, _ escrito: String, _ viejo: String) {
            if MiOrganizacion.limpio(escrito) != viejo { o[clave] = AdminEvJSON.valorONulo(escrito) }
        }
        opcional("description", f.descripcion, a.descripcion)
        opcional("website", f.sitio, a.sitio)
        opcional("email", f.correo, a.correo)
        opcional("phone", f.telefono, a.telefono)
        return o.isEmpty ? nil : o
    }

    /// Cambiar o quitar una dirección que ya existía rompe los enlaces compartidos; ponerla por primera vez, no.
    static func rompeEnlaces(_ t: OrgTema, _ f: OrgMarcaEscrita) -> Bool {
        !t.subdominio.isEmpty && MiOrganizacion.limpio(f.subdominio).lowercased() != t.subdominio
    }
}
