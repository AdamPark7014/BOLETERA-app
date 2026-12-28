import XCTest
@testable import BlackTicket

/// `GET promoter/events/:id/sales-matrix` y lo que queda por vender: los mismos casos que `VentasCruzadasTest` y `PorVenderTest` de Android.
final class PromotorCruceTests: XCTestCase {

    private func cruce() throws -> PromotorCruce {
        let json = """
        {"eventId":"e1","zones":[
          {"offerId":"z1","name":"Platea 101","price":1800,"capacity":100},
          {"offerId":"z2","name":"Platea 102 · Visibilidad limitada","price":1500,"capacity":50},
          {"offerId":"z3","name":"General","price":600,"capacity":400},
          {"offerId":"z4","name":"Palco","price":5000,"capacity":null}],
         "cells":[
          {"offerId":"z1","day":"2026-12-14","channel":"WEB","buyerType":"General","tickets":10,"revenue":18000,"orders":6},
          {"offerId":"z1","day":"2026-12-15","channel":"TAQUILLA","buyerType":"INAPAM","tickets":2,"revenue":1800,"orders":2},
          {"offerId":"z2","day":"2026-12-15","channel":"WEB","buyerType":null,"tickets":4,"revenue":6000,"orders":3},
          {"offerId":"z3","day":"2026-12-15","channel":"WEB","buyerType":"General","tickets":30,"revenue":18000,"orders":12},
          {"offerId":"z3","day":"2026-12-15","channel":"TAQUILLA","buyerType":"General","tickets":6,"revenue":3600,"orders":5}]}
        """
        return try JSONDecoder().decode(PromotorCruce.self, from: Data(json.utf8))
    }

    private let zonas: [PromotorZona] = [
        PromotorZona(id: "z1", nombre: "Platea 101", precio: 1800, capacidad: 100, vendidos: 60, apartados: 1, disponibles: 39),
        PromotorZona(id: "z2", nombre: "Platea 102 · Visibilidad limitada", precio: 1500, capacidad: 50, vendidos: 10, disponibles: 40),
        PromotorZona(id: "z3", nombre: "General", precio: 600, capacidad: 400, vendidos: 36, disponibles: 364),
        PromotorZona(id: "z4", nombre: "Palco", precio: 5000, capacidad: 10, vendidos: 10, disponibles: 0),
    ]

    func testLasFamiliasJuntanSecciones() {
        XCTAssertEqual(PromotorCruceLogica.familia("Platea 101"), "Platea")
        XCTAssertEqual(PromotorCruceLogica.familia("Platea 102 · Visibilidad limitada"), "Platea")
        XCTAssertEqual(PromotorCruceLogica.familia("Nivel 300 · 301"), "Nivel 300")
        XCTAssertEqual(PromotorCruceLogica.familia("General"), "General")
    }

    func testPorCanalEnBoletos() throws {
        let t = PromotorCruceLogica.tabla(try cruce(), por: .canal, enDinero: false, zonas: zonas)
        XCTAssertEqual(t.columnas.map(\.etiqueta), ["En línea", "Taquilla"])
        XCTAssertEqual(t.columnas.map(\.total), [44, 8])
        XCTAssertEqual(t.boletos, 52)
        XCTAssertEqual(t.ingreso, 47_400, accuracy: 0.001)
        // Platea dejó más dinero que General, y Palco sin celdas se queda a la vista, al final.
        XCTAssertEqual(t.filas.map(\.zona), ["Platea", "General", "Palco"])
        XCTAssertEqual(t.filas[0].aforo, 150)
        XCTAssertEqual(t.filas[1].porColumna, [30, 6])
        XCTAssertNil(t.unica)
    }

    func testPorDiaVaDelMasViejoAlMasNuevoYEnDinero() throws {
        let t = PromotorCruceLogica.tabla(try cruce(), por: .dia, enDinero: true, zonas: zonas)
        XCTAssertEqual(t.columnas.map(\.clave), ["2026-12-14", "2026-12-15"])
        XCTAssertEqual(t.total, 47_400, accuracy: 0.001)
    }

    func testConUnaSolaColumnaSeDiceConPalabras() {
        let c = PromotorCruce(
            zonas: [PromotorCruceZona(id: "a", nombre: "General")],
            celdas: [PromotorCruceCelda(zonaId: "a", dia: "2026-12-14", canal: "WEB", boletos: 2, ingreso: 100)])
        let t = PromotorCruceLogica.tabla(c, por: .canal, enDinero: false, zonas: [])
        XCTAssertEqual(PromotorCruceLogica.explicacion(t, .canal), "Todo se vendió por En línea.")
        XCTAssertTrue(c.seMuestra)
        XCTAssertFalse(PromotorCruce(zonas: [], celdas: []).seMuestra)
    }

    func testLoQueQuedaPorVender() {
        let p = PromotorPorVender.de(zonas)
        XCTAssertEqual(p.disponibles, 443)
        // 39 × 1800 + 40 × 1500 + 364 × 600
        XCTAssertEqual(p.importe, 348_600, accuracy: 0.001)
        XCTAssertEqual(p.zonas.map(\.zona), ["General", "Platea", "Palco"])
        XCTAssertEqual(p.detalle, "443 boletos a precio de lista · 1 apartado ahora")
    }

    func testLaRuta() {
        XCTAssertEqual(PromotorRutas.cruce("a b"), "promoter/events/a%20b/sales-matrix")
    }
}
