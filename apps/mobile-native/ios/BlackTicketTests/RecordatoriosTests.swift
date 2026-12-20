import XCTest
@testable import BlackTicket

/// Recordatorios de eventos y «Añadir al calendario»: el plan, los textos y qué eventos cuentan. Sin teléfono de por medio.
final class RecordatoriosTests: XCTestCase {

    private let ahora = Date(timeIntervalSince1970: 1_800_000_000)

    private func evento(_ id: String, empiezaEn segundos: TimeInterval, recinto: String? = "Foro Sol") -> EventoRecordable {
        EventoRecordable(id: id, titulo: "Gala \(id)", inicio: ahora.addingTimeInterval(segundos), hora: "20:00", recinto: recinto)
    }

    func testUnEventoLejanoProgramaLosDosAvisosEnOrden() {
        let plan = RecordatoriosLogica.plan([evento("a", empiezaEn: 3 * 86_400)], ahora: ahora)
        XCTAssertEqual(plan.map(\.tipo), [.unDiaAntes, .dosHorasAntes])
        XCTAssertEqual(plan[0].cuando, ahora.addingTimeInterval(2 * 86_400))
        XCTAssertEqual(plan[1].cuando, ahora.addingTimeInterval(3 * 86_400 - 7_200))
    }

    func testSiFaltaMenosDeUnDiaSoloQuedaElDeDosHoras() {
        let plan = RecordatoriosLogica.plan([evento("a", empiezaEn: 5 * 3_600)], ahora: ahora)
        XCTAssertEqual(plan.map(\.tipo), [.dosHorasAntes])
    }

    func testSiFaltaMenosDeDosHorasNoSeProgramaNada() {
        XCTAssertTrue(RecordatoriosLogica.plan([evento("a", empiezaEn: 3_600)], ahora: ahora).isEmpty)
    }

    func testUnEventoQueYaEmpezoNoProgramaNada() {
        XCTAssertTrue(RecordatoriosLogica.plan([evento("a", empiezaEn: -60)], ahora: ahora).isEmpty)
    }

    func testVariosEventosSalenPorOrdenDeMomento() {
        let plan = RecordatoriosLogica.plan([evento("lejos", empiezaEn: 10 * 86_400), evento("cerca", empiezaEn: 30 * 3_600)], ahora: ahora)
        XCTAssertEqual(plan.map { $0.evento.id }, ["cerca", "cerca", "lejos", "lejos"])
        XCTAssertEqual(plan.map(\.cuando), plan.map(\.cuando).sorted())
    }

    func testElIdentificadorEsEstableYLlevaElPrefijo() {
        let plan = RecordatoriosLogica.plan([evento("ev-9", empiezaEn: 3 * 86_400)], ahora: ahora)
        XCTAssertEqual(plan[0].identificador, "recordatorio.ev-9.1d")
        XCTAssertEqual(plan[1].identificador, "recordatorio.ev-9.2h")
        XCTAssertTrue(plan.allSatisfy { $0.identificador.hasPrefix(RecordatoriosLogica.prefijo) })
    }

    func testLosTextosDicenCuandoYDonde() {
        let plan = RecordatoriosLogica.plan([evento("a", empiezaEn: 3 * 86_400)], ahora: ahora)
        let dia = RecordatoriosLogica.texto(plan[0])
        XCTAssertEqual(dia.titulo, "Mañana: Gala a")
        XCTAssertEqual(dia.cuerpo, "Empieza a las 20:00 en Foro Sol. Tu boleto ya está en la app y funciona sin señal.")
        let horas = RecordatoriosLogica.texto(plan[1])
        XCTAssertEqual(horas.titulo, "En 2 horas: Gala a")
        XCTAssertEqual(horas.cuerpo, "Sal con tiempo en Foro Sol. Abre la app y ten tu boleto a la mano.")
    }

    func testSinRecintoElTextoNoInventaLugar() {
        let plan = RecordatoriosLogica.plan([evento("a", empiezaEn: 3 * 86_400, recinto: "  ")], ahora: ahora)
        XCTAssertEqual(RecordatoriosLogica.texto(plan[0]).cuerpo, "Empieza a las 20:00. Tu boleto ya está en la app y funciona sin señal.")
        XCTAssertEqual(RecordatoriosLogica.texto(plan[1]).cuerpo, "Sal con tiempo. Abre la app y ten tu boleto a la mano.")
    }

    // MARK: De la cartera al plan

    private func cartera(_ evento: String, inicio: String, estadoDelBoleto: String = "SOLD", aviso: String? = nil) throws -> Wallet {
        let notice: String = aviso.map { ",\"notice\":\"\($0)\"" } ?? ""
        let json = """
        {"publicId":"BLT-\(evento)","rotationSeconds":15,
         "event":{"id":"\(evento)","title":"Gala \(evento)","startsAt":"\(inicio)","venue":{"name":"Auditorio"}\(notice)},
         "tickets":[{"id":"t-\(evento)","code":"C","status":"\(estadoDelBoleto)","signingKey":"k"}]}
        """
        return try WalletParser.orden(Data(json.utf8))
    }

    func testSoloCuentanLosEventosConBoletoVigenteFuturoYSinCancelar() throws {
        let carteras: [Wallet] = [
            try cartera("futuro", inicio: "2099-01-01T20:00:00.000Z"),
            try cartera("usado", inicio: "2099-01-01T20:00:00.000Z", estadoDelBoleto: "USED"),
            try cartera("pasado", inicio: "2001-01-01T20:00:00.000Z"),
            try cartera("cancelado", inicio: "2099-01-01T20:00:00.000Z", aviso: "CANCELLED"),
            try cartera("futuro", inicio: "2099-01-01T20:00:00.000Z"),
        ]
        let eventos = RecordatoriosLogica.eventosRecordables(carteras, ahora: Date())
        XCTAssertEqual(eventos.map(\.id), ["futuro"], "sin repetir, sin usados, sin pasados y sin cancelados")
        XCTAssertEqual(eventos.first?.recinto, "Auditorio")
        XCTAssertFalse(eventos.first?.hora.isEmpty ?? true)
    }

    // MARK: Calendario

    func testElCalendarioRecibeElInicioElFinElLugarYLasAlarmas() throws {
        let w = try cartera("futuro", inicio: "2099-01-01T20:00:00.000Z")
        let c = try XCTUnwrap(RecordatoriosLogica.paraCalendario(w.event))
        XCTAssertEqual(c.titulo, "Gala futuro")
        XCTAssertEqual(c.fin.timeIntervalSince(c.inicio), RecordatoriosLogica.duracionPorOmision)
        XCTAssertEqual(c.lugar, "Auditorio")
        XCTAssertEqual(c.alarmas, [86_400, 7_200])
    }

    func testUnEventoCanceladoOSinFechaNoSeAnadeAlCalendario() throws {
        XCTAssertNil(RecordatoriosLogica.paraCalendario(try cartera("c", inicio: "2099-01-01T20:00:00.000Z", aviso: "CANCELLED").event))
        let sinFecha = try WalletParser.orden(Data(#"{"publicId":"B","event":{"id":"e","title":"Sin fecha"},"tickets":[{"id":"t","code":"C","status":"SOLD","signingKey":"k"}]}"#.utf8))
        XCTAssertNil(RecordatoriosLogica.paraCalendario(sinFecha.event))
    }
}
