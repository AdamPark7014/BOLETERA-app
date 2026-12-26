import XCTest
@testable import BlackTicket

/// El ensayo del cobro (25-12-2026): el mismo contrato que la API, la web y Android (`CONTRATO-ENSAYO.md`).
final class TaquillaEnsayoTests: XCTestCase {

    private var mixta: TaquillaVenta {
        var venta = TaquillaVenta(eventId: "ev1", offerId: "of1", cantidad: 2, metodo: .mixto, tipos: [:])
        venta.efectivoMixto = 240
        return venta
    }

    func testElEnsayoDelMixtoVaMarcadoSinEfectivoPartesNiClave() {
        let cuerpo = TaquillaEnsayo.cuerpo(
            terminalId: "t1", sessionId: "s1", cajeroId: "c1", venta: mixta, comprador: TaquillaComprador(),
            holdIds: ["h1", "h2"]
        )
        let datos = cuerpo["checkoutData"] as? [String: Any]
        XCTAssertEqual(datos?["mixed"] as? Bool, true)
        XCTAssertEqual(datos?["paymentMethod"] as? String, "CASH")
        XCTAssertEqual(datos?["holdIds"] as? [String], ["h1", "h2"])
        for sobra in ["clientSaleId", "cashReceived", "paymentParts", "expectedTotal", "totalEnsayado"] {
            XCTAssertNil(datos?[sobra], sobra)
        }
    }

    /// La regla del servidor: mandan las partes con dinero (dos = mixto, una = su forma); sin partes, `mixed`.
    private func formaSegunServidor(_ datos: [String: Any]) -> String {
        let todas: [[String: Any]] = (datos["paymentParts"] as? [[String: Any]]) ?? []
        let partes = todas.filter { (($0["amount"] as? Double) ?? 0) > 0 }
        if partes.count >= 2 { return "MIXED" }
        if partes.count == 1 { return (partes[0]["method"] as? String) ?? "" }
        if datos["mixed"] as? Bool == true { return "MIXED" }
        return (datos["paymentMethod"] as? String) ?? ""
    }

    private func ensayoDe(_ venta: TaquillaVenta) -> [String: Any] {
        let cuerpo = TaquillaEnsayo.cuerpo(
            terminalId: "t1", sessionId: "s1", cajeroId: "c1", venta: venta, comprador: TaquillaComprador(), holdIds: ["h1"]
        )
        return (cuerpo["checkoutData"] as? [String: Any]) ?? [:]
    }

    private func cobroDe(_ venta: TaquillaVenta, total: Double) -> [String: Any] {
        let cuerpo = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "c1", venta: venta, clientSaleId: "v1", recibido: nil, cambio: nil,
            comprador: TaquillaComprador(), pin: nil, motivo: nil, total: total, holdIds: ["h1"], totalEsperado: total,
            totalEnsayado: total
        )
        return (cuerpo["checkoutData"] as? [String: Any]) ?? [:]
    }

    private func conMetodo(_ metodo: TaquillaMetodoPago) -> TaquillaVenta {
        var venta = TaquillaVenta(eventId: "ev1", offerId: "of1", cantidad: 2, metodo: metodo, tipos: [:])
        if metodo == .mixto { venta.efectivoMixto = 240 }
        return venta
    }

    func testConPrecioPorFormaDePagoLoEnsayadoYLoCobradoSonLaMismaForma() {
        for (metodo, forma) in [(TaquillaMetodoPago.mixto, "MIXED"), (.efectivo, "CASH"), (.tarjeta, "CARD")] {
            XCTAssertEqual(formaSegunServidor(ensayoDe(conMetodo(metodo))), forma)
            XCTAssertEqual(formaSegunServidor(cobroDe(conMetodo(metodo), total: 500)), forma)
        }
        XCTAssertNil(ensayoDe(conMetodo(.efectivo))["mixed"])
        XCTAssertEqual(cobroDe(conMetodo(.mixto), total: 500)["mixed"] as? Bool, true)
    }

    func testUnaParteEnCeroYaNoEsMixto() {
        var sinEfectivo = mixta
        sinEfectivo.efectivoMixto = 0
        let soloTarjeta = (TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "c1", venta: sinEfectivo, clientSaleId: "v1", recibido: 0, cambio: 0,
            comprador: TaquillaComprador(), pin: nil, motivo: nil, total: 300
        )["checkoutData"] as? [String: Any]) ?? [:]
        XCTAssertEqual(soloTarjeta["paymentMethod"] as? String, "CARD")
        XCTAssertEqual((soloTarjeta["paymentParts"] as? [[String: Any]])?.count, 1)
        XCTAssertEqual((soloTarjeta["paymentParts"] as? [[String: Any]])?.first?["method"] as? String, "CARD")
        XCTAssertNil(soloTarjeta["cashReceived"])
        XCTAssertNil(soloTarjeta["mixed"])
        // Y uno que el efectivo tecleado cubre entero es efectivo.
        let soloEfectivo = cobroDe(mixta, total: 200)
        XCTAssertEqual(soloEfectivo["paymentMethod"] as? String, "CASH")
        XCTAssertEqual((soloEfectivo["paymentParts"] as? [[String: Any]])?.count, 1)
        XCTAssertEqual((soloEfectivo["paymentParts"] as? [[String: Any]])?.first?["amount"] as? Double, 200)
    }

    func testPasarDeEfectivoAMixtoConLaHojaAbiertaVuelveAPedirElTotal() {
        XCTAssertNotEqual(conMetodo(.efectivo).firmaCotizacion, conMetodo(.mixto).firmaCotizacion)
        XCTAssertNotEqual(conMetodo(.tarjeta).firmaCotizacion, conMetodo(.mixto).firmaCotizacion)
        // La cotización del carrito sigue igual: el mixto se pregunta como efectivo.
        XCTAssertEqual(conMetodo(.mixto).metodoDeCotizacion, "CASH")
    }

    private func noEncontrado(_ mensaje: String) -> ApiError {
        return ApiError(
            codigo: 404, mensaje: mensaje, mensajeServidor: mensaje, razon: "Not Found", codigoError: "Not Found",
            reintentarEnSegundos: nil, cuerpo: nil
        )
    }

    func testSoloUnaRutaQueNoExisteCaeAlRespaldo() {
        let sinRuta = noEncontrado("Cannot POST /api/v1/taquilla/checkout/ensayo")
        let deNegocio = noEncontrado("Función no encontrada")
        XCTAssertTrue(TaquillaEnsayo.rutaInexistente(sinRuta))
        XCTAssertFalse(TaquillaEnsayo.rutaInexistente(deNegocio))
        XCTAssertFalse(TaquillaEnsayo.rutaInexistente(ApiError.sinConexion))
        XCTAssertNil(TaquillaEnsayo.motivoSinApartado(sinRuta))
        XCTAssertNotNil(TaquillaEnsayo.motivoSinApartado(deNegocio))
        // Con `code` nunca es un servidor anterior: se enseña y no se abre la terminal.
        let cuerpo = "{\"statusCode\":404,\"code\":\"TERMINAL_NOT_FOUND\",\"message\":\"Terminal no encontrada\"}"
        let conCodigo = ApiError.desde(codigo: 404, cuerpo: Data(cuerpo.utf8))
        XCTAssertFalse(TaquillaEnsayo.rutaInexistente(conCodigo))
        XCTAssertEqual(TaquillaEnsayo.mensaje(conCodigo), "Terminal no encontrada")
        XCTAssertEqual(TaquillaEnsayo.motivoSinApartado(conCodigo), "Terminal no encontrada. No se cobró.")
    }

    func testElCobroLlevaTotalEnsayadoYLaVentaSinSenalNo() {
        let cuerpo = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "c1", venta: mixta, clientSaleId: "v1", recibido: 240, cambio: 0,
            comprador: TaquillaComprador(), pin: nil, motivo: nil, total: 540, holdIds: ["h1"], totalEsperado: 540,
            totalEnsayado: 540
        )
        XCTAssertEqual((cuerpo["checkoutData"] as? [String: Any])?["totalEnsayado"] as? Double, 540)
        let sinRed = TaquillaEnsayo.sinEnsayo(cuerpo)["checkoutData"] as? [String: Any]
        XCTAssertNil(sinRed?["totalEnsayado"])
        XCTAssertEqual(sinRed?["expectedTotal"] as? Double, 540)
    }

    func testParaCobrarSoloViajaCuandoLaTerminalVaAAbrirse() {
        XCTAssertNil(TaquillaApartados.cuerpoRenovar(sessionId: "s1", ids: ["h1"])["paraCobrar"])
        XCTAssertEqual(
            TaquillaApartados.cuerpoRenovar(sessionId: "s1", ids: ["h1"], paraCobrar: true)["paraCobrar"] as? Bool, true
        )
    }

    func testSinRespuestaDelServidorNoSeTocaLaTerminal() {
        XCTAssertEqual(TaquillaEnsayo.mensaje(ApiError.sinConexion), TaquillaEnsayo.noSePudo)
        for codigo in [429, 500, 503] {
            let error = ApiError(
                codigo: codigo, mensaje: "x", mensajeServidor: nil, razon: nil, codigoError: nil,
                reintentarEnSegundos: nil, cuerpo: nil
            )
            XCTAssertEqual(TaquillaEnsayo.mensaje(error), TaquillaEnsayo.noSePudo)
        }
    }

    func testSinApartadoConfirmadoNoSeCobraSalvoApiAnterior() {
        func error(_ codigo: Int, _ codigoError: String?) -> ApiError {
            return ApiError(
                codigo: codigo, mensaje: "x", mensajeServidor: nil, razon: codigoError, codigoError: codigoError,
                reintentarEnSegundos: nil, cuerpo: nil
            )
        }
        XCTAssertEqual(
            TaquillaEnsayo.motivoSinApartado(error(409, "HOLD_EXPIRED")),
            "El apartado venció. No se cobró: elige los lugares otra vez."
        )
        XCTAssertEqual(
            TaquillaEnsayo.motivoSinApartado(ApiError.sinConexion),
            "No se pudo confirmar el apartado. No se cobró: revisa la conexión y vuelve a cobrar."
        )
    }

    func testLosTotalesPorFormaSonLosDelServidor() {
        XCTAssertEqual(
            TaquillaEnsayo.textoPorForma(porForma: ["CARD": 500, "CASH": 450], ahorros: ["CASH": 50]),
            "Efectivo \(Formato.moneda(450)) · Tarjeta \(Formato.moneda(500)) · En efectivo ahorra \(Formato.moneda(50))"
        )
        XCTAssertNil(TaquillaEnsayo.textoPorForma(porForma: [:], ahorros: [:]))
    }

    // MARK: El total bajó (mismos textos que la web)

    func testBajoConTarjetaSeDevuelveEnLaTerminal() {
        let a = TaquillaTextosConflicto.avisoTotalCambiado(forma: .tarjeta, antes: 540, ahora: 500, tarjeta: 540)
        XCTAssertEqual(a.titulo, "El total cambió")
        XCTAssertEqual(a.lineas, [
            "La terminal ya cobró \(Formato.moneda(540)). El total bajó a \(Formato.moneda(500)): devuelve \(Formato.moneda(40)) en la terminal."
        ])
        XCTAssertEqual(a.confirmar, "Ya devolví \(Formato.moneda(40))")
        XCTAssertEqual(a.cancelar, "Cancelar y devolver \(Formato.moneda(540))")
        XCTAssertEqual(a.devolverAlCancelar, 540)
    }

    func testBajoEnMixtoConTarjetaDeMasNoSeCobraEfectivo() {
        let a = TaquillaTextosConflicto.avisoTotalCambiado(forma: .mixto, antes: 540, ahora: 500, tarjeta: 520)
        XCTAssertEqual(a.lineas, [
            "La tarjeta ya cobró \(Formato.moneda(520)). El total bajó a \(Formato.moneda(500)): devuelve \(Formato.moneda(20)) en la terminal y no cobres efectivo."
        ])
        XCTAssertEqual(a.confirmar, "Ya devolví \(Formato.moneda(20))")
    }

    func testBajoEnEfectivoCancelarNoDevuelveNada() {
        let a = TaquillaTextosConflicto.avisoTotalCambiado(forma: .efectivo, antes: 540, ahora: 500, tarjeta: 0)
        XCTAssertEqual(a.confirmar, "Cobrar \(Formato.moneda(500))")
        XCTAssertEqual(a.cancelar, "Cancelar")
        XCTAssertNil(a.devolverAlCancelar)
    }
}
