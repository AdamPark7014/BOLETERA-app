import XCTest
@testable import BlackTicket

// Pruebas de la ronda 5 del capataz (18-12-2026) para la taquilla. Lógica pura: no dibujan nada.

// MARK: TQ4-01 · un solo total de verdad, cambio real y aviso con la cifra

final class TaquillaCierreVentaTests: XCTestCase {

    /// El caso de la captura: se cotizó $558.00, el servidor cobró $500.00 y la persona pagó «exacto» (campo vacío).
    func testEfectivoExactoConTotalFinalMasBajoDevuelveLaDiferencia() {
        let c = TaquillaCierreVenta.calcular(
            metodo: .efectivo, totalCotizado: 558, totalFinal: 500, recibidoTexto: ""
        )
        XCTAssertEqual(c.totalFinal, 500, accuracy: 0.001)
        XCTAssertEqual(c.entregado ?? -1, 558, accuracy: 0.001)
        XCTAssertEqual(c.cambio ?? -1, 58, accuracy: 0.001, "El cambio es lo entregado menos el total final, no $0.00")
        XCTAssertEqual(c.falta, 0, accuracy: 0.001)
        XCTAssertEqual(
            c.aviso,
            "El total final fue \(Formato.moneda(500)) y no \(Formato.moneda(558)). "
                + "Recibiste \(Formato.moneda(558)): devuelve \(Formato.moneda(58))."
        )
    }

    func testEfectivoConBilleteTecleadoDevuelveTodoElCambioContraElTotalFinal() {
        let c = TaquillaCierreVenta.calcular(
            metodo: .efectivo, totalCotizado: 558, totalFinal: 500, recibidoTexto: "600"
        )
        XCTAssertEqual(c.entregado ?? -1, 600, accuracy: 0.001)
        XCTAssertEqual(c.cambio ?? -1, 100, accuracy: 0.001)
        XCTAssertTrue(c.aviso?.contains("devuelve \(Formato.moneda(100))") == true)
    }

    func testSinDiferenciaNoHayAvisoYElCambioEsElDeSiempre() {
        let c = TaquillaCierreVenta.calcular(
            metodo: .efectivo, totalCotizado: 500, totalFinal: 500, recibidoTexto: "600"
        )
        XCTAssertNil(c.aviso)
        XCTAssertEqual(c.cambio ?? -1, 100, accuracy: 0.001)
    }

    func testPagoJustoSinDiferenciaDaCambioCeroYSinAviso() {
        let c = TaquillaCierreVenta.calcular(
            metodo: .efectivo, totalCotizado: 500, totalFinal: 500, recibidoTexto: ""
        )
        XCTAssertNil(c.aviso)
        XCTAssertEqual(c.cambio ?? -1, 0, accuracy: 0.001)
    }

    func testSiElTotalFinalSaleMasAltoElAvisoDiceCuantoFalta() {
        let c = TaquillaCierreVenta.calcular(
            metodo: .efectivo, totalCotizado: 500, totalFinal: 558, recibidoTexto: ""
        )
        XCTAssertEqual(c.cambio ?? -1, 0, accuracy: 0.001)
        XCTAssertEqual(c.falta, 58, accuracy: 0.001)
        XCTAssertTrue(c.aviso?.contains("faltan \(Formato.moneda(58)) por cobrar") == true)
    }

    func testConTarjetaElAvisoPideAjustarLaTerminalYNoHayCambio() {
        let c = TaquillaCierreVenta.calcular(
            metodo: .tarjeta, totalCotizado: 558, totalFinal: 500, recibidoTexto: ""
        )
        XCTAssertNil(c.cambio)
        XCTAssertNil(c.entregado)
        XCTAssertTrue(c.aviso?.contains("terminal de tarjeta") == true)
        XCTAssertTrue(c.aviso?.contains(Formato.moneda(500)) == true)
    }

    func testMixtoConDiferenciaPideAjustarElCobro() {
        let c = TaquillaCierreVenta.calcular(
            metodo: .mixto, totalCotizado: 558, totalFinal: 500, recibidoTexto: ""
        )
        XCTAssertNil(c.cambio)
        XCTAssertTrue(c.aviso?.contains("cobro mixto") == true)
    }

    func testCortesiaNuncaAvisaDeDiferencia() {
        let c = TaquillaCierreVenta.calcular(
            metodo: .cortesia, totalCotizado: 558, totalFinal: 0, recibidoTexto: ""
        )
        XCTAssertNil(c.aviso)
        XCTAssertNil(c.cambio)
    }

    func testUnaDiferenciaDeUnCentavoDeRedondeoNoAvisa() {
        let c = TaquillaCierreVenta.calcular(
            metodo: .efectivo, totalCotizado: 558.004, totalFinal: 558.00, recibidoTexto: ""
        )
        XCTAssertNil(c.aviso)
    }
}

// MARK: TQ4-01 · la cotización pide el mismo canal con el que se cobra

final class TaquillaCotizacionCanalTests: XCTestCase {

    func testLaCotizacionViajaConElCanalTaquilla() {
        let cuerpo = TaquillaCuerpos.cotizacion(eventId: "ev1", offerId: "o1", cantidad: 2, tipos: [:])
        XCTAssertEqual(cuerpo["channel"] as? String, "TAQUILLA")
        XCTAssertEqual(cuerpo["eventId"] as? String, "ev1")
    }
}

// MARK: TQ4-05 · con «Otro monto» y el campo vacío faltan $total

final class TaquillaOtroMontoVacioTests: XCTestCase {

    func testOtroMontoSinEscribirNadaDiceFaltaTodo() {
        let c = TaquillaDinero.calcularCambioVista(total: 558, recibidoTexto: "", otroMonto: true)
        XCTAssertFalse(c.suficiente)
        XCTAssertEqual(c.falta, 558, accuracy: 0.001)
        XCTAssertEqual(c.recibido, 0, accuracy: 0.001)
        XCTAssertEqual(c.cambio, 0, accuracy: 0.001)
    }

    func testEnEfectivoNormalElCampoVacioSigueSiendoExacto() {
        let c = TaquillaDinero.calcularCambioVista(total: 558, recibidoTexto: "", otroMonto: false)
        XCTAssertTrue(c.suficiente)
        XCTAssertEqual(c.cambio, 0, accuracy: 0.001)
        XCTAssertEqual(c, TaquillaDinero.calcularCambio(total: 558, recibidoTexto: ""))
    }

    func testOtroMontoConUnMontoEscritoHaceLaCuentaDeSiempre() {
        XCTAssertEqual(
            TaquillaDinero.calcularCambioVista(total: 558, recibidoTexto: "600", otroMonto: true),
            TaquillaDinero.calcularCambio(total: 558, recibidoTexto: "600")
        )
        let corto = TaquillaDinero.calcularCambioVista(total: 558, recibidoTexto: "500", otroMonto: true)
        XCTAssertEqual(corto.falta, 58, accuracy: 0.001)
    }
}
