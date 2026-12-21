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

    // MARK: Textos de prueba fijos (sin sembrar nada): una palabra larguísima y un título de 80 caracteres

    private func medidaReal(_ palabra: String, tam: CGFloat) -> CGFloat {
        V4AjusteDeTexto.ancho(palabra, fuente: V4Fuente.anchoBold, tam: tam)
    }

    func testExtraordinariamenteCabeEnteraEnLaColumnaDelTituloDelBoleto() {
        let palabra: String = "Extraordinariamente"
        // La columna del título en una tarjeta de teléfono con cartel: 350 - 2 x 20 - 84 - 12 = 214 pt, a 32 pt de letra.
        let columna: CGFloat = 214
        let factor: CGFloat = V4AjusteDeTexto.factor(texto: palabra, ancho: columna, minimo: 0.5) { (p: String) -> CGFloat in
            self.medidaReal(p, tam: 32)
        }
        XCTAssertLessThanOrEqual(factor, 1)
        XCTAssertGreaterThanOrEqual(factor, 0.5)
        XCTAssertLessThanOrEqual(medidaReal(palabra, tam: 32 * factor), columna + 1, "La palabra entera cabe en una línea: no se parte")
    }

    func testUnTituloDe80CaracteresMideSoloSuPalabraMasLarga() {
        let titulo: String = "Festival Internacional de Musica Contemporanea y Electroacustica del Sureste 127"
        XCTAssertEqual(titulo.count, 80)
        XCTAssertEqual(V4AjusteDeTexto.palabras(titulo).max(by: { (a: String, b: String) -> Bool in a.count < b.count }), "Electroacustica")
        let columna: CGFloat = 214
        let factor: CGFloat = V4AjusteDeTexto.factor(texto: titulo, ancho: columna, minimo: 0.5) { (p: String) -> CGFloat in
            self.medidaReal(p, tam: 32)
        }
        // «Electroacustica» (15 letras) cabe entera tras bajar el tamaño; el resto del título se acomoda en renglones.
        XCTAssertLessThanOrEqual(medidaReal("Electroacustica", tam: 32 * factor), columna + 1)
        XCTAssertGreaterThan(factor, 0.5, "No toca el piso: sigue siendo legible")
    }


    // MARK: Resultados de búsqueda en tableta

    func testConUnSoloResultadoLaTarjetaVaATodoElAncho() {
        // iPad vertical (724 pt de panel) y horizontal (1086 pt): con uno solo, una columna; sin resultados, también una.
        for panel: CGFloat in [724, 1086] {
            XCTAssertEqual(CompradorMedidas.columnasDeResultados(panel: panel, cuantos: 1), 1)
            XCTAssertEqual(CompradorMedidas.columnasDeResultados(panel: panel, cuantos: 0), 1)
            // Con varios, las de siempre (nunca más columnas que resultados).
            XCTAssertEqual(CompradorMedidas.columnasDeResultados(panel: panel, cuantos: 40), CompradorMedidas.columnas(panel: panel))
            XCTAssertLessThanOrEqual(CompradorMedidas.columnasDeResultados(panel: panel, cuantos: 2), 2)
        }
        // Teléfono: siempre una.
        XCTAssertEqual(CompradorMedidas.columnasDeResultados(panel: 390, cuantos: 5), 1)
    }

}
