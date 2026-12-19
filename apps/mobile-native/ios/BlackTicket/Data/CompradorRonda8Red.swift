import Foundation

// Gancho de RED SIMULADA para las capturas del capataz (ronda 7, 19-12-2026). Todo el archivo es de compilaciones DEBUG:
// en Release no existe nada de esto (ni el tipo, ni la lectura de la bandera, ni la llamada en `ApiClient.pedir`).
//
// Se enciende al abrir la app con el argumento de arranque `-BT_SIMULAR_RED <modo>` (iOS lo mete solo en
// `UserDefaults.standard`) o con la variable de entorno `BT_SIMULAR_RED=<modo>`. El modo se lee en CADA petición, así que
// basta con volver a lanzar la app con otro modo (o sin él) para cambiar de estado; la sesión sigue en el llavero.
//
//   modo        qué pasa con cada petición simulada
//   ----------  ----------------------------------------------------------------------------------------------
//   sin-senal   a los ~300 ms falla igual que una conexión caída (`ApiError.sinConexion`, código 0)
//   error       falla como un HTTP 500 del servidor con el mensaje genérico «Internal server error»
//   lento       espera 120 s (o hasta que se cancele la tarea) antes de mandar la petición de verdad: «Cargando»
//   vencida     falla como un HTTP 401 y avisa a la sesión (con sesión, la app vuelve a «Entrar»)
//
// NO se simulan las rutas de sesión (`auth/…`), el arranque (`tenant/…`) ni `health`: la persona siempre puede entrar.

#if DEBUG

/// Los modos de red simulada.
enum ModoRedSimulada: String, CaseIterable {
    case sinSenal = "sin-senal"
    case error = "error"
    case lento = "lento"
    case vencida = "vencida"
}

/// Decisiones PURAS del gancho: qué modo hay, qué rutas se libran y qué error sale.
enum RedSimulada {

    /// Nombre del argumento de arranque (`-BT_SIMULAR_RED`), de la clave de `UserDefaults` y de la variable de entorno.
    static let clave = "BT_SIMULAR_RED"

    /// Cuánto tarda en fallar «sin señal»: lo justo para que se vea el «Cargando…» un instante, como una caída real.
    static let esperaSinSenalNs: UInt64 = 300_000_000
    /// Cuánto dura «lento»: lo bastante para fotografiar «Cargando» con calma.
    static let esperaLentoNs: UInt64 = 120_000_000_000

    /// Los primeros segmentos de ruta que nunca se simulan.
    static let rutasExentas: Set<String> = ["auth", "tenant", "health"]

    /// El texto de un modo («sin-senal», con cualquier mayúscula y espacios) o `nil` si no es uno conocido.
    static func modo(de texto: String?) -> ModoRedSimulada? {
        guard let texto else { return nil }
        let limpio: String = texto.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return ModoRedSimulada(rawValue: limpio)
    }

    /// El modo que está encendido ahora: primero el argumento de arranque, luego la variable de entorno.
    static func modoActual(
        defaults: UserDefaults = UserDefaults.standard,
        entorno: [String: String] = ProcessInfo.processInfo.environment
    ) -> ModoRedSimulada? {
        if let delArgumento = modo(de: defaults.string(forKey: clave)) { return delArgumento }
        return modo(de: entorno[clave])
    }

    /// Los segmentos de una ruta, sin barras ni consulta. Una URL completa («https://host/api/auth/me») se queda con su
    /// camino; `esAbsoluta` avisa de que viene antepuesto el prefijo del API.
    static func segmentos(de ruta: String) -> (segmentos: [String], esAbsoluta: Bool) {
        var camino: String = ruta.trimmingCharacters(in: .whitespacesAndNewlines)
        var absoluta = false
        if camino.lowercased().hasPrefix("http") {
            absoluta = true
            camino = URLComponents(string: camino)?.path ?? camino
        }
        if let corte = camino.firstIndex(of: "?") { camino = String(camino[camino.startIndex..<corte]) }
        let partes: [String] = camino.split(separator: "/").map { (p: Substring) -> String in String(p).lowercased() }
        return (partes, absoluta)
    }

    /// `true` si la ruta es de sesión, de arranque o de salud: esas nunca se simulan.
    static func esRutaExenta(_ ruta: String) -> Bool {
        let cuenta = segmentos(de: ruta)
        guard let primero = cuenta.segmentos.first else { return true }
        if rutasExentas.contains(primero) { return true }
        if cuenta.esAbsoluta {
            return cuenta.segmentos.contains { (s: String) -> Bool in rutasExentas.contains(s) }
        }
        return false
    }

    /// Qué modo se aplica a esta petición (`nil` = pasa de largo). `vencida` solo aplica a llamadas con sesión.
    static func decide(modo: ModoRedSimulada?, ruta: String, requiereSesion: Bool) -> ModoRedSimulada? {
        guard let modo else { return nil }
        if esRutaExenta(ruta) { return nil }
        if modo == .vencida && !requiereSesion { return nil }
        return modo
    }

    /// El 500 simulado: el cuerpo que manda Nest cuando algo revienta, que la app debe traducir a español.
    static func errorDeServidor() -> ApiError {
        let cuerpo = Data("{\"statusCode\":500,\"message\":\"Internal server error\"}".utf8)
        return ApiError.desde(codigo: 500, cuerpo: cuerpo)
    }

    /// El 401 simulado.
    static func errorNoAutorizado() -> ApiError {
        let cuerpo = Data("{\"statusCode\":401,\"message\":\"Unauthorized\"}".utf8)
        return ApiError.desde(codigo: 401, cuerpo: cuerpo)
    }
}

extension ApiClient {

    /// Se llama al inicio de cada petición (y de cada flujo de líneas). Si el modo encendido aplica a la ruta, falla o
    /// espera como dice el modo; si no, no hace nada.
    func simularRedSiHaceFalta(ruta: String, auth: Bool, bearer: String?) async throws {
        let requiereSesion: Bool = auth && (bearer == nil)
        guard let modo = RedSimulada.decide(modo: RedSimulada.modoActual(), ruta: ruta, requiereSesion: requiereSesion)
        else { return }
        switch modo {
        case .sinSenal:
            try await Task.sleep(nanoseconds: RedSimulada.esperaSinSenalNs)
            throw ApiError.sinConexion
        case .error:
            throw RedSimulada.errorDeServidor()
        case .lento:
            // Si la pantalla se va (la tarea se cancela), `sleep` lanza `CancellationError` y no se manda nada.
            try await Task.sleep(nanoseconds: RedSimulada.esperaLentoNs)
        case .vencida:
            alNoAutorizado?()
            throw RedSimulada.errorNoAutorizado()
        }
    }
}

#endif
