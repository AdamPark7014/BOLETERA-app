import XCTest
@testable import BlackTicket

// Falta confirmar el correo: la cartera lo dice y el 403 explica qué hacer. Sin eso la persona vería una lista vacía o
// «no tiene permiso» sin saber por qué.

final class CorreoSinConfirmarTests: XCTestCase {

    func testLaCarteraDiceSiFaltaConfirmarElCorreo() {
        let falta = Data("{\"rotationSeconds\":15,\"events\":[],\"emailVerificationRequired\":true}".utf8)
        let lista = Data("{\"rotationSeconds\":15,\"events\":[]}".utf8)
        XCTAssertTrue(WalletParser.faltaCorreo(falta))
        XCTAssertFalse(WalletParser.faltaCorreo(lista), "Un API anterior no lo manda")
        XCTAssertFalse(WalletParser.faltaCorreo(Data("basura".utf8)))
    }

    func testEl403DeCorreoSinConfirmarDiceQueHacer() {
        let cuerpo = Data("{\"statusCode\":403,\"code\":\"EMAIL_NOT_VERIFIED\",\"message\":\"x\"}".utf8)
        let error = ApiError.desde(codigo: 403, cuerpo: cuerpo)
        XCTAssertTrue(error.mensaje.hasPrefix("Confirma tu correo"))
        XCTAssertEqual(error.codigoError, ApiError.correoSinConfirmar)
        let otro = ApiError.desde(codigo: 403, cuerpo: Data("{\"statusCode\":403,\"message\":\"Forbidden\"}".utf8))
        XCTAssertEqual(otro.mensaje, "Tu cuenta no tiene permiso para esto.")
    }
}
