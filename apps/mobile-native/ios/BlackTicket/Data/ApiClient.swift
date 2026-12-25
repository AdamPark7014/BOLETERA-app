import Foundation

/// Guarda el token para que `ApiClient` lo lea desde cualquier hilo sin tocar el actor principal.
final class CajaDeToken: @unchecked Sendable {
    private let cerrojo = NSLock()
    private var guardado: String?

    private var guardadoRenovacion: String?

    var valor: String? {
        get { cerrojo.lock(); defer { cerrojo.unlock() }; return guardado }
        set { cerrojo.lock(); defer { cerrojo.unlock() }; guardado = newValue }
    }

    /// Token de renovación (de un solo uso): cambia un 401 por una sesión nueva sin volver a Entrar. `nil` en una sesión de
    /// antes de esta versión o si el servidor ya lo rechazó.
    var renovacion: String? {
        get { cerrojo.lock(); defer { cerrojo.unlock() }; return guardadoRenovacion }
        set { cerrojo.lock(); defer { cerrojo.unlock() }; guardadoRenovacion = newValue }
    }
}

/// Lo que devuelve `POST auth/refresh`: el token de acceso nuevo y el de renovación nuevo (el anterior ya no sirve).
struct SesionRenovada: Equatable, Sendable {
    let accessToken: String
    let refreshToken: String?

    static func leer(_ datos: Data) -> SesionRenovada? {
        guard let objeto = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let acceso = objeto["accessToken"] as? String, !acceso.isEmpty else { return nil }
        let renovacion: String? = (objeto["refreshToken"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        return SesionRenovada(accessToken: acceso, refreshToken: renovacion)
    }
}

/// Una renovación a la vez: el token de renovación es de un solo uso, así que varias llamadas que reciben 401 juntas esperan
/// la misma renovación en lugar de gastarlo cada una.
private actor RenovadorDeSesion {
    private var enCurso: Task<Bool, Error>?

    func renovar(_ trabajo: @escaping @Sendable () async throws -> Bool) async throws -> Bool {
        if let enCurso { return try await enCurso.value }
        let tarea = Task { try await trabajo() }
        enCurso = tarea
        defer { enCurso = nil }
        return try await tarea.value
    }
}

/// Cliente HTTP del API. Sin paquetes de terceros: pocas rutas, `URLSession` basta.
///
/// - El JWT va en `Authorization: Bearer`.
/// - Ante un 503 de saturación espera `Retry-After` (2 s por omisión) y reintenta, hasta 4 veces. Con
///   `reintentar503: false` el 503 sale tal cual: entrar con Google o Apple y borrar la cuenta con una cuenta de
///   Google o Apple usan un 503 para decir «esto no está configurado», no «estamos saturados».
/// - Un 401 con sesión (`auth: true`) avisa a `alNoAutorizado`: la app cierra la sesión. Salvo que no lo haya dado la API
///   (candado del entorno de pruebas, proxy): eso sale como «No pudimos conectar…» y la sesión se queda (`ApiError.esDeOtroServidor`).
/// - Los errores salen como `ApiError` con mensaje en español.
final class ApiClient: @unchecked Sendable {

    private let sesion: URLSession
    private let base: URL
    private let caja: CajaDeToken
    /// Host de la tienda que va en `X-Tenant-Host` (ver `Configuracion.hostDeLaTienda`); `nil` = sin cabecera.
    private let hostDeLaTienda: String?

    /// Se llama (en cualquier hilo) cuando el servidor responde 401 a una llamada con sesión.
    var alNoAutorizado: (@Sendable () -> Void)?
    /// Se llama (en cualquier hilo) con la sesión nueva de `auth/refresh`: quien la recibe la guarda en el Llavero ya, porque
    /// el token de renovación anterior se quemó en el servidor.
    var alRenovarSesion: (@Sendable (SesionRenovada) -> Void)?
    /// Se llama cuando el servidor rechazó el token de renovación (ya usado, vencido o revocado): se borra del Llavero.
    var alOlvidarRenovacion: (@Sendable () -> Void)?
    private let renovador = RenovadorDeSesion()

    init(
        base: URL = Configuracion.apiBase, caja: CajaDeToken = CajaDeToken(), sesion: URLSession? = nil,
        web: URL = Configuracion.webBase
    ) {
        self.base = base
        self.caja = caja
        self.hostDeLaTienda = Configuracion.hostDeLaTienda(api: base, web: web)
        if let sesion {
            self.sesion = sesion
        } else {
            let config = URLSessionConfiguration.default
            config.timeoutIntervalForRequest = 15
            config.timeoutIntervalForResource = 40
            config.waitsForConnectivity = false
            config.requestCachePolicy = .reloadIgnoringLocalCacheData
            self.sesion = URLSession(configuration: config)
        }
    }

    /// Hay un token guardado (la persona entró). Las rutas públicas igual se piden sin él.
    var tieneSesion: Bool { caja.valor != nil }

    /// El token de la sesión ahora mismo (`nil` sin sesión). Para los clientes con tiempos propios (`RecintosRed`: mapas de
    /// 7 MB y rutas de IA de 40 s) que no pueden pasar por `pedir`: así usan SIEMPRE el mismo token que esta sesión y no una
    /// copia que se queda vieja al renovarse.
    var tokenActual: String? { caja.valor }

    /// Tras un 401 con el token `tokenUsado`: renueva la sesión UNA vez entre todas las llamadas (el token de renovación es de
    /// un solo uso). `true`: hay token nuevo y se puede repetir la llamada. `false`: no hay con qué renovar o el servidor lo
    /// rechazó, y quien llama avisa «sesión vencida». Sin señal o con un 5xx lanza su error: eso no es «sesión vencida».
    func renovarTrasUnNoAutorizado(tokenUsado: String?) async throws -> Bool {
        guard caja.renovacion != nil || (caja.valor != nil && caja.valor != tokenUsado) else { return false }
        return try await renovarSesion(tokenUsado: tokenUsado)
    }

    // MARK: Llamadas con cuerpo crudo

    /// `bearer`: un token distinto al de la sesión (el `accessToken` de una orden hecha sin cuenta).
    func get(
        _ ruta: String, consulta: [String: String?] = [:], auth: Bool = true, bearer: String? = nil,
        cabeceras: [String: String] = [:]
    ) async throws -> Data {
        try await pedir(
            "GET", ruta, consulta: consulta, cuerpo: nil, auth: auth, idempotencia: nil, bearer: bearer, cabeceras: cabeceras
        )
    }

    func post(
        _ ruta: String,
        json: [String: Any]? = nil,
        consulta: [String: String?] = [:],
        auth: Bool = true,
        idempotencia: String? = nil,
        reintentar503: Bool = true,
        cabeceras: [String: String] = [:]
    ) async throws -> Data {
        try await pedir(
            "POST", ruta, consulta: consulta, cuerpo: try codificar(json), auth: auth, idempotencia: idempotencia,
            reintentar503: reintentar503, cabeceras: cabeceras
        )
    }

    func patch(_ ruta: String, json: [String: Any]? = nil, auth: Bool = true) async throws -> Data {
        try await pedir("PATCH", ruta, consulta: [:], cuerpo: try codificar(json), auth: auth, idempotencia: nil)
    }

    func put(_ ruta: String, json: [String: Any]? = nil, auth: Bool = true) async throws -> Data {
        try await pedir("PUT", ruta, consulta: [:], cuerpo: try codificar(json), auth: auth, idempotencia: nil)
    }

    func delete(
        _ ruta: String,
        json: [String: Any]? = nil,
        consulta: [String: String?] = [:],
        auth: Bool = true,
        reintentar503: Bool = true,
        cabeceras: [String: String] = [:]
    ) async throws -> Data {
        try await pedir(
            "DELETE", ruta, consulta: consulta, cuerpo: try codificar(json), auth: auth, idempotencia: nil,
            reintentar503: reintentar503, cabeceras: cabeceras
        )
    }

    // MARK: Llamadas con respuesta decodificada

    func get<T: Decodable>(
        _ ruta: String,
        consulta: [String: String?] = [:],
        auth: Bool = true,
        como tipo: T.Type
    ) async throws -> T {
        let datos = try await get(ruta, consulta: consulta, auth: auth)
        return try decodificar(tipo, de: datos)
    }

    func post<T: Decodable>(
        _ ruta: String,
        json: [String: Any]? = nil,
        auth: Bool = true,
        idempotencia: String? = nil,
        como tipo: T.Type
    ) async throws -> T {
        let datos = try await post(ruta, json: json, auth: auth, idempotencia: idempotencia)
        return try decodificar(tipo, de: datos)
    }

    /// Decodifica; si la respuesta no tiene la forma esperada, error entendible (no técnico).
    func decodificar<T: Decodable>(_ tipo: T.Type, de datos: Data) throws -> T {
        do {
            return try JSONDecoder().decode(tipo, from: datos)
        } catch {
            throw ApiError(
                codigo: 502,
                mensaje: "El servidor respondió algo que la app no entiende. Actualiza la app e inténtalo de nuevo.",
                mensajeServidor: nil, razon: "RESPUESTA_INVALIDA", codigoError: nil,
                reintentarEnSegundos: nil, cuerpo: datos
            )
        }
    }

    // MARK: Flujo de líneas (SSE)

    /// `POST` cuya respuesta se lee línea por línea a medida que llega (`text/event-stream`). Sin sesión y sin
    /// reintentos: quien lo usa decide qué hacer con un fallo. Un HTTP que no es 2xx sale como `ApiError` ANTES de la
    /// primera línea. Si quien consume deja de leer o la tarea se cancela, la conexión se cierra.
    func flujoDeLineas(_ ruta: String, json: [String: Any]) -> AsyncThrowingStream<String, Error> {
        AsyncThrowingStream<String, Error> { (continuacion: AsyncThrowingStream<String, Error>.Continuation) in
            let tarea = Task {
                do {
                    let url = try self.armarURL(ruta, [:])
                    #if DEBUG
                    try await self.simularRedSiHaceFalta(ruta: ruta, auth: false, bearer: nil)
                    #endif
                    var peticion = URLRequest(url: url)
                    peticion.httpMethod = "POST"
                    peticion.setValue("text/event-stream", forHTTPHeaderField: "Accept")
                    peticion.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
                    if let tienda = self.hostDeLaTienda { peticion.setValue(tienda, forHTTPHeaderField: "X-Tenant-Host") }
                    peticion.httpBody = try self.codificar(json)
                    let (bytes, respuesta) = try await self.sesion.bytes(for: peticion)
                    guard let http = respuesta as? HTTPURLResponse else { throw ApiError.sinConexion }
                    if !(200..<300).contains(http.statusCode) {
                        // Un cuerpo de error es corto: se lee entero (con tope) para sacar su mensaje.
                        var cuerpo = Data()
                        for try await byte in bytes {
                            cuerpo.append(byte)
                            if cuerpo.count > 8_192 { break }
                        }
                        let espera = http.value(forHTTPHeaderField: "Retry-After").flatMap { Int($0) }
                        throw ApiError.desde(codigo: http.statusCode, cuerpo: cuerpo, reintentarEn: espera)
                    }
                    for try await linea in bytes.lines {
                        continuacion.yield(linea)
                    }
                    continuacion.finish()
                } catch let e as ApiError {
                    continuacion.finish(throwing: e)
                } catch let e as URLError where e.code == .cancelled {
                    continuacion.finish(throwing: CancellationError())
                } catch is CancellationError {
                    continuacion.finish(throwing: CancellationError())
                } catch let e as URLError where e.code == .timedOut {
                    continuacion.finish(throwing: ApiError(
                        codigo: 504, mensaje: "La respuesta tardó demasiado. Inténtalo de nuevo.",
                        mensajeServidor: nil, razon: nil, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil
                    ))
                } catch {
                    continuacion.finish(throwing: ApiError.sinConexion)
                }
            }
            continuacion.onTermination = { (_: AsyncThrowingStream<String, Error>.Continuation.Termination) in
                tarea.cancel()
            }
        }
    }

    // MARK: Interno

    private func codificar(_ json: [String: Any]?) throws -> Data? {
        guard let json else { return nil }
        return try JSONSerialization.data(withJSONObject: json)
    }

    private func armarURL(_ ruta: String, _ consulta: [String: String?]) throws -> URL {
        var texto: String
        if ruta.lowercased().hasPrefix("http") {
            texto = ruta
        } else {
            let limpia = ruta.drop(while: { $0 == "/" })
            texto = base.absoluteString.trimmingSlash() + "/" + limpia
        }
        guard var partes = URLComponents(string: texto) else { throw ApiError.sinConexion }
        let extra = consulta
            .compactMap { clave, valor in valor.map { URLQueryItem(name: clave, value: $0) } }
            .sorted { $0.name < $1.name }
        if !extra.isEmpty {
            partes.queryItems = (partes.queryItems ?? []) + extra
        }
        guard let url = partes.url else { throw ApiError.sinConexion }
        return url
    }

    private func pedir(
        _ metodo: String,
        _ ruta: String,
        consulta: [String: String?],
        cuerpo: Data?,
        auth: Bool,
        idempotencia: String?,
        bearer: String? = nil,
        reintentar503: Bool = true,
        /// Cabeceras propias de una petición (por ejemplo `x-session-id` al crear la orden).
        cabeceras: [String: String] = [:]
    ) async throws -> Data {
        let url = try armarURL(ruta, consulta)
        #if DEBUG
        // Red simulada para las capturas (`-BT_SIMULAR_RED <modo>`, ver CompradorRonda8Red.swift). Solo en DEBUG.
        try await simularRedSiHaceFalta(ruta: ruta, auth: auth, bearer: bearer)
        #endif
        var ultimo503: ApiError?
        var yaRenovo = false
        for intento in 1...4 {
            // El token con el que sale ESTA petición: si da 401 y entretanto otra llamada ya renovó, basta repetir.
            let tokenUsado: String? = (auth && bearer == nil) ? caja.valor : nil
            var peticion = URLRequest(url: url)
            peticion.httpMethod = metodo
            peticion.setValue("application/json", forHTTPHeaderField: "Accept")
            if let hostDeLaTienda { peticion.setValue(hostDeLaTienda, forHTTPHeaderField: "X-Tenant-Host") }
            if let cuerpo {
                peticion.httpBody = cuerpo
                peticion.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
            }
            if let bearer, !bearer.isEmpty {
                peticion.setValue("Bearer \(bearer)", forHTTPHeaderField: "Authorization")
            } else if auth, let token = tokenUsado {
                peticion.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            }
            if let idempotencia, !idempotencia.isEmpty {
                peticion.setValue(idempotencia, forHTTPHeaderField: "Idempotency-Key")
            }
            for (nombre, valor) in cabeceras where !valor.isEmpty {
                peticion.setValue(valor, forHTTPHeaderField: nombre)
            }

            let resultado: (Data, URLResponse)
            do {
                resultado = try await sesion.data(for: peticion)
            } catch let e as URLError where e.code == .cancelled {
                throw CancellationError()
            } catch is CancellationError {
                throw CancellationError()
            } catch let e as URLError where [.timedOut, .networkConnectionLost, .badServerResponse, .cannotParseResponse].contains(e.code) {
                // La petición pudo haber salido y llegado: no se sabe. Para las pantallas sigue siendo «sin respuesta».
                throw ApiError.sinRespuestaTrasEnviar
            } catch {
                throw ApiError.sinConexion
            }
            guard let http = resultado.1 as? HTTPURLResponse else { throw ApiError.sinRespuestaTrasEnviar }
            // Un portal de red redirige a su propia página (otro dominio): la petición nunca llegó a Black Ticket.
            if let pedido = url.host, let final = http.url?.host, pedido != final { throw ApiError.portalDeRed }
            let datos = resultado.0
            let espera = http.value(forHTTPHeaderField: "Retry-After").flatMap { Int($0) }

            if http.statusCode == 503 {
                // Con tope: un `Retry-After` enorme no debe dejar la pantalla dormida.
                let segundos = min(10, max(1, espera ?? 2))
                ultimo503 = ApiError.desde(codigo: 503, cuerpo: datos, reintentarEn: segundos)
                // Sin reintento: el 503 es la respuesta (por ejemplo «no configurado»), no una saturación.
                if !reintentar503 { throw ultimo503 ?? ApiError.saturado }
                if intento < 4 {
                    try await Task.sleep(nanoseconds: UInt64(segundos) * 1_000_000_000)
                    continue
                }
                break
            }
            if (200..<300).contains(http.statusCode) { return datos }

            let error = ApiError.desde(codigo: http.statusCode, cuerpo: datos, reintentarEn: espera)
            // Un 401 con el token de una orden suelta no es sesión vencida. Tampoco lo es el que contesta otro servidor (el
            // candado del entorno de pruebas, un proxy): cerrar la sesión por eso fue lo que repetía «Tu sesión venció».
            if http.statusCode == 401 && auth && bearer == nil && !error.esDeOtroServidor {
                // Antes de sacar a la persona: el token de acceso dura poco (2 h), el de renovación mucho más. Se renueva UNA vez
                // y se repite la llamada. Sin señal o con un 5xx la renovación lanza su error: eso no es «sesión vencida».
                if !yaRenovo, caja.renovacion != nil || (caja.valor != nil && caja.valor != tokenUsado) {
                    yaRenovo = true
                    if try await renovarSesion(tokenUsado: tokenUsado) { continue }
                }
                alNoAutorizado?()
            }
            throw error
        }
        throw ultimo503 ?? ApiError.saturado
    }

    /// `POST auth/refresh`. `true`: hay token nuevo y se puede repetir la llamada. `false`: el servidor rechazó la renovación
    /// (la persona vuelve a Entrar). Una falla de red sube como error.
    private func renovarSesion(tokenUsado: String?) async throws -> Bool {
        if let actual = caja.valor, actual != tokenUsado { return true }
        guard caja.renovacion != nil else { return false }
        return try await renovador.renovar { [self] in
            // Otra llamada renovó mientras esta esperaba su turno.
            if let actual = self.caja.valor, actual != tokenUsado { return true }
            guard let renovacion = self.caja.renovacion else { return false }
            do {
                let datos = try await self.post(
                    "auth/refresh", json: ["refreshToken": renovacion], auth: false, reintentar503: false
                )
                guard let nueva = SesionRenovada.leer(datos) else {
                    self.caja.renovacion = nil
                    self.alOlvidarRenovacion?()
                    return false
                }
                self.caja.valor = nueva.accessToken
                self.caja.renovacion = nueva.refreshToken
                self.alRenovarSesion?(nueva)
                return true
            } catch let e as ApiError where e.codigo == 401 || e.codigo == 400 {
                // Ese token ya no sirve: se olvida para no insistir. (Un 5xx o la falta de señal no lo queman.)
                self.caja.renovacion = nil
                self.alOlvidarRenovacion?()
                return false
            }
        }
    }
}
