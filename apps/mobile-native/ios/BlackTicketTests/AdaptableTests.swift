import SwiftUI
import XCTest
@testable import BlackTicket

/// Las reglas de diseño que se adaptan al ancho y a la letra grande (ronda 3 del capataz). Son funciones puras: se
/// prueban sin pantalla. Gemelas de las de `Adaptable.kt` de Android.
final class AdaptableTests: XCTestCase {

    // MARK: Clases de ancho

    func testLosCortesSonLosDeMaterial() {
        XCTAssertEqual(Adaptable.claseAncho(320), .compacta)
        XCTAssertEqual(Adaptable.claseAncho(390), .compacta)
        XCTAssertEqual(Adaptable.claseAncho(430), .compacta)
        XCTAssertEqual(Adaptable.claseAncho(599.5), .compacta)
        XCTAssertEqual(Adaptable.claseAncho(600), .media)
        XCTAssertEqual(Adaptable.claseAncho(820), .media)
        XCTAssertEqual(Adaptable.claseAncho(839), .media)
        XCTAssertEqual(Adaptable.claseAncho(840), .expandida)
        XCTAssertEqual(Adaptable.claseAncho(1180), .expandida)
    }

    func testLasColumnasCrecenConElAnchoDelPanel() {
        XCTAssertEqual(Adaptable.columnasLista(390), 1)
        XCTAssertEqual(Adaptable.columnasLista(599), 1)
        XCTAssertEqual(Adaptable.columnasLista(600), 2)
        XCTAssertEqual(Adaptable.columnasLista(820), 2)
        XCTAssertEqual(Adaptable.columnasLista(899), 2)
        XCTAssertEqual(Adaptable.columnasLista(900), 3)
        XCTAssertEqual(Adaptable.columnasLista(1180), 3)
    }

    func testElRielSoloSaleDesdeSeiscientosPuntos() {
        XCTAssertFalse(Adaptable.usaRiel(ancho: 390), "iPhone vertical: barra abajo")
        XCTAssertFalse(Adaptable.usaRiel(ancho: 430))
        XCTAssertTrue(Adaptable.usaRiel(ancho: 844), "iPhone acostado: riel")
        XCTAssertTrue(Adaptable.usaRiel(ancho: 820), "iPad vertical: riel")
        XCTAssertFalse(Adaptable.usaRiel(ancho: 507), "Slide Over de iPad: barra")
    }

    func testDosPanelesSoloApaisadoYConAnchoDeSobra() {
        XCTAssertTrue(Adaptable.dosPaneles(ancho: 844, alto: 390), "iPhone acostado")
        XCTAssertTrue(Adaptable.dosPaneles(ancho: 1180, alto: 820), "iPad acostado")
        XCTAssertFalse(Adaptable.dosPaneles(ancho: 390, alto: 844), "iPhone vertical")
        XCTAssertFalse(Adaptable.dosPaneles(ancho: 820, alto: 1180), "iPad vertical: una columna centrada")
        XCTAssertFalse(Adaptable.dosPaneles(ancho: 540, alto: 320), "apaisado pero muy angosto")
        XCTAssertTrue(Adaptable.dosPaneles(ancho: 560, alto: 320))
    }

    func testUnaVentanaAngostaDeIpadSeComportaComoTelefono() {
        XCTAssertTrue(Adaptable.esVentanaAngosta(ancho: 400, claseRegular: false))
        XCTAssertFalse(Adaptable.esVentanaAngosta(ancho: 400, claseRegular: true))
        XCTAssertFalse(Adaptable.esVentanaAngosta(ancho: 820, claseRegular: false))
    }

    func testElAnchoUtilNuncaPasaDelTopeNiDeCero() {
        XCTAssertEqual(Adaptable.anchoUtil(390, maximo: 640), 390)
        XCTAssertEqual(Adaptable.anchoUtil(1180, maximo: 640), 640)
        XCTAssertEqual(Adaptable.anchoUtil(-5, maximo: 640), 0)
    }

    func testLasMedidasUsanLasMismasReglas() {
        let telefono = MedidasBT(ancho: 390, alto: 844)
        XCTAssertEqual(telefono.clase, .compacta)
        XCTAssertEqual(telefono.columnas, 1)
        XCTAssertFalse(telefono.usaRiel)
        XCTAssertFalse(telefono.dosPaneles)
        XCTAssertTrue(telefono.esVentanaAngosta)

        let acostado = MedidasBT(ancho: 844, alto: 390)
        XCTAssertEqual(acostado.clase, .expandida)
        XCTAssertEqual(acostado.columnas, 2)
        XCTAssertTrue(acostado.usaRiel)
        XCTAssertTrue(acostado.dosPaneles)
        XCTAssertFalse(acostado.esVentanaAngosta)

        let ipad = MedidasBT(ancho: 1180, alto: 820, claseRegular: true)
        XCTAssertEqual(ipad.columnas, 3)
        XCTAssertFalse(ipad.esVentanaAngosta)
    }

    func testLosTopesDeAnchoVanDeMasAMenos() {
        XCTAssertGreaterThan(Adaptable.anchoContenido, Adaptable.anchoPanel)
        XCTAssertGreaterThan(Adaptable.anchoPanel, Adaptable.anchoForma)
        XCTAssertGreaterThan(Adaptable.anchoForma, Adaptable.anchoFormaPanel)
        XCTAssertGreaterThanOrEqual(Adaptable.anchoFormaPanel, 360, "la forma al lado de la marca no se encoge más que un teléfono")
    }

    // MARK: Letra grande

    func testLaEscalaDeLetraCreceConElTamano() {
        XCTAssertEqual(Adaptable.escalaDeLetra(.large), 1.0)
        let ordenados: [DynamicTypeSize] = [
            .xSmall, .small, .medium, .large, .xLarge, .xxLarge, .xxxLarge,
            .accessibility1, .accessibility2, .accessibility3, .accessibility4, .accessibility5,
        ]
        let escalas = ordenados.map { Adaptable.escalaDeLetra($0) }
        XCTAssertEqual(escalas, escalas.sorted(), "una letra más grande nunca da una escala menor")
        XCTAssertEqual(Set(escalas).count, escalas.count)
    }

    func testLetraGrandeEmpiezaDondeEmpiezaLaAccesibilidad() {
        XCTAssertFalse(Adaptable.esLetraGrande(.large))
        XCTAssertFalse(Adaptable.esLetraGrande(.xxLarge))
        XCTAssertTrue(Adaptable.esLetraGrande(.xxxLarge))
        XCTAssertTrue(Adaptable.esLetraGrande(.accessibility1))
    }

    func testLasAccionesDeMiBoletoSePartenConLaLetra() {
        XCTAssertEqual(Adaptable.renglonesDeAcciones(.large), 1)
        XCTAssertEqual(Adaptable.renglonesDeAcciones(.xLarge), 1)
        XCTAssertEqual(Adaptable.renglonesDeAcciones(.xxLarge), 2)
        XCTAssertEqual(Adaptable.renglonesDeAcciones(.xxxLarge), 2)
        XCTAssertEqual(Adaptable.renglonesDeAcciones(.accessibility1), 3)
        XCTAssertEqual(Adaptable.renglonesDeAcciones(.accessibility5), 3)
        XCTAssertFalse(Adaptable.accionesEnPagina(.large))
        XCTAssertFalse(Adaptable.accionesEnPagina(.xLarge))
        XCTAssertTrue(Adaptable.accionesEnPagina(.xxLarge))
        XCTAssertTrue(Adaptable.accionesEnPagina(.accessibility3))
    }

    func testLasTarjetasYElHeroeCrecenConLaLetraPeroConTope() {
        XCTAssertEqual(Adaptable.anchoTarjeta(.large, anchoPantalla: 390), 160)
        XCTAssertEqual(Adaptable.anchoTarjeta(.large, anchoPantalla: 820), 200)
        XCTAssertGreaterThan(Adaptable.anchoTarjeta(.xxxLarge, anchoPantalla: 390), 160)
        XCTAssertEqual(Adaptable.anchoTarjeta(.accessibility5, anchoPantalla: 390), 160 * 1.6, accuracy: 0.001, "tope de 1.6")
        XCTAssertEqual(Adaptable.anchoTarjeta(.xSmall, anchoPantalla: 390), 160, "la letra chica no encoge la tarjeta")

        XCTAssertEqual(Adaptable.altoHeroe(.large), 330)
        XCTAssertGreaterThan(Adaptable.altoHeroe(.accessibility1), 330)
        XCTAssertEqual(Adaptable.altoHeroe(.accessibility5), 330 + 220, "tope: no pasa de 2x la letra")
        XCTAssertEqual(Adaptable.altoHeroe(.xSmall), 330)
    }

    func testLaPaginaDelHeroeDejaVerLaSiguienteSoloEnPantallaAncha() {
        let margen = Adaptable.margen
        XCTAssertEqual(Adaptable.anchoPaginaHeroe(anchoPanel: 390), 390 - 2 * margen, "en teléfono, toda la fila")
        XCTAssertEqual(Adaptable.anchoPaginaHeroe(anchoPanel: 820), min(560, 820 - 2 * margen - 48))
        XCTAssertLessThanOrEqual(Adaptable.anchoPaginaHeroe(anchoPanel: 1180), 560)
        XCTAssertLessThan(Adaptable.anchoPaginaHeroe(anchoPanel: 700), 700 - 2 * margen, "queda un asomo de la siguiente")
    }

    // MARK: Filas en columnas

    func testPartirEnFilasDeAnchoFijo() {
        XCTAssertEqual(Adaptable.partirEnFilas([1, 2, 3, 4, 5], columnas: 2), [[1, 2], [3, 4], [5]])
        XCTAssertEqual(Adaptable.partirEnFilas([1, 2, 3], columnas: 3), [[1, 2, 3]])
        XCTAssertEqual(Adaptable.partirEnFilas([1, 2, 3], columnas: 1), [[1], [2], [3]])
        XCTAssertEqual(Adaptable.partirEnFilas([Int](), columnas: 2), [])
    }

    func testCeroColumnasSeTrataComoUna() {
        XCTAssertEqual(Adaptable.partirEnFilas(["a", "b"], columnas: 0), [["a"], ["b"]])
        XCTAssertEqual(Adaptable.partirEnFilas(["a", "b"], columnas: -3), [["a"], ["b"]])
    }
}
