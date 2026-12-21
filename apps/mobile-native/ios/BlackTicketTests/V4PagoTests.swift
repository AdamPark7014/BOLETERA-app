import XCTest

@testable import BlackTicket

/// Pago v4 (maqueta 05): lo que se decide sin pantalla.
final class V4PagoTests: XCTestCase {
    func testLasInicialesSalenDelNombreYSinNombreDelCorreo() {
        XCTAssertEqual(V4PagoLogica.iniciales(nombre: "Ana López Pérez", correo: "ana@correo.mx"), "AL")
        XCTAssertEqual(V4PagoLogica.iniciales(nombre: "  juan  ", correo: ""), "J")
        XCTAssertEqual(V4PagoLogica.iniciales(nombre: "", correo: "zoe@correo.mx"), "Z")
        XCTAssertEqual(V4PagoLogica.iniciales(nombre: "", correo: "  "), "")
    }

    func testElAnilloDelRelojNuncaSePasaDeLosLimites() {
        XCTAssertEqual(V4PagoLogica.fraccion(segundos: 600, maximo: 600), 1, accuracy: 0.0001)
        XCTAssertEqual(V4PagoLogica.fraccion(segundos: 300, maximo: 600), 0.5, accuracy: 0.0001)
        XCTAssertEqual(V4PagoLogica.fraccion(segundos: 0, maximo: 600), 0, accuracy: 0.0001)
        XCTAssertEqual(V4PagoLogica.fraccion(segundos: 700, maximo: 600), 1, accuracy: 0.0001)
        XCTAssertEqual(V4PagoLogica.fraccion(segundos: 30, maximo: 0), 0, accuracy: 0.0001)
    }

    func testLaCuentaAtrasSoloCorreAntesDeLaOrden() {
        XCTAssertEqual(V4PagoLogica.reloj(segundos: 580, vencido: false, hayOrden: false), .corriendo(580))
        XCTAssertEqual(V4PagoLogica.reloj(segundos: 0, vencido: true, hayOrden: false), .vencido)
        XCTAssertEqual(V4PagoLogica.reloj(segundos: 580, vencido: false, hayOrden: true), .oculto)
        XCTAssertEqual(V4PagoLogica.reloj(segundos: nil, vencido: false, hayOrden: false), .oculto)
    }

    func testUnPagoVaSiemprePrimeroYLosPlanesNoSeRepiten() {
        XCTAssertEqual(V4PagoLogica.planes([3, 6, 9, 12]), [1, 3, 6, 9, 12])
        XCTAssertEqual(V4PagoLogica.planes([12, 3, 3, 1]), [1, 3, 12])
        XCTAssertEqual(V4PagoLogica.planes([]), [1])
        XCTAssertEqual(V4PagoLogica.etiquetaDePlan(1), "1 pago")
        XCTAssertEqual(V4PagoLogica.etiquetaDePlan(6), "6 meses")
    }

    func testLaCuotaEsElTotalDelServidorEntreLosMeses() {
        XCTAssertEqual(V4PagoLogica.cuota(total: 3348, meses: 3), 1116, accuracy: 0.0001)
        XCTAssertEqual(V4PagoLogica.cuota(total: 3348, meses: 6), 558, accuracy: 0.0001)
        XCTAssertEqual(V4PagoLogica.cuota(total: 3348, meses: 1), 3348, accuracy: 0.0001)
        XCTAssertEqual(V4PagoLogica.cuota(total: 3348, meses: 0), 3348, accuracy: 0.0001)
    }

    func testCadaMetodoTieneNombreDetalleEIcono() {
        XCTAssertEqual(V4PagoLogica.nombreDeMetodo("CARD"), "Tarjeta")
        XCTAssertEqual(V4PagoLogica.nombreDeMetodo("spei"), "Transferencia SPEI")
        XCTAssertEqual(V4PagoLogica.nombreDeMetodo("OXXO"), "Efectivo en OXXO")
        XCTAssertEqual(V4PagoLogica.detalleDeMetodo("CARD"), "Pagas en la página de tu banco")
        XCTAssertEqual(V4PagoLogica.detalleDeMetodo("SPEI"), "Te damos una referencia")
        XCTAssertEqual(V4PagoLogica.iconoDeMetodo("CARD").clave, "tarjeta")
        XCTAssertEqual(V4PagoLogica.iconoDeMetodo("SPEI").clave, "spei")
        XCTAssertEqual(V4PagoLogica.iconoDeMetodo("OXXO").clave, "oxxo")
    }

    func testElDesgloseDibujaLoQueMandaElServidorYOmiteLosCeros() {
        let completa = CotizacionCarrito(subtotal: 3000, fees: 300, taxes: 48, total: 3348, discount: 0, lines: [])
        let lineas = V4PagoLogica.desglose(boletos: "2 boletos · Platea baja", cotizacion: completa)
        XCTAssertEqual(lineas.map { $0.titulo }, ["2 boletos · Platea baja", "Cargo por servicio", "IVA"])
        XCTAssertEqual(lineas.map { $0.valor }, [Formato.precio(3000), Formato.precio(300), Formato.precio(48)])

        let conDescuento = CotizacionCarrito(subtotal: 1000, fees: 0, taxes: 0, total: 900, discount: 100, lines: [])
        let otras = V4PagoLogica.desglose(boletos: "1 boleto · General", cotizacion: conDescuento)
        XCTAssertEqual(otras.map { $0.titulo }, ["1 boleto · General", "Descuento aplicado"])
        XCTAssertEqual(otras.last?.tono, .descuento)
        XCTAssertEqual(otras.last?.valor, "−" + Formato.precio(100))
    }
}
