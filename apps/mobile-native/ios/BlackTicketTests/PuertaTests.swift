import XCTest
@testable import BlackTicket

// Pruebas de la interfaz Puerta: lectura de las respuestas de `access/scan`, `live`, `lookup` y
// `taquilla/events` (con la forma que arma `access.service.ts`), cada error del API en palabras de la
// puerta (en español), el anti-rebote con reloj inyectado, los cuerpos de `scan` y `manual-admit`
// y las preferencias locales. Nada aquí usa la red, la cámara ni el reloj real.

private let ahoraPuerta = Date(timeIntervalSince1970: 1_800_000_000)

private func jsonPuerta(_ texto: String) -> Data {
    Data(texto.utf8)
}

private func leerPuerta<T: Decodable>(_ tipo: T.Type, _ texto: String) throws -> T {
    try JSONDecoder().decode(tipo, from: Data(texto.utf8))
}

private func errorPuerta(_ codigo: Int, _ cuerpo: String) -> ApiError {
    ApiError.desde(codigo: codigo, cuerpo: Data(cuerpo.utf8))
}

private func interpretarPuerta(_ codigo: Int, _ cuerpo: String, usuario: String? = nil) -> ResultadoPuerta {
    InterpretePuerta.resultado(deError: errorPuerta(codigo, cuerpo), ahora: ahoraPuerta, usuarioId: usuario)
}

private func comoRechazo(_ resultado: ResultadoPuerta, file: StaticString = #filePath, line: UInt = #line) -> RechazoPuerta? {
    if case .rechazo(let rechazo) = resultado { return rechazo }
    XCTFail("Debía ser un rechazo y fue: \(resultado)", file: file, line: line)
    return nil
}

private func comoAviso(_ resultado: ResultadoPuerta, file: StaticString = #filePath, line: UInt = #line) -> AvisoPuerta? {
    if case .aviso(let aviso) = resultado { return aviso }
    XCTFail("Debía ser un aviso y fue: \(resultado)", file: file, line: line)
    return nil
}

final class PuertaTests: XCTestCase {

    // MARK: POST access/scan (200)

    func testEscaneoDeEntradaSeLeeComoPase() throws {
        let json = """
        {"success":true,"action":"ENTRY","ticket":{"code":"BT-1234","section":"A","row":"3","seatNumber":"12",
         "eventTitle":"Concierto","holderName":"Ana Pérez","ticketType":"General · Niño","buyerType":"Niño",
         "doorNote":"Credencial INAPAM vigente"}}
        """
        let resultado = InterpretePuerta.resultado(deRespuesta: jsonPuerta(json))
        guard case .pase(let accion, let boleto) = resultado else {
            return XCTFail("Debía ser PASE y fue: \(resultado)")
        }
        XCTAssertEqual(accion, .entrada)
        XCTAssertEqual(accion.titulo, "PASE")
        XCTAssertEqual(boleto.codigo, "BT-1234")
        XCTAssertEqual(boleto.titular, "Ana Pérez")
        XCTAssertEqual(boleto.tipo, "General · Niño")
        XCTAssertEqual(boleto.tipoComprador, "Niño")
        XCTAssertEqual(boleto.funcion, "Concierto")
        XCTAssertEqual(boleto.nota, "Credencial INAPAM vigente")
        XCTAssertEqual(boleto.lugar, "Sección A · Fila 3 · Asiento 12")
        XCTAssertEqual(resultado.segundosVisible, 4, "Con nota para la puerta se queda más tiempo")
    }

    func testEscaneoDeSalidaYReingresoCambianLaPalabra() throws {
        let salida = InterpretePuerta.resultado(deRespuesta: jsonPuerta(#"{"success":true,"action":"EXIT","ticket":{"code":"BT-1"}}"#))
        guard case .pase(let accionSalida, _) = salida else { return XCTFail("EXIT debía pasar: \(salida)") }
        XCTAssertEqual(accionSalida, .salida)
        XCTAssertEqual(accionSalida.titulo, "SALIDA")

        let reingreso = InterpretePuerta.resultado(deRespuesta: jsonPuerta(
            #"{"success":true,"action":"REENTRY","ticket":{"code":"BT-2","holderName":null,"section":null,"row":null,"seatNumber":null,"doorNote":null}}"#
        ))
        guard case .pase(let accion, let boleto) = reingreso else { return XCTFail("REENTRY debía pasar: \(reingreso)") }
        XCTAssertEqual(accion, .reingreso)
        XCTAssertEqual(accion.titulo, "REINGRESO")
        XCTAssertNil(boleto.titular)
        XCTAssertNil(boleto.nota)
        XCTAssertEqual(boleto.lugar, "Admisión general")
        XCTAssertEqual(reingreso.segundosVisible, 1.5)
    }

    func testRespuestaSinSuccessVerdaderoNuncaEsPase() {
        let casos: [String] = [
            #"{"success":false}"#,
            #"{"action":"ENTRY","ticket":{"code":"BT-1"}}"#,
            "{}",
            "[]",
            "esto no es json",
            "",
        ]
        for caso in casos {
            let resultado = InterpretePuerta.resultado(deRespuesta: jsonPuerta(caso))
            guard let aviso = comoAviso(resultado) else { continue }
            XCTAssertEqual(aviso.titulo, "NO SE ENTENDIÓ", "Entrada: \(caso)")
        }
    }

    func testAccionYModoDelApi() {
        XCTAssertEqual(AccionPuerta(api: nil), .entrada)
        XCTAssertEqual(AccionPuerta(api: "exit"), .salida)
        XCTAssertEqual(AccionPuerta(api: "REENTRY"), .reingreso)
        XCTAssertEqual(ModoPuerta.entrada.api, "ENTRY")
        XCTAssertEqual(ModoPuerta.salida.api, "EXIT")
        XCTAssertEqual(ModoPuerta.entrada.textoDeAdmision, "Dejar pasar")
        XCTAssertEqual(ModoPuerta.salida.textoDeAdmision, "Registrar salida")
    }

    func testTiempoQueSeQuedaElVeredicto() {
        let boleto = PuertaBoleto(codigo: "BT-1")
        XCTAssertEqual(ResultadoPuerta.pase(.entrada, boleto).segundosVisible, 1.5)
        let conNota = PuertaBoleto(codigo: "BT-1", nota: "Credencial")
        XCTAssertEqual(ResultadoPuerta.pase(.entrada, conNota).segundosVisible, 4)
        let rechazo = RechazoPuerta(titulo: "X", detalle: "Y")
        // Un rechazo NO se cierra solo: se queda hasta que se toca (capataz, ronda 1, hallazgo 14).
        XCTAssertNil(ResultadoPuerta.rechazo(rechazo).segundosVisible)
        let aviso = AvisoPuerta(titulo: "X", detalle: "Y", tipo: .otro)
        // Un aviso tampoco se cierra solo (PU-16): se queda hasta el toque.
        XCTAssertNil(ResultadoPuerta.aviso(aviso).segundosVisible)
    }

    func testTextoParaVozDelPase() {
        let boleto = PuertaBoleto(codigo: "BT-1", seccion: "B", titular: "Luis Soto")
        let texto = ResultadoPuerta.pase(.entrada, boleto).textoParaVoz
        XCTAssertTrue(texto.contains("PASE"))
        XCTAssertTrue(texto.contains("Luis Soto"))
    }

    // MARK: Errores del API, en palabras de la puerta

    func testWrongEventDiceDeQueFuncionEs() {
        let cuerpo = """
        {"statusCode":400,"code":"WRONG_EVENT","message":"El boleto es de otra función: Rock","ticketCode":"BT-1","ticketEventTitle":"Rock"}
        """
        guard let rechazo = comoRechazo(interpretarPuerta(400, cuerpo)) else { return }
        XCTAssertEqual(rechazo.titulo, "OTRA FUNCIÓN")
        XCTAssertEqual(rechazo.detalle, "Es de: Rock")
        XCTAssertEqual(rechazo.codigoBoleto, "BT-1")
        XCTAssertFalse(rechazo.yaEntro)
        XCTAssertFalse(rechazo.reintentable)
    }

    func testWrongGateDicePorDondeDebeEntrar() {
        let cuerpo = """
        {"statusCode":400,"code":"WRONG_GATE","message":"Este boleto entra por la puerta Puerta B","correctGateLabel":"Puerta B","ticketCode":"BT-2"}
        """
        guard let rechazo = comoRechazo(interpretarPuerta(400, cuerpo)) else { return }
        XCTAssertEqual(rechazo.titulo, "PUERTA INCORRECTA")
        XCTAssertEqual(rechazo.detalle, "Pasa por Puerta B")
        XCTAssertEqual(rechazo.codigoBoleto, "BT-2")
    }

    func testNotInsideEnSalida() {
        let cuerpo = """
        {"statusCode":400,"code":"NOT_INSIDE","message":"Este boleto no está dentro del recinto","ticketCode":"BT-3"}
        """
        guard let rechazo = comoRechazo(interpretarPuerta(400, cuerpo)) else { return }
        XCTAssertEqual(rechazo.titulo, "NO ESTÁ ADENTRO")
        XCTAssertEqual(rechazo.codigoBoleto, "BT-3")
    }

    func testBoletoYaEscaneadoDiceCuandoYPorQuien() {
        let primera = Formato.iso(ahoraPuerta.addingTimeInterval(-300))
        let cuerpo = """
        {"statusCode":409,"code":"TICKET_ALREADY_SCANNED","message":"Ticket already scanned","ticketCode":"BT-4",
         "firstScanAt":"\(primera)","firstScanZoneId":null,"firstScanBy":"usr_1"}
        """
        guard let porMi = comoRechazo(interpretarPuerta(409, cuerpo, usuario: "usr_1")) else { return }
        XCTAssertEqual(porMi.titulo, "YA ENTRÓ")
        XCTAssertTrue(porMi.yaEntro)
        XCTAssertEqual(porMi.codigoBoleto, "BT-4")
        XCTAssertTrue(porMi.detalle.contains("hace 5 min"), porMi.detalle)
        XCTAssertTrue(porMi.detalle.contains("por ti"), porMi.detalle)

        guard let porOtro = comoRechazo(interpretarPuerta(409, cuerpo, usuario: "usr_2")) else { return }
        XCTAssertTrue(porOtro.detalle.contains("por otro operador"), porOtro.detalle)

        guard let sinUsuario = comoRechazo(interpretarPuerta(409, cuerpo)) else { return }
        XCTAssertFalse(sinUsuario.detalle.contains("por ti"))
        XCTAssertFalse(sinUsuario.detalle.contains("por otro"))
    }

    func testYaEscaneadoSinFechaNoInventaNada() {
        let cuerpo = #"{"statusCode":409,"code":"TICKET_ALREADY_SCANNED","message":"Ticket already scanned","ticketCode":"BT-5"}"#
        guard let rechazo = comoRechazo(interpretarPuerta(409, cuerpo)) else { return }
        XCTAssertEqual(rechazo.detalle, "Este boleto ya se escaneó.")
        XCTAssertTrue(rechazo.yaEntro)
    }

    func testQrInvalidoOVencido() {
        let cuerpo = #"{"statusCode":400,"message":"Invalid or expired QR","error":"Bad Request"}"#
        guard let rechazo = comoRechazo(interpretarPuerta(400, cuerpo)) else { return }
        XCTAssertEqual(rechazo.titulo, "QR NO VÁLIDO O VENCIDO")
        XCTAssertFalse(rechazo.yaEntro)
    }

    func testBoletoNoEncontrado() {
        let cuerpo = #"{"statusCode":404,"message":"Ticket not found","error":"Not Found"}"#
        guard let rechazo = comoRechazo(interpretarPuerta(404, cuerpo)) else { return }
        XCTAssertEqual(rechazo.titulo, "BOLETO NO ENCONTRADO")
    }

    func testFuncionNoEncontradaEsAvisoNoRechazo() {
        let cuerpo = #"{"statusCode":404,"message":"Función no encontrada","error":"Not Found"}"#
        guard let aviso = comoAviso(interpretarPuerta(404, cuerpo)) else { return }
        XCTAssertEqual(aviso.titulo, "FUNCIÓN NO ENCONTRADA")
        XCTAssertEqual(aviso.tipo, .otro)
    }

    func testQrMalFormadoYBoletoNoValidoParaEntrada() {
        let malo = #"{"statusCode":400,"message":"Malformed QR payload","error":"Bad Request"}"#
        guard let noEsBoleto = comoRechazo(interpretarPuerta(400, malo)) else { return }
        XCTAssertEqual(noEsBoleto.titulo, "NO ES UN BOLETO")

        let cancelado = #"{"statusCode":400,"message":"Ticket not valid for entry","error":"Bad Request"}"#
        guard let noValido = comoRechazo(interpretarPuerta(400, cancelado)) else { return }
        XCTAssertEqual(noValido.titulo, "BOLETO NO VÁLIDO")
    }

    func testNombreQueNoCoincideSePuedeCorregir() {
        let cuerpo = """
        {"statusCode":400,"code":"CONFIRMED_NAME_MISMATCH","message":"El nombre no coincide con el titular del boleto"}
        """
        guard let rechazo = comoRechazo(interpretarPuerta(400, cuerpo)) else { return }
        XCTAssertEqual(rechazo.titulo, "NO COINCIDE")
        XCTAssertTrue(rechazo.reintentable)
    }

    func testMensajeDesconocidoEnInglesNoSeEnseñaTalCual() {
        let ingles = #"{"statusCode":400,"message":"Something odd happened","error":"Bad Request"}"#
        guard let rechazo = comoRechazo(interpretarPuerta(400, ingles)) else { return }
        XCTAssertEqual(rechazo.titulo, "NO VÁLIDO")
        XCTAssertEqual(rechazo.detalle, "No se pudo validar este boleto.")

        let espanol = #"{"statusCode":400,"message":"El boleto está cancelado","error":"Bad Request"}"#
        guard let conTexto = comoRechazo(interpretarPuerta(400, espanol)) else { return }
        XCTAssertEqual(conTexto.detalle, "El boleto está cancelado")
    }

    func testMensajeComoListaDeValidaciones() {
        let cuerpo = CuerpoErrorPuerta(Data(#"{"message":["primero","segundo"],"code":"X"}"#.utf8))
        XCTAssertEqual(cuerpo.mensaje, "primero")
        XCTAssertEqual(cuerpo.codigo, "X")
        XCTAssertNil(CuerpoErrorPuerta(nil).mensaje)
        XCTAssertNil(CuerpoErrorPuerta(Data("no es json".utf8)).codigo)
    }

    func testFallasQueNoSonDelBoletoNuncaSonPase() {
        let vencida = interpretarPuerta(401, #"{"statusCode":401,"message":"Unauthorized"}"#)
        XCTAssertEqual(comoAviso(vencida)?.tipo, .sesionVencida)

        let sinPermiso = interpretarPuerta(403, #"{"statusCode":403,"message":"Forbidden resource"}"#)
        XCTAssertEqual(comoAviso(sinPermiso)?.tipo, .sinPermiso)

        let sinSenal = InterpretePuerta.resultado(deError: ApiError.sinConexion, ahora: ahoraPuerta, usuarioId: nil)
        guard let aviso = comoAviso(sinSenal) else { return }
        XCTAssertEqual(aviso.tipo, .sinSenal)
        XCTAssertTrue(aviso.detalle.contains("Sin señal: no se pudo validar"), aviso.detalle)
        XCTAssertTrue(aviso.detalle.contains("no se marcó"), aviso.detalle)

        let saturado = InterpretePuerta.resultado(deError: ApiError.saturado, ahora: ahoraPuerta, usuarioId: nil)
        guard let ocupado = comoAviso(saturado) else { return }
        XCTAssertTrue(ocupado.detalle.contains("El boleto no se marcó."), ocupado.detalle)

        let raro = InterpretePuerta.resultado(deError: NSError(domain: "x", code: 1), ahora: ahoraPuerta, usuarioId: nil)
        XCTAssertEqual(comoAviso(raro)?.tipo, .otro)
    }

    // MARK: Textos de tiempo

    func testHaceCuanto() {
        func hace(_ segundos: Double) -> String {
            InterpretePuerta.haceCuanto(desde: ahoraPuerta.addingTimeInterval(-segundos), hasta: ahoraPuerta)
        }
        XCTAssertEqual(hace(10), "hace unos segundos")
        XCTAssertEqual(hace(44), "hace unos segundos")
        XCTAssertEqual(hace(45), "hace 1 min")
        XCTAssertEqual(hace(90), "hace 2 min")
        XCTAssertEqual(hace(300), "hace 5 min")
        XCTAssertEqual(hace(90 * 60), "hace 2 h")
        XCTAssertEqual(hace(36 * 3600), "hace 2 días")
        XCTAssertEqual(hace(-30), "hace unos segundos", "Un reloj adelantado no da tiempos negativos")
    }

    func testParecenEspanol() {
        XCTAssertTrue(InterpretePuerta.parecenEspanol("El boleto está cancelado"))
        XCTAssertFalse(InterpretePuerta.parecenEspanol("Something odd happened"))
        XCTAssertFalse(InterpretePuerta.parecenEspanol(nil))
        XCTAssertFalse(InterpretePuerta.parecenEspanol(""))
    }

    // MARK: GET access/events/:id/live

    func testEnVivoDecodificaTodoLoQueManda() throws {
        let json = """
        {"eventId":"evt_1","admitted":120,"expected":500,"remaining":380,"insideNow":100,"exited":20,
         "lastTenMinutes":35,"perMinute":[0,1,2,3,4,5,6,7,8,9],
         "byGate":[{"zoneId":"z1","name":"Puerta A","admitted":70,"exited":10,"inside":60},
                   {"zoneId":null,"name":"Sin puerta asignada","admitted":50,"exited":10,"inside":40}],
         "at":"2026-12-12T03:00:00.000Z"}
        """
        let vivo = try leerPuerta(PuertaEnVivo.self, json)
        XCTAssertEqual(vivo.entraron, 120)
        XCTAssertEqual(vivo.esperados, 500)
        XCTAssertEqual(vivo.faltan, 380)
        XCTAssertEqual(vivo.dentro, 100)
        XCTAssertEqual(vivo.salieron, 20)
        XCTAssertEqual(vivo.ultimosDiezMin, 35)
        XCTAssertEqual(vivo.porMinuto.count, 10)
        XCTAssertEqual(vivo.puntos.count, 10)
        XCTAssertEqual(vivo.puntos[9].cantidad, 9)
        XCTAssertEqual(vivo.porPuerta.count, 2)
        XCTAssertEqual(vivo.porPuerta[0].id, "z1")
        XCTAssertEqual(vivo.porPuerta[0].nombre, "Puerta A")
        XCTAssertEqual(vivo.porPuerta[0].entraron, 70)
        XCTAssertEqual(vivo.porPuerta[1].id, "sin-puerta-Sin puerta asignada")
        XCTAssertEqual(vivo.avance, 0.24, accuracy: 0.0001)
        XCTAssertNotNil(vivo.actualizado)
    }

    func testEnVivoToleraCamposFaltantesYValoresRaros() throws {
        let vacio = try leerPuerta(PuertaEnVivo.self, "{}")
        XCTAssertEqual(vacio.entraron, 0)
        XCTAssertEqual(vacio.faltan, 0)
        XCTAssertTrue(vacio.porMinuto.isEmpty)
        XCTAssertTrue(vacio.porPuerta.isEmpty)
        XCTAssertEqual(vacio.avance, 0, "Sin esperados no se divide entre cero")

        let sinRemaining = try leerPuerta(PuertaEnVivo.self, #"{"admitted":3,"expected":10}"#)
        XCTAssertEqual(sinRemaining.faltan, 7)

        let rebasado = try leerPuerta(PuertaEnVivo.self, #"{"admitted":600,"expected":500,"perMinute":[-1,2,"x"]}"#)
        XCTAssertEqual(rebasado.avance, 1)
        XCTAssertEqual(rebasado.puntos.map { $0.cantidad }, [0, 2])
    }

    // MARK: GET access/events/:id/lookup

    func testBusquedaSaltaBoletosSinIdYTolerasNulos() throws {
        let json = """
        {"tickets":[
          {"id":"t1","code":"BT-AAA","buyerName":"Ana Pérez","buyerEmail":"ana@example.com","section":"A","row":"3",
           "seatNumber":12,"status":"SOLD","holderName":"Ana Pérez","ticketType":"General","doorNote":null},
          {"code":"BT-SINID","buyerName":"Nadie","status":"SOLD"},
          {"id":"t3","code":"BT-CCC","buyerName":null,"buyerEmail":null,"section":null,"row":null,"seatNumber":null,
           "status":"USED","holderName":null,"ticketType":null,"doorNote":"Credencial"}
        ]}
        """
        let respuesta = try leerPuerta(PuertaBusqueda.self, json)
        XCTAssertEqual(respuesta.boletos.map { $0.id }, ["t1", "t3"])

        let ana = respuesta.boletos[0]
        XCTAssertEqual(ana.titular, "Ana Pérez")
        XCTAssertEqual(ana.correo, "ana@example.com")
        XCTAssertEqual(ana.lugar, "Sección A · Fila 3 · Asiento 12")
        XCTAssertEqual(ana.estadoLegible, "Sin usar")
        XCTAssertTrue(ana.puedeConfirmar)
        XCTAssertNil(ana.nota)

        let sinNombre = respuesta.boletos[1]
        XCTAssertNil(sinNombre.titular)
        XCTAssertFalse(sinNombre.puedeConfirmar, "Sin nombre el servidor nunca lo deja pasar a mano")
        XCTAssertEqual(sinNombre.lugar, "Admisión general")
        XCTAssertEqual(sinNombre.estadoLegible, "Ya entró")
        XCTAssertEqual(sinNombre.nota, "Credencial")
    }

    func testBusquedaVaciaOSinLlave() throws {
        XCTAssertTrue(try leerPuerta(PuertaBusqueda.self, #"{"tickets":[]}"#).boletos.isEmpty)
        XCTAssertTrue(try leerPuerta(PuertaBusqueda.self, "{}").boletos.isEmpty)
    }

    func testEstadosLegiblesDelBoleto() throws {
        func estado(_ codigo: String) throws -> String {
            try leerPuerta(PuertaBoletoBuscado.self, #"{"id":"t","status":"\#(codigo)"}"#).estadoLegible
        }
        XCTAssertEqual(try estado("SOLD"), "Sin usar")
        XCTAssertEqual(try estado("USED"), "Ya entró")
        XCTAssertEqual(try estado("RESOLD"), "Revendido")
        XCTAssertEqual(try estado("CANCELLED"), "Revisar")
    }

    // MARK: GET taquilla/events (funciones)

    func testFuncionesSaltanLasQueNoTienenId() throws {
        let json = """
        [
          {"id":"evt_1","title":"Concierto","slug":"c","category":"MUSIC","startsAt":"2026-12-12T03:00:00.000Z",
           "venue":{"name":"Arena Norte","city":"Puebla"},"offers":[{"id":"o1"}],"buyerTypes":[]},
          {"title":"Sin id"},
          {"id":"evt_2","title":"Otro","startsAt":null,"venue":null}
        ]
        """
        let lista = try leerPuerta(ListaFuncionesPuerta.self, json).funciones
        XCTAssertEqual(lista.map { $0.id }, ["evt_1", "evt_2"])
        XCTAssertEqual(lista[0].titulo, "Concierto")
        XCTAssertEqual(lista[0].recinto, "Arena Norte")
        XCTAssertTrue(lista[0].detalle.hasSuffix("Arena Norte"), lista[0].detalle)
        XCTAssertNil(lista[1].inicio)
        XCTAssertNil(lista[1].recinto)
        XCTAssertEqual(lista[1].detalle, "")
    }

    func testFuncionesParaHoyDescartaLasQueEmpezaronHaceMasDe12Horas() {
        func funcion(_ id: String, _ desplazamiento: TimeInterval) -> PuertaFuncion {
            PuertaFuncion(id: id, titulo: id, inicio: Formato.iso(ahoraPuerta.addingTimeInterval(desplazamiento)))
        }
        let vieja = funcion("vieja", -13 * 3600)
        let reciente = funcion("reciente", -2 * 3600)
        let proxima = funcion("proxima", 3600)

        let hoy = PuertaFuncion.paraHoy([proxima, vieja, reciente], ahora: ahoraPuerta)
        XCTAssertEqual(hoy.map { $0.id }, ["reciente", "proxima"])

        let soloViejas = PuertaFuncion.paraHoy([funcion("a", -20 * 3600), funcion("b", -30 * 3600)], ahora: ahoraPuerta)
        XCTAssertEqual(soloViejas.map { $0.id }, ["b", "a"], "Si todas son viejas se enseñan todas, de la más vieja a la más nueva")
    }

    // MARK: Anti-rebote

    func testElMismoCodigoSeIgnoraTresSegundos() {
        var antirrebote = AntirrebotePuerta()
        XCTAssertTrue(antirrebote.permite("BT-A", ahora: 100))
        XCTAssertFalse(antirrebote.permite("BT-A", ahora: 100.2))
        XCTAssertFalse(antirrebote.permite("BT-A", ahora: 102.9))
        XCTAssertTrue(antirrebote.permite("BT-A", ahora: 103), "A los 3 s exactos ya se puede volver a leer")
    }

    func testUnCodigoDistintoNoSeIgnora() {
        var antirrebote = AntirrebotePuerta()
        XCTAssertTrue(antirrebote.permite("BT-A", ahora: 50))
        XCTAssertTrue(antirrebote.permite("BT-B", ahora: 50.1), "Otro boleto pasa de inmediato")
        XCTAssertTrue(antirrebote.permite("BT-A", ahora: 50.2), "Volver al primero tampoco se ignora: el último fue otro")
        XCTAssertFalse(antirrebote.permite("BT-A", ahora: 50.4))
    }

    func testOlvidarPermiteLeerDeNuevoAlInstante() {
        var antirrebote = AntirrebotePuerta()
        XCTAssertTrue(antirrebote.permite("BT-A", ahora: 10))
        antirrebote.olvidar()
        XCTAssertTrue(antirrebote.permite("BT-A", ahora: 10.1))
    }

    func testElQrRotativoDelMismoBoletoCuentaComoElMismoCodigo() {
        let primero = #"{"v":2,"t":"tkt_1","e":"evt_1","s":"v2.AAAA"}"#
        let rotado = #"{"v":2,"t":"tkt_1","e":"evt_1","s":"v2.BBBB"}"#
        let otroBoleto = #"{"v":2,"t":"tkt_2","e":"evt_1","s":"v2.CCCC"}"#
        XCTAssertEqual(AntirrebotePuerta.clave(de: primero), AntirrebotePuerta.clave(de: rotado))
        XCTAssertNotEqual(AntirrebotePuerta.clave(de: primero), AntirrebotePuerta.clave(de: otroBoleto))

        var antirrebote = AntirrebotePuerta()
        XCTAssertTrue(antirrebote.permite(primero, ahora: 1))
        XCTAssertFalse(antirrebote.permite(rotado, ahora: 2))
        XCTAssertTrue(antirrebote.permite(otroBoleto, ahora: 2.1))
    }

    func testLaClaveIgnoraEspaciosYSaltosDeLinea() {
        XCTAssertEqual(AntirrebotePuerta.clave(de: "  BT-A\n"), "BT-A")
    }

    // MARK: Cuerpos y rutas

    func testCuerpoDelEscaneoUsaSiempreElQrFirmado() throws {
        let qr = #"{"v":2,"t":"tkt_1","e":"evt_1","s":"v2.AAAA"}"#
        let cuerpo = CuerpoPuerta.escaneo(qr: "  \(qr)\n", eventId: "evt_1", modo: .salida)
        XCTAssertEqual(cuerpo["qrPayload"] as? String, qr)
        XCTAssertEqual(cuerpo["eventId"] as? String, "evt_1")
        XCTAssertEqual(cuerpo["mode"] as? String, "EXIT")
        XCTAssertEqual(cuerpo["channel"] as? String, "MOBILE")
        XCTAssertNil(cuerpo["ticketCode"], "El código escrito no lleva firma: la cámara nunca lo manda")
        XCTAssertTrue(JSONSerialization.isValidJSONObject(cuerpo))

        let datos = try JSONSerialization.data(withJSONObject: cuerpo)
        let ida = try XCTUnwrap(JSONSerialization.jsonObject(with: datos) as? [String: Any])
        XCTAssertEqual(ida["qrPayload"] as? String, qr)
        XCTAssertEqual(ida["mode"] as? String, "EXIT")

        let entrada = CuerpoPuerta.escaneo(qr: qr, eventId: "evt_1", modo: .entrada)
        XCTAssertEqual(entrada["mode"] as? String, "ENTRY")
    }

    func testCuerpoDeLaAdmisionManual() throws {
        let cuerpo = CuerpoPuerta.admisionManual(ticketId: "t1", nombreConfirmado: "  Ana Pérez ", modo: .entrada)
        XCTAssertEqual(cuerpo["ticketId"] as? String, "t1")
        XCTAssertEqual(cuerpo["confirmedName"] as? String, "Ana Pérez")
        XCTAssertEqual(cuerpo["mode"] as? String, "ENTRY")
        XCTAssertEqual(cuerpo["channel"] as? String, "MOBILE")
        XCTAssertTrue(JSONSerialization.isValidJSONObject(cuerpo))

        let salida = CuerpoPuerta.admisionManual(ticketId: "t1", nombreConfirmado: "Ana", modo: .salida)
        XCTAssertEqual(salida["mode"] as? String, "EXIT")
    }

    func testRutasDelApi() {
        XCTAssertEqual(CuerpoPuerta.rutaFunciones, "taquilla/events")
        XCTAssertEqual(CuerpoPuerta.rutaEscaneo, "access/scan")
        XCTAssertEqual(CuerpoPuerta.rutaEnVivo("evt_1"), "access/events/evt_1/live")
        XCTAssertEqual(CuerpoPuerta.rutaBusqueda("evt_1"), "access/events/evt_1/lookup")
        XCTAssertEqual(CuerpoPuerta.rutaAdmisionManual("evt_1"), "access/events/evt_1/manual-admit")
    }

    func testElIdDeLaRutaSeCodifica() {
        XCTAssertEqual(CuerpoPuerta.rutaEnVivo("a/b c?x"), "access/events/a%2Fb%20c%3Fx/live")
        XCTAssertEqual(CuerpoPuerta.segmento("cm-1_2.3~4"), "cm-1_2.3~4")
    }

    // MARK: Preferencias del equipo

    func testLaFuncionYElModoSeRecuerdanPorCuenta() throws {
        let nombre = "puerta.pruebas.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: nombre))
        defer { defaults.removePersistentDomain(forName: nombre) }

        let ana = PuertaLocal(usuarioId: "usr_ana", defaults: defaults)
        XCTAssertNil(ana.eventoElegido)
        XCTAssertEqual(ana.modo, .entrada)

        ana.guardarEvento("evt_1")
        ana.guardarModo(.salida)
        XCTAssertEqual(ana.eventoElegido, "evt_1")
        XCTAssertEqual(ana.modo, .salida)

        let luis = PuertaLocal(usuarioId: "usr_luis", defaults: defaults)
        XCTAssertNil(luis.eventoElegido, "Otra cuenta en el mismo teléfono no hereda la función")
        XCTAssertEqual(luis.modo, .entrada)

        ana.guardarEvento(nil)
        XCTAssertNil(ana.eventoElegido)
    }

    // MARK: Modelo

    @MainActor
    func testElModeloSinArrancarNoConsumeLecturas() {
        let modelo = PuertaModelo()
        XCTAssertFalse(modelo.leido("BT-A"), "Sin sesión ni función no se manda nada; el lector lo reintenta")
        XCTAssertFalse(modelo.validando)
        XCTAssertNil(modelo.veredicto)
    }
}
