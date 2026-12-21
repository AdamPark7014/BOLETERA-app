import XCTest
@testable import BlackTicket

// Rediseño 12 del veredicto de la Puerta (20-12-2026): el lugar en columnas y la línea de contexto de arriba. Lógica pura: no
// dibuja nada. Lo que el servidor no dijo no se inventa.

final class PuertaVeredictoLugarTests: XCTestCase {

    func testSeccionFilaYAsientoSeVuelvenTresColumnasConSuEtiqueta() {
        let columnas = ConstructorDeAspecto.columnasDeLugar(seccion: "Sección 128", filaYAsiento: "Fila C · Asiento 28")
        XCTAssertEqual(columnas.map { $0.etiqueta }, ["Sección", "Fila", "Asiento"])
        XCTAssertEqual(columnas.map { $0.valor }, ["128", "C", "28"])
    }

    func testUnaSeccionConNombreLargoConservaTodoElValor() {
        let columnas = ConstructorDeAspecto.columnasDeLugar(seccion: "Sección Cielo 301", filaYAsiento: "Fila C · Asiento 14")
        XCTAssertEqual(columnas.count, 3)
        XCTAssertEqual(columnas[0].etiqueta, "Sección")
        XCTAssertEqual(columnas[0].valor.replacingOccurrences(of: "\u{00A0}", with: " "), "Cielo 301")
    }

    func testUnaPartesinEtiquetaSeDejaSoloComoValor() {
        let columnas = ConstructorDeAspecto.columnasDeLugar(seccion: "General", filaYAsiento: nil)
        XCTAssertEqual(columnas.count, 1)
        XCTAssertNil(columnas[0].etiqueta)
        XCTAssertEqual(columnas[0].valor, "General")
    }

    func testAdmisionGeneralNoSeParteEnEtiquetaYValor() {
        let columnas = ConstructorDeAspecto.columnasDeLugar(seccion: "Admisión general", filaYAsiento: nil)
        XCTAssertEqual(columnas.count, 1)
        XCTAssertNil(columnas[0].etiqueta)
        XCTAssertEqual(columnas[0].valor, "Admisión general")
    }

    /// 21-12-2026: «Sección General · Fila GENERAL · Asiento 6» se leía como un lugar de verdad.
    func testLaAdmisionGeneralSeLeeAdmisionGeneral() {
        XCTAssertEqual(PuertaLugar.texto(seccion: "General", fila: "GENERAL", asiento: "6"), "Admisión general")
        XCTAssertEqual(PuertaLugar.texto(seccion: "general", fila: " general ", asiento: nil), "Admisión general")
        XCTAssertEqual(PuertaLugar.texto(seccion: "General", fila: nil, asiento: nil), "Admisión general")
        XCTAssertEqual(PuertaLugar.texto(seccion: nil, fila: nil, asiento: nil), "Admisión general")
        XCTAssertEqual(PuertaLugar.texto(seccion: "Cielo 301", fila: "GENERAL", asiento: "14"), "Cielo 301 · Admisión general")
    }

    func testUnLugarMarcadoNoSeToca() {
        XCTAssertEqual(PuertaLugar.texto(seccion: "A", fila: "3", asiento: "12"), "Sección A · Fila 3 · Asiento 12")
        XCTAssertEqual(PuertaLugar.texto(seccion: "VIP", fila: "VIP", asiento: "3"), "Sección VIP · Fila VIP · Asiento 3")
    }

    func testSinLugarNoHayColumnas() {
        XCTAssertTrue(ConstructorDeAspecto.columnasDeLugar(seccion: nil, filaYAsiento: nil).isEmpty)
        XCTAssertTrue(ConstructorDeAspecto.columnasDeLugar(seccion: "  ", filaYAsiento: "").isEmpty)
    }

    func testLaLineaDeContextoDiceElModoYLaPuertaQueSeSaben() {
        XCTAssertEqual(ContextoDeVeredicto.linea(modo: .entrada, puerta: "Puerta Norte"), "Entrada · Puerta Norte")
        XCTAssertEqual(ContextoDeVeredicto.linea(modo: .salida, puerta: nil), "Salida")
        XCTAssertEqual(ContextoDeVeredicto.linea(modo: nil, puerta: "Puerta 4"), "Puerta 4")
        XCTAssertNil(ContextoDeVeredicto.linea(modo: nil, puerta: nil))
        XCTAssertEqual(ContextoDeVeredicto.linea(modo: .entrada, puerta: "   "), "Entrada", "una puerta en blanco no se enseña")
    }
}
