import XCTest
@testable import BlackTicket

/// «Tu sesión venció» a cada rato (Adam, 20-12-2026): el token de acceso dura 2 horas. Con el token de renovación, un 401 se
/// cambia por una sesión nueva sin sacar a nadie; solo si el servidor rechaza la renovación se vuelve a Entrar.
@MainActor
final class RenovacionDeSesionTests: XCTestCase {

    private let acceso = """
    {"accessToken":"viejo","refreshToken":"ren-1","user":{"id":"u1","email":"ana@ejemplo.com","role":"CUSTOMER"}}
    """

    /// Una sesión que ya entró (con su token de renovación) sobre un almacén en memoria.
    private func conSesion() async throws -> (SessionStore, AlmacenMemoria) {
        ProtocoloFalso.reiniciar()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let nombre = "BlackTicketRenovacion"
        let defaults = UserDefaults(suiteName: nombre) ?? .standard
        defaults.removePersistentDomain(forName: nombre)
        let almacen = AlmacenMemoria()
        let sesion = SessionStore(
            almacen: almacen, defaults: defaults,
            apiBase: URL(string: "https://api.prueba.test/api/v1")!,
            urlSession: URLSession(configuration: config)
        )
        ProtocoloFalso.respuesta = { [acceso] _ in (200, acceso) }
        try await sesion.entrar(correo: "ana@ejemplo.com", contrasena: "clave-larga-1")
        ProtocoloFalso.olvidarPeticiones()
        return (sesion, almacen)
    }

    func testEntrarGuardaElTokenDeRenovacion() async throws {
        let (_, almacen) = try await conSesion()
        XCTAssertEqual(almacen.leerTexto("accessToken"), "viejo")
        XCTAssertEqual(almacen.leerTexto("refreshToken"), "ren-1")
    }

    func testUn401SeRenuevaYLaLlamadaSeRepiteConElTokenNuevo() async throws {
        let (sesion, almacen) = try await conSesion()
        ProtocoloFalso.respuesta = { peticion in
            let ruta = peticion.url?.path ?? ""
            if ruta.hasSuffix("/auth/refresh") {
                return (200, #"{"accessToken":"nuevo","refreshToken":"ren-2","user":{"id":"u1","email":"ana@ejemplo.com"}}"#)
            }
            let token = peticion.value(forHTTPHeaderField: "Authorization")
            return token == "Bearer nuevo" ? (200, #"[{"id":"1"}]"#) : (401, #"{"message":"Unauthorized"}"#)
        }

        let datos = try await sesion.api.get("orders/mine")

        XCTAssertEqual(String(data: datos, encoding: .utf8), #"[{"id":"1"}]"#)
        XCTAssertTrue(sesion.estaAutenticado, "renovar no saca a nadie")
        XCTAssertEqual(almacen.leerTexto("accessToken"), "nuevo", "el token nuevo queda en el Llavero")
        XCTAssertEqual(almacen.leerTexto("refreshToken"), "ren-2", "y el de renovación también: es de un solo uso")
        let rutas = ProtocoloFalso.peticiones.compactMap { $0.url?.path }
        XCTAssertEqual(rutas, ["/api/v1/orders/mine", "/api/v1/auth/refresh", "/api/v1/orders/mine"])
    }

    func testLaRenovacionRechazadaSacaALaPersonaYBorraElToken() async throws {
        let (sesion, almacen) = try await conSesion()
        ProtocoloFalso.respuesta = { _ in (401, #"{"message":"Tu sesión venció. Vuelve a entrar."}"#) }

        do {
            _ = try await sesion.api.get("orders/mine")
            XCTFail("debió fallar")
        } catch let e as ApiError {
            XCTAssertEqual(e.codigo, 401)
        }
        // `alNoAutorizado` cierra la sesión en el actor principal: se le da un turno.
        await Task.yield()
        try await Task.sleep(nanoseconds: 50_000_000)

        XCTAssertFalse(sesion.estaAutenticado)
        XCTAssertNil(almacen.leerTexto("refreshToken"))
        XCTAssertEqual(sesion.avisoDeEntrada, "Tu sesión venció. Vuelve a entrar.")
    }

    func testSinSenalAlRenovarNoSeCierraLaSesion() async throws {
        let (sesion, almacen) = try await conSesion()
        ProtocoloFalso.respuesta = { peticion in
            if (peticion.url?.path ?? "").hasSuffix("/auth/refresh") { return (503, #"{"message":"saturado"}"#) }
            return (401, #"{"message":"Unauthorized"}"#)
        }

        do {
            _ = try await sesion.api.get("orders/mine")
            XCTFail("debió fallar")
        } catch {
            // Un 503 al renovar sale como error de la llamada, no como «sesión vencida».
        }
        await Task.yield()
        try await Task.sleep(nanoseconds: 50_000_000)

        XCTAssertTrue(sesion.estaAutenticado, "un fallo del servidor al renovar no saca a nadie")
        XCTAssertEqual(almacen.leerTexto("refreshToken"), "ren-1", "y el token de renovación sigue valiendo")
    }

    func testSeRenuevaUnaSolaVezAunqueVariasLlamadasDen401() async throws {
        let (sesion, _) = try await conSesion()
        ProtocoloFalso.respuesta = { peticion in
            let ruta = peticion.url?.path ?? ""
            if ruta.hasSuffix("/auth/refresh") {
                return (200, #"{"accessToken":"nuevo","refreshToken":"ren-2"}"#)
            }
            return peticion.value(forHTTPHeaderField: "Authorization") == "Bearer nuevo" ? (200, "[]") : (401, "{}")
        }

        async let a = sesion.api.get("orders/mine")
        async let b = sesion.api.get("me/favorites")
        async let c = sesion.api.get("me/follows")
        _ = try await (a, b, c)

        let renovaciones = ProtocoloFalso.peticiones.filter { ($0.url?.path ?? "").hasSuffix("/auth/refresh") }
        XCTAssertEqual(renovaciones.count, 1, "el token de renovación es de un solo uso")
    }

    func testCerrarSesionOlvidaElTokenDeRenovacion() async throws {
        let (sesion, almacen) = try await conSesion()
        sesion.cerrarSesion()
        XCTAssertNil(almacen.leerTexto("refreshToken"))
        XCTAssertNil(almacen.leerTexto("accessToken"))
    }

    func testLaSesionRenovadaSeLeeDeLaRespuestaDelServidor() {
        let nueva = SesionRenovada.leer(Data(#"{"accessToken":"a","refreshToken":"r","user":{}}"#.utf8))
        XCTAssertEqual(nueva, SesionRenovada(accessToken: "a", refreshToken: "r"))
        XCTAssertEqual(SesionRenovada.leer(Data(#"{"accessToken":"a"}"#.utf8))?.refreshToken, nil)
        XCTAssertNil(SesionRenovada.leer(Data(#"{"refreshToken":"r"}"#.utf8)))
        XCTAssertNil(SesionRenovada.leer(Data("no es json".utf8)))
    }
}
