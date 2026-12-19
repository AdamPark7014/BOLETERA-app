import SwiftUI
import XCTest
@testable import BlackTicket

// Ronda 7 del PROMOTOR (capataz R6): las cifras del Perfil dicen de qué están hechas (PR5-01) y las tres pestañas comparten
// columna en iPad (PR3-02). Lógica pura: no dibuja nada.

final class PromR7CifrasDelPerfilTests: XCTestCase {

    private func evento(_ id: String, capacidad: Int, vendidos: Int) -> PromotorEvento {
        PromotorEvento(id: id, titulo: "Evento \(id)", capacidad: capacidad, vendidos: vendidos)
    }

    func testConVariosEventosDiceDeCuantosSeSuma() {
        let lista: [PromotorEvento] = [
            evento("a", capacidad: 100, vendidos: 20),
            evento("b", capacidad: 100, vendidos: 9),
            evento("c", capacidad: 200, vendidos: 0),
        ]
        let cifras: [CifraPerfil] = PromotorCifrasPerfil.cifrasDelTotal(lista)
        XCTAssertEqual(cifras.map { (c: CifraPerfil) -> String in c.etiqueta },
                       ["Eventos", "Boletos en tus 3 eventos", "Del aforo de todos tus eventos"])
        XCTAssertEqual(cifras.map { (c: CifraPerfil) -> String in c.valor }, ["3", "29", "7 %"])
    }

    /// Los VALORES no cambian: solo los rótulos (la prueba vieja de `cifras(_:)` sigue valiendo).
    func testLosValoresSonLosMismosQueLosDeLasCifrasDeSiempre() {
        let lista: [PromotorEvento] = [evento("a", capacidad: 100, vendidos: 30), evento("b", capacidad: 100, vendidos: 20)]
        XCTAssertEqual(
            PromotorCifrasPerfil.cifrasDelTotal(lista).map { (c: CifraPerfil) -> String in c.valor },
            PromotorCifrasPerfil.cifras(lista).map { (c: CifraPerfil) -> String in c.valor }
        )
    }

    func testConUnSoloEventoVaEnSingular() {
        let cifras: [CifraPerfil] = PromotorCifrasPerfil.cifrasDelTotal([evento("a", capacidad: 60, vendidos: 12)])
        XCTAssertEqual(cifras[1].etiqueta, "Boletos en tu evento")
        XCTAssertEqual(cifras[2].etiqueta, "Del aforo de tu evento")
        XCTAssertEqual(cifras[1].valor, "12")
        XCTAssertEqual(cifras[2].valor, "20 %")
    }

    func testSinEventosOSinListaLosRotulosSonLosGenerales() {
        for lista in [[PromotorEvento](), nil] as [[PromotorEvento]?] {
            let cifras: [CifraPerfil] = PromotorCifrasPerfil.cifrasDelTotal(lista)
            XCTAssertEqual(cifras.map { (c: CifraPerfil) -> String in c.etiqueta }, ["Eventos", "Boletos vendidos", "Del aforo vendido"])
        }
        XCTAssertEqual(PromotorCifrasPerfil.cifrasDelTotal(nil).map { (c: CifraPerfil) -> String in c.valor }, ["–", "–", "–"])
    }

    func testElRotuloNoCuentaEventosQueNoSon() {
        XCTAssertEqual(PromotorCifrasPerfil.rotuloDeBoletos(eventos: 12), "Boletos en tus 12 eventos")
        XCTAssertEqual(PromotorCifrasPerfil.rotuloDeBoletos(eventos: 0), "Boletos vendidos")
        XCTAssertEqual(PromotorCifrasPerfil.rotuloDelAforo(eventos: 2), "Del aforo de todos tus eventos")
    }
}

final class PromR7HoraDelEventoTests: XCTestCase {

    /// El selector del promotor decía «5:52 p.m.» y la puerta «5:52 p. m.» (PU3-07): ahora los dos escriben «p. m.».
    func testLaHoraDelEventoSeEscribeComoEnLaPuerta() {
        let ahora: Date = Date(timeIntervalSince1970: 1_797_000_000)
        let evento = PromotorEvento(id: "e1", titulo: "Concierto", estado: "SCHEDULED", empieza: "2026-12-30T23:52:00.000Z")
        let texto: String = PromotorSelectorTexto.cuando(evento, ahora: ahora)
        XCTAssertFalse(texto.contains("p.m."), texto)
        XCTAssertFalse(texto.contains("PM"), texto)
        XCTAssertTrue(texto.contains("p.\u{00A0}m."), texto)
    }
}

final class PromR7ColumnaDeLasTresPestanasTests: XCTestCase {

    func testVentasEntradasYPerfilUsanLaMismaColumnaEnIPad() {
        let ventas: CGFloat = PromotorMedidas.anchoMaximo
        let entradas: CGFloat = PromotorMedidas.columnaDeEntradas(telefonoApaisado: false)
        let perfil: CGFloat = MedidasEquipo.columnaDePerfil(dosColumnas: true, columnaUnica: PromotorMedidas.anchoMaximo)
        XCTAssertEqual(entradas, ventas)
        XCTAssertEqual(perfil, ventas)
    }

    /// Perfil en UNA columna del promotor (letra grande en iPad): también la misma x que Ventas y Entradas.
    func testElPerfilDelPromotorEnUnaColumnaTambienUsaLaColumnaComun() {
        XCTAssertEqual(
            MedidasEquipo.columnaDePerfil(dosColumnas: false, columnaUnica: PromotorMedidas.anchoMaximo),
            PromotorMedidas.anchoMaximo
        )
    }

    func testEntradasYVentasVanEnDosColumnasConElMismoAncho() {
        for ancho in [700, 820, 1180] as [CGFloat] {
            XCTAssertTrue(PromotorMedidas.usaDosColumnas(ancho: ancho), "ancho \(ancho)")
            XCTAssertTrue(PromotorMedidas.entradasEnDosColumnas(ancho: ancho, telefonoApaisado: false), "ancho \(ancho)")
        }
        for ancho in [320, 390, 430, 699] as [CGFloat] {
            XCTAssertFalse(PromotorMedidas.usaDosColumnas(ancho: ancho), "ancho \(ancho)")
            XCTAssertFalse(PromotorMedidas.entradasEnDosColumnas(ancho: ancho, telefonoApaisado: false), "ancho \(ancho)")
        }
    }
}
