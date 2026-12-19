import XCTest
@testable import BlackTicket

// Pruebas de la ronda 6 del capataz (19-12-2026) para la taquilla. Lógica pura: no dibujan nada.
// (El archivo se llama «Ronda7» porque `TaquillaRonda6Tests` ya guarda la ronda anterior.)

// MARK: TQ5-01 · la cotización viaja con el canal y la forma de pago de la orden

final class TaqR7CotizacionCuerpoTests: XCTestCase {

    private func cuerpo(_ metodo: TaquillaMetodoPago) -> [String: Any] {
        return TaquillaCuerpos.cotizacion(
            eventId: "ev1", offerId: "o1", cantidad: 2, tipos: [:], codigoPromo: "", metodo: metodo
        )
    }

    func testEfectivoSeCotizaComoTaquillaYEfectivo() {
        let c = cuerpo(.efectivo)
        XCTAssertEqual(c["channel"] as? String, "TAQUILLA")
        XCTAssertEqual(c["paymentMethod"] as? String, "CASH")
    }

    func testTarjetaSeCotizaComoTaquillaYTarjeta() {
        let c = cuerpo(.tarjeta)
        XCTAssertEqual(c["channel"] as? String, "TAQUILLA")
        XCTAssertEqual(c["paymentMethod"] as? String, "CARD")
    }

    /// La orden mixta se crea como `CASH` con sus partes: se cotiza igual que el efectivo.
    func testMixtoSeCotizaComoLaOrdenMixta() {
        XCTAssertEqual(cuerpo(.mixto)["paymentMethod"] as? String, "CASH")
    }

    func testSinFormaDePagoSeCotizaComoEfectivo() {
        let c = TaquillaCuerpos.cotizacion(eventId: "ev1", offerId: "o1", cantidad: 1, tipos: [:])
        XCTAssertEqual(c["paymentMethod"] as? String, "CASH")
        XCTAssertEqual(c["channel"] as? String, "TAQUILLA")
    }

    /// La cotización y el cobro hablan de la misma forma de pago: lo que se cotiza es lo que el cobro manda.
    func testLaCotizacionYElCobroUsanLaMismaFormaDePago() {
        for metodo in TaquillaMetodoPago.deCobro {
            let venta = TaquillaVenta(eventId: "ev1", offerId: "o1", cantidad: 1, metodo: metodo, tipos: [:])
            let cotizado = cuerpo(metodo)["paymentMethod"] as? String
            let cobro = TaquillaCuerpos.cobro(
                terminalId: "t1", sessionId: "s1", cajeroId: "u1", venta: venta, clientSaleId: "id",
                recibido: nil, cambio: nil, comprador: TaquillaComprador(), pin: nil, motivo: nil, total: 500
            )
            let datos = cobro["checkoutData"] as? [String: Any]
            XCTAssertEqual(cotizado, datos?["paymentMethod"] as? String, "forma de pago \(metodo.etiqueta)")
            XCTAssertEqual(venta.metodoDeCotizacion, cotizado)
        }
    }

    func testElCuerpoDeCotizacionNuncaTraeElTotalDeOtroCanal() {
        // La app no manda totales ni cargos: solo qué se vende, por qué canal y con qué forma de pago.
        let c = cuerpo(.tarjeta)
        XCTAssertNil(c["total"])
        XCTAssertNil(c["fees"])
        XCTAssertNil(c["amount"])
    }
}

// MARK: TQ5-01 · la firma de la cotización cubre la forma de pago del servidor

final class TaqR7FirmaTests: XCTestCase {

    private func venta(_ metodo: TaquillaMetodoPago) -> TaquillaVenta {
        return TaquillaVenta(eventId: "ev1", offerId: "o1", cantidad: 2, metodo: metodo, tipos: [:])
    }

    func testEfectivoYMixtoComparteCotizacion() {
        XCTAssertEqual(venta(.efectivo).firmaCotizacion, venta(.mixto).firmaCotizacion)
    }

    func testLaTarjetaPideOtraCotizacion() {
        XCTAssertNotEqual(venta(.efectivo).firmaCotizacion, venta(.tarjeta).firmaCotizacion)
        XCTAssertNotEqual(venta(.mixto).firmaCotizacion, venta(.tarjeta).firmaCotizacion)
    }

    func testElMetodoDeCotizacionEsElQueRecibeLaOrden() {
        XCTAssertEqual(venta(.efectivo).metodoDeCotizacion, "CASH")
        XCTAssertEqual(venta(.mixto).metodoDeCotizacion, "CASH")
        XCTAssertEqual(venta(.tarjeta).metodoDeCotizacion, "CARD")
    }
}

// MARK: TQ5-01 · sin «+ cargos e IVA» cuando la taquilla no cobra cargo

final class TaqR7CargosAparteTests: XCTestCase {

    /// El caso real de la taquilla desde 54399dc: $500.00 de lista, $500.00 de total.
    func testTaquillaSinCargosNoSumaNada() {
        let c = TaquillaCotizacion(subtotal: 500, cargos: 0, impuestos: 0, total: 500, descuento: 0)
        XCTAssertFalse(c.sumaAparte)
    }

    /// El caso viejo de la web: $500.00 de lista, $50.00 de cargo y $8.00 de IVA, $558.00.
    func testLaWebSumaCargosEIva() {
        let c = TaquillaCotizacion(subtotal: 500, cargos: 50, impuestos: 8, total: 558, descuento: 0)
        XCTAssertTrue(c.sumaAparte)
    }

    /// Un IVA que ya viene dentro del precio de lista no es «más IVA».
    func testUnIvaIncluidoNoCuentaComoAparte() {
        let c = TaquillaCotizacion(subtotal: 500, cargos: 0, impuestos: 69, total: 500, descuento: 0)
        XCTAssertFalse(c.sumaAparte)
    }

    func testUnDescuentoNoEsUnCargo() {
        let c = TaquillaCotizacion(subtotal: 500, cargos: 0, impuestos: 0, total: 400, descuento: 100)
        XCTAssertFalse(c.sumaAparte)
    }
}

// MARK: TQ5-01 · textos del total confirmado

final class TaqR7TotalVerificadoTests: XCTestCase {

    func testElAvisoDeCambioDiceLaCifraQueHayQueCobrar() {
        let texto = TaquillaTotalVerificado.avisoDeCambio(antes: 558, ahora: 500)
        XCTAssertTrue(texto.contains(Formato.moneda(500)))
        XCTAssertTrue(texto.contains(Formato.moneda(558)))
        XCTAssertTrue(texto.contains("Cobra " + Formato.moneda(500)))
    }

    func testElTotalConfirmadoDiceDeDondeSale() {
        let texto = TaquillaTotalVerificado.confirmado(total: 1000)
        XCTAssertTrue(texto.contains("servidor"))
        XCTAssertTrue(texto.contains(Formato.moneda(1000)))
    }

    /// La hoja de tarjeta no enseña «Cobra $X en la terminal» mientras el total no esté confirmado.
    func testMientrasNoSeConfirmaNoSeDiceCuantoCobrarEnLaTerminal() {
        XCTAssertFalse(TaquillaTotalVerificado.esperaAntesDeCobrar.contains("$"))
        XCTAssertTrue(TaquillaTotalVerificado.esperaAntesDeCobrar.lowercased().contains("espera"))
    }
}

// MARK: TQ5-01 · el cierre de la venta sigue avisando si el total final difiere del confirmado

final class TaqR7CierreConTarjetaTests: XCTestCase {

    /// Con tarjeta, si el servidor registra otra cifra que la que se tecleó en la terminal, el aviso dice a cuánto
    /// ajustar el cobro (no «devuelve»: el cargo ya salió de la tarjeta).
    func testTarjetaConDiferenciaDiceAjustarLaTerminal() {
        let c = TaquillaCierreVenta.calcular(metodo: .tarjeta, totalCotizado: 558, totalFinal: 500, recibidoTexto: "")
        XCTAssertNil(c.cambio)
        XCTAssertEqual(
            c.aviso,
            "El total final fue \(Formato.moneda(500)) y no \(Formato.moneda(558)). "
                + "Ajusta el cobro de la terminal de tarjeta a \(Formato.moneda(500))."
        )
    }

    func testTarjetaSinDiferenciaNoAvisa() {
        let c = TaquillaCierreVenta.calcular(metodo: .tarjeta, totalCotizado: 500, totalFinal: 500, recibidoTexto: "")
        XCTAssertNil(c.aviso)
        XCTAssertEqual(c.totalFinal, 500, accuracy: 0.001)
    }

    func testMixtoConDiferenciaDiceAjustarElCobroMixto() {
        let c = TaquillaCierreVenta.calcular(metodo: .mixto, totalCotizado: 558, totalFinal: 500, recibidoTexto: "")
        XCTAssertTrue(c.aviso?.contains("cobro mixto") == true)
    }
}
