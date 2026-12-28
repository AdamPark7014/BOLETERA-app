import XCTest
@testable import BlackTicket

/// Cifras y palabras que no se contradicen: cambios absurdos, «Va bien» sin ventas, «Vendido $0» con la zona llena.
final class AdminCoherenciaTests: XCTestCase {

    // MARK: Cambios porcentuales

    func testUnCambioNormalSeEscribeConSuCifra() {
        XCTAssertEqual(AdminFormato.variacion(150), "150 %")
        XCTAssertEqual(AdminFormato.variacion(-24), "24 %")
        XCTAssertEqual(AdminFormato.variacionConFlecha(12.4), "▲ 12 %")
        XCTAssertEqual(AdminFormato.variacionConFlecha(-7.6), "▼ 8 %")
    }

    func testExactamenteElTopeAunSeEscribeConSuCifra() {
        XCTAssertEqual(AdminFormato.variacion(500), "500 %")
        XCTAssertEqual(AdminFormato.variacionConFlecha(500), "▲ 500 %")
    }

    func testUnCambioDeOchocientosYTantosSeDiceComoQuinientosOMas() {
        XCTAssertEqual(AdminFormato.variacion(836), "500 % o más")
        XCTAssertEqual(AdminFormato.variacion(1317.4), "500 % o más")
        XCTAssertEqual(AdminFormato.variacionConFlecha(836), "▲ 500 % o más")
    }

    func testContraUnaBaseMinimaSeDiceLoQueHabiaAntes() {
        func kpi(_ anterior: Double?, _ pct: Double?, _ unidad: AdminUnidad) -> AdminKpi {
            AdminKpi(clave: "x", etiqueta: "x", valor: 58920, anterior: anterior, delta: nil, deltaPorcentaje: pct, unidad: unidad)
        }
        XCTAssertEqual(AdminFormato.antesSiElCambioEsAbsurdo(kpi(6150, 858, .mxn)), "Antes: $6,150")
        XCTAssertEqual(AdminFormato.antesSiElCambioEsAbsurdo(kpi(6, 1366, .conteo)), "Antes: 6")
        XCTAssertNil(AdminFormato.antesSiElCambioEsAbsurdo(kpi(500, 12, .mxn)))
        XCTAssertNil(AdminFormato.antesSiElCambioEsAbsurdo(kpi(0, nil, .mxn)))
    }

    func testSinCifraONoNumeroNoSeInventaNada() {
        XCTAssertNil(AdminFormato.variacionConFlecha(nil))
        XCTAssertNil(AdminFormato.variacionConFlecha(Double.nan))
    }

    func testLaDeltaDelPeriodoNoLlevaLasCifrasAbsurdas() {
        let texto = AdminFormato.variacion(1317)
        XCTAssertFalse(texto.contains("1317"))
        XCTAssertFalse(texto.contains("1,317"))
    }

    // MARK: «Va bien» solo con ventas

    private func etiqueta(vendidos: Int, capacidad: Int = 100, riesgo: AdminNivelRiesgo?) -> AdminEtiquetaEvento? {
        AdminEtiquetaDeEvento.para(
            estado: "SCHEDULED", vendidos: vendidos, capacidad: capacidad, riesgo: riesgo, esperado: 0.02)
    }

    func testSinNingunaVentaNoDiceVaBien() {
        let e = etiqueta(vendidos: 0, riesgo: .alCorriente)
        XCTAssertEqual(e?.texto, AdminEtiquetaDeEvento.sinVentas)
        XCTAssertNotEqual(e?.texto, AdminNivelRiesgo.alCorriente.etiquetaCorta)
        XCTAssertEqual(e?.tono, AdminTono.neutro)
    }

    func testConVentasAlRitmoSigueDiciendoVaBien() {
        let e = etiqueta(vendidos: 3, riesgo: .alCorriente)
        XCTAssertEqual(e?.texto, AdminNivelRiesgo.alCorriente.etiquetaCorta)
    }

    func testSinVentasSoloVaAtrasadoSiLaFuncionEsHoyOManana() {
        let ahora: Date = Formato.fecha("2026-12-21T18:00:00Z") ?? Date()
        func palabra(_ inicia: String?) -> String? {
            AdminEtiquetaDeEvento.para(
                estado: "SCHEDULED", vendidos: 0, capacidad: 100, riesgo: .enRiesgo, esperado: 0.5, inicia: inicia, ahora: ahora)?.texto
        }
        // 22 de diciembre a las 21:00 en México: mañana. El 23, ya no.
        XCTAssertEqual(palabra("2026-12-23T03:00:00Z"), "Atrasado")
        XCTAssertEqual(palabra("2026-12-24T03:00:00Z"), AdminEtiquetaDeEvento.sinVentas)
        XCTAssertEqual(palabra(nil), AdminEtiquetaDeEvento.sinVentas)
    }

    func testSinAforoOSinSaberLasVentasNoSeDiceQueNoHayVentas() {
        XCTAssertNil(etiqueta(vendidos: 0, capacidad: 0, riesgo: nil))
        let sinSaber = AdminEtiquetaDeEvento.para(
            estado: "SCHEDULED", vendidos: 0, capacidad: 100, riesgo: .alCorriente, esperado: 0.02,
            ventasConocidas: false)
        XCTAssertNotEqual(sinSaber?.texto, AdminEtiquetaDeEvento.sinVentas)
    }

    func testUnEventoLlenoDiceAgotadoNoVaBienAunqueSuIngresoSeaCero() {
        let e = etiqueta(vendidos: 40, capacidad: 40, riesgo: .alCorriente)
        XCTAssertEqual(e?.texto, "Agotado")
    }

    func testLaFilaDeReportesUsaLaMismaPalabraQueLaLista() {
        let fila = AdminRitmoEvento(
            id: "e1", titulo: "Clásico", estado: "SCHEDULED", inicia: nil, diasParaEvento: 5, capacidad: 40,
            vendidos: 40, disponibles: 0, ocupacion: 100, ingresos: 0, ritmoReal: 1, ritmoEsperado: 0.2,
            diferencia: 0.8, riesgo: .alCorriente)
        XCTAssertEqual(AdminEtiquetaDeEvento.para(ritmo: fila)?.texto, "Agotado")
    }

    // MARK: Hoja de analítica

    func testElPeriodoVaEnLasCifrasDeLaHoja() {
        XCTAssertEqual(NegAnaliticaTextos.tituloVendido(.hoy), "Vendido · hoy")
        XCTAssertEqual(NegAnaliticaTextos.tituloVendido(.sieteDias), "Vendido · 7 días")
        XCTAssertEqual(NegAnaliticaTextos.tituloBoletos(.hoy), "Boletos · hoy")
        XCTAssertTrue(NegAnaliticaTextos.tituloOcupacion.contains("total"))
    }

    func testSinVentasConZonasLlenasLoExplicaEnLugarDeContradecirse() {
        let texto = NegAnaliticaTextos.avisoSinVentas(periodo: .hoy, boletosYaVendidos: 48)
        XCTAssertTrue(texto.contains("Sin ventas hoy"))
        XCTAssertTrue(texto.contains("48"))
        XCTAssertTrue(texto.contains("ocupación por zona"))
    }

    func testSinVentasYSinBoletosVendidosDiceQueTodaviaNoHay() {
        XCTAssertEqual(
            NegAnaliticaTextos.avisoSinVentas(periodo: .sieteDias, boletosYaVendidos: 0),
            "Todavía no hay ventas de este evento en los últimos 7 días.")
    }

    func testUnSoloBoletoVendidoSeDiceEnSingular() {
        let texto = NegAnaliticaTextos.avisoSinVentas(periodo: .hoy, boletosYaVendidos: 1)
        XCTAssertTrue(texto.contains("El boleto que ya se vendió aparece"))
    }

    func testLosBoletosVendidosEnZonasSeSuman() {
        let zonas = [
            NegOcupacionZona(eventoId: "e", zona: "A", total: 30, vendidos: 30, apartados: 0, disponibles: 0),
            NegOcupacionZona(eventoId: "e", zona: "B", total: 18, vendidos: 18, apartados: 0, disponibles: 0),
        ]
        XCTAssertEqual(NegAnaliticaTextos.boletosVendidosEnZonas(zonas), 48)
        XCTAssertEqual(NegAnaliticaTextos.boletosVendidosEnZonas([]), 0)
    }
}
