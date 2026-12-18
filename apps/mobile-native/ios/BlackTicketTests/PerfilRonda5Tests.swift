import XCTest
@testable import BlackTicket

/// «Eliminar mi cuenta» es solo del comprador (paridad con Android, `ui/PerfilEquipo.kt`): las cuentas del equipo las da de
/// baja su administrador, así que su perfil muestra un texto y no un botón.
final class BajaDeCuentaTests: XCTestCase {

    private let equipo: [Perfil] = [.admin, .promotor, .taquilla, .puerta]

    func testSoloElCompradorPuedeEliminarSuCuentaDesdeLaApp() {
        for perfil in Perfil.allCases {
            XCTAssertEqual(BajaDeCuenta.puedeEliminarDesdeLaApp(perfil), perfil == .comprador, "perfil \(perfil)")
        }
    }

    func testElCompradorVeElBotonRojoYSuAccionSeEjecuta() {
        var llamadas = 0
        let fila: DatosFila = BajaDeCuenta.fila(perfil: .comprador, alEliminar: { llamadas += 1 })
        XCTAssertEqual(fila.titulo, "Eliminar mi cuenta")
        XCTAssertTrue(fila.peligro)
        XCTAssertNotNil(fila.accion)
        fila.accion?()
        XCTAssertEqual(llamadas, 1)
    }

    func testElEquipoVeUnTextoSinBotonQueDiceAQuienPedirla() {
        for perfil in equipo {
            var llamadas = 0
            let fila: DatosFila = BajaDeCuenta.fila(perfil: perfil, alEliminar: { llamadas += 1 })
            XCTAssertNotEqual(fila.titulo, "Eliminar mi cuenta", "perfil \(perfil)")
            XCTAssertNil(fila.accion, "perfil \(perfil)")
            XCTAssertFalse(fila.peligro, "perfil \(perfil)")
            XCTAssertEqual(fila.subtitulo, BajaDeCuenta.textoEquipo, "perfil \(perfil)")
            XCTAssertTrue((fila.subtitulo ?? "").contains("administrador"), "perfil \(perfil)")
            XCTAssertEqual(llamadas, 0, "perfil \(perfil)")
        }
    }
}
