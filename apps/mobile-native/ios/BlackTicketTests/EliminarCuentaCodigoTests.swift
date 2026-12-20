import XCTest
@testable import BlackTicket

/// Un servicio de baja que además cuenta cuántos códigos se pidieron al correo.
private final class ServicioConCodigoFalso: ServicioBaja {
    var respuestas: [Result<ResultadoBaja, Error>]
    var reautenticaciones: [Reautenticacion] = []
    var confirmaciones: [Bool] = []
    var codigosPedidos = 0
    var falloAlPedirCodigo: Error?

    init(_ respuestas: [Result<ResultadoBaja, Error>]) { self.respuestas = respuestas }

    func eliminar(_ reauth: Reautenticacion, confirmar: Bool) async throws -> ResultadoBaja {
        reautenticaciones.append(reauth)
        confirmaciones.append(confirmar)
        guard !respuestas.isEmpty else { return .eliminada(boletosPerdidos: 0) }
        return try respuestas.removeFirst().get()
    }

    func pedirCodigo() async throws {
        codigosPedidos += 1
        if let falloAlPedirCodigo { throw falloAlPedirCodigo }
    }
}

private func rechazoDeCodigo(_ motivo: MotivoBaja, _ mensaje: String, metodos: [MetodoReauth] = []) -> ResultadoBaja {
    .rechazada(RechazoBaja(motivo: motivo, mensaje: mensaje, metodos: metodos))
}

private func sinProveedor(_ proveedor: ProveedorSocial) async -> ResultadoProveedor {
    XCTFail("con código no se pide nada a \(proveedor.nombre)")
    return .cancelado
}

/// Cuentas sin contraseña (entran con el código del correo): borran con ese código. `POST auth/code/request` y luego la baja con
/// `{ code }`; el API gasta el código antes de revisar el resto, así que un rechazo de negocio pide uno nuevo.
@MainActor
final class EliminarCuentaConCodigoTests: XCTestCase {

    func testElMetodoCodigoSeLlamaComoLoGuardaLaSesionYComoLoPideElApi() {
        XCTAssertEqual(MetodoReauth(rawValue: "codigo"), .codigo)
        XCTAssertEqual(MetodoReauth(claveDelApi: "code"), .codigo)
        XCTAssertNil(MetodoReauth.codigo.proveedor)
        XCTAssertFalse(Reautenticacion.codigo("123456").esSocial)
        XCTAssertTrue(Reautenticacion.codigo("123456").esCodigo)
        XCTAssertFalse("\(Reautenticacion.codigo("987654"))".contains("987654"), "el código no se imprime")
    }

    func testElCuerpoDeLaBajaLlevaSoloLasCifras() {
        XCTAssertEqual(BajaLogica.cuerpoDeBaja(.codigo("123 456"))["code"] as? String, "123456")
        XCTAssertEqual(BajaLogica.codigoLimpio("12-34 56789"), "123456", "tope de 6 dígitos")
        XCTAssertEqual(BajaLogica.codigoLimpio("abc"), "")
    }

    func testSinNingunaCredencialElApiPideElCodigoYLaHojaLoOfrece() {
        let cuerpo = Data(#"{"statusCode":400,"code":"REAUTH_REQUIRED","message":"Pide el código que llega a tu correo","methods":["code"]}"#.utf8)
        let error = ApiError(
            codigo: 400, mensaje: "x", mensajeServidor: "Pide el código que llega a tu correo", razon: nil,
            codigoError: "REAUTH_REQUIRED", reintentarEnSegundos: nil, cuerpo: cuerpo
        )
        guard case .rechazada(let r) = BajaLogica.interpretar(error, usada: .contrasena("x")) else { return XCTFail("rechazo") }
        XCTAssertEqual(r.motivo, .faltaCredencial)
        XCTAssertEqual(r.metodos, [.codigo])
        XCTAssertTrue(r.mensaje.contains("código"))
        XCTAssertFalse(r.soloSoporte)
    }

    func testUnCodigoQueNoCoincideSeMarcaEnSuCampo() {
        let error = ApiError(
            codigo: 400, mensaje: "El código no coincide. Te quedan 2 intentos.",
            mensajeServidor: "El código no coincide. Te quedan 2 intentos.", razon: nil, codigoError: nil,
            reintentarEnSegundos: nil, cuerpo: nil
        )
        guard case .rechazada(let r) = BajaLogica.interpretar(error, usada: .codigo("111111")) else { return XCTFail("rechazo") }
        XCTAssertEqual(r.motivo, .codigoIncorrecto)
        XCTAssertEqual(r.mensaje, "El código no coincide. Te quedan 2 intentos.")
    }

    func testElPrimerToquePideElCodigoYNoElimina() async {
        let servicio = ServicioConCodigoFalso([])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .codigo, disponibles: [])
        XCTAssertTrue(flujo.estado.ofreceCodigo)
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(servicio.codigosPedidos, 1)
        XCTAssertTrue(servicio.reautenticaciones.isEmpty, "todavía no se manda la baja")
        XCTAssertTrue(flujo.estado.codigoPedido)
        XCTAssertEqual(flujo.estado.codigo, "")
    }

    func testConElCodigoEscritoSeEliminaUnaVez() async {
        let servicio = ServicioConCodigoFalso([.success(.eliminada(boletosPerdidos: 0))])
        var eliminadas = 0
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .codigo, disponibles: [], alEliminada: { eliminadas += 1 })
        await flujo.pedirCodigo()
        flujo.escribirCodigo("123 456")
        await flujo.confirmar(obtenerPrueba: sinProveedor)

        XCTAssertEqual(flujo.estado.paso, .eliminada)
        XCTAssertEqual(eliminadas, 1)
        XCTAssertEqual(servicio.reautenticaciones.count, 1)
        if case .codigo(let c) = servicio.reautenticaciones[0] { XCTAssertEqual(c, "123456") } else { XCTFail("debía ir el código") }
    }

    func testUnCodigoIncompletoNoSeMandaYSeMarcaEnSuCampo() async {
        let servicio = ServicioConCodigoFalso([])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .codigo, disponibles: [])
        await flujo.pedirCodigo()
        flujo.escribirCodigo("123")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(flujo.estado.errorCodigo, "Escribe los 6 dígitos del código.")
        XCTAssertTrue(servicio.reautenticaciones.isEmpty)
    }

    func testUnCodigoQueNoCoincideSeQuedaParaVolverAEscribir() async {
        let servicio = ServicioConCodigoFalso([.success(rechazoDeCodigo(.codigoIncorrecto, "El código no coincide. Te queda 1 intento."))])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .codigo, disponibles: [])
        await flujo.pedirCodigo()
        flujo.escribirCodigo("000000")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(flujo.estado.errorCodigo, "El código no coincide. Te queda 1 intento.")
        XCTAssertTrue(flujo.estado.codigoPedido, "el código sigue vivo: se puede volver a escribir")
    }

    func testUnCodigoAgotadoPideOtro() async {
        let servicio = ServicioConCodigoFalso([.success(rechazoDeCodigo(.codigoIncorrecto, "Demasiados intentos. Pide un código nuevo."))])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .codigo, disponibles: [])
        await flujo.pedirCodigo()
        flujo.escribirCodigo("000000")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertFalse(flujo.estado.codigoPedido)
        XCTAssertEqual(flujo.estado.codigo, "")
    }

    func testTrasLosBoletosQueSePierdenElCodigoSeGastoYSePideUnoNuevo() async {
        let boleto = BoletoPorPerder(id: "t1", evento: "Show", iniciaIso: nil, lugar: nil)
        let servicio = ServicioConCodigoFalso([
            .success(.confirmarBoletos(total: 1, boletos: [boleto])),
            .success(.eliminada(boletosPerdidos: 1)),
        ])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .codigo, disponibles: [])
        await flujo.pedirCodigo()
        flujo.escribirCodigo("123456")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(flujo.estado.paso, .confirmarBoletos)
        XCTAssertFalse(flujo.estado.codigoPedido, "el API ya gastó ese código")
        XCTAssertEqual(flujo.estado.codigo, "")

        // Sin código nuevo no se puede eliminar: el primer toque lo pide.
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(servicio.codigosPedidos, 2)
        XCTAssertEqual(servicio.reautenticaciones.count, 1)

        flujo.escribirCodigo("654321")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(flujo.estado.paso, .eliminada)
        XCTAssertEqual(servicio.confirmaciones, [false, true], "la segunda llamada acepta perder los boletos")
    }

    func testPedirElCodigoFallaSinSenalYSeDiceSinMarcarElCampo() async {
        let servicio = ServicioConCodigoFalso([])
        servicio.falloAlPedirCodigo = ApiError.sinConexion
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .codigo, disponibles: [])
        await flujo.pedirCodigo()
        XCTAssertFalse(flujo.estado.codigoPedido)
        XCTAssertNotNil(flujo.estado.mensaje)
        XCTAssertFalse(flujo.estado.pidiendoCodigo)
    }

    func testUnaCuentaConContrasenaQueEntroConCodigoPasaALaContrasenaSiElApiLaPide() async {
        let servicio = ServicioConCodigoFalso([.success(rechazoDeCodigo(.faltaCredencial, "Escribe tu contraseña.", metodos: [.contrasena]))])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .codigo, disponibles: [])
        await flujo.pedirCodigo()
        flujo.escribirCodigo("123456")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(flujo.estado.metodo, .contrasena)
        XCTAssertEqual(flujo.estado.paso, .pedirCredencial)
        // Y desde ahí todavía puede volver al código.
        XCTAssertTrue(flujo.estado.ofreceCodigo)
    }

    func testCambiarDeMetodoLimpiaLoDelCodigo() async {
        let servicio = ServicioConCodigoFalso([])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .codigo, disponibles: [])
        await flujo.pedirCodigo()
        flujo.escribirCodigo("123456")
        flujo.cambiarMetodo(.contrasena)
        flujo.cambiarMetodo(.codigo)
        XCTAssertEqual(flujo.estado.codigo, "")
        XCTAssertFalse(flujo.estado.codigoPedido)
    }
}

/// `BajaApi`: el código viaja en `{ code }` y se pide a `auth/code/request` con el correo de la cuenta.
@MainActor
final class BajaApiCodigoTests: XCTestCase {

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

    func testPedirElCodigoLlamaAlApiConElCorreoSinSesion() async throws {
        let baja = BajaApi(api: crearApi(), correo: "ana@ejemplo.com")
        ProtocoloFalso.respuesta = { _ in (200, #"{"ok":true}"#) }
        try await baja.pedirCodigo()
        let peticion = try XCTUnwrap(ProtocoloFalso.peticiones.last)
        XCTAssertEqual(peticion.url?.path, "/api/v1/auth/code/request")
        XCTAssertNil(peticion.value(forHTTPHeaderField: "Authorization"))
        let cuerpo = try XCTUnwrap(ProtocoloFalso.cuerpos.last)
        XCTAssertTrue(String(data: cuerpo, encoding: .utf8)?.contains("ana@ejemplo.com") == true)
    }

    func testSinCorreoNoSePideNadaYSeDiceQueHacer() async {
        let baja = BajaApi(api: crearApi())
        do {
            try await baja.pedirCodigo()
            XCTFail("debió fallar")
        } catch let e as ApiError {
            XCTAssertTrue(e.mensaje.contains("soporte"))
        } catch {
            XCTFail("error inesperado")
        }
        XCTAssertTrue(ProtocoloFalso.peticiones.isEmpty)
    }

    func testLaBajaConCodigoMandaElCodigoEnElCuerpo() async throws {
        let baja = BajaApi(api: crearApi(), correo: "ana@ejemplo.com")
        ProtocoloFalso.respuesta = { _ in (200, #"{"ok":true,"deleted":true,"forfeitedTickets":0}"#) }
        let resultado = try await baja.eliminar(.codigo("123456"), confirmar: false)
        XCTAssertEqual(resultado, .eliminada(boletosPerdidos: 0))
        let peticion = try XCTUnwrap(ProtocoloFalso.peticiones.last)
        XCTAssertEqual(peticion.httpMethod, "DELETE")
        XCTAssertEqual(peticion.url?.path, "/api/v1/auth/me")
        let cuerpo = try XCTUnwrap(ProtocoloFalso.cuerpos.last)
        XCTAssertTrue(String(data: cuerpo, encoding: .utf8)?.contains("123456") == true)
    }
}
