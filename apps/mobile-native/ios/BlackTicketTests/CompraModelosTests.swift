import CryptoKit
import XCTest
@testable import BlackTicket

/// Apartado, orden, fila virtual, reto antibots y copia local de boletos.
final class CompraModelosTests: XCTestCase {

    // MARK: Apartado

    func testApartadoEnSusTresFormas() throws {
        let conHolds = #"{"holds":[{"id":"h1"},{"id":"h2"}],"expiresAt":"2026-12-12T21:00:00.000Z","seats":[{"section":"Platea","row":"B","seatNumber":"4"},{"label":"106 · A · 3"}]}"#
        let a = try JSONDecoder().decode(ApartadoResultado.self, from: Data(conHolds.utf8))
        XCTAssertEqual(a.holdIds, ["h1", "h2"])
        XCTAssertEqual(a.expiresAt, "2026-12-12T21:00:00.000Z")
        XCTAssertEqual(a.seatLabels, ["Platea · Fila B · Asiento 4", "106 · A · 3"])

        let conIds = #"{"holdIds":["x","y","z"],"expiresAt":null}"#
        let b = try JSONDecoder().decode(ApartadoResultado.self, from: Data(conIds.utf8))
        XCTAssertEqual(b.holdIds, ["x", "y", "z"])
        XCTAssertNil(b.expiresAt)
        XCTAssertTrue(b.seatLabels.isEmpty)

        let conId = #"{"id":"solo"}"#
        let c = try JSONDecoder().decode(ApartadoResultado.self, from: Data(conId.utf8))
        XCTAssertEqual(c.holdIds, ["solo"])
    }

    // MARK: Orden

    func testOrdenConAccionDePagoYReferencia() throws {
        let json = """
        {"publicId":"BLT-ABC123","accessToken":"tok","totalAmount":"1800.00",
         "paymentAction":{"gateway":"stripe","intentId":"pi_1","redirectUrl":null,"reference":"123456","status":"pending",
                          "metadata":{"clabe":"012345678901234567","concept":"BLT-ABC123"}}}
        """
        let o = try JSONDecoder().decode(OrdenCreada.self, from: Data(json.utf8))
        XCTAssertEqual(o.publicId, "BLT-ABC123")
        XCTAssertEqual(o.totalAmount, "1800.00")
        XCTAssertEqual(o.paymentAction?.reference, "123456")
        XCTAssertEqual(o.paymentAction?.clabe, "012345678901234567")
        XCTAssertEqual(o.paymentAction?.concept, "BLT-ABC123")
        XCTAssertNil(o.paymentAction?.redirectUrl)
    }

    func testOrdenSinFolioNoSeAcepta() {
        XCTAssertThrowsError(try JSONDecoder().decode(OrdenCreada.self, from: Data(#"{"totalAmount":"1"}"#.utf8)))
    }

    // MARK: Pago

    func testConfigDePagoUsaRespaldosSiFaltaAlgo() throws {
        let vacio = try JSONDecoder().decode(RespuestaConfigPago.self, from: Data("{}".utf8))
        XCTAssertEqual(vacio.methods, ["CARD", "SPEI", "OXXO"])
        XCTAssertFalse(vacio.demo)
        let msi = try JSONDecoder().decode(RespuestaMsi.self, from: Data(#"{"minTotal":0,"plans":[2,3,6]}"#.utf8))
        XCTAssertEqual(msi.minTotal, 1500, accuracy: 0.001)
        XCTAssertEqual(msi.plans, [3, 6])
    }

    // MARK: Fila virtual

    func testEstadoDeLaFila() throws {
        let json = #"{"eventId":"ev1","position":42,"ahead":41,"total":300,"admitted":false,"estimatedWaitSeconds":120,"opensAt":null,"pass":null}"#
        let f = try JSONDecoder().decode(EstadoFila.self, from: Data(json.utf8))
        XCTAssertEqual(f.position, 42)
        XCTAssertEqual(f.ahead, 41)
        XCTAssertEqual(f.estimatedWaitSeconds, 120)
        XCTAssertFalse(f.admitted)
        XCTAssertNil(f.pass)
        let admitido = try JSONDecoder().decode(EstadoFila.self, from: Data(#"{"admitted":true,"pass":"p1"}"#.utf8))
        XCTAssertTrue(admitido.admitted)
        XCTAssertEqual(admitido.pass, "p1")
        XCTAssertNil(admitido.position)
    }

    // MARK: Reto antibots

    func testLosBitsEnCeroSeContanComoEnElServidor() {
        XCTAssertEqual(RetoHumano.ceroBitsIniciales([0x00, 0x00, 0xFF]), 16)
        XCTAssertEqual(RetoHumano.ceroBitsIniciales([0x00, 0x0F]), 12)
        XCTAssertEqual(RetoHumano.ceroBitsIniciales([0x80]), 0)
        XCTAssertEqual(RetoHumano.ceroBitsIniciales([0x01]), 7)
        XCTAssertEqual(RetoHumano.ceroBitsIniciales([0x00, 0x00]), 16)
    }

    func testLaPruebaDeTrabajoCumpleLosBitsPedidos() throws {
        let contador = try XCTUnwrap(RetoHumano.resolverPrueba(salt: "abc", challengeId: "def", bits: 8))
        let digest = SHA256.hash(data: Data("abc:def:\(contador)".utf8))
        XCTAssertGreaterThanOrEqual(RetoHumano.ceroBitsIniciales(Array(digest)), 8)
    }

    func testLaPruebaSeRindeSiNoHaySolucionDentroDelTope() {
        // 64 bits en cero es imposible: con tope chico termina sin solución.
        XCTAssertNil(RetoHumano.resolverPrueba(salt: "a", challengeId: "b", bits: 64, tope: 500))
    }

    func testElRetoSeLeeDelCuerpoDelError() throws {
        let cuerpo = #"{"code":"HUMAN_CHALLENGE_REQUIRED","challenge":{"challengeId":"c1","salt":"s1","bits":10,"provider":"pow"}}"#
        let reto = try XCTUnwrap(RetoHumano.retoDelCuerpo(Data(cuerpo.utf8)))
        XCTAssertEqual(reto, RetoEmitido(challengeId: "c1", salt: "s1", bits: 10))
        let anidado = #"{"message":{"challenge":{"challengeId":"c2","salt":"s2","bits":4}}}"#
        XCTAssertEqual(RetoHumano.retoDelCuerpo(Data(anidado.utf8))?.challengeId, "c2")
        XCTAssertNil(RetoHumano.retoDelCuerpo(Data(#"{"code":"OTRO"}"#.utf8)))
        XCTAssertNil(RetoHumano.retoDelCuerpo(nil))
    }

    func testSeReconoceCuandoElServidorPideElReto() {
        let por428 = ApiError.desde(codigo: 428, cuerpo: Data(#"{"message":"Confirma que eres una persona"}"#.utf8))
        XCTAssertTrue(RetoHumano.esRetoRequerido(por428))
        let porCodigo = ApiError.desde(codigo: 400, cuerpo: Data(#"{"code":"HUMAN_CHALLENGE_REQUIRED","message":"reto"}"#.utf8))
        XCTAssertTrue(RetoHumano.esRetoRequerido(porCodigo))
        let otro = ApiError.desde(codigo: 400, cuerpo: Data(#"{"message":"Otra cosa"}"#.utf8))
        XCTAssertFalse(RetoHumano.esRetoRequerido(otro))
    }

    // MARK: Copia local de boletos y sesión de invitado

    func testLaCarteraGuardaYBorraTodoDeUnaCuenta() {
        let memoria = AlmacenMemoria()
        let cartera = AlmacenCartera(almacen: memoria)
        cartera.guardarOrden("BLT-1", datos: Data("a".utf8))
        cartera.guardarOrden("BLT-2", datos: Data("b".utf8))
        cartera.guardarMias(Data("m".utf8))
        XCTAssertEqual(cartera.ordenesGuardadas(), ["BLT-1", "BLT-2"])
        XCTAssertEqual(cartera.leerOrden("BLT-1"), Data("a".utf8))
        cartera.olvidarOrden("BLT-1")
        XCTAssertNil(cartera.leerOrden("BLT-1"))
        XCTAssertEqual(cartera.ordenesGuardadas(), ["BLT-2"])
        cartera.borrarTodo()
        XCTAssertTrue(cartera.ordenesGuardadas().isEmpty)
        XCTAssertNil(cartera.leerMias())
        XCTAssertTrue(memoria.claves.isEmpty, "no debe quedar ninguna clave: \(memoria.claves)")
    }

    func testLaSesionDeInvitadoVenceConUnMinutoDeMargen() {
        let memoria = AlmacenMemoria()
        let compra = AlmacenCompra(almacen: memoria)
        let ahora = Date()
        let en = { (segundos: TimeInterval) in Formato.iso(ahora.addingTimeInterval(segundos)) }
        compra.guardarSesionInvitado(id: "inv-1", venceEn: en(3600))
        XCTAssertEqual(compra.sesionInvitadoVigente(ahora: ahora), "inv-1")
        compra.guardarSesionInvitado(id: "inv-2", venceEn: en(30))
        XCTAssertNil(compra.sesionInvitadoVigente(ahora: ahora))
        compra.guardarSesionInvitado(id: "inv-3", venceEn: nil)
        XCTAssertNil(compra.sesionInvitadoVigente(ahora: ahora))
    }

    func testElPaseDeLaFilaSeGuardaPorEventoYSeBorra() {
        let memoria = AlmacenMemoria()
        let compra = AlmacenCompra(almacen: memoria)
        compra.guardarPase(eventId: "ev1", pase: "p1")
        compra.guardarPase(eventId: "ev2", pase: "p2")
        XCTAssertEqual(compra.pase(eventId: "ev1"), "p1")
        compra.borrarPase(eventId: "ev1")
        XCTAssertNil(compra.pase(eventId: "ev1"))
        compra.borrarTodo()
        XCTAssertNil(compra.pase(eventId: "ev2"))
        XCTAssertTrue(memoria.claves.isEmpty, "no debe quedar ninguna clave: \(memoria.claves)")
    }
}
