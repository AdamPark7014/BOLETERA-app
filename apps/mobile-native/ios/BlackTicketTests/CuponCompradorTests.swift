import XCTest
@testable import BlackTicket

/// El cupón del pago en el iPhone, capa de datos (paridad con Android): qué se manda al cotizar y al crear la orden, cómo se
/// lee la validación del servidor y cuándo un cupón «aplicado» en realidad no descuenta nada. El total es siempre del servidor.
final class CuponLogicaTests: XCTestCase {

    private func datos(_ texto: String) -> Data { Data(texto.utf8) }

    func testUnCuponValidoQuedaAplicadoEnMayusculas() {
        XCTAssertEqual(
            CuponLogica.leerValidacion(codigo: " verano ", respuestaOk: true, cuerpo: datos(#"{"valid":true}"#)),
            .aplicado("VERANO")
        )
        XCTAssertEqual(CuponLogica.leerValidacion(codigo: "verano", respuestaOk: true, cuerpo: datos("{}")), .aplicado("VERANO"))
        XCTAssertEqual(CuponLogica.leerValidacion(codigo: "verano", respuestaOk: true, cuerpo: nil), .aplicado("VERANO"))
    }

    func testUnCuponConValidFalseNoSeAplicaAunqueElServidorContesteDosCientos() {
        XCTAssertEqual(
            CuponLogica.leerValidacion(codigo: "X", respuestaOk: true, cuerpo: datos(#"{"valid":false,"reason":"Código inválido"}"#)),
            .noAplica(CuponLogica.motivoPorOmision)
        )
        XCTAssertEqual(
            CuponLogica.leerValidacion(codigo: "X", respuestaOk: true, cuerpo: datos(#"{"valid":false}"#)),
            .noAplica(CuponLogica.motivoPorOmision)
        )
        XCTAssertEqual(
            CuponLogica.leerValidacion(codigo: "X", respuestaOk: false, cuerpo: nil),
            .noAplica(CuponLogica.motivoPorOmision)
        )
    }

    func testCadaMotivoDelCuponLlegaEnEspanolYConPunto() {
        func motivo(_ razon: String) -> ResultadoCodigo {
            CuponLogica.leerValidacion(codigo: "X", respuestaOk: true, cuerpo: Data(#"{"valid":false,"reason":"\#(razon)"}"#.utf8))
        }
        XCTAssertEqual(motivo("Código vencido"), .noAplica("Código vencido."))
        XCTAssertEqual(motivo("Código aún no vigente"), .noAplica("Código aún no vigente."))
        XCTAssertEqual(motivo("Código agotado"), .noAplica("Código agotado."))
        XCTAssertEqual(motivo("Este código venció el 15 de diciembre."), .noAplica("Este código venció el 15 de diciembre."))
        XCTAssertEqual(motivo("Código inválido"), .noAplica(CuponLogica.motivoPorOmision), "el genérico no da pistas")
    }

    func testConCuponYDescuentoCeroElCuponNoSePresumeAplicado() {
        XCTAssertTrue(CuponLogica.sinEfecto(codigo: "VERANO", descuento: 0))
        XCTAssertFalse(CuponLogica.sinEfecto(codigo: "VERANO", descuento: 150))
        XCTAssertFalse(CuponLogica.sinEfecto(codigo: nil, descuento: 0))
        XCTAssertFalse(CuponLogica.sinEfecto(codigo: "  ", descuento: 0))
        XCTAssertTrue(CuponLogica.avisoSinDescuento.contains("lo quitamos"))
    }

    func testUnaCotizacionFallidaFrenaElPagoConTiposOConCupon() {
        XCTAssertFalse(CuponLogica.cotizacionImpideElPago(error: nil, seleccion: ["bt_n": 1], codigo: "VERANO"))
        XCTAssertFalse(CuponLogica.cotizacionImpideElPago(error: "Sin señal", seleccion: [:], codigo: nil))
        XCTAssertTrue(CuponLogica.cotizacionImpideElPago(error: "Sin señal", seleccion: ["bt_n": 1], codigo: nil))
        XCTAssertTrue(CuponLogica.cotizacionImpideElPago(error: "Sin señal", seleccion: [:], codigo: "VERANO"))
        XCTAssertFalse(CuponLogica.cotizacionImpideElPago(error: "Sin señal", seleccion: [:], codigo: " "))
    }

    func testLaCotizacionMandaElCuponRecortadoYSinCuponNoMandaNada() {
        let con = TiposComprador.cuerpoCotizacion(eventId: "ev", offerId: "of", cantidad: 2, seleccion: [:], promocion: " VERANO ")
        XCTAssertEqual(con["promotionCode"] as? String, "VERANO")
        XCTAssertNil(TiposComprador.cuerpoCotizacion(eventId: "ev", offerId: "of", cantidad: 2, seleccion: [:])["promotionCode"])
        XCTAssertNil(
            TiposComprador.cuerpoCotizacion(eventId: "ev", offerId: "of", cantidad: 2, seleccion: [:], promocion: "  ")["promotionCode"]
        )
    }

    func testLaHuellaCambiaConElCuponPeroNoSinEl() {
        let tipos: [LineaTipoComprador] = []
        let sin = CompraLlaveIntento.calcularHuella(
            holdIds: ["a"], metodo: "CARD", mensualidades: nil, tipos: tipos, nombre: "Ana", correo: "ana@x.com", celular: ""
        )
        let sinExplicito = CompraLlaveIntento.calcularHuella(
            holdIds: ["a"], metodo: "CARD", mensualidades: nil, tipos: tipos, nombre: "Ana", correo: "ana@x.com", celular: "",
            promocion: "  "
        )
        let con = CompraLlaveIntento.calcularHuella(
            holdIds: ["a"], metodo: "CARD", mensualidades: nil, tipos: tipos, nombre: "Ana", correo: "ana@x.com", celular: "",
            promocion: "verano"
        )
        let conMayusculas = CompraLlaveIntento.calcularHuella(
            holdIds: ["a"], metodo: "CARD", mensualidades: nil, tipos: tipos, nombre: "Ana", correo: "ana@x.com", celular: "",
            promocion: " VERANO "
        )
        XCTAssertEqual(sin, sinExplicito, "sin cupón la huella es la de siempre")
        XCTAssertNotEqual(sin, con, "otro cupón es otro total: otra llave de pedido")
        XCTAssertEqual(con, conMayusculas)
    }
}

/// `validarCodigo` y la orden contra el API inventado.
@MainActor
final class CuponCompradorRedTests: XCTestCase {

    private func crearApi() -> ApiComprador {
        ProtocoloFalso.reiniciar()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let cliente = ApiClient(
            base: URL(string: "https://api.prueba.test/api/v1")!, caja: CajaDeToken(), sesion: URLSession(configuration: config)
        )
        return ApiComprador(api: cliente, almacen: AlmacenMemoria())
    }

    private func ultimoCuerpo() -> [String: Any] {
        guard let datos = ProtocoloFalso.cuerpos.last,
              let objeto = try? JSONSerialization.jsonObject(with: datos) as? [String: Any] else { return [:] }
        return objeto
    }

    func testValidarCodigoPreguntaAlServidorSinSesionYLeeElResultado() async throws {
        let api = crearApi()
        ProtocoloFalso.respuesta = { _ in (200, #"{"valid":true}"#) }
        let r = try await api.validarCodigo(" verano ", eventId: "ev1", correo: " ana@x.com ")
        XCTAssertEqual(r, .aplicado("VERANO"))
        let peticion = try XCTUnwrap(ProtocoloFalso.peticiones.last)
        XCTAssertEqual(peticion.url?.path, "/api/v1/campaigns/validate-code")
        XCTAssertNil(peticion.value(forHTTPHeaderField: "Authorization"))
        let cuerpo = ultimoCuerpo()
        XCTAssertEqual(cuerpo["code"] as? String, "verano")
        XCTAssertEqual(cuerpo["eventId"] as? String, "ev1")
        XCTAssertEqual(cuerpo["userId"] as? String, "ana@x.com")
    }

    func testValidarCodigoSinCorreoMandaInvitado() async throws {
        let api = crearApi()
        ProtocoloFalso.respuesta = { _ in (200, #"{"valid":false,"reason":"Código vencido"}"#) }
        let r = try await api.validarCodigo("viejo", eventId: "ev1", correo: "  ")
        XCTAssertEqual(r, .noAplica("Código vencido."))
        XCTAssertEqual(ultimoCuerpo()["userId"] as? String, "guest")
    }

    func testUnRechazoDelServidorEsUnCodigoQueNoAplicaPeroSinSenalEsUnError() async {
        let api = crearApi()
        ProtocoloFalso.respuesta = { _ in (400, #"{"statusCode":400,"message":"Código inválido"}"#) }
        let r = try? await api.validarCodigo("X", eventId: "ev1", correo: "")
        XCTAssertEqual(r, .noAplica(CuponLogica.motivoPorOmision))

        ProtocoloFalso.respuesta = { _ in (429, #"{"statusCode":429,"message":"Too Many Requests"}"#) }
        do {
            _ = try await api.validarCodigo("X", eventId: "ev1", correo: "")
            XCTFail("un 429 no es «código inválido»")
        } catch let e as ApiError {
            XCTAssertEqual(e.codigo, 429)
        } catch {
            XCTFail("error inesperado: \(error)")
        }
    }
}
