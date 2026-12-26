import XCTest

@testable import BlackTicket

/// Varias fechas de un evento: formas de `event-series.service.ts` y las mismas reglas que prueba Android (`FechasDeEventoTest.kt`).
final class FechasDeEventoTests: XCTestCase {
    private let ahora: Date = AdminEvFecha.instante("2027-02-01T18:00:00.000Z") ?? Date()
    /// 27 de febrero de 2027, 20:30 en la Ciudad de México.
    private let sabado = "2027-02-28T02:30:00.000Z"

    private func fecha(
        _ id: String, _ inicio: String, estado: String = "SCHEDULED", vendidos: Int = 0, ordenes: Int = 0, venta: String = "ON_SALE",
        oculta: Bool = false, puertas: String? = nil, libres: Int = 10, antes: String? = nil
    ) -> [String: Any] {
        [
            "id": id, "title": "Gala", "status": estado, "startsAt": inicio, "doorsAt": puertas ?? NSNull(), "totalCapacity": 100,
            "sale": ["state": venta, "canPurchase": venta == "ON_SALE"] as [String: Any],
            "counts": ["tickets": 100, "orders": ordenes, "sold": vendidos], "timezone": "America/Mexico_City",
            "rescheduledFrom": antes ?? NSNull(), "venue": ["id": "v1", "name": "Foro Central", "timezone": "America/Mexico_City"],
            "hasSeatMap": true, "hidden": oculta, "zones": [["id": "z1", "remaining": libres] as [String: Any]],
        ] as [String: Any]
    }

    private func serie(_ fechas: [[String: Any]]) throws -> SerieDeFechas {
        let o: [String: Any] = ["id": "s1", "name": "Gala en el Foro", "events": fechas]
        return SerieDeFechas.desde(try JSONSerialization.data(withJSONObject: o))
    }

    private func una(vendidos: Int = 0, ordenes: Int = 0) throws -> FechaDeSerie {
        let s: SerieDeFechas = try serie([fecha("a", sabado, vendidos: vendidos, ordenes: ordenes, puertas: "2027-02-28T01:00:00.000Z")])
        return try XCTUnwrap(s.fechas.first)
    }

    func testLaSerieSeLeeEnOrdenYSumaSoloLasFechasVivas() throws {
        let s: SerieDeFechas = try serie([
            fecha("c", "2027-03-07T02:30:00.000Z", estado: "CANCELLED", vendidos: 90, ordenes: 9),
            fecha("a", "2027-01-10T02:30:00.000Z", vendidos: 60, ordenes: 5),
            fecha("b", sabado, vendidos: 40, ordenes: 12),
        ])
        XCTAssertEqual(s.fechas.map(\.id), ["a", "b", "c"])
        XCTAssertEqual(s.vendidos, 100)
        XCTAssertEqual(s.aforo, 200)
        XCTAssertEqual(s.cuantas, 2)
        XCTAssertEqual(s.porVenir(ahora).map(\.id), ["b", "c"])
        XCTAssertEqual(s.anteriores(ahora).map(\.id), ["a"])
        XCTAssertEqual(s.paraCopiar?.id, "b")
        XCTAssertEqual(s.fechas[1].inicioLocal, "2027-02-27T20:30")
    }

    func testElEstadoDeCadaFechaUsaLasReglasDelPanel() throws {
        func estado(_ f: [String: Any]) throws -> String { try XCTUnwrap(try serie([f]).fechas.first).estadoVisible(ahora).texto }
        XCTAssertEqual(try estado(fecha("a", sabado)), "En venta")
        XCTAssertEqual(try estado(fecha("a", sabado, estado: "DRAFT", venta: "DRAFT")), "Borrador")
        XCTAssertEqual(try estado(fecha("a", sabado, oculta: true)), "Oculta")
        XCTAssertEqual(try estado(fecha("a", sabado, libres: 0)), "Agotada")
        XCTAssertEqual(try estado(fecha("a", sabado, estado: "CANCELLED")), "Cancelada")
        XCTAssertEqual(try estado(fecha("a", "2027-01-10T02:30:00.000Z")), "Ya pasó")
    }

    func testSinComprasSeMandaSoloLaHoraYElServidorRecorreLasPuertas() throws {
        let f: FechaDeSerie = try una()
        let g: FechaParaGuardar = FechaParaGuardar(f).conInicio("2027-02-28T19:00")
        XCTAssertEqual(g.puertas, "2027-02-28T17:30")
        XCTAssertFalse(FechasDeEvento.esReprogramar(f, g))
        let o: [String: Any] = FechasDeEvento.cuerpo(f, g)
        XCTAssertEqual(o["startLocal"] as? String, "2027-02-28T19:00")
        XCTAssertEqual(o.count, 1)
        XCTAssertTrue(FechasDeEvento.cuerpo(f, FechaParaGuardar(f)).isEmpty)
    }

    func testQuitarLasPuertasYOcultarSeMandan() throws {
        let f: FechaDeSerie = try una()
        var g: FechaParaGuardar = FechaParaGuardar(f)
        g.puertas = ""
        g.oculta = true
        let o: [String: Any] = FechasDeEvento.cuerpo(f, g)
        XCTAssertTrue(o["doorsLocal"] is NSNull)
        XCTAssertEqual(o["hidden"] as? Bool, true)
    }

    func testConComprasSeReprogramaConMotivoYLaHoraNoVaEnElCambio() throws {
        let f: FechaDeSerie = try una(vendidos: 40, ordenes: 12)
        var g: FechaParaGuardar = FechaParaGuardar(f).conInicio("2027-03-06T20:30")
        XCTAssertTrue(FechasDeEvento.esReprogramar(f, g))
        XCTAssertEqual(Array(FechasDeEvento.faltas(f, g, ahora: ahora).keys), ["motivo"])
        g.motivo = "  Cambio de sede del artista  "
        XCTAssertTrue(FechasDeEvento.faltas(f, g, ahora: ahora).isEmpty)
        XCTAssertTrue(FechasDeEvento.cuerpo(f, g).isEmpty)
        let r: [String: Any] = FechasDeEvento.cuerpoDeReprogramar(f, g)
        XCTAssertEqual(r["newStartsAt"] as? String, "2027-03-07T02:30:00.000Z")
        XCTAssertEqual(r["reason"] as? String, "Cambio de sede del artista")
        // Unas puertas elegidas a mano se guardan descontadas: el servidor les suma los 7 días al reprogramar.
        g.puertas = "2027-03-06T18:00"
        XCTAssertEqual(FechasDeEvento.cuerpo(f, g)["doorsLocal"] as? String, "2027-02-27T18:00")
    }

    func testNoSeMueveAlPasadoNiSeAbrenPuertasDespuesDeEmpezar() throws {
        let f: FechaDeSerie = try una()
        XCTAssertNotNil(FechasDeEvento.faltas(f, FechaParaGuardar(f).conInicio("2027-01-20T20:00"), ahora: ahora)["inicio"])
        var g: FechaParaGuardar = FechaParaGuardar(f)
        g.puertas = "2027-02-27T21:00"
        XCTAssertNotNil(FechasDeEvento.faltas(f, g, ahora: ahora)["puertas"])
    }

    func testAgregarFechasProponeLaSemanaSiguienteYRevisaCadaRenglon() {
        let zona = "America/Mexico_City"
        XCTAssertEqual(FechasDeEvento.sugerida(desde: "2027-02-27T20:30", zonaId: zona, ahora: ahora), "2027-03-06T20:30")
        XCTAssertEqual(FechasDeEvento.sugerida(desde: "2026-01-10T20:30", zonaId: zona, ahora: ahora), "")
        let malas: [Int: String] = FechasDeEvento.faltasDeNuevas(
            ["2027-03-06T20:30", "2027-03-06T20:30", "", "2027-01-01T20:00"], zonaId: zona, ahora: ahora)
        XCTAssertEqual(malas.keys.sorted(), [1, 2, 3])
        let o: [String: Any] = FechasDeEvento.cuerpoDeNuevas(copiaDe: "a", ["2027-03-06T20:30"], deTodosModos: true)
        XCTAssertEqual(o["sourceEventId"] as? String, "a")
        XCTAssertEqual((o["dates"] as? [[String: Any]])?.first?["startLocal"] as? String, "2027-03-06T20:30")
        XCTAssertEqual(o["force"] as? Bool, true)
        XCTAssertTrue(FechasDeEvento.esChoqueDeRecinto("El 6 de marzo a las 20:30, Foro Central ya está ocupado."))
        XCTAssertFalse(FechasDeEvento.esChoqueDeRecinto(nil))
    }
}
