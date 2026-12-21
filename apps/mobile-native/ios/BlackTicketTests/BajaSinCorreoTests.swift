import XCTest
@testable import BlackTicket

/// Un servicio de baja cuya sesión NO sabe el correo de la cuenta: anota a qué correos se mandó el código.
private final class ServicioSinCorreoFalso: ServicioBaja {
    var respuestas: [Result<ResultadoBaja, Error>]
    var reautenticaciones: [Reautenticacion] = []
    var correosPedidos: [String] = []
    var falloAlPedirCodigo: Error?

    init(_ respuestas: [Result<ResultadoBaja, Error>] = []) { self.respuestas = respuestas }

    var sabeElCorreo: Bool { false }

    func eliminar(_ reauth: Reautenticacion, confirmar: Bool) async throws -> ResultadoBaja {
        reautenticaciones.append(reauth)
        guard !respuestas.isEmpty else { return .eliminada(boletosPerdidos: 0) }
        return try respuestas.removeFirst().get()
    }

    func pedirCodigo() async throws {
        XCTFail("sin correo conocido el código se pide al correo escrito, no al de la sesión")
    }

    func pedirCodigo(a correo: String) async throws {
        correosPedidos.append(correo)
        if let falloAlPedirCodigo { throw falloAlPedirCodigo }
    }
}

private func sinProveedorBaja(_ proveedor: ProveedorSocial) async -> ResultadoProveedor {
    XCTFail("con código no se pide nada a \(proveedor.nombre)")
    return .cancelado
}

/// «Eliminar mi cuenta» cuando la sesión no sabe el correo de la cuenta: se pide el correo y se manda el código ahí, en lugar de
/// mandar a soporte. El API prueba el código contra el correo de la cuenta, así que un correo equivocado se dice, no se oculta.
@MainActor
final class BajaSinCorreoTests: XCTestCase {

    func testSinCorreoConocidoSeOfreceElCodigoYSePideElCorreoEnLugarDeIrASoporte() {
        let flujo = FlujoBaja(servicio: ServicioSinCorreoFalso(), metodoInicial: .codigo, disponibles: [])
        XCTAssertEqual(flujo.estado.metodo, .codigo)
        XCTAssertTrue(flujo.estado.faltaCorreo)
        XCTAssertTrue(flujo.estado.ofreceCodigo)
        XCTAssertFalse(flujo.estado.soloSoporte)
        XCTAssertNil(flujo.estado.mensaje)
    }

    func testUnaCuentaDeGoogleSinGoogleYSinCorreoTambienPasaAlCodigo() {
        let flujo = FlujoBaja(servicio: ServicioSinCorreoFalso(), metodoInicial: .google, disponibles: [])
        XCTAssertEqual(flujo.estado.metodo, .codigo)
        XCTAssertTrue(flujo.estado.faltaCorreo)
        XCTAssertFalse(flujo.estado.soloSoporte)
    }

    func testConElCorreoConocidoNoSePideNingunCorreo() {
        let flujo = FlujoBaja(servicio: ServicioBajaFalso([]), metodoInicial: .codigo, disponibles: [])
        XCTAssertFalse(flujo.estado.faltaCorreo)
        flujo.escribirCorreo("otra@ejemplo.com")
        XCTAssertEqual(flujo.estado.correo, "")
    }

    func testUnCorreoIncompletoNoSeManda() async {
        let servicio = ServicioSinCorreoFalso()
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .codigo, disponibles: [])
        await flujo.pedirCodigo()
        XCTAssertEqual(flujo.estado.errorCorreo, FlujoBaja.mensajeCorreoIncompleto)
        flujo.escribirCorreo("ana@")
        await flujo.pedirCodigo()
        XCTAssertEqual(flujo.estado.errorCorreo, FlujoBaja.mensajeCorreoIncompleto)
        XCTAssertTrue(servicio.correosPedidos.isEmpty)
        XCTAssertFalse(flujo.estado.codigoPedido)
        // Escribir de nuevo quita el aviso.
        flujo.escribirCorreo("ana@ejemplo.com")
        XCTAssertNil(flujo.estado.errorCorreo)
    }

    func testConElCorreoEscritoElCodigoSaleAEseCorreoYSeEnseñaEnmascarado() async {
        let servicio = ServicioSinCorreoFalso()
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .codigo, disponibles: [])
        flujo.escribirCorreo(" ana@ejemplo.com ")
        XCTAssertEqual(flujo.estado.correo, "ana@ejemplo.com", "sin espacios")
        await flujo.pedirCodigo()
        XCTAssertEqual(servicio.correosPedidos, ["ana@ejemplo.com"])
        XCTAssertTrue(flujo.estado.codigoPedido)
        XCTAssertNil(flujo.estado.errorCorreo)
        XCTAssertEqual(flujo.estado.correoDelCodigo, "an***@ejemplo.com")
    }

    func testConElCodigoLaBajaSeMandaYTermina() async {
        let eliminadas = CajaDePrueba(0)
        let servicio = ServicioSinCorreoFalso([.success(.eliminada(boletosPerdidos: 0))])
        let flujo = FlujoBaja(
            servicio: servicio, metodoInicial: .codigo, disponibles: [], alEliminada: { eliminadas.valor += 1 }
        )
        flujo.escribirCorreo("ana@ejemplo.com")
        // El botón principal manda el código primero (no elimina nada).
        await flujo.confirmar(obtenerPrueba: sinProveedorBaja)
        XCTAssertEqual(servicio.correosPedidos, ["ana@ejemplo.com"])
        XCTAssertTrue(servicio.reautenticaciones.isEmpty)
        flujo.escribirCodigo("123456")
        await flujo.confirmar(obtenerPrueba: sinProveedorBaja)
        XCTAssertEqual(servicio.reautenticaciones.count, 1)
        guard case .codigo(let enviado) = servicio.reautenticaciones[0] else { return XCTFail("debió ir el código") }
        XCTAssertEqual(enviado, "123456")
        XCTAssertEqual(flujo.estado.paso, .eliminada)
        XCTAssertEqual(eliminadas.valor, 1)
    }

    func testSiElCodigoNoSirveConUnCorreoEscritoSeDiceQueSeaElDeLaCuenta() async {
        let rechazo = RechazoBaja(motivo: .codigoIncorrecto, mensaje: "El código venció o ya se usó. Pide uno nuevo.")
        let servicio = ServicioSinCorreoFalso([.success(.rechazada(rechazo))])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .codigo, disponibles: [])
        flujo.escribirCorreo("otra@ejemplo.com")
        await flujo.pedirCodigo()
        flujo.escribirCodigo("123456")
        await flujo.confirmar(obtenerPrueba: sinProveedorBaja)
        let mensaje = flujo.estado.errorCodigo ?? ""
        XCTAssertTrue(mensaje.contains("correo con el que creaste tu cuenta"), mensaje)
        XCTAssertFalse(flujo.estado.codigoPedido, "el código venció: hay que pedir otro")
        XCTAssertEqual(flujo.estado.correo, "otra@ejemplo.com", "lo escrito no se pierde")
    }

    func testUsarOtroCorreoVuelveAlCampoSinPerderLoEscrito() async {
        let servicio = ServicioSinCorreoFalso()
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .codigo, disponibles: [])
        flujo.escribirCorreo("equivocado@ejemplo.com")
        await flujo.pedirCodigo()
        XCTAssertTrue(flujo.estado.codigoPedido)
        flujo.usarOtroCorreo()
        XCTAssertFalse(flujo.estado.codigoPedido)
        XCTAssertNil(flujo.estado.correoDelCodigo)
        XCTAssertEqual(flujo.estado.correo, "equivocado@ejemplo.com")
        flujo.escribirCorreo("bien@ejemplo.com")
        await flujo.pedirCodigo()
        XCTAssertEqual(servicio.correosPedidos, ["equivocado@ejemplo.com", "bien@ejemplo.com"])
    }

    func testSiNoSePudoMandarElCodigoSeDiceYSePuedeReintentar() async {
        let servicio = ServicioSinCorreoFalso()
        servicio.falloAlPedirCodigo = ApiError(
            codigo: 429, mensaje: "Espera un momento antes de pedir otro código.", mensajeServidor: nil, razon: nil,
            codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil
        )
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .codigo, disponibles: [])
        flujo.escribirCorreo("ana@ejemplo.com")
        await flujo.pedirCodigo()
        XCTAssertEqual(flujo.estado.mensaje, "Espera un momento antes de pedir otro código.")
        XCTAssertFalse(flujo.estado.codigoPedido)
        XCTAssertFalse(flujo.estado.pidiendoCodigo)
        XCTAssertEqual(flujo.estado.correo, "ana@ejemplo.com")
        XCTAssertNil(flujo.estado.correoDelCodigo)
    }

    func testUnaCuentaConContrasenaSinCorreoPasaAlCodigoSiElApiLoPide() async {
        let pide = RechazoBaja(motivo: .faltaCredencial, mensaje: "Pide el código…", metodos: [.codigo])
        let servicio = ServicioSinCorreoFalso([.success(.rechazada(pide))])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .contrasena, disponibles: [])
        flujo.escribirContrasena("x")
        await flujo.confirmar(obtenerPrueba: sinProveedorBaja)
        XCTAssertEqual(flujo.estado.metodo, .codigo)
        XCTAssertTrue(flujo.estado.faltaCorreo)
        XCTAssertFalse(flujo.estado.soloSoporte)
    }

    func testAlReiniciarLaHojaSeOlvidaElCorreoEscrito() {
        let flujo = FlujoBaja(servicio: ServicioSinCorreoFalso(), metodoInicial: .codigo, disponibles: [])
        flujo.escribirCorreo("ana@ejemplo.com")
        flujo.reiniciar()
        XCTAssertEqual(flujo.estado.correo, "")
        XCTAssertTrue(flujo.estado.faltaCorreo)
    }

    // MARK: BajaApi

    private func crearApi() -> ApiClient {
        ProtocoloFalso.reiniciar()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let caja = CajaDeToken()
        caja.valor = "tok"
        return ApiClient(
            base: URL(string: "https://api.prueba.test/api/v1")!, caja: caja, sesion: URLSession(configuration: config)
        )
    }

    func testBajaApiSabeSiLaSesionTieneCorreo() {
        XCTAssertFalse(BajaApi(api: crearApi()).sabeElCorreo)
        XCTAssertFalse(BajaApi(api: crearApi(), correo: "  ").sabeElCorreo)
        XCTAssertTrue(BajaApi(api: crearApi(), correo: "ana@ejemplo.com").sabeElCorreo)
    }

    func testBajaApiPideElCodigoAlCorreoEscritoSinSesion() async throws {
        let baja = BajaApi(api: crearApi())
        ProtocoloFalso.respuesta = { _ in (200, #"{"ok":true}"#) }
        try await baja.pedirCodigo(a: " ana@ejemplo.com ")
        let peticion = try XCTUnwrap(ProtocoloFalso.peticiones.last)
        XCTAssertEqual(peticion.url?.path, "/api/v1/auth/code/request")
        XCTAssertNil(peticion.value(forHTTPHeaderField: "Authorization"))
        let cuerpo = try XCTUnwrap(ProtocoloFalso.cuerpos.last)
        let texto = String(data: cuerpo, encoding: .utf8) ?? ""
        XCTAssertTrue(texto.contains("ana@ejemplo.com"), texto)
        XCTAssertFalse(texto.contains(" ana"), "sin espacios")
    }
}
