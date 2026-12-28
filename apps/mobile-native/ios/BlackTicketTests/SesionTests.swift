import XCTest
@testable import BlackTicket

/// Respuestas inventadas del API para probar la sesión sin red y sin tocar el Llavero del teléfono.
final class ProtocoloFalso: URLProtocol {
    /// Las peticiones llegan de varios hilos a la vez y la prueba lee desde el principal. Sin candado se perdía una o quedaba con
    /// el cuerpo de otra: así fallaba a veces «un reintento lleva la misma clave» (1 cobro visto de 2).
    private static let cerrojo = NSLock()
    private static var _respuesta: ((URLRequest) -> (codigo: Int, cuerpo: String))?
    private static var registro: [(peticion: URLRequest, cuerpo: Data)] = []

    private static func conCerrojo<T>(_ accion: () -> T) -> T {
        cerrojo.lock()
        defer { cerrojo.unlock() }
        return accion()
    }

    /// Qué responde el «servidor»: código y cuerpo, según la petición.
    static var respuesta: ((URLRequest) -> (codigo: Int, cuerpo: String))? {
        get { conCerrojo { _respuesta } }
        set { conCerrojo { _respuesta = newValue } }
    }

    static var peticiones: [URLRequest] { conCerrojo { registro.map { $0.peticion } } }
    /// El cuerpo de cada petición, en el mismo orden, leído en el momento (después ya no se puede: viaja como un flujo que se gasta).
    static var cuerpos: [Data] { conCerrojo { registro.map { $0.cuerpo } } }

    static func reiniciar() {
        conCerrojo {
            _respuesta = nil
            registro = []
        }
    }

    /// Olvida lo pedido hasta ahora sin cambiar lo que contesta.
    static func olvidarPeticiones() {
        conCerrojo { registro = [] }
    }

    /// El cuerpo de una petición: `httpBody` o, si URLSession lo mandó como flujo, lo que dice el flujo.
    private static func leerCuerpo(_ peticion: URLRequest) -> Data {
        if let datos = peticion.httpBody { return datos }
        guard let flujo = peticion.httpBodyStream else { return Data() }
        flujo.open()
        defer { flujo.close() }
        var acumulado = Data()
        var buffer = [UInt8](repeating: 0, count: 1024)
        while flujo.hasBytesAvailable {
            let leidos = flujo.read(&buffer, maxLength: buffer.count)
            if leidos <= 0 { break }
            acumulado.append(buffer, count: leidos)
        }
        return acumulado
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let peticion: URLRequest = request
        let recibido: Data = Self.leerCuerpo(peticion)
        Self.conCerrojo { Self.registro.append((peticion: peticion, cuerpo: recibido)) }
        let (codigo, cuerpo) = Self.respuesta?(request) ?? (500, "{}")
        let http = HTTPURLResponse(
            url: request.url ?? URL(fileURLWithPath: "/"), statusCode: codigo, httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": "application/json"]
        )!
        client?.urlProtocol(self, didReceive: http, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(cuerpo.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

private let accesoPromotor = """
{"accessToken":"tok-1","user":{"id":"u1","email":"ana@ejemplo.com","firstName":"Ana","lastName":"Pérez","role":"PROMOTER"}}
"""

private let accesoAdmin = """
{"accessToken":"tok-2","user":{"id":"u2","email":"jefe@ejemplo.com","firstName":"Luis","lastName":"Soto","role":"ADMIN"}}
"""

/// Lectura de la cuenta, inicio de sesión, cambio de interfaz y cierre de sesión.
@MainActor
final class SesionTests: XCTestCase {

    /// Una sesión nueva con su almacén en memoria y su propio UserDefaults vacío.
    private func crear(almacen: AlmacenMemoria = AlmacenMemoria(), perfilGuardado: String? = nil) -> (SessionStore, AlmacenMemoria) {
        ProtocoloFalso.reiniciar()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let nombre = "BlackTicketPruebas"
        let defaults = UserDefaults(suiteName: nombre) ?? .standard
        defaults.removePersistentDomain(forName: nombre)
        if let perfilGuardado { defaults.set(perfilGuardado, forKey: "perfilElegido") }
        let sesion = SessionStore(
            almacen: almacen,
            defaults: defaults,
            apiBase: URL(string: "https://api.prueba.test/api/v1")!,
            urlSession: URLSession(configuration: config)
        )
        return (sesion, almacen)
    }

    // MARK: Lectura de la cuenta

    func testLaCuentaSeLeeConSusNombresYRol() throws {
        let json = #"{"id":"u1","email":"ana@ejemplo.com","firstName":"Ana","lastName":"Pérez","role":"PROMOTER","organizationId":"o1","organizationName":"Eventos MX","phone":"+522221234567"}"#
        let u = try JSONDecoder().decode(Usuario.self, from: Data(json.utf8))
        XCTAssertEqual(u.id, "u1")
        XCTAssertEqual(u.role, "PROMOTER")
        XCTAssertEqual(u.organizationName, "Eventos MX")
        XCTAssertEqual(u.nombreCompleto, "Ana Pérez")
        XCTAssertEqual(u.iniciales, "AP")
    }

    func testUnaCuentaSinRolEsComprador() throws {
        let u = try JSONDecoder().decode(Usuario.self, from: Data(#"{"id":"u1","email":"ana@ejemplo.com"}"#.utf8))
        XCTAssertEqual(u.role, "CUSTOMER")
        XCTAssertNil(u.nombreCompleto)
        XCTAssertEqual(u.nombreOCorreo, "ana@ejemplo.com")
        XCTAssertEqual(u.iniciales, "AE")
    }

    func testUnaCuentaSinIdNoSeAcepta() {
        XCTAssertThrowsError(try JSONDecoder().decode(Usuario.self, from: Data(#"{"email":"ana@ejemplo.com"}"#.utf8)))
        XCTAssertThrowsError(try JSONDecoder().decode(Usuario.self, from: Data(#"{"id":"u1"}"#.utf8)))
    }

    func testLaRespuestaDeAccesoTraeTokenYCuenta() throws {
        let acceso = try JSONDecoder().decode(RespuestaAcceso.self, from: Data(accesoPromotor.utf8))
        XCTAssertEqual(acceso.accessToken, "tok-1")
        XCTAssertEqual(acceso.user.email, "ana@ejemplo.com")
    }

    func testLaCuentaSobreviveACodificarYDecodificar() throws {
        let original = Usuario(id: "u9", email: "x@y.com", firstName: "X", lastName: nil, role: "SCANNER")
        let vuelta = try JSONDecoder().decode(Usuario.self, from: JSONEncoder().encode(original))
        XCTAssertEqual(vuelta, original)
    }

    // MARK: Entrar

    func testEntrarGuardaElTokenYAbreLaInterfazDelRol() async throws {
        let (sesion, almacen) = crear()
        ProtocoloFalso.respuesta = { _ in (200, accesoPromotor) }

        XCTAssertFalse(sesion.estaAutenticado)
        try await sesion.entrar(correo: " ana@ejemplo.com ", contrasena: "clave-larga-1")

        XCTAssertTrue(sesion.estaAutenticado)
        XCTAssertEqual(sesion.perfilActivo, .promotor)
        XCTAssertEqual(almacen.leerTexto("accessToken"), "tok-1")
        XCTAssertEqual(almacen.leerTexto("ultimaCuenta"), "u1")
        let peticion = try XCTUnwrap(ProtocoloFalso.peticiones.last)
        XCTAssertEqual(peticion.httpMethod, "POST")
        XCTAssertEqual(peticion.url?.path, "/api/v1/auth/login")
        XCTAssertNil(peticion.value(forHTTPHeaderField: "Authorization"), "el login no manda token")
    }

    func testEntrarConClaveMalaDaUnMensajeEnEspanol() async {
        let (sesion, almacen) = crear()
        ProtocoloFalso.respuesta = { _ in (401, #"{"message":"Invalid credentials"}"#) }
        do {
            try await sesion.entrar(correo: "ana@ejemplo.com", contrasena: "mala")
            XCTFail("debió fallar")
        } catch let error as ApiError {
            XCTAssertEqual(error.codigo, 401)
            XCTAssertEqual(error.mensaje, "Correo o contraseña incorrectos.")
        } catch {
            XCTFail("error inesperado: \(error)")
        }
        XCTAssertFalse(sesion.estaAutenticado)
        XCTAssertNil(almacen.leerTexto("accessToken"))
        XCTAssertNil(sesion.avisoDeEntrada, "una clave mala no es una sesión vencida")
    }

    func testUnaRespuestaDeErrorNoAbreSesion() async {
        let (sesion, _) = crear()
        // Sin respuesta configurada el servidor falso contesta 500: tampoco debe abrir sesión.
        ProtocoloFalso.respuesta = nil
        do {
            try await sesion.entrar(correo: "ana@ejemplo.com", contrasena: "clave-larga-1")
            XCTFail("debió fallar")
        } catch {
            XCTAssertFalse(sesion.estaAutenticado)
        }
    }

    func testCrearCuentaMandaElRegistroYEntra() async throws {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in (201, accesoPromotor) }
        var d = DatosRegistro()
        d.nombre = "Ana"
        d.apellido = "Pérez"
        d.celular = "222 123 4567"
        d.correo = "ana@ejemplo.com"
        d.contrasena = "clave-larga-1"
        d.aceptaTerminos = true

        try await sesion.registrar(d)

        XCTAssertTrue(sesion.estaAutenticado)
        XCTAssertEqual(ProtocoloFalso.peticiones.last?.url?.path, "/api/v1/auth/register")
    }

    func testOlvideMiContrasenaPideAlServidorSinEntrar() async throws {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in (200, "{}") }
        try await sesion.olvideContrasena(correo: " ana@ejemplo.com ")
        XCTAssertEqual(ProtocoloFalso.peticiones.last?.url?.path, "/api/v1/auth/forgot-password")
        XCTAssertFalse(sesion.estaAutenticado)
    }

    // MARK: Restaurar

    func testLaSesionSeRestauraDelLlavero() throws {
        let almacen = AlmacenMemoria()
        almacen.guardarTexto("tok-9", clave: "accessToken")
        let u = Usuario(id: "u9", email: "scan@ejemplo.com", role: "SCANNER")
        almacen.guardar(try JSONEncoder().encode(u), clave: "usuario")

        let (sesion, _) = crear(almacen: almacen)

        XCTAssertTrue(sesion.estaAutenticado)
        XCTAssertEqual(sesion.perfilActivo, .puerta)
        XCTAssertEqual(sesion.perfilesAlcanzables, [.puerta, .comprador])
    }

    func testUnTokenSinCuentaNoAbreSesionYSeLimpia() {
        let almacen = AlmacenMemoria()
        almacen.guardarTexto("tok-9", clave: "accessToken")
        let (sesion, _) = crear(almacen: almacen)
        XCTAssertFalse(sesion.estaAutenticado)
        XCTAssertNil(almacen.leerTexto("accessToken"))
    }

    // MARK: Cambiar de interfaz

    func testElAdminPuedeCambiarDeInterfazPeroSoloALasSuyas() async throws {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in (200, accesoAdmin) }
        try await sesion.entrar(correo: "jefe@ejemplo.com", contrasena: "clave-larga-1")
        XCTAssertEqual(sesion.perfilActivo, .admin)
        XCTAssertTrue(sesion.debeElegirPerfil, "administra, vende y escanea: al entrar elige con cuál")

        sesion.elegirPerfil(.taquilla)
        XCTAssertEqual(sesion.perfilActivo, .taquilla)
        XCTAssertFalse(sesion.debeElegirPerfil, "ya eligió")

        sesion.elegirPerfil(.promotor)
        XCTAssertEqual(sesion.perfilActivo, .taquilla, "un admin no puede abrir la interfaz de promotor")

        sesion.elegirPerfil(.comprador)
        XCTAssertEqual(sesion.perfilActivo, .taquilla, "ni la de comprador")
    }

    /// Quien administra y traía guardado el perfil de comprador de una versión anterior abre en Admin, sin preguntarle nada.
    func testElPerfilDeCompradorGuardadoPorUnAdminVuelveAAdmin() throws {
        let almacen = AlmacenMemoria()
        almacen.guardarTexto("tok-1", clave: "accessToken")
        let u = Usuario(id: "u1", email: "jefe@ejemplo.com", role: "ADMIN")
        almacen.guardar(try JSONEncoder().encode(u), clave: "usuario")

        let (sesion, _) = crear(almacen: almacen, perfilGuardado: "COMPRADOR")

        XCTAssertEqual(sesion.perfilElegido, .comprador)
        XCTAssertEqual(sesion.perfilActivo, .admin)
        XCTAssertFalse(sesion.debeElegirPerfil)
    }

    func testUnCompradorNoPuedeAbrirOtraInterfaz() async throws {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in
            (200, #"{"accessToken":"t","user":{"id":"u3","email":"c@ejemplo.com","role":"CUSTOMER"}}"#)
        }
        try await sesion.entrar(correo: "c@ejemplo.com", contrasena: "clave-larga-1")
        XCTAssertFalse(sesion.debeElegirPerfil)
        sesion.elegirPerfil(.admin)
        XCTAssertEqual(sesion.perfilActivo, .comprador)
    }

    // MARK: Cerrar sesión

    func testCerrarSesionBorraTokenCuentaYBoletos() async throws {
        let (sesion, almacen) = crear()
        ProtocoloFalso.respuesta = { _ in (200, accesoPromotor) }
        try await sesion.entrar(correo: "ana@ejemplo.com", contrasena: "clave-larga-1")
        AlmacenCartera(almacen: almacen).guardarMias(Data("copia".utf8))
        AlmacenCompra(almacen: almacen).guardarPase(eventId: "ev1", pase: "p1")

        sesion.cerrarSesion()

        XCTAssertFalse(sesion.estaAutenticado)
        XCTAssertTrue(almacen.claves.isEmpty, "no debe quedar nada de la cuenta: \(almacen.claves)")
    }

    func testUnaSesionVencidaAvisaPeroConservaLosBoletos() async throws {
        let (sesion, almacen) = crear()
        ProtocoloFalso.respuesta = { peticion in
            if peticion.url?.path.hasSuffix("/auth/me") == true { return (401, #"{"message":"Unauthorized"}"#) }
            return (200, accesoPromotor)
        }
        try await sesion.entrar(correo: "ana@ejemplo.com", contrasena: "clave-larga-1")
        AlmacenCartera(almacen: almacen).guardarMias(Data("copia".utf8))

        await sesion.refrescarCuenta()
        // El cierre por 401 corre en otra tarea del actor principal: se espera a que llegue.
        for _ in 0..<40 where sesion.estaAutenticado {
            try await Task.sleep(nanoseconds: 50_000_000)
        }

        XCTAssertFalse(sesion.estaAutenticado)
        XCTAssertEqual(sesion.avisoDeEntrada, "Tu sesión venció. Vuelve a entrar.")
        XCTAssertNil(almacen.leerTexto("accessToken"))
        XCTAssertNotNil(AlmacenCartera(almacen: almacen).leerMias(), "los boletos de la misma cuenta siguen en el teléfono")
    }

    func testOtraCuentaEnElMismoTelefonoNoHeredaLosBoletos() async throws {
        let almacen = AlmacenMemoria()
        almacen.guardarTexto("u-anterior", clave: "ultimaCuenta")
        AlmacenCartera(almacen: almacen).guardarMias(Data("de-otra-cuenta".utf8))
        let (sesion, _) = crear(almacen: almacen)
        ProtocoloFalso.respuesta = { _ in (200, accesoPromotor) }

        try await sesion.entrar(correo: "ana@ejemplo.com", contrasena: "clave-larga-1")

        XCTAssertNil(AlmacenCartera(almacen: almacen).leerMias())
        XCTAssertEqual(almacen.leerTexto("ultimaCuenta"), "u1")
    }

    func testLaMismaCuentaConservaSusBoletosAlVolverAEntrar() async throws {
        let almacen = AlmacenMemoria()
        almacen.guardarTexto("u1", clave: "ultimaCuenta")
        AlmacenCartera(almacen: almacen).guardarMias(Data("mios".utf8))
        let (sesion, _) = crear(almacen: almacen)
        ProtocoloFalso.respuesta = { _ in (200, accesoPromotor) }

        try await sesion.entrar(correo: "ana@ejemplo.com", contrasena: "clave-larga-1")

        XCTAssertEqual(AlmacenCartera(almacen: almacen).leerMias(), Data("mios".utf8))
    }

    // MARK: Cambio de rol en el servidor

    func testSiElServidorCambiaElRolLaAppAbreLaInterfazNueva() async throws {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { peticion in
            if peticion.url?.path.hasSuffix("/auth/me") == true {
                return (200, #"{"id":"u1","email":"ana@ejemplo.com","firstName":"Ana","lastName":"Pérez","role":"SCANNER"}"#)
            }
            return (200, accesoPromotor)
        }
        try await sesion.entrar(correo: "ana@ejemplo.com", contrasena: "clave-larga-1")
        XCTAssertEqual(sesion.perfilActivo, .promotor)

        await sesion.refrescarCuenta()

        XCTAssertEqual(sesion.perfilActivo, .puerta)
        XCTAssertEqual(ProtocoloFalso.peticiones.last?.value(forHTTPHeaderField: "Authorization"), "Bearer tok-1")
    }
}
