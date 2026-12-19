import SwiftUI
import XCTest
@testable import BlackTicket

// Pruebas de la ronda 8 de ENTRAR y CREAR CUENTA (capataz R6 → ronda 7 de arreglos): los puntos propios de la contraseña, el
// ícono del error con tope, el campo anclado arriba con aire, el pie fijo con desvanecido, el diseño de iPad, el aire del logo
// acostado y la frase de «¿Olvidaste tu contraseña?». Todo es lógica pura: no dibuja nada.

// MARK: AUTH-R6-01 · los puntos de la contraseña los dibuja SwiftUI

final class AuthR8PuntosDeClaveTests: XCTestCase {

    func testSoloSeDibujanPuntosEnUnCampoSeguroOcultoYConTexto() {
        XCTAssertTrue(AuthRonda8.mostrarPuntos(segura: true, visible: false, cantidad: 1))
        XCTAssertTrue(AuthRonda8.mostrarPuntos(segura: true, visible: false, cantidad: 12))
        // Vacío: se ve el marcador del campo, sin puntos.
        XCTAssertFalse(AuthRonda8.mostrarPuntos(segura: true, visible: false, cantidad: 0))
        // Con el ojo abierto la contraseña se ve en claro.
        XCTAssertFalse(AuthRonda8.mostrarPuntos(segura: true, visible: true, cantidad: 12))
        // Un campo de texto normal (correo, nombre) nunca lleva puntos.
        XCTAssertFalse(AuthRonda8.mostrarPuntos(segura: false, visible: false, cantidad: 12))
    }

    func testHayUnPuntoPorCaracterEscrito() {
        XCTAssertEqual(AuthRonda8.puntosClave(cantidad: 0), "")
        XCTAssertEqual(AuthRonda8.puntosClave(cantidad: 1), "\u{2022}")
        XCTAssertEqual(AuthRonda8.puntosClave(cantidad: 8).count, 8)
        XCTAssertTrue(AuthRonda8.puntosClave(cantidad: 8).allSatisfy { (c: Character) -> Bool in String(c) == AuthRonda8.punto })
    }

    func testLosPuntosTienenTopeYNuncaVanNegativos() {
        XCTAssertEqual(AuthRonda8.puntosClave(cantidad: -3), "")
        XCTAssertEqual(AuthRonda8.puntosClave(cantidad: 500).count, AuthRonda8.maximoPuntos)
        XCTAssertEqual(AuthRonda8.puntosClave(cantidad: AuthRonda8.maximoPuntos).count, AuthRonda8.maximoPuntos)
    }
}

// MARK: AUTH-R6-02 · el ícono del error no se hace gigante

final class AuthR8IconoErrorTests: XCTestCase {

    func testConLetraNormalElIconoMide14() {
        XCTAssertEqual(AuthRonda8.ladoIconoError(escalado: 14), 14)
    }

    func testConLetraGrandeElIconoCreceConTope() {
        XCTAssertEqual(AuthRonda8.ladoIconoError(escalado: 18), 18)
        // Una letra enorme (accesibilidad 5) escalaría el 14 a ≈ 44: el tope lo deja en 22.
        XCTAssertEqual(AuthRonda8.ladoIconoError(escalado: 44), AuthRonda8.ladoIconoErrorMaximo)
        XCTAssertEqual(AuthRonda8.ladoIconoErrorMaximo, 22)
    }

    func testElIconoNuncaBajaDeSuLadoBase() {
        XCTAssertEqual(AuthRonda8.ladoIconoError(escalado: 9), AuthRonda8.ladoIconoErrorBase)
        XCTAssertEqual(AuthRonda8.ladoIconoError(escalado: 0), AuthRonda8.ladoIconoErrorBase)
    }
}

// MARK: AUTH-R5-01 · AUTH-R6-03 · el campo enfocado, a la vista y con aire

final class AuthR8CampoAnclaTests: XCTestCase {

    func testAcostadoYConLetraGrandeDePieElCampoSePegaArriba() {
        XCTAssertTrue(AuthRonda8.anclaArriba(forma: .telefonoAcostado, letraGrande: false))
        XCTAssertTrue(AuthRonda8.anclaArriba(forma: .telefonoAcostado, letraGrande: true))
        XCTAssertTrue(AuthRonda8.anclaArriba(forma: .telefono, letraGrande: true))
    }

    func testConLetraNormalDePieYEnIpadElCampoSeCentra() {
        XCTAssertFalse(AuthRonda8.anclaArriba(forma: .telefono, letraGrande: false))
        XCTAssertFalse(AuthRonda8.anclaArriba(forma: .tabletaVertical, letraGrande: false))
        XCTAssertFalse(AuthRonda8.anclaArriba(forma: .tabletaHorizontal, letraGrande: true))
    }

    func testElAnclaDelMarcoSigueLaMismaRegla() {
        XCTAssertEqual(AuthDisposicion.ancla(forma: .telefono, letraGrande: true), UnitPoint.top)
        XCTAssertEqual(AuthDisposicion.ancla(forma: .telefonoAcostado, letraGrande: false), UnitPoint.top)
        XCTAssertEqual(AuthDisposicion.ancla(forma: .telefono, letraGrande: false), UnitPoint.center)
        XCTAssertEqual(AuthDisposicion.ancla(forma: .tabletaVertical, letraGrande: false), UnitPoint.center)
        // La regla de antes (sin la letra) no cambia.
        XCTAssertEqual(AuthDisposicion.ancla(forma: .telefonoAcostado), UnitPoint.top)
        XCTAssertEqual(AuthDisposicion.ancla(forma: .telefono), UnitPoint.center)
    }

    func testElCampoAnclaDoArribaLleva8PtDeAireSobreLaEtiqueta() {
        XCTAssertEqual(AuthRonda8.aireSuperiorCampo(forma: .telefonoAcostado, letraGrande: false), Esp.s)
        XCTAssertEqual(AuthRonda8.aireSuperiorCampo(forma: .telefono, letraGrande: true), Esp.s)
        XCTAssertEqual(AuthRonda8.aireSuperiorCampo(forma: .telefono, letraGrande: false), 0)
        XCTAssertEqual(AuthRonda8.aireSuperiorCampo(forma: .tabletaHorizontal, letraGrande: false), 0)
    }

    func testElCampoAcostadoEsMasBajoPeroSigueSiendoTactil() {
        XCTAssertEqual(AuthRonda8.altoCampo(forma: .telefono), Alto.campo)
        XCTAssertLessThan(AuthRonda8.altoCampo(forma: .telefonoAcostado), Alto.campo)
        for forma in [FormaAuth.telefono, .telefonoAcostado, .tabletaVertical, .tabletaHorizontal] {
            XCTAssertGreaterThanOrEqual(AuthRonda8.altoCampo(forma: forma), 44, "\(forma) cabe un dedo")
        }
        XCTAssertGreaterThan(AuthRonda8.altoCampo(forma: .tabletaVertical), Alto.campo)
    }

    func testElPieFijoEsMasJustoAcostadoYConLetraGrande() {
        XCTAssertEqual(AuthRonda8.rellenoBarra(forma: .telefono, letraGrande: false), Esp.s)
        XCTAssertEqual(AuthRonda8.rellenoBarra(forma: .telefonoAcostado, letraGrande: false), Esp.mini)
        XCTAssertEqual(AuthRonda8.rellenoBarra(forma: .telefono, letraGrande: true), Esp.mini)
    }

    func testSoloElPieFijoDeUnTelefonoLlevaDesvanecido() {
        XCTAssertTrue(AuthRonda8.llevaDesvanecido(forma: .telefono))
        XCTAssertTrue(AuthRonda8.llevaDesvanecido(forma: .telefonoAcostado))
        XCTAssertFalse(AuthRonda8.llevaDesvanecido(forma: .tabletaVertical))
        XCTAssertFalse(AuthRonda8.llevaDesvanecido(forma: .tabletaHorizontal))
        XCTAssertGreaterThan(AuthRonda8.altoDesvanecido, 0)
    }

    func testConLetraGrandeElApoyoSeVeYConElTecladoSeEsconde() {
        XCTAssertTrue(AuthDisposicion.mostrarApoyo(cabecera: .reducida, letraGrande: true, esencial: false, hayMensaje: false))
        XCTAssertFalse(AuthDisposicion.mostrarApoyo(cabecera: .minima, letraGrande: true, esencial: false, hayMensaje: false))
    }
}

// MARK: AUTH-R6-06 · diseño de tableta

final class AuthR8TabletaTests: XCTestCase {

    func testLaTarjetaDeIpadEsMasAnchaQueLaDelTelefonoAcostado() {
        XCTAssertEqual(AuthRonda8.anchoColumnaTableta, 560)
        XCTAssertGreaterThan(AuthRonda8.anchoColumnaTableta, AuthDisposicion.anchoColumna)
        // El ancho del teléfono acostado no se toca.
        XCTAssertTrue((420...480).contains(AuthDisposicion.anchoColumna))
    }

    func testLaLetraDeIpadSubeDosPasos() {
        XCTAssertEqual(AuthRonda8.tamanoLetraTableta(.large), .xxLarge)
        XCTAssertEqual(AuthRonda8.tamanoLetraTableta(.medium), .xLarge)
        XCTAssertEqual(AuthRonda8.tamanoLetraTableta(.xSmall), .medium)
    }

    func testLaLetraDeIpadNuncaPasaDeXxLargeSiParteDeAbajo() {
        XCTAssertEqual(AuthRonda8.tamanoLetraTableta(.xLarge), .xxLarge)
        for tamano in DynamicTypeSize.allCases where tamano < .xxLarge {
            let subido: DynamicTypeSize = AuthRonda8.tamanoLetraTableta(tamano)
            XCTAssertLessThanOrEqual(subido, .xxLarge)
            XCTAssertGreaterThan(subido, tamano)
            // Subir la letra de iPad no la vuelve «letra grande» de la app.
            XCTAssertFalse(Adaptable.esLetraGrande(subido), "\(tamano) → \(subido)")
        }
    }

    func testUnaLetraQueYaEsGrandeNoSeToca() {
        XCTAssertEqual(AuthRonda8.tamanoLetraTableta(.xxLarge), .xxLarge)
        XCTAssertEqual(AuthRonda8.tamanoLetraTableta(.xxxLarge), .xxxLarge)
        XCTAssertEqual(AuthRonda8.tamanoLetraTableta(.accessibility3), .accessibility3)
    }
}

// MARK: AUTH-R4-02 · el logo acostado

final class AuthR8LogoAcostadoTests: XCTestCase {

    func testElLogoAcostadoQuedaAlMenosA24PtDelBordeDeArriba() {
        XCTAssertGreaterThanOrEqual(AuthRonda8.margenSuperiorLogoAcostado, 24)
    }
}

// MARK: AUTH-R3-09 · «¿Olvidaste tu contraseña?» sin correo

final class AuthR8OlvideTests: XCTestCase {

    func testLaAyudaSinCorreoEsUnaSolaFraseQueDiceQueHacer() {
        let ayuda: String = AuthRonda8.ayudaOlvideSinCorreo
        XCTAssertTrue(ayuda.hasPrefix("Escribe tu correo"))
        XCTAssertTrue(ayuda.contains("¿Olvidaste tu contraseña?"))
        // Una sola frase: un solo punto final, al final.
        XCTAssertEqual(ayuda.filter { (c: Character) -> Bool in c == "." }.count, 1)
        XCTAssertTrue(ayuda.hasSuffix("."))
    }

    func testSinCorreoValidoSePideElCorreoYConUnoValidoSeMandanLasInstrucciones() {
        XCTAssertTrue(AuthRonda8.olvidePideCorreo(correoValido: false))
        XCTAssertFalse(AuthRonda8.olvidePideCorreo(correoValido: true))
    }
}

// MARK: AUTH-R7 · el ojo de la contraseña acota su tamaño y no toca el texto

final class AuthR8OjoClaveTests: XCTestCase {

    func testElGlifoDelOjoCreceConLaLetraPeroNuncaPasaDe28Pt() {
        XCTAssertEqual(AuthRonda8.ladoIconoOjo(escalado: 20), 20, accuracy: 0.001)
        XCTAssertEqual(AuthRonda8.ladoIconoOjo(escalado: 24), 24, accuracy: 0.001)
        // Letra máxima de accesibilidad: el glifo escalado sería enorme; se acota.
        XCTAssertEqual(AuthRonda8.ladoIconoOjo(escalado: 53), 28, accuracy: 0.001)
        XCTAssertEqual(AuthRonda8.ladoIconoOjo(escalado: 110), 28, accuracy: 0.001)
    }

    func testElGlifoDelOjoNuncaBajaDeSuLadoBase() {
        XCTAssertEqual(AuthRonda8.ladoIconoOjo(escalado: 8), 20, accuracy: 0.001)
        XCTAssertEqual(AuthRonda8.ladoIconoOjo(escalado: 0), 20, accuracy: 0.001)
    }

    func testElGlifoCabeEnLaZonaTactilConAireAlrededor() {
        // El glifo más ancho (eye.slash.fill) mide cerca de 1.3 veces su lado: debe caber en la zona táctil.
        let ancho: CGFloat = AuthRonda8.ladoIconoOjoMaximo * 1.3
        XCTAssertLessThan(ancho, AuthRonda8.zonaToqueOjo)
    }

    func testLaZonaTactilDelOjoSigueSiendoDeAlMenos44Pt() {
        XCTAssertGreaterThanOrEqual(AuthRonda8.zonaToqueOjo, 44)
        XCTAssertEqual(AuthRonda8.zonaToqueOjo, Alto.toque, accuracy: 0.001)
    }

    func testConOjoHayAlMenos12PtEntreElTextoYElBoton() {
        XCTAssertGreaterThanOrEqual(AuthRonda8.separacionConOjo, 12)
        XCTAssertGreaterThanOrEqual(AuthRonda8.separacionDelCampo(segura: true), 12)
    }

    func testSinOjoLaSeparacionDelCampoEsLaDeSiempre() {
        XCTAssertEqual(AuthRonda8.separacionDelCampo(segura: false), Esp.s, accuracy: 0.001)
    }

    func testElTextoSoloSeEncogeHastaElSetentaPorCiento() {
        XCTAssertEqual(AuthRonda8.escalaMinimaCampo, 0.7, accuracy: 0.001)
    }
}

// MARK: AUTH-R7-03 · el primer campo con error

final class AuthR7PrimerErrorTests: XCTestCase {

    func testEnEntrarElCorreoVaAntesQueLaContrasena() {
        let los2: Set<AuthCampo> = [.contrasena, .correo]
        XCTAssertEqual(AuthRonda8.primerCampoConError(enOrden: AuthRonda8.ordenEntrar, conError: los2), AuthCampo.correo)
        let soloClave: Set<AuthCampo> = [.contrasena]
        XCTAssertEqual(AuthRonda8.primerCampoConError(enOrden: AuthRonda8.ordenEntrar, conError: soloClave), AuthCampo.contrasena)
    }

    func testSinErroresNoHayPrimerCampo() {
        let ninguno: Set<AuthCampo> = []
        XCTAssertNil(AuthRonda8.primerCampoConError(enOrden: AuthRonda8.ordenEntrar, conError: ninguno))
        XCTAssertNil(AuthRonda8.primerCampoConError(enOrden: AuthRonda8.ordenRegistroPaso1, conError: ninguno))
    }

    func testEnElRegistroGanaElPrimeroEnElOrdenDeLaPantalla() {
        let faltan: Set<AuthCampo> = [.celular, .apellido]
        XCTAssertEqual(AuthRonda8.primerCampoConError(enOrden: AuthRonda8.ordenRegistroPaso1, conError: faltan), AuthCampo.apellido)
        let todos: Set<AuthCampo> = [.celular, .correo, .apellido, .nombre]
        XCTAssertEqual(AuthRonda8.primerCampoConError(enOrden: AuthRonda8.ordenRegistroPaso1, conError: todos), AuthCampo.nombre)
    }

    func testEnElPaso2LaContrasenaVaAntesQueLaCasillaDeTerminos() {
        let los2: Set<AuthCampo> = [.terminos, .contrasenaNueva]
        XCTAssertEqual(AuthRonda8.primerCampoConError(enOrden: AuthRonda8.ordenRegistroPaso2, conError: los2), AuthCampo.contrasenaNueva)
        let soloTerminos: Set<AuthCampo> = [.terminos]
        XCTAssertEqual(AuthRonda8.primerCampoConError(enOrden: AuthRonda8.ordenRegistroPaso2, conError: soloTerminos), AuthCampo.terminos)
    }

    func testUnErrorDeUnCampoQueNoEstaEnLaPantallaSeIgnora() {
        let ajeno: Set<AuthCampo> = [.contrasena]
        XCTAssertNil(AuthRonda8.primerCampoConError(enOrden: [AuthCampo.correo], conError: ajeno))
    }

    func testCadaIntentoFallidoLlevaUnFolioNuevoAunqueElCampoSeaElMismo() {
        let primera: AuthRonda8.PeticionDesplazo? = AuthRonda8.siguientePeticion(campo: .correo, anterior: nil)
        XCTAssertEqual(primera?.campo, AuthCampo.correo)
        XCTAssertEqual(primera?.folio, 1)
        let segunda: AuthRonda8.PeticionDesplazo? = AuthRonda8.siguientePeticion(campo: .correo, anterior: primera)
        XCTAssertEqual(segunda?.folio, 2)
        // Distinta: es lo que hace que `onChange` del marco vuelva a desplazar con el mismo primer error.
        XCTAssertNotEqual(primera, segunda)
    }

    func testSinCampoConErrorSeConservaLaPeticionAnterior() {
        let anterior: AuthRonda8.PeticionDesplazo? = AuthRonda8.PeticionDesplazo(campo: .contrasena, folio: 4)
        XCTAssertEqual(AuthRonda8.siguientePeticion(campo: nil, anterior: anterior), anterior)
        XCTAssertNil(AuthRonda8.siguientePeticion(campo: nil, anterior: nil))
    }

    func testLosOrdenesSonLosDeLasPantallas() {
        XCTAssertEqual(AuthRonda8.ordenEntrar, [.correo, .contrasena])
        XCTAssertEqual(AuthRonda8.ordenRegistroPaso1, [.nombre, .apellido, .correo, .celular])
        XCTAssertEqual(AuthRonda8.ordenRegistroPaso2, [.contrasenaNueva, .terminos])
    }

    func testElDesplazamientoDelErrorSePegaArribaConLetraGrandeYAcostado() {
        // Es el ancla de siempre del marco: con letra de accesibilidad el campo, su etiqueta y su error quedan arriba del pie fijo.
        XCTAssertTrue(AuthRonda8.anclaArriba(forma: .telefono, letraGrande: true))
        XCTAssertTrue(AuthRonda8.anclaArriba(forma: .telefonoAcostado, letraGrande: false))
        XCTAssertEqual(AuthDisposicion.ancla(forma: .telefono, letraGrande: true), UnitPoint.top)
    }
}

// MARK: AUTH-R7-02 · marcadores cortos con letra grande

final class AuthR7MarcadoresTests: XCTestCase {

    func testConLetraNormalElMarcadorEsElCompleto() {
        XCTAssertEqual(AuthRonda8.marcador("tucorreo@ejemplo.com", letraGrande: false), "tucorreo@ejemplo.com")
        XCTAssertEqual(AuthRonda8.marcador("Crea una contraseña", letraGrande: false), "Crea una contraseña")
    }

    func testConLetraGrandeElCorreoYLaContrasenaNuevaUsanSuVersionCorta() {
        XCTAssertEqual(AuthRonda8.marcador("tucorreo@ejemplo.com", letraGrande: true), "tu@correo.com")
        XCTAssertEqual(AuthRonda8.marcador("Crea una contraseña", letraGrande: true), "Tu contraseña")
    }

    func testUnMarcadorSinVersionCortaNoCambia() {
        for m in ["Tu nombre", "Tu apellido", "222 123 4567", "Tu contraseña", ""] {
            XCTAssertEqual(AuthRonda8.marcador(m, letraGrande: true), m)
        }
    }

    func testCadaVersionCortaEsMasCortaYCabeEnElCampoConLetraMaxima() {
        XCTAssertFalse(AuthRonda8.marcadoresCortos.isEmpty)
        for (largo, corto) in AuthRonda8.marcadoresCortos {
            XCTAssertLessThan(corto.count, largo.count, largo)
            XCTAssertLessThanOrEqual(corto.count, AuthRonda8.largoMaximoMarcadorCorto, largo)
        }
    }

    func testElCorreoCortoSigueSiendoUnEjemploDeCorreo() {
        let corto: String = AuthRonda8.marcador("tucorreo@ejemplo.com", letraGrande: true)
        XCTAssertTrue(corto.contains("@"))
        XCTAssertTrue(corto.contains("."))
    }
}
