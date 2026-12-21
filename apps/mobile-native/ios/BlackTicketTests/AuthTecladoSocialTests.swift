import XCTest
@testable import BlackTicket

/// Entrar con el teclado abierto en un iPhone de pie: Apple y Google se apartan para que «¿Olvidaste tu contraseña?» y los
/// dos campos quepan sobre el teclado y nada quede tapado por el botón fijo (Adam, 20-12-2026). Lógica pura: no dibuja nada.
final class AuthTecladoSocialTests: XCTestCase {

    func testEnUnTelefonoDePieElTecladoAbiertoApartaAppleYGoogle() {
        XCTAssertFalse(AuthDisposicion.mostrarSocial(forma: .telefono, lateral: false, tecladoVisible: true))
    }

    func testEnUnTelefonoDePieSinTecladoApareceElBloqueEnElFormulario() {
        XCTAssertTrue(AuthDisposicion.mostrarSocial(forma: .telefono, lateral: false, tecladoVisible: false))
        // Y nunca en la columna de la marca: esa es solo del teléfono acostado.
        XCTAssertFalse(AuthDisposicion.mostrarSocial(forma: .telefono, lateral: true, tecladoVisible: false))
    }

    func testAcostadoApareceEnLaColumnaDeLaMarcaConOSinTeclado() {
        // La columna de la marca tiene su propio lugar: el teclado no la quita.
        XCTAssertTrue(AuthDisposicion.mostrarSocial(forma: .telefonoAcostado, lateral: true, tecladoVisible: false))
        XCTAssertTrue(AuthDisposicion.mostrarSocial(forma: .telefonoAcostado, lateral: true, tecladoVisible: true))
        XCTAssertFalse(AuthDisposicion.mostrarSocial(forma: .telefonoAcostado, lateral: false, tecladoVisible: false))
    }

    func testEnIPadElTecladoNoQuitaNada() {
        for forma in [FormaAuth.tabletaVertical, .tabletaHorizontal] {
            XCTAssertTrue(AuthDisposicion.mostrarSocial(forma: forma, lateral: false, tecladoVisible: true))
            XCTAssertTrue(AuthDisposicion.mostrarSocial(forma: forma, lateral: false, tecladoVisible: false))
        }
    }

    func testElBloqueSigueLaMismaRegulaQueElEnlaceDeAltaYLaCabeceraConTeclado() {
        // Con el teclado abierto en un teléfono de pie, las tres cosas ceden su sitio al formulario.
        XCTAssertEqual(AuthDisposicion.cabecera(forma: .telefono, letraGrande: false, tecladoVisible: true), .minima)
        XCTAssertFalse(AuthDisposicion.mostrarEnlaceAlta(forma: .telefono, tecladoVisible: true))
        XCTAssertFalse(AuthDisposicion.mostrarSocial(forma: .telefono, lateral: false, tecladoVisible: true))
    }
}
