import XCTest

@testable import BlackTicket

/// Las cajas abiertas, los cortes, las ventas sin red y las reglas, tal como los da el API. Mismos casos que `CajasTest.kt`.
final class CajasTests: XCTestCase {
    private var ahora: Date { Formato.fecha("2026-12-26T23:30:00.000Z") ?? Date() }

    private func abiertas() throws -> [CajaAbierta] {
        try Cajas.abiertas(Data("""
            [{"sessionId":"a","terminalName":"Taquilla norte","cashierName":"Luis Cervantes","startedAt":"2026-12-26T16:58:00.000Z",
              "openingCash":1500,"salesCount":24,"salesTotal":21427.2},
             {"sessionId":"b","terminalName":null,"cashierName":null,"startedAt":"2026-12-23T16:58:00.000Z","openingCash":0,"salesCount":1,"salesTotal":0},
             {"terminalName":"Sin id"}]
            """.utf8))
    }

    private func corte(_ diferencia: String) throws -> CorteDeCaja {
        try XCTUnwrap(Cajas.cortes(Data("""
            [{"sessionId":"c","terminalName":"Taquilla norte","cashierName":"Luis","startedAt":"2026-12-24T16:00:00.000Z","endedAt":"2026-12-25T02:00:00.000Z",
              "report":{"totalRevenue":900,"totalTransactions":3,"byMethod":{"CASH":300,"CARD":600,"COURTESY":0},"openingCash":1000,"cashSales":300,
              "dropsTotal":200,"expectedCash":1100,"closingCashCounted":1050,"variance":\(diferencia),"pendientes":{"cuantas":2,"total":400,"motivo":"Se fue la luz"}},
              "registradasDespues":{"cuantas":1,"efectivo":200}}]
            """.utf8)).first)
    }

    func testSoloQuienSupervisaVeLasCajas() {
        for rol in ["TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN", "VENUE_MANAGER", "ADMIN", "super_admin"] { XCTAssertTrue(Cajas.puedeVer(rol), rol) }
        for rol in ["TAQUILLA", "PROMOTER", "FINANCE", "SCANNER", ""] { XCTAssertFalse(Cajas.puedeVer(rol), rol) }
        XCTAssertFalse(Cajas.puedeCambiarCorteCiego("TAQUILLA_ADMIN"))
        XCTAssertTrue(Cajas.puedeCambiarCorteCiego("ADMIN"))
    }

    func testLasCajasDicenQuienYDesdeCuando() throws {
        let c: [CajaAbierta] = try abiertas()
        XCTAssertEqual(c.map { (x: CajaAbierta) -> String in x.id }, ["a", "b"])
        XCTAssertEqual(Cajas.quienYDesde(c[0], ahora: ahora), "Luis Cervantes · desde\u{00A0}las\u{00A0}10:58")
        XCTAssertEqual(Cajas.quienYDesde(c[1], ahora: ahora), "Sin nombre · desde\u{00A0}el\u{00A0}23\u{00A0}dic,\u{00A0}10:58")
        XCTAssertEqual(Cajas.tiempo(c[0].inicio, ahora: ahora), "6 h 32 min")
        XCTAssertEqual(Cajas.tiempo(c[1].inicio, ahora: ahora), "3 días")
        XCTAssertFalse(Cajas.olvidada(c[0].inicio, ahora: ahora))
        XCTAssertTrue(Cajas.olvidada(c[1].inicio, ahora: ahora))
    }

    func testUnaRespuestaIlegibleNoEsNingunaCaja() {
        XCTAssertThrowsError(try Cajas.abiertas(Data("<html>".utf8)))
    }

    func testElCorteDiceSiCuadro() throws {
        let c: CorteDeCaja = try corte("-50")
        XCTAssertEqual(c.textoDeResultado, "Faltan $50")
        XCTAssertEqual(try corte("12.5").resultado, .sobran)
        XCTAssertEqual(try corte("0").textoDeResultado, "Cuadró")
        XCTAssertEqual(try corte("null").textoDeResultado, "Sin conteo")
        XCTAssertEqual(c.porForma.map { (v: VendidoPorForma) -> String in v.nombre }, ["Tarjeta", "Efectivo"])
        XCTAssertEqual(c.sinRegistrar, CuantasYMonto(cuantas: 2, monto: 400))
        XCTAssertEqual(c.subieronDespues, CuantasYMonto(cuantas: 1, monto: 200))
        XCTAssertNil(c.devueltas)
        XCTAssertEqual(c.motivo, "Se fue la luz")
    }

    func testLasVentasSinRedYSuNota() throws {
        let v: [VentaSinRed] = try Cajas.sinRed(Data("""
            [{"clientSaleId":"v1","total":350,"forma":"CARD","creada":"2026-12-26T18:00:00.000Z","caja":"Norte","cajero":"Luis"},
             {"clientSaleId":"v2","total":100,"forma":"CASH","creada":"","caja":"Norte","cajero":null}]
            """.utf8))
        XCTAssertEqual(v[0].forma, "Tarjeta")
        XCTAssertEqual(Cajas.cajas(de: v), "Norte")
        XCTAssertFalse(Cajas.notaValida("  corto "))
        XCTAssertTrue(Cajas.notaValida("Devolví el dinero"))
    }

    func testLasReglasSoloMandanLoQueCambio() throws {
        let r: ReglasDelCorte = try Cajas.reglas(
            Data(#"{"cashVariancePinThreshold":100,"eventsLookbackHours":2,"blindCount":false}"#.utf8))
        XCTAssertEqual(r, ReglasDelCorte(umbral: 100, horas: 2, ciego: false))
        XCTAssertNil(Cajas.cuerpo(antes: r, ahora: r))
        var otra: ReglasDelCorte = r
        otra.horas = 3
        let cuerpo: [String: Any] = try XCTUnwrap(Cajas.cuerpo(antes: r, ahora: otra))
        XCTAssertEqual(cuerpo.count, 1)
        XCTAssertEqual(cuerpo["posEventsLookbackHours"] as? Int, 3)
    }
}
