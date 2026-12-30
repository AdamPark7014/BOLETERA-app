import XCTest
@testable import BlackTicket

// Pruebas de la interfaz de taquilla. Los JSON están hechos con la forma real del API
// (`apps/api/src/modules/taquilla-pos/taquilla-pos.service.ts`): importes como texto o número,
// `null` donde el servidor puede mandarlo y elementos dañados dentro de las listas.

private func leer<T: Decodable>(_ tipo: T.Type, _ json: String) throws -> T {
    return try JSONDecoder().decode(tipo, from: Data(json.utf8))
}

private func errorApi(_ codigo: Int, servidor: String? = nil, mensaje: String = "Mensaje") -> ApiError {
    return ApiError(
        codigo: codigo, mensaje: mensaje, mensajeServidor: servidor,
        razon: nil, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil
    )
}

private func tipoNino(maximo: Int? = 2, requiereGeneral: Bool = true) -> TaquillaTipoComprador {
    return TaquillaTipoComprador(
        id: "nino", nombre: "Niño", descuento: 50, zonas: [],
        maximo: maximo, requiereGeneral: requiereGeneral, notaPuerta: nil
    )
}

private func tipoInapam(maximo: Int? = nil) -> TaquillaTipoComprador {
    return TaquillaTipoComprador(
        id: "inapam", nombre: "INAPAM", descuento: 50, zonas: [],
        maximo: maximo, requiereGeneral: false, notaPuerta: "Credencial vigente"
    )
}

// MARK: Respuestas del API

final class TaquillaModelosTests: XCTestCase {

    func testFuncionesLeenZonasOrdenadasYTiposYSaltanLoDanado() throws {
        let json = """
        [
          {"id":"ev1","title":"Concierto","slug":"concierto","category":"MUSIC",
           "startsAt":"2026-12-12T21:00:00.000Z","venue":{"name":"Auditorio"},
           "offers":[
             {"id":"o2","name":"VIP","zone":"VIP","basePrice":"1200.00","remainingQuantity":10,"isAvailable":true},
             {"id":"o1","name":"General","zone":"GEN","basePrice":600,"remainingQuantity":0,"isAvailable":true},
             {"name":"sin id","basePrice":10}
           ],
           "buyerTypes":[
             {"id":"nino","name":"Niño","discountPercent":50,"offerIds":["o1"],
              "maxPerOrder":2,"requiresGeneral":true,"doorNote":"Hasta 12 años"},
             {"name":"sin id"}
           ]},
          {"id":"ev2","title":null,"offers":null,"venue":null},
          "basura",
          7
        ]
        """
        let lista = try leer(TaquillaLista<TaquillaFuncion>.self, json).elementos
        XCTAssertEqual(lista.count, 2)

        let f = lista[0]
        XCTAssertEqual(f.titulo, "Concierto")
        XCTAssertEqual(f.recinto, "Auditorio")
        XCTAssertEqual(f.ofertas.map { $0.id }, ["o1", "o2"], "La más barata primero")
        XCTAssertTrue(f.ofertas[0].agotada, "General sin lugares libres")
        XCTAssertFalse(f.ofertas[1].agotada)
        XCTAssertEqual(f.ofertas[1].precio, 1200, accuracy: 0.001)
        XCTAssertEqual(f.ofertas[1].libres, 10)
        XCTAssertEqual(f.tipos.count, 1)
        XCTAssertEqual(f.tipos[0].descuento, 50)
        XCTAssertEqual(f.tipos[0].maximo, 2)
        XCTAssertTrue(f.tipos[0].requiereGeneral)
        XCTAssertTrue(f.tipos[0].aplicaA("o1"))
        XCTAssertFalse(f.tipos[0].aplicaA("o2"))
        XCTAssertEqual(f.tipos[0].notaPuerta, "Hasta 12 años")

        let g = lista[1]
        XCTAssertEqual(g.titulo, "Función")
        XCTAssertTrue(g.ofertas.isEmpty)
        XCTAssertTrue(g.tipos.isEmpty)
        XCTAssertNil(g.recinto)
    }

    func testListaQueNoEsListaSeLeeVacia() throws {
        let lista = try leer(TaquillaLista<TaquillaFuncion>.self, "{\"mensaje\":\"error\"}")
        XCTAssertTrue(lista.elementos.isEmpty)
    }

    func testOfertaSinLibresConocidosNoEstaAgotada() throws {
        let o = try leer(TaquillaOferta.self, "{\"id\":\"o1\",\"zone\":\"Palco\",\"basePrice\":\"99.5\"}")
        XCTAssertEqual(o.nombre, "Palco")
        XCTAssertNil(o.libres)
        XCTAssertFalse(o.agotada)
        XCTAssertEqual(o.precio, 99.5, accuracy: 0.001)
    }

    func testCobroSeLeeConImportesComoTexto() throws {
        let json = """
        {"orderId":"ord1","publicId":"RCP-ABC123","total":"720.00","subtotal":600,"fees":"60.00",
         "taxes":"60.00","quantity":2,"processingTime":850,"paymentMethod":"CASH",
         "cashReceived":800,"changeGiven":80,"status":"COMPLETED","holdExpiresAt":null,"isComp":false}
        """
        let c = try leer(TaquillaCobro.self, json)
        XCTAssertEqual(c.orderId, "ord1")
        XCTAssertEqual(c.folio, "RCP-ABC123")
        XCTAssertEqual(c.total, 720, accuracy: 0.001)
        XCTAssertEqual(c.boletos, 2)
        XCTAssertEqual(c.metodo, "CASH")
        XCTAssertEqual(c.recibido ?? 0, 800, accuracy: 0.001)
        XCTAssertEqual(c.cambio ?? 0, 80, accuracy: 0.001)
        XCTAssertFalse(c.cortesia)
    }

    func testCobroSinFolioUsaLaOrden() throws {
        let c = try leer(TaquillaCobro.self, "{\"orderId\":\"ord9\",\"total\":0,\"isComp\":true}")
        XCTAssertEqual(c.folio, "ord9")
        XCTAssertTrue(c.cortesia)
    }

    func testCotizacionExigeTotal() throws {
        let c = try leer(
            TaquillaCotizacion.self,
            "{\"subtotal\":\"600.00\",\"fees\":\"60.00\",\"taxes\":\"60.00\",\"total\":\"720.00\",\"discount\":\"0.00\",\"lines\":[]}"
        )
        XCTAssertEqual(c.total, 720, accuracy: 0.001)
        XCTAssertEqual(c.cargos, 60, accuracy: 0.001)
        XCTAssertThrowsError(try leer(TaquillaCotizacion.self, "{\"subtotal\":10}"))
    }

    func testTerminalYTurno() throws {
        let t = try leer(TaquillaTerminal.self, "{\"id\":\"t1\",\"name\":\"Caja 1\",\"organizationId\":\"org1\",\"status\":\"READY\"}")
        XCTAssertEqual(t.id, "t1")
        XCTAssertEqual(t.nombre, "Caja 1")

        let turno = try leer(
            TaquillaTurnoAbierto.self,
            "{\"sessionId\":\"s1\",\"status\":\"ACTIVE\",\"startedAt\":\"2026-12-12T15:00:00.000Z\",\"openingCash\":\"500.00\",\"resumed\":true}"
        )
        XCTAssertEqual(turno.sessionId, "s1")
        XCTAssertEqual(turno.fondo, 500, accuracy: 0.001)
        XCTAssertTrue(turno.retomado)
        XCTAssertThrowsError(try leer(TaquillaTurnoAbierto.self, "{\"status\":\"ACTIVE\"}"))
    }

    func testResumenDelTurno() throws {
        let json = """
        {"totalTransactions":3,"totalRevenue":"2100.00","byMethod":{"CASH":1500},"cashSales":"1500.00",
         "cardSales":600,"compCount":1,"openingCash":500,"cashDrops":[],"dropsTotal":0,
         "expectedCash":"2000.00","cashVariancePinThreshold":50,
         "startTime":"2026-12-12T15:00:00.000Z","endTime":null,
         "recentSales":[
           {"orderId":"o1","publicId":"RCP-1","eventTitle":"Concierto","total":"720.00","paymentMethod":"CASH",
            "quantity":2,"createdAt":"2026-12-12T16:00:00.000Z","isComp":false},
           {"orderId":"o2","publicId":"RCP-2","eventTitle":"Concierto","total":0,"paymentMethod":"COMP",
            "quantity":1,"createdAt":"2026-12-12T16:30:00.000Z","isComp":true},
           {"sin":"id"}
         ]}
        """
        let r = try leer(TaquillaResumen.self, json)
        XCTAssertEqual(r.transacciones, 3)
        XCTAssertEqual(r.ventaTotal, 2100, accuracy: 0.001)
        XCTAssertEqual(r.efectivo, 1500, accuracy: 0.001)
        XCTAssertEqual(r.tarjeta, 600, accuracy: 0.001)
        XCTAssertEqual(r.cortesias, 1)
        XCTAssertEqual(r.fondo, 500, accuracy: 0.001)
        XCTAssertEqual(r.efectivoEsperado, 2000, accuracy: 0.001)
        XCTAssertEqual(r.umbralPin, 50, accuracy: 0.001)
        XCTAssertEqual(r.recientes.count, 2)
        XCTAssertEqual(r.recientes[0].etiquetaMetodo, "Efectivo")
        XCTAssertEqual(r.recientes[1].etiquetaMetodo, "Cortesía")
    }

    func testResumenSinUmbralUsaCincuenta() throws {
        let r = try leer(TaquillaResumen.self, "{\"expectedCash\":100}")
        XCTAssertEqual(r.umbralPin, 50, accuracy: 0.001)
        XCTAssertTrue(r.recientes.isEmpty)
    }

    func testReporteDeCierre() throws {
        let json = """
        {"sessionId":"s1","cashierId":"u1","startTime":"2026-12-12T15:00:00.000Z",
         "endTime":"2026-12-12T23:00:00.000Z","totalTransactions":3,"totalRevenue":"2100.00","byMethod":{},
         "cashSales":"1500.00","cardSales":"600.00","compCount":1,"openingCash":"500.00","dropsTotal":"0.00",
         "expectedCash":"2000.00","closingCashCounted":"1990.00","variance":"-10.00","zReport":{},"status":"CLOSED"}
        """
        let c = try leer(TaquillaCierre.self, json)
        XCTAssertEqual(c.esperado, 2000, accuracy: 0.001)
        XCTAssertEqual(c.contado, 1990, accuracy: 0.001)
        XCTAssertEqual(c.diferencia, -10, accuracy: 0.001)
        XCTAssertEqual(c.transacciones, 3)
    }

    func testBuscarOrdenes() throws {
        let json = """
        [
          {"orderId":"o1","publicId":"RCP-1","buyerName":"Ana","buyerEmail":"taquilla+t1@pos.boletera.local",
           "total":"1200.00","eventTitle":"Concierto","eventStartsAt":"2026-12-12T21:00:00.000Z","channel":"TAQUILLA",
           "pickedUpAt":null,"pickedUpBy":null,
           "tickets":[{"code":"T1","status":"ACTIVE","seatInfo":"GA"},{"code":"T2","status":"ACTIVE","seatInfo":"A-3-12"}]},
          {"orderId":"o2","publicId":"RCP-2","buyerName":"Luis","buyerEmail":"luis@correo.com","total":300,
           "eventTitle":"Obra","eventStartsAt":null,"channel":"ONLINE",
           "pickedUpAt":"2026-12-12T18:30:00.000Z","pickedUpBy":"user-1","tickets":[]}
        ]
        """
        let ordenes = try leer(TaquillaLista<TaquillaOrden>.self, json).elementos
        XCTAssertEqual(ordenes.count, 2)

        let a = ordenes[0]
        XCTAssertEqual(a.comprador, "Ana")
        XCTAssertNil(a.correo, "El correo inventado de taquilla no se enseña")
        XCTAssertFalse(a.entregada)
        XCTAssertNil(a.textoDeEntrega(usuarioId: "user-1"))
        XCTAssertEqual(a.boletos.count, 2)
        XCTAssertTrue(a.boletos[0].esGeneral)
        XCTAssertEqual(a.boletos[1].lugar, "A-3-12")

        let b = ordenes[1]
        XCTAssertEqual(b.correo, "luis@correo.com")
        XCTAssertTrue(b.entregada)
        let propia = b.textoDeEntrega(usuarioId: "user-1") ?? ""
        XCTAssertTrue(propia.hasPrefix("Entregada"))
        XCTAssertTrue(propia.hasSuffix("por ti"))
        let ajena = b.textoDeEntrega(usuarioId: "user-2") ?? ""
        XCTAssertTrue(ajena.hasSuffix("por otro cajero"))
    }

    func testQuienEntregoNoEnsenaIdentificadores() {
        XCTAssertEqual(TaquillaOrden.quienEntrego("u1", usuarioId: "u1"), "ti")
        XCTAssertEqual(TaquillaOrden.quienEntrego("c9f2e1", usuarioId: "u1"), "otro cajero")
        XCTAssertEqual(TaquillaOrden.quienEntrego("Ana Pérez", usuarioId: "u1"), "Ana Pérez")
        XCTAssertNil(TaquillaOrden.quienEntrego(nil, usuarioId: "u1"))
        XCTAssertNil(TaquillaOrden.quienEntrego("  ", usuarioId: "u1"))
    }

    func testConEntregaMarcaLaOrden() throws {
        let o = try leer(TaquillaOrden.self, "{\"orderId\":\"o1\",\"buyerName\":\"Ana\",\"pickedUpAt\":null}")
        XCTAssertFalse(o.entregada)
        let entregada = o.conEntrega(en: "2026-12-12T18:30:00.000Z", por: "u1")
        XCTAssertTrue(entregada.entregada)
        XCTAssertEqual(entregada.id, "o1")
        XCTAssertEqual(entregada.comprador, "Ana")
    }
}

// MARK: Dinero

final class TaquillaDineroTests: XCTestCase {

    func testRedondeoACentavosHaciaArriba() {
        XCTAssertEqual(TaquillaDinero.redondear2(0.145), 0.15, accuracy: 0.0000001)
        XCTAssertEqual(TaquillaDinero.redondear2(0.1 + 0.2), 0.3, accuracy: 0.0000001)
        XCTAssertEqual(TaquillaDinero.redondear2(720), 720, accuracy: 0.0000001)
        XCTAssertEqual(TaquillaDinero.redondear2(Double.nan), 0, accuracy: 0.0000001)
    }

    func testCambioNuncaEsNegativo() {
        let c = TaquillaDinero.calcularCambio(total: 630, recibidoTexto: "700")
        XCTAssertEqual(c.cambio, 70, accuracy: 0.001)
        XCTAssertEqual(c.falta, 0, accuracy: 0.001)
        XCTAssertTrue(c.suficiente)

        let corto = TaquillaDinero.calcularCambio(total: 630, recibidoTexto: "500")
        XCTAssertEqual(corto.cambio, 0, accuracy: 0.001)
        XCTAssertEqual(corto.falta, 130, accuracy: 0.001)
        XCTAssertFalse(corto.suficiente)
    }

    func testCampoVacioEsImporteExacto() {
        let c = TaquillaDinero.calcularCambio(total: 630, recibidoTexto: "")
        XCTAssertEqual(c.recibido, 630, accuracy: 0.001)
        XCTAssertEqual(c.cambio, 0, accuracy: 0.001)
        XCTAssertTrue(c.suficiente)
    }

    func testCentavosNoDejanFaltante() {
        let c = TaquillaDinero.calcularCambio(total: 100.10, recibidoTexto: "100.10")
        XCTAssertTrue(c.suficiente)
        XCTAssertEqual(c.falta, 0, accuracy: 0.0001)
        let d = TaquillaDinero.calcularCambio(total: 0.1 + 0.2, recibidoTexto: "0.30")
        XCTAssertTrue(d.suficiente)
    }

    func testOpcionesRapidasDeEfectivo() {
        XCTAssertEqual(TaquillaDinero.opcionesEfectivoRapido(total: 630), [630, 650, 700, 1000])
        XCTAssertEqual(TaquillaDinero.opcionesEfectivoRapido(total: 50), [50, 100, 200, 500, 1000])
        XCTAssertTrue(TaquillaDinero.opcionesEfectivoRapido(total: 0).isEmpty)
        XCTAssertLessThanOrEqual(TaquillaDinero.opcionesEfectivoRapido(total: 37.5).count, 6)
    }

    func testTecladoNumerico() {
        XCTAssertEqual(TaquillaDinero.teclear("", "1"), "1")
        XCTAssertEqual(TaquillaDinero.teclear("1", "2"), "12")
        XCTAssertEqual(TaquillaDinero.teclear("12", "."), "12.")
        XCTAssertEqual(TaquillaDinero.teclear("12.", "5"), "12.5")
        XCTAssertEqual(TaquillaDinero.teclear("12.5", "0"), "12.50")
        XCTAssertEqual(TaquillaDinero.teclear("12.50", "9"), "12.50", "Máximo 2 decimales")
        XCTAssertEqual(TaquillaDinero.teclear("", "."), "0.")
        XCTAssertEqual(TaquillaDinero.teclear("0.5", "."), "0.5", "Un solo punto")
        XCTAssertEqual(TaquillaDinero.teclear("0", "5"), "5", "Sin ceros a la izquierda")
        XCTAssertEqual(TaquillaDinero.teclear("12", "⌫"), "1")
        XCTAssertEqual(TaquillaDinero.teclear("", "⌫"), "")
        XCTAssertEqual(TaquillaDinero.teclear("1234567", "8"), "1234567", "Máximo 7 enteros")
        XCTAssertEqual(TaquillaDinero.teclear("5", "x"), "5")
    }

    func testMontoDeTexto() {
        XCTAssertEqual(TaquillaDinero.montoDeTexto("12."), 12)
        XCTAssertEqual(TaquillaDinero.montoDeTexto("125.5"), 125.5)
        XCTAssertNil(TaquillaDinero.montoDeTexto(""))
        XCTAssertNil(TaquillaDinero.montoDeTexto("abc"))
        XCTAssertNil(TaquillaDinero.montoDeTexto("-5"))
    }

    func testTextoDeMonto() {
        XCTAssertEqual(TaquillaDinero.textoDeMonto(500), "500")
        XCTAssertEqual(TaquillaDinero.textoDeMonto(12.5), "12.5")
        XCTAssertEqual(TaquillaDinero.textoDeMonto(123.45), "123.45")
    }

    func testDiferenciaYPinDelCorte() {
        XCTAssertEqual(TaquillaCorteLogica.diferencia(contado: 990, esperado: 1000), -10, accuracy: 0.001)
        XCTAssertTrue(TaquillaCorteLogica.necesitaPin(contado: 940, esperado: 1000, umbral: 50))
        XCTAssertFalse(TaquillaCorteLogica.necesitaPin(contado: 950, esperado: 1000, umbral: 50), "50 justos no pide PIN")
        XCTAssertTrue(TaquillaCorteLogica.necesitaPin(contado: 1060, esperado: 1000, umbral: 50))
        XCTAssertEqual(TaquillaCorteLogica.etiqueta(0), "Cuadra")
        XCTAssertEqual(TaquillaCorteLogica.etiqueta(5), "Sobran")
        XCTAssertEqual(TaquillaCorteLogica.etiqueta(-5), "Faltan")
    }
}

// MARK: Tipos de comprador

final class TaquillaTiposTests: XCTestCase {

    func testMaximoParaTipo() {
        let nino = tipoNino(maximo: nil, requiereGeneral: false)
        let inapam = tipoInapam(maximo: 2)
        XCTAssertEqual(TaquillaTipos.maximoParaTipo(cantidad: 4, tipo: nino, seleccion: [:]), 4)
        XCTAssertEqual(TaquillaTipos.maximoParaTipo(cantidad: 4, tipo: nino, seleccion: ["inapam": 1]), 3)
        XCTAssertEqual(TaquillaTipos.maximoParaTipo(cantidad: 4, tipo: nino, seleccion: ["nino": 2]), 4)
        XCTAssertEqual(TaquillaTipos.maximoParaTipo(cantidad: 6, tipo: inapam, seleccion: [:]), 2)
        XCTAssertEqual(TaquillaTipos.maximoParaTipo(cantidad: 2, tipo: inapam, seleccion: ["nino": 1]), 1)
        XCTAssertEqual(TaquillaTipos.maximoParaTipo(cantidad: 1, tipo: inapam, seleccion: ["nino": 1]), 0)
    }

    func testValidarTiposDeMas() {
        let aviso = TaquillaTipos.validar(cantidad: 2, tipos: [tipoNino(maximo: nil, requiereGeneral: false)], seleccion: ["nino": 3])
        XCTAssertEqual(aviso, "Elegiste 3 boletos con descuento pero apartaste 2.")
    }

    func testValidarMaximoPorCompra() {
        let aviso = TaquillaTipos.validar(cantidad: 4, tipos: [tipoNino()], seleccion: ["nino": 3])
        XCTAssertEqual(aviso, "«Niño»: máximo 2 boletos por compra.")
        let uno = TaquillaTipos.validar(cantidad: 4, tipos: [tipoNino(maximo: 1)], seleccion: ["nino": 2])
        XCTAssertEqual(uno, "«Niño»: máximo 1 boleto por compra.")
    }

    func testValidarNecesitaBoletoGeneral() {
        let aviso = TaquillaTipos.validar(cantidad: 2, tipos: [tipoNino()], seleccion: ["nino": 2])
        XCTAssertEqual(aviso, "«Niño» necesita al menos un boleto general en la misma compra.")
        XCTAssertNil(TaquillaTipos.validar(cantidad: 3, tipos: [tipoNino()], seleccion: ["nino": 2]))
    }

    func testValidarSinElecciones() {
        XCTAssertNil(TaquillaTipos.validar(cantidad: 2, tipos: [tipoNino()], seleccion: [:]))
        XCTAssertNil(TaquillaTipos.validar(cantidad: 2, tipos: [tipoNino()], seleccion: ["nino": 0]))
    }

    func testValidarTipoQueYaNoExiste() {
        let aviso = TaquillaTipos.validar(cantidad: 2, tipos: [], seleccion: ["fantasma": 1])
        XCTAssertEqual(aviso, "Ese tipo de boleto ya no está disponible. Actualiza las funciones.")
    }
}

// MARK: Cuerpos que se envían

final class TaquillaCuerposTests: XCTestCase {

    private func venta(_ metodo: TaquillaMetodoPago, tipos: [String: Int] = [:]) -> TaquillaVenta {
        return TaquillaVenta(eventId: "ev1", offerId: "o1", cantidad: 2, metodo: metodo, tipos: tipos)
    }

    private func datosDe(_ cuerpo: [String: Any]) -> [String: Any] {
        return (cuerpo["checkoutData"] as? [String: Any]) ?? [:]
    }

    func testCobroEnEfectivoLlevaCajeroRecibidoYTipos() {
        let cuerpo = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "u1",
            venta: venta(.efectivo, tipos: ["nino": 1, "otro": 0]),
            clientSaleId: "cs-1", recibido: 800, cambio: 80,
            comprador: TaquillaComprador(), pin: nil, motivo: nil
        )
        XCTAssertEqual(cuerpo["terminalId"] as? String, "t1")
        XCTAssertEqual(cuerpo["sessionId"] as? String, "s1")
        let d = datosDe(cuerpo)
        XCTAssertEqual(d["eventId"] as? String, "ev1")
        XCTAssertEqual(d["offerId"] as? String, "o1")
        XCTAssertEqual(d["quantity"] as? Int, 2)
        XCTAssertEqual(d["paymentMethod"] as? String, "CASH")
        XCTAssertEqual(d["clientSaleId"] as? String, "cs-1")
        XCTAssertEqual(d["cashierId"] as? String, "u1")
        XCTAssertEqual(d["cashReceived"] as? Double, 800)
        XCTAssertEqual(d["changeGiven"] as? Double, 80)
        let tipos = d["buyerTypes"] as? [[String: Any]]
        XCTAssertEqual(tipos?.count, 1)
        XCTAssertEqual(tipos?.first?["buyerTypeId"] as? String, "nino")
        XCTAssertEqual(tipos?.first?["quantity"] as? Int, 1)
        XCTAssertNil(d["isComp"])
        XCTAssertNil(d["managerPin"])
        XCTAssertNil(d["buyerName"])
    }

    func testCobroConTarjetaNoLlevaEfectivoNiTipos() {
        let cuerpo = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "u1", venta: venta(.tarjeta),
            clientSaleId: "cs-2", recibido: 999, cambio: 9,
            comprador: TaquillaComprador(), pin: nil, motivo: nil
        )
        let d = datosDe(cuerpo)
        XCTAssertEqual(d["paymentMethod"] as? String, "CARD")
        XCTAssertNil(d["cashReceived"])
        XCTAssertNil(d["changeGiven"])
        XCTAssertNil(d["buyerTypes"])
    }

    func testCortesiaLlevaPinYMotivo() {
        let cuerpo = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "u1", venta: venta(.cortesia),
            clientSaleId: "cs-3", recibido: nil, cambio: nil,
            comprador: TaquillaComprador(), pin: "4321", motivo: " Prensa "
        )
        let d = datosDe(cuerpo)
        XCTAssertEqual(d["paymentMethod"] as? String, "COMP")
        XCTAssertEqual(d["isComp"] as? Bool, true)
        XCTAssertEqual(d["compReason"] as? String, "Prensa")
        XCTAssertEqual(d["managerPin"] as? String, "4321")
    }

    func testCobroConDatosDelComprador() {
        var comprador = TaquillaComprador()
        comprador.nombre = " Ana Pérez "
        comprador.correo = "ana@correo.com"
        let d = datosDe(TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: nil, venta: venta(.efectivo),
            clientSaleId: "cs-4", recibido: nil, cambio: nil,
            comprador: comprador, pin: nil, motivo: nil
        ))
        XCTAssertEqual(d["buyerName"] as? String, "Ana Pérez")
        XCTAssertEqual(d["buyerEmail"] as? String, "ana@correo.com")
        XCTAssertNil(d["buyerPhone"])
        XCTAssertNil(d["cashierId"])
    }

    func testCotizacionLlevaLaZonaDentroDeCadaTipo() {
        let cuerpo = TaquillaCuerpos.cotizacion(eventId: "ev1", offerId: "o1", cantidad: 3, tipos: ["nino": 1])
        XCTAssertEqual(cuerpo["eventId"] as? String, "ev1")
        let items = cuerpo["items"] as? [[String: Any]]
        XCTAssertEqual(items?.first?["offerId"] as? String, "o1")
        XCTAssertEqual(items?.first?["quantity"] as? Int, 3)
        let tipos = cuerpo["buyerTypes"] as? [[String: Any]]
        XCTAssertEqual(tipos?.first?["buyerTypeId"] as? String, "nino")
        XCTAssertEqual(tipos?.first?["offerId"] as? String, "o1")
        XCTAssertNil(TaquillaCuerpos.cotizacion(eventId: "ev1", offerId: "o1", cantidad: 1, tipos: [:])["buyerTypes"])
    }

    func testCierreSoloLlevaPinSiSePidio() {
        let sin = TaquillaCuerpos.cerrarTurno(sessionId: "s1", contado: 1990, pin: nil)
        XCTAssertEqual(sin["sessionId"] as? String, "s1")
        XCTAssertEqual(sin["closingCashCounted"] as? Double, 1990)
        XCTAssertNil(sin["managerPin"])
        XCTAssertNil(TaquillaCuerpos.cerrarTurno(sessionId: "s1", contado: 10, pin: "")["managerPin"])
        XCTAssertEqual(TaquillaCuerpos.cerrarTurno(sessionId: "s1", contado: 10, pin: "1234")["managerPin"] as? String, "1234")
    }

    func testAperturaYEntrega() {
        let t = TaquillaCuerpos.iniciarTerminal(organizacionId: "org1")
        XCTAssertEqual(t["organizationId"] as? String, "org1")
        XCTAssertEqual(t["locationName"] as? String, "Mostrador principal")
        XCTAssertEqual(t["terminalName"] as? String, "Caja 1")

        let turno = TaquillaCuerpos.abrirTurno(terminalId: "t1", fondo: 500)
        XCTAssertEqual(turno["terminalId"] as? String, "t1")
        XCTAssertEqual(turno["openingCash"] as? Double, 500)

        let e = TaquillaCuerpos.entregar(orderId: "o1", cajeroId: "u1", terminalId: nil)
        XCTAssertEqual(e["orderId"] as? String, "o1")
        XCTAssertEqual(e["cashierId"] as? String, "u1")
        XCTAssertNil(e["terminalId"])
        XCTAssertEqual(TaquillaCuerpos.entregar(orderId: "o1", cajeroId: "u1", terminalId: "t1")["terminalId"] as? String, "t1")

        XCTAssertEqual(TaquillaCuerpos.buscar("  RCP-12 ")["q"] as? String, "RCP-12")
    }

    func testMismaVentaMismaFirma() {
        let a = venta(.efectivo, tipos: ["nino": 1])
        let b = venta(.efectivo, tipos: ["nino": 1, "x": 0])
        XCTAssertEqual(a.firma, b.firma)
        XCTAssertNotEqual(a.firma, venta(.efectivo, tipos: ["nino": 2]).firma)
        XCTAssertNotEqual(a.firma, venta(.tarjeta, tipos: ["nino": 1]).firma)
        // TQ5-01: la tarjeta se cotiza con `CARD`; el efectivo (y el mixto) con `CASH`.
        XCTAssertNotEqual(a.firmaCotizacion, venta(.tarjeta, tipos: ["nino": 1]).firmaCotizacion)
        XCTAssertEqual(a.firmaCotizacion, venta(.efectivo, tipos: ["nino": 1, "x": 0]).firmaCotizacion)
    }
}

// MARK: Intento de cobro

final class TaquillaIntentoTests: XCTestCase {

    func testLaMismaVentaUsaElMismoId() {
        var i = TaquillaIntento()
        let a = i.id(para: "A", nuevo: { "id-1" })
        let b = i.id(para: "A", nuevo: { "id-2" })
        XCTAssertEqual(a, "id-1")
        XCTAssertEqual(b, "id-1", "Un doble toque o un reintento no crea otro id")
    }

    func testOtraVentaOtroId() {
        var i = TaquillaIntento()
        _ = i.id(para: "A", nuevo: { "id-1" })
        XCTAssertEqual(i.id(para: "B", nuevo: { "id-2" }), "id-2")
    }

    func testDespuesDeCobrarElSiguienteEsOtro() {
        var i = TaquillaIntento()
        _ = i.id(para: "A", nuevo: { "id-1" })
        i.terminar()
        XCTAssertNil(i.clientSaleId)
        XCTAssertEqual(i.id(para: "A", nuevo: { "id-3" }), "id-3")
    }

    func testCancelarConFalloSeguroOlvidaElId() {
        var i = TaquillaIntento()
        _ = i.id(para: "A", nuevo: { "id-1" })
        i.cancelar()
        XCTAssertNil(i.clientSaleId)
    }

    func testCancelarConFalloIncontroladoConservaElId() {
        var i = TaquillaIntento()
        _ = i.id(para: "A", nuevo: { "id-1" })
        i.marcarIncierto()
        XCTAssertTrue(i.incierto)
        i.cancelar()
        XCTAssertEqual(i.clientSaleId, "id-1", "Puede que el cobro sí llegara: repetirlo no cobra doble")
        XCTAssertEqual(i.id(para: "A", nuevo: { "id-9" }), "id-1")
    }

    func testElCobroSinRespuestaNoSePierdeAlCambiarLaVenta() {
        var i = TaquillaIntento()
        _ = i.id(para: "A", nuevo: { "id-1" })
        i.marcarIncierto()
        XCTAssertEqual(i.anteriores(para: "A"), [], "La misma venta se reintenta con su clave")
        XCTAssertEqual(i.anteriores(para: "B"), ["id-1"])
        XCTAssertEqual(i.id(para: "B", nuevo: { "id-2" }), "id-2")
        XCTAssertEqual(i.anteriores(para: "B"), ["id-1"])
        i.terminar()
        XCTAssertEqual(i.anteriores(para: "C"), ["id-1"], "Un rechazo de la nueva no aclara la vieja")
        i.aclarar(["id-1"])
        XCTAssertEqual(i.anteriores(para: "C"), [])
        XCTAssertEqual(i, TaquillaIntento())
    }

    func testLaDichaSeOlvidaAlCerrarElCobro() {
        var i = TaquillaIntento()
        _ = i.id(para: "A", nuevo: { "id-1" })
        i.marcarIncierto()
        i.decir("id-1")
        XCTAssertEqual(i.anteriores(para: "B"), ["id-1"])
        i.olvidarDichas()
        XCTAssertEqual(i, TaquillaIntento())
    }

    func testLeeElIntentoGuardadoPorUnaVersionAnterior() throws {
        let viejo = Data(#"{"firma":"A","clientSaleId":"id-1","incierto":true}"#.utf8)
        let i = try JSONDecoder().decode(TaquillaIntento.self, from: viejo)
        XCTAssertEqual(i.anteriores(para: "B"), ["id-1"])
    }

    func testEnQueQuedoLaVentaAnterior() {
        func error(_ code: String) -> ApiError {
            return ApiError(
                codigo: 409, mensaje: "Mensaje", mensajeServidor: nil, razon: nil, codigoError: code, reintentarEnSegundos: nil,
                cuerpo: Data("{\"code\":\"\(code)\",\"clientSaleId\":\"id-1\",\"message\":\"Sí quedó.\"}".utf8)
            )
        }
        let quedo = TaquillaVentaAnterior.desde(error("VENTA_ANTERIOR_REGISTRADA"))
        XCTAssertEqual(quedo?.clave, "id-1")
        XCTAssertEqual(quedo?.aviso, "Sí quedó. " + TaquillaVentaAnterior.cierraEsteCobro)
        XCTAssertNil(TaquillaVentaAnterior.desde(error("VENTA_ANTERIOR_EN_PROCESO"))?.clave)
        XCTAssertNil(TaquillaVentaAnterior.desde(error("ORDER_PENDING")))
    }

    func testMarcarInciertoSinIdNoHaceNada() {
        var i = TaquillaIntento()
        i.marcarIncierto()
        XCTAssertFalse(i.incierto)
    }

    func testSePuedeGuardarYLeer() throws {
        var i = TaquillaIntento()
        _ = i.id(para: "A", nuevo: { "id-1" })
        i.marcarIncierto()
        let datos = try JSONEncoder().encode(i)
        let leido = try JSONDecoder().decode(TaquillaIntento.self, from: datos)
        XCTAssertEqual(leido, i)
    }
}

// MARK: Errores y avisos

final class TaquillaErroresTests: XCTestCase {

    func testPinInvalido() {
        let e = errorApi(403, servidor: "PIN de gerente inválido", mensaje: "Tu cuenta no tiene permiso para esto.")
        XCTAssertEqual(TaquillaErrores.falloDePin(e), .invalido)
        XCTAssertEqual(TaquillaErrores.aviso(e, porOmision: "x"), "PIN de gerente inválido")
    }

    func testPinSinConfigurar() {
        let texto = "Configura el PIN de gerente en Ajustes antes de autorizar retiros o cierres."
        let e = errorApi(403, servidor: texto)
        XCTAssertEqual(TaquillaErrores.falloDePin(e), .noConfigurado)
        XCTAssertEqual(TaquillaErrores.aviso(e, porOmision: "x"), texto)
    }

    func testUn403CualquieraNoEnsenaElTextoTecnico() {
        let e = errorApi(403, servidor: "Forbidden resource")
        XCTAssertEqual(TaquillaErrores.falloDePin(e), .ninguno)
        XCTAssertEqual(TaquillaErrores.aviso(e, porOmision: "x"), "Tu cuenta no tiene permiso para esto.")
    }

    func test403ConMensajeSeguroDeLaOperacion() {
        let e = errorApi(403, servidor: "La terminal es de otra organización")
        XCTAssertEqual(TaquillaErrores.aviso(e, porOmision: "x"), "La terminal es de otra organización")
    }

    func testSinSenalEsIncierto() {
        XCTAssertTrue(TaquillaErrores.esSinSenal(ApiError.sinConexion))
        XCTAssertTrue(TaquillaErrores.esIncierto(ApiError.sinConexion))
        XCTAssertTrue(TaquillaErrores.esIncierto(errorApi(500)))
        XCTAssertTrue(TaquillaErrores.esIncierto(errorApi(502)))
        XCTAssertFalse(TaquillaErrores.esIncierto(errorApi(400, servidor: "Some holds expired or missing")))
        XCTAssertFalse(TaquillaErrores.esIncierto(errorApi(403)))
        XCTAssertTrue(TaquillaErrores.aviso(ApiError.sinConexion, porOmision: "x").hasPrefix("Sin señal"))
    }

    func testTurnoYTerminalQueElServidorYaNoConoce() {
        XCTAssertTrue(TaquillaErrores.turnoNoExiste(errorApi(400, servidor: "Session not found")))
        XCTAssertFalse(TaquillaErrores.turnoNoExiste(errorApi(500, servidor: "Session not found")))
        XCTAssertFalse(TaquillaErrores.turnoNoExiste(errorApi(400, servidor: "Otra cosa")))
        XCTAssertTrue(TaquillaErrores.terminalNoExiste(errorApi(400, servidor: "Terminal not found")))
        XCTAssertTrue(TaquillaErrores.terminalNoExiste(errorApi(400, servidor: "Terminal no encontrada")))
        XCTAssertTrue(TaquillaErrores.terminalNoExiste(errorApi(404, servidor: "Terminal no encontrada")))
        let conCodigo = ApiError.desde(codigo: 404, cuerpo: Data(#"{"code":"TERMINAL_NOT_FOUND","message":"x"}"#.utf8))
        XCTAssertTrue(TaquillaErrores.terminalNoExiste(conCodigo))
        XCTAssertFalse(TaquillaErrores.terminalNoExiste(errorApi(404, servidor: "Otra cosa")))
    }

    func testMensajeEnInglesNoSeEnsena() {
        let ingles = errorApi(400, servidor: "Cannot read properties", mensaje: "Cannot read properties")
        XCTAssertEqual(TaquillaErrores.aviso(ingles, porOmision: "No se pudo."), "No se pudo.")
        let espanol = errorApi(400, servidor: "No encontramos el turno.", mensaje: "No encontramos el turno.")
        XCTAssertEqual(TaquillaErrores.aviso(espanol, porOmision: "No se pudo."), "No encontramos el turno.")
    }
}

// MARK: Comprador

final class TaquillaCompradorTests: XCTestCase {

    func testSinDatosEsValido() {
        let c = TaquillaComprador()
        XCTAssertTrue(c.estaVacio)
        XCTAssertTrue(c.valido)
        XCTAssertEqual(c.resumen, "Sin datos")
    }

    func testCorreoYCelular() {
        var c = TaquillaComprador()
        c.correo = "ana@x"
        XCTAssertNotNil(c.errorCorreo)
        c.correo = "ana@x.com"
        XCTAssertNil(c.errorCorreo)
        c.celular = "123"
        XCTAssertNotNil(c.errorCelular)
        c.celular = "222 333 4455"
        XCTAssertNil(c.errorCelular)
        XCTAssertTrue(c.valido)
        XCTAssertFalse(TaquillaComprador.correoValido("@x.com"))
        XCTAssertFalse(TaquillaComprador.correoValido("a b@x.com"))
    }
}

// MARK: Almacén y caja

final class TaquillaAlmacenTests: XCTestCase {

    private func almacenNuevo(_ nombre: String) -> TaquillaAlmacen {
        let suite = "TaquillaTests.\(nombre)"
        let defaults = UserDefaults(suiteName: suite) ?? UserDefaults.standard
        defaults.removePersistentDomain(forName: suite)
        return TaquillaAlmacen(defaults: defaults)
    }

    func testTerminalPorOrganizacion() {
        let a = almacenNuevo("terminal")
        XCTAssertNil(a.terminal(organizacionId: "org1"))
        a.guardarTerminal(TaquillaTerminal(id: "t1", nombre: "Caja 1"), organizacionId: "org1")
        XCTAssertEqual(a.terminal(organizacionId: "org1")?.id, "t1")
        XCTAssertNil(a.terminal(organizacionId: "org2"))
        a.borrarTerminal(organizacionId: "org1")
        XCTAssertNil(a.terminal(organizacionId: "org1"))
    }

    func testTurnoPorCuenta() {
        let a = almacenNuevo("turno")
        a.guardarTurno(TaquillaTurnoLocal(sessionId: "s1", fondo: 500), usuarioId: "u1")
        XCTAssertEqual(a.turno(usuarioId: "u1")?.sessionId, "s1")
        XCTAssertEqual(a.turno(usuarioId: "u1")?.fondo ?? 0, 500, accuracy: 0.001)
        XCTAssertNil(a.turno(usuarioId: "u2"), "Dos cajeros en un teléfono no comparten turno")
        a.borrarTurno(usuarioId: "u1")
        XCTAssertNil(a.turno(usuarioId: "u1"))
    }

    func testUltimaFuncionEIntento() {
        let a = almacenNuevo("intento")
        a.guardarUltimaFuncion("ev1", usuarioId: "u1")
        XCTAssertEqual(a.ultimaFuncion(usuarioId: "u1"), "ev1")

        var i = TaquillaIntento()
        _ = i.id(para: "A", nuevo: { "id-1" })
        a.guardarIntento(i, usuarioId: "u1")
        XCTAssertEqual(a.intento(usuarioId: "u1")?.clientSaleId, "id-1")
        a.guardarIntento(TaquillaIntento(), usuarioId: "u1")
        XCTAssertNil(a.intento(usuarioId: "u1"))
    }
}

@MainActor
final class TaquillaCajaTests: XCTestCase {

    private func almacenNuevo(_ nombre: String) -> TaquillaAlmacen {
        let suite = "TaquillaTests.caja.\(nombre)"
        let defaults = UserDefaults(suiteName: suite) ?? UserDefaults.standard
        defaults.removePersistentDomain(forName: suite)
        return TaquillaAlmacen(defaults: defaults)
    }

    private func cajero() -> Usuario {
        return Usuario(id: "u1", email: "ana@correo.com", firstName: "Ana", role: "TAQUILLA", organizationId: "org1")
    }

    func testSinTurnoOfreceAbrirLaCaja() {
        let caja = TaquillaCaja(almacen: almacenNuevo("sin-turno"))
        caja.configurar(usuario: cajero(), api: ApiClient())
        XCTAssertFalse(caja.abierta)
        XCTAssertTrue(caja.pedirApertura)
        XCTAssertTrue(caja.subtitulo.contains("cerrada"))
    }

    func testConTurnoGuardadoNoPideAbrir() {
        let almacen = almacenNuevo("con-turno")
        almacen.guardarTurno(TaquillaTurnoLocal(sessionId: "s1", fondo: 100), usuarioId: "u1")
        almacen.guardarTerminal(TaquillaTerminal(id: "t1", nombre: "Caja 1"), organizacionId: "org1")
        let caja = TaquillaCaja(almacen: almacen)
        caja.configurar(usuario: cajero(), api: ApiClient())
        XCTAssertTrue(caja.abierta)
        XCTAssertFalse(caja.pedirApertura)
        XCTAssertEqual(caja.terminal?.id, "t1")
        XCTAssertTrue(caja.subtitulo.contains("Turno de Ana"))
    }

    func testOlvidarTurnoLoBorraDelTelefono() {
        let almacen = almacenNuevo("olvidar")
        almacen.guardarTurno(TaquillaTurnoLocal(sessionId: "s1", fondo: 100), usuarioId: "u1")
        let caja = TaquillaCaja(almacen: almacen)
        caja.configurar(usuario: cajero(), api: ApiClient())
        caja.olvidarTurno()
        XCTAssertFalse(caja.abierta)
        XCTAssertNil(almacen.turno(usuarioId: "u1"))
    }

    func testCuentaSinOrganizacionNoPuedeAbrirCaja() async {
        let caja = TaquillaCaja(almacen: almacenNuevo("sin-org"))
        let sinOrg = Usuario(id: "u9", email: "x@y.com", role: "SUPER_ADMIN")
        caja.configurar(usuario: sinOrg, api: ApiClient())
        let abierta = await caja.abrirCaja(fondo: 0)
        XCTAssertFalse(abierta)
        XCTAssertNotNil(caja.errorAbrir)
    }
}
