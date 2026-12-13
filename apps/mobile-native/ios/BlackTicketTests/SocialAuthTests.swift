import XCTest
@testable import BlackTicket

/// Una caja que se puede cambiar desde un cierre sin pelearse con el compilador (contar llamadas, guardar lo mandado).
final class CajaDePrueba<Valor> {
    var valor: Valor
    init(_ valor: Valor) { self.valor = valor }
}

/// Un error del API con su código de HTTP y su `code`, como lo manda el servidor.
func errorDeApi(_ http: Int, _ code: String? = nil, mensaje: String? = nil, extra: [String: Any] = [:]) -> ApiError {
    var cuerpo: [String: Any] = extra
    if let code { cuerpo["code"] = code }
    if let mensaje { cuerpo["message"] = mensaje }
    let datos = try? JSONSerialization.data(withJSONObject: cuerpo)
    return ApiError.desde(codigo: http, cuerpo: datos)
}

/// Entrar con Apple y con Google: criptografía (sha256 del nonce, PKCE), dirección de Google, lectura de las
/// respuestas, errores en palabras y el orden del flujo con su único reintento. Todo sin red ni ventanas.
final class SocialAuthTests: XCTestCase {

    private let clienteDePrueba = "123456-abcdef.apps.googleusercontent.com"
    private let esquemaDePrueba = "com.googleusercontent.apps.123456-abcdef"

    // MARK: Criptografía

    func testSha256DelNonceEsHexadecimalEnMinusculas() {
        // Vectores de FIPS 180-2.
        XCTAssertEqual(
            CriptoSocial.sha256Hex("abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        )
        XCTAssertEqual(
            CriptoSocial.sha256Hex(""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        )
        XCTAssertEqual(CriptoSocial.sha256Hex("nonce-del-servidor").count, 64)
    }

    func testBase64UrlNoLlevaMasBarraNiRelleno() {
        // 0xFB 0xFF 0xFE en base64 normal es «+//+».
        XCTAssertEqual(CriptoSocial.base64Url(Data([0xFB, 0xFF, 0xFE])), "-__-")
        // Un byte sobrante deja «==» de relleno: aquí se quita.
        XCTAssertEqual(CriptoSocial.base64Url(Data([0xFF])), "_w")
        XCTAssertEqual(CriptoSocial.base64Url(Data()), "")
    }

    func testElDesafioDePkceEsElDelRfc7636() {
        // Apéndice B del RFC 7636.
        let verificador = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
        XCTAssertEqual(
            CriptoSocial.desafioPkce(verificador: verificador),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        )
    }

    func testLoAleatorioEsLargoUnicoYSeguroParaUrl() {
        let a = CriptoSocial.aleatorio()
        let b = CriptoSocial.aleatorio()
        XCTAssertEqual(a.count, 43, "32 bytes en base64 de URL sin relleno")
        XCTAssertNotEqual(a, b)
        let permitidos = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_")
        XCTAssertTrue(a.unicodeScalars.allSatisfy { permitidos.contains($0) })
        // El verificador de PKCE debe medir entre 43 y 128 caracteres.
        XCTAssertTrue((43...128).contains(a.count))
    }

    // MARK: Google: esquema y dirección

    func testElEsquemaEsElClienteAlReves() {
        XCTAssertEqual(GoogleOAuth.esquema(clientId: clienteDePrueba), esquemaDePrueba)
        XCTAssertEqual(GoogleOAuth.esquema(clientId: "  \(clienteDePrueba)\n"), esquemaDePrueba)
        XCTAssertEqual(GoogleOAuth.redireccion(clientId: clienteDePrueba), esquemaDePrueba + ":/oauth2redirect")
    }

    func testUnClienteSinFormaDeGoogleNoSeAcepta() {
        XCTAssertNil(GoogleOAuth.esquema(clientId: ""))
        XCTAssertNil(GoogleOAuth.esquema(clientId: "   "))
        XCTAssertNil(GoogleOAuth.esquema(clientId: "$(GOOGLE_IOS_CLIENT_ID)"))
        XCTAssertNil(GoogleOAuth.esquema(clientId: ".apps.googleusercontent.com"))
        XCTAssertNil(GoogleOAuth.esquema(clientId: "123456-abcdef"))
        XCTAssertFalse(GoogleOAuth.estaConfigurado(clientId: ""))
        XCTAssertTrue(GoogleOAuth.estaConfigurado(clientId: clienteDePrueba))
    }

    func testLaSolicitudLlevaPkceEstadoYElNonceTalCual() throws {
        let nonce = "a+b/c=="
        let solicitud = try XCTUnwrap(GoogleOAuth.armarSolicitud(
            clientId: clienteDePrueba, nonce: nonce, verificador: "verificador-123", estado: "estado-456"
        ))
        XCTAssertEqual(solicitud.esquema, esquemaDePrueba)
        XCTAssertEqual(solicitud.redireccion, esquemaDePrueba + ":/oauth2redirect")
        XCTAssertEqual(solicitud.verificador, "verificador-123")
        XCTAssertEqual(solicitud.estado, "estado-456")

        let texto = solicitud.url.absoluteString
        XCTAssertTrue(texto.hasPrefix("https://accounts.google.com/o/oauth2/v2/auth?"))
        // El `+`, la `/` y el `=` del nonce nunca quedan sueltos: se leerían como espacio, ruta o separador.
        XCTAssertTrue(texto.contains("nonce=a%2Bb%2Fc%3D%3D"), texto)

        let partes = try XCTUnwrap(URLComponents(url: solicitud.url, resolvingAgainstBaseURL: false))
        var valores: [String: String] = [:]
        for elemento in partes.queryItems ?? [] { valores[elemento.name] = elemento.value }
        XCTAssertEqual(valores["client_id"], clienteDePrueba)
        XCTAssertEqual(valores["response_type"], "code")
        XCTAssertEqual(valores["scope"], "openid email profile")
        XCTAssertEqual(valores["code_challenge_method"], "S256")
        XCTAssertEqual(valores["code_challenge"], CriptoSocial.desafioPkce(verificador: "verificador-123"))
        XCTAssertEqual(valores["state"], "estado-456")
        XCTAssertEqual(valores["nonce"], nonce, "lo que lee Google es el nonce original")
        XCTAssertEqual(valores["redirect_uri"], esquemaDePrueba + ":/oauth2redirect")
        XCTAssertNil(valores["client_secret"], "un cliente de iOS no usa secreto")
        XCTAssertFalse(texto.contains("verificador-123"), "el verificador no sale en la dirección")
    }

    func testSinClienteNoHaySolicitud() {
        XCTAssertNil(GoogleOAuth.armarSolicitud(clientId: "", nonce: "n", verificador: "v", estado: "e"))
    }

    // MARK: Google: regreso y canje

    func testElRegresoConCodigoYEstadoIgualDaElCodigo() throws {
        let url = try XCTUnwrap(URL(string: esquemaDePrueba + ":/oauth2redirect?code=4%2F0AbC&state=estado-1"))
        XCTAssertEqual(GoogleOAuth.leerRegreso(url, estadoEsperado: "estado-1"), .codigo("4/0AbC"))
    }

    func testUnEstadoDistintoSeRechaza() throws {
        let url = try XCTUnwrap(URL(string: esquemaDePrueba + ":/oauth2redirect?code=abc&state=otro"))
        guard case .falla = GoogleOAuth.leerRegreso(url, estadoEsperado: "estado-1") else {
            return XCTFail("un estado ajeno no debe aceptarse")
        }
    }

    func testCancelarEnGoogleNoEsUnError() throws {
        let url = try XCTUnwrap(URL(string: esquemaDePrueba + ":/oauth2redirect?error=access_denied&state=estado-1"))
        XCTAssertEqual(GoogleOAuth.leerRegreso(url, estadoEsperado: "estado-1"), .cancelado)
    }

    func testOtroErrorDeGoogleSiSeDice() throws {
        let url = try XCTUnwrap(URL(string: esquemaDePrueba + ":/oauth2redirect?error=server_error"))
        guard case .falla(let mensaje) = GoogleOAuth.leerRegreso(url, estadoEsperado: "x") else {
            return XCTFail("debió fallar")
        }
        XCTAssertTrue(mensaje.contains("Google"))
    }

    func testUnRegresoSinCodigoFalla() throws {
        let url = try XCTUnwrap(URL(string: esquemaDePrueba + ":/oauth2redirect?state=estado-1"))
        guard case .falla = GoogleOAuth.leerRegreso(url, estadoEsperado: "estado-1") else {
            return XCTFail("sin código no hay nada que canjear")
        }
    }

    func testElCanjeMandaElVerificadorYLaMismaRedireccion() throws {
        let solicitud = try XCTUnwrap(GoogleOAuth.armarSolicitud(
            clientId: clienteDePrueba, nonce: "n", verificador: "verif-1", estado: "e"
        ))
        let cuerpo = GoogleOAuth.cuerpoDelCanje(clientId: clienteDePrueba, codigo: "4/0AbC", solicitud: solicitud)
        let texto = String(decoding: cuerpo, as: UTF8.self)
        XCTAssertTrue(texto.contains("grant_type=authorization_code"))
        XCTAssertTrue(texto.contains("code_verifier=verif-1"))
        XCTAssertTrue(texto.contains("code=4%2F0AbC"))
        XCTAssertTrue(texto.contains("client_id=123456-abcdef.apps.googleusercontent.com"))
        XCTAssertTrue(texto.contains("redirect_uri=com.googleusercontent.apps.123456-abcdef%3A%2Foauth2redirect"), texto)
        XCTAssertFalse(texto.contains("client_secret"))
        XCTAssertEqual(GoogleOAuth.direccionToken.absoluteString, "https://oauth2.googleapis.com/token")
    }

    func testSeLeeElIdTokenDeLaRespuestaDeGoogle() {
        XCTAssertEqual(GoogleOAuth.leerIdToken(Data(#"{"access_token":"a","id_token":"eyJ.x.y"}"#.utf8)), "eyJ.x.y")
        XCTAssertNil(GoogleOAuth.leerIdToken(Data(#"{"access_token":"a"}"#.utf8)))
        XCTAssertNil(GoogleOAuth.leerIdToken(Data(#"{"id_token":""}"#.utf8)))
        XCTAssertNil(GoogleOAuth.leerIdToken(Data("no es json".utf8)))
    }

    /// Lo que hay en `project.yml` (`GOOGLE_IOS_CLIENT_ID` y `GOOGLE_IOS_ESQUEMA`) tiene que corresponderse: Xcode no
    /// puede invertir el cliente, así que son dos ajustes y una prueba que avisa si uno cambia sin el otro.
    func testElEsquemaDelInfoPlistCorrespondeAlClienteDeGoogle() {
        let cliente = Configuracion.googleIosClientId
        guard let esperado = GoogleOAuth.esquema(clientId: cliente) else { return }  // sin cliente: el botón se esconde
        let infoPlist = Bundle(for: SessionStore.self).infoDictionary ?? [:]
        let tipos = (infoPlist["CFBundleURLTypes"] as? [[String: Any]]) ?? []
        let esquemas = tipos.flatMap { ($0["CFBundleURLSchemes"] as? [String]) ?? [] }
        XCTAssertTrue(esquemas.contains(esperado), "falta el esquema \(esperado) en CFBundleURLTypes: \(esquemas)")
    }

    // MARK: Respuestas del servidor

    func testSeLeenLosAvisosDeLaRespuestaDeEntrar() {
        let nueva = SocialAuth.leerAcceso(Data(#"{"accessToken":"t","isNewAccount":true,"passwordRemoved":false}"#.utf8))
        XCTAssertEqual(nueva, AccesoSocial(cuentaNueva: true, contrasenaQuitada: false))
        let ligada = SocialAuth.leerAcceso(Data(#"{"accessToken":"t","passwordRemoved":true}"#.utf8))
        XCTAssertEqual(ligada, AccesoSocial(cuentaNueva: false, contrasenaQuitada: true))
        XCTAssertEqual(SocialAuth.leerAcceso(Data("basura".utf8)), AccesoSocial(cuentaNueva: false, contrasenaQuitada: false))
    }

    func testSeLeeElNonceYUnoVacioEsError() throws {
        XCTAssertEqual(try SocialAuth.leerNonce(Data(#"{"nonce":"  abc123  ","expiresInSeconds":600}"#.utf8)), "abc123")
        XCTAssertThrowsError(try SocialAuth.leerNonce(Data(#"{"nonce":""}"#.utf8))) { error in
            XCTAssertEqual((error as? ApiError)?.codigo, 502)
        }
        XCTAssertThrowsError(try SocialAuth.leerNonce(Data("{}".utf8)))
    }

    func testElCuerpoDeEntrarSoloLlevaElNombreSiApleLoMando() {
        let sinNombre = SocialAuth.cuerpoDeEntrada(PruebaSocial(proveedor: .google, idToken: "tok", nonce: "n"))
        XCTAssertEqual(sinNombre["idToken"] as? String, "tok")
        XCTAssertEqual(sinNombre["nonce"] as? String, "n")
        XCTAssertNil(sinNombre["firstName"])
        XCTAssertNil(sinNombre["lastName"])

        let conNombre = SocialAuth.cuerpoDeEntrada(
            PruebaSocial(proveedor: .apple, idToken: "tok", nonce: "n", nombre: " Ana ", apellido: "Pérez")
        )
        XCTAssertEqual(conNombre["firstName"] as? String, "Ana")
        XCTAssertEqual(conNombre["lastName"] as? String, "Pérez")

        let vacios = SocialAuth.cuerpoDeEntrada(
            PruebaSocial(proveedor: .apple, idToken: "tok", nonce: "n", nombre: "  ", apellido: "")
        )
        XCTAssertNil(vacios["firstName"])
        XCTAssertNil(vacios["lastName"])
    }

    func testLaPruebaNoImprimeElTokenNiElNonce() {
        let prueba = PruebaSocial(proveedor: .google, idToken: "TOKEN-SECRETO", nonce: "NONCE-SECRETO")
        XCTAssertFalse("\(prueba)".contains("TOKEN-SECRETO"))
        XCTAssertFalse("\(prueba)".contains("NONCE-SECRETO"))
        XCTAssertFalse(String(reflecting: prueba).contains("TOKEN-SECRETO"))
    }

    func testCadaProveedorTieneSuRutaYSuNombre() {
        XCTAssertEqual(ProveedorSocial.google.rutaDeEntrada, "auth/google")
        XCTAssertEqual(ProveedorSocial.apple.rutaDeEntrada, "auth/apple")
        XCTAssertEqual(ProveedorSocial.google.nombre, "Google")
        XCTAssertEqual(ProveedorSocial.apple.nombre, "Apple")
        XCTAssertEqual(ProveedorSocial.google.clave, "google")
        XCTAssertEqual(ProveedorSocial.apple.clave, "apple")
    }

    // MARK: Primeros dos pasos: nonce y proveedor

    func testElNonceDeLaPruebaEsElQueSePidioAlServidor() async {
        let recibido = CajaDePrueba<String?>(nil)
        let resultado = await SocialAuth.obtenerPrueba(
            proveedor: .google,
            pedirNonce: { "nonce-del-servidor" },
            pedirToken: { nonce in
                recibido.valor = nonce
                return .listo(PruebaSocial(proveedor: .google, idToken: "tok", nonce: "otro"))
            }
        )
        XCTAssertEqual(recibido.valor, "nonce-del-servidor")
        XCTAssertEqual(resultado, .listo(PruebaSocial(proveedor: .google, idToken: "tok", nonce: "nonce-del-servidor")))
    }

    func testSiFallaElNonceNoSeAbreElProveedor() async {
        let abierto = CajaDePrueba(false)
        let resultado = await SocialAuth.obtenerPrueba(
            proveedor: .apple,
            pedirNonce: { throw ApiError.sinConexion },
            pedirToken: { _ in
                abierto.valor = true
                return .cancelado
            }
        )
        XCTAssertFalse(abierto.valor)
        XCTAssertEqual(resultado, .falla(SocialAuth.mensajeSinConexion))
    }

    func testCancelarEnElProveedorPasaTalCual() async {
        let resultado = await SocialAuth.obtenerPrueba(
            proveedor: .apple, pedirNonce: { "n" }, pedirToken: { _ in .cancelado }
        )
        XCTAssertEqual(resultado, .cancelado)
    }

    // MARK: Errores en palabras

    func testQueCodigosPidenNonceYTokenNuevos() {
        for codigo in ["NONCE_MISSING", "NONCE_NOT_FOUND", "NONCE_USED", "NONCE_EXPIRED", "NONCE_MISMATCH",
                       "INVALID_NONCE", "ID_TOKEN_REUSED", "ID_TOKEN_EXPIRED", "nonce_expired"] {
            XCTAssertTrue(ErroresSociales.esReintentable(codigo), codigo)
        }
        for codigo in ["INVALID_ID_TOKEN", "EMAIL_NOT_VERIFIED", "ACCOUNT_INACTIVE", "", "REAUTH_FAILED"] {
            XCTAssertFalse(ErroresSociales.esReintentable(codigo), codigo)
        }
        XCTAssertFalse(ErroresSociales.esReintentable(nil))
    }

    func testUnProveedorSinConfigurarEsconderElBoton() {
        let error = ErroresSociales.deApi(errorDeApi(503, "SOCIAL_LOGIN_NOT_CONFIGURED"), proveedor: .google)
        XCTAssertTrue(error.ocultarBoton)
        XCTAssertFalse(error.reintentable)
        XCTAssertTrue(error.mensaje.contains("Google"))
    }

    func testCadaCodigoDelServidorSeDiceConPalabrasDeLaApp() {
        func texto(_ http: Int, _ code: String) -> ErrorSocial {
            ErroresSociales.deApi(errorDeApi(http, code), proveedor: .apple)
        }
        XCTAssertTrue(texto(401, "INVALID_ID_TOKEN").mensaje.contains("verificar"))
        XCTAssertTrue(texto(403, "EMAIL_NOT_VERIFIED").mensaje.contains("no está verificado"))
        XCTAssertTrue(texto(403, "EMAIL_REQUIRED").mensaje.contains("correo verificado"))
        XCTAssertTrue(texto(403, "LINK_REQUIRES_PASSWORD").mensaje.contains("contraseña"))
        XCTAssertTrue(texto(409, "AMBIGUOUS_EMAIL").mensaje.contains("soporte"))
        XCTAssertTrue(texto(409, "IDENTITY_CONFLICT").mensaje.contains("ya está ligado"))
        XCTAssertTrue(texto(409, "IDENTITY_TAKEN").mensaje.contains("ya está ligada"))
        XCTAssertTrue(texto(403, "ACCOUNT_INACTIVE").mensaje.contains("ya no está activa"))
        XCTAssertTrue(texto(401, "NONCE_EXPIRED").reintentable)
        XCTAssertFalse(texto(409, "IDENTITY_TAKEN").reintentable)
    }

    func testSinCodigoSeUsaElEstadoDeHttp() {
        XCTAssertEqual(
            ErroresSociales.deApi(errorDeApi(429), proveedor: .google).mensaje,
            "Demasiados intentos. Espera un minuto e inténtalo de nuevo."
        )
        XCTAssertEqual(ErroresSociales.deApi(ApiError.sinConexion, proveedor: .google).mensaje, SocialAuth.mensajeSinConexion)
        XCTAssertEqual(
            ErroresSociales.deApi(errorDeApi(500), proveedor: .google).mensaje,
            "El servidor no responde. Inténtalo en un momento."
        )
        XCTAssertEqual(
            ErroresSociales.deFalla(URLError(.notConnectedToInternet), proveedor: .google).mensaje,
            SocialAuth.mensajeSinConexion
        )
        XCTAssertTrue(ErroresSociales.deFalla(CancellationError(), proveedor: .apple).mensaje.contains("Apple"))
    }

    // MARK: El orden de entrar

    private func prueba(_ n: Int) -> PruebaSocial {
        PruebaSocial(proveedor: .google, idToken: "tok-\(n)", nonce: "nonce-\(n)")
    }

    func testEntrarConUnaPruebaBuenaTerminaEnExito() async {
        let llamadas = CajaDePrueba(0)
        let flujo = EntradaSocial(
            proveedor: .google,
            obtener: { .listo(PruebaSocial(proveedor: .google, idToken: "tok", nonce: "n")) },
            entrar: { _ in
                llamadas.valor += 1
                return AccesoSocial(cuentaNueva: true, contrasenaQuitada: false)
            }
        )
        let resultado = await flujo.ejecutar()
        XCTAssertEqual(resultado, .exito(AccesoSocial(cuentaNueva: true, contrasenaQuitada: false)))
        XCTAssertEqual(llamadas.valor, 1)
    }

    func testCerrarLaHojaDelProveedorNoLlamaAlServidorNiDiceNada() async {
        let llamadas = CajaDePrueba(0)
        let flujo = EntradaSocial(
            proveedor: .apple,
            obtener: { .cancelado },
            entrar: { _ in
                llamadas.valor += 1
                return AccesoSocial(cuentaNueva: false, contrasenaQuitada: false)
            }
        )
        let resultado = await flujo.ejecutar()
        XCTAssertEqual(resultado, .cancelado)
        XCTAssertEqual(llamadas.valor, 0)
    }

    func testUnaFallaDelProveedorSeMuestraSinReintentar() async {
        let intentos = CajaDePrueba(0)
        let flujo = EntradaSocial(
            proveedor: .google,
            obtener: {
                intentos.valor += 1
                return .falla("No pudimos entrar con Google. Inténtalo de nuevo.")
            },
            entrar: { _ in AccesoSocial(cuentaNueva: false, contrasenaQuitada: false) }
        )
        let resultado = await flujo.ejecutar()
        XCTAssertEqual(resultado, .falla(ErrorSocial(mensaje: "No pudimos entrar con Google. Inténtalo de nuevo.")))
        XCTAssertEqual(intentos.valor, 1)
    }

    func testUnNonceGastadoPideTodoDeNuevoUnaSolaVez() async {
        let pedidas = CajaDePrueba<[PruebaSocial]>([])
        let numero = CajaDePrueba(0)
        let flujo = EntradaSocial(
            proveedor: .google,
            obtener: {
                numero.valor += 1
                return .listo(self.prueba(numero.valor))
            },
            entrar: { prueba in
                pedidas.valor.append(prueba)
                if pedidas.valor.count == 1 { throw errorDeApi(401, "NONCE_USED") }
                return AccesoSocial(cuentaNueva: false, contrasenaQuitada: false)
            }
        )
        let resultado = await flujo.ejecutar()
        XCTAssertEqual(resultado, .exito(AccesoSocial(cuentaNueva: false, contrasenaQuitada: false)))
        XCTAssertEqual(pedidas.valor.map(\.nonce), ["nonce-1", "nonce-2"], "el segundo intento usa un nonce nuevo")
        XCTAssertEqual(pedidas.valor.map(\.idToken), ["tok-1", "tok-2"], "y un token nuevo")
    }

    func testSiElReintentoTambienFallaSeParaEnElSegundoIntento() async {
        let intentos = CajaDePrueba(0)
        let flujo = EntradaSocial(
            proveedor: .apple,
            obtener: {
                intentos.valor += 1
                return .listo(PruebaSocial(proveedor: .apple, idToken: "t", nonce: "n"))
            },
            entrar: { _ in throw errorDeApi(401, "NONCE_EXPIRED") }
        )
        let resultado = await flujo.ejecutar()
        guard case .falla(let error) = resultado else { return XCTFail("debió fallar") }
        XCTAssertTrue(error.reintentable)
        XCTAssertEqual(intentos.valor, EntradaSocial.maxIntentos)
        XCTAssertEqual(EntradaSocial.maxIntentos, 2, "el intento original más uno")
    }

    func testUnErrorQueNoSeArreglaConUnTokenNuevoNoSeReintenta() async {
        let intentos = CajaDePrueba(0)
        let flujo = EntradaSocial(
            proveedor: .google,
            obtener: {
                intentos.valor += 1
                return .listo(PruebaSocial(proveedor: .google, idToken: "t", nonce: "n"))
            },
            entrar: { _ in throw errorDeApi(401, "INVALID_ID_TOKEN") }
        )
        let resultado = await flujo.ejecutar()
        guard case .falla(let error) = resultado else { return XCTFail("debió fallar") }
        XCTAssertFalse(error.reintentable)
        XCTAssertEqual(intentos.valor, 1)
    }

    func testUnProveedorSinConfigurarSaleConElBotonEscondido() async {
        let flujo = EntradaSocial(
            proveedor: .google,
            obtener: { .listo(PruebaSocial(proveedor: .google, idToken: "t", nonce: "n")) },
            entrar: { _ in throw errorDeApi(503, "SOCIAL_LOGIN_NOT_CONFIGURED") }
        )
        let resultado = await flujo.ejecutar()
        guard case .falla(let error) = resultado else { return XCTFail("debió fallar") }
        XCTAssertTrue(error.ocultarBoton)
    }

    func testSinSenalSeDiceEnPalabras() async {
        let flujo = EntradaSocial(
            proveedor: .google,
            obtener: { .listo(PruebaSocial(proveedor: .google, idToken: "t", nonce: "n")) },
            entrar: { _ in throw ApiError.sinConexion }
        )
        let resultado = await flujo.ejecutar()
        XCTAssertEqual(resultado, .falla(ErrorSocial(mensaje: SocialAuth.mensajeSinConexion)))
    }

    func testUnaCancelacionDeLaTareaNoMuestraError() async {
        let flujo = EntradaSocial(
            proveedor: .google,
            obtener: { .listo(PruebaSocial(proveedor: .google, idToken: "t", nonce: "n")) },
            entrar: { _ in throw CancellationError() }
        )
        let resultado = await flujo.ejecutar()
        XCTAssertEqual(resultado, .cancelado)
    }
}

/// La respuesta de `POST /auth/google|apple` del servidor inventado.
private func accesoSocial(contrasenaQuitada: Bool) -> String {
    let quitada = contrasenaQuitada ? "true" : "false"
    return """
    {"accessToken":"tok-g","isNewAccount":false,"passwordRemoved":\(quitada),"user":{"id":"u7","email":"ana@ejemplo.com","firstName":"Ana","lastName":"Pérez","role":"CUSTOMER"}}
    """
}

/// Lo que cambia en la sesión al entrar con Apple o Google (con el servidor inventado).
@MainActor
final class SesionSocialTests: XCTestCase {

    private func crear() -> (SessionStore, AlmacenMemoria) {
        ProtocoloFalso.reiniciar()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let nombre = "BlackTicketPruebasSocial"
        let defaults = UserDefaults(suiteName: nombre) ?? .standard
        defaults.removePersistentDomain(forName: nombre)
        let almacen = AlmacenMemoria()
        let sesion = SessionStore(
            almacen: almacen,
            defaults: defaults,
            apiBase: URL(string: "https://api.prueba.test/api/v1")!,
            urlSession: URLSession(configuration: config)
        )
        return (sesion, almacen)
    }

    func testPedirElNoncePasaPorLaRutaPublicaSinToken() async throws {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in (200, #"{"nonce":"abc","expiresInSeconds":600}"#) }
        let nonce = try await sesion.nonceSocial()
        XCTAssertEqual(nonce, "abc")
        let peticion = try XCTUnwrap(ProtocoloFalso.peticiones.last)
        XCTAssertEqual(peticion.httpMethod, "POST")
        XCTAssertEqual(peticion.url?.path, "/api/v1/auth/social/nonce")
        XCTAssertNil(peticion.value(forHTTPHeaderField: "Authorization"))
    }

    func testUnNonce503SeDevuelveDeUnaVezSinEsperar() async {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in (503, #"{"code":"SOCIAL_LOGIN_NOT_CONFIGURED"}"#) }
        let inicio = Date()
        do {
            _ = try await sesion.nonceSocial()
            XCTFail("debió fallar")
        } catch let error as ApiError {
            XCTAssertEqual(error.codigo, 503)
            XCTAssertEqual(error.codigoError, "SOCIAL_LOGIN_NOT_CONFIGURED")
        } catch {
            XCTFail("error inesperado \(error)")
        }
        XCTAssertEqual(ProtocoloFalso.peticiones.count, 1, "un «no configurado» no se reintenta")
        XCTAssertLessThan(Date().timeIntervalSince(inicio), 1.5)
    }

    func testEntrarConGoogleGuardaLaSesionYElMetodo() async throws {
        let (sesion, almacen) = crear()
        ProtocoloFalso.respuesta = { _ in (200, accesoSocial(contrasenaQuitada: false)) }
        let resultado = try await sesion.entrarConProveedor(PruebaSocial(proveedor: .google, idToken: "idtok", nonce: "n1"))

        XCTAssertEqual(resultado, AccesoSocial(cuentaNueva: false, contrasenaQuitada: false))
        XCTAssertTrue(sesion.estaAutenticado)
        XCTAssertEqual(sesion.metodoDeAcceso, .google)
        XCTAssertNil(sesion.avisoUnico)
        XCTAssertEqual(almacen.leerTexto("accessToken"), "tok-g")
        let peticion = try XCTUnwrap(ProtocoloFalso.peticiones.last)
        XCTAssertEqual(peticion.url?.path, "/api/v1/auth/google")
        XCTAssertNil(peticion.value(forHTTPHeaderField: "Authorization"))
    }

    func testEntrarConAppleUsaSuRutaYQuedaElMetodo() async throws {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in (200, accesoSocial(contrasenaQuitada: false)) }
        _ = try await sesion.entrarConProveedor(
            PruebaSocial(proveedor: .apple, idToken: "idtok", nonce: "n1", nombre: "Ana", apellido: "Pérez")
        )
        XCTAssertEqual(ProtocoloFalso.peticiones.last?.url?.path, "/api/v1/auth/apple")
        XCTAssertEqual(sesion.metodoDeAcceso, .apple)
    }

    func testSiElServidorQuitoLaContrasenaSeAvisaUnaVez() async throws {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in (200, accesoSocial(contrasenaQuitada: true)) }
        let resultado = try await sesion.entrarConProveedor(PruebaSocial(proveedor: .google, idToken: "i", nonce: "n"))
        XCTAssertTrue(resultado.contrasenaQuitada)
        let aviso = try XCTUnwrap(sesion.avisoUnico)
        XCTAssertTrue(aviso.titulo.contains("Google"))
        XCTAssertTrue(aviso.texto.contains("contraseña"))
    }

    func testAlCerrarSesionSeOlvidaConQueEntro() async throws {
        let (sesion, _) = crear()
        ProtocoloFalso.respuesta = { _ in (200, accesoSocial(contrasenaQuitada: false)) }
        _ = try await sesion.entrarConProveedor(PruebaSocial(proveedor: .google, idToken: "i", nonce: "n"))
        XCTAssertEqual(sesion.metodoDeAcceso, .google)
        sesion.cerrarSesion()
        XCTAssertEqual(sesion.metodoDeAcceso, .contrasena, "al salir se olvida con qué entró")
    }
}
