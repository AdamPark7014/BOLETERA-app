import XCTest
@testable import BlackTicket

/// Cuándo consta que una venta sin señal NO llegó (coordinador, 25-12-2026): solo sin conexión o con un portal de wifi. Un 5xx, un
/// tiempo de respuesta agotado o un corte a medio envío quedan «en proceso» sin confirmar, con la misma clave. Igual que Android.
final class TaquillaFallaDeEnvioTests: XCTestCase {

    private func api(_ codigo: Int, razon: String? = nil) -> ApiError {
        return ApiError(
            codigo: codigo, mensaje: "x", mensajeServidor: nil, razon: razon, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil
        )
    }

    private func esSinConfirmar(_ f: TaquillaFallaDeEnvio) -> Bool {
        if case .sinConfirmar = f { return true }
        return false
    }

    func testUn502oUn504DelProxyQuedanSinConfirmar() {
        for codigo in [500, 502, 503, 504, 408] {
            XCTAssertTrue(esSinConfirmar(TaquillaFallaDeEnvio.de(api(codigo))), "\(codigo)")
        }
        // La página de error de un proxy (no es la API) se arma como 502: tampoco prueba nada.
        XCTAssertTrue(esSinConfirmar(TaquillaFallaDeEnvio.de(api(502, razon: ApiError.razonOtroServidor))))
    }

    func testUnTiempoAgotadoOUnCorteAMedioEnvioQuedanSinConfirmar() {
        XCTAssertTrue(esSinConfirmar(TaquillaFallaDeEnvio.de(ApiError.sinRespuestaTrasEnviar)))
        // Para las pantallas sigue siendo «sin respuesta».
        XCTAssertTrue(ApiError.sinRespuestaTrasEnviar.esSinSenal)
    }

    func testUnaRespuestaIlegibleNoPruebaNada() {
        let ilegible = DecodingError.dataCorrupted(.init(codingPath: [], debugDescription: "<html>"))
        XCTAssertTrue(esSinConfirmar(TaquillaFallaDeEnvio.de(ilegible)))
    }

    func testSinConexionOPortalConstaQueNoLlego() {
        XCTAssertEqual(TaquillaFallaDeEnvio.de(ApiError.sinConexion), .noLlego)
        XCTAssertEqual(TaquillaFallaDeEnvio.de(ApiError.portalDeRed), .noLlego)
        XCTAssertEqual(TaquillaFallaDeEnvio.de(api(429)), .noLlego)
    }

    func testUn4xxEsRechazo() {
        XCTAssertEqual(TaquillaFallaDeEnvio.de(api(400)), .rechazo)
        XCTAssertEqual(TaquillaFallaDeEnvio.de(api(409)), .rechazo)
    }

    func testSinConfirmarSeQuedaEnLaColaConSuMismaClaveYEnProceso() {
        var cola = TaquillaCola()
        _ = cola.agregar(
            TaquillaVentaEnCola(
                clientSaleId: "a", terminalId: "t-1", sessionId: "s-1",
                checkoutJson: #"{"eventId":"e-1","offerId":"o-1","quantity":1,"paymentMethod":"CASH","clientSaleId":"a"}"#,
                total: 500, estimado: false, boletos: 1, resumen: "1 × General", creada: 1_000, intentos: 0, error: nil,
                recibido: 500, cambio: 0
            )
        )
        cola.marcarConflicto(clientSaleId: "a", conflicto: TaquillaFallaDeEnvio.conflictoSinConfirmar("el servidor contestó 504"), ahora: 1_000)
        XCTAssertEqual(cola.ventas.map(\.clientSaleId), ["a"])
        XCTAssertEqual(cola.enProceso.count, 1)
        XCTAssertEqual(cola.porRevisar.count, 1)
        XCTAssertNotNil(cola.ventas.first?.seguimiento)
    }
}
