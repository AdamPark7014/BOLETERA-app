import XCTest
@testable import BlackTicket

/// La hora de un evento se lee en la zona de SU recinto, no en la del teléfono ni en la de México por costumbre (Adam, 21-12-2026).
/// Todas estas pruebas ponen el teléfono en Madrid (`NSTimeZone.default`) y leen eventos de Cancún y de Tijuana: si algo se
/// escapara a la zona del teléfono, el día o la hora saldrían corridos. Gemelas de `event-time` de la web.
final class FormatoZonaEventoTests: XCTestCase {

    private var zonaDelTelefono: TimeZone = TimeZone.current

    override func setUp() {
        super.setUp()
        zonaDelTelefono = NSTimeZone.default
        NSTimeZone.default = TimeZone(identifier: "Europe/Madrid") ?? TimeZone.current
    }

    override func tearDown() {
        NSTimeZone.default = zonaDelTelefono
        super.tearDown()
    }

    /// 12 dic 2026, 20:00 en Cancún (UTC-5) = 19:00 en la Ciudad de México = 17:00 en Tijuana = 02:00 del 13 en Madrid.
    private let funcion: String = "2026-12-13T01:00:00.000Z"

    private func dato(_ json: String) -> Data { Data(json.utf8) }

    /// iOS 18 separa la hora de «p. m.» con un espacio fino sin salto: se compara con espacios normales.
    private func plano(_ texto: String) -> String {
        texto.replacingOccurrences(of: "\u{202F}", with: " ").replacingOccurrences(of: "\u{00A0}", with: " ")
    }

    // MARK: La zona y su nota

    func testLaZonaDelEventoEsLaDelApiYSiFaltaOEsInvalidaLaDeMexico() {
        XCTAssertEqual(Formato.zonaDelEvento("America/Cancun").identifier, "America/Cancun")
        XCTAssertEqual(Formato.zonaDelEvento("  America/Tijuana ").identifier, "America/Tijuana")
        XCTAssertEqual(Formato.zonaDelEvento(nil).identifier, "America/Mexico_City")
        XCTAssertEqual(Formato.zonaDelEvento("").identifier, "America/Mexico_City")
        XCTAssertEqual(Formato.zonaDelEvento("No/Existe").identifier, "America/Mexico_City")
    }

    func testLaNotaDeZonaSoloAparecePorFueraDeLaCiudadDeMexico() {
        XCTAssertNil(Formato.notaDeZona(id: nil))
        XCTAssertNil(Formato.notaDeZona(id: "America/Mexico_City"))
        XCTAssertNil(Formato.notaDeZona(id: "No/Existe"), "una zona que no existe cae en México: nada que avisar")
        XCTAssertEqual(Formato.notaDeZona(id: "America/Cancun"), "hora de Cancún")
        XCTAssertEqual(Formato.notaDeZona(id: "America/Tijuana"), "hora de Tijuana")
        XCTAssertEqual(Formato.notaDeZona(id: "America/Bogota"), "hora de Bogotá")
        XCTAssertEqual(Formato.notaDeZona(id: "Europe/Madrid"), "hora de Madrid")
        // El nombre de la ciudad sale con acento y en español aunque la zona no lleve nota.
        XCTAssertEqual(Formato.ciudadDeLaZona(Formato.zonaDelEvento("America/Bahia_Banderas")), "Bahía de Banderas")
        XCTAssertEqual(Formato.ciudadDeLaZona(Formato.zonaDelEvento("America/Merida")), "Mérida")
    }

    /// La nota se decide por el reloj y no por el nombre (igual que Android, `ZonaDelEvento.esComoCdmx`): Monterrey y Mérida marcan lo
    /// mismo que la Ciudad de México todo el año y no llevan nota; Cancún (UTC-5) y Tijuana (horario de verano) sí.
    func testLaNotaSeDecidePorElDesfaseNoPorElNombreDeLaZona() throws {
        let diciembre: Date = try XCTUnwrap(Formato.fecha(funcion))
        let julio: Date = try XCTUnwrap(Formato.fecha("2027-07-15T03:00:00.000Z"))
        for fecha in [diciembre, julio] {
            XCTAssertNil(Formato.notaDeZona(id: "America/Monterrey", en: fecha), "Monterrey marca la hora de la Ciudad de México")
            XCTAssertNil(Formato.notaDeZona(id: "America/Merida", en: fecha), "Mérida marca la hora de la Ciudad de México")
            XCTAssertNil(Formato.notaDeZona(id: "America/Mexico_City", en: fecha))
            XCTAssertEqual(Formato.notaDeZona(id: "America/Cancun", en: fecha), "hora de Cancún")
            XCTAssertEqual(Formato.notaDeZona(id: "America/Tijuana", en: fecha), "hora de Tijuana")
        }
        XCTAssertFalse(Formato.esOtraZona(Formato.zonaDelEvento("America/Monterrey"), en: diciembre))
        XCTAssertTrue(Formato.esOtraZona(Formato.zonaDelEvento("America/Cancun"), en: diciembre))
        // Un evento de Monterrey se lee igual que uno de la Ciudad de México: sin «hora de …» en ninguna de las funciones.
        XCTAssertFalse(Formato.fechaHoraDelEvento(funcion, zonaId: "America/Monterrey").contains("hora de"))
        XCTAssertFalse(CompradorLogica.diaYHoraDelEvento(funcion, zonaId: "America/Merida").contains("hora de"))
        XCTAssertFalse(Formato.horaDelEvento(funcion, zonaId: "America/Monterrey", conNota: true).contains("hora de"))
        XCTAssertTrue(Formato.fechaHoraDelEvento(funcion, zonaId: "America/Cancun").hasSuffix("hora de Cancún"))
    }

    // MARK: Con el teléfono en Madrid

    func testUnEventoDeCancunSeLeeEnCancunConElTelefonoEnMadrid() {
        let texto: String = plano(Formato.fechaHoraDelEvento(funcion, zonaId: "America/Cancun"))
        XCTAssertTrue(texto.contains("12 de dic"), texto)
        XCTAssertTrue(texto.contains("8:00"), texto)
        XCTAssertTrue(texto.contains("p. m."), texto)
        XCTAssertTrue(texto.hasSuffix("hora de Cancún"), texto)
        XCTAssertEqual(
            Formato.horaDelEvento(funcion, zonaId: "America/Cancun"),
            Formato.hora(iso: funcion, zona: Formato.zonaDelEvento("America/Cancun"))
        )
        XCTAssertTrue(Formato.horaDelEvento(funcion, zonaId: "America/Cancun", conNota: true).hasSuffix("hora de Cancún"))
    }

    func testUnEventoDeTijuanaSeLeeEnTijuanaTambienEnHorarioDeVerano() {
        let invierno: String = plano(Formato.fechaHoraDelEvento(funcion, zonaId: "America/Tijuana"))
        XCTAssertTrue(invierno.contains("12 de dic") && invierno.contains("5:00") && invierno.hasSuffix("hora de Tijuana"), invierno)
        // Tijuana sigue el horario de verano de California: el 14 de julio son UTC-7 y las 20:00 del 14.
        let verano: String = plano(Formato.fechaHoraDelEvento("2027-07-15T03:00:00.000Z", zonaId: "America/Tijuana"))
        XCTAssertTrue(verano.contains("14 de jul") && verano.contains("8:00"), verano)
    }

    func testUnEventoDeMexicoNoLlevaNotaYNoDependeDelTelefono() {
        let texto: String = plano(Formato.fechaHoraDelEvento(funcion, zonaId: nil))
        XCTAssertTrue(texto.contains("12 de dic") && texto.contains("7:00") && texto.contains("p. m."), texto)
        XCTAssertFalse(texto.contains("hora de"), texto)
        XCTAssertEqual(plano(Formato.fechaHoraDelEvento(funcion, zonaId: "America/Mexico_City")), texto)
        XCTAssertEqual(Formato.fechaHoraDelEvento(nil, zonaId: "America/Cancun"), "Fecha por confirmar", "sin fecha no hay nota")
    }

    func testElDiaYElCalendarioSonLosDelRecinto() throws {
        // 13 dic 05:30 UTC: en Tijuana es 21:30 del 12, en México 23:30 del 12, en Cancún 00:30 del 13.
        let instante: Date = try XCTUnwrap(Formato.fecha("2026-12-13T05:30:00.000Z"))
        XCTAssertEqual(Formato.fechaIsoDelDiaMx(instante, zona: Formato.zonaDelEvento("America/Tijuana")), "2026-12-12")
        XCTAssertEqual(Formato.fechaIsoDelDiaMx(instante, zona: Formato.zonaDelEvento("America/Cancun")), "2026-12-13")
        XCTAssertEqual(Formato.fechaIsoDelDiaMx(instante), "2026-12-12", "sin zona, la de México como siempre")
        XCTAssertEqual(Formato.horaDelDiaMx(instante, zona: Formato.zonaDelEvento("America/Cancun")), 0)

        let ahora: Date = try XCTUnwrap(Formato.fecha("2026-12-12T20:00:00.000Z"))
        let iso: String = "2026-12-13T05:30:00.000Z"
        XCTAssertEqual(Formato.diasDeCalendarioHasta(iso, ahora: ahora, zona: Formato.zonaDelEvento("America/Cancun")), 1)
        XCTAssertEqual(Formato.diasDeCalendarioHasta(iso, ahora: ahora, zona: Formato.zonaDelEvento("America/Tijuana")), 0)
        XCTAssertEqual(Formato.diasDeCalendarioHasta(iso, ahora: ahora), 0)
    }

    func testLasFechasCortasYLasEtiquetasSalenEnLaHoraDelRecinto() {
        let cancun: TimeZone = Formato.zonaDelEvento("America/Cancun")
        XCTAssertEqual(CompradorLogica.horaDe(funcion, zona: cancun), "20:00")
        XCTAssertEqual(CompradorLogica.horaDe(funcion), "19:00")
        XCTAssertEqual(CompradorLogica.diaYHora(funcion, zona: cancun), "Sáb 12 dic · 20:00")
        XCTAssertEqual(CompradorLogica.diaYHoraDelEvento(funcion, zonaId: "America/Cancun"), "Sáb 12 dic · 20:00 · hora de Cancún")
        XCTAssertEqual(CompradorLogica.diaYHoraDelEvento(funcion, zonaId: nil), "Sáb 12 dic · 19:00")
        XCTAssertEqual(CompradorLogica.diaYHoraDelEvento(funcion, zonaId: "America/Cancun", conNota: false), "Sáb 12 dic · 20:00")
        XCTAssertEqual(Formato.fechaEvento(funcion, zona: cancun), "sáb 12 dic · 20:00")
        XCTAssertEqual(Formato.diaYMes(funcion, zona: cancun)?.dia, "12")
        XCTAssertEqual(CompradorBoletosLogica.diaYMes("2026-12-13T05:30:00.000Z", zonaId: "America/Tijuana")?.dia, "12")
        XCTAssertEqual(CompradorBoletosLogica.diaYMes("2026-12-13T05:30:00.000Z", zonaId: "America/Cancun")?.dia, "13")
    }

    func testElHoyDeUnaTarjetaEsElHoyDelRecinto() throws {
        // Ahora: 12 dic 13:00 en Cancún. La función es hoy a las 20:00 de allá; en México serían las 19:00.
        let ahora: Date = try XCTUnwrap(Formato.fecha("2026-12-12T18:00:00.000Z"))
        let json: String = """
        {"id":"e","slug":"s","title":"Gala","startsAt":"\(funcion)","timezone":"America/Cancun","venue":{"name":"Foro","city":"Cancún"},"minPrice":100}
        """
        let cancun: EventoCatalogo = try JSONDecoder().decode(HitBusqueda.self, from: dato(json)).comoEvento(catalogo: [:])
        XCTAssertEqual(cancun.timezone, "America/Cancun")
        XCTAssertEqual(CompradorLogica.etiquetaUrgencia(cancun, ahora: ahora), "Hoy 20:00")
        let mexico: String = json.replacingOccurrences(of: "\"timezone\":\"America/Cancun\",", with: "")
        let enMexico: EventoCatalogo = try JSONDecoder().decode(HitBusqueda.self, from: dato(mexico)).comoEvento(catalogo: [:])
        XCTAssertNil(enMexico.timezone)
        XCTAssertEqual(CompradorLogica.etiquetaUrgencia(enMexico, ahora: ahora), "Hoy 19:00")

        // La preventa abre «hoy» a las 11:00 de Tijuana (19:00 UTC) aunque en Madrid ya sea de noche.
        let ahoraTijuana: Date = try XCTUnwrap(Formato.fecha("2026-12-12T16:00:00.000Z"))
        XCTAssertEqual(
            CompradorLogica.etiquetaVenta("2026-12-12T19:00:00.000Z", ahora: ahoraTijuana, zona: Formato.zonaDelEvento("America/Tijuana")),
            "Venta abre hoy 11:00"
        )
    }

    func testLosFiltrosDeFechaCuentanElDiaDelRecinto() throws {
        // 12 dic 21:30 en Tijuana = 13 dic 05:30 UTC. «Hoy» (12 dic, 13:00 allá) lo incluye aunque en UTC ya sea 13.
        let ahora: Date = try XCTUnwrap(Formato.fecha("2026-12-12T21:00:00.000Z"))
        let json: String = """
        {"id":"e","slug":"s","title":"Gala","startsAt":"2026-12-13T05:30:00.000Z","timezone":"America/Tijuana","venue":{"name":"Foro","city":"Tijuana"},"minPrice":100}
        """
        let evento: EventoCatalogo = try JSONDecoder().decode(HitBusqueda.self, from: dato(json)).comoEvento(catalogo: [:])
        var filtros = CompradorFiltros()
        filtros.fecha = .hoy
        XCTAssertEqual(CompradorLogica.aplicarFiltros([evento], filtros, ahora: ahora).count, 1)
    }

    // MARK: El archivo de calendario

    func testElIcsLlevaElInstanteExactoYLaHoraDelRecintoCuandoNoEsMexico() throws {
        let inicio: Date = try XCTUnwrap(Formato.fecha(funcion))
        let creado: Date = try XCTUnwrap(Formato.fecha("2026-12-01T12:00:00.000Z"))
        let cancun: String = ArchivoCalendario.contenido(
            titulo: "Gala", inicio: inicio, lugar: "Foro", notas: "2 boletos", identificador: "BT-1", creado: creado,
            zona: Formato.zonaDelEvento("America/Cancun")
        )
        // El DTSTART es el instante en UTC: el calendario del teléfono (Madrid) lo pone en su hora sin errores.
        XCTAssertTrue(cancun.contains("DTSTART:20261213T010000Z"), cancun)
        let sinPliegues: String = cancun.replacingOccurrences(of: "\r\n ", with: "")
        XCTAssertTrue(sinPliegues.contains("DESCRIPTION:2 boletos · Empieza a las 8:00"), sinPliegues)
        XCTAssertTrue(sinPliegues.contains("(hora de Cancún)"), sinPliegues)

        let tijuana: String = ArchivoCalendario.contenido(
            titulo: "Gala", inicio: inicio, identificador: "BT-1", creado: creado, zona: Formato.zonaDelEvento("America/Tijuana")
        ).replacingOccurrences(of: "\r\n ", with: "")
        XCTAssertTrue(tijuana.contains("DESCRIPTION:Empieza a las 5:00"), tijuana)
        XCTAssertTrue(tijuana.contains("(hora de Tijuana)"), tijuana)
        XCTAssertTrue(tijuana.contains("DTSTART:20261213T010000Z"), tijuana)
    }

    func testElIcsDeUnEventoDeMexicoNoCambia() throws {
        let inicio: Date = try XCTUnwrap(Formato.fecha(funcion))
        let creado: Date = try XCTUnwrap(Formato.fecha("2026-12-01T12:00:00.000Z"))
        let sinZona: String = ArchivoCalendario.contenido(titulo: "Gala", inicio: inicio, notas: "2 boletos", identificador: "BT-1", creado: creado)
        let enMexico: String = ArchivoCalendario.contenido(
            titulo: "Gala", inicio: inicio, notas: "2 boletos", identificador: "BT-1", creado: creado, zona: Formato.zonaDelEvento(nil)
        )
        XCTAssertEqual(sinZona, enMexico)
        XCTAssertFalse(sinZona.contains("Empieza a las"))
        XCTAssertTrue(sinZona.contains("DESCRIPTION:2 boletos"))
    }

    // MARK: Lo que manda el API

    func testLaCarteraLeeLaZonaDelEventoOLaDeSuRecinto() throws {
        let propio: WalletEvent = try JSONDecoder().decode(
            WalletEvent.self,
            from: dato(#"{"id":"e","title":"Gala","startsAt":"2026-12-13T01:00:00.000Z","timezone":"America/Cancun","venue":{"name":"Foro","timezone":"America/Tijuana"}}"#)
        )
        XCTAssertEqual(propio.timezone, "America/Cancun", "manda la del evento, no la del recinto")
        let delRecinto: WalletEvent = try JSONDecoder().decode(
            WalletEvent.self,
            from: dato(#"{"id":"e","title":"Gala","startsAt":"2026-12-13T01:00:00.000Z","venue":{"name":"Foro","timezone":"America/Tijuana"}}"#)
        )
        XCTAssertEqual(delRecinto.timezone, "America/Tijuana")
        XCTAssertEqual(delRecinto.venue, "Foro")
        let ninguna: WalletEvent = try JSONDecoder().decode(
            WalletEvent.self, from: dato(#"{"id":"e","title":"Gala","startsAt":"2026-12-13T01:00:00.000Z","venue":"Foro"}"#)
        )
        XCTAssertNil(ninguna.timezone)
        XCTAssertEqual(ninguna.venue, "Foro")
        XCTAssertTrue(CompradorBoletosLogica.lineaFechaYRecinto(propio).contains("hora de Cancún"))
        XCTAssertFalse(CompradorBoletosLogica.lineaFechaYRecinto(ninguna).contains("hora de"))
    }

    func testLasListasDelApiTraenLaZonaDeCadaEvento() throws {
        let transferencias: Transferencias = TransferenciasListaParser.leer(dato(
            #"{"sent":[{"id":"t1","transferCode":"TRF-1A2B3C4D","status":"PENDING","toEmail":"a@b.c","ticket":{"section":"Platea","event":{"title":"Gala","startsAt":"2026-12-13T01:00:00.000Z","timezone":"America/Cancun"}}}],"received":[]}"#
        ))
        XCTAssertEqual(transferencias.enviadas.first?.zonaHorariaId, "America/Cancun")
        XCTAssertEqual(transferencias.enviadas.first?.zona, "Platea", "la zona del lugar (la sección) no se confunde con la zona horaria")

        let guardados: [Guardado] = ReglasDeGuardados.parsear(dato(
            #"{"items":[{"eventId":"e1","savedAt":"2026-12-01T00:00:00.000Z","event":{"id":"e1","title":"Gala","slug":"gala","startsAt":"2026-12-13T01:00:00.000Z","timezone":"America/Cancun"}}]}"#
        ))
        XCTAssertEqual(guardados.first?.zonaHorariaId, "America/Cancun")

        let fechas: [FechaDeSeguido] = ReglasDeSeguir.fechas(dato(
            #"{"items":[{"id":"e1","title":"Gala","slug":"gala","startsAt":"2026-12-13T01:00:00.000Z","timezone":"America/Tijuana"}]}"#
        ))
        XCTAssertEqual(fechas.first?.zonaHorariaId, "America/Tijuana")

        let anuncios: [ReventaAnuncio] = try ReventaAnunciosParser.leer(dato(
            #"[{"id":"a1","askingPrice":"500.00","currency":"MXN","ticket":{"section":"Platea","event":{"id":"e1","title":"Gala","startsAt":"2026-12-13T01:00:00.000Z","timezone":"America/Cancun"}}}]"#
        ))
        XCTAssertEqual(anuncios.first?.zonaHorariaId, "America/Cancun")

        let ventas: [ReventaMiVenta] = try ReventaMisVentasParser.leer(dato(
            #"[{"id":"v1","status":"ACTIVE","askingPrice":"500.00","event":{"title":"Gala","startsAt":"2026-12-13T01:00:00.000Z","timezone":"America/Tijuana"}}]"#
        ))
        XCTAssertEqual(ventas.first?.zonaHorariaId, "America/Tijuana")

        let reclamo: CompraReclamo = try JSONDecoder().decode(
            CompraReclamo.self,
            from: dato(#"{"event":{"title":"Gala","startsAt":"2026-12-13T01:00:00.000Z","timezone":"America/Cancun"},"quantity":2}"#)
        )
        XCTAssertEqual(reclamo.zonaHorariaId, "America/Cancun")
        XCTAssertEqual(reclamo.inicioEvento, "2026-12-13T01:00:00.000Z")
    }

    func testLaOrdenYLaBusquedaTraenLaZonaDelEvento() throws {
        let crudo: [String: Any] = try XCTUnwrap(
            try JSONSerialization.jsonObject(with: dato(
                #"{"publicId":"BT-1","status":"PAID","totalAmount":"100.00","items":[],"event":{"id":"e","title":"Gala","startsAt":"2026-12-13T01:00:00.000Z","timezone":"America/Cancun","venue":{"name":"Foro","city":"Cancún"}}}"#
            )) as? [String: Any]
        )
        XCTAssertEqual(ComprasParser.compra(crudo)?.evento?.zonaHorariaId, "America/Cancun")

        let hit: HitBusqueda = try JSONDecoder().decode(
            HitBusqueda.self,
            from: dato(#"{"id":"e","slug":"s","title":"Gala","startsAt":"2026-12-13T01:00:00.000Z","timezone":"America/Tijuana","venue":{"name":"Foro","city":"Tijuana"},"minPrice":100}"#)
        )
        XCTAssertEqual(hit.comoEvento(catalogo: [:]).timezone, "America/Tijuana")
    }

    func testLosAvisosLocalesDicenLaHoraDelRecinto() throws {
        let evento: WalletEvent = try JSONDecoder().decode(
            WalletEvent.self,
            from: dato(#"{"id":"e","title":"Gala","startsAt":"2099-12-13T01:00:00.000Z","timezone":"America/Cancun","venue":"Foro"}"#)
        )
        let boleto: WalletTicket = try JSONDecoder().decode(
            WalletTicket.self, from: dato(#"{"id":"t1","code":"BLT-1","signingKey":"aabbcc","status":"SOLD","section":"Platea"}"#)
        )
        let recordables: [EventoRecordable] = RecordatoriosLogica.eventosRecordables(
            [Wallet(publicId: "mine:e", event: evento, rotationSeconds: 15, tickets: [boleto])], ahora: Date()
        )
        XCTAssertEqual(recordables.first?.hora, "20:00 (hora de Cancún)")
    }
}
