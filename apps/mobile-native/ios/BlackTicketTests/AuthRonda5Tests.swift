import XCTest
@testable import BlackTicket

/// Entrar y Crear cuenta, ronda 4 del capataz (AUTH-R3-01 a -07): el pie fijo ya no tapa contenido. De pie, el pie lleva
/// solo el botón y el enlace de alta va en línea; acostado no hay pie fijo (todo en línea) y Apple y Google pasan a la
/// columna de la marca.
final class AuthRonda5Tests: XCTestCase {

    private let formas: [FormaAuth] = [.telefono, .telefonoAcostado, .tabletaVertical, .tabletaHorizontal]

    // MARK: Pie fijo

    /// Ronda 7 (AUTH-R5-01): el teléfono acostado también lleva el botón en un pie fijo (al pie de la columna del formulario),
    /// porque en línea quedaba bajo el teclado. Las tabletas siguen sin pie.
    func testSoloLosTelefonosTienenPieFijoYLlevaSoloElBoton() {
        XCTAssertEqual(AuthDisposicion.accionesEnPie(forma: .telefono), ParteAcciones.boton)
        XCTAssertEqual(AuthDisposicion.accionesEnPie(forma: .telefonoAcostado), ParteAcciones.boton)
        XCTAssertNil(AuthDisposicion.accionesEnPie(forma: .tabletaVertical))
        XCTAssertNil(AuthDisposicion.accionesEnPie(forma: .tabletaHorizontal))
    }

    func testDePieElEnlaceDeAltaVaEnLineaYSeApartaConElTeclado() {
        XCTAssertEqual(AuthDisposicion.accionesEnLinea(forma: .telefono, tecladoVisible: false), ParteAcciones.enlace)
        XCTAssertNil(AuthDisposicion.accionesEnLinea(forma: .telefono, tecladoVisible: true))
    }

    /// Ronda 7: acostado, el botón va en el pie fijo; en línea queda solo el enlace de alta, y con el teclado se aparta.
    func testAcostadoElBotonVaAlPieYElEnlaceSeApartaConElTeclado() {
        XCTAssertEqual(AuthDisposicion.accionesEnLinea(forma: .telefonoAcostado, tecladoVisible: false), ParteAcciones.enlace)
        XCTAssertNil(AuthDisposicion.accionesEnLinea(forma: .telefonoAcostado, tecladoVisible: true))
    }

    func testEnIpadElBotonYElEnlaceVanPegadosAlFormularioConOSinTeclado() {
        for teclado in [false, true] {
            XCTAssertEqual(AuthDisposicion.accionesEnLinea(forma: .tabletaVertical, tecladoVisible: teclado), ParteAcciones.todo)
            XCTAssertEqual(AuthDisposicion.accionesEnLinea(forma: .tabletaHorizontal, tecladoVisible: teclado), ParteAcciones.todo)
        }
    }

    /// El botón principal siempre se dibuja en algún sitio: en el pie fijo o en línea. Nunca falta ni se repite.
    func testElBotonPrincipalSeDibujaExactamenteUnaVezEnToda_forma() {
        for forma in formas {
            for teclado in [false, true] {
                let pie: ParteAcciones? = AuthDisposicion.accionesEnPie(forma: forma)
                let linea: ParteAcciones? = AuthDisposicion.accionesEnLinea(forma: forma, tecladoVisible: teclado)
                let enPie: Int = (pie == .boton || pie == .todo) ? 1 : 0
                let enLinea: Int = (linea == .boton || linea == .todo) ? 1 : 0
                XCTAssertEqual(enPie + enLinea, 1, "forma \(forma), teclado \(teclado)")
            }
        }
    }

    /// El enlace de alta sale como mucho una vez, y con el teclado abierto en un teléfono no sale.
    func testElEnlaceDeAltaNuncaSeRepite() {
        for forma in formas {
            for teclado in [false, true] {
                let pie: ParteAcciones? = AuthDisposicion.accionesEnPie(forma: forma)
                let linea: ParteAcciones? = AuthDisposicion.accionesEnLinea(forma: forma, tecladoVisible: teclado)
                let enPie: Int = (pie == .enlace || pie == .todo) ? 1 : 0
                let enLinea: Int = (linea == .enlace || linea == .todo) ? 1 : 0
                XCTAssertLessThanOrEqual(enPie + enLinea, 1, "forma \(forma), teclado \(teclado)")
                let sale: Bool = enPie + enLinea == 1
                XCTAssertEqual(sale, AuthDisposicion.mostrarEnlaceAlta(forma: forma, tecladoVisible: teclado), "forma \(forma), teclado \(teclado)")
            }
        }
    }

    // MARK: Acostado

    func testAcostadoAppleYGoogleVanEnLaColumnaDeLaMarca() {
        XCTAssertTrue(AuthDisposicion.socialLateral(forma: .telefonoAcostado))
        XCTAssertFalse(AuthDisposicion.socialLateral(forma: .telefono))
        XCTAssertFalse(AuthDisposicion.socialLateral(forma: .tabletaVertical))
        XCTAssertFalse(AuthDisposicion.socialLateral(forma: .tabletaHorizontal))
    }

    func testAcostadoLosCamposDelPaso1VanEnDosColumnas() {
        XCTAssertTrue(AuthDisposicion.camposEnDosColumnas(forma: .telefonoAcostado))
        XCTAssertFalse(AuthDisposicion.camposEnDosColumnas(forma: .telefono))
        XCTAssertFalse(AuthDisposicion.camposEnDosColumnas(forma: .tabletaVertical))
        XCTAssertFalse(AuthDisposicion.camposEnDosColumnas(forma: .tabletaHorizontal))
    }

    /// Una ventana de iPhone acostado (alto 402 o 393) cae en la forma que reparte la pantalla en dos columnas.
    func testLosIphoneAcostadosUsanLaFormaDeDosColumnas() {
        XCTAssertEqual(AuthDisposicion.forma(ancho: 874, alto: 402), .telefonoAcostado)
        XCTAssertEqual(AuthDisposicion.forma(ancho: 852, alto: 393), .telefonoAcostado)
        XCTAssertEqual(AuthDisposicion.forma(ancho: 667, alto: 375), .telefonoAcostado)
    }

    // MARK: Texto de apoyo de la cabecera

    func testUnErrorOUnAvisoSiempreSeMuestra() {
        for cabecera in [CabeceraAuth.completa, .reducida, .minima] {
            for letraGrande in [false, true] {
                XCTAssertTrue(AuthDisposicion.mostrarApoyo(
                    cabecera: cabecera, letraGrande: letraGrande, esencial: false, hayMensaje: true))
            }
        }
    }

    /// REGLA CAMBIADA A PROPÓSITO (ronda 8, AUTH-R6-03): antes, con letra grande el apoyo se escondía salvo que fuera esencial;
    /// la capataz lo marcó como «subtítulos perdidos». Ahora con letra grande el apoyo SE MUESTRA (el formulario se desplaza y
    /// el pie fijo lleva un desvanecido); solo se esconde con el teclado abierto (cabecera mínima).
    func testConLetraGrandeElApoyoYaNoSeEsconde() {
        XCTAssertTrue(AuthDisposicion.mostrarApoyo(cabecera: .reducida, letraGrande: true, esencial: false, hayMensaje: false))
        XCTAssertTrue(AuthDisposicion.mostrarApoyo(cabecera: .reducida, letraGrande: true, esencial: true, hayMensaje: false))
        XCTAssertFalse(AuthDisposicion.mostrarApoyo(cabecera: .minima, letraGrande: true, esencial: false, hayMensaje: false))
    }

    func testConElTecladoElApoyoNuncaSeMuestraSinMensaje() {
        XCTAssertFalse(AuthDisposicion.mostrarApoyo(cabecera: .minima, letraGrande: false, esencial: false, hayMensaje: false))
        XCTAssertFalse(AuthDisposicion.mostrarApoyo(cabecera: .minima, letraGrande: false, esencial: true, hayMensaje: false))
    }

    func testConLetraNormalElApoyoSeMuestra() {
        XCTAssertTrue(AuthDisposicion.mostrarApoyo(cabecera: .completa, letraGrande: false, esencial: false, hayMensaje: false))
        XCTAssertTrue(AuthDisposicion.mostrarApoyo(cabecera: .reducida, letraGrande: false, esencial: false, hayMensaje: false))
    }
}
