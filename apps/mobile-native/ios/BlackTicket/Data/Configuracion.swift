import Foundation

/// Direcciones del servidor. Salen de `Info.plist` (claves `API_BASE_URL` y `WEB_BASE_URL`),
/// que a su vez toman el valor de los ajustes de compilación del proyecto:
///
///     xcodebuild ... API_BASE_URL=https://api.tudominio.mx/api/v1 WEB_BASE_URL=https://tudominio.mx
///
/// Sin configurar, apunta al servidor local del Mac (el simulador ve `localhost`).
enum Configuracion {
    static let apiBaseRespaldo = "http://localhost:4001/api/v1"
    static let webBaseRespaldo = "http://localhost:3000"

    /// Base del API, p. ej. `https://api.tudominio.mx/api/v1`.
    static var apiBase: URL { url("API_BASE_URL", respaldo: apiBaseRespaldo) }

    /// Origen de la web pública. «Compartir» manda `<WEB_BASE_URL>/events/<slug>`.
    static var webBase: URL { url("WEB_BASE_URL", respaldo: webBaseRespaldo) }

    /// Cliente de OAuth «iOS» de Google (`GOOGLE_IOS_CLIENT_ID` en `Info.plist`). Vacío = Entrar con Google no se
    /// ofrece en esta compilación. Es un identificador público, no un secreto.
    static var googleIosClientId: String { texto("GOOGLE_IOS_CLIENT_ID") }

    /// Texto de una clave de `Info.plist`; vacío si falta o si el `$(AJUSTE)` quedó sin resolver.
    static func texto(_ clave: String) -> String {
        let valor = (Bundle.main.object(forInfoDictionaryKey: clave) as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return valor.hasPrefix("$(") ? "" : valor
    }

    private static func url(_ clave: String, respaldo: String) -> URL {
        let texto = (Bundle.main.object(forInfoDictionaryKey: clave) as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        // «$(API_BASE_URL)» sin resolver significa que nadie lo configuró.
        if texto.isEmpty || texto.hasPrefix("$(") { return URL(string: respaldo)! }
        return URL(string: texto) ?? URL(string: respaldo)!
    }

    /// Ficha pública del evento, sin parámetros, para compartir.
    static func urlEvento(slug: String) -> URL {
        webBase.appendingPathComponent("events").appendingPathComponent(slug)
    }

    /// Resuelve una imagen del API: absoluta tal cual, relativa contra la web pública.
    static func urlImagen(_ ruta: String?) -> URL? {
        guard let ruta = ruta?.trimmingCharacters(in: .whitespacesAndNewlines), !ruta.isEmpty else { return nil }
        let minuscula = ruta.lowercased()
        if minuscula.hasPrefix("https://") || minuscula.hasPrefix("http://") { return URL(string: ruta) }
        if ruta.hasPrefix("/") { return URL(string: webBase.absoluteString.trimmingSlash() + ruta) }
        return nil
    }
}

extension String {
    func trimmingSlash() -> String {
        var s = self
        while s.hasSuffix("/") { s.removeLast() }
        return s
    }
}
