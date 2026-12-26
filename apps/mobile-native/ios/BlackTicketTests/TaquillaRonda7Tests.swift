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
            var venta = TaquillaVenta(eventId: "ev1", offerId: "o1", cantidad: 1, metodo: metodo, tipos: [:])
            // Un mixto de verdad lleva algo en efectivo: con $0 sería una venta con tarjeta.
            if metodo == .mixto { venta.efectivoMixto = 100 }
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

    /// Con precio por forma de pago cuestan distinto: al cambiar de una a otra se vuelve a pedir el total.
    func testEfectivoYMixtoNoComparteCotizacion() {
        XCTAssertNotEqual(venta(.efectivo).firmaCotizacion, venta(.mixto).firmaCotizacion)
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

    /// Un IVA que ya viene dentro del precio de lista (se reporta pero el total no lo suma) no es «más IVA».
    func testUnIvaIncluidoNoCuentaComoAparte() {
        let c = TaquillaCotizacion(subtotal: 500, cargos: 0, impuestos: 69, total: 500, descuento: 0)
        XCTAssertFalse(c.sumaAparte)
    }

    /// Solo IVA que el total sí suma: es «más IVA».
    func testUnIvaQueSeSumaSiCuentaComoAparte() {
        let c = TaquillaCotizacion(subtotal: 500, cargos: 0, impuestos: 80, total: 580, descuento: 0)
        XCTAssertTrue(c.sumaAparte)
    }

    func testUnDescuentoNoEsUnCargo() {
        let c = TaquillaCotizacion(subtotal: 500, cargos: 0, impuestos: 0, total: 400, descuento: 100)
        XCTAssertFalse(c.sumaAparte)
    }

    /// El servidor entrega el subtotal ya sin el descuento: $500 con $100 de descuento = subtotal $400, y sus cargos suben el total.
    func testUnDescuentoConCargosSigueDiciendoQueHayCargos() {
        let c = TaquillaCotizacion(subtotal: 400, cargos: 40, impuestos: 6.4, total: 446.4, descuento: 100)
        XCTAssertTrue(c.sumaAparte)
    }
}

// MARK: TQ5-01 · textos del total confirmado

final class TaqR7TotalVerificadoTests: XCTestCase {

    func testElAvisoDeCambioDiceLasDosCifrasYQueNoSeTocoLaTerminal() {
        let texto = TaquillaTotalVerificado.avisoDeCambio(antes: 558, ahora: 500, enTerminal: 500)
        XCTAssertTrue(texto.contains("ahora son " + Formato.moneda(500)), texto)
        XCTAssertTrue(texto.contains(Formato.moneda(558)))
        XCTAssertTrue(texto.contains("No se tocó la terminal"), texto)
        XCTAssertFalse(texto.contains("Cobra "), texto)
    }

    /// En pago mixto a la terminal solo le toca la parte de tarjeta: nunca se le pide cobrar el total completo.
    func testEnMixtoElAvisoPideSoloLaParteDeTarjeta() {
        let texto = TaquillaTotalVerificado.avisoDeCambio(antes: 1000, ahora: 1050, enTerminal: 750, esParteDeTarjeta: true)
        XCTAssertTrue(texto.contains(Formato.moneda(1050)), texto)
        XCTAssertTrue(texto.contains("En tarjeta van " + Formato.moneda(750)), texto)
        XCTAssertFalse(texto.contains("Cobra "), texto)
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

    func testSiElTotalCambiaEntreConfirmarYEnviarSeDiceLaNuevaCifra() {
        let texto = TaquillaTotalVerificado.cambioMientrasConfirmaba(esperado: 500, ahora: 558)
        XCTAssertTrue(texto.contains(Formato.moneda(558)), texto)
        XCTAssertTrue(texto.contains(Formato.moneda(500)), texto)
        XCTAssertTrue(texto.contains("No se registró nada"), texto)
    }

    /// El botón de confirmar no enseña ninguna cifra mientras se confirma.
    func testElBotonMientrasSeConfirmaNoLlevaCifra() {
        XCTAssertFalse(TaquillaTotalVerificado.botonConfirmando.contains("$"))
    }
}

// MARK: TQ5-01 · el modelo exige la confirmación con tarjeta y mixto

@MainActor
final class TaqR7ModeloTests: XCTestCase {

    func testEfectivoYCortesiaNoPidenConfirmacion() {
        let modelo = TaquillaVenderModelo()
        XCTAssertFalse(modelo.exigeTotalVerificado)
        XCTAssertTrue(modelo.totalVerificado)
    }

    func testTarjetaYMixtoPidenConfirmacionYSinVentaNoLaTienen() {
        let modelo = TaquillaVenderModelo()
        modelo.elegirMetodo(.tarjeta)
        XCTAssertTrue(modelo.exigeTotalVerificado)
        XCTAssertFalse(modelo.totalVerificado)
        modelo.elegirMetodo(.mixto)
        XCTAssertTrue(modelo.exigeTotalVerificado)
        XCTAssertFalse(modelo.totalVerificado)
    }

    /// Sin venta armada no hay nada que confirmar: se dice, no se queda en «Espera…» sin salida.
    func testSinVentaLaConfirmacionFallaConUnMensaje() async {
        let modelo = TaquillaVenderModelo()
        modelo.elegirMetodo(.tarjeta)
        let bien = await modelo.verificarTotalParaTerminal()
        XCTAssertFalse(bien)
        XCTAssertEqual(modelo.errorVerificacion, TaquillaTotalVerificado.sinVenta)
        XCTAssertFalse(modelo.totalVerificado)
    }

    /// Al cancelar el cobro la confirmación se descarta: al reabrir la hoja se pide otra.
    func testCancelarElCobroDescartaLaConfirmacionYSuError() async {
        let modelo = TaquillaVenderModelo()
        modelo.elegirMetodo(.tarjeta)
        _ = await modelo.verificarTotalParaTerminal()
        XCTAssertNotNil(modelo.errorVerificacion)
        modelo.cancelarCobro()
        XCTAssertNil(modelo.errorVerificacion)
        XCTAssertFalse(modelo.totalVerificado)
    }

    func testUnaConfirmacionVencePronto() {
        XCTAssertGreaterThan(TaquillaVenderModelo.vigenciaDelTotal, TaquillaVenderModelo.cadaCuantoSeConfirma)
        XCTAssertLessThanOrEqual(TaquillaVenderModelo.vigenciaDelTotal, 180)
    }

    func testNingunaZonaDiceCargosHastaQueSuCotizacionLosTraiga() {
        let modelo = TaquillaVenderModelo()
        XCTAssertTrue(modelo.cargosPorOferta.isEmpty)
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
