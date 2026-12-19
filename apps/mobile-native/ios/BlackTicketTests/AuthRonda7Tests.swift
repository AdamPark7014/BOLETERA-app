import XCTest
import SwiftUI
@testable import BlackTicket

/// Entrar y Crear cuenta, ronda 6 del capataz (revisión R5: AUTH-R4-01, AUTH-R5-01, AUTH-R5-02, AUTH-R3-07, AUTH-R3-08).
/// Funciones puras: se prueban sin pantalla.

// MARK: AUTH-R4-01: el celular no se reacomoda mientras se escribe

final class AuthR7CelularTests: XCTestCase {

    /// Escribir dígito por dígito nunca cambia lo que hay en el campo: si el campo no se reescribe a media captura, no se pierde
    /// ningún dígito (en la revisión R5 quedó «222 167» en vez de «2221234567»).
    func testCadaPasoDeLaCapturaQuedaIgualYElCampoNoSeReescribe() {
        let numero: String = "2221234567"
        var escrito: String = ""
        for digito in numero {
            escrito.append(digito)
            XCTAssertEqual(ValidadorRegistro.celularMientrasSeEscribe(escrito), escrito, "tras escribir \(escrito)")
        }
    }

    func testUnPegadoConPrefijoEspaciosOGuionesSeLimpia() {
        XCTAssertEqual(ValidadorRegistro.celularMientrasSeEscribe("+52 222 123 4567"), "2221234567")
        XCTAssertEqual(ValidadorRegistro.celularMientrasSeEscribe("222-123-4567"), "2221234567")
        XCTAssertEqual(ValidadorRegistro.celularMientrasSeEscribe("(222) 123 4567"), "2221234567")
    }

    func testNoAdmiteLetrasNiMasDeDiezDigitos() {
        XCTAssertEqual(ValidadorRegistro.celularMientrasSeEscribe("22a2b"), "222")
        XCTAssertEqual(ValidadorRegistro.celularMientrasSeEscribe("22212345678"), "2221234567")
        XCTAssertEqual(ValidadorRegistro.celularMientrasSeEscribe(""), "")
    }

    func testAlSalirUnNumeroCompletoSeVeAgrupado() {
        XCTAssertEqual(ValidadorRegistro.celularAlSalir("2221234567"), "222 123 4567")
    }

    func testAlSalirUnNumeroIncompletoSeQuedaComoSeEscribio() {
        XCTAssertEqual(ValidadorRegistro.celularAlSalir("22212"), "22212")
        XCTAssertEqual(ValidadorRegistro.celularAlSalir(""), "")
    }

    /// Lo que se ve al salir sigue siendo un celular válido para el formulario y para el API.
    func testElNumeroAgrupadoSigueSiendoValido() {
        let visto: String = ValidadorRegistro.celularAlSalir("2221234567")
        XCTAssertNil(ValidadorRegistro.errorCelular(visto))
        XCTAssertEqual(ValidadorRegistro.celularDiezDigitos(visto), "2221234567")
    }

    /// Al volver al campo se quita el espacio y queda como al escribirlo.
    func testIrYVolverAlCampoNoCambiaLosDigitos() {
        let visto: String = ValidadorRegistro.celularAlSalir("2221234567")
        let alEntrar: String = ValidadorRegistro.celularMientrasSeEscribe(visto)
        XCTAssertEqual(alEntrar, "2221234567")
        XCTAssertEqual(ValidadorRegistro.celularAlSalir(alEntrar), visto)
    }
}

// MARK: AUTH-R5-01 y AUTH-R5-02: iPhone acostado

final class AuthR7AcostadoTests: XCTestCase {

    private let formas: [FormaAuth] = [.telefono, .telefonoAcostado, .tabletaVertical, .tabletaHorizontal]

    /// El botón principal de un teléfono acostado va en el pie fijo, así que con el teclado abierto no queda debajo de él.
    func testAcostadoElBotonVaAnclado() {
        XCTAssertTrue(AuthDisposicion.accionesAncladas(forma: .telefonoAcostado))
        XCTAssertEqual(AuthDisposicion.accionesEnPie(forma: .telefonoAcostado), ParteAcciones.boton)
    }

    /// Con el teclado abierto, en línea no queda ningún botón (sería el segundo): el botón se dibuja exactamente una vez.
    func testConElTecladoElBotonNoSeRepiteNiSeQuedaEnLineaBajoElTeclado() {
        for forma in formas {
            for teclado in [false, true] {
                let pie: ParteAcciones? = AuthDisposicion.accionesEnPie(forma: forma)
                let linea: ParteAcciones? = AuthDisposicion.accionesEnLinea(forma: forma, tecladoVisible: teclado)
                let botones: Int = [pie, linea].filter { (parte: ParteAcciones?) -> Bool in
                    parte == .boton || parte == .todo
                }.count
                XCTAssertEqual(botones, 1, "forma \(forma), teclado \(teclado)")
            }
        }
    }

    func testAcostadoConElTecladoNoQuedaNadaEnLineaQueTapeElCampo() {
        XCTAssertNil(AuthDisposicion.accionesEnLinea(forma: .telefonoAcostado, tecladoVisible: true))
        XCTAssertEqual(AuthDisposicion.accionesEnLinea(forma: .telefonoAcostado, tecladoVisible: false), ParteAcciones.enlace)
    }

    /// El campo enfocado se pega arriba: etiqueta, campo y error caben en los ≈ 120 pt que dejan el teclado y el pie.
    func testAcostadoElCampoEnfocadoSePegaArriba() {
        XCTAssertEqual(AuthDisposicion.ancla(forma: .telefonoAcostado), UnitPoint.top)
    }

    func testAcostadoNombreYApellidoComparteRenglonSoloConLetraNormal() {
        XCTAssertTrue(AuthDisposicion.nombreYApellidoJuntos(forma: .telefonoAcostado, letraGrande: false))
        XCTAssertFalse(AuthDisposicion.nombreYApellidoJuntos(forma: .telefonoAcostado, letraGrande: true))
        XCTAssertFalse(AuthDisposicion.nombreYApellidoJuntos(forma: .telefono, letraGrande: false))
        XCTAssertFalse(AuthDisposicion.nombreYApellidoJuntos(forma: .tabletaVertical, letraGrande: false))
        XCTAssertFalse(AuthDisposicion.nombreYApellidoJuntos(forma: .tabletaHorizontal, letraGrande: false))
    }

    /// La ayuda bajo el campo se aparta acostado (cada renglón cuenta); una ayuda esencial y los errores no.
    func testLaAyudaSeApartaAcostadoSalvoLaEsencial() {
        XCTAssertFalse(AuthDisposicion.mostrarAyuda(forma: .telefonoAcostado))
        XCTAssertTrue(AuthDisposicion.mostrarAyuda(forma: .telefonoAcostado, esencial: true))
        XCTAssertTrue(AuthDisposicion.mostrarAyuda(forma: .telefono))
        XCTAssertTrue(AuthDisposicion.mostrarAyuda(forma: .tabletaVertical))
        XCTAssertTrue(AuthDisposicion.mostrarAyuda(forma: .tabletaHorizontal))
    }

    /// La columna de la marca es angosta: el formulario recibe lo que sobra y, en los iPhone acostados más angostos, no baja
    /// de 330 pt (cada campo de Nombre y Apellido, de ≈ 150 pt, y el correo y el celular a todo el ancho).
    func testElFormularioAcostadoRecibeElAnchoQueSobra() {
        XCTAssertLessThan(AuthDisposicion.anchoMarcaAcostado, AuthDisposicion.anchoColumna)
        for ancho: CGFloat in [667, 844, 852, 874, 932] {
            let util: CGFloat = ancho - 2 * Esp.margenForma - Esp.xl
            let formulario: CGFloat = min(AuthDisposicion.anchoColumna, util - AuthDisposicion.anchoMarcaAcostado)
            XCTAssertGreaterThanOrEqual(formulario, 330, "ancho \(ancho)")
            XCTAssertGreaterThan(formulario, AuthDisposicion.anchoMarcaAcostado, "ancho \(ancho)")
        }
    }
}

// MARK: AUTH-R3-07 y AUTH-R3-08

@MainActor
final class AuthR7DetallesTests: XCTestCase {

    /// La casilla de acceso cumple los 44 pt táctiles y deja un hueco visible mucho menor que el de antes (≈ 38 pt).
    func testLaCasillaDeAccesoPegaElCuadroASuTexto() {
        XCTAssertGreaterThanOrEqual(CasillaAcceso.anchoZonaTactil, 44)
        XCTAssertGreaterThanOrEqual(Alto.toque, 44)
        let hueco: CGFloat = CasillaAcceso.anchoZonaTactil - CasillaAcceso.ladoCuadro
        XCTAssertLessThanOrEqual(hueco, 20)
        XCTAssertGreaterThanOrEqual(CasillaAcceso.ladoCuadro, 24)
    }

    func testElLogoDeIpadEsMasGrandeConLaCabeceraCompleta() {
        XCTAssertEqual(AuthDisposicion.ladoLogo(.completa, forma: .tabletaVertical), 72)
        XCTAssertEqual(AuthDisposicion.ladoLogo(.completa, forma: .tabletaHorizontal), 72)
        XCTAssertEqual(AuthDisposicion.ladoLogo(.completa, forma: .telefono), AuthDisposicion.ladoLogo(.completa))
        XCTAssertEqual(AuthDisposicion.ladoLogo(.reducida, forma: .tabletaVertical), AuthDisposicion.ladoLogo(.reducida))
    }
}
