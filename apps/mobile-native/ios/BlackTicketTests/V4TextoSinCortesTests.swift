import XCTest
@testable import BlackTicket

/// El texto que nunca parte una palabra: «Transferir», «Conciertos» o «Extraordinariamente» bajan de tamaño antes de cortarse.
final class V4TextoSinCortesTests: XCTestCase {

    /// Medidor de prueba: 10 pt por letra, sin depender de la fuente.
    private func medir(_ palabra: String) -> CGFloat { CGFloat(palabra.count) * 10 }

    func testLasPalabrasSeSeparanPorEspaciosYSaltos() {
        XCTAssertEqual(V4AjusteDeTexto.palabras("Agregar al  calendario"), ["Agregar", "al", "calendario"])
        XCTAssertEqual(V4AjusteDeTexto.palabras("Uno\nDos"), ["Uno", "Dos"])
        XCTAssertEqual(V4AjusteDeTexto.palabras(""), [])
    }

    func testSiLaPalabraMasLargaCabeNoSeAchica() {
        XCTAssertEqual(V4AjusteDeTexto.factor(texto: "Mis boletos", ancho: 80, medir: medir), 1)
    }

    func testSiNoSeSabeElAnchoNoSeAchica() {
        XCTAssertEqual(V4AjusteDeTexto.factor(texto: "Extraordinariamente", ancho: 0, medir: medir), 1)
    }

    func testLaPalabraMasLargaBajaHastaQueCabe() {
        // «Transferir» mide 100 pt y solo hay 80: baja a ~0.78 y entonces cabe completa.
        let f: CGFloat = V4AjusteDeTexto.factor(texto: "Transferir", ancho: 80, medir: medir)
        XCTAssertLessThan(f, 1)
        XCTAssertLessThanOrEqual(medir("Transferir") * f, 80)
    }

    func testTieneUnPisoParaQueSigaLegible() {
        // «Extraordinariamente» (19 letras, 190 pt) en 60 pt pediria 0.31: se queda en el piso.
        XCTAssertEqual(V4AjusteDeTexto.factor(texto: "Extraordinariamente", ancho: 60, medir: medir), 0.55)
        XCTAssertEqual(V4AjusteDeTexto.factor(texto: "Extraordinariamente", ancho: 60, minimo: 0.7, medir: medir), 0.7)
    }

    func testUnTituloLargoSoloMideSuPalabraMasLarga() {
        let titulo: String = "Gran Concierto Sinfonico de Navidad con la Orquesta Filarmonica de la Ciudad"
        // La palabra mas larga es «Filarmonica» (11 letras = 110 pt): cabe en 120 aunque el titulo entero no.
        XCTAssertEqual(V4AjusteDeTexto.factor(texto: titulo, ancho: 120, medir: medir), 1)
    }

    func testLaMedidaRealDeUnaFuenteDelSistemaCrece() {
        let corta: CGFloat = V4AjusteDeTexto.ancho("Mis", fuente: V4Fuente.medium, tam: 14)
        let larga: CGFloat = V4AjusteDeTexto.ancho("Extraordinariamente", fuente: V4Fuente.medium, tam: 14)
        XCTAssertGreaterThan(larga, corta)
        XCTAssertGreaterThan(corta, 0)
    }
}
