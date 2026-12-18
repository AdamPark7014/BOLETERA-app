import XCTest
@testable import BlackTicket

// Ronda 5 del PROMOTOR (capataz R3 iOS, PR3-02..PR3-05): la columna de Entradas y Perfil, la pista «toca para cambiar» con
// letra grande y el texto del archivo de ventas. Reglas puras: se prueban sin pantalla.

final class PromotorRonda5Tests: XCTestCase {

    // MARK: PR3-02 · una sola columna

    func testEnIPadEntradasVaEnLaMismaColumnaQueElPerfil() {
        XCTAssertEqual(PromotorMedidas.columnaDeEntradas(telefonoApaisado: false), MedidasEquipo.perfilMax)
    }

    func testElTelefonoAcostadoUsaElAnchoCompletoDeLaColumna() {
        XCTAssertEqual(PromotorMedidas.columnaDeEntradas(telefonoApaisado: true), PromotorMedidas.anchoMaximo)
    }

    func testEntradasEnDosColumnasSoloEnTelefonoAcostadoConAncho() {
        XCTAssertTrue(PromotorMedidas.entradasEnDosColumnas(ancho: 844, telefonoApaisado: true))
        // iPad (alto normal): una sola columna aunque el ancho sobre.
        XCTAssertFalse(PromotorMedidas.entradasEnDosColumnas(ancho: 1180, telefonoApaisado: false))
        XCTAssertFalse(PromotorMedidas.entradasEnDosColumnas(ancho: 820, telefonoApaisado: false))
        // Teléfono de pie: una columna.
        XCTAssertFalse(PromotorMedidas.entradasEnDosColumnas(ancho: 390, telefonoApaisado: false))
        // Acostado pero sin ancho para dos columnas.
        XCTAssertFalse(PromotorMedidas.entradasEnDosColumnas(ancho: 402, telefonoApaisado: true))
    }

    func testLasMedidasDeVentasNoCambian() {
        XCTAssertEqual(PromotorMedidas.anchoMaximo, 1040)
        XCTAssertTrue(PromotorMedidas.usaDosColumnas(ancho: 700))
        XCTAssertFalse(PromotorMedidas.usaDosColumnas(ancho: 699))
    }

    // MARK: PR3-05 · la pista del selector con letra grande

    func testConLetraGrandeLaPistaVaApiladaYDiceQueSeToca() {
        XCTAssertEqual(
            PromotorEncabezadoTexto.pistaApilada(puedeCambiar: true, letraGrande: true), "Toca para cambiar de evento")
    }

    func testSinMasEventosOConLetraNormalNoHayPistaApilada() {
        XCTAssertNil(PromotorEncabezadoTexto.pistaApilada(puedeCambiar: false, letraGrande: true))
        XCTAssertNil(PromotorEncabezadoTexto.pistaApilada(puedeCambiar: true, letraGrande: false))
        XCTAssertNil(PromotorEncabezadoTexto.pistaApilada(puedeCambiar: false, letraGrande: false))
    }

    func testElRenglonDeArribaConLetraNormalSigueDiciendoTocaParaCambiar() {
        let texto = PromotorEncabezadoTexto.texto(posicion: "1 de 2 eventos", puedeCambiar: true, letraGrande: false)
        XCTAssertTrue(texto.contains("toca para cambiar"))
    }

    // MARK: PR3-04 · «Descargar ventas»

    func testElBotonDelArchivoDiceDescargar() {
        XCTAssertEqual(PromotorArchivoTexto.titulo(hayArchivo: false), "Descargar ventas")
        XCTAssertEqual(PromotorArchivoTexto.titulo(hayArchivo: true), "Descargar de nuevo")
    }

    func testElBotonDelArchivoNoUsaJerga() {
        for hayArchivo in [false, true] {
            let titulo = PromotorArchivoTexto.titulo(hayArchivo: hayArchivo)
            XCTAssertFalse(titulo.contains("CSV"))
            XCTAssertFalse(titulo.lowercased().contains("preparar"))
        }
    }
}
