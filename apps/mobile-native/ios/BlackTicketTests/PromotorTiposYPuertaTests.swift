import XCTest
@testable import BlackTicket

// Portal del promotor: ventas por tipo de comprador (`GET promoter/events/:id/buyer-types`) y la puerta por día
// (`door` dentro de `GET promoter/events/:id/summary`). Gemelas de `VentasPorTipoTest.kt` y `PortalEventosTest.kt` de
// Android (commit 9ef3aca). Solo tipos y funciones puras: nada de red.

private func leerPromotor<T: Decodable>(_ tipo: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(tipo, from: Data(json.utf8))
}

/// `GET promoter/events/:id/buyer-types`: General, Niño con importe decimal e INAPAM sin zonas.
private let tiposDePrueba = #"""
{"eventId":"e1","totalTickets":120,"totalRevenue":54000.5,
 "types":[
  {"type":"General","tickets":80,"revenue":44000,"share":66.7,
   "zones":[{"zone":"Platea","tickets":50,"revenue":30000},{"zone":"Balcón","tickets":30,"revenue":14000}]},
  {"type":"Niño","tickets":30,"revenue":7500.5,"share":25,"zones":[]},
  {"type":"INAPAM","tickets":10,"revenue":2500,"share":8.3}
 ]}
"""#

/// La puerta de tres días, a propósito desordenada.
private let puertaDePrueba = #"""
[{"day":"2026-12-13","entries":300,"exits":20},
 {"day":"2026-12-12","entries":120,"exits":120},
 {"day":"2026-12-14","entries":5,"exits":9}]
"""#

final class PromotorTiposYPuertaTests: XCTestCase {

    // MARK: Ventas por tipo

    func testVentasPorTipoSeLeenConLaFormaDelApi() throws {
        let ventas = try leerPromotor(PromotorVentasPorTipo.self, tiposDePrueba)
        XCTAssertEqual(ventas.boletosTotales, 120)
        XCTAssertEqual(ventas.ingresoTotal, 54000.5, accuracy: 0.001)
        XCTAssertEqual(ventas.tipos.map { $0.tipo }, ["General", "Niño", "INAPAM"], "El orden lo pone el API")
        let general = ventas.tipos[0]
        XCTAssertEqual(general.boletos, 80)
        XCTAssertEqual(general.ingreso, 44000, accuracy: 0.001)
        XCTAssertEqual(general.porcentaje, 66.7, accuracy: 0.001)
        XCTAssertEqual(general.zonas.map { $0.zona }, ["Platea", "Balcón"])
        XCTAssertEqual(general.zonas[0].boletos, 50)
        XCTAssertEqual(general.zonas[1].ingreso, 14000, accuracy: 0.001)
        XCTAssertEqual(ventas.tipos[1].ingreso, 7500.5, accuracy: 0.001)
        XCTAssertTrue(ventas.tipos[2].zonas.isEmpty, "Sin `zones` queda una lista vacía")
    }

    func testSoloSeMuestraConDosTiposOMasYConVentas() throws {
        let ventas = try leerPromotor(PromotorVentasPorTipo.self, tiposDePrueba)
        XCTAssertTrue(ventas.seMuestra)
        let unTipo = PromotorVentasPorTipo(boletosTotales: 50, ingresoTotal: 1, tipos: [ventas.tipos[0]])
        XCTAssertFalse(unTipo.seMuestra, "Con un solo tipo no hay nada que comparar")
        let sinVentas = PromotorVentasPorTipo(boletosTotales: 0, ingresoTotal: 0, tipos: ventas.tipos)
        XCTAssertFalse(sinVentas.seMuestra)
        XCTAssertFalse(PromotorVentasPorTipo().seMuestra)
    }

    func testRespuestaIncompletaTomaLosValoresDePorOmision() throws {
        let ventas = try leerPromotor(
            PromotorVentasPorTipo.self,
            #"{"types":[{"tickets":5,"zones":[{"tickets":2}]},{"type":"Niño"}]}"#
        )
        XCTAssertEqual(ventas.boletosTotales, 0)
        XCTAssertEqual(ventas.tipos[0].tipo, "General", "Sin nombre es General")
        XCTAssertEqual(ventas.tipos[0].zonas[0].zona, "Sin zona")
        XCTAssertEqual(ventas.tipos[1].boletos, 0)
        XCTAssertEqual(ventas.tipos[1].porcentaje, 0)
        let vacia = try leerPromotor(PromotorVentasPorTipo.self, "{}")
        XCTAssertTrue(vacia.tipos.isEmpty)
        XCTAssertFalse(vacia.seMuestra)
    }

    func testPorcentajeQueNoEsNumeroSeTomaComoCero() {
        XCTAssertEqual(PromotorTipoVendido(tipo: "X", porcentaje: .infinity).porcentaje, 0)
        XCTAssertEqual(PromotorTipoVendido(tipo: "X", porcentaje: .nan).porcentaje, 0)
    }

    func testLaBarraNuncaSalePorUnLado() {
        XCTAssertEqual(PromotorTiposLogica.avance(66.7), 0.667, accuracy: 0.0001)
        XCTAssertEqual(PromotorTiposLogica.avance(0), 0)
        XCTAssertEqual(PromotorTiposLogica.avance(100), 1)
        XCTAssertEqual(PromotorTiposLogica.avance(150), 1)
        XCTAssertEqual(PromotorTiposLogica.avance(-5), 0)
        XCTAssertEqual(PromotorTiposLogica.avance(.nan), 0)
        XCTAssertEqual(PromotorTiposLogica.avance(.infinity), 0)
    }

    func testPorcentajeEscritoComoEntero() {
        XCTAssertEqual(PromotorTiposLogica.porcentajeTexto(66.7), "67 %")
        XCTAssertEqual(PromotorTiposLogica.porcentajeTexto(25), "25 %")
        XCTAssertEqual(PromotorTiposLogica.porcentajeTexto(8.3), "8 %")
        XCTAssertEqual(PromotorTiposLogica.porcentajeTexto(.nan), "0 %")
        XCTAssertEqual(PromotorTiposLogica.porcentajeTexto(.infinity), "0 %")
    }

    func testSinCobroSoloConBoletosYSinDinero() {
        let cortesia = PromotorTipoVendido(tipo: "Cortesía", boletos: 10, ingreso: 0, porcentaje: 8)
        XCTAssertTrue(cortesia.sinCobro)
        XCTAssertEqual(PromotorTiposLogica.ingresoTexto(cortesia), "Sin cobro")
        let pagado = PromotorTipoVendido(tipo: "General", boletos: 4, ingreso: 2000, porcentaje: 50)
        XCTAssertFalse(pagado.sinCobro)
        XCTAssertEqual(PromotorTiposLogica.ingresoTexto(pagado), Formato.pesos(2000))
        let sinBoletos = PromotorTipoVendido(tipo: "Niño", boletos: 0, ingreso: 0, porcentaje: 0)
        XCTAssertFalse(sinBoletos.sinCobro, "Sin boletos no hay nada que decir")
        XCTAssertEqual(PromotorTiposLogica.ingresoTexto(sinBoletos), Formato.pesos(0))
    }

    func testVoiceOverLeeTipoPorcentajeBoletosYDinero() throws {
        let ventas = try leerPromotor(PromotorVentasPorTipo.self, tiposDePrueba)
        let nino = PromotorTiposLogica.descripcion(ventas.tipos[1])
        XCTAssertTrue(nino.hasPrefix("Niño: 25 por ciento, 30 boletos, "), nino)
        let cortesia = PromotorTipoVendido(tipo: "Cortesía", boletos: 1, ingreso: 0, porcentaje: 2)
        XCTAssertEqual(PromotorTiposLogica.descripcion(cortesia), "Cortesía: 2 por ciento, 1 boleto, sin cobro")
    }

    func testSoloUnRenglonAbiertoALaVez() {
        XCTAssertEqual(PromotorTiposLogica.alternar(abierto: nil, tocado: "General"), "General")
        XCTAssertNil(PromotorTiposLogica.alternar(abierto: "General", tocado: "General"))
        XCTAssertEqual(PromotorTiposLogica.alternar(abierto: "General", tocado: "Niño"), "Niño")
    }

    func testLaRutaDeTiposDeComprador() {
        XCTAssertEqual(PromotorRutas.tiposDeComprador("evt_1"), "promoter/events/evt_1/buyer-types")
        XCTAssertEqual(PromotorRutas.tiposDeComprador("a b"), "promoter/events/a%20b/buyer-types")
    }

    // MARK: Puerta por día

    func testLaPuertaSeLeeYSeOrdenaDelDiaMasViejoAlMasNuevo() throws {
        let dias = try leerPromotor([PromotorDiaPuerta].self, puertaDePrueba)
        XCTAssertEqual(dias.count, 3)
        let orden = PromotorPuertaLogica.ordenar(dias)
        XCTAssertEqual(orden.map { $0.dia }, ["2026-12-12", "2026-12-13", "2026-12-14"])
        XCTAssertEqual(orden.map { $0.entradas }, [120, 300, 5])
        XCTAssertEqual(orden.map { $0.salidas }, [120, 20, 9])
    }

    func testAdentroNuncaBajaDeCero() throws {
        let dias = PromotorPuertaLogica.ordenar(try leerPromotor([PromotorDiaPuerta].self, puertaDePrueba))
        XCTAssertEqual(dias.map { $0.adentro }, [0, 280, 0], "El último día tuvo más salidas que entradas")
        XCTAssertEqual(PromotorDiaPuerta(dia: "2026-12-12", entradas: -3, salidas: -1).entradas, 0)
        XCTAssertEqual(PromotorDiaPuerta(dia: "2026-12-12", entradas: 4, salidas: 9).adentro, 0)
    }

    func testUnDiaSinFechaSeSaltaYLosHuecosSonCero() throws {
        let json = #"[{"entries":4,"exits":1},{"day":"2026-12-12"},{"day":"2026-12-13","entries":"7","exits":null}]"#
        let wrapper = try leerPromotor(PromotorResumen.self, #"{"totals":{},"door":"# + json + "}")
        XCTAssertEqual(wrapper.puerta.map { $0.dia }, ["2026-12-12", "2026-12-13"])
        XCTAssertEqual(wrapper.puerta[0].entradas, 0)
        XCTAssertEqual(wrapper.puerta[1].entradas, 7, "Un número escrito como texto también cuenta")
        XCTAssertEqual(wrapper.puerta[1].salidas, 0)
    }

    func testElResumenTraeLaPuertaOrdenadaYSinElLaDejaVacia() throws {
        let con = try leerPromotor(
            PromotorResumen.self,
            #"{"totals":{"capacity":500,"sold":200},"door":"# + puertaDePrueba + "}"
        )
        XCTAssertEqual(con.puerta.map { $0.dia }, ["2026-12-12", "2026-12-13", "2026-12-14"])
        XCTAssertEqual(con.puerta.map { $0.adentro }, [0, 280, 0])
        let sin = try leerPromotor(PromotorResumen.self, #"{"totals":{"capacity":500,"sold":200}}"#)
        XCTAssertTrue(sin.puerta.isEmpty, "Un API de antes no manda `door`")
        let nulo = try leerPromotor(PromotorResumen.self, #"{"totals":{"capacity":500},"door":null}"#)
        XCTAssertTrue(nulo.puerta.isEmpty)
    }

    func testVoiceOverLeeElDiaDeLaPuerta() {
        let dia = PromotorDiaPuerta(dia: "2026-12-13", entradas: 300, salidas: 20)
        let texto = PromotorPuertaLogica.descripcion(dia)
        XCTAssertTrue(texto.hasSuffix(": entraron 300, salieron 20, adentro 280"), texto)
        XCTAssertTrue(texto.contains("13"), texto)
    }
}
