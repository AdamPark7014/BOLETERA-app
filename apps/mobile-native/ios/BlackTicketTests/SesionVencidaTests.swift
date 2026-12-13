import XCTest
@testable import BlackTicket

// Sesión vencida del equipo (taquilla, puerta, promotor, admin): la pantalla de Entrar dice «Tu sesión venció», trae su
// correo, no ofrece «Crea tu cuenta» y avisa que su turno o su cola siguen en el teléfono. Gemela de `SesionVencidaTest.kt`
// de Android (commit 307a157).

private let accesoTaquilla = """
{"accessToken":"tok-t","user":{"id":"u-taq","email":"caja@ejemplo.com","firstName":"Caja","lastName":"Uno","role":"TAQUILLA"}}
"""

private let accesoComprador = """
{"accessToken":"tok-c","user":{"id":"u-cli","email":"cliente@ejemplo.com","firstName":"Cli","lastName":"Ente","role":"CUSTOMER"}}
"""

// MARK: Textos y almacén (sin red)

final class SesionVencidaTextosTests: XCTestCase {

    func testLaTaquillaSabeQueSuTurnoSigueEnElTelefono() {
        let texto = TextosSesionVencida.texto(perfil: .taquilla)
        XCTAssertTrue(texto.contains("turno"), texto)
        XCTAssertTrue(texto.contains("guardados"), texto)
    }

    func testLaPuertaSabeQueLoEscaneadoSeEnviaAlEntrar() {
        let texto = TextosSesionVencida.texto(perfil: .puerta)
        XCTAssertTrue(texto.contains("sin señal"), texto)
        XCTAssertTrue(texto.contains("se envía"), texto)
    }

    func testLosDemasPerfilesTienenUnTextoCorto() {
        for perfil in [Perfil.promotor, .admin] {
            let texto = TextosSesionVencida.texto(perfil: perfil)
            XCTAssertFalse(texto.isEmpty)
            XCTAssertFalse(texto.contains("turno") || texto.contains("escane"), "No habla de turno ni de cola: \(texto)")
        }
    }

    func testNingunTextoUsaJergaTecnica() {
        for perfil in Perfil.allCases {
            let texto = TextosSesionVencida.texto(perfil: perfil).lowercased()
            XCTAssertFalse(texto.contains("token") || texto.contains("401") || texto.contains("jwt"), texto)
        }
        XCTAssertEqual(TextosSesionVencida.titulo, "Tu sesión venció")
    }

    func testUnaPersonaConSesionVencidaNoVeCreaTuCuentaYSoloVeSuProveedor() {
        let conCorreo = SesionVencidaInfo(perfil: .taquilla, correo: "caja@ejemplo.com", metodo: .contrasena)
        XCTAssertFalse(conCorreo.ofreceCrearCuenta)
        XCTAssertNil(conCorreo.proveedorSocial, "Entró con contraseña: sin botones de Google ni Apple")
        XCTAssertEqual(SesionVencidaInfo(perfil: .puerta, correo: nil, metodo: .google).proveedorSocial, .google)
        XCTAssertEqual(SesionVencidaInfo(perfil: .puerta, correo: nil, metodo: .apple).proveedorSocial, .apple)
    }

    func testElAlmacenAnotaAlEquipoPeroNoAlComprador() throws {
        let nombre = "sesion-vencida-" + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: nombre))
        addTeardownBlock { defaults.removePersistentDomain(forName: nombre) }
        let almacen = AlmacenSesionVencida(defaults: defaults)

        XCTAssertNil(almacen.leer())
        XCTAssertFalse(almacen.marcar(perfil: .comprador, correo: "x@y.com", metodo: .contrasena), "Un comprador no se anota")
        XCTAssertNil(almacen.leer())

        XCTAssertTrue(almacen.marcar(perfil: .taquilla, correo: "  caja@ejemplo.com ", metodo: .google))
        XCTAssertEqual(
            almacen.leer(),
            SesionVencidaInfo(perfil: .taquilla, correo: "caja@ejemplo.com", metodo: .google)
        )

        XCTAssertTrue(almacen.marcar(perfil: .puerta, correo: "   ", metodo: .contrasena))
        XCTAssertNil(almacen.leer()?.correo, "Sin correo no se inventa uno")
        XCTAssertEqual(almacen.leer()?.perfil, .puerta)

        almacen.limpiar()
        XCTAssertNil(almacen.leer())
    }
}

// MARK: La sesión de verdad (con un servidor inventado)

@MainActor
final class SesionVencidaFlujoTests: XCTestCase {

    private func crear(almacen: AlmacenMemoria = AlmacenMemoria(), suite: String) -> (SessionStore, AlmacenMemoria, UserDefaults) {
        ProtocoloFalso.reiniciar()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let defaults = UserDefaults(suiteName: suite) ?? .standard
        defaults.removePersistentDomain(forName: suite)
        addTeardownBlock { defaults.removePersistentDomain(forName: suite) }
        let sesion = SessionStore(
            almacen: almacen,
            defaults: defaults,
            apiBase: URL(string: "https://api.prueba.test/api/v1")!,
            urlSession: URLSession(configuration: config)
        )
        return (sesion, almacen, defaults)
    }

    /// El cierre por 401 corre en otra tarea del actor principal: se espera a que llegue.
    private func esperarElCierre(_ sesion: SessionStore) async throws {
        for _ in 0..<40 where sesion.estaAutenticado {
            try await Task.sleep(nanoseconds: 50_000_000)
        }
    }

    private func responder(_ acceso: String) {
        ProtocoloFalso.respuesta = { peticion in
            if peticion.url?.path.hasSuffix("/auth/me") == true { return (401, #"{"message":"Unauthorized"}"#) }
            return (200, acceso)
        }
    }

    func testUnCajeroConSesionVencidaQuedaAnotadoConSuCorreoYSuPerfil() async throws {
        let (sesion, almacen, _) = crear(suite: "BlackTicketVencidaTaquilla-" + UUID().uuidString)
        responder(accesoTaquilla)
        try await sesion.entrar(correo: "caja@ejemplo.com", contrasena: "clave-larga-1")
        XCTAssertEqual(sesion.perfilActivo, .taquilla)
        XCTAssertNil(sesion.sesionVencidaInfo)

        await sesion.refrescarCuenta()
        try await esperarElCierre(sesion)

        XCTAssertFalse(sesion.estaAutenticado)
        let info = try XCTUnwrap(sesion.sesionVencidaInfo)
        XCTAssertEqual(info.perfil, .taquilla)
        XCTAssertEqual(info.correo, "caja@ejemplo.com")
        XCTAssertEqual(info.metodo, .contrasena)
        XCTAssertNil(almacen.leerTexto("accessToken"), "El token sí se va")
    }

    func testLaSesionVencidaSobreviveAQueSeCierreLaApp() async throws {
        let almacen = AlmacenMemoria()
        let suite = "BlackTicketVencidaReinicio-" + UUID().uuidString
        let (sesion, _, defaults) = crear(almacen: almacen, suite: suite)
        responder(accesoTaquilla)
        try await sesion.entrar(correo: "caja@ejemplo.com", contrasena: "clave-larga-1")
        await sesion.refrescarCuenta()
        try await esperarElCierre(sesion)
        XCTAssertNotNil(sesion.sesionVencidaInfo)

        // Otra sesión de la app con el mismo teléfono: como al abrirla de nuevo.
        let reabierta = SessionStore(almacen: almacen, defaults: defaults, apiBase: URL(string: "https://api.prueba.test/api/v1")!)
        XCTAssertFalse(reabierta.estaAutenticado)
        XCTAssertEqual(reabierta.sesionVencidaInfo?.perfil, .taquilla)
        XCTAssertEqual(reabierta.sesionVencidaInfo?.correo, "caja@ejemplo.com")
    }

    func testUnCompradorConSesionVencidaVeLaPantallaDeSiempre() async throws {
        let (sesion, _, _) = crear(suite: "BlackTicketVencidaComprador-" + UUID().uuidString)
        responder(accesoComprador)
        try await sesion.entrar(correo: "cliente@ejemplo.com", contrasena: "clave-larga-1")
        await sesion.refrescarCuenta()
        try await esperarElCierre(sesion)

        XCTAssertFalse(sesion.estaAutenticado)
        XCTAssertNil(sesion.sesionVencidaInfo, "Al comprador no se le cambia la pantalla de Entrar")
        XCTAssertEqual(sesion.avisoDeEntrada, "Tu sesión venció. Vuelve a entrar.")
    }

    func testAlVolverAEntrarYAlCerrarSesionPorVoluntadSeOlvida() async throws {
        let (sesion, _, defaults) = crear(suite: "BlackTicketVencidaLimpia-" + UUID().uuidString)
        responder(accesoTaquilla)
        try await sesion.entrar(correo: "caja@ejemplo.com", contrasena: "clave-larga-1")
        await sesion.refrescarCuenta()
        try await esperarElCierre(sesion)
        XCTAssertNotNil(sesion.sesionVencidaInfo)

        ProtocoloFalso.respuesta = { _ in (200, accesoTaquilla) }
        try await sesion.entrar(correo: "caja@ejemplo.com", contrasena: "clave-larga-1")
        XCTAssertNil(sesion.sesionVencidaInfo, "Al entrar de nuevo ya no hay nada que decir")
        XCTAssertNil(AlmacenSesionVencida(defaults: defaults).leer())

        // Cierre voluntario: «Cerraste sesión», no «Tu sesión venció».
        AlmacenSesionVencida(defaults: defaults).marcar(perfil: .taquilla, correo: "caja@ejemplo.com", metodo: .contrasena)
        sesion.cerrarSesion()
        XCTAssertNil(sesion.sesionVencidaInfo)
        XCTAssertNil(AlmacenSesionVencida(defaults: defaults).leer())
    }

    func testElTurnoYLaColaDelEquipoNoSeTocanAlVencerLaSesion() async throws {
        let (sesion, _, defaults) = crear(suite: "BlackTicketVencidaTurno-" + UUID().uuidString)
        responder(accesoTaquilla)
        try await sesion.entrar(correo: "caja@ejemplo.com", contrasena: "clave-larga-1")
        defaults.set("turno-abierto", forKey: "taquilla.turno.u-taq")
        await sesion.refrescarCuenta()
        try await esperarElCierre(sesion)
        XCTAssertEqual(defaults.string(forKey: "taquilla.turno.u-taq"), "turno-abierto", "El turno sigue guardado en el teléfono")
    }
}
