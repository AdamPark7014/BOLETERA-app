import XCTest
@testable import BlackTicket

// Las fechas de un evento se dicen en la hora de SU zona (no la del teléfono ni la de México por omisión): la zona sale del evento
// (`timezone`), luego de su recinto y, sin ninguna, de México; fuera de Ciudad de México lleva «Hora de <ciudad>»; «hoy» y «mañana» se
// cuentan por día de calendario de esa zona; y si la zona del evento no equivale a la de su recinto se avisa. Tijuana (UTC−7 en verano)
// y Cancún (UTC−5 todo el año) contra Ciudad de México (UTC−6).

final class AdminFechasDelRecintoTests: XCTestCase {

    private let mexico = "America/Mexico_City"
    private let tijuana = "America/Tijuana"
    private let cancun = "America/Cancun"

    private func zona(_ id: String) -> TimeZone { TimeZone(identifier: id) ?? .current }

    /// Según la versión de iOS el reloj de 12 horas lleva un espacio fino sin corte (U+202F) o uno sin corte (U+00A0) antes de «p. m.»:
    /// lo que se compara es el texto, no el tipo de espacio.
    private func limpio(_ texto: String) -> String {
        texto.replacingOccurrences(of: "\u{202F}", with: " ").replacingOccurrences(of: "\u{00A0}", with: " ")
    }

    // MARK: La zona y su nota

    func testLaZonaEsLaDelEventoLuegoLaDelRecintoYLuegoMexico() {
        // La del evento manda: la del recinto no la sustituye en silencio (cambiaría la hora impresa de boletos ya vendidos).
        XCTAssertEqual(AdminEvFecha.idDeLaZonaDelEvento(recinto: cancun, evento: tijuana), tijuana)
        XCTAssertEqual(AdminEvFecha.idDeLaZonaDelEvento(recinto: nil, evento: tijuana), tijuana)
        XCTAssertEqual(AdminEvFecha.idDeLaZonaDelEvento(recinto: cancun, evento: nil), cancun)
        XCTAssertEqual(AdminEvFecha.idDeLaZonaDelEvento(recinto: cancun, evento: "  "), cancun)
        XCTAssertEqual(AdminEvFecha.idDeLaZonaDelEvento(recinto: tijuana, evento: "Mundo/Inexistente"), tijuana)
        XCTAssertEqual(AdminEvFecha.idDeLaZonaDelEvento(recinto: "Mundo/Inexistente", evento: ""), mexico)
        XCTAssertEqual(AdminEvFecha.idDeLaZonaDelEvento(recinto: nil, evento: nil), mexico)
    }

    func testAvisaSoloCuandoLaZonaDelEventoNoEquivaleALaDelRecinto() throws {
        let inicio = try XCTUnwrap(AdminEvFecha.instante("2027-07-02T03:00:00.000Z"))
        XCTAssertEqual(
            AdminEvFecha.avisoDeZona(zonaDelEvento: mexico, zonaDelRecinto: cancun, inicio: inicio),
            "La hora está en zona de México y el recinto es de Cancún. Revísala.")
        XCTAssertEqual(
            AdminEvFecha.avisoDeZona(zonaDelEvento: tijuana, zonaDelRecinto: mexico, inicio: inicio),
            "La hora está en zona de Tijuana y el recinto es de México. Revísala.")
        // Dos nombres que dan la misma hora todo el año no cuentan: Ciudad de México y Monterrey.
        XCTAssertNil(AdminEvFecha.avisoDeZona(zonaDelEvento: mexico, zonaDelRecinto: "America/Monterrey", inicio: inicio))
        XCTAssertNil(AdminEvFecha.avisoDeZona(zonaDelEvento: cancun, zonaDelRecinto: cancun, inicio: inicio))
        XCTAssertNil(AdminEvFecha.avisoDeZona(zonaDelEvento: cancun, zonaDelRecinto: "", inicio: inicio))
        XCTAssertNil(AdminEvFecha.avisoDeZona(zonaDelEvento: "", zonaDelRecinto: cancun, inicio: inicio))
        // Iguales en julio pero no en enero (Tijuana cambia de horario y Phoenix no): se compara también medio año después.
        XCTAssertNotNil(AdminEvFecha.avisoDeZona(zonaDelEvento: tijuana, zonaDelRecinto: "America/Phoenix", inicio: inicio))
        XCTAssertEqual(AdminEvFecha.etiquetaDeZona(mexico), "México")
        XCTAssertEqual(AdminEvFecha.etiquetaDeZona(cancun), "Cancún")
    }

    func testLaNotaDiceHoraDeLaCiudadSoloSiLaZonaNoMarcaLaHoraDeMexico() {
        XCTAssertNil(AdminEvFecha.notaDeZona(mexico))
        XCTAssertNil(AdminEvFecha.notaDeZona(nil))
        XCTAssertNil(AdminEvFecha.notaDeZona("Mundo/Inexistente"))
        XCTAssertEqual(AdminEvFecha.notaDeZona(cancun), "Hora de Cancún")
        XCTAssertEqual(AdminEvFecha.notaDeZona(tijuana), "Hora de Tijuana")
        XCTAssertEqual(AdminEvFecha.notaDeZona("America/Bogota"), "Hora de Bogotá")
        // Mismo reloj que la Ciudad de México todo el año: no hay nada que aclarar (igual que en el resto de la app y en Android).
        XCTAssertNil(AdminEvFecha.notaDeZona("America/Merida"))
        XCTAssertNil(AdminEvFecha.notaDeZona("America/Monterrey"))
        let julio = AdminEvFecha.instante("2027-07-02T03:00:00.000Z")
        XCTAssertNil(AdminEvFecha.notaDeZona("America/Merida", en: julio))
        XCTAssertEqual(AdminEvFecha.notaDeZona(tijuana, en: julio), "Hora de Tijuana")
        XCTAssertEqual(AdminEvFecha.notaDeZona(cancun, en: julio), "Hora de Cancún")
        XCTAssertEqual(AdminEvFecha.ciudadDeLaZona(mexico), "Ciudad de México")
    }

    // MARK: La hora

    func testLaHoraDeUnEventoEnTijuanaSeDiceEnTijuana() {
        // 03:00 UTC del 2 de julio: 8:00 p. m. del 1 en Tijuana (UTC−7) y 9:00 p. m. en la Ciudad de México.
        let iso = "2027-07-02T03:00:00.000Z"
        let enTijuana = limpio(Formato.fechaHora(iso, zona: zona(tijuana)))
        XCTAssertTrue(enTijuana.contains("8:00 p. m."), enTijuana)
        XCTAssertTrue(enTijuana.contains("1 de jul"), enTijuana)
        let enMexico = limpio(Formato.fechaHora(iso))
        XCTAssertTrue(enMexico.contains("9:00 p. m."), enMexico)
        XCTAssertEqual(limpio(Formato.fechaHora(iso, zona: zona(mexico))), enMexico)
    }

    func testLaHoraDeUnEventoEnCancunSeDiceEnCancun() {
        // 01:00 UTC del 2 de julio: 8:00 p. m. del 1 en Cancún (UTC−5) y 7:00 p. m. en la Ciudad de México.
        let iso = "2027-07-02T01:00:00.000Z"
        let enCancun = limpio(Formato.fechaHora(iso, zona: zona(cancun)))
        XCTAssertTrue(enCancun.contains("8:00 p. m."), enCancun)
        XCTAssertTrue(enCancun.contains("1 de jul"), enCancun)
        XCTAssertTrue(limpio(Formato.fechaHora(iso)).contains("7:00 p. m."))
    }

    func testLasPiezasLlevanLaNotaDeZonaSoloFueraDeMexico() {
        let iso = "2027-07-02T03:00:00.000Z"
        let tj: [String] = AdminLineaDeDatosLogica.piezasDeFechaYHora(iso, zonaId: tijuana)
        XCTAssertEqual(tj.count, 3)
        XCTAssertTrue(limpio(tj[1]).contains("8:00 p. m."), tj[1])
        XCTAssertEqual(tj.last, "Hora de Tijuana")
        let mx: [String] = AdminLineaDeDatosLogica.piezasDeFechaYHora(iso, zonaId: mexico)
        XCTAssertEqual(mx.count, 2)
        XCTAssertTrue(limpio(mx[1]).contains("9:00 p. m."), mx[1])
        // Sin fecha no hay piezas inventadas con la nota sola.
        XCTAssertEqual(AdminEvFecha.piezasDeFechaYHora(nil, zonaId: cancun), [])
    }

    // MARK: Hoy y mañana por día de calendario del recinto

    func testHoyYMananaSeCuentanPorElDiaDelRecintoEnTijuana() throws {
        // El evento es a las 11:30 p. m. del 14 de marzo en Tijuana (UTC−7), 00:30 del 15 en la Ciudad de México.
        let evento = "2027-03-15T06:30:00.000Z"
        // Ahora: 11:00 a. m. del 14 en Tijuana, 12:00 del 14 en la Ciudad de México.
        let ahora = try XCTUnwrap(AdminEvFecha.instante("2027-03-14T18:00:00.000Z"))
        XCTAssertEqual(AdminEvFecha.cuandoEs(evento, ahora: ahora, zonaId: tijuana), "hoy")
        XCTAssertEqual(AdminEvFecha.cuandoEs(evento, ahora: ahora, zonaId: mexico), "mañana")
        XCTAssertEqual(AdminEvFecha.cuandoEs(evento, ahora: ahora, zonaId: nil), "mañana")
    }

    func testHoyYMananaSeCuentanPorElDiaDelRecintoEnCancun() throws {
        // El evento es a las 12:30 a. m. del 2 de julio en Cancún (UTC−5), 11:30 p. m. del 1 en la Ciudad de México.
        let evento = "2027-07-02T05:30:00.000Z"
        // Ahora: 7:00 a. m. del 1 en Cancún, 6:00 a. m. del 1 en la Ciudad de México.
        let ahora = try XCTUnwrap(AdminEvFecha.instante("2027-07-01T12:00:00.000Z"))
        XCTAssertEqual(AdminEvFecha.cuandoEs(evento, ahora: ahora, zonaId: cancun), "mañana")
        XCTAssertEqual(AdminEvFecha.cuandoEs(evento, ahora: ahora, zonaId: mexico), "hoy")
    }

    func testMananaEsPorDiaDeCalendarioAunqueFaltenMasDeVeinticuatroHoras() throws {
        // Ahora: 1:00 a. m. del 1 de julio en Cancún. El evento: 11:00 p. m. del 2 de julio. Faltan 46 horas, pero es el día de calendario
        // siguiente: «mañana», no «en 2 días».
        let evento = "2027-07-03T04:00:00.000Z"
        let ahora = try XCTUnwrap(AdminEvFecha.instante("2027-07-01T06:00:00.000Z"))
        XCTAssertEqual(AdminEvFecha.diasHasta(evento, ahora: ahora, zonaId: cancun), 1)
        XCTAssertEqual(AdminEvFecha.cuandoEs(evento, ahora: ahora, zonaId: cancun), "mañana")
        XCTAssertEqual(AdminEvFecha.cuandoEs("nada", ahora: ahora, zonaId: cancun), "")
        XCTAssertNil(AdminEvFecha.diasHasta(nil, ahora: ahora, zonaId: cancun))
    }

    // MARK: Lo que trae la lista del API

    func testLaListaTraeLaZonaDelEventoYSinEllaLaDelRecintoYSinNingunaMexico() throws {
        func evento(_ json: String) throws -> AdminEvento {
            try JSONDecoder().decode(AdminEvento.self, from: Data(json.utf8))
        }
        let conLasDos = try evento(#"{"id":"e1","title":"Gala","status":"PUBLISHED","startsAt":"2027-07-02T03:00:00.000Z","timezone":"America/Cancun","venue":{"name":"Foro","city":"Tijuana","timezone":"America/Tijuana"}}"#)
        XCTAssertEqual(conLasDos.zonaHoraria, cancun)
        let delRecinto = try evento(#"{"id":"e4","title":"Gala","status":"PUBLISHED","startsAt":"2027-07-02T03:00:00.000Z","venue":{"name":"Foro","city":"Tijuana","timezone":"America/Tijuana"}}"#)
        XCTAssertEqual(delRecinto.zonaHoraria, tijuana)
        let delEvento = try evento(#"{"id":"e2","title":"Gala","status":"PUBLISHED","startsAt":"2027-07-02T03:00:00.000Z","timezone":"America/Cancun","venue":{"name":"Foro"}}"#)
        XCTAssertEqual(delEvento.zonaHoraria, cancun)
        let sinZona = try evento(#"{"id":"e3","title":"Gala","status":"PUBLISHED","startsAt":"2027-07-02T03:00:00.000Z","venue":{"name":"Foro"}}"#)
        XCTAssertEqual(sinZona.zonaHoraria, mexico)
        let ficha = try XCTUnwrap(AdminEventoFicha.combinar(evento: conLasDos, ritmo: nil))
        XCTAssertEqual(ficha.zonaHoraria, cancun)
    }
}
