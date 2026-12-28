import XCTest
@testable import BlackTicket

// Asistente del comprador: cómo se arma la pregunta, cómo se lee el flujo `text/event-stream`, qué se le dice a la
// persona cuando algo falla y la conversación de punta a punta contra el API inventado (`ProtocoloFalso`).

/// Lo que manda el servidor para «¿A qué hora abren puertas?»: líneas `data:` separadas por una línea en blanco.
private let flujoBuenoSSE = "data: {\"text\":\"Las puertas abren \"}\n\ndata: {\"text\":\"a las 19:00.\"}\n\ndata: {\"done\":true}\n\n"

@MainActor
final class AsistenteLogicaTests: XCTestCase {

    // MARK: La pregunta

    func testLaPreguntaSeLimpiaYSeCortaA500() {
        XCTAssertEqual(AsistenteLogica.preguntaLimpia("  ¿A qué hora abren?  \n"), "¿A qué hora abren?")
        XCTAssertNil(AsistenteLogica.preguntaLimpia("   \n "))
        XCTAssertEqual(AsistenteLogica.preguntaLimpia(String(repeating: "a", count: 900))?.count, 500)
    }

    func testElCuerpoLlevaElEventoLaPreguntaYLaSesion() {
        let cuerpo: [String: Any] = AsistenteLogica.cuerpo(eventoId: "ev1", pregunta: "¿Hay reembolso?", sesionId: "ios-1")
        XCTAssertEqual(cuerpo["eventId"] as? String, "ev1")
        XCTAssertEqual(cuerpo["question"] as? String, "¿Hay reembolso?")
        XCTAssertEqual(cuerpo["sessionId"] as? String, "ios-1")
        XCTAssertNil(AsistenteLogica.cuerpo(eventoId: "ev1", pregunta: "x", sesionId: nil)["sessionId"])
        XCTAssertEqual(Set(AsistenteLogica.cuerpo(eventoId: "ev1", pregunta: "x", sesionId: nil).keys), ["eventId", "question"])
    }

    func testLasPreguntasSugeridasSonCortasYDeLaFicha() {
        XCTAssertGreaterThanOrEqual(AsistenteLogica.sugerencias.count, 3)
        for pregunta in AsistenteLogica.sugerencias {
            XCTAssertLessThan(pregunta.count, 60, pregunta)
            XCTAssertTrue(pregunta.hasPrefix("¿") && pregunta.hasSuffix("?"), pregunta)
        }
        XCTAssertEqual(Set(AsistenteLogica.sugerencias).count, AsistenteLogica.sugerencias.count)
    }

    // MARK: Leer una línea del flujo

    func testUnTrozoDeTextoSeLee() {
        XCTAssertEqual(AsistenteLogica.interpretar(linea: #"data: {"text":"Las puertas abren "}"#), [.texto("Las puertas abren ")])
    }

    func testElFinSeLee() {
        XCTAssertEqual(AsistenteLogica.interpretar(linea: #"data: {"done":true}"#), [.fin])
        XCTAssertEqual(AsistenteLogica.interpretar(linea: #"data: {"done":true,"usage":{"inputTokens":10}}"#), [.fin])
        XCTAssertTrue(AsistenteLogica.interpretar(linea: #"data: {"done":false}"#).isEmpty)
    }

    func testUnaLineaConTextoYFinDaLosDos() {
        let linea = #"data: {"text":"No pude responder ahora. Revisa Ayuda.","done":true}"#
        XCTAssertEqual(AsistenteLogica.interpretar(linea: linea), [.texto("No pude responder ahora. Revisa Ayuda."), .fin])
    }

    func testUnErrorDentroDelFlujoLlevaSuCodigo() {
        XCTAssertEqual(
            AsistenteLogica.interpretar(linea: #"data: {"error":"ASSISTANT_OFF","status":503}"#),
            [.error(mensaje: "ASSISTANT_OFF", estado: 503)]
        )
        XCTAssertEqual(
            AsistenteLogica.interpretar(linea: #"data: {"error":"algo"}"#),
            [.error(mensaje: "algo", estado: nil)]
        )
    }

    func testLoQueNoEsDeDatosOEstaRotoSeIgnora() {
        XCTAssertTrue(AsistenteLogica.interpretar(linea: "").isEmpty)
        XCTAssertTrue(AsistenteLogica.interpretar(linea: ": keep-alive").isEmpty)
        XCTAssertTrue(AsistenteLogica.interpretar(linea: "event: message").isEmpty)
        XCTAssertTrue(AsistenteLogica.interpretar(linea: "data: no es json").isEmpty)
        XCTAssertTrue(AsistenteLogica.interpretar(linea: "data: [1,2]").isEmpty)
        XCTAssertTrue(AsistenteLogica.interpretar(linea: "data:").isEmpty)
        XCTAssertTrue(AsistenteLogica.interpretar(linea: #"data: {"text":""}"#).isEmpty)
    }

    func testLaLineaAceptaDatosSinEspacioYConAcentos() {
        XCTAssertEqual(AsistenteLogica.interpretar(linea: #"data:{"text":"Sí, hay acceso"}"#), [.texto("Sí, hay acceso")])
    }

    // MARK: Armar la respuesta

    func testElPrimerTrozoPierdeLosSaltosDelInicio() {
        XCTAssertEqual(AsistenteLogica.acumular("", "\n\nHola"), "Hola")
        XCTAssertEqual(AsistenteLogica.acumular("Hola", " mundo\n"), "Hola mundo\n")
    }

    func testUnaRespuestaVaciaDiceQueNoEstabaEnLaFicha() {
        XCTAssertEqual(AsistenteLogica.textoFinal("  \n"), AsistenteLogica.respuestaVacia)
        XCTAssertEqual(AsistenteLogica.textoFinal(" Abren a las 19:00 \n"), "Abren a las 19:00")
    }

    func testLaConversacionSeRecortaEmpezandoSiempreEnUnaPregunta() {
        var mensajes: [MensajeAsistente] = []
        for i in 1...8 {
            mensajes.append(MensajeAsistente(rol: .persona, texto: "P\(i)"))
            mensajes.append(MensajeAsistente(rol: .asistente, texto: "R\(i)"))
        }
        let recortados = AsistenteLogica.recortar(mensajes)
        XCTAssertEqual(recortados.count, AsistenteLogica.maximoMensajes)
        XCTAssertEqual(recortados.first?.rol, .persona)
        XCTAssertEqual(recortados.last?.texto, "R8")
        // Con un número impar la primera sería una respuesta suelta: se quita.
        let impar = AsistenteLogica.recortar(mensajes, maximo: 5)
        XCTAssertEqual(impar.first?.rol, .persona)
        XCTAssertEqual(impar.map { (m: MensajeAsistente) -> String in m.texto }, ["P7", "R7", "P8", "R8"])
        XCTAssertEqual(AsistenteLogica.recortar(Array(mensajes.prefix(4))).count, 4)
    }

    // MARK: Errores

    func testCadaCodigoTieneSuMensajeEnEspanol() {
        XCTAssertTrue(AsistenteLogica.mensajeDeEstado(429).contains("preguntas"))
        XCTAssertTrue(AsistenteLogica.mensajeDeEstado(503).contains("no está disponible"))
        XCTAssertTrue(AsistenteLogica.mensajeDeEstado(404).contains("evento"))
        XCTAssertEqual(AsistenteLogica.mensajeDeEstado(nil), AsistenteLogica.falloGeneral)
        XCTAssertEqual(AsistenteLogica.mensajeDeEstado(500), AsistenteLogica.falloGeneral)
    }

    func testElMensajeNuncaEsElTextoTecnicoDelServidor() {
        let tecnico = ApiError.desde(codigo: 429, cuerpo: Data(#"{"message":"ThrottlerException: Too Many Requests"}"#.utf8))
        let causa = AsistenteLogica.mensajeParaError(tecnico)
        XCTAssertFalse(causa.mensaje.contains("Throttler"))
        XCTAssertEqual(causa.mensaje, AsistenteLogica.mensajeDeEstado(429))
        XCTAssertFalse(causa.sinSenal)
    }

    func testUnaRutaQueElServidorNoTieneSeExplica() {
        let falta = ApiError.desde(codigo: 404, cuerpo: Data(#"{"message":"Cannot POST /api/v1/admin/media/images","statusCode":404}"#.utf8))
        XCTAssertEqual(falta.mensaje, ApiError.funcionQueFalta)
        XCTAssertEqual(TaquillaErrores.aviso(falta, porOmision: "x"), ApiError.funcionQueFalta)
        let otro = ApiError.desde(codigo: 404, cuerpo: Data(#"{"message":"Cannot void order"}"#.utf8))
        XCTAssertNotEqual(otro.mensaje, ApiError.funcionQueFalta)
    }

    func testSinSenalSeDiceYSePermiteReintentar() {
        let causa = AsistenteLogica.mensajeParaError(ApiError.sinConexion)
        XCTAssertTrue(causa.sinSenal)
        XCTAssertFalse(causa.mensaje.isEmpty)
        XCTAssertEqual(AsistenteLogica.mensajeParaError(URLError(.badURL)).mensaje, AsistenteLogica.falloGeneral)
    }
}

// MARK: El modelo de la conversación

@MainActor
final class AsistenteModeloTests: XCTestCase {

    private func flujo(_ lineas: [String], termina: Error? = nil) -> AsyncThrowingStream<String, Error> {
        AsyncThrowingStream<String, Error> { (c: AsyncThrowingStream<String, Error>.Continuation) in
            for linea in lineas { c.yield(linea) }
            c.finish(throwing: termina)
        }
    }

    private func nuevo(pregunta: String = "¿A qué hora abren?") -> (AsistenteModelo, UUID) {
        let modelo = AsistenteModelo()
        let id: UUID = modelo.agregarPregunta(pregunta)
        return (modelo, id)
    }

    func testLaPreguntaPonePersonaYUnGloboEscribiendo() {
        let (modelo, _) = nuevo()
        XCTAssertEqual(modelo.mensajes.map { (m: MensajeAsistente) -> MensajeAsistente.Rol in m.rol }, [.persona, .asistente])
        XCTAssertEqual(modelo.mensajes[1].estado, .escribiendo)
        XCTAssertEqual(modelo.mensajes[1].pregunta, "¿A qué hora abren?")
    }

    func testLaRespuestaSeVaEscribiendoPorTrozosYQuedaLista() async {
        let (modelo, id) = nuevo()
        await modelo.leer(
            flujo([#"data: {"text":"\nLas puertas "}"#, "", #"data: {"text":"abren a las 19:00."}"#, #"data: {"done":true}"#]),
            en: id
        )
        XCTAssertEqual(modelo.mensajes[1].texto, "Las puertas abren a las 19:00.")
        XCTAssertEqual(modelo.mensajes[1].estado, .listo)
        XCTAssertFalse(modelo.respondiendo)
    }

    func testSinTextoQuedaElAvisoDeQueNoEstabaEnLaFicha() async {
        let (modelo, id) = nuevo()
        await modelo.leer(flujo([#"data: {"done":true}"#]), en: id)
        XCTAssertEqual(modelo.mensajes[1].texto, AsistenteLogica.respuestaVacia)
        XCTAssertEqual(modelo.mensajes[1].estado, .listo)
        let (otro, idOtro) = nuevo()
        await otro.leer(flujo([]), en: idOtro)
        XCTAssertEqual(otro.mensajes[1].texto, AsistenteLogica.respuestaVacia)
    }

    func testElAvisoDelServidorConTextoYFinSeMuestraComoRespuesta() async {
        let (modelo, id) = nuevo()
        await modelo.leer(
            flujo([#"data: {"text":"El asistente no está disponible por ahora.","done":true}"#, #"data: {"text":"ignorado"}"#]),
            en: id
        )
        XCTAssertEqual(modelo.mensajes[1].texto, "El asistente no está disponible por ahora.")
        XCTAssertEqual(modelo.mensajes[1].estado, .listo)
    }

    func testUnErrorDentroDelFlujoSinTextoEsUnFalloConSuMensaje() async {
        let (modelo, id) = nuevo()
        await modelo.leer(flujo([#"data: {"error":"ASSISTANT_OFF","status":503}"#]), en: id)
        XCTAssertEqual(modelo.mensajes[1].texto, AsistenteLogica.mensajeDeEstado(503))
        XCTAssertEqual(modelo.mensajes[1].estado, .fallo(sinSenal: false))
        XCTAssertFalse(modelo.respondiendo)
    }

    func testUnErrorDespuesDeAlgoDeTextoConservaLoQueLlego() async {
        let (modelo, id) = nuevo()
        await modelo.leer(flujo([#"data: {"text":"Las puertas abren"}"#, #"data: {"error":"fallo","status":500}"#]), en: id)
        XCTAssertEqual(modelo.mensajes[1].texto, "Las puertas abren")
        XCTAssertEqual(modelo.mensajes[1].estado, .fallo(sinSenal: false))
    }

    func testSinSenalSeMarcaYElTextoEsElDeSinConexion() async {
        let (modelo, id) = nuevo()
        await modelo.leer(flujo([], termina: ApiError.sinConexion), en: id)
        XCTAssertEqual(modelo.mensajes[1].estado, .fallo(sinSenal: true))
        XCTAssertEqual(modelo.mensajes[1].texto, ApiError.sinConexion.mensaje)
    }

    func testElTopeDePreguntasDiceQueEsperePeroSinTextoTecnico() async {
        let (modelo, id) = nuevo()
        let limite = ApiError.desde(codigo: 429, cuerpo: Data(#"{"code":"RATE_LIMIT","message":"Demasiadas búsquedas."}"#.utf8))
        await modelo.leer(flujo([], termina: limite), en: id)
        XCTAssertEqual(modelo.mensajes[1].texto, AsistenteLogica.mensajeDeEstado(429))
        XCTAssertFalse(modelo.mensajes[1].texto.contains("búsquedas"))
    }

    func testCerrarLaHojaCortaLaRespuestaYNoDejaNadaEscribiendo() async {
        let (modelo, id) = nuevo()
        await modelo.leer(flujo([#"data: {"text":"Mitad de la respuesta"}"#], termina: CancellationError()), en: id)
        XCTAssertEqual(modelo.mensajes[1].estado, .escribiendo, "Una cancelación no es un error que mostrar")
        XCTAssertFalse(modelo.respondiendo)
        modelo.cancelar()
        XCTAssertEqual(modelo.mensajes[1].estado, .listo, "Con texto parcial queda lo que llegó")

        let (vacio, idVacio) = nuevo()
        await vacio.leer(flujo([], termina: CancellationError()), en: idVacio)
        vacio.cancelar()
        XCTAssertEqual(vacio.mensajes[1].estado, .fallo(sinSenal: false))
    }

    func testUnGloboQueYaNoEstaNoRompeLaLectura() async {
        let modelo = AsistenteModelo()
        await modelo.leer(flujo([#"data: {"text":"x"}"#, #"data: {"done":true}"#]), en: UUID())
        XCTAssertTrue(modelo.mensajes.isEmpty)
        XCTAssertFalse(modelo.respondiendo)
    }
}

// MARK: De punta a punta contra el API inventado

@MainActor
final class AsistenteRedTests: XCTestCase {

    private func crearApi() -> ApiComprador {
        ProtocoloFalso.reiniciar()
        AsistenteDisponibilidad.olvidar()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let cliente = ApiClient(
            base: URL(string: "https://api.prueba.test/api/v1")!, caja: CajaDeToken(), sesion: URLSession(configuration: config)
        )
        return ApiComprador(api: cliente, almacen: AlmacenMemoria())
    }

    private func ultimoCuerpo() -> [String: Any] {
        guard let datos = ProtocoloFalso.cuerpos.last,
              let objeto = try? JSONSerialization.jsonObject(with: datos) as? [String: Any] else { return [:] }
        return objeto
    }

    /// Espera (con tope) a que el modelo termine de responder.
    private func esperarFin(_ modelo: AsistenteModelo) async {
        for _ in 0..<200 {
            if !modelo.respondiendo { return }
            try? await Task.sleep(nanoseconds: 25_000_000)
        }
    }

    func testLaPreguntaEsUnPostConElEventoYLaRespuestaLlegaPorTrozos() async throws {
        let api = crearApi()
        ProtocoloFalso.respuesta = { _ in (200, flujoBuenoSSE) }
        let modelo = AsistenteModelo()

        modelo.preguntar("  ¿A qué hora abren puertas?  ", eventoId: "ev1", api: api, sesionId: "ios-1")
        await esperarFin(modelo)

        let peticion = try XCTUnwrap(ProtocoloFalso.peticiones.last)
        XCTAssertEqual(peticion.httpMethod, "POST")
        XCTAssertEqual(peticion.url?.path, "/api/v1/smart-search/assistant")
        XCTAssertEqual(peticion.value(forHTTPHeaderField: "Accept"), "text/event-stream")
        XCTAssertNil(peticion.value(forHTTPHeaderField: "Authorization"))
        XCTAssertEqual(ultimoCuerpo()["eventId"] as? String, "ev1")
        XCTAssertEqual(ultimoCuerpo()["question"] as? String, "¿A qué hora abren puertas?")
        XCTAssertEqual(ultimoCuerpo()["sessionId"] as? String, "ios-1")
        XCTAssertEqual(modelo.mensajes.count, 2)
        XCTAssertEqual(modelo.mensajes[0].texto, "¿A qué hora abren puertas?")
        XCTAssertEqual(modelo.mensajes[1].texto, "Las puertas abren a las 19:00.")
        XCTAssertEqual(modelo.mensajes[1].estado, .listo)
    }

    func testUnDobleToqueNoManda2Preguntas() async {
        let api = crearApi()
        ProtocoloFalso.respuesta = { _ in (200, flujoBuenoSSE) }
        let modelo = AsistenteModelo()
        modelo.preguntar("¿Hay estacionamiento?", eventoId: "ev1", api: api, sesionId: "s")
        modelo.preguntar("¿Hay estacionamiento?", eventoId: "ev1", api: api, sesionId: "s")
        modelo.preguntar("   ", eventoId: "ev1", api: api, sesionId: "s")
        await esperarFin(modelo)
        XCTAssertEqual(modelo.mensajes.count, 2)
        XCTAssertEqual(ProtocoloFalso.peticiones.count, 1)
    }

    func testElTopeDePreguntasDelServidorSeDiceEnEspanol() async {
        let api = crearApi()
        ProtocoloFalso.respuesta = { _ in (429, #"{"statusCode":429,"message":"ThrottlerException: Too Many Requests"}"#) }
        let modelo = AsistenteModelo()
        modelo.preguntar("¿Hay reembolso?", eventoId: "ev1", api: api, sesionId: "s")
        await esperarFin(modelo)
        XCTAssertEqual(modelo.mensajes[1].estado, .fallo(sinSenal: false))
        XCTAssertEqual(modelo.mensajes[1].texto, AsistenteLogica.mensajeDeEstado(429))
    }

    func testUnEventoQueNoExisteDice404() async {
        let api = crearApi()
        ProtocoloFalso.respuesta = { _ in (404, #"{"message":"Event not found"}"#) }
        let modelo = AsistenteModelo()
        modelo.preguntar("¿Hay reembolso?", eventoId: "no-existe", api: api, sesionId: "s")
        await esperarFin(modelo)
        XCTAssertEqual(modelo.mensajes[1].texto, AsistenteLogica.mensajeDeEstado(404))
    }

    func testElAsistenteApagadoDentroDelFlujoSeDiceSinTextoTecnico() async {
        let api = crearApi()
        ProtocoloFalso.respuesta = { _ in (200, "data: {\"error\":\"ASSISTANT_OFF\",\"status\":503}\n\n") }
        let modelo = AsistenteModelo()
        modelo.preguntar("¿Hay reembolso?", eventoId: "ev1", api: api, sesionId: "s")
        await esperarFin(modelo)
        XCTAssertEqual(modelo.mensajes[1].texto, AsistenteLogica.mensajeDeEstado(503))
        XCTAssertFalse(modelo.mensajes[1].texto.contains("ASSISTANT_OFF"))
    }

    func testReintentarVuelveAPedirEnElMismoGlobo() async {
        let api = crearApi()
        ProtocoloFalso.respuesta = { _ in (500, "{}") }
        let modelo = AsistenteModelo()
        modelo.preguntar("¿Hay reembolso?", eventoId: "ev1", api: api, sesionId: "s")
        await esperarFin(modelo)
        XCTAssertEqual(modelo.mensajes[1].estado, .fallo(sinSenal: false))
        let id: UUID = modelo.mensajes[1].id

        ProtocoloFalso.respuesta = { _ in (200, flujoBuenoSSE) }
        modelo.reintentar(id, eventoId: "ev1", api: api, sesionId: "s")
        await esperarFin(modelo)

        XCTAssertEqual(modelo.mensajes.count, 2, "El reintento no agrega otra pregunta")
        XCTAssertEqual(modelo.mensajes[1].id, id)
        XCTAssertEqual(modelo.mensajes[1].texto, "Las puertas abren a las 19:00.")
        XCTAssertEqual(modelo.mensajes[1].estado, .listo)
        XCTAssertEqual(ProtocoloFalso.peticiones.count, 2)
    }

    // MARK: ¿Está encendido el asistente?

    func testElEstadoDelServidorDecideSiSeOfreceElAsistente() async {
        let api = crearApi()
        ProtocoloFalso.respuesta = { _ in (200, #"{"assistant":true}"#) }
        let encendido: Bool = await api.asistenteDisponible()
        XCTAssertTrue(encendido)
        XCTAssertEqual(ProtocoloFalso.peticiones.last?.url?.path, "/api/v1/smart-search/status")
        XCTAssertEqual(ProtocoloFalso.peticiones.last?.httpMethod, "GET")

        ProtocoloFalso.respuesta = { _ in (200, #"{"assistant":false}"#) }
        let apagado: Bool = await api.asistenteDisponible()
        XCTAssertFalse(apagado)
    }

    func testSiElEstadoFallaElAsistenteSimplementeNoAparece() async {
        let api = crearApi()
        ProtocoloFalso.respuesta = { _ in (500, "{}") }
        let por500: Bool = await api.asistenteDisponible()
        XCTAssertFalse(por500)
        ProtocoloFalso.respuesta = { _ in (200, "no es json") }
        let porBasura: Bool = await api.asistenteDisponible()
        XCTAssertFalse(porBasura)
        ProtocoloFalso.respuesta = { _ in (200, "{}") }
        let sinCampo: Bool = await api.asistenteDisponible()
        XCTAssertFalse(sinCampo)
    }

    func testLaDisponibilidadSeRecuerdaUnRatoYDespuesSePideOtraVez() async {
        let api = crearApi()
        let t0 = Date(timeIntervalSince1970: 1_800_000_000)
        ProtocoloFalso.respuesta = { _ in (200, #"{"assistant":true}"#) }
        let primera: Bool = await AsistenteDisponibilidad.consultar(api: api, ahora: t0)
        XCTAssertTrue(primera)

        ProtocoloFalso.respuesta = { _ in (200, #"{"assistant":false}"#) }
        let recordada: Bool = await AsistenteDisponibilidad.consultar(api: api, ahora: t0.addingTimeInterval(60))
        XCTAssertTrue(recordada, "Dentro de los 10 minutos no se vuelve a preguntar")
        XCTAssertEqual(ProtocoloFalso.peticiones.count, 1)

        let nueva: Bool = await AsistenteDisponibilidad.consultar(api: api, ahora: t0.addingTimeInterval(11 * 60))
        XCTAssertFalse(nueva)
        XCTAssertEqual(ProtocoloFalso.peticiones.count, 2)
        AsistenteDisponibilidad.olvidar()
    }
}
