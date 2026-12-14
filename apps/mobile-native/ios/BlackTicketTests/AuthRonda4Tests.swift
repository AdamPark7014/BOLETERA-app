import SwiftUI
import XCTest
@testable import BlackTicket

/// Las reglas de acomodo de Entrar y Crear cuenta (ronda 3 del capataz, AUTH-01 a AUTH-10). Son funciones puras: se
/// prueban sin pantalla.
final class AuthRonda4Tests: XCTestCase {

    // MARK: Forma según la ventana

    func testUnIphoneDePieEsUnaColumna() {
        XCTAssertEqual(AuthDisposicion.forma(ancho: 390, alto: 844), .telefono)
        XCTAssertEqual(AuthDisposicion.forma(ancho: 430, alto: 932), .telefono)
        XCTAssertEqual(AuthDisposicion.forma(ancho: 320, alto: 568), .telefono)
    }

    func testUnIphoneAcostadoReparteMarcaYFormulario() {
        XCTAssertEqual(AuthDisposicion.forma(ancho: 844, alto: 390), .telefonoAcostado)
        XCTAssertEqual(AuthDisposicion.forma(ancho: 932, alto: 430), .telefonoAcostado)
    }

    func testUnIpadUsaUnaColumnaDeAnchoFijo() {
        XCTAssertEqual(AuthDisposicion.forma(ancho: 820, alto: 1180), .tabletaVertical)
        XCTAssertEqual(AuthDisposicion.forma(ancho: 1180, alto: 820), .tabletaHorizontal)
        XCTAssertEqual(AuthDisposicion.forma(ancho: 1210, alto: 834), .tabletaHorizontal)
    }

    func testUnaVentanaAngostaDeIpadSeComportaComoTelefono() {
        // Un tercio de pantalla o Slide Over.
        XCTAssertEqual(AuthDisposicion.forma(ancho: 375, alto: 1024), .telefono)
        XCTAssertEqual(AuthDisposicion.forma(ancho: 507, alto: 820), .telefono)
    }

    func testLaColumnaDeIpadMideEntre420Y480() {
        XCTAssertGreaterThanOrEqual(AuthDisposicion.anchoColumna, 420)
        XCTAssertLessThanOrEqual(AuthDisposicion.anchoColumna, 480)
    }

    func testElCampoEnfocadoSePegaArribaSoloEnUnTelefonoAcostado() {
        // Acostado, el teclado y el botón anclado dejan ~130 pt: el campo (con su etiqueta y su error) va arriba.
        XCTAssertEqual(AuthDisposicion.ancla(forma: .telefonoAcostado), .top)
        XCTAssertEqual(AuthDisposicion.ancla(forma: .telefono), .center)
        XCTAssertEqual(AuthDisposicion.ancla(forma: .tabletaVertical), .center)
        XCTAssertEqual(AuthDisposicion.ancla(forma: .tabletaHorizontal), .center)
    }

    // MARK: Cabecera

    func testConElTecladoAbiertoEnUnTelefonoLaCabeceraEsSoloElLogo() {
        XCTAssertEqual(AuthDisposicion.cabecera(forma: .telefono, letraGrande: false, tecladoVisible: true), .minima)
        XCTAssertEqual(AuthDisposicion.cabecera(forma: .telefono, letraGrande: true, tecladoVisible: true), .minima)
        XCTAssertEqual(AuthDisposicion.cabecera(forma: .telefonoAcostado, letraGrande: false, tecladoVisible: true), .minima)
    }

    func testConLetraGrandeLaCabeceraSeReduce() {
        XCTAssertEqual(AuthDisposicion.cabecera(forma: .telefono, letraGrande: true, tecladoVisible: false), .reducida)
        XCTAssertEqual(AuthDisposicion.cabecera(forma: .tabletaVertical, letraGrande: true, tecladoVisible: false), .reducida)
    }

    func testAcostadoLaCabeceraEsReducidaYEnTelefonoDePieCompleta() {
        XCTAssertEqual(AuthDisposicion.cabecera(forma: .telefonoAcostado, letraGrande: false, tecladoVisible: false), .reducida)
        XCTAssertEqual(AuthDisposicion.cabecera(forma: .telefono, letraGrande: false, tecladoVisible: false), .completa)
    }

    func testEnIpadElTecladoNoAchicaLaCabecera() {
        XCTAssertEqual(AuthDisposicion.cabecera(forma: .tabletaVertical, letraGrande: false, tecladoVisible: true), .completa)
        XCTAssertEqual(AuthDisposicion.cabecera(forma: .tabletaHorizontal, letraGrande: false, tecladoVisible: true), .completa)
    }

    func testElLogoSeAchicaConLaCabecera() {
        XCTAssertGreaterThan(AuthDisposicion.ladoLogo(.completa), AuthDisposicion.ladoLogo(.reducida))
        XCTAssertGreaterThan(AuthDisposicion.ladoLogo(.reducida), AuthDisposicion.ladoLogo(.minima))
    }

    // MARK: Botón y enlace de alta

    func testElBotonVaAncladoEnTelefonoYPegadoAlFormularioEnIpad() {
        XCTAssertTrue(AuthDisposicion.accionesAncladas(forma: .telefono))
        XCTAssertTrue(AuthDisposicion.accionesAncladas(forma: .telefonoAcostado))
        XCTAssertFalse(AuthDisposicion.accionesAncladas(forma: .tabletaVertical))
        XCTAssertFalse(AuthDisposicion.accionesAncladas(forma: .tabletaHorizontal))
    }

    func testElEnlaceDeAltaSeApartaConElTecladoSoloEnTelefono() {
        XCTAssertTrue(AuthDisposicion.mostrarEnlaceAlta(forma: .telefono, tecladoVisible: false))
        XCTAssertFalse(AuthDisposicion.mostrarEnlaceAlta(forma: .telefono, tecladoVisible: true))
        XCTAssertFalse(AuthDisposicion.mostrarEnlaceAlta(forma: .telefonoAcostado, tecladoVisible: true))
        XCTAssertTrue(AuthDisposicion.mostrarEnlaceAlta(forma: .tabletaVertical, tecladoVisible: true))
        XCTAssertTrue(AuthDisposicion.mostrarEnlaceAlta(forma: .tabletaHorizontal, tecladoVisible: false))
    }

    // MARK: Borde del campo

    func testElFocoDoradoGanaAlRojoDelError() {
        XCTAssertEqual(AuthDisposicion.borde(enfocado: true, hayError: true), .foco)
        XCTAssertEqual(AuthDisposicion.borde(enfocado: true, hayError: false), .foco)
        XCTAssertEqual(AuthDisposicion.borde(enfocado: false, hayError: true), .error)
        XCTAssertEqual(AuthDisposicion.borde(enfocado: false, hayError: false), .reposo)
    }

    func testElBordeEnReposoEsFinoYConFocoOErrorEsDoble() {
        XCTAssertEqual(AuthDisposicion.grosor(.reposo), 1)
        XCTAssertEqual(AuthDisposicion.grosor(.foco), 2)
        XCTAssertEqual(AuthDisposicion.grosor(.error), 2)
    }

    // MARK: Marcador (AUTH-06)

    func testElMarcadorDeLosCamposLlegaA45SobreSuFondo() {
        let fondo: UInt32 = Pieles.comprador.hex.superficie
        let marcador: UInt32 = AuthDisposicion.marcadorLegible(sobre: fondo)
        XCTAssertGreaterThanOrEqual(contrasteWcag(marcador, fondo), 4.5)
    }

    func testElMarcadorNoCompiteConElTextoEscrito() {
        let fondo: UInt32 = Pieles.comprador.hex.superficie
        let marcador: UInt32 = AuthDisposicion.marcadorLegible(sobre: fondo)
        XCTAssertLessThan(contrasteWcag(marcador, fondo), contrasteWcag(Pieles.comprador.hex.tinta, fondo))
    }

    // MARK: Olvidé mi contraseña (AUTH-05)

    func testSinCorreoValidoOlvideNoTieneAdondeMandarLasInstrucciones() {
        XCTAssertFalse(ValidadorRegistro.correoValido(""))
        XCTAssertFalse(ValidadorRegistro.correoValido("persona@"))
        XCTAssertTrue(ValidadorRegistro.correoValido("persona@ci.example.com"))
    }
}
