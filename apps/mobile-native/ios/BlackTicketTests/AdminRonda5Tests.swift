import XCTest
@testable import BlackTicket

// Ronda 5 del Admin (ronda 3 del capataz en iOS): lo que se puede probar sin dibujar la pantalla.
//  - datos separados por «·» sin punto colgado (ADM-R3-03),
//  - una sola señal de estado por tarjeta y un solo «sin dato» por pantalla (ADM-R3-05),
//  - pestañas reales del detalle del evento (ADM-R3-01 y ADM-R3-04),
//  - dinero por zona, ventas por día y chip «Agotado» de la zona (ADM-R3-04 y ADM-R3-10),
//  - primer evento elegido en iPad (ADM-R3-11).

private let nbspRonda5 = "\u{00A0}"
private let separadorRonda5 = "\u{00A0}·\u{00A0}"

private func zonaRonda5(_ id: String, capacidad: Int, vendidos: Int, ingreso: Double = 0) -> PromotorZona {
    PromotorZona(id: id, nombre: id, capacidad: capacidad, vendidos: vendidos, ingreso: ingreso)
}

private func instanteRonda5(_ iso: String) -> Date {
    ISO8601DateFormatter().date(from: iso) ?? Date(timeIntervalSince1970: 0)
}

// MARK: Datos separados por «·»

final class AdminLineaDeDatosLogicaTests: XCTestCase {

    private let muestras: [[String]] = [
        ["Foro Central"],
        ["Foro Central", "Ciudad de México"],
        ["jue 17 dic", "14:00", "en 3 días"],
        ["Lunes 14 de diciembre", "Demo Boletera"],
        ["a", "b", "c", "d"],
        ["a", "b", "c", "d", "e"],
        ["a", "b", "c", "d", "e", "f", "g"],
    ]

    func testNingunRenglonEmpiezaNiTerminaConElSeparadorEnNingunaForma() {
        for piezas in muestras {
            for forma in AdminLineaDeDatosLogica.opciones(piezas) {
                for renglon in forma {
                    XCTAssertFalse(
                        AdminLineaDeDatosLogica.tieneSeparadorColgado(renglon),
                        "Renglón con «·» colgado: \(renglon) (piezas: \(piezas))")
                }
            }
            for forma in AdminLineaDeDatosLogica.candidatos(piezas) {
                for renglon in forma {
                    XCTAssertFalse(AdminLineaDeDatosLogica.tieneSeparadorColgado(renglon), renglon)
                }
            }
        }
    }

    func testElDetectorSiVeUnSeparadorColgado() {
        XCTAssertTrue(AdminLineaDeDatosLogica.tieneSeparadorColgado("jue 17 dic · 14:00 ·"))
        XCTAssertTrue(AdminLineaDeDatosLogica.tieneSeparadorColgado("· Demo Boletera"))
        XCTAssertTrue(AdminLineaDeDatosLogica.tieneSeparadorColgado("14:00\(nbspRonda5)·"))
        XCTAssertFalse(AdminLineaDeDatosLogica.tieneSeparadorColgado("jue 17 dic · 14:00"))
    }

    func testCadaFormaConservaTodasLasPiezasEnSuOrden() {
        for piezas in muestras {
            for forma in AdminLineaDeDatosLogica.opciones(piezas) {
                var salida: [String] = []
                for renglon in forma {
                    salida.append(contentsOf: renglon.components(separatedBy: separadorRonda5))
                }
                XCTAssertEqual(salida, piezas, "Se perdió o se movió una pieza")
            }
        }
    }

    func testUnaSolaPiezaVaEnUnSoloRenglon() {
        XCTAssertEqual(AdminLineaDeDatosLogica.opciones(["Foro Central"]), [["Foro Central"]])
    }

    func testDosPiezasPrimeroJuntasYLuegoUnaDebajoDeLaOtra() {
        XCTAssertEqual(
            AdminLineaDeDatosLogica.opciones(["Foro Central", "Ciudad de México"]),
            [["Foro Central\(separadorRonda5)Ciudad de México"], ["Foro Central", "Ciudad de México"]])
    }

    func testConTresPiezasLaUltimaBajaSolaAntesQueRomperLaFecha() {
        let formas = AdminLineaDeDatosLogica.opciones(["jue 17 dic", "14:00", "en 3 días"])
        XCTAssertEqual(formas.count, 4)
        XCTAssertEqual(formas[0], ["jue 17 dic\(separadorRonda5)14:00\(separadorRonda5)en 3 días"])
        // «en 3 días» baja entero, como etiqueta propia al final, antes que partir fecha y hora.
        XCTAssertEqual(formas[1], ["jue 17 dic\(separadorRonda5)14:00", "en 3 días"])
        XCTAssertEqual(formas[2], ["jue 17 dic", "14:00\(separadorRonda5)en 3 días"])
        XCTAssertEqual(formas[3], ["jue 17 dic", "14:00", "en 3 días"])
    }

    func testLasFormasVanDeMenosARenglonesAMas() {
        for piezas in muestras {
            let cuentas: [Int] = AdminLineaDeDatosLogica.opciones(piezas).map { (f: [String]) -> Int in f.count }
            XCTAssertEqual(cuentas, cuentas.sorted(), "Las formas no van de menos a más renglones")
        }
    }

    func testLaUltimaFormaEsUnaPiezaPorRenglon() {
        for piezas in muestras {
            XCTAssertEqual(AdminLineaDeDatosLogica.opciones(piezas).last, piezas)
        }
    }

    func testConMuchasPiezasSoloSePruebanTodoJuntoYUnaPorRenglon() {
        let piezas = ["a", "b", "c", "d", "e", "f"]
        let formas = AdminLineaDeDatosLogica.opciones(piezas)
        XCTAssertEqual(formas.count, 2)
        XCTAssertEqual(formas[0].count, 1)
        XCTAssertEqual(formas[1], piezas)
    }

    func testSeDibujanCuatroFormasComoMaximoYLaUltimaPuedePartirPiezasLargas() {
        let piezas = ["a", "b", "c", "d", "e"]
        let candidatos = AdminLineaDeDatosLogica.candidatos(piezas)
        XCTAssertEqual(candidatos.count, 4)
        XCTAssertEqual(candidatos.first?.count, 1)
        XCTAssertEqual(candidatos.last, piezas)
        // Con pocas formas no se recorta nada.
        XCTAssertEqual(AdminLineaDeDatosLogica.candidatos(["a", "b"]).count, 2)
        XCTAssertEqual(AdminLineaDeDatosLogica.candidatos([]).count, 0)
    }

    func testLasPiezasVaciasYLosEspaciosDeMasSeDescartan() {
        XCTAssertEqual(AdminLineaDeDatosLogica.limpiar([" a ", "", "   ", "b\n"]), ["a", "b"])
        XCTAssertEqual(
            AdminLineaDeDatosLogica.opciones(["Foro", "", "  "]),
            [["Foro"]])
        XCTAssertEqual(AdminLineaDeDatosLogica.opciones([]), [])
    }

    func testLaFechaYElCuandoSeDividenEnTresPiezasSinSeparadorDentro() {
        let ahora = instanteRonda5("2026-12-14T18:00:00Z")
        let piezas = AdminLineaDeDatosLogica.piezasDeFechaYCuando("2026-12-17T20:00:00.000Z", ahora: ahora)
        XCTAssertEqual(piezas.count, 3, "\(piezas)")
        XCTAssertEqual(piezas.last, "en 3 días")
        for pieza in piezas {
            XCTAssertFalse(pieza.contains("·"), pieza)
        }
    }

    func testSinFechaNoHayPiezas() {
        XCTAssertEqual(AdminLineaDeDatosLogica.piezasDeFechaYCuando(nil), [])
    }
}

// MARK: Una sola señal de estado

final class AdminSenalUnicaTests: XCTestCase {

    private func etiqueta(_ texto: String) -> AdminEtiquetaEvento {
        AdminEtiquetaEvento(texto: texto, tono: .exito, esDeRiesgo: false)
    }

    private func estado(_ texto: String) -> AdminEstadoRitmo {
        AdminEstadoRitmo(texto: texto, tono: .exito, icono: "checkmark", explicacion: "Va arriba del ritmo.")
    }

    func testElChipSeCallaSiLaTarjetaYaDiceLaMismaPalabra() {
        XCTAssertNil(AdminSenalUnica.etiqueta(etiqueta("Adelantado"), estadoDeRitmo: estado("Adelantado")))
        XCTAssertNil(AdminSenalUnica.etiqueta(etiqueta("adelantado"), estadoDeRitmo: estado("Adelantado")))
    }

    func testElChipSeQuedaSiDiceOtraCosa() {
        let borrador = etiqueta("Borrador")
        XCTAssertEqual(AdminSenalUnica.etiqueta(borrador, estadoDeRitmo: estado("Adelantado")), borrador)
        XCTAssertEqual(AdminSenalUnica.etiqueta(borrador, estadoDeRitmo: nil), borrador)
    }

    func testSinEtiquetaNoHayNada() {
        XCTAssertNil(AdminSenalUnica.etiqueta(nil, estadoDeRitmo: estado("Adelantado")))
        XCTAssertNil(AdminSenalUnica.etiqueta(nil, estadoDeRitmo: nil))
    }

    func testElSinReferenciaSeDiceUnaVezSiAlgunIndicadorNoTieneConQueComparar() {
        XCTAssertTrue(AdminSenalUnica.hayIndicadoresSinReferencia([.sube, .sinReferencia, .sinReferencia]))
        XCTAssertFalse(AdminSenalUnica.hayIndicadoresSinReferencia([.sube, .baja, .igual]))
        XCTAssertFalse(AdminSenalUnica.hayIndicadoresSinReferencia([]))
    }
}

// MARK: Pestañas del detalle del evento

final class AdminPestanasEventoTests: XCTestCase {

    func testLaPestanaElegidaSeQuedaMientrasExista() {
        let visibles: [AdminSeccionEvento] = [.resumen, .zonas, .dias, .dinero]
        XCTAssertEqual(AdminPestanasEvento.activa(elegida: .dias, visibles: visibles), .dias)
        XCTAssertEqual(AdminPestanasEvento.activa(elegida: .resumen, visibles: visibles), .resumen)
    }

    func testSiLaPestanaYaNoExisteSeVaALaPrimera() {
        // Se recargó el evento y se quedó sin zonas: no se queda una pestaña que ya no está.
        XCTAssertEqual(AdminPestanasEvento.activa(elegida: .zonas, visibles: [.resumen, .dinero]), .resumen)
        XCTAssertEqual(AdminPestanasEvento.activa(elegida: .dinero, visibles: []), .resumen)
    }

    func testElLugarDeLaPestanaActivaSirveParaMarcarlaYDesplazarHastaElla() {
        let visibles: [AdminSeccionEvento] = [.resumen, .zonas, .dinero]
        XCTAssertEqual(AdminPestanasEvento.indice(de: .zonas, en: visibles), 1)
        XCTAssertEqual(AdminPestanasEvento.indice(de: .dinero, en: visibles), 2)
        XCTAssertEqual(AdminPestanasEvento.indice(de: .dias, en: visibles), 0)
    }

    func testLasCuatroPestanasTienenTituloCompletoYUnicoParaQueNingunaSeCorteAR() {
        let titulos = AdminSeccionEvento.allCases.map { (s: AdminSeccionEvento) -> String in s.titulo }
        XCTAssertEqual(titulos, ["Resumen", "Zonas", "Días", "Dinero"])
        XCTAssertEqual(Set(titulos).count, titulos.count)
    }

    func testSinOrdenesYSinZonasSoloQuedaElResumen() {
        XCTAssertEqual(
            AdminSeccionesEvento.visibles(hayZonas: false, hayDias: false, sinOrdenes: true, conDinero: false),
            [.resumen])
    }
}

// MARK: Dinero por zona

final class AdminDineroPorZonaTests: XCTestCase {

    func testSeOrdenaDeMayorAMenorYSeCallanLasZonasEnCero() {
        let filas = AdminDineroPorZona.filas([
            zonaRonda5("Balcón", capacidad: 48, vendidos: 48, ingreso: 9_600),
            zonaRonda5("General", capacidad: 100, vendidos: 0, ingreso: 0),
            zonaRonda5("VIP", capacidad: 30, vendidos: 20, ingreso: 30_000),
        ])
        XCTAssertEqual(filas.map { (f: AdminFilaDineroZona) -> String in f.nombre }, ["VIP", "Balcón"])
    }

    func testLaParteDeCadaZonaSumaUno() {
        let filas = AdminDineroPorZona.filas([
            zonaRonda5("A", capacidad: 10, vendidos: 5, ingreso: 1_000),
            zonaRonda5("B", capacidad: 10, vendidos: 5, ingreso: 3_000),
        ])
        XCTAssertEqual(filas.count, 2)
        XCTAssertEqual(filas[0].fraccion, 0.75, accuracy: 0.0001)
        XCTAssertEqual(filas[1].fraccion, 0.25, accuracy: 0.0001)
        XCTAssertEqual(filas.reduce(0) { (suma: Double, f: AdminFilaDineroZona) -> Double in suma + f.fraccion }, 1, accuracy: 0.0001)
    }

    func testConElMismoImporteManda_ElNombreParaQueElOrdenNoBaile() {
        let filas = AdminDineroPorZona.filas([
            zonaRonda5("Zeta", capacidad: 10, vendidos: 5, ingreso: 500),
            zonaRonda5("Alfa", capacidad: 10, vendidos: 5, ingreso: 500),
        ])
        XCTAssertEqual(filas.map { (f: AdminFilaDineroZona) -> String in f.nombre }, ["Alfa", "Zeta"])
    }

    func testSinZonasOSinDineroNoHayFilas() {
        XCTAssertEqual(AdminDineroPorZona.filas([]), [])
        XCTAssertEqual(AdminDineroPorZona.filas([zonaRonda5("A", capacidad: 10, vendidos: 0)]), [])
    }
}

// MARK: Ventas por día en una gráfica

final class AdminVentasPorDiaTests: XCTestCase {

    private let dias: [PromotorDia] = [
        PromotorDia(dia: "2026-12-10", ordenes: 1, boletos: 3, ingreso: 300),
        PromotorDia(dia: "2026-12-11", ordenes: 0, boletos: 0, ingreso: 0),
        PromotorDia(dia: "2026-12-12", ordenes: 2, boletos: 4, ingreso: 400),
        PromotorDia(dia: "2026-12-13", ordenes: 3, boletos: 10, ingreso: 1000),
    ]

    func testUnDiaSinVentaNoEntraAlaGraficaYElUltimoVaMarcado() {
        let puntos = AdminVentasPorDia.puntos(dias)
        XCTAssertEqual(puntos.map { (p: AdminPuntoGrafica) -> Double in p.valor }, [300, 400, 1000])
        XCTAssertEqual(puntos.map { (p: AdminPuntoGrafica) -> Bool in p.esUltimo }, [false, false, true])
        XCTAssertEqual(puntos.map { (p: AdminPuntoGrafica) -> Int in p.id }, [0, 1, 2])
    }

    func testSeQuedanLosDiasMasRecientes() {
        let puntos = AdminVentasPorDia.puntos(dias, maximo: 2)
        XCTAssertEqual(puntos.map { (p: AdminPuntoGrafica) -> Double in p.valor }, [400, 1000])
    }

    func testConUnSoloDiaNoHayLineaQueDibujar() {
        XCTAssertFalse(AdminVentasPorDia.hayGrafica(AdminVentasPorDia.puntos([dias[0]])))
        XCTAssertTrue(AdminVentasPorDia.hayGrafica(AdminVentasPorDia.puntos(dias)))
        XCTAssertFalse(AdminVentasPorDia.hayGrafica([]))
    }
}

// MARK: Zona agotada

final class AdminZonaAgotadaTests: XCTestCase {

    func testLaZonaQueLlegaAl100PorCientoEstaAgotada() {
        XCTAssertTrue(AdminZonaAgotada.esAgotada(zonaRonda5("Balcón", capacidad: 48, vendidos: 48)))
        XCTAssertTrue(AdminZonaAgotada.esAgotada(zonaRonda5("Balcón", capacidad: 48, vendidos: 50)))
    }

    func testUnaZonaConLugaresNoSeMarcaAgotada() {
        XCTAssertFalse(AdminZonaAgotada.esAgotada(zonaRonda5("VIP", capacidad: 30, vendidos: 29)))
    }

    func testUnaZonaSinAforoNoSeMarcaAgotada() {
        XCTAssertFalse(AdminZonaAgotada.esAgotada(zonaRonda5("Cortesías", capacidad: 0, vendidos: 0)))
    }

    func testLaPalabraEsLaMismaQueElEventoAgotado() {
        let evento = AdminEtiquetaDeEvento.para(
            estado: "SCHEDULED", vendidos: 40, capacidad: 40, riesgo: nil, esperado: nil)
        XCTAssertEqual(evento?.texto, AdminZonaAgotada.etiqueta)
    }
}

// MARK: Primer evento elegido

final class AdminSeleccionInicialTests: XCTestCase {

    func testConDosPanelesSinNingunoElegidoSeEligeElPrimero() {
        XCTAssertEqual(
            AdminSeleccionInicial.idPorElegir(elegido: nil, visibles: ["a", "b"], dosPaneles: true), "a")
    }

    func testUnoQueSigueEnLaListaNoSeCambia() {
        XCTAssertNil(AdminSeleccionInicial.idPorElegir(elegido: "b", visibles: ["a", "b"], dosPaneles: true))
    }

    func testSiElElegidoYaNoEstaEnLaListaSeVaAlPrimero() {
        XCTAssertEqual(
            AdminSeleccionInicial.idPorElegir(elegido: "z", visibles: ["a", "b"], dosPaneles: true), "a")
    }

    func testConUnSoloPanelNoSeEligeNada() {
        XCTAssertNil(AdminSeleccionInicial.idPorElegir(elegido: nil, visibles: ["a", "b"], dosPaneles: false))
    }

    func testSinEventosNoHayNadaQueElegir() {
        XCTAssertNil(AdminSeleccionInicial.idPorElegir(elegido: nil, visibles: [], dosPaneles: true))
    }
}
