import SwiftUI

/// Páginas legales de la web pública: la app las enseña en su propia pantalla (`PaginaLegalView`), nunca las copia.
/// Gemela de `ui/comun/Enlaces.kt` de Android.
enum Legal {
    static let rutaTerminos = "/terminos"
    static let rutaPrivacidad = "/privacidad"

    static func url(_ ruta: String) -> URL {
        let base = Configuracion.webBase.absoluteString.trimmingSlash()
        return URL(string: base + ruta) ?? Configuracion.webBase
    }

    static var terminos: URL { url(rutaTerminos) }
    static var privacidad: URL { url(rutaPrivacidad) }
}

/// Página legal que se abre en una hoja de la app (`PaginaLegalView`).
enum PaginaLegal: String, Identifiable {
    case terminos, privacidad

    var id: String { rawValue }

    var url: URL { self == .terminos ? Legal.terminos : Legal.privacidad }

    var titulo: String { self == .terminos ? "Términos de uso" : "Aviso de privacidad" }

    /// Para un enlace tocado dentro de un texto: ¿cuál de las dos es?
    static func de(_ url: URL) -> PaginaLegal? {
        for pagina in [PaginaLegal.terminos, .privacidad] {
            let nuestra = pagina.url
            if url.user == nil, url.scheme == nuestra.scheme, url.host == nuestra.host, url.port == nuestra.port,
               url.path.trimmingSlash() == nuestra.path { return pagina }
        }
        return nil
    }
}

/// Soporte: el correo y el WhatsApp salen de `Info.plist` (`SOPORTE_EMAIL`, `SOPORTE_WHATSAPP`), que a su vez toman
/// el valor de los ajustes de compilación. Sin configurar, el correo es un marcador y el WhatsApp no se ofrece.
enum Soporte {
    static let correoDeRespaldo = "soporte@dominio.mx"

    static var email: String {
        let texto = valor("SOPORTE_EMAIL")
        return texto.isEmpty ? correoDeRespaldo : texto
    }

    /// Solo dígitos, con lada de país y sin «+»; vacío = no hay WhatsApp.
    static var whatsapp: String { valor("SOPORTE_WHATSAPP").filter { $0.isASCII && $0.isNumber } }

    private static func valor(_ clave: String) -> String {
        let texto = (Bundle.main.object(forInfoDictionaryKey: clave) as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return texto.hasPrefix("$(") ? "" : texto
    }

    /// `mailto:` con destinatario, asunto y texto ya escritos.
    static func urlCorreo(para: String, asunto: String, cuerpo: String) -> URL? {
        var c = URLComponents()
        c.scheme = "mailto"
        c.path = para
        c.queryItems = [URLQueryItem(name: "subject", value: asunto), URLQueryItem(name: "body", value: cuerpo)]
        return c.url
    }

    /// WhatsApp con el mensaje ya escrito.
    static func urlWhatsApp(digitos: String, mensaje: String) -> URL? {
        var c = URLComponents()
        c.scheme = "https"
        c.host = "wa.me"
        c.path = "/" + digitos.filter { $0.isASCII && $0.isNumber }
        c.queryItems = [URLQueryItem(name: "text", value: mensaje)]
        return c.url
    }

    /// Correo prellenado para pedir la baja de la cuenta a mano. Es la salida cuando la app no puede reconfirmar la
    /// identidad (`DELETE /auth/me` pide contraseña o Apple/Google y no hay forma de dársela).
    static func urlBajaDeCuenta(nombre: String?, correo: String?) -> URL? {
        var cuerpo = "Quiero eliminar mi cuenta de Black Ticket y mis datos.\n\n"
        cuerpo += "Correo de la cuenta: \(correo ?? "(sin correo)")\n"
        if let nombre, !nombre.trimmingCharacters(in: .whitespaces).isEmpty { cuerpo += "Nombre: \(nombre)\n" }
        cuerpo += "\nEntiendo que no se puede deshacer."
        return urlCorreo(para: email, asunto: "Baja de mi cuenta de Black Ticket", cuerpo: cuerpo)
    }
}

/// «+525512345678» → «+52 551 234 5678». Si no tiene 10 dígitos al final, se deja tal cual.
func formatoCelularMx(_ crudo: String) -> String {
    let d = crudo.filter { $0.isASCII && $0.isNumber }
    guard d.count >= 10 else { return crudo }
    let n = String(d.suffix(10))
    let a = n.prefix(3), b = n.dropFirst(3).prefix(3), c = n.suffix(4)
    return "+52 \(a) \(b) \(c)"
}
