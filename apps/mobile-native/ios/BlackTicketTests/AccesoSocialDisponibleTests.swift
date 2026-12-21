import XCTest
@testable import BlackTicket

/// Apple y Google en Entrar según `social` de `GET app/config`. Regla (20-12-2026): `false` los esconde, `true` o sin dato los
/// deja salir (un servidor anterior que no manda `social` puede tener Google y Apple bien configurados), y un 503
/// `SOCIAL_LOGIN_NOT_CONFIGURED` al intentar los esconde y dice «Entra con tu correo».
final class ConfigSocialTests: XCTestCase {

    private func datos(_ json: String) -> Data { Data(json.utf8) }

    func testSeLeenLosDosBooleanos() {
        let cuerpo = #"{"platforms":{"ios":{}},"social":{"google":true,"apple":false},"status":null}"#
        XCTAssertEqual(VersionDeApp.parsearSocial(datos(cuerpo)), ConfigSocial(google: true, apple: false))
        let otro = #"{"social":{"google":false,"apple":true}}"#
        XCTAssertEqual(VersionDeApp.parsearSocial(datos(otro)), ConfigSocial(google: false, apple: true))
    }

    func testUnServidorViejoQueNoMandaSocialNoDiceNada() {
        // Un API de antes de este cambio responde sin el campo: no dice nada (y los botones salen).
        let viejo = #"{"platforms":{"ios":{"minVersion":"1.0.0"}},"status":"OK","message":null}"#
        XCTAssertEqual(VersionDeApp.parsearSocial(datos(viejo)), ConfigSocial.sinDato)
        XCTAssertEqual(VersionDeApp.parsearSocial(datos("{}")), ConfigSocial.sinDato)
    }

    func testValoresQueNoSonBooleanosNoDicenNada() {
        XCTAssertEqual(VersionDeApp.parsearSocial(datos(#"{"social":"si"}"#)), ConfigSocial.sinDato)
        XCTAssertEqual(VersionDeApp.parsearSocial(datos(#"{"social":null}"#)), ConfigSocial.sinDato)
        XCTAssertEqual(VersionDeApp.parsearSocial(datos(#"{"social":{"google":"true","apple":"yes"}}"#)), ConfigSocial.sinDato)
        XCTAssertEqual(
            VersionDeApp.parsearSocial(datos(#"{"social":{"google":null,"apple":false}}"#)),
            ConfigSocial(google: nil, apple: false)
        )
    }

    func testUnaRespuestaQueNoEsUnObjetoNoEsRespuesta() {
        XCTAssertNil(VersionDeApp.parsearSocial(datos("no es json")))
        XCTAssertNil(VersionDeApp.parsearSocial(datos("[]")))
        XCTAssertNil(VersionDeApp.parsearSocial(Data()))
    }

    func testLaComprobacionDeVersionNoCambia() {
        // El mismo cuerpo sigue sirviendo a la versión mínima.
        let cuerpo = #"{"social":{"google":true,"apple":true},"status":"UPDATE_REQUIRED","message":"Actualiza ya.","platforms":{"ios":{}}}"#
        guard case let .obligatoria(mensaje, _) = VersionDeApp.parsear(datos(cuerpo)) else {
            return XCTFail("debía seguir pidiendo actualizar")
        }
        XCTAssertEqual(mensaje, "Actualiza ya.")
        XCTAssertEqual(VersionDeApp.parsear(datos(#"{"social":{"google":false,"apple":false},"status":"OK"}"#)), .ok)
    }

    func testDiceLoQueElServidorDijoDeCadaProveedor() {
        let config = ConfigSocial(google: true, apple: nil)
        XCTAssertEqual(config.dice(.google), true)
        XCTAssertNil(config.dice(.apple))
    }
}

@MainActor
final class DisponibilidadSocialTests: XCTestCase {

    private let clienteDeIos = "123456789-abcdef.apps.googleusercontent.com"
    private var suites: [String] = []

    override func tearDown() {
        for nombre in suites { UserDefaults(suiteName: nombre)?.removePersistentDomain(forName: nombre) }
        suites = []
        super.tearDown()
    }

    /// Un almacén propio por prueba: nada se mezcla con lo que haya en el teléfono o en el simulador.
    private func almacen() -> UserDefaults {
        let nombre = "mx.boletera.pruebas.social.\(UUID().uuidString)"
        suites.append(nombre)
        return UserDefaults(suiteName: nombre)!
    }

    private func clienteHttp(_ respuesta: @escaping (URLRequest) -> (codigo: Int, cuerpo: String)) -> ApiClient {
        ProtocoloFalso.reiniciar()
        ProtocoloFalso.respuesta = respuesta
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        return ApiClient(base: URL(string: "https://api.prueba.test/api/v1")!, sesion: URLSession(configuration: config))
    }

    func testSinRespuestaDelServidorLosBotonesSalen() {
        let d = DisponibilidadSocial(clientIdGoogle: clienteDeIos, almacen: almacen())
        XCTAssertTrue(d.google)
        XCTAssertTrue(d.apple)
        XCTAssertEqual(d.visibles(), [.apple, .google], "Apple arriba, Google debajo")
    }

    func testGoogleSigueNecesitandoElClienteDeIosDeLaCompilacion() {
        let sinCliente = DisponibilidadSocial(clientIdGoogle: "", almacen: almacen())
        XCTAssertFalse(sinCliente.google)
        XCTAssertEqual(sinCliente.visibles(), [.apple])
        sinCliente.aplicar(ConfigSocial(google: true, apple: true))
        XCTAssertEqual(sinCliente.visibles(), [.apple], "que el servidor lo atienda no basta sin el cliente de la app")
    }

    func testFalseEsconde_TrueDejaSalir() {
        let d = DisponibilidadSocial(clientIdGoogle: clienteDeIos, almacen: almacen())
        d.aplicar(ConfigSocial(google: false, apple: true))
        XCTAssertEqual(d.visibles(), [.apple])
        d.aplicar(ConfigSocial(google: true, apple: false))
        XCTAssertEqual(d.visibles(), [.google])
        d.aplicar(ConfigSocial(google: false, apple: false))
        XCTAssertFalse(d.hayAlguno, "sin proveedores no se dibuja ni el separador «o»")
        XCTAssertEqual(d.visibles(), [])
        d.aplicar(ConfigSocial(google: true, apple: true))
        XCTAssertEqual(d.visibles(), [.apple, .google])
    }

    func testUnServidorViejoSinSocialDejaSalirLosBotones() {
        let d = DisponibilidadSocial(clientIdGoogle: clienteDeIos, almacen: almacen())
        let viejo = Data(#"{"platforms":{"ios":{}},"status":"OK"}"#.utf8)
        d.aplicar(VersionDeApp.parsearSocial(viejo) ?? .sinDato)
        XCTAssertEqual(d.visibles(), [.apple, .google])
        // Y si antes decía que no, un servidor que ya no manda el dato los vuelve a dejar salir.
        d.aplicar(ConfigSocial(google: false, apple: false))
        XCTAssertFalse(d.hayAlguno)
        d.aplicar(VersionDeApp.parsearSocial(viejo) ?? .sinDato)
        XCTAssertEqual(d.visibles(), [.apple, .google])
    }

    func testConLaSesionVencidaSoloSaleElProveedorConElQueEntro() {
        let d = DisponibilidadSocial(clientIdGoogle: clienteDeIos, almacen: almacen())
        XCTAssertEqual(d.visibles(solo: .google), [.google])
        XCTAssertEqual(d.visibles(solo: .apple), [.apple])
        d.aplicar(ConfigSocial(google: false, apple: true))
        XCTAssertEqual(d.visibles(solo: .google), [], "si el servidor dice que no, no sale ni para quien entró con él")
    }

    func testUnProveedorSinConfigurarSeEscondeEnLaSesionPeroNoSeRecuerda() {
        let guardado = almacen()
        let d = DisponibilidadSocial(clientIdGoogle: clienteDeIos, almacen: guardado)
        d.ocultar(.google)
        XCTAssertEqual(d.visibles(), [.apple])
        d.ocultar(.apple)
        XCTAssertFalse(d.hayAlguno, "sin proveedores no se dibuja ni el separador «o»")
        // Otra apertura: el servidor pudo configurarse entre tanto, así que vuelve a intentar.
        let siguiente = DisponibilidadSocial(clientIdGoogle: clienteDeIos, almacen: guardado)
        XCTAssertEqual(siguiente.visibles(), [.apple, .google])
    }

    func testLoUltimoQueDijoElServidorSeRecuerdaParaElSiguienteArranque() {
        let guardado = almacen()
        DisponibilidadSocial(clientIdGoogle: clienteDeIos, almacen: guardado).aplicar(ConfigSocial(google: false, apple: true))
        let siguiente = DisponibilidadSocial(clientIdGoogle: clienteDeIos, almacen: guardado)
        XCTAssertEqual(siguiente.visibles(), [.apple], "ya sale sin el botón de Google: no brinca al llegar la respuesta")
        // Un dato que el servidor dejó de mandar también se olvida.
        siguiente.aplicar(.sinDato)
        let otro = DisponibilidadSocial(clientIdGoogle: clienteDeIos, almacen: guardado)
        XCTAssertEqual(otro.visibles(), [.apple, .google])
    }

    func testLosMetodosParaEliminarLaCuentaIncluyenSiempreElCodigoAlCorreo() {
        let d = DisponibilidadSocial(clientIdGoogle: clienteDeIos, almacen: almacen())
        XCTAssertEqual(d.metodosDeReauth, [.contrasena, .codigo, .google, .apple])
        d.aplicar(ConfigSocial(google: false, apple: false))
        XCTAssertEqual(d.metodosDeReauth, [.contrasena, .codigo])
    }

    func testRefrescarLeeAppConfigSinSesionYAplicaLoQueDice() async {
        let d = DisponibilidadSocial(clientIdGoogle: clienteDeIos, almacen: almacen())
        let api = clienteHttp { _ in (200, #"{"social":{"google":false,"apple":true},"status":"OK"}"#) }
        let hubo = await d.refrescar(api: api)
        XCTAssertTrue(hubo)
        XCTAssertEqual(d.visibles(), [.apple])
        let peticion = ProtocoloFalso.peticiones.last
        XCTAssertEqual(peticion?.url?.path, "/api/v1/app/config")
        XCTAssertEqual(peticion?.url?.query?.contains("platform=ios"), true)
        XCTAssertNil(peticion?.value(forHTTPHeaderField: "Authorization"), "es pública: se pide sin sesión")
    }

    func testUnErrorDelServidorNoCambiaLoQueYaSeSabia() async {
        let d = DisponibilidadSocial(clientIdGoogle: clienteDeIos, almacen: almacen())
        let caido = clienteHttp { _ in (500, #"{"message":"falla"}"#) }
        let sinNada = await d.refrescar(api: caido)
        XCTAssertFalse(sinNada)
        XCTAssertEqual(d.visibles(), [.apple, .google], "sin respuesta de red los botones salen (con el aviso normal si falla el intento)")

        d.aplicar(ConfigSocial(google: false, apple: true))
        let otraVezCaido = await d.refrescar(api: caido)
        XCTAssertFalse(otraVezCaido)
        XCTAssertEqual(d.visibles(), [.apple], "se queda lo último que dijo el servidor")
    }

    func testUnaRespuestaSinSocialDelServidorViejoDejaSalir() async {
        let d = DisponibilidadSocial(clientIdGoogle: clienteDeIos, almacen: almacen())
        d.aplicar(ConfigSocial(google: false, apple: false))
        let api = clienteHttp { _ in (200, #"{"platforms":{"ios":{}},"status":"OK","message":null}"#) }
        await d.refrescar(api: api)
        XCTAssertEqual(d.visibles(), [.apple, .google])
    }
}

final class MensajesSocialesTests: XCTestCase {

    func testSiElServidorNoAtiendeAlProveedorElMensajeDaLaSalida() {
        for proveedor in [ProveedorSocial.google, ProveedorSocial.apple] {
            let texto = ErroresSociales.mensajeNoDisponible(proveedor)
            XCTAssertTrue(texto.contains(proveedor.nombre))
            XCTAssertTrue(texto.contains("Entra con tu correo"), "la salida va en el mensaje")
            XCTAssertFalse(texto.contains("503"))
            XCTAssertFalse(texto.contains("SOCIAL_LOGIN"))
        }
    }

    func testElErrorDelServidorUsaEseMensajeYEscondeElBoton() {
        let error = errorDeApi(503, "SOCIAL_LOGIN_NOT_CONFIGURED")
        let traducido = ErroresSociales.deApi(error, proveedor: .apple)
        XCTAssertTrue(traducido.ocultarBoton)
        XCTAssertFalse(traducido.reintentable)
        XCTAssertEqual(traducido.mensaje, ErroresSociales.mensajeNoDisponible(.apple))
    }

    func testSinSenalAlIntentarEntrarSeDiceElAvisoNormalYElBotonSigue() {
        let sinSenal = errorDeApi(0)
        let traducido = ErroresSociales.deApi(sinSenal, proveedor: .google)
        XCTAssertEqual(traducido.mensaje, SocialAuth.mensajeSinConexion)
        XCTAssertFalse(traducido.ocultarBoton)
    }
}
