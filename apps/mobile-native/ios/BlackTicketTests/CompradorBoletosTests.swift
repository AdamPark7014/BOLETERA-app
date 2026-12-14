import XCTest

@testable import BlackTicket

// Pruebas de la parte de Boletos, QR, transferencia y reventa del comprador.
// Todo es lógica pura y JSON con la misma forma que arma el servidor: no hay red ni pantallas.
// Las claves de firma de estos boletos son inventadas.

private func datos(_ texto: String) -> Data { Data(texto.utf8) }

private func decodificar<T: Decodable>(_ tipo: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(tipo, from: datos(json))
}

private func instante(_ iso: String) throws -> Date {
    try XCTUnwrap(Formato.fecha(iso))
}

private let claveFalsa = String(repeating: "ab", count: 32)

/// Un evento con id, título y fecha de inicio (o sin fecha).
private func evento(_ id: String, inicio: String?) throws -> WalletEvent {
    let fecha = inicio.map { "\"\($0)\"" } ?? "null"
    return try decodificar(
        WalletEvent.self,
        "{\"id\":\"\(id)\",\"title\":\"Evento \(id)\",\"startsAt\":\(fecha)}"
    )
}

/// Un boleto con el estado y, si se quiere, el folio de su orden.
private func boleto(_ id: String, estado: String = "SOLD", folio: String? = nil) throws -> WalletTicket {
    let orden = folio.map { ",\"orderPublicId\":\"\($0)\"" } ?? ""
    return try decodificar(
        WalletTicket.self,
        "{\"id\":\"\(id)\",\"code\":\"BLT-\(id)\",\"status\":\"\(estado)\",\"signingKey\":\"\(claveFalsa)\"\(orden)}"
    )
}

private func cartera(_ id: String, inicio: String?, boletos: [WalletTicket] = []) throws -> Wallet {
    let e = try evento(id, inicio: inicio)
    return Wallet(publicId: "mine:\(id)", event: e, rotationSeconds: 15, tickets: boletos)
}

// MARK: Lectura de la cartera

final class CompradorBoletosCarteraTests: XCTestCase {

    /// `GET orders/mine/wallet`: eventos agrupados, con nombres alternativos de titular y puerta.
    private let miasJSON = #"""
    {
      "rotationSeconds": 15,
      "events": [
        {
          "event": { "id": "evt_1", "title": "Rock en Vivo", "startsAt": "2026-12-20T02:00:00.000Z", "venue": "Foro Sol" },
          "tickets": [
            { "id": "t1", "code": "BLT-0001", "section": "Platea", "row": "B", "seatNumber": "12",
              "status": "SOLD", "holderName": "Ana Pérez", "gate": "Puerta 3", "buyerType": null,
              "signingKey": "ababababababababababababababababababababababababababababababab" },
            { "id": "t2", "code": "BLT-0002", "section": "General", "row": null, "seatNumber": null,
              "status": "USED", "buyerName": "Luis Gómez", "entryGate": "Norte",
              "signingKey": "ababababababababababababababababababababababababababababababab" },
            { "id": "t3", "code": "BLT-0003", "status": "SOLD", "door": "Acceso 2", "buyerType": "Niño",
              "signingKey": "ababababababababababababababababababababababababababababababab" },
            { "id": "t4", "code": "BLT-0004", "section": "General", "status": "SOLD" }
          ]
        },
        {
          "event": { "id": "evt_2", "title": "Teatro", "startsAt": null, "venue": { "name": "Teatro Principal" } },
          "tickets": []
        }
      ]
    }
    """#

    /// `GET orders/:publicId/wallet`.
    private let ordenJSON = #"""
    {
      "publicId": "BLT-ABC123",
      "event": { "id": "evt_1", "title": "Rock en Vivo", "startsAt": "2026-12-20T02:00:00.000Z",
                 "venue": { "name": "Foro Sol" } },
      "rotationSeconds": 20,
      "tickets": [
        { "id": "t1", "code": "BLT-0001", "section": "Platea", "row": "B", "seatNumber": "12",
          "status": "SOLD", "holderName": null, "gate": null, "buyerType": "INAPAM",
          "signingKey": "ababababababababababababababababababababababababababababababab" },
        { "id": "t2", "code": "BLT-0002", "status": "SOLD",
          "signingKey": "ababababababababababababababababababababababababababababababab" }
      ]
    }
    """#

    func testCarteraDeLaCuentaAgrupaPorEventoYSaltaBoletosDanados() throws {
        let carteras = try WalletParser.mias(datos(miasJSON))
        XCTAssertEqual(carteras.count, 2)

        let primera = carteras[0]
        XCTAssertEqual(primera.publicId, "mine:evt_1")
        XCTAssertTrue(primera.esDeLaCuenta)
        XCTAssertEqual(primera.rotationSeconds, 15)
        XCTAssertEqual(primera.event.title, "Rock en Vivo")
        XCTAssertEqual(primera.event.venue, "Foro Sol")
        // t4 no trae clave de firma: se salta sin tirar la cartera completa.
        XCTAssertEqual(primera.tickets.map { $0.id }, ["t1", "t2", "t3"])

        let segunda = carteras[1]
        XCTAssertEqual(segunda.event.venue, "Teatro Principal")
        XCTAssertNil(segunda.event.startsAt)
        XCTAssertTrue(segunda.tickets.isEmpty)
    }

    func testBoletosTraenTitularPuertaEstadoYUbicacion() throws {
        let boletos = try WalletParser.mias(datos(miasJSON))[0].tickets

        XCTAssertEqual(boletos[0].holderName, "Ana Pérez")
        XCTAssertEqual(boletos[0].gate, "Puerta 3")
        XCTAssertEqual(boletos[0].ubicacion, "Platea · Fila B · Asiento 12")
        XCTAssertTrue(boletos[0].esUtilizable)
        XCTAssertNil(boletos[0].buyerType)

        // Nombres alternativos del servidor: `buyerName` y `entryGate`.
        XCTAssertEqual(boletos[1].holderName, "Luis Gómez")
        XCTAssertEqual(boletos[1].gate, "Norte")
        XCTAssertEqual(boletos[1].status, "USED")
        XCTAssertFalse(boletos[1].esUtilizable)
        XCTAssertEqual(boletos[1].etiquetaEstado, "Ya usado")
        XCTAssertEqual(boletos[1].ubicacion, "General")

        XCTAssertEqual(boletos[2].gate, "Acceso 2")
        XCTAssertEqual(boletos[2].buyerType, "Niño")
        XCTAssertEqual(boletos[2].ubicacion, "Admisión general")
        // En la cartera de la cuenta el folio no viene en el boleto.
        XCTAssertNil(boletos[2].orderPublicId)
    }

    func testCarteraDeUnaOrdenPoneElFolioATodosLosBoletos() throws {
        let orden = try WalletParser.orden(datos(ordenJSON))
        XCTAssertEqual(orden.publicId, "BLT-ABC123")
        XCTAssertFalse(orden.esDeLaCuenta)
        XCTAssertEqual(orden.rotationSeconds, 20)
        XCTAssertEqual(orden.event.venue, "Foro Sol")
        XCTAssertEqual(orden.tickets.count, 2)
        XCTAssertTrue(orden.tickets.allSatisfy { $0.orderPublicId == "BLT-ABC123" })
        XCTAssertEqual(orden.tickets[0].buyerType, "INAPAM")
        XCTAssertNil(orden.tickets[0].holderName)
    }

    func testOrdenConTodosLosBoletosDanadosSaleVaciaSinFallar() throws {
        let json = #"""
        { "publicId": "BLT-X", "event": { "id": "e", "title": "Evento" },
          "tickets": [ { "id": "t1" }, { "code": "sin-id" } ] }
        """#
        let orden = try WalletParser.orden(datos(json))
        XCTAssertTrue(orden.tickets.isEmpty)
        XCTAssertEqual(orden.rotationSeconds, RotatingTicketCode.rotationSeconds)
    }

    func testRespuestaSinEventoSiFalla() {
        XCTAssertThrowsError(try WalletParser.orden(datos("{\"publicId\":\"BLT-X\"}")))
    }
}

// MARK: Orden, fusión y folios

final class CompradorBoletosOrdenTests: XCTestCase {
    private let ahora: Date = {
        Formato.fecha("2026-12-12T18:00:00Z") ?? Date()
    }()

    func testProximosPrimeroYLuegoLosAnteriores() throws {
        let entrada: [Wallet] = [
            try cartera("pasado", inicio: "2026-12-01T20:00:00Z"),
            try cartera("lejano", inicio: "2027-01-10T02:00:00Z"),
            try cartera("sinfecha", inicio: nil),
            try cartera("cercano", inicio: "2026-12-20T02:00:00Z"),
            try cartera("terminado", inicio: "2026-12-12T10:00:00Z"),
            try cartera("enCurso", inicio: "2026-12-12T15:00:00Z"),
        ]
        let partes = CompradorBoletosLogica.separar(entrada, ahora: ahora)
        // Un evento que empezó hace 3 horas todavía cuenta como próximo (ventana de 6 horas).
        XCTAssertEqual(partes.proximos.map { $0.event.id }, ["enCurso", "cercano", "lejano", "sinfecha"])
        XCTAssertEqual(partes.anteriores.map { $0.event.id }, ["terminado", "pasado"])

        let todo = CompradorBoletosLogica.ordenar(entrada, ahora: ahora)
        XCTAssertEqual(
            todo.map { $0.event.id },
            ["enCurso", "cercano", "lejano", "sinfecha", "terminado", "pasado"]
        )
    }

    func testEventoYaPasoUsaSeisHoras() throws {
        XCTAssertFalse(CompradorBoletosLogica.eventoYaPaso("2026-12-12T12:30:00Z", ahora: ahora))
        XCTAssertTrue(CompradorBoletosLogica.eventoYaPaso("2026-12-12T11:59:00Z", ahora: ahora))
        XCTAssertFalse(CompradorBoletosLogica.eventoYaPaso(nil, ahora: ahora))
        XCTAssertFalse(CompradorBoletosLogica.eventoYaPaso("no es fecha", ahora: ahora))
    }

    func testFusionarSumaLosBoletosDeLaOrdenSinRepetirNiPerderElFolio() throws {
        let base = [
            try cartera("e1", inicio: "2026-12-20T02:00:00Z", boletos: [try boleto("t1"), try boleto("t2")]),
        ]
        let orden = Wallet(
            publicId: "BLT-1",
            event: try evento("e1", inicio: "2026-12-20T02:00:00Z"),
            rotationSeconds: 15,
            tickets: [try boleto("t1", folio: "BLT-1"), try boleto("t3", folio: "BLT-1")]
        )
        let mezcla = CompradorBoletosLogica.fusionar(base, con: orden)
        XCTAssertEqual(mezcla.count, 1)
        XCTAssertEqual(mezcla[0].publicId, "mine:e1")
        XCTAssertEqual(mezcla[0].tickets.map { $0.id }, ["t1", "t2", "t3"])
        XCTAssertEqual(mezcla[0].tickets[0].orderPublicId, "BLT-1")
        XCTAssertNil(mezcla[0].tickets[1].orderPublicId)
    }

    func testFusionarAgregaUnEventoNuevoYNoHaceNadaSinOrden() throws {
        let base = [try cartera("e1", inicio: nil)]
        let orden = Wallet(
            publicId: "BLT-9",
            event: try evento("e9", inicio: nil),
            rotationSeconds: 15,
            tickets: [try boleto("t9", folio: "BLT-9")]
        )
        XCTAssertEqual(CompradorBoletosLogica.fusionar(base, con: orden).map { $0.event.id }, ["e1", "e9"])
        XCTAssertEqual(CompradorBoletosLogica.fusionar(base, con: nil).map { $0.event.id }, ["e1"])
    }

    func testConFoliosSoloLlenaLosQueNoTraenFolio() throws {
        let entrada = [
            try cartera("e1", inicio: nil, boletos: [try boleto("t1"), try boleto("t2", folio: "BLT-PROPIO")]),
        ]
        let salida = CompradorBoletosLogica.conFolios(entrada, folios: ["t1": "BLT-1", "t2": "BLT-2", "t9": "BLT-9"])
        XCTAssertEqual(salida[0].tickets[0].orderPublicId, "BLT-1")
        XCTAssertEqual(salida[0].tickets[1].orderPublicId, "BLT-PROPIO")
        // Sin folios no cambia nada.
        XCTAssertEqual(CompradorBoletosLogica.conFolios(entrada, folios: [:]), entrada)
    }

    func testBoletosOrdenadosPoneLosVigentesPrimero() throws {
        let c = try cartera(
            "e1", inicio: nil,
            boletos: [try boleto("t1", estado: "USED"), try boleto("t2"), try boleto("t3", estado: "REFUNDED"), try boleto("t4")]
        )
        XCTAssertEqual(CompradorBoletosLogica.boletosOrdenados(c).map { $0.id }, ["t2", "t4", "t1", "t3"])
    }

    func testVendiblesSonLosVigentesDeEventosQueNoHanPasado() throws {
        let carteras = [
            try cartera("futuro", inicio: "2026-12-30T02:00:00Z", boletos: [try boleto("t1"), try boleto("t2", estado: "USED")]),
            try cartera("pasado", inicio: "2026-11-01T02:00:00Z", boletos: [try boleto("t3")]),
        ]
        let lista = CompradorBoletosLogica.vendibles(carteras, ahora: ahora)
        XCTAssertEqual(lista.map { $0.boleto.id }, ["t1"])
        XCTAssertEqual(lista.first?.evento.id, "futuro")
    }

    func testResumenDeCantidadDeBoletos() throws {
        let tres = try cartera("e", inicio: nil, boletos: [try boleto("a"), try boleto("b"), try boleto("c")])
        XCTAssertEqual(CompradorBoletosLogica.resumenCantidad(tres), "3 boletos")

        let uno = try cartera("e", inicio: nil, boletos: [try boleto("a")])
        XCTAssertEqual(CompradorBoletosLogica.resumenCantidad(uno), "1 boleto")

        let mezcla = try cartera("e", inicio: nil, boletos: [try boleto("a"), try boleto("b", estado: "USED"), try boleto("c")])
        XCTAssertEqual(CompradorBoletosLogica.resumenCantidad(mezcla), "3 boletos · 2 vigentes")

        let ninguno = try cartera("e", inicio: nil, boletos: [try boleto("a", estado: "USED")])
        XCTAssertEqual(CompradorBoletosLogica.resumenCantidad(ninguno), "1 boleto · ya no sirve")

        let vacia = try cartera("e", inicio: nil)
        XCTAssertEqual(CompradorBoletosLogica.resumenCantidad(vacia), "Sin boletos")
        XCTAssertEqual(CompradorBoletosLogica.textoBoletos(1), "1 boleto")
        XCTAssertEqual(CompradorBoletosLogica.textoBoletos(0), "0 boletos")
    }

    func testDiaYMesParaElCartel() throws {
        let partes = try XCTUnwrap(CompradorBoletosLogica.diaYMes("2026-12-12T18:00:00Z"))
        XCTAssertEqual(partes.dia, "12")
        XCTAssertEqual(partes.mes, "DIC")
        XCTAssertNil(CompradorBoletosLogica.diaYMes(nil))
    }
}

// MARK: Textos del boleto, estados y validaciones

final class CompradorBoletosLogicaTests: XCTestCase {

    func testCeldasSiempreTraenZonaYSoloFilaYAsientoSiExisten() {
        let completo = CompradorBoletosLogica.celdas(zona: "Platea", fila: "B", asiento: "12")
        XCTAssertEqual(completo.map { $0.etiqueta }, ["Zona", "Fila", "Asiento"])
        XCTAssertEqual(completo.map { $0.valor }, ["Platea", "B", "12"])

        let general = CompradorBoletosLogica.celdas(zona: nil, fila: "  ", asiento: nil)
        XCTAssertEqual(general, [CeldaBoleto(etiqueta: "Zona", valor: "General")])

        let sinFila = CompradorBoletosLogica.celdas(zona: "VIP", fila: nil, asiento: "4")
        XCTAssertEqual(sinFila.map { $0.etiqueta }, ["Zona", "Asiento"])
    }

    func testEstadoDeUnBoletoQueYaNoSirve() throws {
        let usado = CompradorBoletosLogica.estadoInactivo(try boleto("t", estado: "USED"))
        XCTAssertEqual(usado.titulo, "Ya se usó")
        XCTAssertEqual(usado.detalle, "Este boleto se escaneó en la puerta.")

        XCTAssertEqual(CompradorBoletosLogica.estadoInactivo(try boleto("t", estado: "REFUNDED")).titulo, "Reembolsado")
        XCTAssertEqual(CompradorBoletosLogica.estadoInactivo(try boleto("t", estado: "CANCELLED")).titulo, "Cancelado")
        XCTAssertEqual(CompradorBoletosLogica.estadoInactivo(try boleto("t", estado: "TRANSFERRED")).titulo, "Transferido")
        XCTAssertEqual(CompradorBoletosLogica.estadoInactivo(try boleto("t", estado: "used")).titulo, "Ya se usó")

        let raro = CompradorBoletosLogica.estadoInactivo(try boleto("t", estado: "RESOLD"))
        XCTAssertEqual(raro.titulo, "No disponible")
        XCTAssertTrue(raro.detalle.contains("Resold"))
    }

    func testPuertaYTitular() throws {
        XCTAssertEqual(CompradorBoletosLogica.puerta("Puerta 3"), "Puerta 3")
        // Sin puerta asignada no se enseña una fila de relleno («Puerta según el recinto»).
        XCTAssertNil(CompradorBoletosLogica.puerta(nil))
        XCTAssertNil(CompradorBoletosLogica.puerta("   "))

        let sinNombre = try boleto("t")
        XCTAssertEqual(CompradorBoletosLogica.titular(sinNombre, respaldo: "Ana Pérez"), "Ana Pérez")
        XCTAssertNil(CompradorBoletosLogica.titular(sinNombre, respaldo: nil))

        let conNombre = try decodificar(
            WalletTicket.self,
            "{\"id\":\"t\",\"code\":\"c\",\"signingKey\":\"\(claveFalsa)\",\"holderName\":\"Luis Gómez\"}"
        )
        XCTAssertEqual(CompradorBoletosLogica.titular(conNombre, respaldo: "Ana Pérez"), "Luis Gómez")
    }

    func testLineaDeFechaYRecinto() throws {
        let e = try decodificar(
            WalletEvent.self,
            #"{"id":"e","title":"Rock","startsAt":"2026-12-20T02:00:00Z","venue":"Foro Sol"}"#
        )
        let linea = CompradorBoletosLogica.lineaFechaYRecinto(e)
        XCTAssertTrue(linea.hasSuffix("Foro Sol"))
        XCTAssertTrue(linea.contains("·"))

        let sinNada = try decodificar(WalletEvent.self, #"{"id":"e","title":"Rock"}"#)
        XCTAssertEqual(CompradorBoletosLogica.lineaFechaYRecinto(sinNada), "")
    }

    func testNombreDelPdfNoDejaCaracteresRaros() {
        XCTAssertEqual(CompradorBoletosLogica.nombrePdf(folio: "BLT-ABC123"), "boletos-BLT-ABC123.pdf")
        XCTAssertEqual(CompradorBoletosLogica.nombrePdf(folio: "../../etc/x"), "boletos-etcx.pdf")
        XCTAssertEqual(CompradorBoletosLogica.nombrePdf(folio: ""), "boletos-orden.pdf")
    }

    // MARK: Correo

    func testCorreoValido() {
        for bueno in ["ana@correo.com", "a.b+c@sub.dominio.mx", "  ana@correo.com  "] {
            XCTAssertTrue(CompradorBoletosLogica.correoValido(bueno), bueno)
        }
        for malo in ["", "ana", "ana@", "@correo.com", "ana@correo", "ana@@correo.com", "ana @correo.com", "ana@correo.", "ana@.com", "ana@correo.c"] {
            XCTAssertFalse(CompradorBoletosLogica.correoValido(malo), malo)
        }
    }

    func testMensajeDeCorreoSoloCuandoHayAlgoMalEscrito() {
        XCTAssertNil(CompradorBoletosLogica.mensajeCorreo(""))
        XCTAssertNil(CompradorBoletosLogica.mensajeCorreo("ana@correo.com"))
        XCTAssertNotNil(CompradorBoletosLogica.mensajeCorreo("ana@correo"))
    }

    // MARK: CLABE

    func testClabeValidaConDigitoVerificador() {
        XCTAssertEqual(CompradorBoletosLogica.digitoControlClabe("00201007777777777"), 1)
        XCTAssertTrue(CompradorBoletosLogica.clabeValida("002010077777777771"))
        XCTAssertTrue(CompradorBoletosLogica.clabeValida("012180000112345671"))
        XCTAssertTrue(CompradorBoletosLogica.clabeValida("032900000000000000"))
        // La gente la pega con espacios o guiones.
        XCTAssertTrue(CompradorBoletosLogica.clabeValida("0020 1007 7777 7777 71"))
        XCTAssertTrue(CompradorBoletosLogica.clabeValida("002-010-077777777771"))
    }

    func testClabeInvalida() {
        XCTAssertFalse(CompradorBoletosLogica.clabeValida("002010077777777772"), "dígito verificador mal")
        XCTAssertFalse(CompradorBoletosLogica.clabeValida("00201007777777777"), "17 dígitos")
        XCTAssertFalse(CompradorBoletosLogica.clabeValida("0020100777777777712"), "19 dígitos")
        XCTAssertFalse(CompradorBoletosLogica.clabeValida(""))
        XCTAssertFalse(CompradorBoletosLogica.clabeValida("abcdefghijklmnopqr"))
        XCTAssertNil(CompradorBoletosLogica.digitoControlClabe("123"))
    }

    func testClabeLimpiaQuitaTodoLoQueNoSeaDigito() {
        XCTAssertEqual(CompradorBoletosLogica.clabeLimpia(" 0020-1007 abc 7777777771 "), "002010077777777771")
        XCTAssertEqual(CompradorBoletosLogica.clabeLimpia("٣٤٥"), "", "los dígitos de otros alfabetos no cuentan")
    }

    func testMensajeDeClabe() {
        XCTAssertNil(CompradorBoletosLogica.mensajeClabe(""))
        XCTAssertNil(CompradorBoletosLogica.mensajeClabe("002010077777777771"))
        XCTAssertEqual(CompradorBoletosLogica.mensajeClabe("12345"), "La CLABE tiene 18 dígitos (llevas 5).")
        let digito = CompradorBoletosLogica.mensajeClabe("002010077777777772")
        XCTAssertEqual(digito, "Esa CLABE no es válida: el dígito verificador no coincide. Revísala en tu app bancaria.")
    }

    // MARK: Precio

    func testPrecioPositivo() {
        XCTAssertEqual(CompradorBoletosLogica.precio("850"), 850)
        XCTAssertEqual(CompradorBoletosLogica.precio("850.50"), 850.5)
        XCTAssertEqual(CompradorBoletosLogica.precio(".5"), 0.5)
        XCTAssertNil(CompradorBoletosLogica.precio("0"))
        XCTAssertNil(CompradorBoletosLogica.precio("0.00"))
        XCTAssertNil(CompradorBoletosLogica.precio(""))
        XCTAssertNil(CompradorBoletosLogica.precio("abc"))
        XCTAssertNil(CompradorBoletosLogica.precio("-"))
    }

    func testPrecioLimpioDejaDigitosYUnPuntoConDosDecimales() {
        XCTAssertEqual(CompradorBoletosLogica.precioLimpio("12.345"), "12.34")
        XCTAssertEqual(CompradorBoletosLogica.precioLimpio("1.2.3"), "1.23")
        XCTAssertEqual(CompradorBoletosLogica.precioLimpio("$ 1,200"), "1200")
        XCTAssertEqual(CompradorBoletosLogica.precioLimpio("850,50"), "850.50")
        XCTAssertEqual(CompradorBoletosLogica.precioLimpio(".5"), "0.5")
        XCTAssertEqual(CompradorBoletosLogica.precioLimpio("12345678901"), "1234567")
        XCTAssertEqual(CompradorBoletosLogica.precioLimpio("abc"), "")
    }

    func testPermisoParaTransferir() {
        let propiedad = PropiedadBoletos(folioPorBoleto: ["t1": "BLT-1"], propios: ["t1"], completa: true)
        XCTAssertEqual(
            CompradorBoletosLogica.permisoTransferir(idBoleto: "t1", propiedad: propiedad, pendientes: []),
            .permitida
        )
        // Un boleto que no es de ninguna orden de la cuenta llegó por transferencia.
        XCTAssertEqual(
            CompradorBoletosLogica.permisoTransferir(idBoleto: "t2", propiedad: propiedad, pendientes: []),
            .recibida
        )
        // Si la lista de órdenes pudo quedar corta, no se le niega nada a nadie.
        let corta = PropiedadBoletos(folioPorBoleto: [:], propios: ["t1"], completa: false)
        XCTAssertEqual(
            CompradorBoletosLogica.permisoTransferir(idBoleto: "t2", propiedad: corta, pendientes: []),
            .permitida
        )
        XCTAssertNil(corta.esPropio("t2"))
        XCTAssertEqual(corta.esPropio("t1"), true)
        XCTAssertEqual(propiedad.esPropio("t2"), false)

        let oferta = TransferenciaPendiente(
            id: "x1", ticketId: "t1", correoDestino: "luis@correo.com", estado: "PENDING", venceEn: nil
        )
        XCTAssertEqual(
            CompradorBoletosLogica.permisoTransferir(idBoleto: "t1", propiedad: propiedad, pendientes: [oferta]),
            .ofrecida(correo: "luis@correo.com", id: "x1")
        )
    }
}

// MARK: Órdenes de la cuenta (folios y propiedad)

final class CompradorBoletosOrdenesCuentaTests: XCTestCase {

    /// `GET orders/mine`: arreglo de órdenes con `items[].tickets[].id`.
    private let ordenesJSON = #"""
    [
      { "publicId": "BLT-1", "status": "COMPLETED", "total": "1700.00",
        "items": [ { "id": "i1", "tickets": [ { "id": "t1" }, { "id": "t2" } ] } ] },
      { "publicId": "BLT-2", "status": "PENDING",
        "items": [ { "id": "i2", "tickets": [ { "id": "t3" } ] } ] },
      { "publicId": "BLT-3", "status": "PARTIALLY_REFUNDED",
        "items": [ { "id": "i3", "tickets": [ { "id": "t4" }, { "sin": "id" } ] } ] },
      { "status": "COMPLETED", "items": [] }
    ]
    """#

    func testSacaElFolioDeLasOrdenesPagadasYLosBoletosDeLaCuenta() {
        let propiedad = OrdenesCuentaParser.leer(datos(ordenesJSON))
        XCTAssertEqual(propiedad.folioPorBoleto, ["t1": "BLT-1", "t2": "BLT-1", "t4": "BLT-3"])
        XCTAssertEqual(propiedad.propios, ["t1", "t2", "t3", "t4"])
        XCTAssertTrue(propiedad.completa)
        XCTAssertEqual(propiedad.esPropio("t3"), true)
        XCTAssertEqual(propiedad.esPropio("t9"), false)
    }

    func testUnaListaTopadaOSinBoletosNoAfirmaQueUnBoletoSeaAjeno() {
        // 50 órdenes = el servidor pudo cortar la lista.
        let ordenes = (1...OrdenesCuentaParser.topeDelServidor)
            .map { "{\"publicId\":\"BLT-\($0)\",\"status\":\"COMPLETED\",\"items\":[{\"tickets\":[{\"id\":\"t\($0)\"}]}]}" }
            .joined(separator: ",")
        let topada = OrdenesCuentaParser.leer(datos("[\(ordenes)]"))
        XCTAssertFalse(topada.completa)
        XCTAssertNil(topada.esPropio("otro"))
        XCTAssertEqual(topada.esPropio("t7"), true)

        // Hay órdenes pero ningún boleto legible: la forma cambió, no se sabe nada.
        let sinBoletos = OrdenesCuentaParser.leer(datos(#"[{"publicId":"BLT-1","status":"COMPLETED","items":[]}]"#))
        XCTAssertFalse(sinBoletos.completa)
        XCTAssertNil(sinBoletos.esPropio("t1"))
    }

    func testSinOrdenesLaListaEstaCompletaYNingunBoletoEsPropio() {
        let vacia = OrdenesCuentaParser.leer(datos("[]"))
        XCTAssertTrue(vacia.completa)
        XCTAssertEqual(vacia.esPropio("t1"), false)
    }

    func testRespuestaIlegibleNoSabeNada() {
        let rota = OrdenesCuentaParser.leer(datos("no es json"))
        XCTAssertEqual(rota, PropiedadBoletos.vacia)
        XCTAssertNil(rota.esPropio("t1"))
    }
}

// MARK: Transferencias en espera

final class CompradorBoletosTransferenciaTests: XCTestCase {

    /// `GET tickets/transfer/mine`: `{ sent, received }` con filas completas de Prisma.
    private let json = #"""
    {
      "sent": [
        { "id": "x1", "ticketId": "t1", "fromUserId": "u1", "toEmail": "luis@correo.com", "status": "PENDING",
          "transferCode": "ABC", "expiresAt": "2099-01-01T00:00:00.000Z", "createdAt": "2026-12-01T00:00:00.000Z" },
        { "id": "x2", "ticketId": "t2", "toEmail": "ana@correo.com", "status": "ACCEPTED",
          "expiresAt": "2099-01-01T00:00:00.000Z" },
        { "id": "x3", "ticketId": "t3", "toEmail": "eva@correo.com", "status": "PENDING",
          "expiresAt": "2020-01-01T00:00:00.000Z" },
        { "id": "x4", "ticketId": "t4", "toEmail": "sin@vencimiento.com", "status": "pending" },
        { "ticketId": "sin-id" }
      ],
      "received": [ { "id": "r1", "ticketId": "t9", "toEmail": "yo@correo.com", "status": "PENDING" } ]
    }
    """#

    func testSoloLasOfertasVivasQueLaPersonaHizo() throws {
        let ahora = try instante("2026-12-12T18:00:00Z")
        let vivas = TransferenciasParser.pendientes(datos(json), ahora: ahora)
        XCTAssertEqual(vivas.map { $0.id }, ["x1", "x4"])
        XCTAssertEqual(vivas[0].ticketId, "t1")
        XCTAssertEqual(vivas[0].correoDestino, "luis@correo.com")
    }

    func testRespuestaIlegibleNoTraeOfertas() {
        XCTAssertTrue(TransferenciasParser.pendientes(datos("[]")).isEmpty)
        XCTAssertTrue(TransferenciasParser.pendientes(datos("basura")).isEmpty)
    }
}

// MARK: Reventa

final class CompradorBoletosReventaTests: XCTestCase {

    private let ahora: Date = {
        Formato.fecha("2026-12-12T18:00:00Z") ?? Date()
    }()

    // MARK: Lo que ya existía en la capa de datos (`CompraModelos.swift`)

    private let anuncioExistente = #"""
    { "id": "lst_1", "askingPrice": "850.00", "currency": "MXN", "status": "ACTIVE",
      "event": { "title": "Rock en Vivo" },
      "ticket": { "section": "Platea", "row": "B", "seatNumber": "12" } }
    """#

    func testAnuncioReventaSeLeeEnTresFormasDeRespuesta() {
        let uno = anuncioExistente
        let dano = #"{ "askingPrice": 10 }"#
        // En `{items}` y `{listings}` un anuncio dañado se salta; el arreglo suelto de este parser es de todo o nada,
        // por eso aquí va sin dañados (el parser nuevo, `ReventaAnunciosParser`, sí los salta en cualquier forma).
        let formas: [String] = [
            "{\"items\":[\(uno),\(dano),\(uno)]}",
            "{\"listings\":[\(uno),\(dano),\(uno)]}",
            "[\(uno),\(uno)]",
        ]
        for forma in formas {
            let anuncios = ReventaParser.anuncios(datos(forma))
            XCTAssertEqual(anuncios.count, 2, forma)
            XCTAssertEqual(anuncios.first?.id, "lst_1")
            XCTAssertEqual(anuncios.first?.askingPrice, 850)
            XCTAssertEqual(anuncios.first?.eventTitle, "Rock en Vivo")
            XCTAssertEqual(anuncios.first?.seatLabel, "Platea · Fila B · Asiento 12")
        }
        XCTAssertTrue(ReventaParser.anuncios(datos("basura")).isEmpty)
    }

    func testVentaReventaExistenteSeLeeEnArregloYEnSobre() {
        let venta = #"""
        { "id": "v1", "event": { "title": "Rock" }, "askingPrice": 900, "status": "SOLD",
          "payout": { "status": "PAID" }, "netAmount": "810.00" }
        """#
        let enArreglo = VentasReventaParser.ventas(datos("[\(venta)]"))
        let enSobre = VentasReventaParser.ventas(datos("{\"items\":[\(venta)]}"))
        for ventas in [enArreglo, enSobre] {
            XCTAssertEqual(ventas.count, 1)
            XCTAssertEqual(ventas.first?.eventTitle, "Rock")
            XCTAssertEqual(ventas.first?.payoutStatus, "PAID")
            XCTAssertEqual(ventas.first?.netAmount, 810)
        }
    }

    // MARK: Anuncios con la forma real del servidor (`resale.service.ts`, `listActiveListings`)

    private let anunciosServidor = #"""
    [
      { "id": "lst_1", "status": "ACTIVE", "askingPrice": "850.00", "fee": "42.50", "currency": "MXN",
        "sellerId": "usr_vendedor",
        "ticket": { "id": "t1", "section": "Platea", "row": "B", "seatNumber": "12", "eventId": "evt_1",
                    "offer": { "basePrice": "700.00" },
                    "event": { "id": "evt_1", "title": "Rock en Vivo", "startsAt": "2099-12-20T02:00:00.000Z" } },
        "priceComparison": { "originalPrice": 700, "resalePrice": 850, "markup": 21.4 } },
      { "id": "lst_2", "status": "ACTIVE", "askingPrice": 500, "sellerId": "usr_yo",
        "ticket": { "section": "General", "event": { "id": "evt_1", "title": "Rock en Vivo",
                                                    "startsAt": "2099-12-20T02:00:00.000Z" } } },
      { "id": "lst_3", "askingPrice": "300.00", "sellerId": "usr_otro",
        "ticket": { "event": { "id": "evt_old", "title": "Evento viejo", "startsAt": "2020-01-01T02:00:00.000Z" } } },
      { "id": "lst_4", "askingPrice": "100.00", "seatLabel": "Palco 4", "eventTitle": "Sin objeto ticket" },
      { "sin": "id" }
    ]
    """#

    func testAnuncioDelServidorTomaElEventoDeTicketEvent() throws {
        let anuncios = ReventaAnunciosParser.anuncios(datos(anunciosServidor))
        XCTAssertEqual(anuncios.map { $0.id }, ["lst_1", "lst_2", "lst_3", "lst_4"])

        let primero = anuncios[0]
        XCTAssertEqual(primero.evento, "Rock en Vivo")
        XCTAssertEqual(primero.eventoId, "evt_1")
        XCTAssertEqual(primero.empiezaEn, "2099-12-20T02:00:00.000Z")
        XCTAssertEqual(primero.precio, 850)
        XCTAssertEqual(primero.cargo, 42.5)
        XCTAssertEqual(primero.precioOriginal, 700)
        XCTAssertEqual(primero.moneda, "MXN")
        XCTAssertEqual(primero.lugar, "Platea · Fila B · Asiento 12")
        XCTAssertEqual(primero.vendedorId, "usr_vendedor")

        XCTAssertEqual(anuncios[1].precio, 500)
        XCTAssertEqual(anuncios[1].moneda, "MXN")
        XCTAssertEqual(anuncios[1].lugar, "General")
        // Respaldo cuando el servidor manda los textos sueltos.
        XCTAssertEqual(anuncios[3].evento, "Sin objeto ticket")
        XCTAssertEqual(anuncios[3].lugar, "Palco 4")
    }

    func testAnunciosVisiblesSinLosPropiosNiLosDeEventosQueYaEmpezaron() throws {
        let todos = ReventaAnunciosParser.anuncios(datos(anunciosServidor))
        let visibles = ReventaAnunciosParser.visibles(todos, usuarioId: "usr_yo", ahora: ahora)
        XCTAssertEqual(visibles.map { $0.id }, ["lst_1", "lst_4"])

        // Sin sesión no se esconde ninguno por ser propio.
        let sinSesion = ReventaAnunciosParser.visibles(todos, usuarioId: nil, ahora: ahora)
        XCTAssertEqual(sinSesion.map { $0.id }, ["lst_1", "lst_2", "lst_4"])
    }

    func testAnunciosEnLasTresFormasDeRespuestaTambienConElModeloNuevo() throws {
        let uno = #"{ "id": "lst_1", "askingPrice": "850.00", "ticket": { "event": { "title": "Rock" } } }"#
        for forma in ["{\"items\":[\(uno)]}", "{\"listings\":[\(uno)]}", "[\(uno)]"] {
            let anuncios = try ReventaAnunciosParser.leer(datos(forma))
            XCTAssertEqual(anuncios.count, 1, forma)
            XCTAssertEqual(anuncios.first?.evento, "Rock")
        }
        XCTAssertThrowsError(try ReventaAnunciosParser.leer(datos("{\"error\":\"x\"}")))
        XCTAssertTrue(ReventaAnunciosParser.anuncios(datos("basura")).isEmpty)
    }

    // MARK: Compra

    func testCompraIniciadaLeeLaLigaDePagoDePayment() throws {
        let json = #"""
        { "publicId": "RV-ABC", "status": "PENDING", "eventTitle": "Rock en Vivo",
          "amount": "892.50", "fee": "42.50", "currency": "MXN", "expiresAt": "2026-12-12T18:15:00.000Z",
          "payment": { "redirectUrl": "https://pagos.ejemplo.mx/checkout/abc", "demo": false } }
        """#
        let compra = try decodificar(ReventaCompraIniciada.self, json)
        XCTAssertEqual(compra.publicId, "RV-ABC")
        XCTAssertEqual(compra.estado, "PENDING")
        XCTAssertEqual(compra.evento, "Rock en Vivo")
        XCTAssertEqual(compra.total, 892.5)
        XCTAssertEqual(compra.cargo, 42.5)
        XCTAssertEqual(compra.moneda, "MXN")
        XCTAssertEqual(compra.urlPago, "https://pagos.ejemplo.mx/checkout/abc")
        XCTAssertFalse(compra.demo)
    }

    func testCompraIniciadaAceptaPaymentActionYElModoDemo() throws {
        let vieja = try decodificar(
            ReventaCompraIniciada.self,
            #"{ "id": "RV-1", "paymentAction": { "redirectUrl": "https://pagos.ejemplo.mx/x" } }"#
        )
        XCTAssertEqual(vieja.publicId, "RV-1")
        XCTAssertEqual(vieja.urlPago, "https://pagos.ejemplo.mx/x")
        XCTAssertEqual(vieja.estado, "PENDING")

        let demo = try decodificar(
            ReventaCompraIniciada.self,
            #"{ "publicId": "RV-2", "payment": { "redirectUrl": null, "demo": true } }"#
        )
        XCTAssertNil(demo.urlPago)
        XCTAssertTrue(demo.demo)

        XCTAssertThrowsError(try decodificar(ReventaCompraIniciada.self, #"{ "status": "PENDING" }"#))
    }

    func testLigaDePagoSoloHttpHttpsORutaDeLaWeb() {
        XCTAssertEqual(CompradorBoletosLogica.urlDePago("https://pagos.ejemplo.mx/x")?.absoluteString, "https://pagos.ejemplo.mx/x")
        XCTAssertNotNil(CompradorBoletosLogica.urlDePago("http://pagos.ejemplo.mx/x"))
        let relativa = CompradorBoletosLogica.urlDePago("/pagar/abc")
        XCTAssertEqual(relativa?.path, "/pagar/abc")
        XCTAssertNil(CompradorBoletosLogica.urlDePago("javascript:alert(1)"))
        XCTAssertNil(CompradorBoletosLogica.urlDePago("//otro-sitio.com/x"))
        XCTAssertNil(CompradorBoletosLogica.urlDePago("file:///etc/passwd"))
        XCTAssertNil(CompradorBoletosLogica.urlDePago(nil))
        XCTAssertNil(CompradorBoletosLogica.urlDePago("   "))
    }

    func testResultadoDelPagoSegunElEstadoDeLaOrden() {
        XCTAssertEqual(CompradorBoletosLogica.resultadoPago("COMPLETED"), .pagada)
        XCTAssertEqual(CompradorBoletosLogica.resultadoPago("completed"), .pagada)
        XCTAssertEqual(CompradorBoletosLogica.resultadoPago("FAILED"), .fallida)
        XCTAssertEqual(CompradorBoletosLogica.resultadoPago("CANCELLED"), .fallida)
        XCTAssertEqual(CompradorBoletosLogica.resultadoPago("EXPIRED"), .fallida)
        XCTAssertEqual(CompradorBoletosLogica.resultadoPago("PENDING_REFUND"), .devolucion)
        XCTAssertEqual(CompradorBoletosLogica.resultadoPago("REFUNDED"), .devolucion)
        XCTAssertEqual(CompradorBoletosLogica.resultadoPago("PENDING"), .pendiente)
        XCTAssertEqual(CompradorBoletosLogica.resultadoPago("algo nuevo"), .pendiente)
        XCTAssertEqual(CompradorBoletosLogica.segundosEntreRevisiones, 3)
        XCTAssertEqual(CompradorBoletosLogica.esperaMaximaPago, 120)
    }

    func testEstadoDelPagoLeeElFolioDeLaOrdenNueva() throws {
        let pagada = try decodificar(
            ReventaPagoEstado.self,
            #"{ "id": "c1", "publicId": "RV-ABC", "status": "COMPLETED", "orderPublicId": "RV-ORD1" }"#
        )
        XCTAssertEqual(pagada.estado, "COMPLETED")
        XCTAssertEqual(pagada.ordenPublicId, "RV-ORD1")

        let pendiente = try decodificar(ReventaPagoEstado.self, #"{ "status": "PENDING", "orderPublicId": null }"#)
        XCTAssertNil(pendiente.ordenPublicId)
        let sinNada = try decodificar(ReventaPagoEstado.self, "{}")
        XCTAssertEqual(sinNada.estado, "PENDING")
    }

    // MARK: Mis ventas

    /// `GET resale/mine` (`resale-checkout.service.ts`, `sellerSummary`).
    private let ventasServidor = #"""
    [
      { "id": "v1", "status": "SOLD", "askingPrice": "900.00", "currency": "MXN",
        "listedAt": "2026-12-01T10:00:00.000Z", "soldAt": "2026-12-05T12:00:00.000Z",
        "event": { "title": "Rock en Vivo", "startsAt": "2026-12-20T02:00:00.000Z", "slug": "rock" },
        "seat": "Platea · B · 12",
        "payout": { "amount": "810.00", "status": "PENDING", "soldAt": "2026-12-05T12:00:00.000Z" } },
      { "id": "v2", "status": "ACTIVE", "askingPrice": "500.00", "currency": "MXN",
        "listedAt": "2026-12-10T10:00:00.000Z", "soldAt": null,
        "event": { "title": "Teatro", "startsAt": "2027-01-10T02:00:00.000Z", "slug": "teatro" },
        "seat": "General", "payout": null },
      { "id": "v3", "status": "SOLD", "askingPrice": 300,
        "event": { "title": "Concierto" }, "payout": { "amount": 270, "status": "PAID" } },
      { "sin": "id" }
    ]
    """#

    func testMisVentasLeenPayoutAsientoYFechas() throws {
        let ventas = ReventaMisVentasParser.ventas(datos(ventasServidor))
        XCTAssertEqual(ventas.map { $0.id }, ["v1", "v2", "v3"])

        let vendida = ventas[0]
        XCTAssertEqual(vendida.evento, "Rock en Vivo")
        XCTAssertEqual(vendida.lugar, "Platea · B · 12")
        XCTAssertEqual(vendida.precio, 900)
        XCTAssertEqual(vendida.neto, 810)
        XCTAssertEqual(vendida.estadoDeposito, "PENDING")
        XCTAssertEqual(vendida.empiezaEn, "2026-12-20T02:00:00.000Z")
        XCTAssertEqual(vendida.vendidoEn, "2026-12-05T12:00:00.000Z")
        XCTAssertFalse(vendida.estaActiva)

        let activa = ventas[1]
        XCTAssertTrue(activa.estaActiva)
        XCTAssertNil(activa.neto)
        XCTAssertNil(activa.estadoDeposito)
        XCTAssertNil(activa.vendidoEn)

        XCTAssertEqual(ventas[2].estadoDeposito, "PAID")
        XCTAssertEqual(ventas[2].neto, 270)
    }

    func testMisVentasEnSobreYErrorSiNoEsUnaLista() throws {
        let uno = #"{ "id": "v1", "status": "ACTIVE", "askingPrice": "10.00" }"#
        XCTAssertEqual(try ReventaMisVentasParser.leer(datos("{\"items\":[\(uno)]}")).count, 1)
        XCTAssertEqual(try ReventaMisVentasParser.leer(datos("[\(uno)]")).count, 1)
        XCTAssertThrowsError(try ReventaMisVentasParser.leer(datos("{\"error\":1}")))
        XCTAssertTrue(ReventaMisVentasParser.ventas(datos("basura")).isEmpty)
    }

    func testEtiquetasDeVentaYDeDeposito() {
        XCTAssertEqual(CompradorBoletosLogica.etiquetaDeposito("PAID"), "Depositado")
        XCTAssertEqual(CompradorBoletosLogica.etiquetaDeposito("PENDING"), "Depósito en proceso")
        XCTAssertEqual(CompradorBoletosLogica.etiquetaDeposito("paid"), "Depositado")
        XCTAssertNil(CompradorBoletosLogica.etiquetaDeposito(nil))
        XCTAssertNil(CompradorBoletosLogica.etiquetaDeposito(""))
        XCTAssertEqual(CompradorBoletosLogica.etiquetaDeposito("FAILED"), "Failed")

        XCTAssertEqual(CompradorBoletosLogica.etiquetaEstadoVenta("ACTIVE"), "En venta")
        XCTAssertEqual(CompradorBoletosLogica.etiquetaEstadoVenta("SOLD"), "Vendido")
        XCTAssertEqual(CompradorBoletosLogica.etiquetaEstadoVenta("CANCELLED"), "Quitado de la venta")
        XCTAssertEqual(CompradorBoletosLogica.etiquetaEstadoVenta("DELISTED"), "Retirado")
        XCTAssertEqual(CompradorBoletosLogica.etiquetaEstadoVenta("EXPIRED"), "Venció")
        XCTAssertEqual(CompradorBoletosLogica.etiquetaEstadoVenta(nil), "Sin estado")
    }

    func testAvisaQueHaceFaltaLaClabeSoloSiHayDepositosPorRecibir() {
        let vendidaPendiente = ReventaMiVenta(
            id: "v1", evento: nil, lugar: nil, empiezaEn: nil, estado: "SOLD", precio: 10, neto: 9,
            estadoDeposito: "PENDING", publicadoEn: nil, vendidoEn: nil
        )
        let vendidaDepositada = ReventaMiVenta(
            id: "v2", evento: nil, lugar: nil, empiezaEn: nil, estado: "SOLD", precio: 10, neto: 9,
            estadoDeposito: "PAID", publicadoEn: nil, vendidoEn: nil
        )
        let activa = ReventaMiVenta(
            id: "v3", evento: nil, lugar: nil, empiezaEn: nil, estado: "ACTIVE", precio: 10, neto: nil,
            estadoDeposito: nil, publicadoEn: nil, vendidoEn: nil
        )
        XCTAssertTrue(CompradorBoletosLogica.requiereClabe(ventas: [vendidaPendiente], clabeGuardada: false))
        XCTAssertFalse(CompradorBoletosLogica.requiereClabe(ventas: [vendidaPendiente], clabeGuardada: true))
        XCTAssertFalse(CompradorBoletosLogica.requiereClabe(ventas: [vendidaDepositada, activa], clabeGuardada: false))
        XCTAssertFalse(CompradorBoletosLogica.requiereClabe(ventas: [], clabeGuardada: false))
    }
}
