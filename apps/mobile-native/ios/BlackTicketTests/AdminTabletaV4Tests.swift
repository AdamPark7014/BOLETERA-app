import XCTest

@testable import BlackTicket

/// El reparto del admin en iPad con el diseño v4 (`AdminTabletaV4`): cuándo hay riel, qué ancho le queda al contenido y cuándo cada
/// pestaña va en una columna, en una columna ancha o en dos paneles.
final class AdminTabletaV4Tests: XCTestCase {

    func testElRielV4OcupaLoMismoQueElDelComprador() {
        XCTAssertEqual(AdminTabletaV4.ocupadoPorElRiel(alto: 1180), 120)
        XCTAssertEqual(AdminTabletaV4.ocupadoPorElRiel(alto: 820), 120)
        XCTAssertEqual(AdminTabletaV4.ocupadoPorElRiel(alto: 390), 104)
    }

    func testSinRielNoSeResta() {
        XCTAssertEqual(AdminTabletaV4.anchoUtil(ventana: 390, alto: 844), 390)
        XCTAssertEqual(AdminTabletaV4.anchoUtil(ventana: 599, alto: 900), 599)
        XCTAssertEqual(AdminTabletaV4.anchoUtil(ventana: 820, alto: 1180), 700)
        XCTAssertEqual(AdminTabletaV4.anchoUtil(ventana: 1180, alto: 820), 1060)
        XCTAssertEqual(AdminTabletaV4.anchoUtil(ventana: 844, alto: 390), 740)
    }

    func testTelefonoEnVerticalEsUnaColumna() {
        XCTAssertEqual(AdminTabletaV4.modo(anchoUtil: 390, alto: 844), .telefono)
        XCTAssertEqual(AdminTabletaV4.modo(anchoUtil: 430, alto: 932), .telefono)
    }

    func testTelefonoAcostadoNoReparteEnDosAunqueHayaAncho() {
        let util: CGFloat = AdminTabletaV4.anchoUtil(ventana: 844, alto: 390)
        XCTAssertEqual(AdminTabletaV4.modo(anchoUtil: util, alto: 390), .telefono)
        let util2: CGFloat = AdminTabletaV4.anchoUtil(ventana: 932, alto: 430)
        XCTAssertEqual(AdminTabletaV4.modo(anchoUtil: util2, alto: 430), .telefono)
        XCTAssertFalse(AdminTabletaV4.usaDosPaneles(anchoUtil: util2, alto: 430))
    }

    func testIPadDePieEsVertical() {
        let util: CGFloat = AdminTabletaV4.anchoUtil(ventana: 820, alto: 1180)
        XCTAssertEqual(AdminTabletaV4.modo(anchoUtil: util, alto: 1180), .vertical)
        let mini: CGFloat = AdminTabletaV4.anchoUtil(ventana: 744, alto: 1133)
        XCTAssertEqual(AdminTabletaV4.modo(anchoUtil: mini, alto: 1133), .vertical)
        XCTAssertFalse(AdminTabletaV4.usaDosPaneles(anchoUtil: util, alto: 1180))
    }

    func testIPadAcostadoEsHorizontalConDosPaneles() {
        let util: CGFloat = AdminTabletaV4.anchoUtil(ventana: 1180, alto: 820)
        XCTAssertEqual(AdminTabletaV4.modo(anchoUtil: util, alto: 820), .horizontal)
        XCTAssertTrue(AdminTabletaV4.usaDosPaneles(anchoUtil: util, alto: 820))
        let mini: CGFloat = AdminTabletaV4.anchoUtil(ventana: 1133, alto: 744)
        XCTAssertEqual(AdminTabletaV4.modo(anchoUtil: mini, alto: 744), .horizontal)
    }

    func testUnIPadAcostadoPeroEnVentanaAngostaNoReparteEnDos() {
        // Split View a la mitad: ~507 pt de ventana, sin riel.
        let util: CGFloat = AdminTabletaV4.anchoUtil(ventana: 507, alto: 820)
        XCTAssertEqual(AdminTabletaV4.modo(anchoUtil: util, alto: 820), .telefono)
        // Dos tercios: 678 pt de ventana con riel, 558 pt útiles.
        let dosTercios: CGFloat = AdminTabletaV4.anchoUtil(ventana: 678, alto: 820)
        XCTAssertEqual(AdminTabletaV4.modo(anchoUtil: dosTercios, alto: 820), .telefono)
    }

    func testLaListaCedeAnchoPeroNuncaBajaDeSuMinimo() {
        XCTAssertEqual(AdminTabletaV4.anchoLista(anchoUtil: 1060), 400)
        XCTAssertEqual(AdminTabletaV4.anchoLista(anchoUtil: 900), 400)
        XCTAssertEqual(AdminTabletaV4.anchoLista(anchoUtil: 880), 399)
        XCTAssertEqual(AdminTabletaV4.anchoLista(anchoUtil: 700), 340)
    }

    func testElDetalleConservaSuMinimoEnLosDosPaneles() {
        for util: CGFloat in [880, 900, 1000, 1060, 1200] {
            let lista: CGFloat = AdminTabletaV4.anchoLista(anchoUtil: util)
            XCTAssertGreaterThanOrEqual(util - lista - 1, AdminTabletaV4.anchoDetalleMinimo - 1, "util \(util)")
        }
    }

    func testBloquesDeDosEnDosSoloEnTableta() {
        XCTAssertFalse(AdminTabletaV4.bloquesEnDos(.telefono))
        XCTAssertTrue(AdminTabletaV4.bloquesEnDos(.vertical))
        XCTAssertTrue(AdminTabletaV4.bloquesEnDos(.horizontal))
    }

    func testColumnaDerechaDeHoy() {
        XCTAssertEqual(AdminTabletaV4.anchoColumnaDerechaHoy(anchoUtil: 1060), 353.3333333333333, accuracy: 0.01)
        XCTAssertEqual(AdminTabletaV4.anchoColumnaDerechaHoy(anchoUtil: 1400), 372)
        XCTAssertEqual(AdminTabletaV4.anchoColumnaDerechaHoy(anchoUtil: 880), 320)
    }

    /// Con el iPhone acostado, las cinco secciones del admin caben sin el logo: «Más» quedaba fuera de la vista.
    func testElRielAcostadoMuestraTodasLasSecciones() {
        let alto: CGFloat = 402 - 21 - V4RielMedidas.margenSuperior(acostado: true) - V4RielMedidas.margenInferior(acostado: true)
        XCTAssertTrue(V4RielMedidas.compacto(acostado: true, alto: alto, secciones: 5))
        XCTAssertFalse(V4RielMedidas.compacto(acostado: true, alto: alto, secciones: 4))
        XCTAssertFalse(V4RielMedidas.compacto(acostado: false, alto: 700, secciones: 5))
        let sinLogo: CGFloat = V4Espacio.s2 * 2 + 5 * V4RielMedidas.alturaDeItem(acostado: true) + 5 * V4Espacio.s1
        XCTAssertLessThanOrEqual(sinLogo, alto)
    }

    func testTopesDeColumna() {
        XCTAssertEqual(AdminTabletaV4.anchoDeColumna(modo: .telefono), 720)
        XCTAssertGreaterThan(AdminTabletaV4.anchoDeColumna(modo: .vertical), 700)
        XCTAssertGreaterThan(AdminTabletaV4.anchoDeColumna(modo: .horizontal), 1060)
    }
}
