import XCTest
@testable import BlackTicket

// T1 / T3 / T4: dar el boleto, anular con el PIN del gerente y el recibo. Lógica pura: no dibuja nada ni toca la red.

private func json(_ texto: String) -> Data {
    return Data(texto.utf8)
}

private func errorDelServidor(_ codigo: Int, _ mensaje: String) -> ApiError {
    return ApiError(
        codigo: codigo, mensaje: mensaje, mensajeServidor: mensaje, razon: nil, codigoError: nil,
        reintentarEnSegundos: nil, cuerpo: nil
    )
}

final class TaquillaReciboTests: XCTestCase {

    func testDecodificaElReciboQueMandaElServidor() throws {
        let datos = json("""
        {"receiptNumber":"RCP-ORD7K2","orderId":"o-1","publicId":"ORD7K2","timestamp":"2026-12-20T02:15:00.000Z",
         "terminalId":"t-1","eventName":"Final Regional","quantity":2,"subtotal":900,"fees":90,"taxes":14.4,"total":1004.4,
         "paymentMethod":"CASH","cashReceived":1100,"changeGiven":95.6,
         "ticketCodes":[{"barcode":"BT-AAA111","seatInfo":"GA"},{"barcode":"BT-BBB222","seatInfo":"Platea-A-4"}]}
        """)
        let recibo = try JSONDecoder().decode(TaquillaRecibo.self, from: datos)
        XCTAssertEqual(recibo.folio, "RCP-ORD7K2")
        XCTAssertEqual(recibo.orderId, "o-1")
        XCTAssertEqual(recibo.publicId, "ORD7K2")
        XCTAssertEqual(recibo.funcion, "Final Regional")
        XCTAssertEqual(recibo.boletos, 2)
        XCTAssertEqual(recibo.total, 1004.4, accuracy: 0.001)
        XCTAssertEqual(recibo.cambio ?? 0, 95.6, accuracy: 0.001)
        XCTAssertEqual(recibo.codigos.count, 2)
        XCTAssertEqual(recibo.codigos[1].codigo, "BT-BBB222")
        XCTAssertEqual(recibo.codigos[1].lugar, "Platea-A-4")
        XCTAssertEqual(recibo.etiquetaMetodo, "Efectivo")
        XCTAssertFalse(recibo.esCortesia)
    }

    func testSinNumeroDeReciboSeArmaConElPublicId() throws {
        let recibo = try JSONDecoder().decode(TaquillaRecibo.self, from: json(#"{"publicId":"ORD9","total":"150.00"}"#))
        XCTAssertEqual(recibo.folio, "RCP-ORD9")
        XCTAssertEqual(recibo.total, 150, accuracy: 0.001)
        XCTAssertTrue(recibo.codigos.isEmpty)
    }

    func testLasFormasDePagoTienenSuNombre() throws {
        let nombres: [String: String] = ["CASH": "Efectivo", "CARD": "Tarjeta", "MIXED": "Mixto", "COMP": "Cortesía"]
        for (api, etiqueta) in nombres {
            let recibo = try JSONDecoder().decode(
                TaquillaRecibo.self, from: json("{\"publicId\":\"X\",\"paymentMethod\":\"\(api)\"}")
            )
            XCTAssertEqual(recibo.etiquetaMetodo, etiqueta, api)
        }
        let cortesia = try JSONDecoder().decode(TaquillaRecibo.self, from: json(#"{"publicId":"X","paymentMethod":"comp"}"#))
        XCTAssertTrue(cortesia.esCortesia)
    }

    func testLaRespuestaDeAnularSeLee() throws {
        let anulada = try JSONDecoder().decode(
            TaquillaAnulada.self, from: json(#"{"orderId":"o-1","publicId":"ORD7K2","status":"REFUNDED"}"#)
        )
        XCTAssertEqual(anulada.orderId, "o-1")
        XCTAssertEqual(anulada.folio, "ORD7K2")
        XCTAssertEqual(anulada.estado, "REFUNDED")
    }
}

final class TaquillaAnularTests: XCTestCase {

    func testElPinSonDeCuatroAOchoDigitos() {
        XCTAssertFalse(TaquillaAnular.pinCompleto(""))
        XCTAssertFalse(TaquillaAnular.pinCompleto("123"))
        XCTAssertTrue(TaquillaAnular.pinCompleto("1234"))
        XCTAssertTrue(TaquillaAnular.pinCompleto("12345678"))
        XCTAssertFalse(TaquillaAnular.pinCompleto("123456789"))
        // Las letras no cuentan como dígitos.
        XCTAssertFalse(TaquillaAnular.pinCompleto("12ab"))
    }

    func testElMotivoLlevaLaNotaSiLaHay() {
        XCTAssertEqual(TaquillaAnular.motivo(.error, nota: "  "), "Error al cobrar")
        XCTAssertEqual(
            TaquillaAnular.motivo(.otro, nota: " pidió otra zona "),
            "Otro motivo: pidió otra zona"
        )
        let larga: String = String(repeating: "a", count: 300)
        XCTAssertEqual(TaquillaAnular.motivo(.otro, nota: larga).count, "Otro motivo: ".count + 120)
    }

    func testLoQueSeDevuelveSegunLaFormaDePago() {
        XCTAssertTrue(TaquillaAnular.hayQueDevolver(metodo: "Efectivo", total: 500))
        XCTAssertTrue(TaquillaAnular.hayQueDevolver(metodo: "Tarjeta", total: 500))
        XCTAssertFalse(TaquillaAnular.hayQueDevolver(metodo: "Cortesía", total: 0))
        XCTAssertFalse(TaquillaAnular.hayQueDevolver(metodo: "Efectivo", total: 0))
        XCTAssertTrue(TaquillaAnular.textoDeDevolucion(metodo: "Efectivo", total: 500).contains("en efectivo"))
        XCTAssertTrue(TaquillaAnular.textoDeDevolucion(metodo: "Tarjeta", total: 500).contains("terminal del banco"))
        XCTAssertTrue(TaquillaAnular.textoDeDevolucion(metodo: "Mixto", total: 500).contains("parte de tarjeta"))
        XCTAssertEqual(
            TaquillaAnular.textoDeDevolucion(metodo: "Cortesía", total: 0), "Los lugares ya están libres otra vez."
        )
    }

    func testElCuerpoDeAnularLlevaElPinYNoElTurnoVacio() {
        let con = TaquillaCuerpos.anular(orderId: "o-1", sessionId: "s-1", motivo: " Error al cobrar ", pin: "1234")
        XCTAssertEqual(con["orderId"] as? String, "o-1")
        XCTAssertEqual(con["sessionId"] as? String, "s-1")
        XCTAssertEqual(con["reason"] as? String, "Error al cobrar")
        XCTAssertEqual(con["managerPin"] as? String, "1234")
        let sin = TaquillaCuerpos.anular(orderId: "o-1", sessionId: nil, motivo: "  ", pin: "1234")
        XCTAssertNil(sin["sessionId"])
        XCTAssertNil(sin["reason"])
    }

    func testLosAvisosDelServidorSeDicenEnEspanol() {
        XCTAssertEqual(
            TaquillaAnular.aviso(errorDelServidor(400, "You can only void orders from the current shift")),
            "Solo se anulan ventas del turno que está abierto."
        )
        XCTAssertEqual(
            TaquillaAnular.aviso(errorDelServidor(403, "Cashiers cannot void sales made by another cashier")),
            "Esa venta la hizo otro cajero. Pídele a un supervisor que la anule."
        )
        XCTAssertEqual(
            TaquillaAnular.aviso(errorDelServidor(400, "Cannot void order in status REFUNDED")),
            "Esa venta ya no se puede anular: ya estaba anulada o reembolsada."
        )
        XCTAssertTrue(TaquillaAnular.aviso(ApiError.sinConexion).hasPrefix("Sin señal"))
    }
}

final class TaquillaCompartirTests: XCTestCase {

    private let base: URL = URL(string: "https://blackticketapp.com")!

    func testLaLigaDeLaOrdenSaleDeLaWeb() {
        XCTAssertEqual(
            TaquillaCompartir.ligaDeOrden(publicId: "ORD7K2", base: base)?.absoluteString,
            "https://blackticketapp.com/orders/ORD7K2"
        )
        // Sin diagonal doble aunque la base la traiga.
        XCTAssertEqual(
            TaquillaCompartir.ligaDeOrden(publicId: " ORD7K2 ", base: URL(string: "https://blackticketapp.com/")!)?.absoluteString,
            "https://blackticketapp.com/orders/ORD7K2"
        )
        XCTAssertNil(TaquillaCompartir.ligaDeOrden(publicId: "  ", base: base))
    }

    func testElAsuntoLlevaLaFuncion() {
        XCTAssertEqual(TaquillaCompartir.asunto(funcion: "Final Regional"), "Tus boletos · Final Regional")
        XCTAssertEqual(TaquillaCompartir.asunto(funcion: "  "), "Tus boletos")
    }

    private func reciboDePrueba(metodo: String = "CASH") throws -> TaquillaRecibo {
        let datos = json("""
        {"receiptNumber":"RCP-ORD7K2","publicId":"ORD7K2","eventName":"Final Regional","quantity":2,"total":1004.4,
         "paymentMethod":"\(metodo)",
         "ticketCodes":[{"barcode":"BT-AAA111","seatInfo":"GA"},{"barcode":"BT-BBB222","seatInfo":"Platea-A-4"}]}
        """)
        return try JSONDecoder().decode(TaquillaRecibo.self, from: datos)
    }

    func testElTextoTraeFolioCodigosYLiga() throws {
        let liga = TaquillaCompartir.ligaDeOrden(publicId: "ORD7K2", base: base)
        let texto = TaquillaCompartir.texto(recibo: try reciboDePrueba(), liga: liga)
        XCTAssertTrue(texto.contains("Tus boletos · Final Regional"))
        XCTAssertTrue(texto.contains("Folio RCP-ORD7K2"))
        XCTAssertTrue(texto.contains("2 boletos"))
        XCTAssertTrue(texto.contains("BT-AAA111\n"))
        XCTAssertTrue(texto.contains("BT-BBB222 · Platea-A-4"))
        XCTAssertTrue(texto.contains("https://blackticketapp.com/orders/ORD7K2"))
        XCTAssertFalse(texto.lowercased().contains("generado"))
    }

    func testLaCortesiaNoDiceUnMonto() throws {
        let texto = TaquillaCompartir.texto(recibo: try reciboDePrueba(metodo: "COMP"), liga: nil)
        XCTAssertTrue(texto.contains("Cortesía"))
        XCTAssertFalse(texto.contains("$"))
    }

    func testElTextoBreveSirveSinRecibo() {
        let texto = TaquillaCompartir.textoBreve(folio: "ORD7K2", boletos: 1, total: 500, liga: nil)
        XCTAssertTrue(texto.contains("Folio ORD7K2"))
        XCTAssertTrue(texto.contains("1 boleto"))
        XCTAssertFalse(texto.contains("1 boletos"))
    }

    func testSoloUnCorreoDeVerdadCuenta() {
        var comprador = TaquillaComprador()
        XCTAssertNil(TaquillaCompartir.correoRealDe(comprador))
        comprador.correo = " ana@correo.com "
        XCTAssertEqual(TaquillaCompartir.correoRealDe(comprador), "ana@correo.com")
        comprador.correo = "ana@"
        XCTAssertNil(TaquillaCompartir.correoRealDe(comprador))
        comprador.correo = "taquilla+t-1@pos.boletera.local"
        XCTAssertNil(TaquillaCompartir.correoRealDe(comprador))
    }
}

final class TaquillaEnlaceDeLaCompraTests: XCTestCase {

    func testElCobroTraeElEnlaceDeLaCompra() throws {
        let cobro = try JSONDecoder().decode(
            TaquillaCobro.self,
            from: json("""
            {"orderId":"o-1","publicId":"ORD7K2","total":500,"quantity":1,"paymentMethod":"CASH",
             "shareUrl":"https://blackticketapp.com/orders/ORD7K2?t=abc123"}
            """)
        )
        XCTAssertEqual(cobro.shareUrl, "https://blackticketapp.com/orders/ORD7K2?t=abc123")
    }

    func testUnCobroRepetidoNoTraeEnlace() throws {
        let nulo = try JSONDecoder().decode(
            TaquillaCobro.self, from: json(#"{"orderId":"o-1","publicId":"ORD7K2","total":500,"shareUrl":null}"#)
        )
        XCTAssertNil(nulo.shareUrl)
        let vacio = try JSONDecoder().decode(
            TaquillaCobro.self, from: json(#"{"orderId":"o-1","publicId":"ORD7K2","total":500,"shareUrl":"  "}"#)
        )
        XCTAssertNil(vacio.shareUrl)
        let sin = try JSONDecoder().decode(TaquillaCobro.self, from: json(#"{"orderId":"o-1","publicId":"ORD7K2","total":500}"#))
        XCTAssertNil(sin.shareUrl)
    }

    func testLaRespuestaDeShareLinkSeLee() throws {
        let r = try JSONDecoder().decode(
            TaquillaEnlaceOrden.self,
            from: json(#"{"orderId":"o-1","shareUrl":"https://blackticketapp.com/orders/ORD7K2?t=zzz"}"#)
        )
        XCTAssertEqual(r.orderId, "o-1")
        XCTAssertEqual(r.enlace, "https://blackticketapp.com/orders/ORD7K2?t=zzz")
    }

    func testSoloUnEnlaceDeVerdadSirve() {
        XCTAssertEqual(
            TaquillaCompartir.enlaceValido(" https://blackticketapp.com/orders/ORD7K2?t=abc ")?.absoluteString,
            "https://blackticketapp.com/orders/ORD7K2?t=abc"
        )
        XCTAssertNotNil(TaquillaCompartir.enlaceValido("http://localhost:3000/orders/ORD7K2"))
        XCTAssertNil(TaquillaCompartir.enlaceValido(nil))
        XCTAssertNil(TaquillaCompartir.enlaceValido("  "))
        XCTAssertNil(TaquillaCompartir.enlaceValido("javascript:alert(1)"))
        XCTAssertNil(TaquillaCompartir.enlaceValido("ftp://x.com/orders/1"))
        XCTAssertNil(TaquillaCompartir.enlaceValido("orders/ORD7K2"))
    }

    func testElTextoUsaElEnlaceConTokenYDiceDeDondeLlegaElCodigo() {
        let liga = TaquillaCompartir.enlaceValido("https://blackticketapp.com/orders/ORD7K2?t=abc")
        let con = TaquillaCompartir.textoBreve(folio: "ORD7K2", boletos: 2, total: 500, liga: liga, correo: .hay)
        XCTAssertTrue(con.contains("https://blackticketapp.com/orders/ORD7K2?t=abc"))
        XCTAssertTrue(con.contains("código de 6 dígitos al correo de la compra"))
        // Sin correo no se promete un código que no llega.
        let sin = TaquillaCompartir.textoBreve(folio: "ORD7K2", boletos: 2, total: 500, liga: liga, correo: .noHay)
        XCTAssertTrue(sin.contains("https://blackticketapp.com/orders/ORD7K2?t=abc"))
        XCTAssertFalse(sin.contains("6 dígitos"))
        // Desde el Corte no se sabe: se dice con condicional.
        let quizas = TaquillaCompartir.textoBreve(folio: "ORD7K2", boletos: 2, total: 500, liga: liga, correo: .sinSaber)
        XCTAssertTrue(quizas.contains("si la compra tiene correo"))
        // Sin enlace no hay renglón de enlace ni de código.
        let nada = TaquillaCompartir.textoBreve(folio: "ORD7K2", boletos: 2, total: 500, liga: nil, correo: .hay)
        XCTAssertFalse(nada.contains("Abre tu compra"))
        XCTAssertFalse(nada.contains("6 dígitos"))
    }

    func testLaHojaSabeSiLaVentaTieneCorreo() {
        let con = TaquillaBoletoParaDar(orderId: "o", folio: "F", boletos: 1, total: 1, correo: "ana@correo.com")
        XCTAssertEqual(con.estadoDelCorreo, .hay)
        let sin = TaquillaBoletoParaDar(orderId: "o", folio: "F", boletos: 1, total: 1, correo: nil)
        XCTAssertEqual(sin.estadoDelCorreo, .noHay)
        let nose = TaquillaBoletoParaDar(orderId: "o", folio: "F", boletos: 1, total: 1, correo: nil, correoSabido: false)
        XCTAssertEqual(nose.estadoDelCorreo, .sinSaber)
        XCTAssertNil(con.enlace)
    }
}

final class TaquillaCorreoDeLaVentaTests: XCTestCase {

    private func venta(_ extra: String) throws -> TaquillaVentaReciente {
        let base = #"{"orderId":"o-1","publicId":"ORD7K2","eventTitle":"Final","total":500,"paymentMethod":"CASH","quantity":1"#
        return try JSONDecoder().decode(TaquillaVentaReciente.self, from: json(base + extra + "}"))
    }

    func testElCorteTraeElCorreoDeVerdad() throws {
        let v = try venta(#","buyerEmail":" ana@correo.com ""#)
        XCTAssertEqual(v.correo, "ana@correo.com")
        XCTAssertTrue(v.correoSabido)
    }

    func testSinCorreoSeSabeQueNoHay() throws {
        let nulo = try venta(#","buyerEmail":null"#)
        XCTAssertNil(nulo.correo)
        XCTAssertTrue(nulo.correoSabido)
        let relleno = try venta(#","buyerEmail":"taquilla+t-1@pos.boletera.local""#)
        XCTAssertNil(relleno.correo)
        XCTAssertTrue(relleno.correoSabido)
    }

    func testUnServidorViejoNoDiceNada() throws {
        let v = try venta("")
        XCTAssertNil(v.correo)
        XCTAssertFalse(v.correoSabido)
    }

    func testElReenvioDelCorteSabeSiHayCorreo() throws {
        XCTAssertEqual(TaquillaCorteV2.paraDar(try venta(#","buyerEmail":"ana@correo.com""#)).estadoDelCorreo, .hay)
        XCTAssertEqual(TaquillaCorteV2.paraDar(try venta(#","buyerEmail":null"#)).estadoDelCorreo, .noHay)
        XCTAssertEqual(TaquillaCorteV2.paraDar(try venta("")).estadoDelCorreo, .sinSaber)
    }

    func testLaRespuestaDeGuardarElCorreoSeLee() throws {
        let r = try JSONDecoder().decode(
            TaquillaCorreoPuesto.self,
            from: json(#"{"orderId":"o-1","publicId":"ORD7K2","buyerEmail":"ana@correo.com","buyerName":null,"buyerPhone":null}"#)
        )
        XCTAssertEqual(r.orderId, "o-1")
        XCTAssertEqual(r.correo, "ana@correo.com")
    }
}
