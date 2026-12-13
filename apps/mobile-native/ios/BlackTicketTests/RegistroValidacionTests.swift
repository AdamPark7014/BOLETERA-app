import XCTest
@testable import BlackTicket

/// Las mismas reglas que el servidor (`auth.service.ts` → `validateRegistration`).
final class RegistroValidacionTests: XCTestCase {

    private func datosBuenos() -> DatosRegistro {
        var d = DatosRegistro()
        d.nombre = "Ana"
        d.apellido = "Pérez"
        d.celular = "222 123 4567"
        d.correo = "ana@ejemplo.com"
        d.contrasena = "contraseña1"
        d.aceptaTerminos = true
        return d
    }

    func testDatosCompletosSonValidos() {
        XCTAssertTrue(ValidadorRegistro.validar(datosBuenos()).esValido)
    }

    func testSinTerminosNoSePuedeCrearLaCuenta() {
        var d = datosBuenos()
        d.aceptaTerminos = false
        let e = ValidadorRegistro.validar(d)
        XCTAssertNotNil(e.terminos)
        XCTAssertFalse(e.esValido)
    }

    func testLasPreventasSonOpcionales() {
        var d = datosBuenos()
        d.aceptaPreventas = false
        XCTAssertTrue(ValidadorRegistro.validar(d).esValido)
    }

    func testNombreYApellidoSonObligatorios() {
        var d = datosBuenos()
        d.nombre = "   "
        d.apellido = ""
        let e = ValidadorRegistro.validar(d)
        XCTAssertEqual(e.nombre, "Escribe tu nombre.")
        XCTAssertEqual(e.apellido, "Escribe tu apellido.")
    }

    func testCorreoInvalido() {
        for malo in ["", "ana", "ana@", "ana@ejemplo", "ana@ejemplo.c", "a na@ejemplo.com", "@ejemplo.com"] {
            XCTAssertFalse(ValidadorRegistro.correoValido(malo), malo)
        }
        for bueno in ["ana@ejemplo.com", " ana@ejemplo.com ", "a.b+c@mail.mx"] {
            XCTAssertTrue(ValidadorRegistro.correoValido(bueno), bueno)
        }
    }

    func testCelularLlevaDiezDigitos() {
        XCTAssertEqual(ValidadorRegistro.celularDiezDigitos("222 123 4567"), "2221234567")
        XCTAssertEqual(ValidadorRegistro.celularDiezDigitos("+52 222 123 4567"), "2221234567")
        XCTAssertEqual(ValidadorRegistro.celularDiezDigitos("52-222-123-4567"), "2221234567")
        XCTAssertNil(ValidadorRegistro.celularDiezDigitos("222 123 456"))
        XCTAssertNil(ValidadorRegistro.celularDiezDigitos(""))
        XCTAssertNil(ValidadorRegistro.celularDiezDigitos("22212345678901"))
    }

    func testElCelularSeFormateaMientrasSeEscribe() {
        XCTAssertEqual(ValidadorRegistro.celularConFormato("2221234567"), "222 123 4567")
        XCTAssertEqual(ValidadorRegistro.celularConFormato("22212"), "222 12")
        XCTAssertEqual(ValidadorRegistro.celularConFormato("+52 2221234567"), "222 123 4567")
        XCTAssertEqual(ValidadorRegistro.celularConFormato("222123456789999"), "222 123 4567")
    }

    func testContrasenaDeOchoACientoVeintiocho() {
        var d = datosBuenos()
        d.contrasena = "1234567"
        XCTAssertNotNil(ValidadorRegistro.validar(d).contrasena)
        d.contrasena = "12345678"
        XCTAssertNil(ValidadorRegistro.validar(d).contrasena)
        d.contrasena = String(repeating: "a", count: 129)
        XCTAssertNotNil(ValidadorRegistro.validar(d).contrasena)
    }

    func testElCuerpoDelRegistroTraeLoQueEsperaElApi() {
        var d = datosBuenos()
        d.nombre = "  Ana "
        d.aceptaPreventas = true
        let cuerpo = ValidadorRegistro.cuerpo(d)
        XCTAssertEqual(cuerpo["firstName"] as? String, "Ana")
        XCTAssertEqual(cuerpo["lastName"] as? String, "Pérez")
        XCTAssertEqual(cuerpo["email"] as? String, "ana@ejemplo.com")
        XCTAssertEqual(cuerpo["phone"] as? String, "2221234567")
        XCTAssertEqual(cuerpo["password"] as? String, "contraseña1")
        XCTAssertEqual(cuerpo["acceptTerms"] as? Bool, true)
        XCTAssertEqual(cuerpo["marketingOptIn"] as? Bool, true)
    }
}
