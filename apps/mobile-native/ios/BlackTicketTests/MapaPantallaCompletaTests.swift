import SwiftUI
import XCTest
@testable import BlackTicket

/// La hoja de tres alturas del mapa en pantalla completa: a qué altura se pone con cada cosa que pasa.
final class AlturaDeHojaDelMapaTests: XCTestCase {

    func testLasTresAlturasSonLasDelSistemaDeDiseno() {
        XCTAssertEqual(AlturaDeHojaDelMapa.reposo, .height(BtHojaAltura.reposo))
        XCTAssertEqual(AlturaDeHojaDelMapa.media, .height(BtHojaAltura.media))
        XCTAssertEqual(AlturaDeHojaDelMapa.alta, .fraction(BtHojaAltura.altaFraccion))
        // La hoja solo puede quedarse en una de ellas: las tres tienen que estar entre las que ofrece.
        XCTAssertTrue(BtHojaAltura.detentes.contains(AlturaDeHojaDelMapa.reposo))
        XCTAssertTrue(BtHojaAltura.detentes.contains(AlturaDeHojaDelMapa.media))
        XCTAssertTrue(BtHojaAltura.detentes.contains(AlturaDeHojaDelMapa.alta))
        XCTAssertEqual(BtHojaAltura.detentes.count, 3)
    }

    func testTocarUnaZonaEnElMapaSubeALaMediaAlturaPeroNoBajaLaHojaAlta() {
        XCTAssertEqual(AlturaDeHojaDelMapa.alTocarZona(actual: AlturaDeHojaDelMapa.reposo), AlturaDeHojaDelMapa.media)
        XCTAssertEqual(AlturaDeHojaDelMapa.alTocarZona(actual: AlturaDeHojaDelMapa.media), AlturaDeHojaDelMapa.media)
        XCTAssertEqual(AlturaDeHojaDelMapa.alTocarZona(actual: AlturaDeHojaDelMapa.alta), AlturaDeHojaDelMapa.alta)
    }

    func testElegirAsientosBajaLaHojaParaVerElMapa() {
        XCTAssertEqual(AlturaDeHojaDelMapa.alElegirAsientos(), AlturaDeHojaDelMapa.reposo)
    }

    func testElegirUnaZonaDeLaListaDejaVerLaZonaYElPlano() {
        XCTAssertEqual(AlturaDeHojaDelMapa.alElegirZonaDeLaLista(), AlturaDeHojaDelMapa.media)
    }

    func testElegirBoletosDeLaBarraSubeALaLista() {
        XCTAssertEqual(AlturaDeHojaDelMapa.alElegirBoletos(), AlturaDeHojaDelMapa.alta)
    }

    func testLaHojaEnReposoDejaSoloElAsaYLaBarraDeCompra() {
        // El plano termina arriba de la hoja en reposo: asa (36) y barra de compra (96) = 132 pt.
        XCTAssertEqual(BtHojaAltura.reposo, 132)
        XCTAssertLessThan(BtHojaAltura.reposo, BtHojaAltura.media)
        XCTAssertLessThan(BtHojaAltura.media, 800 * BtHojaAltura.altaFraccion)
    }
}
