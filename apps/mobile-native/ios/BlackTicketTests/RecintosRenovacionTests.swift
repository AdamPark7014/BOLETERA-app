import XCTest
@testable import BlackTicket

/// «Editar evento» sacaba a la persona con «Tu sesión venció» (capturas iPhone, ronda 1, 20-12-2026). Editar un evento y los
/// mapas de los recintos van por `RecintosRed` (tiempos largos y `PUT`), que leía el token del Llavero y cerraba la sesión al
/// primer 401. Ahora usa el MISMO token que el resto de la app y renueva UNA vez antes de cerrar la sesión.
@MainActor
final class RecintosRenovacionTests: XCTestCase {

    private let acceso = """
    {"accessToken":"viejo","refreshToken":"ren-1","user":{"id":"u1","email":"admin@ejemplo.com","role":"ADMIN"}}
    """

    private var sesionFalsa: URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        return URLSession(configuration: config)
    }

    /// Una sesión que ya entró sobre un almacén en memoria (el Llavero del sistema queda VACÍO, como en un simulador sin firma).
    private func conSesion() async throws -> (SessionStore, AlmacenMemoria) {
        ProtocoloFalso.reiniciar()
        let nombre = "BlackTicketRecintosRenovacion"
        let defaults = UserDefaults(suiteName: nombre) ?? .standard
        defaults.removePersistentDomain(forName: nombre)
        let almacen = AlmacenMemoria()
        let sesion = SessionStore(
            almacen: almacen, defaults: defaults,
            apiBase: URL(string: "https://api.prueba.test/api/v1")!,
            urlSession: sesionFalsa
        )
        ProtocoloFalso.respuesta = { [acceso] _ in (200, acceso) }
        try await sesion.entrar(correo: "admin@ejemplo.com", contrasena: "clave-larga-1")
        ProtocoloFalso.olvidarPeticiones()
        return (sesion, almacen)
    }

    private func servicio(_ sesion: SessionStore) -> AdminEventosServicio {
        return AdminEventosServicio(red: RecintosRed.de(sesion.api, sesion: sesionFalsa))
    }

    func testElEditorLlevaElTokenDeLaSesionAunqueElLlaveroEsteVacio() async throws {
        let (sesion, _) = try await conSesion()
        ProtocoloFalso.respuesta = { peticion in
            let token = peticion.value(forHTTPHeaderField: "Authorization")
            return token == "Bearer viejo" ? (200, #"{"id":"e1","title":"Concierto"}"#) : (401, #"{"message":"Unauthorized"}"#)
        }

        _ = try await servicio(sesion).evento("e1")

        XCTAssertTrue(sesion.estaAutenticado, "con el token de la sesión no hay 401: nadie sale")
        let rutas = ProtocoloFalso.peticiones.compactMap { $0.url?.path }
        XCTAssertEqual(rutas, ["/api/v1/events/manage/e1/hub"], "una sola llamada, sin renovar")
    }

    func testUn401SeRenuevaYElEditorRepiteLaLlamadaConElTokenNuevo() async throws {
        let (sesion, almacen) = try await conSesion()
        ProtocoloFalso.respuesta = { peticion in
            let ruta = peticion.url?.path ?? ""
            if ruta.hasSuffix("/auth/refresh") {
                return (200, #"{"accessToken":"nuevo","refreshToken":"ren-2","user":{"id":"u1","email":"admin@ejemplo.com"}}"#)
            }
            let token = peticion.value(forHTTPHeaderField: "Authorization")
            return token == "Bearer nuevo" ? (200, #"{"id":"e1","title":"Concierto"}"#) : (401, #"{"message":"Unauthorized"}"#)
        }

        _ = try await servicio(sesion).evento("e1")

        XCTAssertTrue(sesion.estaAutenticado, "renovar no saca a nadie")
        XCTAssertEqual(almacen.leerTexto("accessToken"), "nuevo")
        XCTAssertEqual(almacen.leerTexto("refreshToken"), "ren-2")
        let rutas = ProtocoloFalso.peticiones.compactMap { $0.url?.path }
        XCTAssertEqual(rutas, ["/api/v1/events/manage/e1/hub", "/api/v1/auth/refresh", "/api/v1/events/manage/e1/hub"])
    }

    func testSiLaRenovacionSeRechazaSiSeCierraLaSesion() async throws {
        let (sesion, _) = try await conSesion()
        ProtocoloFalso.respuesta = { _ in (401, #"{"message":"Tu sesión venció. Vuelve a entrar."}"#) }

        do {
            _ = try await servicio(sesion).evento("e1")
            XCTFail("debió fallar")
        } catch let e as ApiError {
            XCTAssertEqual(e.codigo, 401)
        }
        await Task.yield()
        try await Task.sleep(nanoseconds: 50_000_000)

        XCTAssertFalse(sesion.estaAutenticado, "renovación rechazada: ahora sí se vuelve a Entrar")
    }

    func testUnFalloDelServidorAlRenovarNoCierraLaSesion() async throws {
        let (sesion, almacen) = try await conSesion()
        ProtocoloFalso.respuesta = { peticion in
            if (peticion.url?.path ?? "").hasSuffix("/auth/refresh") { return (503, #"{"message":"saturado"}"#) }
            return (401, #"{"message":"Unauthorized"}"#)
        }

        do {
            _ = try await servicio(sesion).evento("e1")
            XCTFail("debió fallar")
        } catch {
            // El 503 al renovar sale como error de la llamada, no como «sesión vencida».
        }
        await Task.yield()
        try await Task.sleep(nanoseconds: 50_000_000)

        XCTAssertTrue(sesion.estaAutenticado)
        XCTAssertEqual(almacen.leerTexto("refreshToken"), "ren-1")
    }

    func testUn401DeOtroServidorNoCierraLaSesionNiRenueva() async throws {
        let (sesion, _) = try await conSesion()
        ProtocoloFalso.respuesta = { _ in (401, "<html>Entorno de prueba: inicia sesión en /_acceso</html>") }

        do {
            _ = try await servicio(sesion).evento("e1")
            XCTFail("debió fallar")
        } catch {
            // La respuesta no es de la API: no dice nada de la cuenta.
        }
        await Task.yield()
        try await Task.sleep(nanoseconds: 50_000_000)

        XCTAssertTrue(sesion.estaAutenticado)
        let renovaciones = ProtocoloFalso.peticiones.filter { ($0.url?.path ?? "").hasSuffix("/auth/refresh") }
        XCTAssertEqual(renovaciones.count, 0)
    }
}
