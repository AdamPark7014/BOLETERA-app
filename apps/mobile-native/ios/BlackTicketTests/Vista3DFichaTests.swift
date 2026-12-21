import XCTest
@testable import BlackTicket

/// El 3D dentro de la ficha (Plano · 3D): se ofrece solo si el evento trae mapa y se oculta sin errores si no.
@MainActor
final class Vista3DFichaTests: XCTestCase {

    func testSinMapaElSelectorNoSeOfrece() {
        let vista = Vista3DDeFicha()
        vista.recordar(evento: nil, eventId: "e1")
        XCTAssertFalse(vista.ofrece)
        XCTAssertFalse(vista.activa)
        XCTAssertNil(vista.datos)
    }

    func testConMapaSeOfreceYAlCambiarDeEventoSeCierra() {
        let vista = Vista3DDeFicha()
        vista.recordar(evento: Data("{}".utf8), eventId: "e1")
        XCTAssertTrue(vista.ofrece)
        vista.recordar(evento: nil, eventId: "e2")
        XCTAssertFalse(vista.ofrece)
        XCTAssertFalse(vista.activa)
    }

    func testUnEventoSinMapaDeAsientosNoArmaDatosDelVisor() {
        // Sin `seatMap.snapshotData` no hay nada que dibujar: el visor se oculta, no falla.
        XCTAssertNil(DatosVisor3D.desdeEvento("{\"id\":\"e1\",\"offers\":[]}"))
        XCTAssertNil(DatosVisor3D.desdeEvento("no es json"))
    }

    func testSinWebGLElTresDeSeRetiraSinErrores() {
        let vista = Vista3DDeFicha()
        vista.recordar(evento: Data("{}".utf8), eventId: "e1")
        vista.retirar()
        XCTAssertFalse(vista.ofrece, "no se ofrece otra vez en esta ficha")
        XCTAssertFalse(vista.activa)
        XCTAssertNil(vista.aviso, "sin avisos de error")
    }

    func testElAvisoDelVisorSeGuardaParaMostrarlo() {
        let vista = Vista3DDeFicha()
        vista.decir("Máximo 6 asientos por compra.")
        XCTAssertEqual(vista.aviso, "Máximo 6 asientos por compra.")
        vista.cerrar()
        XCTAssertNil(vista.aviso)
    }

    // MARK: Volver del mapa a pantalla completa (el 3D de la ficha tiene que dibujarse otra vez)

    func testSoloSeRehaceElControlSiHayUnVisorConDatos() {
        XCTAssertTrue(Vista3DDeFicha.debeRehacerElControl(activa: true, hayDatos: true))
        XCTAssertFalse(Vista3DDeFicha.debeRehacerElControl(activa: true, hayDatos: false), "todavía armando: nada que rearmar")
        XCTAssertFalse(Vista3DDeFicha.debeRehacerElControl(activa: false, hayDatos: true))
        XCTAssertFalse(Vista3DDeFicha.debeRehacerElControl(activa: false, hayDatos: false))
    }

    func testAbrirYCerrarElMapaCompletoSinVisorNoTocaElControlYMarcaLaPantalla() {
        let vista = Vista3DDeFicha()
        vista.recordar(evento: Data("{}".utf8), eventId: "e1")
        let antes: ControlVisor3D = vista.control
        vista.fijarPantallaCompleta(true)
        XCTAssertTrue(vista.enPantallaCompleta)
        XCTAssertTrue(vista.control === antes, "sin visor a la vista no hay nada que rehacer")
        // Repetir el mismo aviso no cambia nada.
        vista.fijarPantallaCompleta(true)
        vista.fijarPantallaCompleta(false)
        XCTAssertFalse(vista.enPantallaCompleta)
        XCTAssertTrue(vista.control === antes)
    }
}
