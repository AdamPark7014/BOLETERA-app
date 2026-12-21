import Foundation

// Versión mínima de la app (API `GET app/config?platform=ios&version=`). Gemelo de `data/VersionDeApp.kt` (Android).
//
// Con claves del QR y contratos que cambian, una app vieja no debe seguir operando: UPDATE_REQUIRED cierra el paso con
// «Actualiza Black Ticket» y manda a la tienda; UPDATE_AVAILABLE solo avisa, sin estorbar. Sin señal o con una respuesta
// rara NO se bloquea nada: lo guardado en el teléfono (los boletos y su QR) debe seguir sirviendo.

enum EstadoDeVersion: Equatable {
    /// Al día, sin respuesta o sin señal: la app sigue como siempre.
    case ok
    /// Hay una versión nueva; se avisa sin estorbar y la persona decide.
    case disponible(mensaje: String, urlTienda: String, version: String?)
    /// Esta versión ya no puede operar: pantalla de actualizar, sin salida.
    case obligatoria(mensaje: String, urlTienda: String)
}

enum VersionDeApp {
    /// Una pregunta cada 30 min como mucho (al abrir la app y al volver a ella).
    static let comprobarCadaSegundos: TimeInterval = 30 * 60

    static let mensajeObligatoria = "Hay una versión nueva de Black Ticket. Actualiza la app para seguir."
    static let mensajeDisponible = "Hay una versión nueva de Black Ticket."

    /// Si el API no trae la dirección de la ficha (`APP_STORE_URL_IOS` sin poner), se abre la búsqueda de la App Store.
    static let urlDeRespaldo = "itms-apps://search.itunes.apple.com/WebObjects/MZSearch.woa/wa/search?media=software&term=Black%20Ticket"

    /// La versión de esta app (`CFBundleShortVersionString`).
    static var versionActual: String {
        let v: String? = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String
        return (v?.isEmpty == false ? v : nil) ?? "1.0.0"
    }

    /// La dirección de la ficha en la App Store: la que manda el API o, si no hay (o no es una dirección), la de respaldo.
    static func urlDeTienda(_ storeUrl: String?) -> String {
        let texto: String = (storeUrl ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let valida: Bool = texto.hasPrefix("https://") || texto.hasPrefix("http://") || texto.hasPrefix("itms-apps://")
        return valida ? texto : urlDeRespaldo
    }

    private static func limpio(_ texto: String?) -> String? {
        guard let t = texto?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty, t != "null" else { return nil }
        return t
    }

    /// Lee la respuesta de `app/config`. Cualquier cosa rara es `.ok`: nunca bloquea por un error de lectura.
    static func parsear(_ datos: Data) -> EstadoDeVersion {
        guard let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else { return .ok }
        let plataformas: [String: Any]? = o["platforms"] as? [String: Any]
        let ios: [String: Any]? = plataformas?["ios"] as? [String: Any]
        let tienda: String = urlDeTienda(ios?["storeUrl"] as? String)
        let ultima: String? = limpio(ios?["latestVersion"] as? String)
        let mensaje: String? = limpio(o["message"] as? String)
        switch o["status"] as? String {
        case "UPDATE_REQUIRED":
            return .obligatoria(mensaje: mensaje ?? mensajeObligatoria, urlTienda: tienda)
        case "UPDATE_AVAILABLE":
            return .disponible(mensaje: mensaje ?? mensajeDisponible, urlTienda: tienda, version: ultima)
        default:
            return .ok
        }
    }

    /// ¿Toca volver a preguntar? La primera vez siempre; después, pasados `comprobarCadaSegundos`.
    static func tocaPreguntar(ultima: Date?, ahora: Date) -> Bool {
        guard let ultima else { return true }
        return ahora.timeIntervalSince(ultima) >= comprobarCadaSegundos
    }

    /// El aviso suave se oculta si la persona ya lo cerró para ESA versión nueva (una versión aún más nueva vuelve a avisar).
    static func avisoVisible(_ estado: EstadoDeVersion, cerrada: String?) -> (mensaje: String, urlTienda: String, version: String?)? {
        guard case let .disponible(mensaje, url, version) = estado else { return nil }
        if (version ?? "?") == cerrada { return nil }
        return (mensaje, url, version)
    }
}

/// Lo que el servidor dice de los botones de «Continuar con…» (`social` de `GET app/config`: solo booleanos, nunca los
/// identificadores). Regla de Adam y del coordinador (20-12-2026): `false` = el botón se esconde; `true` = sale; y SIN el
/// dato (un servidor anterior que no manda `social`, una respuesta rara, o sin respuesta de red) = sale: ese servidor puede
/// tener Google y Apple bien configurados. Si al intentar el servidor contesta 503 `SOCIAL_LOGIN_NOT_CONFIGURED`, entonces
/// sí se esconde y se dice «Entra con tu correo».
struct ConfigSocial: Equatable {
    /// `nil` = el servidor no lo dijo.
    var google: Bool?
    var apple: Bool?

    /// Un servidor que no manda `social`: no dice nada de ninguno.
    static let sinDato = ConfigSocial(google: nil, apple: nil)

    func dice(_ proveedor: ProveedorSocial) -> Bool? {
        proveedor == .google ? google : apple
    }
}

extension VersionDeApp {
    /// Lee `social` de la respuesta de `app/config`. `nil` solo si lo recibido ni siquiera es un objeto JSON (no hay respuesta
    /// que valga: se queda lo último que se supo). Un objeto sin `social`, o con valores que no son booleanos, deja ese dato
    /// en `nil` (no lo dijo).
    static func parsearSocial(_ datos: Data) -> ConfigSocial? {
        guard let objeto = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else { return nil }
        guard let social = objeto["social"] as? [String: Any] else { return .sinDato }
        return ConfigSocial(google: social["google"] as? Bool, apple: social["apple"] as? Bool)
    }
}

extension ApiClient {
    /// Pregunta al API qué proveedores sociales dice atender. Es pública (sin sesión): sirve en la pantalla de Entrar. `nil`
    /// sin señal o con un error del servidor.
    func configSocial(version: String = VersionDeApp.versionActual) async -> ConfigSocial? {
        let consulta: [String: String?] = ["platform": "ios", "version": version]
        guard let datos = try? await get("app/config", consulta: consulta, auth: false) else { return nil }
        return VersionDeApp.parsearSocial(datos)
    }
}

extension ApiComprador {
    /// Pregunta qué versión mínima pide el API. `nil` sin señal o con un error del servidor: no se bloquea nada.
    func estadoDeVersion(version: String = VersionDeApp.versionActual) async -> EstadoDeVersion? {
        let consulta: [String: String?] = ["platform": "ios", "version": version]
        guard let datos = try? await api.get("app/config", consulta: consulta, auth: false) else { return nil }
        return VersionDeApp.parsear(datos)
    }
}
