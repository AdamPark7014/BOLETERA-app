import SwiftUI
import XCTest
@testable import BlackTicket

/// La regla de alturas de la barra de pestañas (ronda 3 del capataz, causa raíz número uno): la barra de abajo nunca
/// queda encima de una barra de acción, el teclado y las pantallas de detalle la esconden, y el rojo de peligro se lee.
final class BarraInferiorTests: XCTestCase {

    // MARK: Cuándo se ve la barra

    func testLaBarraSeVeSoloSinRielSinTecladoYSinPantallaQueLaEsconda() {
        XCTAssertTrue(ReglasBarraInferior.visible(conRiel: false, tecladoVisible: false, ocultaPorPantalla: false))
        XCTAssertFalse(ReglasBarraInferior.visible(conRiel: true, tecladoVisible: false, ocultaPorPantalla: false))
        XCTAssertFalse(ReglasBarraInferior.visible(conRiel: false, tecladoVisible: true, ocultaPorPantalla: false))
        XCTAssertFalse(ReglasBarraInferior.visible(conRiel: false, tecladoVisible: false, ocultaPorPantalla: true))
        XCTAssertFalse(ReglasBarraInferior.visible(conRiel: true, tecladoVisible: true, ocultaPorPantalla: true))
    }

    func testUnTecladoDeVerdadEscondeLaBarraPeroElAtajoDeUnIpadNo() {
        XCTAssertTrue(ReglasBarraInferior.tecladoCubre(altoTeclado: 291))
        XCTAssertTrue(ReglasBarraInferior.tecladoCubre(altoTeclado: 100))
        XCTAssertFalse(ReglasBarraInferior.tecladoCubre(altoTeclado: 55))
        XCTAssertFalse(ReglasBarraInferior.tecladoCubre(altoTeclado: 0))
    }

    // MARK: Alturas

    func testElContenidoTerminaArribaDeLaBarra() {
        // iPhone 16 Pro: 874 pt de ventana, 34 de área segura de abajo y una barra de 72 pt (64 de botones + relleno).
        let ventana: CGFloat = 874 - 34
        let barra: CGFloat = 72
        let contenido = ReglasBarraInferior.altoDeContenido(ventana: ventana, barra: barra, barraVisible: true)
        XCTAssertEqual(contenido, 768)
        // La barra de acción de adentro («Cobrar») termina donde termina el contenido: queda sobre la barra.
        XCTAssertTrue(ReglasBarraInferior.quedaSobreLaBarra(finDeAccion: contenido, inicioDeBarra: ventana - barra))
        // Con la barra escondida, el contenido ocupa toda la ventana.
        XCTAssertEqual(ReglasBarraInferior.altoDeContenido(ventana: ventana, barra: barra, barraVisible: false), ventana)
    }

    func testUnaAccionQueTerminaDebajoDelInicioDeLaBarraSeDetecta() {
        // El defecto de la ronda 2: «Cobrar» terminaba en 830 y la barra empezaba en 774.
        XCTAssertFalse(ReglasBarraInferior.quedaSobreLaBarra(finDeAccion: 830, inicioDeBarra: 774))
        XCTAssertTrue(ReglasBarraInferior.quedaSobreLaBarra(finDeAccion: 768, inicioDeBarra: 774))
    }

    func testElAltoDeContenidoNuncaEsNegativo() {
        XCTAssertEqual(ReglasBarraInferior.altoDeContenido(ventana: 40, barra: 72, barraVisible: true), 0)
    }

    // MARK: Pantallas que piden esconder la barra

    func testLaBarraVuelveCuandoSeVanTodasLasPantallasQueLaEscondian() {
        let estado = BarraInferiorEstado()
        XCTAssertFalse(estado.oculta)
        estado.pedirOcultar("detalle")
        estado.pedirOcultar("artista")
        XCTAssertTrue(estado.oculta)
        estado.soltar("detalle")
        XCTAssertTrue(estado.oculta)
        estado.soltar("artista")
        XCTAssertFalse(estado.oculta)
    }

    func testPedirOcultarDosVecesLoMismoNoLaDejaAtorada() {
        let estado = BarraInferiorEstado()
        estado.pedirOcultar("detalle")
        estado.pedirOcultar("detalle")
        estado.soltar("detalle")
        XCTAssertFalse(estado.oculta)
    }

    // MARK: Rojo legible

    func testElRojoDeLaPuertaSobreSuTarjetaNoLlegabaAContraste() {
        XCTAssertLessThan(contrasteWcag(0xB91C1C, 0x151C24), 3.0)
        let legible = colorLegible(base: 0xB91C1C, sobre: 0x151C24)
        XCTAssertGreaterThanOrEqual(contrasteWcag(legible, 0x151C24), 4.5)
    }

    func testUnColorQueYaContrastaNoSeToca() {
        XCTAssertEqual(colorLegible(base: 0xFF8A80, sobre: 0x221D16), 0xFF8A80)
        XCTAssertEqual(colorLegible(base: 0xC0392B, sobre: 0xFFFFFF), 0xC0392B)
    }

    func testSobreFondoClaroElRojoSeOscurece() {
        let legible = colorLegible(base: 0xE57373, sobre: 0xFFFFFF)
        XCTAssertGreaterThanOrEqual(contrasteWcag(legible, 0xFFFFFF), 4.5)
    }

    func testElPeligroTextoDeCadaPielLlegaA45() {
        let pieles: [Piel] = [Pieles.comprador, Pieles.admin, Pieles.adminOscuro, Pieles.promotor, Pieles.taquilla, Pieles.puerta]
        for piel in pieles {
            let texto = colorLegible(base: piel.hex.peligro, sobre: piel.hex.superficie)
            XCTAssertGreaterThanOrEqual(contrasteWcag(texto, piel.hex.superficie), 4.5)
        }
    }

    // MARK: Texto de «¿Cerrar sesión?»

    func testElTextoDeSalirNoDiceTelefonoEnUnIpad() {
        let ipad = TextosSalida.mensaje(perfil: .taquilla, aparato: "iPad", aviso: nil)
        XCTAssertTrue(ipad.contains("este iPad"))
        XCTAssertFalse(ipad.contains("teléfono"))
    }

    func testSoloElCompradorAvisaQueSeBorranLosBoletosGuardados() {
        XCTAssertTrue(TextosSalida.mensaje(perfil: .comprador, aparato: "teléfono", aviso: nil).contains("boletos guardados"))
        for perfil in [Perfil.admin, .promotor, .taquilla, .puerta] {
            XCTAssertFalse(TextosSalida.mensaje(perfil: perfil, aparato: "teléfono", aviso: nil).contains("boletos"))
        }
    }

    func testElAvisoPropioDelPerfilSeAgregaAlFinal() {
        let texto = TextosSalida.mensaje(perfil: .taquilla, aparato: "teléfono", aviso: "Hay una caja abierta con $1,200.00.")
        XCTAssertTrue(texto.hasSuffix("Hay una caja abierta con $1,200.00."))
        XCTAssertEqual(
            TextosSalida.mensaje(perfil: .puerta, aparato: "teléfono", aviso: ""),
            TextosSalida.mensaje(perfil: .puerta, aparato: "teléfono", aviso: nil))
    }
}
