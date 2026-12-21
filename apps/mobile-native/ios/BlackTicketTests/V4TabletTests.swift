import XCTest

@testable import BlackTicket

/// Tablet y teléfono acostado en el sistema v4 (maquetas 90 a 93): el riel y el reparto de Inicio, que se deciden sin pantalla.
final class V4TabletTests: XCTestCase {

    func testRielMideLoQueDiceElSistema() {
        XCTAssertEqual(V4RielMedidas.ancho(acostado: false), 88)
        XCTAssertEqual(V4RielMedidas.ancho(acostado: true), 72)
        XCTAssertEqual(V4RielMedidas.radio(acostado: false), 32)
        XCTAssertEqual(V4RielMedidas.radio(acostado: true), 26)
        XCTAssertEqual(V4RielMedidas.alturaDeItem(acostado: false), 72)
        XCTAssertEqual(V4RielMedidas.alturaDeItem(acostado: true), 58)
        // El aire de 16 a cada lado de la tarjeta.
        XCTAssertEqual(V4RielMedidas.ocupado(acostado: false), 120)
        XCTAssertEqual(V4RielMedidas.ocupado(acostado: true), 104)
    }

    func testTelefonoAcostadoSeDistingueDeLaTabletPorElAlto() {
        XCTAssertTrue(V4RielMedidas.esTelefonoAcostado(alto: 390))
        XCTAssertTrue(V4RielMedidas.esTelefonoAcostado(alto: 430))
        XCTAssertFalse(V4RielMedidas.esTelefonoAcostado(alto: 820))
        XCTAssertFalse(V4RielMedidas.esTelefonoAcostado(alto: 744))
    }

    func testInicioSeRepartePorElPanel() {
        XCTAssertEqual(V4DisposicionInicio.para(ancho: 390, alto: 844), .telefono)
        XCTAssertEqual(V4DisposicionInicio.para(ancho: 599, alto: 900), .telefono)
        // Tablet vertical (820 × 1180 menos el riel): una sola columna, nunca dos paneles apretados.
        XCTAssertEqual(V4DisposicionInicio.para(ancho: 700, alto: 1180), .tableta)
        // Tablet horizontal (1180 × 820 menos el riel) y teléfono acostado (844 × 390 menos el riel): dos paneles.
        XCTAssertEqual(V4DisposicionInicio.para(ancho: 1060, alto: 820), .dosPaneles(acostado: false))
        XCTAssertEqual(V4DisposicionInicio.para(ancho: 640, alto: 390), .dosPaneles(acostado: true))
        XCTAssertTrue(V4DisposicionInicio.para(ancho: 1060, alto: 820).esDosPaneles)
        XCTAssertFalse(V4DisposicionInicio.para(ancho: 700, alto: 1180).esDosPaneles)
    }

    func testElBoletoDeInicioCreceSegunElPanel() {
        // 396 pt en teléfono vertical; 474 en tablet vertical, 440 en tablet horizontal y 358 en teléfono acostado.
        XCTAssertEqual(396 + V4DisposicionInicio.telefono.altoExtraDelHeroe, 396)
        XCTAssertEqual(396 + V4DisposicionInicio.tableta.altoExtraDelHeroe, 474)
        XCTAssertEqual(396 + V4DisposicionInicio.dosPaneles(acostado: false).altoExtraDelHeroe, 440)
        XCTAssertEqual(396 + V4DisposicionInicio.dosPaneles(acostado: true).altoExtraDelHeroe, 358)
        XCTAssertEqual(V4DisposicionInicio.columnaDeTableta, 704)
    }

    // MARK: Ficha del evento (maqueta 91)

    func testLaFichaSeRepartePorElPanel() {
        // Teléfono vertical: la ficha con el cartel a sangre de siempre.
        XCTAssertNil(V4EventoDisposicion.para(ancho: 390, alto: 844))
        XCTAssertNil(V4EventoDisposicion.para(ancho: 430, alto: 932))
        // Tableta vertical (820 − riel): una sola columna.
        XCTAssertEqual(V4EventoDisposicion.para(ancho: 700, alto: 1180), .tabletaVertical)
        // Tableta horizontal (1180 − riel) y teléfono acostado (844 − riel).
        XCTAssertEqual(V4EventoDisposicion.para(ancho: 1060, alto: 820), .tabletaHorizontal)
        XCTAssertEqual(V4EventoDisposicion.para(ancho: 740, alto: 390), .telefonoAcostado)
        XCTAssertEqual(V4EventoDisposicion.para(ancho: 640, alto: 430), .telefonoAcostado)
        XCTAssertNil(V4EventoDisposicion.para(ancho: 0, alto: 0))
    }

    func testLaColumnaDeDatosTieneUnAnchoRazonable() {
        let tableta: CGFloat = V4EventoDisposicion.anchoDeDatos(.tabletaHorizontal, ancho: 1060)
        XCTAssertGreaterThanOrEqual(tableta, 380)
        XCTAssertLessThanOrEqual(tableta, 480)
        let acostado: CGFloat = V4EventoDisposicion.anchoDeDatos(.telefonoAcostado, ancho: 740)
        // Cartel + datos caben en el panel con sus márgenes.
        let cartel: CGFloat = V4EventoDisposicion.anchoDelCartel(ancho: 740)
        XCTAssertLessThanOrEqual(cartel + acostado + 2 * V4Espacio.margen + V4Espacio.s5, 740)
        XCTAssertGreaterThan(acostado, 380)
        XCTAssertEqual(V4EventoDisposicion.anchoDeDatos(.tabletaVertical, ancho: 700), 700)
    }

    func testLaEscenaDelRecintoLlenaSuTarjetaSinPasarseDeLaPantalla() {
        let horizontal: CGFloat = V4EventoDisposicion.altoDeLaEscena(alto: 820, vertical: false)
        // 820 pt de alto: lo que deja el resto de la pantalla (título, selector Plano | 3D y leyenda: 250 pt).
        XCTAssertEqual(horizontal, 570)
        XCTAssertLessThan(horizontal, 820)
        // Tableta vertical: 42 % del alto, para que un recinto más alto que ancho no se dibuje chico.
        let vertical: CGFloat = V4EventoDisposicion.altoDeLaEscena(alto: 1180, vertical: true)
        XCTAssertGreaterThanOrEqual(vertical, 300)
        XCTAssertLessThanOrEqual(vertical, 520)
        XCTAssertGreaterThan(vertical, 460)
    }

    func testElPanelDeLugaresNoSeComeElPlano() {
        // Tableta horizontal (1180): el panel mide lo justo y al plano le queda más de la mitad.
        let panel: CGFloat = V4EventoDisposicion.anchoDelPanelDeLugares(ancho: 1180)
        XCTAssertEqual(panel, 424.8, accuracy: 0.1)
        XCTAssertGreaterThan(1180 - panel - 2 * V4Espacio.margen, 1180 / 2)
        // Teléfono acostado (844): nunca baja de 340 pt, que es lo que pide la barra de compra.
        XCTAssertGreaterThanOrEqual(V4EventoDisposicion.anchoDelPanelDeLugares(ancho: 600), 340)
        // Tableta vertical: el panel de abajo va de 340 a 560 pt.
        XCTAssertEqual(V4EventoDisposicion.altoDelPanelDeLugares(alto: 1180), 495.6, accuracy: 0.1)
        XCTAssertGreaterThanOrEqual(V4EventoDisposicion.altoDelPanelDeLugares(alto: 600), 340)
        XCTAssertLessThanOrEqual(V4EventoDisposicion.altoDelPanelDeLugares(alto: 2000), 560)
    }
}
