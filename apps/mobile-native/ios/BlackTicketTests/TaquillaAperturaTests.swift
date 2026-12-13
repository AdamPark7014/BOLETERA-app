import XCTest
@testable import BlackTicket

// La hoja «Abrir caja»: lo que se escribe en el campo cuando el teclado de la caja no cabe y qué estado dice la hoja.

@MainActor
final class TaquillaAperturaTests: XCTestCase {

    func testElCampoYElTecladoDanElMismoMonto() {
        for texto in ["0", "5", "500", "1000.50", "12.3", "1234567.89"] {
            var porTeclas = ""
            for caracter in texto { porTeclas = TaquillaDinero.teclear(porTeclas, String(caracter)) }
            XCTAssertEqual(filtrarMonto(texto), porTeclas, texto)
        }
    }

    func testElMontoDelCampoSeLeeComoDinero() {
        XCTAssertEqual(TaquillaDinero.montoDeTexto(filtrarMonto("1500,5")), 1500.5)
        XCTAssertNil(TaquillaDinero.montoDeTexto(filtrarMonto("sin número")))
    }

    func testLosFondosRapidosSonLosMismosDeAndroid() {
        XCTAssertEqual(TaquillaAbrirCajaView.fondosRapidos, [0, 500, 1000])
    }

    func testSinSenalNoSePuedeAbrirYElErrorPideReintentar() {
        XCTAssertEqual(estadoDeApertura(abriendo: false, enLinea: false, error: nil), .sinSenal)
        XCTAssertEqual(estadoDeApertura(abriendo: false, enLinea: true, error: "No se pudo abrir"), .error)
        XCTAssertEqual(TextosApertura.botonListo, "Abrir caja")
    }
}
