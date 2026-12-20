import XCTest
@testable import BlackTicket

/// Mis compras, transferencias, perfil y contraseña: lo que la app lee del API y las reglas de lo que la persona escribe.
final class CuentaComprasTests: XCTestCase {

    private let ordenPagada = """
    [{"publicId":"BT-1001","status":"COMPLETED","totalAmount":"1250.50","currency":"MXN","paymentMethod":"CARD",
      "createdAt":"2026-12-01T18:00:00.000Z","expiresAt":null,
      "event":{"id":"e1","title":"Noche de Jazz","slug":"noche-de-jazz","startsAt":"2027-01-10T02:00:00.000Z","status":"PUBLISHED",
               "venue":{"name":"Teatro Principal","city":"Puebla"}},
      "items":[{"quantity":2},{"quantity":1}],"refunds":[],"settlementBusinessDays":5,"bankBusinessDays":10}]
    """

    func testUnaOrdenPagadaSeLeeConSusDatos() throws {
        let compras = ComprasParser.compras(Data(ordenPagada.utf8))
        XCTAssertEqual(compras.count, 1)
        let c = try XCTUnwrap(compras.first)
        XCTAssertEqual(c.folio, "BT-1001")
        XCTAssertEqual(c.estado, .pagada)
        XCTAssertEqual(c.total, 1250.5, accuracy: 0.001)
        XCTAssertEqual(c.boletos, 3)
        XCTAssertEqual(c.evento?.titulo, "Noche de Jazz")
        XCTAssertEqual(c.evento?.recinto, "Teatro Principal")
        XCTAssertEqual(c.evento?.ciudad, "Puebla")
        XCTAssertTrue(c.sePuedeFacturar)
        XCTAssertFalse(c.sePuedeReintentarElPago)
    }

    func testUnaOrdenSinFolioOUnaRespuestaRotaNoTronan() {
        XCTAssertTrue(ComprasParser.compras(Data(#"[{"status":"COMPLETED"}]"#.utf8)).isEmpty)
        XCTAssertTrue(ComprasParser.compras(Data("no es json".utf8)).isEmpty)
        XCTAssertTrue(ComprasParser.compras(Data(#"{"a":1}"#.utf8)).isEmpty)
    }

    func testElEstadoSaleDelEstadoCrudoYDeLosReembolsos() {
        let enCurso = ReembolsoDeCompra(id: "r1", monto: 10, estado: "PENDING", motivo: nil, solicitadoEn: nil, procesadoEn: nil, clabe: nil, titular: nil)
        let listo = ReembolsoDeCompra(id: "r2", monto: 10, estado: "COMPLETED", motivo: nil, solicitadoEn: nil, procesadoEn: nil, clabe: nil, titular: nil)
        XCTAssertEqual(ReglasDeCompra.estadoDeCompra(crudo: "COMPLETED", reembolsos: []), .pagada)
        XCTAssertEqual(ReglasDeCompra.estadoDeCompra(crudo: "FAILED", reembolsos: []), .fallida)
        XCTAssertEqual(ReglasDeCompra.estadoDeCompra(crudo: "REFUNDED", reembolsos: [listo]), .reembolsada)
        XCTAssertEqual(ReglasDeCompra.estadoDeCompra(crudo: "PARTIALLY_REFUNDED", reembolsos: [listo]), .reembolsada)
        XCTAssertEqual(ReglasDeCompra.estadoDeCompra(crudo: "PARTIALLY_REFUNDED", reembolsos: [listo, enCurso]), .reembolsoEnCurso)
        XCTAssertEqual(ReglasDeCompra.estadoDeCompra(crudo: "PENDING_REFUND", reembolsos: []), .reembolsoEnCurso)
        XCTAssertEqual(ReglasDeCompra.estadoDeCompra(crudo: "ALGO_NUEVO", reembolsos: []), .porPagar)
    }

    func testUnaCompraSinPagarQueSeVencioYaNoSeReintenta() throws {
        let json = """
        [{"publicId":"BT-2","status":"PENDING","totalAmount":"500","paymentMethod":"CARD","expiresAt":"2026-12-01T10:00:00.000Z"}]
        """
        let c = try XCTUnwrap(ComprasParser.compras(Data(json.utf8)).first)
        let antes = try XCTUnwrap(Formato.fecha("2026-12-01T09:00:00.000Z"))
        let despues = try XCTUnwrap(Formato.fecha("2026-12-01T11:00:00.000Z"))
        XCTAssertEqual(c.estadoEn(ahora: antes), .porPagar)
        XCTAssertTrue(c.puedeReintentarElPago(ahora: antes))
        XCTAssertEqual(c.estadoEn(ahora: despues), .vencida)
        XCTAssertFalse(c.puedeReintentarElPago(ahora: despues), "pasado el apartado el API lo rechaza")
        XCTAssertTrue(c.esVigente(ahora: antes))
        XCTAssertFalse(c.esVigente(ahora: despues), "una compra vencida baja al historial")
    }

    func testReintentarElPagoSoloParaTarjeta() {
        XCTAssertTrue(ReglasDeCompra.pagaConTarjeta("CARD"))
        XCTAssertTrue(ReglasDeCompra.pagaConTarjeta("apple_pay"))
        XCTAssertTrue(ReglasDeCompra.pagaConTarjeta(nil))
        XCTAssertFalse(ReglasDeCompra.pagaConTarjeta("SPEI"))
        XCTAssertFalse(ReglasDeCompra.pagaConTarjeta("OXXO"))
    }

    func testElReembolsoDeEfectivoPideLaCuentaYElDeTarjetaNo() throws {
        let sinCuenta = #"[{"publicId":"BT-3","status":"PENDING_REFUND","paymentMethod":"OXXO","refunds":[{"id":"r1","status":"PENDING","amount":"300"}]}]"#
        let c = try XCTUnwrap(ComprasParser.compras(Data(sinCuenta.utf8)).first)
        XCTAssertEqual(c.reembolsoQuePideCuenta?.id, "r1")

        let conCuenta = #"[{"publicId":"BT-3","status":"PENDING_REFUND","paymentMethod":"OXXO","refunds":[{"id":"r1","status":"PENDING","amount":"300","payoutClabe":"••••••••••••1234"}]}]"#
        XCTAssertNil(ComprasParser.compras(Data(conCuenta.utf8)).first?.reembolsoQuePideCuenta)

        let tarjeta = #"[{"publicId":"BT-4","status":"PENDING_REFUND","paymentMethod":"CARD","refunds":[{"id":"r2","status":"PENDING","amount":"300"}]}]"#
        XCTAssertNil(ComprasParser.compras(Data(tarjeta.utf8)).first?.reembolsoQuePideCuenta)
    }

    func testElTextoDelReembolsoDiceQueFaltaYCuando() {
        let enCamino = ReglasDeCompra.textoDeReembolso(estado: "PENDING", medio: "la misma tarjeta", enviadoA: "5 de enero", visibleEn: "19 de enero")
        XCTAssertFalse(enCamino.alerta)
        XCTAssertFalse(enCamino.listo)
        XCTAssertTrue(enCamino.detalle.contains("5 de enero") && enCamino.detalle.contains("19 de enero"))
        XCTAssertTrue(ReglasDeCompra.textoDeReembolso(estado: "COMPLETED", medio: "x", enviadoA: "a", visibleEn: "b").listo)
        XCTAssertTrue(ReglasDeCompra.textoDeReembolso(estado: "FAILED", medio: "x", enviadoA: "a", visibleEn: "b").alerta)
        XCTAssertTrue(ReglasDeCompra.textoDeReembolso(estado: "DISPUTED", medio: "x", enviadoA: "a", visibleEn: "b").alerta)
    }

    func testLosDiasHabilesSaltanElFinDeSemana() throws {
        // Viernes 4 de diciembre de 2026, 12:00 en México + 1 día hábil = lunes 7.
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = Formato.zona
        let viernes = try XCTUnwrap(calendario.date(from: DateComponents(year: 2026, month: 12, day: 4, hour: 12)))
        let lunes = ReglasDeCompra.sumarDiasHabiles(desde: viernes, dias: 1)
        XCTAssertEqual(calendario.component(.day, from: lunes), 7)
        let siguiente = ReglasDeCompra.sumarDiasHabiles(desde: viernes, dias: 5)
        XCTAssertEqual(calendario.component(.day, from: siguiente), 11)
        XCTAssertEqual(ReglasDeCompra.sumarDiasHabiles(desde: viernes, dias: 0), viernes)
    }

    func testLosUsosDeFacturaSonLosMismosQueAndroid() {
        XCTAssertEqual(ReglasDeCompra.usosDeFactura.map { $0.clave }, ["G03", "S01", "P01"])
    }

    func testLaFechaDeCompraLlevaAnioYElPlazoNo() throws {
        XCTAssertEqual(ReglasDeCompra.fechaConAnio("2026-12-01T18:00:00.000Z"), "1 dic 2026")
        XCTAssertEqual(ReglasDeCompra.fechaConAnio(nil), "")
        let viernes = try XCTUnwrap(Formato.fecha("2026-12-04T18:00:00.000Z"))
        let lunes = ReglasDeCompra.sumarDiasHabiles(desde: viernes, dias: 1)
        XCTAssertTrue(ReglasDeCompra.fechaDePlazo(lunes).hasPrefix("lun"), ReglasDeCompra.fechaDePlazo(lunes))
    }

    func testElPlazoDelReembolsoCuentaDesdeQueSeProceso() throws {
        // Procesado el viernes 4-dic: sale 5 hábiles después (11-dic) y el banco lo refleja 10 hábiles más (25-dic).
        let json = """
        [{"publicId":"BT-9","status":"PARTIALLY_REFUNDED","totalAmount":"300","paymentMethod":"CARD",
          "refunds":[{"id":"r1","amount":"300","status":"PENDING","createdAt":"2026-11-30T18:00:00.000Z","processedAt":"2026-12-04T18:00:00.000Z"}],
          "settlementBusinessDays":5,"bankBusinessDays":10}]
        """
        let c = try XCTUnwrap(ComprasParser.compras(Data(json.utf8)).first)
        let r = try XCTUnwrap(c.reembolsos.first)
        let fechas = c.fechasDeReembolso(r)
        let procesado = try XCTUnwrap(Formato.fecha("2026-12-04T18:00:00.000Z"))
        XCTAssertEqual(fechas.enviadoA, ReglasDeCompra.sumarDiasHabiles(desde: procesado, dias: 5))
        XCTAssertEqual(fechas.visibleEn, ReglasDeCompra.sumarDiasHabiles(desde: fechas.enviadoA, dias: 10))
        XCTAssertGreaterThan(fechas.visibleEn, fechas.enviadoA)
    }

    func testElAvisoDeLaCompraDiceQueFaltaOQueSigue() throws {
        func compra(_ json: String) throws -> Compra { try XCTUnwrap(ComprasParser.compras(Data(json.utf8)).first) }
        let ahora = try XCTUnwrap(Formato.fecha("2026-12-01T09:00:00.000Z"))
        let tarde = try XCTUnwrap(Formato.fecha("2026-12-01T11:00:00.000Z"))

        let pagada = try compra(#"[{"publicId":"A","status":"COMPLETED","totalAmount":"10","paymentMethod":"CARD"}]"#)
        XCTAssertNil(ReglasDeCompra.aviso(de: pagada, ahora: ahora))

        let porPagar = try compra(#"[{"publicId":"B","status":"PENDING","totalAmount":"10","paymentMethod":"CARD","expiresAt":"2026-12-01T10:00:00.000Z"}]"#)
        XCTAssertEqual(ReglasDeCompra.aviso(de: porPagar, ahora: ahora)?.texto, "Termina tu pago para conservar tus lugares")
        XCTAssertEqual(ReglasDeCompra.aviso(de: porPagar, ahora: tarde)?.texto, "Se liberaron tus lugares")

        let oxxo = try compra(#"[{"publicId":"C","status":"PENDING","totalAmount":"10","paymentMethod":"OXXO","expiresAt":"2026-12-01T10:00:00.000Z"}]"#)
        XCTAssertEqual(ReglasDeCompra.aviso(de: oxxo, ahora: ahora)?.texto, "Esperando tu pago")

        let rechazada = try compra(#"[{"publicId":"D","status":"FAILED","totalAmount":"10","paymentMethod":"CARD","expiresAt":"2026-12-01T10:00:00.000Z"}]"#)
        let aviso = try XCTUnwrap(ReglasDeCompra.aviso(de: rechazada, ahora: ahora))
        XCTAssertEqual(aviso.texto, "El banco rechazó el pago")
        XCTAssertTrue(aviso.peligro)
        XCTAssertEqual(ReglasDeCompra.aviso(de: rechazada, ahora: tarde)?.texto, "El banco rechazó el pago y se liberaron tus lugares")

        let efectivo = try compra("""
        [{"publicId":"E","status":"PARTIALLY_REFUNDED","totalAmount":"10","paymentMethod":"OXXO",
          "refunds":[{"id":"r1","amount":"10","status":"PENDING"}]}]
        """)
        XCTAssertEqual(ReglasDeCompra.aviso(de: efectivo, ahora: ahora)?.texto, "Falta tu cuenta para devolverte el dinero")
    }

    func testElRfcSeValidaConHomoclave() {
        XCTAssertTrue(ReglasDeCompra.rfcValido("XAXX010101000"))
        XCTAssertTrue(ReglasDeCompra.rfcValido(" xaxx010101000 "))
        XCTAssertTrue(ReglasDeCompra.rfcValido("AAA010101AB1"), "persona moral: 12 caracteres")
        XCTAssertFalse(ReglasDeCompra.rfcValido("XAXX0101"))
        XCTAssertFalse(ReglasDeCompra.rfcValido(""))
    }

    func testLaFacturaYElReintentoSeLeenDeLaRespuesta() {
        let factura = ComprasParser.facturaPedida(Data(#"{"uuid":"ABC-123","sandbox":true}"#.utf8))
        XCTAssertEqual(factura.uuid, "ABC-123")
        XCTAssertTrue(factura.pruebas)
        XCTAssertNil(ComprasParser.facturaPedida(Data("x".utf8)).uuid)

        let reintento = ComprasParser.reintentoDePago(Data(#"{"redirectUrl":"https://pago.ejemplo.test/x","holdsUntil":"2026-12-01T10:00:00.000Z"}"#.utf8))
        XCTAssertEqual(reintento.urlDePago?.host, "pago.ejemplo.test")
        XCTAssertEqual(reintento.apartadoHasta, "2026-12-01T10:00:00.000Z")
        XCTAssertNil(ComprasParser.reintentoDePago(Data("{}".utf8)).urlDePago)
    }
}

final class CuentaTransferenciasPerfilTests: XCTestCase {

    func testLasTransferenciasSeparanLoEnviadoDeLoRecibido() {
        let json = """
        {"sent":[{"id":"t1","transferCode":"TRF-1A2B3C4D","status":"PENDING","toEmail":"ana@ejemplo.com","expiresAt":"2027-01-01T00:00:00.000Z",
                  "ticket":{"section":"Platea","event":{"title":"Jazz","startsAt":"2027-01-10T02:00:00.000Z"}}}],
         "received":[{"id":"t2","transferCode":"TRF-00000000","status":"ACCEPTED","toEmail":"yo@ejemplo.com"},
                     {"id":"t3","transferCode":"TRF-FFFFFFFF","status":"PENDING","toEmail":"yo@ejemplo.com"}]}
        """
        let t = TransferenciasListaParser.leer(Data(json.utf8))
        XCTAssertEqual(t.enviadas.count, 1)
        XCTAssertEqual(t.enviadas.first?.evento, "Jazz")
        XCTAssertEqual(t.enviadas.first?.zona, "Platea")
        XCTAssertEqual(t.enviadasPendientes.count, 1)
        XCTAssertEqual(t.recibidas.count, 2)
        XCTAssertEqual(t.pendientesPorAceptar.map { $0.id }, ["t3"])
        XCTAssertEqual(TransferenciasListaParser.leer(Data("mal".utf8)), Transferencias(enviadas: [], recibidas: []))
    }

    func testElEstadoDeLaTransferenciaSeTraduce() {
        XCTAssertEqual(EstadoDeTransferencia(crudo: "ACCEPTED"), .aceptada)
        XCTAssertEqual(EstadoDeTransferencia(crudo: "cancelled"), .cancelada)
        XCTAssertEqual(EstadoDeTransferencia(crudo: "REJECTED"), .cancelada)
        XCTAssertEqual(EstadoDeTransferencia(crudo: "EXPIRED"), .vencida)
        XCTAssertEqual(EstadoDeTransferencia(crudo: nil), .pendiente)
        XCTAssertEqual(EstadoDeTransferencia.pendiente.texto(enviada: true), "Esperando a que la acepte")
        XCTAssertEqual(EstadoDeTransferencia.pendiente.texto(enviada: false), "Por aceptar")
    }

    func testElCodigoDeTransferenciaSeLimpiaYSeValida() {
        XCTAssertEqual(normalizarCodigoDeTransferencia("TRF-1A2B3C4D"), "TRF-1A2B3C4D")
        XCTAssertEqual(normalizarCodigoDeTransferencia("  trf 1a2b 3c4d "), "TRF-1A2B3C4D")
        XCTAssertEqual(normalizarCodigoDeTransferencia("1A2B3C4D"), "TRF-1A2B3C4D")
        XCTAssertEqual(normalizarCodigoDeTransferencia("https://boletos.blackticketapp.com/cuenta?transfer=TRF-1A2B3C4D"), "TRF-1A2B3C4D")
        XCTAssertNil(normalizarCodigoDeTransferencia("TRF-1A2B3C4"), "falta un carácter")
        XCTAssertNil(normalizarCodigoDeTransferencia("TRF-1A2B3C4G"), "la G no es hexadecimal")
        XCTAssertNil(normalizarCodigoDeTransferencia(""))
    }

    func testElCorreoSeEnmascaraParaNoDejarloEntero() {
        XCTAssertEqual(correoEnmascaradoParaMostrar("juan@gmail.com"), "ju***@gmail.com")
        XCTAssertEqual(correoEnmascaradoParaMostrar("a@x.com"), "a***@x.com")
        XCTAssertEqual(correoEnmascaradoParaMostrar("sin-arroba"), "sin-arroba")
    }

    func testElRepartoResumeLoQueSalio() {
        let datos = Data(#"{"sent":2,"failed":1,"results":[{"ticketId":"a","ok":true},{"ticketId":"b","ok":true},{"ticketId":"c","ok":false,"error":"Correo inválido"}]}"#.utf8)
        let r = ResultadoDeReparto.leer(datos)
        XCTAssertEqual(r.enviados, 2)
        XCTAssertEqual(r.fallidos, 1)
        XCTAssertEqual(r.resultados.last?.error, "Correo inválido")
        XCTAssertEqual(r.resumen, "Mandamos 2 y 1 no salieron. Revisa los correos marcados.")
        XCTAssertEqual(ResultadoDeReparto(enviados: 1, fallidos: 0, resultados: []).resumen, "Mandamos 1 boleto. Le mandamos un correo con el código.")
        XCTAssertEqual(ResultadoDeReparto(enviados: 0, fallidos: 3, resultados: []).resumen, "No pudimos mandar ningún boleto.")
    }

    func testElCuerpoDelRepartoLlevaLosCorreosLimpios() {
        let cuerpo = ReglasDeCuenta.cuerpoDeReparto([
            EnvioDeBoleto(ticketId: "a", correo: " ana@ejemplo.com ", mensaje: " hola "),
            EnvioDeBoleto(ticketId: "b", correo: "luis@ejemplo.com"),
        ])
        let filas = cuerpo["transfers"] as? [[String: Any]]
        XCTAssertEqual(filas?.count, 2)
        XCTAssertEqual(filas?.first?["toEmail"] as? String, "ana@ejemplo.com")
        XCTAssertEqual(filas?.first?["message"] as? String, "hola")
        XCTAssertNil(filas?.last?["message"])
        XCTAssertEqual(ReglasDeCuenta.erroresDeReparto(["a": "ana@ejemplo.com", "b": "mal", "c": "  "]), ["b": "Revisa este correo."])
    }

    func testElPerfilSeValidaYSeArmaParaElServidor() {
        XCTAssertNil(ReglasDeCuenta.validarPerfil(nombreCompleto: "Ana Pérez", celular: "222 123 4567"))
        XCTAssertNil(ReglasDeCuenta.validarPerfil(nombreCompleto: "Ana Pérez", celular: ""), "el celular es opcional")
        XCTAssertEqual(ReglasDeCuenta.validarPerfil(nombreCompleto: "  ", celular: "")?.campo, .nombre)
        XCTAssertEqual(ReglasDeCuenta.validarPerfil(nombreCompleto: "Ana", celular: "123")?.campo, .celular)

        let con = ReglasDeCuenta.cuerpoDePerfil(nombreCompleto: "  Ana   Pérez ", celular: "222 123 4567")
        XCTAssertEqual(con["fullName"] as? String, "Ana Pérez")
        XCTAssertEqual(con["phone"] as? String, "+522221234567")
        let sin = ReglasDeCuenta.cuerpoDePerfil(nombreCompleto: "Ana", celular: "")
        XCTAssertTrue(sin["phone"] is NSNull, "sin celular se manda null para quitarlo")
        XCTAssertEqual(ReglasDeCuenta.celularLegible("+522221234567"), "22 2123 4567")
    }

    func testLaContrasenaNuevaSigueLasReglasDelServidor() {
        func v(_ actual: String, _ nueva: String, _ rep: String, codigo: Bool = false, _ cod: String = "") -> String? {
            ReglasDeCuenta.validarContrasenaNueva(actual: actual, nueva: nueva, repetida: rep, conCodigo: codigo, codigo: cod)
        }
        XCTAssertNil(v("vieja-1234", "nueva-12345", "nueva-12345"))
        XCTAssertEqual(v("", "nueva-12345", "nueva-12345"), "Escribe tu contraseña actual.")
        XCTAssertEqual(v("vieja-1234", "corta", "corta"), "La contraseña nueva necesita 8 caracteres o más.")
        XCTAssertEqual(v("vieja-1234", "vieja-1234", "vieja-1234"), "La contraseña nueva es igual a la actual.")
        XCTAssertEqual(v("vieja-1234", "nueva-12345", "otra-123456"), "Las dos contraseñas nuevas no coinciden.")
        XCTAssertNil(v("", "nueva-12345", "nueva-12345", codigo: true, "123456"))
        XCTAssertEqual(v("", "nueva-12345", "nueva-12345", codigo: true, "123"), "Escribe el código de 6 dígitos que llegó a tu correo.")

        let porClave = ReglasDeCuenta.cuerpoDeContrasena(actual: "vieja", nueva: "nueva-12345", codigo: nil)
        XCTAssertEqual(porClave["currentPassword"] as? String, "vieja")
        XCTAssertNil(porClave["code"])
        let porCodigo = ReglasDeCuenta.cuerpoDeContrasena(actual: nil, nueva: "nueva-12345", codigo: "123 456")
        XCTAssertEqual(porCodigo["code"] as? String, "123456")
        XCTAssertNil(porCodigo["currentPassword"])
    }

    func testElTitularDelBoletoPideNombreCompleto() {
        XCTAssertNil(ReglasDeCuenta.validarTitular("Ana Pérez"))
        XCTAssertNotNil(ReglasDeCuenta.validarTitular(" A "))
        XCTAssertNotNil(ReglasDeCuenta.validarTitular(String(repeating: "x", count: 121)))
    }
}
