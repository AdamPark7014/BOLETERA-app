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

    /// Host de la tienda (p. ej. `boletos.blackticketapp.com`) para decirle al API de qué organización es la cartelera.
    ///
    /// El API resuelve la organización por el host de la petición. Con el API en su propio host (`api.…`, sin organización),
    /// `discovery/events` y todo lo público contesta 404 «Tenant not found» a CUALQUIER cuenta: la cartelera sale en
    /// error. La tienda sí tiene organización, así que se manda su host en `X-Tenant-Host`. Sin cabecera si la tienda y el
    /// API comparten host (el servidor ya lo sabe) o si es el servidor local (`localhost` / una IP): ahí el API escoge solo.
    static func hostDeLaTienda(api: URL, web: URL) -> String? {
        guard let tienda = web.host?.lowercased(), !tienda.isEmpty else { return nil }
        if tienda == api.host?.lowercased() { return nil }
        let soloNumeros: Bool = tienda.allSatisfy { $0.isNumber || $0 == "." || $0 == ":" }
        if tienda == "localhost" || tienda.hasSuffix(".localhost") || soloNumeros { return nil }
        return tienda
    }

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
