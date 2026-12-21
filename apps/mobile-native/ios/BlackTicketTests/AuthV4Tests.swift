import XCTest

@testable import BlackTicket

/// Las medidas y reglas puras de Entrar, Crear cuenta y el código en el sistema v4 (láminas 24 a 26).
final class AuthV4Tests: XCTestCase {

    func testElHeroeMideUn38PorCientoDeLaVentanaEntre230Y380() {
        XCTAssertEqual(AuthHeroeMedidas.alto(ventana: 844), 321)
        XCTAssertEqual(AuthHeroeMedidas.alto(ventana: 667), 253)
        XCTAssertEqual(AuthHeroeMedidas.alto(ventana: 400), AuthHeroeMedidas.altoMinimo)
        XCTAssertEqual(AuthHeroeMedidas.alto(ventana: 1400), AuthHeroeMedidas.altoMaximo)
    }

    func testLaHojaSeEncimaSobreElHeroeLoQueMideSuEsquina() {
        XCTAssertEqual(AuthHeroeMedidas.solape, V4Radio.xl)
        // La hoja siempre deja ver parte del héroe: ni en la ventana más baja (230 pt) el solape se lo come.
        XCTAssertLessThan(AuthHeroeMedidas.solape, AuthHeroeMedidas.altoMinimo / 4)
    }

    func testLosCartelesSeRepartenEncimadosYSinCartelesNoHayAncho() {
        XCTAssertEqual(AuthHeroeMedidas.anchoDeCartel(ancho: 390, cuantos: 4), 109)
        XCTAssertEqual(AuthHeroeMedidas.anchoDeCartel(ancho: 390, cuantos: 2), 218)
        XCTAssertEqual(AuthHeroeMedidas.anchoDeCartel(ancho: 390, cuantos: 0), 0)
        // Cuatro carteles son el tope: hay un giro para cada uno.
        XCTAssertGreaterThanOrEqual(AuthHeroeMedidas.giros.count, AuthHeroeMedidas.maximoCarteles)
    }

    func testLosSeisCuadrosDelCodigoMuestranLoEscritoYElSiguienteEsperaElDigito() {
        XCTAssertEqual(CajasDeCodigoLogica.digitos(""), ["", "", "", "", "", ""])
        XCTAssertEqual(CajasDeCodigoLogica.digitos("12"), ["1", "2", "", "", "", ""])
        XCTAssertEqual(CajasDeCodigoLogica.digitos("123456"), ["1", "2", "3", "4", "5", "6"])
        XCTAssertEqual(CajasDeCodigoLogica.activa(""), 0)
        XCTAssertEqual(CajasDeCodigoLogica.activa("12"), 2)
        XCTAssertNil(CajasDeCodigoLogica.activa("123456"))
    }

    func testUnCodigoMasLargoNoSaleDeLosSeisCuadros() {
        // El campo limpia a seis dígitos (`ReglasCodigo.soloDigitos`); aun así los cuadros nunca pasan de seis.
        XCTAssertEqual(CajasDeCodigoLogica.digitos("1234567").count, CajasDeCodigoLogica.cantidad)
        XCTAssertEqual(CajasDeCodigoLogica.cantidad, ReglasCodigo.longitud)
    }
}
