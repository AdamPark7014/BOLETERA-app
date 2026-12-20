import XCTest
@testable import BlackTicket

/// Entrar con el código de 6 dígitos del correo, el alta con solo nombre y correo, y la diferencia entre «la API dijo 401» y
/// «contestó otro servidor» (el candado del entorno de pruebas): lo que Adam vio en TestFlight 1.0.0 (2) el 20-12-2026.

private let accesoComprador = """
{"accessToken":"tok-c","user":{"id":"u7","email":"ana@ejemplo.com","firstName":"Ana","lastName":"Pérez","role":"CUSTOMER"}}
"""

private let cuerpoDelCandado = #"{"message":"Entorno de prueba: inicia sesión en /_acceso"}"#
private let cuerpoDeLaApi401 = #"{"statusCode":401,"message":"Invalid credentials","error":"Unauthorized"}"#

// MARK: - Reglas puras

final class ReglasCodigoTests: XCTestCase {

    func testSoloQuedanLosDigitosYSeisComoMaximo() {
        XCTAssertEqual(ReglasCodigo.soloDigitos("123456"), "123456")
        XCTAssertEqual(ReglasCodigo.soloDigitos("123 456"), "123456")
        XCTAssertEqual(ReglasCodigo.soloDigitos("123-456"), "123456")
        XCTAssertEqual(ReglasCodigo.soloDigitos("12a3b"), "123")
        XCTAssertEqual(ReglasCodigo.soloDigitos("12345678"), "123456")
        XCTAssertEqual(ReglasCodigo.soloDigitos(""), "")
        // Los dígitos de otros alfabetos no valen: el servidor pide 0-9.
        XCTAssertEqual(ReglasCodigo.soloDigitos("١٢٣٤٥٦"), "")
    }

    func testElCodigoEstaCompletoConSeisDigitos() {
        XCTAssertTrue(ReglasCodigo.completo("123456"))
        XCTAssertTrue(ReglasCodigo.completo("123 456"))
        XCTAssertFalse(ReglasCodigo.completo("12345"))
        XCTAssertFalse(ReglasCodigo.completo(""))
    }

    func testElReenvioEsperaLos45SegundosDelServidor() {
        let envio = Date(timeIntervalSince1970: 1_000)
        XCTAssertEqual(ReglasCodigo.segundosParaReenviar(enviadoEn: envio, ahora: envio), 45)
        XCTAssertEqual(ReglasCodigo.segundosParaReenviar(enviadoEn: envio, ahora: envio.addingTimeInterval(13.2)), 32)
        XCTAssertEqual(ReglasCodigo.segundosParaReenviar(enviadoEn: envio, ahora: envio.addingTimeInterval(44.9)), 1)
        XCTAssertEqual(ReglasCodigo.segundosParaReenviar(enviadoEn: envio, ahora: envio.addingTimeInterval(45)), 0)
        XCTAssertEqual(ReglasCodigo.segundosParaReenviar(enviadoEn: envio, ahora: envio.addingTimeInterval(500)), 0)
        // Un reloj que se movió hacia atrás no pasa de 45.
        XCTAssertEqual(ReglasCodigo.segundosParaReenviar(enviadoEn: envio, ahora: envio.addingTimeInterval(-30)), 45)
    }

    func testLaCuentaRegresivaSeEscribeConMinutosYSegundos() {
        XCTAssertEqual(ReglasCodigo.cuenta(45), "0:45")
        XCTAssertEqual(ReglasCodigo.cuenta(7), "0:07")
        XCTAssertEqual(ReglasCodigo.cuenta(0), "0:00")
        XCTAssertEqual(ReglasCodigo.cuenta(-3), "0:00")
        XCTAssertEqual(ReglasCodigo.cuenta(75), "1:15")
    }

    func testElTopeEsDeCincoEnviosPorHora() {
        let ahora = Date(timeIntervalSince1970: 100_000)
        let cuatro = (0..<4).map { ahora.addingTimeInterval(-TimeInterval($0) * 60) }
        XCTAssertTrue(ReglasCodigo.quedanEnvios(cuatro, ahora: ahora))
        let cinco = cuatro + [ahora.addingTimeInterval(-300)]
        XCTAssertFalse(ReglasCodigo.quedanEnvios(cinco, ahora: ahora))
        // Un envío de hace más de una hora ya no cuenta.
        let viejo = cuatro + [ahora.addingTimeInterval(-3601)]
        XCTAssertTrue(ReglasCodigo.quedanEnvios(viejo, ahora: ahora))
        XCTAssertEqual(ReglasCodigo.enviosDeLaUltimaHora(viejo, ahora: ahora), 4)
    }

    func testCuantoFaltaParaOtroEnvioSeCuentaDesdeElMasViejoDeLaHora() {
        let ahora = Date(timeIntervalSince1970: 100_000)
        let envios = [ahora.addingTimeInterval(-3000), ahora.addingTimeInterval(-60)]
        // El más viejo sale de la cuenta dentro de 600 s = 10 min.
        XCTAssertEqual(ReglasCodigo.minutosParaOtroEnvio(envios, ahora: ahora), 10)
        XCTAssertEqual(ReglasCodigo.minutosParaOtroEnvio([], ahora: ahora), 0)
        // Nunca dice 0 min si todavía falta algo.
        XCTAssertEqual(ReglasCodigo.minutosParaOtroEnvio([ahora.addingTimeInterval(-3599)], ahora: ahora), 1)
        XCTAssertTrue(ReglasCodigo.textoDeTopeDeEnvios(minutos: 12).contains("Espera 12 min"))
    }

    func testLaVigenciaSaleDeLaRespuestaYSinDatoSonDiezMinutos() {
        XCTAssertEqual(ReglasCodigo.vigencia(de: Data(#"{"ok":true,"expiresInSeconds":600}"#.utf8)), 600)
        XCTAssertEqual(ReglasCodigo.vigencia(de: Data(#"{"expiresInSeconds":300}"#.utf8)), 300)
        XCTAssertEqual(ReglasCodigo.vigencia(de: Data(#"{"ok":true}"#.utf8)), 600)
        XCTAssertEqual(ReglasCodigo.vigencia(de: Data(#"{"expiresInSeconds":5}"#.utf8)), 600, "una vigencia absurda no vale")
        XCTAssertEqual(ReglasCodigo.vigencia(de: Data(#"{"expiresInSeconds":999999}"#.utf8)), 600)
        XCTAssertEqual(ReglasCodigo.vigencia(de: Data("no es json".utf8)), 600)
        XCTAssertEqual(ReglasCodigo.vigencia(de: nil), 600)
    }
}

final class ErrorCodigoTests: XCTestCase {

    private func api(_ codigo: Int, _ mensaje: String) -> ApiError {
        let cuerpo = #"{"statusCode":\#(codigo),"message":"\#(mensaje)","error":"x"}"#
        return ApiError.desde(codigo: codigo, cuerpo: Data(cuerpo.utf8))
    }

    func testCadaFraseDelServidorSeEntiende() {
        XCTAssertEqual(ErrorCodigo.desde(api(400, "El código no coincide. Te quedan 3 intentos.")), .incorrecto(quedan: 3))
        XCTAssertEqual(ErrorCodigo.desde(api(400, "El código no coincide. Te queda 1 intento.")), .incorrecto(quedan: 1))
        XCTAssertEqual(ErrorCodigo.desde(api(400, "El código venció o ya se usó. Pide uno nuevo.")), .vencido)
        XCTAssertEqual(ErrorCodigo.desde(api(400, "Demasiados intentos. Pide un código nuevo.")), .sinIntentos)
        XCTAssertEqual(ErrorCodigo.desde(api(400, "Escribe los 6 dígitos del código.")), .incompleto)
        XCTAssertEqual(ErrorCodigo.desde(api(429, "ThrottlerException: Too Many Requests")), .limite)
    }

    func testLaFraseDelErrorLeDiceALaPersonaQueHacer() {
        XCTAssertEqual(ErrorCodigo.incorrecto(quedan: 3).mensaje, "El código no coincide. Te quedan 3 intentos.")
        XCTAssertEqual(ErrorCodigo.incorrecto(quedan: 1).mensaje, "El código no coincide. Te queda 1 intento.")
        XCTAssertEqual(ErrorCodigo.incorrecto(quedan: nil).mensaje, "El código no coincide.")
        XCTAssertEqual(ErrorCodigo.vencido.mensaje, "El código venció o ya se usó. Pide uno nuevo.")
        XCTAssertEqual(ErrorCodigo.incompleto.mensaje, "Escribe los 6 dígitos del código.")
    }

    func testSoloUnCodigoVencidoOAgotadoPideOtro() {
        XCTAssertTrue(ErrorCodigo.vencido.pideCodigoNuevo)
        XCTAssertTrue(ErrorCodigo.sinIntentos.pideCodigoNuevo)
        XCTAssertFalse(ErrorCodigo.incorrecto(quedan: 2).pideCodigoNuevo)
        XCTAssertFalse(ErrorCodigo.sinSenal.pideCodigoNuevo)
        XCTAssertFalse(ErrorCodigo.limite.pideCodigoNuevo)
    }

    func testSinCorreoDelServidorSeDiceYSeOfreceLaContrasena() {
        let propio = ErrorCodigo.desde(api(503, "No podemos mandar códigos en este momento. Intenta en un minuto o entra con tu contraseña."))
        if case .sinServicio(let texto) = propio {
            XCTAssertTrue(texto.contains("contraseña"))
        } else {
            XCTFail("debió ser sinServicio: \(propio)")
        }
        // Una saturación de la base («mucha demanda») no trae la frase del código: se dice la de siempre, con la contraseña.
        let saturado = ErrorCodigo.desde(api(503, "Hay mucha demanda en este momento."))
        if case .sinServicio(let texto) = saturado {
            XCTAssertTrue(texto.contains("contraseña"))
        } else {
            XCTFail("debió ser sinServicio: \(saturado)")
        }
        XCTAssertEqual(ErrorCodigo.desde(ApiError.sinConexion), .sinSenal)
        XCTAssertEqual(ErrorCodigo.desde(api(500, "Internal server error")), .otro("El servidor no responde. Inténtalo en un momento."))
        XCTAssertEqual(ErrorCodigo.desde(NSError(domain: "x", code: 1)), .otro("No pudimos completar esto. Inténtalo de nuevo."))
    }

    func testLoQueContestaOtroServidorNoSeTomaPorUnCodigoMalo() {
        let candado = ApiError.desde(codigo: 401, cuerpo: Data(cuerpoDelCandado.utf8))
        XCTAssertEqual(ErrorCodigo.desde(candado), .otroServidor)
        XCTAssertEqual(ErrorCodigo.otroServidor.mensaje, "No pudimos conectar con Black Ticket. Intenta en un momento.")
    }
}

final class ReglasAltaTests: XCTestCase {

    func testElNombreCompletoPideNombreYApellido() {
        XCTAssertNil(ReglasAlta.errorNombre("Ana Pérez"))
        XCTAssertNil(ReglasAlta.errorNombre("  Ana   María  Pérez López "))
        XCTAssertEqual(ReglasAlta.errorNombre(""), "Escribe tu nombre completo.")
        XCTAssertEqual(ReglasAlta.errorNombre("   "), "Escribe tu nombre completo.")
        XCTAssertEqual(ReglasAlta.errorNombre("Ana"), "Escribe tu nombre y tu apellido.")
        XCTAssertEqual(ReglasAlta.errorNombre(String(repeating: "a ", count: 100)), "Ese nombre es muy largo.")
    }

    func testElNombreSeManda_EnUnSoloRenglonSinEspaciosDeMas() {
        XCTAssertEqual(ReglasAlta.nombreLimpio("  Ana \n  Pérez  "), "Ana Pérez")
    }

    func testElCorreoUsaLaMismaRegla() {
        XCTAssertNil(ReglasAlta.errorCorreo("ana@ejemplo.com"))
        XCTAssertEqual(ReglasAlta.errorCorreo(""), "Escribe tu correo.")
        XCTAssertEqual(ReglasAlta.errorCorreo("ana@"), "Revisa el correo: falta el @ o el dominio.")
    }

    func testElCuerpoDelAltaNoLlevaContrasenaNiCelular() {
        let cuerpo = ReglasAlta.cuerpo(nombre: " Ana  Pérez ", correo: " ana@ejemplo.com ")
        XCTAssertEqual(cuerpo["fullName"] as? String, "Ana Pérez")
        XCTAssertEqual(cuerpo["email"] as? String, "ana@ejemplo.com")
        XCTAssertEqual(cuerpo["acceptTerms"] as? Bool, true)
        XCTAssertNil(cuerpo["password"], "sin contraseña el API manda el código al correo")
        XCTAssertNil(cuerpo["phone"], "el celular se pide al primer pago")
    }
}

// MARK: - 401 de la API contra respuesta de otro servidor

final class OtroServidorTests: XCTestCase {

    func testElCandadoDelEntornoDePruebasNoEsUnaContrasenaMala() {
        let e = ApiError.desde(codigo: 401, cuerpo: Data(cuerpoDelCandado.utf8))
        XCTAssertTrue(e.esDeOtroServidor)
        XCTAssertFalse(e.esNoAutorizado, "no es 401 para la app: no cierra la sesión ni dice «Tu sesión venció»")
        XCTAssertEqual(e.codigo, 502)
        XCTAssertEqual(e.mensaje, "No pudimos conectar con Black Ticket. Intenta en un momento.")
        XCTAssertFalse(e.mensaje.contains("contraseña"))
        XCTAssertFalse(e.mensaje.contains("sesión"))
    }

    func testUnProxyOUnaPaginaDeErrorTampocoLoEs() {
        for cuerpo in ["<html><body>401 Authorization Required</body></html>", "401 Unauthorized", #"["x"]"#, "\n"] {
            let e = ApiError.desde(codigo: 401, cuerpo: Data(cuerpo.utf8))
            XCTAssertTrue(e.esDeOtroServidor, cuerpo)
            XCTAssertEqual(e.mensaje, ApiError.mensajeSinServidor)
        }
        // La frase del candado dentro de un JSON propio, con o sin mayúsculas.
        let otro = ApiError.desde(codigo: 401, cuerpo: Data(#"{"error":"x","message":"ENTORNO DE PRUEBA"}"#.utf8))
        XCTAssertTrue(otro.esDeOtroServidor)
    }

    func testUn401DeLaApiSigueSiendoUn401() {
        for cuerpo in [
            cuerpoDeLaApi401,
            #"{"message":"Invalid credentials"}"#,
            #"{"statusCode":401,"message":"Unauthorized"}"#,
            #"{"code":"NONCE_EXPIRED","message":"El código venció."}"#,
        ] {
            let e = ApiError.desde(codigo: 401, cuerpo: Data(cuerpo.utf8))
            XCTAssertFalse(e.esDeOtroServidor, cuerpo)
            XCTAssertTrue(e.esNoAutorizado, cuerpo)
            XCTAssertEqual(e.codigo, 401)
        }
        // Sin cuerpo no hay con qué contradecir a la API.
        XCTAssertTrue(ApiError.desde(codigo: 401, cuerpo: nil).esNoAutorizado)
        XCTAssertTrue(ApiError.desde(codigo: 401, cuerpo: Data()).esNoAutorizado)
    }

    func testSoloLosCuatrocientosUnoSeReclasifican() {
        XCTAssertEqual(ApiError.desde(codigo: 403, cuerpo: Data(cuerpoDelCandado.utf8)).codigo, 403)
        XCTAssertEqual(ApiError.desde(codigo: 500, cuerpo: Data("<html>".utf8)).codigo, 500)
        XCTAssertFalse(ApiError.desde(codigo: 403, cuerpo: Data(cuerpoDelCandado.utf8)).esDeOtroServidor)
    }
}

// MARK: - Sesión contra un «servidor» inventado

@MainActor
final class EntradaConCodigoTests: XCTestCase {

    private func crear(almacen: AlmacenMemoria = AlmacenMemoria()) -> (SessionStore, AlmacenMemoria) {
        ProtocoloFalso.reiniciar()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let nombre = "BlackTicketPruebasCodigo"
        let defaults = UserDefaults(suiteName: nombre) ?? .standard
        defaults.removePersistentDomain(forName: nombre)
        let sesion = SessionStore(
            almacen: almacen,
            defaults: defaults,
            apiBase: URL(string: "https://api.prueba.test/api/v1")!,
            urlSession: URLSession(configuration: config)
        )
        return (sesion, almacen)
    }

    private func cuerpoEnviado(_ indice: Int) throws -> [String: Any] {
        let datos = try XCTUnwrap(ProtocoloFalso.cuerpos[safe: indice])
        return try XCTUnwrap(try JSONSerialization.jsonObject(with: datos) as? [String: Any])
    }

    // El candado

    func testEntrarContraElCandadoDiceNoPudimosConectarYNoCierraNada() async {
        let (sesion, almacen) = crear()
        ProtocoloFalso.respuesta = { _ in (401, cuerpoDelCandado) }
        do {
            try await sesion.entrar(correo: "ana@ejemplo.com", contrasena: "clave-larga-1")
            XCTFail("debió fallar")
        } catch let error as ApiError {
            XCTAssertEqual(error.mensaje, "No pudimos conectar con Black Ticket. Intenta en un momento.")
            XCTAssertTrue(error.esDeOtroServidor)
        } catch {
            XCTFail("error inesperado: \(error)")
        }
        XCTAssertFalse(sesion.estaAutenticado)
        XCTAssertNil(almacen.leerTexto("accessToken"))
        XCTAssertNil(sesion.avisoDeEntrada, "el candado no es una sesión vencida")
    }

    func testEntrarConLaClaveMalaSoloLoDiceCuandoLaApiLoDice() async {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in (401, cuerpoDeLaApi401) }
        do {
            try await sesion.entrar(correo: "ana@ejemplo.com", contrasena: "mala")
            XCTFail("debió fallar")
        } catch let error as ApiError {
            XCTAssertEqual(error.codigo, 401)
            XCTAssertEqual(error.mensaje, "Correo o contraseña incorrectos.")
        } catch {
            XCTFail("error inesperado: \(error)")
        }
    }

    func testElCandadoConLaSesionPuestaNoLaCierraNiRepiteElAviso() async throws {
        let (sesion, almacen) = crear()
        ProtocoloFalso.respuesta = { peticion in
            if peticion.url?.path.hasSuffix("/auth/me") == true { return (401, cuerpoDelCandado) }
            return (200, accesoComprador)
        }
        try await sesion.verificarCodigo(correo: "ana@ejemplo.com", codigo: "123456")
        XCTAssertTrue(sesion.estaAutenticado)

        await sesion.refrescarCuenta()
        // El cierre por 401 (si lo hubiera) corre en otra tarea del actor principal: se le da tiempo.
        try await Task.sleep(nanoseconds: 400_000_000)

        XCTAssertTrue(sesion.estaAutenticado, "una respuesta del candado no vence la sesión")
        XCTAssertNil(sesion.avisoDeEntrada)
        XCTAssertEqual(almacen.leerTexto("accessToken"), "tok-c")
    }

    func testUn401DeLaApiConLaSesionPuestaSiLaCierraConSuAviso() async throws {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { peticion in
            if peticion.url?.path.hasSuffix("/auth/me") == true { return (401, #"{"statusCode":401,"message":"Unauthorized"}"#) }
            return (200, accesoComprador)
        }
        try await sesion.verificarCodigo(correo: "ana@ejemplo.com", codigo: "123456")
        await sesion.refrescarCuenta()
        for _ in 0..<40 where sesion.estaAutenticado {
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        XCTAssertFalse(sesion.estaAutenticado)
        XCTAssertEqual(sesion.avisoDeEntrada, "Tu sesión venció. Vuelve a entrar.")
    }

    // El código

    func testPedirElCodigoManda_ElCorreoLimpioSinSesionYDevuelveLaVigencia() async throws {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in (201, #"{"ok":true,"message":"Si el correo tiene cuenta…","expiresInSeconds":600}"#) }

        let vigencia = try await sesion.pedirCodigo(correo: "  ana@ejemplo.com ")

        XCTAssertEqual(vigencia, 600)
        let peticion = try XCTUnwrap(ProtocoloFalso.peticiones.last)
        XCTAssertEqual(peticion.httpMethod, "POST")
        XCTAssertEqual(peticion.url?.path, "/api/v1/auth/code/request")
        XCTAssertNil(peticion.value(forHTTPHeaderField: "Authorization"))
        XCTAssertEqual(try cuerpoEnviado(0)["email"] as? String, "ana@ejemplo.com")
        XCTAssertFalse(sesion.estaAutenticado, "pedir el código no abre sesión")
    }

    func testVerificarElCodigoAbreLaMismaSesionQueElLogin() async throws {
        let (sesion, almacen) = crear()
        ProtocoloFalso.respuesta = { _ in (201, accesoComprador) }

        try await sesion.verificarCodigo(correo: " ana@ejemplo.com ", codigo: "123 456")

        XCTAssertTrue(sesion.estaAutenticado)
        XCTAssertEqual(sesion.usuario?.id, "u7")
        XCTAssertEqual(sesion.perfilActivo, .comprador)
        XCTAssertEqual(almacen.leerTexto("accessToken"), "tok-c")
        let peticion = try XCTUnwrap(ProtocoloFalso.peticiones.last)
        XCTAssertEqual(peticion.url?.path, "/api/v1/auth/code/verify")
        let cuerpo = try cuerpoEnviado(0)
        XCTAssertEqual(cuerpo["email"] as? String, "ana@ejemplo.com")
        XCTAssertEqual(cuerpo["code"] as? String, "123456", "el servidor recibe solo los seis dígitos")
    }

    func testUnCodigoMaloNoAbreSesionYDiceCuantosIntentosQuedan() async {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in
            (400, #"{"statusCode":400,"message":"El código no coincide. Te quedan 4 intentos.","error":"Bad Request"}"#)
        }
        do {
            try await sesion.verificarCodigo(correo: "ana@ejemplo.com", codigo: "000000")
            XCTFail("debió fallar")
        } catch {
            XCTAssertEqual(ErrorCodigo.desde(error), .incorrecto(quedan: 4))
        }
        XCTAssertFalse(sesion.estaAutenticado)
    }

    func testElAltaSinContrasenaCreaLaCuentaYManda_ElCodigoSinAbrirSesion() async throws {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in (201, #"{"ok":true,"expiresInSeconds":600,"next":"verify-code"}"#) }

        let vigencia = try await sesion.registrarSinClave(nombre: "Ana  Pérez", correo: "ana@ejemplo.com")

        XCTAssertEqual(vigencia, 600)
        XCTAssertFalse(sesion.estaAutenticado, "la sesión sale de verificar el código")
        let peticion = try XCTUnwrap(ProtocoloFalso.peticiones.last)
        XCTAssertEqual(peticion.url?.path, "/api/v1/auth/register")
        let cuerpo = try cuerpoEnviado(0)
        XCTAssertEqual(cuerpo["fullName"] as? String, "Ana Pérez")
        XCTAssertEqual(cuerpo["email"] as? String, "ana@ejemplo.com")
        XCTAssertEqual(cuerpo["acceptTerms"] as? Bool, true)
        XCTAssertNil(cuerpo["password"])
        XCTAssertNil(cuerpo["phone"])
    }

    // El modelo de la pantalla del código

    func testElReenvioNoSaleAntesDeLos45SegundosNiPasaDeCinco() async {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in (201, #"{"ok":true,"expiresInSeconds":600}"#) }
        let inicio = Date()
        let modelo = CodigoModelo(correo: "Ana@Ejemplo.com", deAlta: false, vigenciaSegundos: 600, ahora: inicio)
        XCTAssertEqual(modelo.correo, "ana@ejemplo.com")

        await modelo.reenviar(sesion: sesion, ahora: inicio.addingTimeInterval(10))
        XCTAssertTrue(ProtocoloFalso.peticiones.isEmpty, "antes de los 45 s el servidor no mandaría nada: ni se pide")

        await modelo.reenviar(sesion: sesion, ahora: inicio.addingTimeInterval(46))
        XCTAssertEqual(ProtocoloFalso.peticiones.count, 1)
        XCTAssertEqual(modelo.aviso, "Te mandamos otro código.")
        XCTAssertEqual(modelo.envios.count, 2)

        // Tres envíos más en la misma hora llegan al tope de cinco.
        modelo.registrarEnvio(vigenciaSegundos: 600, ahora: inicio.addingTimeInterval(100))
        modelo.registrarEnvio(vigenciaSegundos: 600, ahora: inicio.addingTimeInterval(200))
        modelo.registrarEnvio(vigenciaSegundos: 600, ahora: inicio.addingTimeInterval(300))
        XCTAssertEqual(modelo.envios.count, 5)
        await modelo.reenviar(sesion: sesion, ahora: inicio.addingTimeInterval(400))
        XCTAssertEqual(ProtocoloFalso.peticiones.count, 1, "al quinto envío de la hora ya no se pide otro")
        XCTAssertEqual(modelo.error.map { $0.mensaje.contains("Espera") }, true)
    }

    func testUnCodigoIncompletoNoSeMandaAlServidor() async {
        let (sesion, _) = crear()
        let modelo = CodigoModelo(correo: "ana@ejemplo.com", deAlta: true, vigenciaSegundos: 600)
        modelo.codigo = "123"
        await modelo.verificar(sesion: sesion)
        XCTAssertEqual(modelo.error, .incompleto)
        XCTAssertTrue(ProtocoloFalso.peticiones.isEmpty)
    }

    func testUnCodigoMalEscritoSeBorraParaEscribirOtro() async {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in
            (400, #"{"statusCode":400,"message":"El código no coincide. Te quedan 4 intentos.","error":"Bad Request"}"#)
        }
        let modelo = CodigoModelo(correo: "ana@ejemplo.com", deAlta: false, vigenciaSegundos: 600)
        modelo.codigo = "000000"
        await modelo.verificar(sesion: sesion)
        XCTAssertEqual(modelo.error, .incorrecto(quedan: 4))
        XCTAssertEqual(modelo.codigo, "")
        XCTAssertFalse(modelo.verificando)
    }

    func testSinSenalElCodigoSeConservaParaReintentar() async {
        let (sesion, _) = crear()
        // Sin respuesta configurada el servidor falso contesta 500; con el candado, 401 ajeno: en los dos el código se queda.
        ProtocoloFalso.respuesta = { _ in (401, cuerpoDelCandado) }
        let modelo = CodigoModelo(correo: "ana@ejemplo.com", deAlta: false, vigenciaSegundos: 600)
        modelo.codigo = "123456"
        await modelo.verificar(sesion: sesion)
        XCTAssertEqual(modelo.error, .otroServidor)
        XCTAssertEqual(modelo.codigo, "123456")
        XCTAssertFalse(sesion.estaAutenticado)
    }
}

// MARK: - La contraseña no se «encima»

final class CampoDeClaveTests: XCTestCase {

    func testEnUnTelefonoDeVerdadNoHayCapaPropiaDePuntos() {
        // Sin `-BT_PUNTOS_PROPIOS 1` (solo lo pone el guion de capturas) ni en pruebas ni en tiendas se dibuja una segunda capa
        // de puntos encima de la del sistema: era lo que hacía que la contraseña saliera «encimada» en TestFlight.
        XCTAssertFalse(AuthRonda8.puntosPropiosActivos)
    }

    func testLosCamposDelAltaVanEnElOrdenDeLaPantalla() {
        XCTAssertEqual(AuthRonda8.ordenAlta, [.nombre, .correo, .terminos])
        XCTAssertEqual(
            AuthRonda8.primerCampoConError(enOrden: AuthRonda8.ordenAlta, conError: [.terminos, .correo]), AuthCampo.correo)
        XCTAssertEqual(
            AuthRonda8.primerCampoConError(enOrden: AuthRonda8.ordenAlta, conError: [.terminos]), AuthCampo.terminos)
        XCTAssertNil(AuthRonda8.primerCampoConError(enOrden: AuthRonda8.ordenAlta, conError: []))
    }
}

private extension Array {
    subscript(safe indice: Int) -> Element? { indices.contains(indice) ? self[indice] : nil }
}
