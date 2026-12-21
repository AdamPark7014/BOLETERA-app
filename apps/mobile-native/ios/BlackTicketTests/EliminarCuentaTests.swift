import XCTest
@testable import BlackTicket

/// Un servicio de baja inventado: contesta lo que se le diga, en orden, y anota con qué lo llamaron.
final class ServicioBajaFalso: ServicioBaja {
    var respuestas: [Result<ResultadoBaja, Error>]
    var llamadas: [(reauth: Reautenticacion, confirmar: Bool)] = []
    /// Se corre en medio de la llamada: sirve para tocar el botón otra vez mientras la baja sigue en curso.
    var alLlamar: (() async -> Void)?

    init(_ respuestas: [Result<ResultadoBaja, Error>]) {
        self.respuestas = respuestas
    }

    func eliminar(_ reauth: Reautenticacion, confirmar: Bool) async throws -> ResultadoBaja {
        llamadas.append((reauth: reauth, confirmar: confirmar))
        if let alLlamar { await alLlamar() }
        guard !respuestas.isEmpty else { return .eliminada(boletosPerdidos: 0) }
        return try respuestas.removeFirst().get()
    }
}

private func rechazo(
    _ motivo: MotivoBaja,
    _ mensaje: String = "mensaje",
    metodos: [MetodoReauth] = [],
    reintentable: Bool = false,
    soloSoporte: Bool = false
) -> ResultadoBaja {
    .rechazada(RechazoBaja(
        motivo: motivo, mensaje: mensaje, metodos: metodos, reintentable: reintentable, soloSoporte: soloSoporte
    ))
}

/// Lo que la hoja pediría a un proveedor: aquí no debe pedirse nada.
private func sinProveedor(_ proveedor: ProveedorSocial) async -> ResultadoProveedor {
    XCTFail("no debía pedirse una prueba a \(proveedor.nombre)")
    return .cancelado
}

private func idToken(_ reauth: Reautenticacion) -> String? {
    if case .social(let prueba) = reauth { return prueba.idToken }
    return nil
}

private func contrasena(_ reauth: Reautenticacion) -> String? {
    if case .contrasena(let clave) = reauth { return clave }
    return nil
}

/// Las reglas de «Eliminar mi cuenta»: qué se manda, qué responde cada código y cómo sigue la hoja.
final class BajaLogicaTests: XCTestCase {

    private func rechazoDe(_ error: Error, usada: Reautenticacion? = nil) -> RechazoBaja {
        guard case .rechazada(let r) = BajaLogica.interpretar(error, usada: usada) else {
            XCTFail("debió ser un rechazo")
            return RechazoBaja(motivo: .otro, mensaje: "")
        }
        return r
    }

    private let conContrasena = Reautenticacion.contrasena("clave")
    private let conGoogle = Reautenticacion.social(PruebaSocial(proveedor: .google, idToken: "t", nonce: "n"))
    private let conApple = Reautenticacion.social(PruebaSocial(proveedor: .apple, idToken: "t", nonce: "n"))

    // MARK: Lo que se manda

    func testElCuerpoConContrasenaSoloLlevaLaContrasena() {
        let cuerpo = BajaLogica.cuerpoDeBaja(.contrasena("clave-larga-1"))
        XCTAssertEqual(cuerpo["password"] as? String, "clave-larga-1")
        XCTAssertEqual(cuerpo.count, 1)
    }

    func testElCuerpoSocialLlevaProveedorTokenYNonce() {
        let cuerpo = BajaLogica.cuerpoDeBaja(.social(PruebaSocial(proveedor: .apple, idToken: "tok", nonce: "nonce")))
        XCTAssertEqual(cuerpo["provider"] as? String, "apple")
        XCTAssertEqual(cuerpo["idToken"] as? String, "tok")
        XCTAssertEqual(cuerpo["nonce"] as? String, "nonce")
        XCTAssertNil(cuerpo["password"])
    }

    func testConfirmarPerderLosBoletosAgregaUnaBanderaALaRuta() {
        XCTAssertEqual(BajaLogica.rutaDeBaja(confirmar: false), "auth/me")
        XCTAssertEqual(BajaLogica.rutaDeBaja(confirmar: true), "auth/me?confirmar=true")
    }

    func testLaReautenticacionNoImprimeSusSecretos() {
        XCTAssertFalse("\(Reautenticacion.contrasena("MI-CLAVE"))".contains("MI-CLAVE"))
        let social = Reautenticacion.social(PruebaSocial(proveedor: .google, idToken: "TOKEN-X", nonce: "NONCE-X"))
        XCTAssertFalse("\(social)".contains("TOKEN-X"))
        XCTAssertFalse("\(social)".contains("NONCE-X"))
        XCTAssertTrue(social.esSocial)
        XCTAssertFalse(Reautenticacion.contrasena("x").esSocial)
    }

    func testLosMetodosDelApiSeLeenSinImportarMayusculas() {
        XCTAssertEqual(MetodoReauth(claveDelApi: "password"), .contrasena)
        XCTAssertEqual(MetodoReauth(claveDelApi: "GOOGLE"), .google)
        XCTAssertEqual(MetodoReauth(claveDelApi: "Apple"), .apple)
        XCTAssertNil(MetodoReauth(claveDelApi: "facebook"))
        XCTAssertEqual(MetodoReauth.google.proveedor, .google)
        XCTAssertNil(MetodoReauth.contrasena.proveedor)
    }

    // MARK: La respuesta buena

    func testSeLeenLosBoletosPerdidosDelOk() {
        XCTAssertEqual(BajaLogica.leerPerdidos(Data(#"{"ok":true,"deleted":true,"forfeitedTickets":4}"#.utf8)), 4)
        XCTAssertEqual(BajaLogica.leerPerdidos(Data(#"{"ok":true}"#.utf8)), 0)
        XCTAssertEqual(BajaLogica.leerPerdidos(Data("raro".utf8)), 0)
    }

    // MARK: Boletos de eventos que aún no pasan

    func testElDetalleDeLosBoletosSeLeeConSuLugar() {
        let cuerpo = Data("""
        {"code":"FUTURE_TICKETS","total":7,"tickets":[
          {"id":"t1","eventTitle":"Gran concierto","startsAt":"2026-12-20T02:00:00.000Z","section":"A","row":3,"seatNumber":12},
          {"id":"t2","eventTitle":"","startsAt":null},
          {"eventTitle":"Sin folio"}
        ]}
        """.utf8)
        guard case .confirmarBoletos(let total, let boletos) = BajaLogica.leerBoletosFuturos(cuerpo) else {
            return XCTFail("debió pedir confirmación")
        }
        XCTAssertEqual(total, 7, "el total real, aunque la lista llegue recortada")
        XCTAssertEqual(boletos.count, 2, "un boleto sin folio no se enseña")
        XCTAssertEqual(boletos[0].evento, "Gran concierto")
        XCTAssertEqual(boletos[0].lugar, "Sección A · Fila 3 · Asiento 12")
        XCTAssertTrue(boletos[0].detalle.hasSuffix("Sección A · Fila 3 · Asiento 12"))
        XCTAssertEqual(boletos[1].evento, "Evento")
        XCTAssertNil(boletos[1].lugar)
        XCTAssertEqual(boletos[1].detalle, "", "entrada general sin fecha: no hay detalle")
    }

    func testSinListaElTotalSeSacaDeLosBoletos() {
        guard case .confirmarBoletos(let total, let boletos) = BajaLogica.leerBoletosFuturos(nil) else {
            return XCTFail("debió pedir confirmación")
        }
        XCTAssertEqual(total, 0)
        XCTAssertTrue(boletos.isEmpty)
    }

    // MARK: Cada código del servidor

    func testFutureTicketsPideConfirmarYNoEsUnRechazo() {
        let error = errorDeApi(409, "FUTURE_TICKETS", extra: ["total": 1, "tickets": [["id": "t1", "eventTitle": "Show"]]])
        guard case .confirmarBoletos(let total, let boletos) = BajaLogica.interpretar(error, usada: conContrasena) else {
            return XCTFail("debió pedir confirmación")
        }
        XCTAssertEqual(total, 1)
        XCTAssertEqual(boletos.first?.evento, "Show")
    }

    func testLosCuatroRechazosDelNegocioSeDicenConPalabras() {
        XCTAssertEqual(rechazoDe(errorDeApi(409, "SOLE_ADMIN")).motivo, .adminUnico)
        XCTAssertTrue(rechazoDe(errorDeApi(409, "SOLE_ADMIN")).mensaje.contains("único administrador"))
        XCTAssertEqual(rechazoDe(errorDeApi(409, "ACTIVE_RESALE")).motivo, .reventaActiva)
        XCTAssertTrue(rechazoDe(errorDeApi(409, "ACTIVE_RESALE")).mensaje.contains("reventa"))
        XCTAssertEqual(rechazoDe(errorDeApi(409, "PENDING_PAYOUT")).motivo, .depositoPendiente)
        XCTAssertTrue(rechazoDe(errorDeApi(409, "PENDING_PAYOUT")).mensaje.contains("depósito"))
        XCTAssertEqual(rechazoDe(errorDeApi(409, "TRY_AGAIN")).motivo, .reintentar)
        for codigo in ["SOLE_ADMIN", "ACTIVE_RESALE", "PENDING_PAYOUT", "TRY_AGAIN"] {
            XCTAssertFalse(rechazoDe(errorDeApi(409, codigo)).soloSoporte, codigo)
        }
    }

    func testElTextoDelServidorGanaSiViene() {
        let r = rechazoDe(errorDeApi(409, "ACTIVE_RESALE", mensaje: "Tienes 2 publicaciones activas."))
        XCTAssertEqual(r.mensaje, "Tienes 2 publicaciones activas.")
    }

    func testReauthRequeridoPideLaContrasenaSiLaCuentaLaTiene() {
        let r = rechazoDe(errorDeApi(400, "REAUTH_REQUIRED", extra: ["methods": ["password", "google"]]))
        XCTAssertEqual(r.motivo, .faltaCredencial)
        XCTAssertEqual(r.metodos, [.contrasena, .google])
        XCTAssertTrue(r.mensaje.contains("contraseña"))
        XCTAssertFalse(r.soloSoporte)
    }

    func testReauthRequeridoDeUnaCuentaSoloDeAppleOGoogle() {
        let apple = rechazoDe(errorDeApi(400, "REAUTH_REQUIRED", extra: ["methods": ["apple"]]))
        XCTAssertEqual(apple.metodos, [.apple])
        XCTAssertTrue(apple.mensaje.contains("Apple"))
        let google = rechazoDe(errorDeApi(400, "REAUTH_REQUIRED", extra: ["methods": ["google"]]))
        XCTAssertEqual(google.metodos, [.google])
        XCTAssertTrue(google.mensaje.contains("Google"))
    }

    func testUnMetodoQueLaAppNoConoceSoloSePuedeResolverConSoporte() {
        let r = rechazoDe(errorDeApi(400, "REAUTH_REQUIRED", extra: ["methods": ["facebook"]]))
        XCTAssertEqual(r.motivo, .sinMetodo)
        XCTAssertTrue(r.soloSoporte)
    }

    func testUnaContrasenaMalaSeMarcaEnElCampoYNoCierraLaSesion() {
        let r = rechazoDe(errorDeApi(403, "REAUTH_FAILED"), usada: conContrasena)
        XCTAssertEqual(r.motivo, .contrasenaIncorrecta)
        XCTAssertEqual(r.mensaje, "La contraseña no es correcta.")
        XCTAssertNotEqual(r.motivo, .sesionVencida, "un 403 no es una sesión vencida")
    }

    func testUnaPruebaSocialMalaNoCulpaALaContrasena() {
        let r = rechazoDe(errorDeApi(403, "REAUTH_FAILED"), usada: conGoogle)
        XCTAssertEqual(r.motivo, .identidadIncorrecta)
    }

    func testUnNonceGastadoAlBorrarPideOtraPrueba() {
        let r = rechazoDe(errorDeApi(403, "NONCE_USED"), usada: conApple)
        XCTAssertEqual(r.motivo, .identidadIncorrecta)
        XCTAssertTrue(r.reintentable)
        XCTAssertTrue(r.mensaje.contains("Apple"))
        let reusado = rechazoDe(errorDeApi(403, "ID_TOKEN_REUSED"), usada: conGoogle)
        XCTAssertTrue(reusado.reintentable)
        XCTAssertTrue(reusado.mensaje.contains("Google"))
    }

    func testUnSuperAdminNoPuedeBorrarseSolo() {
        let r = rechazoDe(errorDeApi(403, "SUPER_ADMIN_PROTECTED"))
        XCTAssertEqual(r.motivo, .superAdmin)
        XCTAssertTrue(r.soloSoporte)
        XCTAssertEqual(rechazoDe(errorDeApi(403, "NO_REAUTH_METHOD")).motivo, .sinMetodo)
        XCTAssertTrue(rechazoDe(errorDeApi(403, "NO_REAUTH_METHOD")).soloSoporte)
    }

    func testGoogleOAppleSinConfigurarEnElServidorOfrecenElCodigoAlCorreo() {
        // 20-12-2026: nadie se queda sin forma de confirmar. Ya no se manda a soporte: se ofrece el código al correo.
        let r = rechazoDe(errorDeApi(503, "SOCIAL_LOGIN_NOT_CONFIGURED"), usada: conApple)
        XCTAssertEqual(r.motivo, .proveedorNoDisponible)
        XCTAssertFalse(r.soloSoporte)
        XCTAssertEqual(r.metodos, [.codigo])
        XCTAssertEqual(r.proveedor, .apple)
        XCTAssertTrue(r.mensaje.contains("Apple"))
        XCTAssertTrue(r.mensaje.contains("código"))
        let google = rechazoDe(errorDeApi(503, "SOCIAL_LOGIN_NOT_CONFIGURED"), usada: conGoogle)
        XCTAssertEqual(google.proveedor, .google)
    }

    func testSoloUn401EsUnaSesionVencida() {
        XCTAssertEqual(rechazoDe(errorDeApi(401)).motivo, .sesionVencida)
        XCTAssertEqual(rechazoDe(errorDeApi(403)).motivo, .sinPermiso)
    }

    func testLasFallasDeRedYDelServidorNoDicenQueSeBorroNada() {
        let sinSenal = rechazoDe(ApiError.sinConexion)
        XCTAssertEqual(sinSenal.motivo, .sinSenal)
        XCTAssertTrue(sinSenal.mensaje.contains("No se eliminó"))
        XCTAssertEqual(rechazoDe(URLError(.notConnectedToInternet)).motivo, .sinSenal)
        let servidor = rechazoDe(errorDeApi(500))
        XCTAssertEqual(servidor.motivo, .servidor)
        XCTAssertTrue(servidor.mensaje.contains("No se eliminó"))
        XCTAssertEqual(rechazoDe(errorDeApi(429)).motivo, .demasiadosIntentos)
        let raro = rechazoDe(NSError(domain: "x", code: 1))
        XCTAssertEqual(raro.motivo, .otro)
        XCTAssertTrue(raro.mensaje.contains("No se borró nada"))
    }
}

/// La hoja paso a paso, con un servicio inventado.
@MainActor
final class FlujoBajaTests: XCTestCase {

    private func boleto(_ n: Int = 1) -> BoletoPorPerder {
        BoletoPorPerder(id: "t\(n)", evento: "Show \(n)", iniciaIso: nil, lugar: nil)
    }

    func testSinEscribirLaContrasenaSeMarcaElCampoYNoSeLlama() async {
        let servicio = ServicioBajaFalso([])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .contrasena, disponibles: [])
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(flujo.estado.errorContrasena, "Escribe tu contraseña.")
        XCTAssertTrue(servicio.llamadas.isEmpty)
        XCTAssertFalse(flujo.estado.enviando)
    }

    func testEliminarConContrasenaBorraUnaSolaVez() async {
        let eliminadas = CajaDePrueba(0)
        let servicio = ServicioBajaFalso([.success(.eliminada(boletosPerdidos: 0))])
        let flujo = FlujoBaja(
            servicio: servicio, metodoInicial: .contrasena, disponibles: [], alEliminada: { eliminadas.valor += 1 }
        )
        flujo.escribirContrasena("clave-larga-1")
        await flujo.confirmar(obtenerPrueba: sinProveedor)

        XCTAssertEqual(flujo.estado.paso, .eliminada)
        XCTAssertEqual(eliminadas.valor, 1)
        XCTAssertEqual(servicio.llamadas.count, 1)
        XCTAssertFalse(servicio.llamadas[0].confirmar)
        XCTAssertEqual(contrasena(servicio.llamadas[0].reauth), "clave-larga-1")
        XCTAssertFalse(flujo.estado.enviando)

        // Un toque más cuando ya se eliminó no hace nada.
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(servicio.llamadas.count, 1)
        XCTAssertEqual(eliminadas.valor, 1)
    }

    func testUnDobleToqueNoMandaDosBajas() async {
        let servicio = ServicioBajaFalso([.success(.eliminada(boletosPerdidos: 0))])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .contrasena, disponibles: [])
        flujo.escribirContrasena("clave-larga-1")
        let enviandoDentro = CajaDePrueba(false)
        servicio.alLlamar = {
            // El segundo toque llega con la baja todavía en curso.
            enviandoDentro.valor = flujo.estado.enviando
            await flujo.confirmar(obtenerPrueba: sinProveedor)
        }
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertTrue(enviandoDentro.valor, "mientras se envía, el flujo lo sabe")
        XCTAssertEqual(servicio.llamadas.count, 1)
    }

    func testUnaContrasenaMalaSeMarcaEnElCampoYLaSesionSigue() async {
        let servicio = ServicioBajaFalso([.success(rechazo(.contrasenaIncorrecta, "La contraseña no es correcta."))])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .contrasena, disponibles: [])
        flujo.escribirContrasena("mala")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(flujo.estado.errorContrasena, "La contraseña no es correcta.")
        XCTAssertEqual(flujo.estado.paso, .pedirCredencial)
        XCTAssertFalse(flujo.estado.sesionVencida)
        XCTAssertFalse(flujo.estado.enviando)

        // Al escribir otra vez el error se quita.
        flujo.escribirContrasena("mala2")
        XCTAssertNil(flujo.estado.errorContrasena)
    }

    func testConBoletosFuturosSePideConfirmarYSeMandaConLaBandera() async {
        let servicio = ServicioBajaFalso([
            .success(.confirmarBoletos(total: 3, boletos: [boleto()])),
            .success(.eliminada(boletosPerdidos: 3)),
        ])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .contrasena, disponibles: [])
        flujo.escribirContrasena("clave-larga-1")

        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(flujo.estado.paso, .confirmarBoletos)
        XCTAssertEqual(flujo.estado.totalBoletos, 3)
        XCTAssertEqual(flujo.estado.boletos.count, 1)
        XCTAssertEqual(servicio.llamadas.map(\.confirmar), [false])

        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(servicio.llamadas.map(\.confirmar), [false, true])
        XCTAssertEqual(contrasena(servicio.llamadas[1].reauth), "clave-larga-1", "la misma contraseña")
        XCTAssertEqual(flujo.estado.paso, .eliminada)
    }

    func testUnaContrasenaMalaYaEnLaListaDeBoletosVuelveAlCampo() async {
        let servicio = ServicioBajaFalso([
            .success(.confirmarBoletos(total: 1, boletos: [boleto()])),
            .success(rechazo(.contrasenaIncorrecta, "La contraseña no es correcta.")),
        ])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .contrasena, disponibles: [])
        flujo.escribirContrasena("x")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(flujo.estado.paso, .pedirCredencial)
        XCTAssertNotNil(flujo.estado.errorContrasena)
    }

    // MARK: Con Google o Apple

    func testConGoogleCadaLlamadaLlevaUnaPruebaNueva() async {
        let servicio = ServicioBajaFalso([
            .success(.confirmarBoletos(total: 2, boletos: [boleto()])),
            .success(.eliminada(boletosPerdidos: 2)),
        ])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .google, disponibles: [.google])
        let pedidas = CajaDePrueba(0)
        let pedir: (ProveedorSocial) async -> ResultadoProveedor = { proveedor in
            pedidas.valor += 1
            return .listo(PruebaSocial(proveedor: proveedor, idToken: "tok-\(pedidas.valor)", nonce: "n-\(pedidas.valor)"))
        }

        await flujo.confirmar(obtenerPrueba: pedir)
        XCTAssertEqual(flujo.estado.paso, .confirmarBoletos)
        await flujo.confirmar(obtenerPrueba: pedir)

        XCTAssertEqual(servicio.llamadas.compactMap { idToken($0.reauth) }, ["tok-1", "tok-2"], "la prueba de la primera ya se gastó")
        XCTAssertEqual(servicio.llamadas.map(\.confirmar), [false, true])
        XCTAssertEqual(flujo.estado.paso, .eliminada)
    }

    func testUnaPruebaGastadaSeReintentaUnaVezConOtraNueva() async {
        let servicio = ServicioBajaFalso([
            .success(rechazo(.identidadIncorrecta, "No pudimos confirmar tu cuenta de Apple.", reintentable: true)),
            .success(.eliminada(boletosPerdidos: 0)),
        ])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .apple, disponibles: [.apple])
        let pedidas = CajaDePrueba(0)
        await flujo.confirmar(obtenerPrueba: { proveedor in
            pedidas.valor += 1
            return .listo(PruebaSocial(proveedor: proveedor, idToken: "tok-\(pedidas.valor)", nonce: "n"))
        })
        XCTAssertEqual(servicio.llamadas.compactMap { idToken($0.reauth) }, ["tok-1", "tok-2"])
        XCTAssertEqual(flujo.estado.paso, .eliminada)
    }

    func testElReintentoSocialEsUnoSolo() async {
        let servicio = ServicioBajaFalso([
            .success(rechazo(.identidadIncorrecta, "Otra vez no.", reintentable: true)),
            .success(rechazo(.identidadIncorrecta, "Otra vez no.", reintentable: true)),
            .success(.eliminada(boletosPerdidos: 0)),
        ])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .google, disponibles: [.google])
        await flujo.confirmar(obtenerPrueba: { proveedor in
            .listo(PruebaSocial(proveedor: proveedor, idToken: "t", nonce: "n"))
        })
        XCTAssertEqual(servicio.llamadas.count, 2)
        XCTAssertNotEqual(flujo.estado.paso, .eliminada)
        XCTAssertEqual(flujo.estado.mensaje, "Otra vez no.")
    }

    func testLaContrasenaNuncaSeReintentaSola() async {
        let servicio = ServicioBajaFalso([.success(rechazo(.identidadIncorrecta, "No.", reintentable: true))])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .contrasena, disponibles: [])
        flujo.escribirContrasena("x")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(servicio.llamadas.count, 1)
    }

    func testCerrarLaHojaDelProveedorNoDiceNadaNiLlamaAlServidor() async {
        let servicio = ServicioBajaFalso([])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .apple, disponibles: [.apple])
        await flujo.confirmar(obtenerPrueba: { _ in .cancelado })
        XCTAssertTrue(servicio.llamadas.isEmpty)
        XCTAssertNil(flujo.estado.mensaje)
        XCTAssertFalse(flujo.estado.enviando)
        XCTAssertEqual(flujo.estado.paso, .pedirCredencial)
    }

    func testUnaFallaDelProveedorSeDice() async {
        let servicio = ServicioBajaFalso([])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .google, disponibles: [.google])
        await flujo.confirmar(obtenerPrueba: { _ in .falla("Sin conexión.") })
        XCTAssertTrue(servicio.llamadas.isEmpty)
        XCTAssertEqual(flujo.estado.mensaje, "Sin conexión.")
    }

    func testSiLaCuentaEntrabaConUnProveedorQueYaNoSeAtiendeSeOfreceElCodigoAlCorreo() async {
        // Antes: «solo soporte». Ahora una cuenta de Google cuyo botón se escondió confirma con el código del correo.
        let servicio = ServicioBajaFalso([])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .google, disponibles: [])
        XCTAssertEqual(flujo.estado.metodo, .codigo)
        XCTAssertTrue(flujo.estado.ofreceCodigo)
        XCTAssertFalse(flujo.estado.soloSoporte)
        XCTAssertNil(flujo.estado.mensaje)
        let apple = FlujoBaja(servicio: servicio, metodoInicial: .apple, disponibles: [.google])
        XCTAssertEqual(apple.estado.metodo, .codigo)
        // Con su proveedor disponible sigue como siempre.
        let conGoogle = FlujoBaja(servicio: servicio, metodoInicial: .google, disponibles: [.google])
        XCTAssertEqual(conGoogle.estado.metodo, .google)
        XCTAssertFalse(conGoogle.estado.soloSoporte)
    }

    func testElCodigoDeUnaCuentaDeGoogleEscondidoSePideYSeEnviaConElCorreoDeLaCuenta() async {
        let servicio = ServicioBajaFalso([.success(.eliminada(boletosPerdidos: 0))])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .google, disponibles: [])
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertTrue(flujo.estado.codigoPedido, "el primer toque manda el código al correo")
        XCTAssertTrue(servicio.llamadas.isEmpty)
        flujo.escribirCodigo("123456")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(flujo.estado.paso, .eliminada)
    }

    func testUnProveedorQueElServidorNoAtiendeCambiaALaMarchaAlCodigoYEscondeElBoton() async {
        var escondidos: [ProveedorSocial] = []
        let servicio = ServicioBajaFalso([
            .success(.rechazada(RechazoBaja(
                motivo: .proveedorNoDisponible, mensaje: "Confirmar con Google no está disponible por ahora.",
                metodos: [.codigo], proveedor: .google
            ))),
        ])
        let flujo = FlujoBaja(
            servicio: servicio, metodoInicial: .google, disponibles: [.google],
            alProveedorNoDisponible: { escondidos.append($0) }
        )
        await flujo.confirmar(obtenerPrueba: { proveedor in
            .listo(PruebaSocial(proveedor: proveedor, idToken: "t", nonce: "n"))
        })
        XCTAssertEqual(escondidos, [.google])
        XCTAssertEqual(flujo.estado.metodo, .codigo)
        XCTAssertTrue(flujo.estado.ofreceCodigo)
        XCTAssertFalse(flujo.estado.soloSoporte)
        XCTAssertNotNil(flujo.estado.mensaje)
    }

    func testSiLlegaLaRespuestaDelServidorConLaHojaAbiertaYSinTocarNadaSeVuelveAArmar() {
        let servicio = ServicioBajaFalso([])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .google, disponibles: [])
        XCTAssertEqual(flujo.estado.metodo, .codigo)
        flujo.actualizarDisponibles([.google])
        XCTAssertEqual(flujo.estado.metodo, .google, "ya se supo que Google sí funciona")
        // Si la persona ya empezó a escribir, no se le cambia el método bajo los dedos.
        let escribiendo = FlujoBaja(servicio: servicio, metodoInicial: .google, disponibles: [])
        escribiendo.escribirCodigo("12")
        escribiendo.actualizarDisponibles([.google])
        XCTAssertEqual(escribiendo.estado.metodo, .codigo)
        XCTAssertEqual(escribiendo.estado.codigo, "12")
    }

    func testElApiPuedePedirOtraFormaDeConfirmar() async {
        let servicio = ServicioBajaFalso([
            .success(rechazo(.faltaCredencial, "Escribe tu contraseña para eliminar tu cuenta.", metodos: [.contrasena])),
        ])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .google, disponibles: [.google])
        await flujo.confirmar(obtenerPrueba: { proveedor in
            .listo(PruebaSocial(proveedor: proveedor, idToken: "t", nonce: "n"))
        })
        XCTAssertEqual(flujo.estado.metodo, .contrasena)
        XCTAssertEqual(flujo.estado.paso, .pedirCredencial)
        XCTAssertNotNil(flujo.estado.mensaje)
        XCTAssertFalse(flujo.estado.soloSoporte)
    }

    func testSiElApiPideAlgoQueEstaVersionNoTieneSoloQuedaSoporte() async {
        let servicio = ServicioBajaFalso([.success(rechazo(.faltaCredencial, "x", metodos: [.apple]))])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .contrasena, disponibles: [])
        flujo.escribirContrasena("x")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertTrue(flujo.estado.soloSoporte)
        XCTAssertTrue(flujo.estado.mensaje?.contains("Apple") ?? false)
    }

    // MARK: Rechazos que no cierran nada

    func testUnRechazoDelNegocioSeMuestraYLaPersonaSigueEnLaHoja() async {
        let servicio = ServicioBajaFalso([.success(rechazo(.adminUnico, "Eres el único administrador."))])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .contrasena, disponibles: [])
        flujo.escribirContrasena("x")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(flujo.estado.mensaje, "Eres el único administrador.")
        XCTAssertFalse(flujo.estado.soloSoporte)
        XCTAssertFalse(flujo.estado.sesionVencida)
        XCTAssertEqual(flujo.estado.paso, .pedirCredencial)
    }

    func testUnRechazoQueSoloSoporteResuelveBloqueaElBoton() async {
        let servicio = ServicioBajaFalso([.success(rechazo(.superAdmin, "No se puede.", soloSoporte: true))])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .contrasena, disponibles: [])
        flujo.escribirContrasena("x")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertTrue(flujo.estado.soloSoporte)
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(servicio.llamadas.count, 1)
    }

    func testUnaSesionVencidaSeAvisaParaCerrarLaHoja() async {
        let servicio = ServicioBajaFalso([.success(rechazo(.sesionVencida, "Tu sesión venció. Vuelve a entrar."))])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .contrasena, disponibles: [])
        flujo.escribirContrasena("x")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertTrue(flujo.estado.sesionVencida)
        XCTAssertNotEqual(flujo.estado.paso, .eliminada)
    }

    func testSalirDeLaPantallaEnMedioDeLaLlamadaNoCambiaNada() async {
        let servicio = ServicioBajaFalso([.failure(CancellationError())])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .contrasena, disponibles: [])
        flujo.escribirContrasena("x")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertFalse(flujo.estado.enviando)
        XCTAssertEqual(flujo.estado.paso, .pedirCredencial)
        XCTAssertNil(flujo.estado.mensaje)
    }

    // MARK: Cambiar de método y empezar de nuevo

    func testSoloSePuedeEscogerUnMetodoDisponible() {
        let flujo = FlujoBaja(servicio: ServicioBajaFalso([]), metodoInicial: .contrasena, disponibles: [.google])
        flujo.escribirContrasena("algo")
        flujo.cambiarMetodo(.apple)
        XCTAssertEqual(flujo.estado.metodo, .contrasena, "Apple no está disponible en esta versión")
        flujo.cambiarMetodo(.google)
        XCTAssertEqual(flujo.estado.metodo, .google)
        XCTAssertEqual(flujo.estado.contrasena, "")
        flujo.cambiarMetodo(.contrasena)
        XCTAssertEqual(flujo.estado.metodo, .contrasena)
    }

    func testConservarMiCuentaVuelveAlPrincipio() async {
        let servicio = ServicioBajaFalso([.success(.confirmarBoletos(total: 1, boletos: [boleto()]))])
        let flujo = FlujoBaja(servicio: servicio, metodoInicial: .contrasena, disponibles: [])
        flujo.escribirContrasena("x")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(flujo.estado.paso, .confirmarBoletos)
        flujo.reiniciar()
        XCTAssertEqual(flujo.estado.paso, .pedirCredencial)
        XCTAssertEqual(flujo.estado.contrasena, "")
        XCTAssertTrue(flujo.estado.boletos.isEmpty)
    }
}

/// La baja de punta a punta contra el API inventado: la ruta, el cuerpo y cómo se leen las respuestas.
@MainActor
final class BajaApiTests: XCTestCase {

    private func crearApi() -> ApiClient {
        ProtocoloFalso.reiniciar()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        return ApiClient(
            base: URL(string: "https://api.prueba.test/api/v1")!, caja: CajaDeToken(), sesion: URLSession(configuration: config)
        )
    }

    /// El cuerpo JSON de la última petición.
    private func ultimoCuerpo() -> [String: Any] {
        guard let datos = ProtocoloFalso.cuerpos.last,
              let objeto = try? JSONSerialization.jsonObject(with: datos) as? [String: Any] else { return [:] }
        return objeto
    }

    func testEliminarConContrasenaEsUnDeleteConSuCuerpo() async throws {
        let baja = BajaApi(api: crearApi())
        ProtocoloFalso.respuesta = { _ in (200, #"{"ok":true,"deleted":true,"forfeitedTickets":2,"message":"Cuenta eliminada"}"#) }

        let resultado = try await baja.eliminar(.contrasena("clave-larga-1"), confirmar: false)

        XCTAssertEqual(resultado, .eliminada(boletosPerdidos: 2))
        let peticion = try XCTUnwrap(ProtocoloFalso.peticiones.last)
        XCTAssertEqual(peticion.httpMethod, "DELETE")
        XCTAssertEqual(peticion.url?.path, "/api/v1/auth/me")
        XCTAssertNil(peticion.url?.query)
        XCTAssertEqual(ultimoCuerpo()["password"] as? String, "clave-larga-1")
    }

    func testConfirmarAgregaLaBanderaALaDireccion() async throws {
        let baja = BajaApi(api: crearApi())
        ProtocoloFalso.respuesta = { _ in (200, #"{"ok":true,"deleted":true,"forfeitedTickets":1}"#) }
        _ = try await baja.eliminar(.contrasena("x"), confirmar: true)
        XCTAssertEqual(ProtocoloFalso.peticiones.last?.url?.query, "confirmar=true")
    }

    func testConGoogleElCuerpoLlevaProveedorTokenYNonce() async throws {
        let baja = BajaApi(api: crearApi())
        ProtocoloFalso.respuesta = { _ in (200, #"{"ok":true}"#) }
        _ = try await baja.eliminar(.social(PruebaSocial(proveedor: .google, idToken: "idtok", nonce: "nonce-1")), confirmar: false)
        let cuerpo = ultimoCuerpo()
        XCTAssertEqual(cuerpo["provider"] as? String, "google")
        XCTAssertEqual(cuerpo["idToken"] as? String, "idtok")
        XCTAssertEqual(cuerpo["nonce"] as? String, "nonce-1")
    }

    func testUnConflictoConBoletosFuturosPideConfirmar() async throws {
        let baja = BajaApi(api: crearApi())
        ProtocoloFalso.respuesta = { _ in
            (409, """
            {"code":"FUTURE_TICKETS","message":"Tienes boletos","total":3,"tickets":[{"id":"t1","eventTitle":"Gran concierto","section":"A","row":3,"seatNumber":12}]}
            """)
        }
        let resultado = try await baja.eliminar(.contrasena("x"), confirmar: false)
        guard case .confirmarBoletos(let total, let boletos) = resultado else { return XCTFail("debió pedir confirmación") }
        XCTAssertEqual(total, 3)
        XCTAssertEqual(boletos.first?.lugar, "Sección A · Fila 3 · Asiento 12")
    }

    func testUnaContrasenaMalaEs403YSeLeeComoRechazo() async throws {
        let baja = BajaApi(api: crearApi())
        ProtocoloFalso.respuesta = { _ in (403, #"{"code":"REAUTH_FAILED","message":"Invalid password"}"#) }
        let resultado = try await baja.eliminar(.contrasena("mala"), confirmar: false)
        guard case .rechazada(let r) = resultado else { return XCTFail("debió rechazarse") }
        XCTAssertEqual(r.motivo, .contrasenaIncorrecta)
    }

    func testUnProveedorSinConfigurarNoSeReintentaYOfreceElCodigoAlCorreo() async throws {
        let baja = BajaApi(api: crearApi())
        ProtocoloFalso.respuesta = { _ in (503, #"{"code":"SOCIAL_LOGIN_NOT_CONFIGURED"}"#) }
        let inicio = Date()
        let resultado = try await baja.eliminar(.social(PruebaSocial(proveedor: .google, idToken: "t", nonce: "n")), confirmar: false)
        guard case .rechazada(let r) = resultado else { return XCTFail("debió rechazarse") }
        XCTAssertEqual(r.motivo, .proveedorNoDisponible)
        // Ya no manda a soporte (spec cambiado el 20-12-2026): la salida es el código que llega al correo de la cuenta.
        XCTAssertFalse(r.soloSoporte)
        XCTAssertEqual(r.metodos, [.codigo])
        XCTAssertEqual(r.proveedor, .google)
        XCTAssertTrue(r.mensaje.contains("código"))
        XCTAssertTrue(r.mensaje.contains("correo"))
        // Sigue sin reintentar: un 503 de «no configurado» no es saturación.
        XCTAssertEqual(ProtocoloFalso.peticiones.count, 1)
        XCTAssertLessThan(Date().timeIntervalSince(inicio), 1.5, "no espera ni reintenta")
    }

    /// De punta a punta con el cliente de verdad: Google sin configurar en el servidor -> el código al correo -> la cuenta se elimina.
    func testConUnProveedorSinConfigurarLaPersonaLlegaAlCodigoDelCorreoYTerminaLaBaja() async throws {
        let baja = BajaApi(api: crearApi(), correo: "ana@ejemplo.com")
        ProtocoloFalso.respuesta = { peticion in
            if peticion.url?.path.hasSuffix("auth/code/request") == true { return (200, "{}") }
            let cuerpo = String(data: ProtocoloFalso.cuerpos.last ?? Data(), encoding: .utf8) ?? ""
            if cuerpo.contains("\"provider\"") { return (503, #"{"code":"SOCIAL_LOGIN_NOT_CONFIGURED"}"#) }
            return (200, #"{"forfeitedTickets":0}"#)
        }
        var escondidos: [ProveedorSocial] = []
        let flujo = FlujoBaja(
            servicio: baja, metodoInicial: .google, disponibles: [.google],
            alProveedorNoDisponible: { escondidos.append($0) }
        )
        await flujo.confirmar(obtenerPrueba: { proveedor in
            .listo(PruebaSocial(proveedor: proveedor, idToken: "t", nonce: "n"))
        })
        XCTAssertEqual(escondidos, [.google], "su botón deja de salir")
        XCTAssertEqual(flujo.estado.metodo, .codigo)
        XCTAssertFalse(flujo.estado.soloSoporte)
        XCTAssertNotNil(flujo.estado.mensaje, "se le dice por qué")
        XCTAssertEqual(ProtocoloFalso.peticiones.filter { $0.httpMethod == "DELETE" }.count, 1, "no reintenta")

        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertTrue(flujo.estado.codigoPedido, "el primer toque manda el código a su correo")
        XCTAssertTrue(ProtocoloFalso.peticiones.contains { $0.url?.path.hasSuffix("auth/code/request") == true })

        flujo.escribirCodigo("123456")
        await flujo.confirmar(obtenerPrueba: sinProveedor)
        XCTAssertEqual(flujo.estado.paso, .eliminada)
        let cuerpo = ultimoCuerpo()
        XCTAssertEqual(cuerpo["code"] as? String, "123456")
        XCTAssertNil(cuerpo["provider"])
    }
}

/// Lo que cambia en la sesión cuando el servidor da por eliminada la cuenta.
@MainActor
final class SesionBajaTests: XCTestCase {

    private let nombreDeDefaults = "BlackTicketPruebasBaja"

    private func crear() -> (SessionStore, AlmacenMemoria, UserDefaults) {
        ProtocoloFalso.reiniciar()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let defaults = UserDefaults(suiteName: nombreDeDefaults) ?? .standard
        defaults.removePersistentDomain(forName: nombreDeDefaults)
        let almacen = AlmacenMemoria()
        let sesion = SessionStore(
            almacen: almacen,
            defaults: defaults,
            apiBase: URL(string: "https://api.prueba.test/api/v1")!,
            urlSession: URLSession(configuration: config)
        )
        return (sesion, almacen, defaults)
    }

    func testBorrarTodoPorBajaDejaLaAppEnEntrarSinNadaDeLaPersona() async throws {
        let (sesion, almacen, defaults) = crear()
        ProtocoloFalso.respuesta = { _ in
            (200, #"{"accessToken":"tok-b","user":{"id":"u-baja","email":"ana@ejemplo.com","role":"CUSTOMER"}}"#)
        }
        try await sesion.entrar(correo: "ana@ejemplo.com", contrasena: "clave-larga-1")
        AlmacenCartera(almacen: almacen).guardarMias(Data("boletos".utf8))
        AlmacenCompra(almacen: almacen).guardarPase(eventId: "ev1", pase: "p1")
        defaults.set(["rock"], forKey: "comprador.buscar.recientes")
        defaults.set("ev1", forKey: "puerta.evento.u-baja")
        defaults.set("oscuro", forKey: "apariencia")
        XCTAssertTrue(sesion.estaAutenticado)

        sesion.borrarTodoPorBaja()

        XCTAssertFalse(sesion.estaAutenticado)
        XCTAssertNil(sesion.usuario)
        XCTAssertEqual(sesion.avisoDeEntrada, "Tu cuenta se eliminó.")
        XCTAssertNil(sesion.avisoUnico)
        XCTAssertEqual(sesion.metodoDeAcceso, .contrasena)
        XCTAssertTrue(almacen.claves.isEmpty, "no debe quedar nada en el Llavero: \(almacen.claves)")
        XCTAssertNil(defaults.object(forKey: "comprador.buscar.recientes"))
        XCTAssertNil(defaults.object(forKey: "puerta.evento.u-baja"))
        XCTAssertEqual(defaults.string(forKey: "apariencia"), "oscuro", "la apariencia es del teléfono, no de la cuenta")
    }
}
