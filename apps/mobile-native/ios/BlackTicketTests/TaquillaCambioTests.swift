import XCTest
@testable import BlackTicket

// Cambio de boletos en la taquilla (`POST taquilla/exchange`): el cuerpo que se manda, lo que devuelve el servidor, la diferencia de
// dinero y los avisos. Lógica pura: no dibuja nada ni toca la red.

private func errorDelServidor(_ codigo: Int, _ mensaje: String) -> ApiError {
    return ApiError(
        codigo: codigo, mensaje: mensaje, mensajeServidor: mensaje, razon: nil, codigoError: nil,
        reintentarEnSegundos: nil, cuerpo: nil
    )
}

final class TaquillaCambioDeBoletosTests: XCTestCase {

    func testElCuerpoLlevaLoQueElServidorPide() {
        let cuerpo = TaquillaCuerpos.cambio(
            orderId: "o-1", sessionId: "s-1", terminalId: "t-1", ofertaId: "of-2", cantidad: 3, pago: .tarjeta, pin: "1234"
        )
        XCTAssertEqual(cuerpo["orderId"] as? String, "o-1")
        XCTAssertEqual(cuerpo["sessionId"] as? String, "s-1")
        XCTAssertEqual(cuerpo["terminalId"] as? String, "t-1")
        XCTAssertEqual(cuerpo["newOfferId"] as? String, "of-2")
        XCTAssertEqual(cuerpo["quantity"] as? Int, 3)
        XCTAssertEqual(cuerpo["paymentMethod"] as? String, "CARD")
        XCTAssertEqual(cuerpo["managerPin"] as? String, "1234")
        // El cajero lo pone el servidor con la sesión: no viaja.
        XCTAssertNil(cuerpo["cashierId"])
    }

    func testElPagoSoloEsEfectivoOTarjeta() {
        XCTAssertEqual(TaquillaPagoCambio.efectivo.rawValue, "CASH")
        XCTAssertEqual(TaquillaPagoCambio.tarjeta.rawValue, "CARD")
        XCTAssertEqual(TaquillaPagoCambio.inicial(paraMetodo: "Tarjeta"), .tarjeta)
        XCTAssertEqual(TaquillaPagoCambio.inicial(paraMetodo: "Efectivo"), .efectivo)
        XCTAssertEqual(TaquillaPagoCambio.inicial(paraMetodo: "Mixto"), .efectivo)
        XCTAssertEqual(TaquillaPagoCambio.inicial(paraMetodo: nil), .efectivo)
    }

    func testDecodificaLaOrdenNuevaYLaDiferencia() throws {
        let datos = Data("""
        {"orderId":"o-2","publicId":"ORD2NEW","shareUrl":"https://boletera.test/orders/ORD2NEW?t=abc","total":1200,
         "quantity":2,"paymentMethod":"CASH","exchangedFrom":"ORD1OLD","previousTotal":1000,"delta":200}
        """.utf8)
        let hecho = try JSONDecoder().decode(TaquillaCambioHecho.self, from: datos)
        XCTAssertEqual(hecho.nueva.orderId, "o-2")
        XCTAssertEqual(hecho.nueva.folio, "ORD2NEW")
        XCTAssertEqual(hecho.nueva.boletos, 2)
        XCTAssertEqual(hecho.nueva.total, 1200, accuracy: 0.001)
        XCTAssertEqual(hecho.nueva.shareUrl, "https://boletera.test/orders/ORD2NEW?t=abc")
        XCTAssertEqual(hecho.folioAnterior, "ORD1OLD")
        XCTAssertEqual(hecho.totalAnterior, 1000, accuracy: 0.001)
        XCTAssertEqual(hecho.diferencia, 200, accuracy: 0.001)
    }

    func testSinDeltaLaDiferenciaSeCalculaConLosTotales() throws {
        let datos = Data(#"{"orderId":"o-3","publicId":"ORD3","total":"800.00","previousTotal":"1000.00"}"#.utf8)
        let hecho = try JSONDecoder().decode(TaquillaCambioHecho.self, from: datos)
        XCTAssertEqual(hecho.diferencia, -200, accuracy: 0.001)
    }

    func testLaDiferenciaIgnoraLosCentavosSueltos() {
        XCTAssertEqual(TaquillaCambioReglas.diferencia(nuevo: 1200, anterior: 1000), 200, accuracy: 0.001)
        XCTAssertEqual(TaquillaCambioReglas.diferencia(nuevo: 800, anterior: 1000), -200, accuracy: 0.001)
        XCTAssertEqual(TaquillaCambioReglas.diferencia(nuevo: 1000.001, anterior: 1000), 0, accuracy: 0.0001)
        XCTAssertEqual(TaquillaCambioReglas.diferencia(nuevo: 1000, anterior: 1000), 0, accuracy: 0.0001)
    }

    func testElTextoDiceSiSeCobraSeDevuelveOSeQuedaIgual() {
        let cobra = TaquillaCambioReglas.textoDeDiferencia(200, pago: .efectivo)
        XCTAssertTrue(cobra.hasPrefix("Cobra"))
        XCTAssertTrue(cobra.contains("efectivo"))
        let devuelve = TaquillaCambioReglas.textoDeDiferencia(-200, pago: .efectivo)
        XCTAssertTrue(devuelve.hasPrefix("Devuelve"))
        XCTAssertTrue(devuelve.contains("efectivo"))
        let conTarjeta = TaquillaCambioReglas.textoDeDiferencia(-200, pago: .tarjeta)
        XCTAssertTrue(conTarjeta.contains("terminal del banco"))
        XCTAssertTrue(TaquillaCambioReglas.textoDeDiferencia(0, pago: .efectivo).hasPrefix("Sin diferencia"))
        XCTAssertEqual(TaquillaCambioReglas.rotuloDeDiferencia(200), "A cobrar")
        XCTAssertEqual(TaquillaCambioReglas.rotuloDeDiferencia(-1), "A devolver")
        XCTAssertEqual(TaquillaCambioReglas.rotuloDeDiferencia(0), "Diferencia")
    }

    func testSoloSePuedeConfirmarConAlgoNuevoPinCompletoYTotalCotizado() {
        // Misma zona y misma cantidad: no hay nada que cambiar.
        XCTAssertFalse(
            TaquillaCambioReglas.puedeConfirmar(
                ofertaId: "a", ofertaActualId: "a", cantidad: 2, cantidadActual: 2, pin: "1234", cotizado: true))
        // Otra zona.
        XCTAssertTrue(
            TaquillaCambioReglas.puedeConfirmar(
                ofertaId: "b", ofertaActualId: "a", cantidad: 2, cantidadActual: 2, pin: "1234", cotizado: true))
        // Misma zona, otra cantidad.
        XCTAssertTrue(
            TaquillaCambioReglas.puedeConfirmar(
                ofertaId: "a", ofertaActualId: "a", cantidad: 3, cantidadActual: 2, pin: "1234", cotizado: true))
        // PIN corto.
        XCTAssertFalse(
            TaquillaCambioReglas.puedeConfirmar(
                ofertaId: "b", ofertaActualId: "a", cantidad: 2, cantidadActual: 2, pin: "12", cotizado: true))
        // Sin total nuevo todavía.
        XCTAssertFalse(
            TaquillaCambioReglas.puedeConfirmar(
                ofertaId: "b", ofertaActualId: "a", cantidad: 2, cantidadActual: 2, pin: "1234", cotizado: false))
        // Sin zona elegida.
        XCTAssertFalse(
            TaquillaCambioReglas.puedeConfirmar(
                ofertaId: nil, ofertaActualId: "a", cantidad: 2, cantidadActual: 2, pin: "1234", cotizado: true))
    }

    func testLosAvisosEstanEnEspanolYSinSenalNoPromete() {
        XCTAssertTrue(
            TaquillaCambioReglas.aviso(errorDelServidor(400, "Can only void sales from the current shift")).contains("turno"))
        XCTAssertTrue(
            TaquillaCambioReglas.aviso(errorDelServidor(403, "Order belongs to another cashier")).contains("otro cajero"))
        XCTAssertTrue(
            TaquillaCambioReglas.aviso(errorDelServidor(400, "Completed order required")).contains("ya no se puede cambiar"))
        let sinSenal = TaquillaCambioReglas.aviso(errorDelServidor(0, "offline"))
        XCTAssertTrue(sinSenal.contains("Corte"))
        XCTAssertTrue(sinSenal.contains("puede que el cambio sí se haya hecho"))
        XCTAssertEqual(
            TaquillaCambioReglas.aviso(errorDelServidor(500, "boom")), "El servidor no responde. Inténtalo en un momento.")
    }
}
