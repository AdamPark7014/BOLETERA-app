import XCTest

@testable import BlackTicket

// El marcador mientras se arma el 3D (silueta del recinto, nunca un rectángulo negro) y la cuenta de vistas web vivas del visor.

final class MarcadorDelVisorTests: XCTestCase {

    func testLasGradasSiempreSeVenYLasDeAfueraMas() {
        var anterior: Double = 0
        for grada in 0...2 {
            let opacidad: Double = SiluetaDelRecinto.opacidadMinima(grada: grada)
            XCTAssertGreaterThanOrEqual(opacidad, 0.16, "Con menos opacidad la silueta se pierde sobre el fondo de Noche")
            XCTAssertGreaterThan(opacidad, anterior, "Cada grada de afuera se ve un poco más que la de adentro")
            anterior = opacidad
        }
    }

    func testLaCuentaDeVistasVivasSubeYBajaSinPasarDeCero() {
        while VistasVivasVisor3D.cantidad > 0 { VistasVivasVisor3D.alSoltar() }
        VistasVivasVisor3D.alCrear()
        VistasVivasVisor3D.alCrear()
        XCTAssertEqual(VistasVivasVisor3D.cantidad, 2)
        VistasVivasVisor3D.alSoltar()
        XCTAssertEqual(VistasVivasVisor3D.cantidad, 1)
        VistasVivasVisor3D.alSoltar()
        VistasVivasVisor3D.alSoltar()
        XCTAssertEqual(VistasVivasVisor3D.cantidad, 0, "Soltar de más no deja la cuenta en negativo")
    }
}
