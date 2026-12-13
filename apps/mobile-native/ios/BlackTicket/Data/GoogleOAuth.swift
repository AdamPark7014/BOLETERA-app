import Foundation

// Entrar con Google en iOS SIN el SDK de Google: OAuth 2.0 con PKCE (RFC 7636) sobre `ASWebAuthenticationSession`.
// Aquí solo está lo que se puede probar sin ventanas ni red: armar la dirección de Google, leer lo que regresa y
// armar el canje del código por el ID token. La ventana y la llamada a Google están en `UI/Auth/ProveedoresSociales`.
//
// Google no pide secreto para un cliente «iOS»: el código se canjea con el `code_verifier` de PKCE.

/// Lo que se manda a Google y lo que hay que recordar para cuando regrese la persona.
struct SolicitudGoogle: Equatable {
    var url: URL
    /// Se manda en el canje del código (`code_verifier`). Nunca se imprime.
    var verificador: String
    /// Debe volver igual en la respuesta (protege contra una respuesta ajena).
    var estado: String
    /// Esquema del regreso (`com.googleusercontent.apps.<id>`): lo que escucha `ASWebAuthenticationSession`.
    var esquema: String
    /// `redirect_uri` completo: se manda en el canje, idéntico al de la solicitud.
    var redireccion: String
}

/// Lo que regresó Google por el esquema personalizado.
enum RegresoGoogle: Equatable {
    case codigo(String)
    /// La persona no aceptó o cerró la ventana de Google.
    case cancelado
    case falla(String)
}

enum GoogleOAuth {

    static let direccionAutorizar = "https://accounts.google.com/o/oauth2/v2/auth"
    static let direccionToken = URL(string: "https://oauth2.googleapis.com/token")!
    static let alcances = "openid email profile"
    private static let sufijoDelCliente = ".apps.googleusercontent.com"
    static let prefijoDelEsquema = "com.googleusercontent.apps."
    static let rutaDeRegreso = "/oauth2redirect"

    /// El cliente de iOS al revés: `123-abc.apps.googleusercontent.com` → `com.googleusercontent.apps.123-abc`.
    /// `nil` si el identificador no tiene la forma de un cliente de Google (vacío, sin configurar).
    static func esquema(clientId: String) -> String? {
        let id = clientId.trimmingCharacters(in: .whitespacesAndNewlines)
        guard id.hasSuffix(sufijoDelCliente) else { return nil }
        let numero = String(id.dropLast(sufijoDelCliente.count))
        guard !numero.isEmpty else { return nil }
        return prefijoDelEsquema + numero
    }

    /// `com.googleusercontent.apps.<id>:/oauth2redirect`, el `redirect_uri` que Google acepta para un cliente de iOS.
    static func redireccion(clientId: String) -> String? {
        esquema(clientId: clientId).map { $0 + ":" + rutaDeRegreso }
    }

    /// Para esconder el botón sin llamar a nada: ¿hay un cliente con forma válida?
    static func estaConfigurado(clientId: String) -> Bool {
        esquema(clientId: clientId) != nil
    }

    /// Codifica un valor de consulta o de formulario: solo se dejan sin cambio las letras, los números y `-._~`.
    /// Así un `+` o un `/` del nonce nunca se leen como otra cosa.
    static func codificar(_ valor: String) -> String {
        valor.addingPercentEncoding(withAllowedCharacters: caracteresLibres) ?? valor
    }

    private static let caracteresLibres: CharacterSet = {
        var conjunto = CharacterSet.alphanumerics
        conjunto.insert(charactersIn: "-._~")
        return conjunto
    }()

    /// Arma la dirección de Google para abrir en `ASWebAuthenticationSession`.
    /// `nonce`: el del servidor, TAL CUAL (Google lo copia en el ID token y el servidor lo compara).
    static func armarSolicitud(clientId: String, nonce: String, verificador: String, estado: String) -> SolicitudGoogle? {
        guard let esquemaDeRegreso = esquema(clientId: clientId), let direccionDeRegreso = redireccion(clientId: clientId) else { return nil }
        let parametros: [(String, String)] = [
            ("client_id", clientId.trimmingCharacters(in: .whitespacesAndNewlines)),
            ("redirect_uri", direccionDeRegreso),
            ("response_type", "code"),
            ("scope", alcances),
            ("code_challenge", CriptoSocial.desafioPkce(verificador: verificador)),
            ("code_challenge_method", "S256"),
            ("state", estado),
            ("nonce", nonce),
        ]
        let consulta = parametros.map { "\($0.0)=\(codificar($0.1))" }.joined(separator: "&")
        guard let url = URL(string: direccionAutorizar + "?" + consulta) else { return nil }
        return SolicitudGoogle(
            url: url, verificador: verificador, estado: estado, esquema: esquemaDeRegreso, redireccion: direccionDeRegreso
        )
    }

    /// Lee el regreso: `…:/oauth2redirect?code=…&state=…` o `?error=access_denied`.
    static func leerRegreso(_ url: URL, estadoEsperado: String) -> RegresoGoogle {
        guard let partes = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            return .falla("No pudimos entrar con Google. Inténtalo de nuevo.")
        }
        var valores: [String: String] = [:]
        for elemento in partes.queryItems ?? [] {
            if let valor = elemento.value { valores[elemento.name] = valor }
        }
        if let error = valores["error"], !error.isEmpty {
            // «access_denied»: la persona tocó Cancelar en la pantalla de Google. No es un error que mostrar.
            return error == "access_denied" ? .cancelado : .falla("No pudimos entrar con Google. Inténtalo de nuevo.")
        }
        guard valores["state"] == estadoEsperado else {
            return .falla("No pudimos verificar tu cuenta de Google. Inténtalo de nuevo.")
        }
        guard let codigo = valores["code"], !codigo.isEmpty else {
            return .falla("No pudimos entrar con Google. Inténtalo de nuevo.")
        }
        return .codigo(codigo)
    }

    /// Cuerpo `application/x-www-form-urlencoded` del canje en `https://oauth2.googleapis.com/token`.
    static func cuerpoDelCanje(clientId: String, codigo: String, solicitud: SolicitudGoogle) -> Data {
        let parametros: [(String, String)] = [
            ("client_id", clientId.trimmingCharacters(in: .whitespacesAndNewlines)),
            ("code", codigo),
            ("code_verifier", solicitud.verificador),
            ("grant_type", "authorization_code"),
            ("redirect_uri", solicitud.redireccion),
        ]
        return Data(parametros.map { "\($0.0)=\(codificar($0.1))" }.joined(separator: "&").utf8)
    }

    /// El `id_token` de la respuesta del canje (`{ access_token, id_token, … }`), o `nil` si no vino.
    static func leerIdToken(_ datos: Data) -> String? {
        guard let objeto = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let token = objeto["id_token"] as? String, !token.isEmpty else { return nil }
        return token
    }
}
