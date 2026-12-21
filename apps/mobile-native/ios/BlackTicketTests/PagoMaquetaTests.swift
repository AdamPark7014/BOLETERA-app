import XCTest

@testable import BlackTicket

// Pago del comprador, maqueta 05: meses sin intereses, desglose y textos. Lógica pura, sin red ni pantallas.

final class PagoMaquetaTests: XCTestCase {

    func testLosPlanesEmpiezanConUnPagoYNoSeRepiten() {
        XCTAssertEqual(PagoMaquetaLogica.planes([1, 3, 6, 9, 12]), [1, 3, 6, 9, 12])
        XCTAssertEqual(PagoMaquetaLogica.planes([12, 3, 3, 6]), [1, 3, 6, 12])
        XCTAssertEqual(PagoMaquetaLogica.planes([]), [1])
    }

    func testTitulosDePlan() {
        XCTAssertEqual(PagoMaquetaLogica.tituloDePlan(1), "Un pago")
        XCTAssertEqual(PagoMaquetaLogica.tituloDePlan(6), "6")
        XCTAssertEqual(PagoMaquetaLogica.etiquetaAccesibleDePlan(1), "Un solo pago")
        XCTAssertEqual(PagoMaquetaLogica.etiquetaAccesibleDePlan(9), "9 meses sin intereses")
    }

    func testMensualidadExactaYAproximada() {
        XCTAssertEqual(
            PagoMaquetaLogica.textoDeMensualidad(total: 1841.40, meses: 6), "6 pagos de \(Formato.precio(306.90)), sin intereses"
        )
        // 100.00 / 3 = 33.33 y sobra un centavo: se dice «unos» y se enseña el pago mayor.
        XCTAssertEqual(
            PagoMaquetaLogica.textoDeMensualidad(total: 100, meses: 3), "3 pagos de unos \(Formato.precio(33.34)), sin intereses"
        )
    }

    func testSinMensualidadConUnPagoOSinTotal() {
        XCTAssertNil(PagoMaquetaLogica.textoDeMensualidad(total: 500, meses: 1))
        XCTAssertNil(PagoMaquetaLogica.textoDeMensualidad(total: nil, meses: 6))
        XCTAssertNil(PagoMaquetaLogica.textoDeMensualidad(total: 0, meses: 6))
    }

    func testEtiquetasDeMetodo() {
        XCTAssertEqual(PagoMaquetaLogica.etiquetaDeMetodo("card"), "Tarjeta de crédito o débito")
        XCTAssertEqual(PagoMaquetaLogica.etiquetaDeMetodo("SPEI"), "SPEI")
        XCTAssertEqual(PagoMaquetaLogica.etiquetaDeMetodo("OXXO"), "OXXO")
    }

    func testDesgloseTomaLosNumerosDelServidor() {
        let cotizacion = CotizacionCarrito(subtotal: 1600, fees: 160, taxes: 25.60, total: 1785.60, discount: 0, lines: [])
        let lineas: [CompradorLineaDesglose] = PagoMaquetaLogica.desglose(cotizacion, cantidad: 2)
        XCTAssertEqual(lineas.map { (l: CompradorLineaDesglose) -> String in l.etiqueta }, ["2 boletos", "Cargo por servicio", "IVA", "Total"])
        XCTAssertEqual(lineas.last?.valor, Formato.precio(1785.60))
        XCTAssertEqual(lineas.last?.esTotal, true)
    }

    func testDesgloseSinCargosNiIvaSoloTraeBoletosYTotal() {
        let cotizacion = CotizacionCarrito(subtotal: 500, fees: 0, taxes: 0, total: 500, discount: 0, lines: [])
        let lineas: [CompradorLineaDesglose] = PagoMaquetaLogica.desglose(cotizacion, cantidad: 1)
        XCTAssertEqual(lineas.count, 2)
        XCTAssertEqual(lineas.first?.etiqueta, "1 boleto")
    }

    func testCorreoDeEntrega() {
        XCTAssertEqual(PagoMaquetaLogica.correoDeEntrega("  ana@correo.mx "), "ana@correo.mx")
        XCTAssertNil(PagoMaquetaLogica.correoDeEntrega("   "))
    }
}
