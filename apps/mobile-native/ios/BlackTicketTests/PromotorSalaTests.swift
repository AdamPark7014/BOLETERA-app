import XCTest
@testable import BlackTicket

// Promotor · «Sala» y «Accesos» (paridad con Android, `PromotorSalaTest.kt`): lo que el API manda se lee igual que la web y la
// lógica de la hoja es la que se pinta. Sin pantalla.

final class PromotorSalaTests: XCTestCase {

    private let salaJson = """
    {"room":{"id":"r1","eventId":"e1"},
     "event":{"id":"e1","title":"Final Regional","startsAt":null,"venue":"Arena"},
     "me":{"circle":"CLIENTE","canStartThreads":true,"canManage":false,"shareChoices":[]},
     "brief":{"open":3,"urgent":1,"waitingOnYou":2,"assignedToYou":0,"resolved":4},
     "threads":[
       {"id":"a","title":"Falta el QR","topic":"INCIDENCIA","priority":"NORMAL","status":"ABIERTO","assignee":null,
        "lastMessageAt":"2026-12-20T18:00:00.000Z","createdAt":"2026-12-20T17:00:00.000Z","waitingOnYou":false,"canPost":true},
       {"id":"b","title":"Pago de la liquidación","topic":"PAGOS","priority":"URGENTE","status":"EN_ATENCION","assignee":"Ana",
        "lastMessageAt":"2026-12-19T10:00:00.000Z","createdAt":"2026-12-19T09:00:00.000Z","waitingOnYou":true,"canPost":true},
       {"id":"c","title":"Cerrada","topic":"AVISO","priority":"BAJA","status":"RESUELTO","assignee":null,
        "lastMessageAt":"2026-12-18T10:00:00.000Z","createdAt":"2026-12-18T09:00:00.000Z","waitingOnYou":false,"canPost":false},
       {"id":"d","title":"Reciente sin respuesta mía","topic":"PREGUNTA","priority":"NORMAL","status":"ABIERTO","assignee":null,
        "lastMessageAt":"2026-12-20T20:00:00.000Z","createdAt":"2026-12-20T19:00:00.000Z","waitingOnYou":false,"canPost":true}
     ]}
    """

    private func sala() throws -> SalaDelEvento { try SalaJson.sala(Data(salaJson.utf8)) }

    func testLaSalaSeLeeComoLaWeb() throws {
        let s = try sala()
        XCTAssertEqual(s.eventoId, "e1")
        XCTAssertEqual(s.evento, "Final Regional")
        XCTAssertTrue(s.puedeAbrirHilos)
        XCTAssertTrue(s.comparticiones.isEmpty)
        XCTAssertEqual(s.resumen, SalaResumen(abiertos: 3, urgentes: 1, teToca: 2, resueltos: 4))
        XCTAssertEqual(s.hilos.count, 4)
        let b = try XCTUnwrap(s.hilos.first { $0.id == "b" })
        XCTAssertEqual(b.responsable, "Ana")
        XCTAssertTrue(b.teToca)
        XCTAssertEqual(b.prioridad, "URGENTE")
        XCTAssertNil(s.hilos.first { $0.id == "a" }?.responsable)
        let c = try XCTUnwrap(s.hilos.first { $0.id == "c" })
        XCTAssertTrue(c.resuelto)
        XCTAssertFalse(c.puedeEscribir)
    }

    func testUnaSalaSinCamposNoTumbaLaPantalla() throws {
        let s = try SalaJson.sala(Data(#"{"threads":[{"id":"x"}]}"#.utf8))
        XCTAssertEqual(s.hilos.count, 1)
        XCTAssertEqual(s.hilos[0].estado, "ABIERTO")
        XCTAssertEqual(s.hilos[0].prioridad, "NORMAL")
        XCTAssertFalse(s.puedeAbrirHilos)
        XCTAssertEqual(s.resumen.abiertos, 0)
    }

    func testUnaRespuestaQueNoEsUnObjetoSeDiceSinTecnicismos() {
        XCTAssertThrowsError(try SalaJson.sala(Data("[]".utf8))) { (e: Error) in
            XCTAssertEqual((e as? ApiError)?.razon, "RESPUESTA_INVALIDA")
        }
    }

    func testLasQueMeTocanVanPrimeroLuegoLasUrgentesYLuegoLasRecientes() throws {
        let s = try sala()
        XCTAssertEqual(SalaLogica.hilosVisibles(s.hilos, resueltos: false).map { $0.id }, ["b", "d", "a"])
        XCTAssertEqual(SalaLogica.hilosVisibles(s.hilos, resueltos: true).map { $0.id }, ["c"])
    }

    func testElResumenDiceSoloLoQueHay() {
        XCTAssertEqual(SalaLogica.resumenDeSala(SalaResumen(abiertos: 1, urgentes: 0, teToca: 0, resueltos: 0)), "1 abierta")
        XCTAssertEqual(
            SalaLogica.resumenDeSala(SalaResumen(abiertos: 3, urgentes: 1, teToca: 2, resueltos: 4)),
            "3 abiertas · 2 te tocan · 1 urgente")
        XCTAssertEqual(
            SalaLogica.resumenDeSala(SalaResumen(abiertos: 2, urgentes: 2, teToca: 1, resueltos: 0)),
            "2 abiertas · 1 te toca · 2 urgentes")
    }

    func testElSubtituloDeUnHiloNoInventaTemaNiPrioridad() throws {
        let s = try sala()
        let a = try XCTUnwrap(s.hilos.first { $0.id == "a" })
        let b = try XCTUnwrap(s.hilos.first { $0.id == "b" })
        XCTAssertEqual(SalaLogica.subtituloDeHilo(a, fecha: nil), "Incidencia · Abierto")
        XCTAssertEqual(SalaLogica.subtituloDeHilo(b, fecha: "hoy"), "Pagos · Urgente · En atención · hoy")
    }

    func testElHiloSeLeeConSusMensajes() throws {
        let json = """
        {"id":"a","title":"Falta el QR","topic":"INCIDENCIA","priority":"ALTA","status":"ABIERTO","waitingOnYou":true,"canPost":true,
         "me":{"circle":"CLIENTE","canPost":true,"canPostInternal":false,"canManage":false,"canSetStatus":true},
         "messages":[
           {"id":"m1","kind":"USER","body":"No me llega el QR","internal":false,"author":"Luis","authorCircle":"CLIENTE","mine":true,"createdAt":"2026-12-20T17:00:00.000Z"},
           {"id":"m2","kind":"USER","body":"Ya lo reviso","internal":false,"author":"Ana","authorCircle":"CUENTA","mine":false,"createdAt":"2026-12-20T17:05:00.000Z"},
           {"id":"m3","kind":"SYSTEM","body":"Asignado a Ana","internal":false,"author":null,"authorCircle":null,"mine":false,"createdAt":"2026-12-20T17:04:00.000Z"},
           {"id":"m4","kind":"USER","body":"Nota interna","internal":true,"author":"Ana","authorCircle":"CUENTA","mine":false,"createdAt":"2026-12-20T17:06:00.000Z"}
         ]}
        """
        let h = try SalaJson.hiloAbierto(Data(json.utf8))
        XCTAssertTrue(h.puedeResponder)
        XCTAssertTrue(h.puedeCambiarEstado)
        XCTAssertEqual(h.hilo.titulo, "Falta el QR")
        XCTAssertEqual(h.mensajes.count, 4)
        XCTAssertEqual(SalaLogica.autorDe(h.mensajes[0]), "Tú")
        XCTAssertEqual(SalaLogica.autorDe(h.mensajes[1]), "Ana · Black Ticket")
        XCTAssertTrue(SalaLogica.esMensajeDePersona(h.mensajes[1]))
        XCTAssertFalse(SalaLogica.esMensajeDePersona(h.mensajes[2]))
        XCTAssertEqual(SalaLogica.mensajesVisibles(h.mensajes).map { $0.id }, ["m1", "m2", "m3"], "una nota interna no se enseña")
    }

    func testNoSeEnviaUnMensajeVacioNiDeUnaLetraNiPasadoDeLargo() {
        XCTAssertFalse(SalaLogica.puedeEnviar(""))
        XCTAssertFalse(SalaLogica.puedeEnviar("   "))
        XCTAssertFalse(SalaLogica.puedeEnviar("a"))
        XCTAssertTrue(SalaLogica.puedeEnviar("ok"))
        XCTAssertTrue(SalaLogica.puedeEnviar(String(repeating: "x", count: SalaLogica.textoMaximo)))
        XCTAssertFalse(SalaLogica.puedeEnviar(String(repeating: "x", count: SalaLogica.textoMaximo + 1)))
    }

    func testSoloSePreguntaAntesDeCerrarSiHayTextoSinEnviar() {
        XCTAssertFalse(SalaLogica.hayTextoSinEnviar(""))
        XCTAssertFalse(SalaLogica.hayTextoSinEnviar("  \n "))
        XCTAssertTrue(SalaLogica.hayTextoSinEnviar("Hola"))
    }

    func testLosCuerposSonLosDelApi() {
        XCTAssertEqual(SalaLogica.cuerpoDeMensaje("  hola ")["body"] as? String, "hola")
        // El promotor no elige con quién se comparte: solo el texto.
        let promotor = SalaLogica.cuerpoDeHiloNuevo(" ayuda ", comparticiones: [])
        XCTAssertEqual(promotor["body"] as? String, "ayuda")
        XCTAssertNil(promotor["share"])
        XCTAssertNil(promotor["allowReplies"])
        // Quien sí puede elegir lo abre como la web: solo equipo, con respuestas.
        let equipo = SalaLogica.cuerpoDeHiloNuevo("ayuda", comparticiones: ["EQUIPO", "CLIENTE"])
        XCTAssertEqual(equipo["share"] as? String, "EQUIPO")
        XCTAssertEqual(equipo["allowReplies"] as? Bool, true)
        XCTAssertEqual(SalaLogica.cuerpoDeEstado(resuelto: true)["status"] as? String, "RESUELTO")
        XCTAssertEqual(SalaLogica.cuerpoDeEstado(resuelto: false)["status"] as? String, "ABIERTO")
    }

    // MARK: Accesos

    private let cuentasJson = """
    [
     {"id":"1","label":"Taquilla Centro","type":"TAQUILLA","kind":"PUNTO","branch":"Centro","username":"centro.taq","email":null,"role":"TAQUILLA","active":true,"lastLogin":"2026-12-20T16:00:00.000Z","inVault":true},
     {"id":"2","label":"Puerta Centro","type":"PUERTA","kind":"PUNTO","branch":"Centro","username":"centro.puerta","email":null,"active":false,"lastLogin":null,"inVault":true},
     {"id":"3","label":"Marta Ruiz","type":"STAFF","kind":"PERSONA","branch":null,"username":"marta","email":"marta@correo.com","active":true,"lastLogin":null,"inVault":false}
    ]
    """

    private func cuentas() throws -> [SalaCuenta] { try SalaJson.cuentas(Data(cuentasJson.utf8)) }

    func testLasCuentasSeLeenYSeAgrupanPorSucursal() throws {
        let c = try cuentas()
        XCTAssertEqual(c.count, 3)
        XCTAssertEqual(c[2].nombre, "Marta Ruiz")
        XCTAssertEqual(c[2].correo, "marta@correo.com")
        XCTAssertNil(c[0].correo)
        XCTAssertFalse(c[1].activa)
        let grupos = SalaLogica.cuentasPorSucursal(c, consulta: "")
        XCTAssertEqual(grupos.map { $0.sucursal }, ["Centro", SalaLogica.sinSucursal])
        XCTAssertEqual(grupos[0].cuentas.map { $0.id }, ["1", "2"])
    }

    func testLaBusquedaMiraNombreUsuarioYSucursal() throws {
        let c = try cuentas()
        func ids(_ q: String) -> [String] { SalaLogica.cuentasPorSucursal(c, consulta: q).flatMap { $0.cuentas }.map { $0.id } }
        XCTAssertEqual(ids("taq"), ["1"])
        XCTAssertEqual(ids("MARTA"), ["3"])
        XCTAssertEqual(ids("centro"), ["1", "2"])
        XCTAssertTrue(ids("zzz").isEmpty)
    }

    func testLosTextosDeUnaCuentaDicenQueHacenYCuidanLaContrasena() throws {
        let c = try cuentas()
        let taquilla = c[0], puerta = c[1], persona = c[2]
        XCTAssertEqual(SalaLogica.etiquetaDeCuenta(taquilla), "Taquilla · Punto · Activa")
        XCTAssertEqual(SalaLogica.etiquetaDeCuenta(puerta), "Puerta · Punto · Deshabilitada")
        XCTAssertEqual(SalaLogica.textoDeContrasena(taquilla), "Contraseña nueva")
        XCTAssertEqual(SalaLogica.textoDeContrasena(persona), "Enviar enlace")
        XCTAssertEqual(
            SalaLogica.avisoDeContrasena(persona, SalaContrasenaNueva(enviada: true)), "Enviamos el enlace a marta@correo.com.")
        // Nunca se enseña la contraseña: queda en la bóveda de quien administra.
        XCTAssertTrue(SalaLogica.avisoDeContrasena(taquilla, SalaContrasenaNueva(enviada: false)).contains("bóveda"))
        XCTAssertEqual(SalaLogica.avisoDeActiva(taquilla, ahoraActiva: false), "Taquilla Centro: deshabilitada.")
        XCTAssertEqual(SalaLogica.resumenDeCuentas(c), "3 cuentas · 1 deshabilitada")
    }

    func testLaRespuestaDeContrasenaNuevaSeLee() {
        XCTAssertTrue(SalaJson.contrasenaNueva(Data(#"{"sent":true}"#.utf8)).enviada)
        XCTAssertFalse(SalaJson.contrasenaNueva(Data(#"{"sent":false}"#.utf8)).enviada)
        XCTAssertFalse(SalaJson.contrasenaNueva(Data("{}".utf8)).enviada)
        XCTAssertFalse(SalaJson.contrasenaNueva(Data("".utf8)).enviada)
    }

    func testLosPendientesDelEquipoTraenSuEvento() throws {
        let p: [SalaPendiente] = try SalaJson.pendientes(
            Data(#"{"items":[{"id":"h1","title":"Horario","eventTitle":"Final Regional"},{"title":"sin id"}],"total":2}"#.utf8))
        XCTAssertEqual(p.map { (x: SalaPendiente) -> String in x.id }, ["h1"])
        XCTAssertEqual(p.first?.evento, "Final Regional")
        XCTAssertTrue(try SalaJson.pendientes(Data("{}".utf8)).isEmpty)
    }

    func testNoSeInventanEtiquetasParaLoQueElApiNoDijo() {
        XCTAssertEqual(SalaLogica.etiquetaDeTema("RARO"), "")
        XCTAssertEqual(SalaLogica.etiquetaDePrioridad("NORMAL"), "")
        XCTAssertEqual(SalaLogica.etiquetaDeCirculo(nil), "")
        XCTAssertEqual(SalaLogica.etiquetaDeTipoDeCuenta("Soporte"), "Soporte")
    }

    func testLasRutasEscapanLosIds() {
        XCTAssertEqual(PromotorRutas.segmento("e 1/2"), "e%201%2F2")
    }
}
