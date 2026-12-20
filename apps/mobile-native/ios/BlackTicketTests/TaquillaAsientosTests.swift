import XCTest
@testable import BlackTicket

// Ola 2 · T7: asiento exacto en taquilla. Lógica pura: lo que se manda al servidor y lo que se dice. El dibujo del plano es el del
// comprador y ya tiene sus pruebas (`Mapa*Tests`).

private func asiento(_ id: String, zona: String = "o1", fila: String = "A", numero: String = "1") -> AsientoElegido {
    return AsientoElegido(id: id, ofertaId: zona, zona: "Platea", fila: fila, numero: numero, palco: 0, x: 0, y: 0)
}

private func ventaConAsientos(_ ids: [String], metodo: TaquillaMetodoPago = .efectivo) -> TaquillaVenta {
    var venta = TaquillaVenta(eventId: "ev1", offerId: "o1", cantidad: max(1, ids.count), metodo: metodo, tipos: [:])
    venta.asientos = ids
    return venta
}

final class TaquillaAsientosTests: XCTestCase {

    // MARK: Apartar

    func testApartarConAsientosManda_seatIds_YNoLaCantidad() {
        let c = TaquillaApartados.cuerpoApartar(
            terminalId: "t1", sessionId: "s1", eventId: "ev1", offerId: "o1", cantidad: 2, asientos: ["a1", "a2"]
        )
        XCTAssertEqual(c["seatIds"] as? [String], ["a1", "a2"])
        XCTAssertNil(c["quantity"])
        XCTAssertEqual(c["offerId"] as? String, "o1")
        XCTAssertEqual(c["terminalId"] as? String, "t1")
    }

    func testApartarSinAsientosSigueMandandoLaCantidad() {
        let c = TaquillaApartados.cuerpoApartar(
            terminalId: "t1", sessionId: "s1", eventId: "ev1", offerId: "o1", cantidad: 3
        )
        XCTAssertEqual(c["quantity"] as? Int, 3)
        XCTAssertNil(c["seatIds"])
    }

    func testElTextoDeOcupadoHablaDelPlanoSoloConAsientos() {
        XCTAssertTrue(TaquillaApartados.textoOcupado(cantidad: 1, conAsientos: true).contains("plano"))
        XCTAssertTrue(TaquillaApartados.textoOcupado(cantidad: 2, conAsientos: true).contains("plano"))
        XCTAssertFalse(TaquillaApartados.textoOcupado(cantidad: 2).contains("plano"))
    }

    // MARK: Cobrar

    func testElCobroLlevaLosAsientosElegidos() {
        let cuerpo = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "u1", venta: ventaConAsientos(["a1", "a2"]), clientSaleId: "id",
            recibido: nil, cambio: nil, comprador: TaquillaComprador(), pin: nil, motivo: nil, total: 500,
            holdIds: ["h1", "h2"]
        )
        let datos = cuerpo["checkoutData"] as? [String: Any]
        XCTAssertEqual(datos?["seatIds"] as? [String], ["a1", "a2"])
        XCTAssertEqual(datos?["holdIds"] as? [String], ["h1", "h2"])
        XCTAssertEqual(datos?["quantity"] as? Int, 2)
    }

    func testElCobroSinAsientosNoLlevaSeatIds() {
        let cuerpo = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "u1", venta: ventaConAsientos([]), clientSaleId: "id",
            recibido: nil, cambio: nil, comprador: TaquillaComprador(), pin: nil, motivo: nil, total: 500
        )
        XCTAssertNil((cuerpo["checkoutData"] as? [String: Any])?["seatIds"])
    }

    func testOtrosAsientosSonOtraVenta() {
        let a = ventaConAsientos(["a1", "a2"])
        let b = ventaConAsientos(["a1", "a3"])
        let mismos = ventaConAsientos(["a2", "a1"])
        XCTAssertNotEqual(a.firma, b.firma, "otros asientos no pueden compartir el clientSaleId")
        XCTAssertEqual(a.firma, mismos.firma, "los mismos asientos en otro orden son la misma venta")
        XCTAssertEqual(a.firmaCotizacion, b.firmaCotizacion, "el total de la zona no depende de qué asientos son")
    }

    // MARK: Sin señal

    func testUnaVentaConAsientosNoSeGuardaSinSenal() {
        XCTAssertEqual(TaquillaSinSenal.razonQueNoPuede(ventaConAsientos(["a1"])), TaquillaAsientos.sinSenal)
        XCTAssertNil(TaquillaSinSenal.razonQueNoPuede(ventaConAsientos([])))
    }

    // MARK: Zona y plano

    func testLaOfertaDeTaquillaTraeSuZonaYPasaAlPlano() throws {
        let json = #"{"id":"o1","name":"Platea alta","zone":"platea-alta","basePrice":850,"remainingQuantity":40,"isAvailable":true}"#
        let o = try JSONDecoder().decode(TaquillaOferta.self, from: Data(json.utf8))
        XCTAssertEqual(o.zona, "platea-alta")
        let plano = o.paraElPlano
        XCTAssertEqual(plano.id, "o1")
        XCTAssertEqual(plano.zone, "platea-alta", "el plano une cada sección con su oferta por `zone`")
        XCTAssertEqual(plano.basePrice, 850, accuracy: 0.001)
        XCTAssertEqual(plano.allInPrice, 850, accuracy: 0.001)
        XCTAssertEqual(plano.remainingQuantity, 40)
        XCTAssertFalse(plano.agotada)
    }

    func testUnaOfertaSinZonaNoRompeNada() throws {
        let json = #"{"id":"o2","name":"General","basePrice":300}"#
        let o = try JSONDecoder().decode(TaquillaOferta.self, from: Data(json.utf8))
        XCTAssertNil(o.zona)
        XCTAssertNil(o.paraElPlano.zone)
    }

    // MARK: Selección

    func testLosIdsNoSeRepitenYConservanElOrden() {
        let lista = [asiento("a2"), asiento("a1"), asiento("a2")]
        XCTAssertEqual(TaquillaAsientos.ids(lista), ["a2", "a1"])
    }

    func testSoloQuedanLosAsientosDeLaZonaElegida() {
        let lista = [asiento("a1", zona: "o1"), asiento("b1", zona: "o2")]
        XCTAssertEqual(TaquillaAsientos.deLaZona(lista, ofertaId: "o2").map { $0.id }, ["b1"])
        XCTAssertTrue(TaquillaAsientos.deLaZona(lista, ofertaId: "o9").isEmpty)
    }

    func testElMaximoSigueLosLugaresLibresHastaNoventaYNueve() {
        XCTAssertEqual(TaquillaAsientos.maximo(libres: 12), 12)
        XCTAssertEqual(TaquillaAsientos.maximo(libres: 500), 99)
        XCTAssertEqual(TaquillaAsientos.maximo(libres: nil), 99)
        XCTAssertEqual(TaquillaAsientos.maximo(libres: 0), 0)
    }

    func testLosTextosSonCortosYEnEspanol() {
        XCTAssertEqual(TaquillaAsientos.titulo(cantidad: 1), "1 asiento")
        XCTAssertEqual(TaquillaAsientos.titulo(cantidad: 3), "3 asientos")
        let resumen = TaquillaAsientos.resumen([asiento("a1", fila: "A", numero: "1"), asiento("a2", fila: "A", numero: "2")])
        XCTAssertTrue(resumen.contains("A"), resumen)
    }
}
