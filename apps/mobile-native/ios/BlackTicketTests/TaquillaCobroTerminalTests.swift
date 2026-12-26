import XCTest

@testable import BlackTicket

// Cobro con terminal en dos pasos: lo que se guarda, lo que se bloquea sin red y lo que se le manda al servidor.

private func cobroDePrueba(
    _ id: String, metodo: TaquillaMetodoPago = .tarjeta, paso: PasoDeCobro = .enTerminal, referencia: String? = nil
) -> CobroEnTerminal {
    var c = CobroEnTerminal(
        clientSaleId: id, organizacionId: "org1", terminalId: "t1", sessionId: "s1",
        cuerpo: #"{"terminalId":"t1","sessionId":"s1","checkoutData":{"clientSaleId":"\#(id)","holdIds":["h1","h2"]}}"#,
        metodo: metodo, total: 500, tarjeta: metodo == .mixto ? 300 : 500, efectivo: metodo == .mixto ? 200 : 0, moneda: "MXN",
        resumen: ResumenDeCobro(
            funcion: "Gala", lugares: "General · 2 boletos", zona: "General", asientos: [], boletos: 2, subtotal: 500,
            cargos: 0, impuestos: 0, descuento: 0
        ),
        creada: "2026-12-26T01:00:00.000Z"
    )
    c.paso = paso
    c.referencia = referencia
    return c
}

final class TaquillaCobroTerminalTests: XCTestCase {

    private func defaultsNuevos(_ nombre: String) -> UserDefaults {
        let suite = "TaquillaCobroTerminal.\(nombre)"
        let defaults = UserDefaults(suiteName: suite) ?? UserDefaults.standard
        defaults.removePersistentDomain(forName: suite)
        return defaults
    }

    func testElCobroGuardadoSigueAhiAlVolverAAbrir() {
        let defaults = defaultsNuevos("volver")
        let antes = CobrosEnTerminal(almacen: AlmacenDeCobrosEnDefaults(defaults), organizacionId: "org1")
        XCTAssertTrue(antes.guardar(cobroDePrueba("c1", paso: .cobrada, referencia: "482913")))
        let despues = CobrosEnTerminal(almacen: AlmacenDeCobrosEnDefaults(defaults), organizacionId: "org1")
        XCTAssertEqual(despues.abierto()?.clientSaleId, "c1")
        XCTAssertEqual(despues.abierto()?.paso, .cobrada)
        XCTAssertEqual(despues.abierto()?.referencia, "482913")
        XCTAssertNil(CobrosEnTerminal(almacen: AlmacenDeCobrosEnDefaults(defaults), organizacionId: "org2").abierto())
    }

    func testElArchivoSeEscribeYSeVuelveALeer() {
        let nombre = "prueba-terminal-\(UUID().uuidString).json"
        let datos = Data("[1]".utf8)
        XCTAssertTrue(AlmacenDeCobrosEnArchivo(nombre: nombre).escribir(datos))
        XCTAssertEqual(AlmacenDeCobrosEnArchivo(nombre: nombre).leer(), datos)
    }

    func testSinRedNoSeCobraConTerminalYElEfectivoSigueIgual() {
        XCTAssertTrue(CobroConTerminal.tarjetaYMixtoBloqueadosSinRed)
        XCTAssertTrue(CobroConTerminal.sinRed(metodo: .tarjeta, cortesia: false, sinConexion: true))
        XCTAssertTrue(CobroConTerminal.sinRed(metodo: .mixto, cortesia: false, sinConexion: true))
        XCTAssertFalse(CobroConTerminal.sinRed(metodo: .efectivo, cortesia: false, sinConexion: true))
        XCTAssertFalse(CobroConTerminal.sinRed(metodo: .tarjeta, cortesia: false, sinConexion: false))
    }

    func testLaParteDeTarjetaSaleDeLasPartesDelServidor() {
        XCTAssertEqual(CobroConTerminal.parteDeTarjeta(metodo: .mixto, total: 500, cashDue: 200, efectivoTecleado: 100), 300)
        // Sin las partes del API no hay cifra para la terminal, salvo que lo tecleado ya cubra el total.
        XCTAssertNil(CobroConTerminal.parteDeTarjeta(metodo: .mixto, total: 500, cashDue: nil, efectivoTecleado: 100))
        XCTAssertEqual(CobroConTerminal.parteDeTarjeta(metodo: .mixto, total: 500, cashDue: nil, efectivoTecleado: 500), 0)
        XCTAssertEqual(CobroConTerminal.parteDeTarjeta(metodo: .tarjeta, total: 500, cashDue: nil, efectivoTecleado: nil), 500)
    }

    func testSiLosLugaresCambianDespuesDelEnsayoNoSeAbreLaTerminal() {
        XCTAssertTrue(CobroConTerminal.puedeAbrirTerminal(
            sinConexion: false, lugares: ["a", "b"], boletos: 2, claveEnsayada: "a,b", claveActual: "a,b",
            confirmado: Date(), tarjeta: 500
        ))
        XCTAssertFalse(CobroConTerminal.puedeAbrirTerminal(
            sinConexion: false, lugares: ["b", "c"], boletos: 2, claveEnsayada: "a,b", claveActual: "b,c",
            confirmado: Date(), tarjeta: 500
        ))
        XCTAssertFalse(CobroConTerminal.puedeAbrirTerminal(
            sinConexion: false, lugares: ["a"], boletos: 2, claveEnsayada: "a", claveActual: "a",
            confirmado: Date(), tarjeta: 500
        ))
    }

    func testAnotarLlevaLaReferenciaOElMotivoYLosApartados() {
        let con = CobroConTerminal.cuerpoAnotar(cobroDePrueba("c1", referencia: "482913"))
        XCTAssertEqual(con["terminalId"] as? String, "t1")
        XCTAssertEqual(con["sessionId"] as? String, "s1")
        XCTAssertEqual(con["monto"] as? Double, 500)
        XCTAssertEqual(con["forma"] as? String, "CARD")
        XCTAssertEqual(con["referencia"] as? String, "482913")
        XCTAssertEqual(con["holdIds"] as? [String], ["h1", "h2"])

        var sinReferencia = cobroDePrueba("c2", metodo: .mixto)
        sinReferencia.motivo = "La terminal no imprimió"
        let sin = CobroConTerminal.cuerpoAnotar(sinReferencia)
        XCTAssertEqual(sin["forma"] as? String, "MIXED")
        XCTAssertNil(sin["referencia"])
        XCTAssertEqual(sin["sinReferenciaMotivo"] as? String, "La terminal no imprimió")
    }

    func testDevolverPidePinEnMixtoOSinReferencia() {
        let tarjeta = TaquillaDevolucion.sinBoleto(
            monto: 500, metodo: .tarjeta, tarjeta: 500, moneda: "MXN", referencia: "482913",
            clientSaleId: "c1", terminalId: "t1", sessionId: "s1", ahora: "2026-12-26T01:00:00.000Z"
        )
        XCTAssertFalse(CobroConTerminal.pidePinAlDevolver(tarjeta, referencia: "991"))
        XCTAssertTrue(CobroConTerminal.pidePinAlDevolver(tarjeta, referencia: "  "))
        XCTAssertTrue(tarjeta.puedeMarcarDevuelta(referencia: "991", motivo: "", pin: "", pidePin: false))
        XCTAssertFalse(tarjeta.puedeMarcarDevuelta(referencia: "", motivo: "sin papel", pin: "", pidePin: true))
        XCTAssertTrue(tarjeta.puedeMarcarDevuelta(referencia: "", motivo: "sin papel", pin: "1234", pidePin: true))
        // Sin PIN: a la tarjeta, referencia o motivo; en efectivo del cajón, el motivo.
        XCTAssertFalse(tarjeta.puedeMarcarDevuelta(referencia: "", motivo: "", pin: "", pidePin: false))
        XCTAssertFalse(
            tarjeta.puedeMarcarDevuelta(referencia: "991", motivo: "", pin: "", pidePin: false, delCajon: true)
        )
        XCTAssertTrue(
            tarjeta.puedeMarcarDevuelta(referencia: "", motivo: "sin papel", pin: "", pidePin: false, delCajon: true)
        )

        let mixta = TaquillaDevolucion.sinBoleto(
            monto: 500, metodo: .mixto, tarjeta: 300, moneda: "MXN", referencia: nil,
            clientSaleId: "c2", terminalId: "t1", sessionId: "s1", ahora: "2026-12-26T01:00:00.000Z"
        )
        XCTAssertTrue(CobroConTerminal.pidePinAlDevolver(mixta, referencia: "991"))
        // Dos devoluciones, cada una con su llave: el efectivo sale del cajón; la tarjeta, como diga el cajero.
        var lista = mixta
        lista.devolucionId = "llave-t"
        lista.devolucionIdEfectivo = "llave-e"
        lista.delCajon = false
        let cuerpos = CobroConTerminal.cuerposDevolver(lista, terminalId: "t9", referencia: "991", motivo: "sin lugar", pin: "1234")
        XCTAssertEqual(cuerpos.count, 2)
        XCTAssertEqual(cuerpos.first?["devolucionId"] as? String, "llave-e")
        XCTAssertEqual(cuerpos.first?["monto"] as? Double, 200)
        XCTAssertEqual(cuerpos.first?["delCajon"] as? Bool, true)
        XCTAssertNil(cuerpos.first?["referencia"])
        XCTAssertEqual(cuerpos.last?["devolucionId"] as? String, "llave-t")
        XCTAssertEqual(cuerpos.last?["monto"] as? Double, 300)
        XCTAssertEqual(cuerpos.last?["delCajon"] as? Bool, false)
        XCTAssertEqual(cuerpos.last?["referencia"] as? String, "991")
        for cuerpo in cuerpos {
            // La caja que devuelve, no la que cobró.
            XCTAssertEqual(cuerpo["terminalId"] as? String, "t9")
            XCTAssertEqual(cuerpo["forma"] as? String, "MIXED")
            XCTAssertEqual(cuerpo["sessionId"] as? String, "s1")
            XCTAssertEqual(cuerpo["motivo"] as? String, "sin lugar")
            XCTAssertEqual(cuerpo["managerPin"] as? String, "1234")
        }
        XCTAssertEqual(CobroConTerminal.cuerpoAnotar(cobroDePrueba("c3", metodo: .mixto))["efectivo"] as? Double, 200)
    }

    func testOtraOrganizacionNoVeNiBorraLaDevolucion() {
        let almacen = TaquillaDevolucionesAlmacen(defaults: defaultsNuevos("organizaciones"))
        let caso = TaquillaDevolucion.sinBoleto(
            monto: 500, metodo: .tarjeta, tarjeta: 500, moneda: "MXN", referencia: "482913",
            clientSaleId: "c1", terminalId: "t1", sessionId: "s1", ahora: "2026-12-26T01:00:00.000Z"
        )
        almacen.guardar([caso], usuarioId: "u1", organizacionId: "org1")
        XCTAssertTrue(almacen.lista(usuarioId: "u1", organizacionId: "org2").isEmpty)
        almacen.guardar([], usuarioId: "u1", organizacionId: "org2")
        let propia = almacen.lista(usuarioId: "u1", organizacionId: "org1")
        XCTAssertEqual(propia.map { $0.id }, ["c1"])
        XCTAssertEqual(propia.first?.organizacionId, "org1")
    }

    func testElRepartoEscritoDaUnaDevolucionPorParte() throws {
        var caso = TaquillaDevolucion.sinBoleto(
            monto: 500, metodo: .tarjeta, tarjeta: 500, moneda: "MXN", referencia: nil,
            clientSaleId: "v1", terminalId: "t1", sessionId: "s1", ahora: "2026-12-26T01:00:00.000Z"
        )
        caso.mixtoSinReparto = true
        XCTAssertTrue(caso.seReparteAMano)
        XCTAssertFalse(CobroConTerminal.repartoCuadra(200, 200, total: 500))
        XCTAssertFalse(CobroConTerminal.repartoCuadra(500, CobroConTerminal.parteTecleada(""), total: 500))
        XCTAssertTrue(CobroConTerminal.repartoCuadra(200, 300, total: 500))

        let dos = try XCTUnwrap(TaquillaDevoluciones.prepararEnvio(
            id: "v1", en: [caso], delCajon: nil, montoTecleado: nil, reparto: (efectivo: 200, tarjeta: 300)
        ).first)
        let cuerpos = CobroConTerminal.cuerposDevolver(dos, terminalId: "t1", referencia: "991", motivo: "se revisó", pin: "1234")
        XCTAssertEqual(cuerpos.compactMap { $0["monto"] as? Double }, [200, 300])
        XCTAssertEqual(cuerpos.compactMap { $0["delCajon"] as? Bool }, [true, false])
        XCTAssertEqual(cuerpos.compactMap { $0["forma"] as? String }, ["MIXED", "MIXED"])

        // Lo que se cobró de cada forma viaja tal cual; una parte en cero no es mixta.
        XCTAssertEqual(cuerpos.compactMap { $0["cobroEfectivo"] as? Double }, [200, 200])
        XCTAssertEqual(cuerpos.compactMap { $0["cobroTarjeta"] as? Double }, [300, 300])
        XCTAssertNil(CobroConTerminal.parteTecleada("0"))
    }

    func testLaComaDecimalNoSeLeeComoMiles() {
        XCTAssertEqual(CobroConTerminal.montoTecleado("1500,50"), 1500.5)
        XCTAssertEqual(CobroConTerminal.montoTecleado("1,500"), 1500)
        XCTAssertEqual(CobroConTerminal.montoTecleado("1.500,5"), 1500.5)
    }

    func testElRepartoDelApiSeTomaTalCualYConLlavesNuevas() throws {
        let json = #"{"ventas":[{"clientSaleId":"a","estado":"POR_DEVOLVER","porDevolver":300,"repartoConocido":true,"reparto":{"porDevolverEfectivo":100,"porDevolverTarjeta":200},"porRegistrar":50}]}"#
        let v = try XCTUnwrap(try JSONDecoder().decode(VentasDeCaja.self, from: Data(json.utf8)).ventas.first)
        XCTAssertEqual(v.repartoConocido, true)
        XCTAssertEqual(v.porDevolverEfectivo, 100)
        XCTAssertEqual(v.porDevolverTarjeta, 200)
        XCTAssertEqual(v.porRegistrar, 50)
        var caso = TaquillaDevolucion.sinBoleto(
            monto: 500, metodo: .tarjeta, tarjeta: 500, moneda: "MXN", referencia: nil,
            clientSaleId: "a", terminalId: "t1", sessionId: "s1", ahora: "2026-12-26T01:00:00.000Z"
        )
        caso.devolucionId = "llave"
        let repartida = caso.conReparto(300, enEfectivo: 100, conTarjeta: 200)
        XCTAssertNil(repartida.devolucionId)
        XCTAssertEqual(repartida.efectivo, 100)
        XCTAssertEqual(repartida.tarjeta, 200)
    }

    func testLoAnotadoSinConexionSubeSinPinYDiceEnQueTurno() {
        var caso = TaquillaDevolucion.sinBoleto(
            monto: 500, metodo: .tarjeta, tarjeta: 500, moneda: "MXN", referencia: "482913",
            clientSaleId: "c1", terminalId: "t1", sessionId: "s1", ahora: "2026-12-26T01:00:00.000Z"
        )
        caso.devueltaEnTurno = "s2"
        let cuerpo = CobroConTerminal.cuerposDevolver(
            caso, terminalId: "t1", referencia: "991", motivo: "", pin: "", sinConexion: true
        ).first
        XCTAssertEqual(cuerpo?["anotadaSinRed"] as? Bool, true)
        XCTAssertEqual(cuerpo?["devueltaEnTurno"] as? String, "s2")
        XCTAssertNil(cuerpo?["managerPin"])
        XCTAssertEqual(cuerpo?["moneda"] as? String, "MXN")
        // Con señal no se dice que se anotó sin conexión.
        let enLinea = CobroConTerminal.cuerposDevolver(
            caso, terminalId: "t1", referencia: "991", motivo: "se revisó", pin: "1234"
        ).first
        XCTAssertNil(enLinea?["anotadaSinRed"])
    }

    func testUnaVentaNoTieneDosDevolucionesAbiertas() {
        let caso = TaquillaDevolucion.sinBoleto(
            monto: 500, metodo: .tarjeta, tarjeta: 500, moneda: "MXN", referencia: nil,
            clientSaleId: "v1", terminalId: "t1", sessionId: "s1", ahora: "2026-12-26T01:00:00.000Z"
        )
        var conFolio = caso
        conFolio.id = "BT-9"
        XCTAssertEqual(TaquillaDevoluciones.agregar(conFolio, a: [caso]).count, 1)
        var devuelto = caso
        devuelto.devuelto = "2026-12-26T01:05:00.000Z"
        XCTAssertEqual(TaquillaDevoluciones.agregar(conFolio, a: [devuelto]).count, 2)
    }

    func testLaLlaveSeGuardaYNoCambiaEnElReintento() throws {
        let caso = TaquillaDevolucion.sinBoleto(
            monto: 500, metodo: .tarjeta, tarjeta: 500, moneda: "MXN", referencia: "482913",
            clientSaleId: "c1", terminalId: "t1", sessionId: "s1", ahora: "2026-12-26T01:00:00.000Z"
        )
        let primera = TaquillaDevoluciones.prepararEnvio(id: "c1", en: [caso], delCajon: false, montoTecleado: nil)
        let otra = TaquillaDevoluciones.prepararEnvio(id: "c1", en: primera, delCajon: false, montoTecleado: nil)
        let guardada = try XCTUnwrap(otra.first)
        XCTAssertEqual(primera.first?.devolucionId, guardada.devolucionId)
        XCTAssertEqual(guardada.enviada, true)
        let resto = guardada.resto(200, ahora: "2026-12-26T02:00:00.000Z")
        XCTAssertEqual(resto.monto, 200)
        XCTAssertNil(resto.devolucionId)
        XCTAssertNotEqual(resto.id, guardada.id)
        // Sigue decodificando lo que guardó la versión anterior.
        let viejo = #"[{"id":"a","monto":1,"efectivo":1,"tarjeta":0,"moneda":"MXN","origen":"servidor","creada":"x"}]"#
        XCTAssertEqual(try JSONDecoder().decode([TaquillaDevolucion].self, from: Data(viejo.utf8)).count, 1)
    }

    func testLoQueFaltaPorDevolverSeLeeDelServidor() throws {
        let json = #"{"ventas":[{"clientSaleId":"a","estado":"POR_DEVOLVER","monto":500,"porDevolver":200},{"clientSaleId":"b","estado":"POR_DEVOLVER","monto":500,"porDevolver":null}]}"#
        let ventas = try JSONDecoder().decode(VentasDeCaja.self, from: Data(json.utf8)).ventas
        XCTAssertEqual(ventas.first?.porDevolver, 200)
        XCTAssertEqual(ventas.first?.porConfirmar, false)
        XCTAssertNil(ventas.last?.porDevolver)
        XCTAssertEqual(ventas.last?.porConfirmar, true)
        let r = RespuestaDevolucion.leer(Data(#"{"montoDelCajon":150,"porDevolver":null}"#.utf8))
        XCTAssertEqual(r.montoDelCajon, 150)
        XCTAssertNil(r.porDevolver)
        XCTAssertEqual(CobroConTerminal.montoTecleado("1,500.50"), 1500.5)
        XCTAssertNil(CobroConTerminal.montoTecleado("cero"))
    }

    func testLasVentasDelServidorSeLeenYLaFilaRaraSeSalta() throws {
        let json = #"{"ventas":[{"clientSaleId":"a","estado":"SIN_REGISTRAR","monto":500,"forma":"CARD","cashierId":"u1"},{"clientSaleId":"b","estado":"OTRO"}]}"#
        let ventas = try JSONDecoder().decode(VentasDeCaja.self, from: Data(json.utf8)).ventas
        XCTAssertEqual(ventas.map { $0.clientSaleId }, ["a"])
        XCTAssertEqual(ventas.first?.estado, .sinRegistrar)
        XCTAssertEqual(ventas.first?.monto, 500)
    }

    func testUnServidorSinLasRutasNuevasSeDistingueDeUnaVentaQueNoExiste() {
        let sinRuta = ApiError.desde(codigo: 404, cuerpo: Data(#"{"message":"Cannot POST"}"#.utf8))
        let noEsta = ApiError.desde(codigo: 404, cuerpo: Data(#"{"code":"VENTA_NO_ENCONTRADA","message":"No existe"}"#.utf8))
        XCTAssertTrue(CobroConTerminal.rutaInexistente(sinRuta))
        XCTAssertFalse(CobroConTerminal.rutaInexistente(noEsta))
    }

    func testElCorteRecibeLoAnotadoYLoQueSoloTieneElServidor() {
        let anotada = cobroDePrueba("c1", paso: .anotada, referencia: "482913")
        let delServidor = VentaDeCaja(clientSaleId: "z", estado: .sinRegistrar, monto: 100)
        let salida = CobroConTerminal.ventasParaElCorte(cobros: [anotada], casos: [], cajeroId: "u1", delServidor: [delServidor])
        XCTAssertEqual(salida.compactMap { $0["clientSaleId"] as? String }, ["c1", "z"])
        XCTAssertEqual(salida.first?["total"] as? Double, 500)
        XCTAssertEqual(salida.last?["total"] as? Double, 100)
    }

    func testElMontoDesconocidoNoSeInventaYSinCobroViaja() throws {
        let json = #"{"ventas":[{"clientSaleId":"a","estado":"POR_DEVOLVER","monto":null,"forma":"CARD"},{"clientSaleId":"b","estado":"ANULADA","monto":0,"sinCobro":true}]}"#
        let ventas = try JSONDecoder().decode(VentasDeCaja.self, from: Data(json.utf8)).ventas
        XCTAssertEqual(ventas.count, 2)
        XCTAssertNil(ventas.first?.monto)
        XCTAssertEqual(ventas.first?.sinCobro, false)
        XCTAssertEqual(ventas.last?.sinCobro, true)

        var caso = TaquillaDevolucion.sinBoleto(
            monto: 0, metodo: .tarjeta, tarjeta: 0, moneda: "MXN", referencia: "482913",
            clientSaleId: "c1", terminalId: "t1", sessionId: "s1", ahora: "2026-12-26T01:00:00.000Z"
        )
        caso.montoPorConfirmar = true
        let cuerpos = CobroConTerminal.cuerposDevolver(caso, terminalId: "t1", referencia: "991", motivo: "", pin: "")
        XCTAssertEqual(cuerpos.count, 1)
        XCTAssertNil(cuerpos.first?["monto"])
        XCTAssertEqual(cuerpos.first?["forma"] as? String, "CARD")
        caso.montoTecleado = 120
        let tecleados = CobroConTerminal.cuerposDevolver(caso, terminalId: "t1", referencia: "991", motivo: "", pin: "")
        XCTAssertEqual(tecleados.first?["monto"] as? Double, 120)
        caso.montoDeLaVenta = 100
        XCTAssertTrue(caso.esMasQueLaVenta(120))
        let corte = CobroConTerminal.ventasParaElCorte(cobros: [], casos: [caso], cajeroId: "u1")
        XCTAssertEqual(corte.count, 1)
        XCTAssertNil(corte.first?["total"])
    }

    func testLoDevueltoSinAvisarVaAlCorteParaQueNadieLoDevuelvaOtraVez() {
        var caso = TaquillaDevolucion.sinBoleto(
            monto: 500, metodo: .tarjeta, tarjeta: 500, moneda: "MXN", referencia: "482913",
            clientSaleId: "c1", terminalId: "t1", sessionId: "s1", ahora: "2026-12-26T01:00:00.000Z"
        )
        caso.devuelto = "2026-12-26T01:05:00.000Z"
        caso.referenciaDevolucion = "991"
        XCTAssertTrue(CobroConTerminal.casosPorReportar([caso]).isEmpty)
        caso.porAvisar = true
        let corte = CobroConTerminal.ventasParaElCorte(cobros: [], casos: [caso], cajeroId: "u1")
        let razon = corte.first?["razon"] as? String ?? ""
        XCTAssertTrue(razon.contains("No devuelvas otra vez"))
        XCTAssertTrue(razon.contains("991"))
        XCTAssertEqual(corte.first?["forma"] as? String, "CARD")
    }
}
