import XCTest
@testable import BlackTicket

// Correcciones del 21-12-2026 en la taquilla: la venta mixta del Corte dice «Mixto» (el API la marca CASH), y el botón de
// confirmar dice qué falta en vez de quedar apagado sin motivo. Lógica pura: no dibuja nada.

@MainActor
final class TaquillaVentaMixtaTests: XCTestCase {

    private func venta(_ extra: String, metodo: String = "CASH") throws -> TaquillaVentaReciente {
        let base = "{\"orderId\":\"o-1\",\"publicId\":\"ORD7K2\",\"eventTitle\":\"Final\",\"total\":500,\"paymentMethod\":\"\(metodo)\",\"quantity\":1"
        return try JSONDecoder().decode(TaquillaVentaReciente.self, from: Data((base + extra + "}").utf8))
    }

    func testUnaVentaEnEfectivoSigueDiciendoEfectivo() throws {
        let v = try venta("")
        XCTAssertEqual(v.etiquetaMetodo, "Efectivo")
        XCTAssertFalse(v.esMixto)
    }

    func testPaymentPartsConEfectivoYTarjetaEsMixto() throws {
        let v = try venta(#","paymentParts":[{"method":"CASH","amount":50},{"method":"card","amount":450}]"#)
        XCTAssertEqual(v.partes.count, 2)
        XCTAssertTrue(v.esMixto)
        XCTAssertEqual(v.etiquetaMetodo, "Mixto")
    }

    func testPaymentPartsSoloEfectivoNoEsMixto() throws {
        let v = try venta(#","paymentParts":[{"method":"CASH","amount":500}]"#)
        XCTAssertFalse(v.esMixto)
        XCTAssertEqual(v.etiquetaMetodo, "Efectivo")
    }

    func testSiElServidorMandaPartesMandaElServidor() throws {
        // Una sola parte con todo el total: no es mixta aunque esta caja la haya marcado antes.
        var una = try venta(#","paymentParts":[{"method":"CASH","amount":500}]"#)
        una.mixtoLocal = true
        XCTAssertFalse(una.esMixto)
        XCTAssertEqual(una.etiquetaMetodo, "Efectivo")
        // Una venta con tarjeta y efectivo es mixta sin necesitar la marca local.
        let dos = try venta(#","paymentParts":[{"method":"CASH","amount":50},{"method":"CARD","amount":450}]"#)
        XCTAssertFalse(dos.mixtoLocal)
        XCTAssertTrue(dos.esMixto)
    }

    func testLaCortesiaNuncaEsMixta() throws {
        var v = try venta(#","isComp":true"#)
        v.mixtoLocal = true
        XCTAssertEqual(v.etiquetaMetodo, "Cortesía")
        XCTAssertFalse(v.esMixto)
    }

    func testLaMarcaDeEstaCajaVuelveMixtaUnaOrdenCASH() throws {
        var v = try venta("")
        v.mixtoLocal = true
        XCTAssertEqual(v.etiquetaMetodo, "Mixto")
    }

    func testElAlmacenMarcaSoloLaOrdenMixta() throws {
        let suite = "TaquillaMixtoYBotonTests.almacen"
        let defaults = UserDefaults(suiteName: suite) ?? UserDefaults.standard
        defaults.removePersistentDomain(forName: suite)
        let almacen = TaquillaAlmacen(defaults: defaults)
        almacen.guardarMixto(orderId: "o-1")
        XCTAssertTrue(almacen.esMixto(orderId: "o-1"))
        XCTAssertFalse(almacen.esMixto(orderId: "o-2"))
        let uno = try venta("")
        var dos = try venta("")
        dos = TaquillaVentaReciente(
            id: "o-2", folio: dos.folio, funcion: dos.funcion, total: dos.total, metodo: "CASH", boletos: 1, creada: nil, cortesia: false
        )
        let marcadas = almacen.conMixtoLocal([uno, dos])
        XCTAssertEqual(marcadas.map { (v: TaquillaVentaReciente) -> String? in v.etiquetaMetodo }, ["Mixto", "Efectivo"])
    }
}

@MainActor
final class TaquillaReciboMixtoTests: XCTestCase {

    private func recibo(metodo: String, mixtoLocal: Bool) throws -> TaquillaRecibo {
        let texto = "{\"orderId\":\"o-1\",\"publicId\":\"ORD7K2\",\"total\":500,\"paymentMethod\":\"\(metodo)\"}"
        var r = try JSONDecoder().decode(TaquillaRecibo.self, from: Data(texto.utf8))
        r.mixtoLocal = mixtoLocal
        return r
    }

    func testElReciboDeUnaOrdenCASHMarcadaMixtaDiceMixto() throws {
        XCTAssertEqual(try recibo(metodo: "CASH", mixtoLocal: true).etiquetaMetodo, "Mixto")
        XCTAssertEqual(try recibo(metodo: "CASH", mixtoLocal: false).etiquetaMetodo, "Efectivo")
        XCTAssertEqual(try recibo(metodo: "MIXED", mixtoLocal: false).etiquetaMetodo, "Mixto")
    }

    func testLaMarcaMixtaNoCambiaTarjetaNiCortesia() throws {
        XCTAssertEqual(try recibo(metodo: "CARD", mixtoLocal: true).etiquetaMetodo, "Tarjeta")
        XCTAssertEqual(try recibo(metodo: "COMP", mixtoLocal: true).etiquetaMetodo, "Cortesía")
    }
}

@MainActor
final class TaquillaFaltaEnElBotonTests: XCTestCase {

    func testEfectivoExactoNoPideNada() {
        XCTAssertNil(TaquillaFaltaEnElBoton.titulo(
            metodo: .efectivo, total: 500, recibidoTexto: "", otroMonto: false, efectivoMixtoTexto: ""
        ))
    }

    func testOtroMontoSinEscribirDiceQueEscriba() {
        XCTAssertEqual(
            TaquillaFaltaEnElBoton.titulo(metodo: .efectivo, total: 500, recibidoTexto: "", otroMonto: true, efectivoMixtoTexto: ""),
            "Escribe cuánto recibes"
        )
    }

    func testOtroMontoCortoDiceCuantoFalta() {
        let t = TaquillaFaltaEnElBoton.titulo(metodo: .efectivo, total: 500, recibidoTexto: "300", otroMonto: true, efectivoMixtoTexto: "")
        XCTAssertEqual(t, "Faltan " + Formato.moneda(200))
    }

    func testOtroMontoSuficienteNoPideNada() {
        XCTAssertNil(TaquillaFaltaEnElBoton.titulo(
            metodo: .efectivo, total: 500, recibidoTexto: "1000", otroMonto: true, efectivoMixtoTexto: ""
        ))
    }

    func testMixtoSinEfectivoYConTodoEnEfectivo() {
        XCTAssertEqual(
            TaquillaFaltaEnElBoton.titulo(metodo: .mixto, total: 500, recibidoTexto: "", otroMonto: false, efectivoMixtoTexto: ""),
            "Escribe cuánto paga en efectivo"
        )
        XCTAssertEqual(
            TaquillaFaltaEnElBoton.titulo(metodo: .mixto, total: 500, recibidoTexto: "", otroMonto: false, efectivoMixtoTexto: "500"),
            "Si todo es efectivo, elige Efectivo"
        )
        XCTAssertNil(TaquillaFaltaEnElBoton.titulo(
            metodo: .mixto, total: 500, recibidoTexto: "", otroMonto: false, efectivoMixtoTexto: "50"
        ))
    }

    func testTarjetaYCortesiaNoPidenNada() {
        XCTAssertNil(TaquillaFaltaEnElBoton.titulo(
            metodo: .tarjeta, total: 500, recibidoTexto: "", otroMonto: true, efectivoMixtoTexto: ""
        ))
        XCTAssertNil(TaquillaFaltaEnElBoton.titulo(
            metodo: .cortesia, total: 0, recibidoTexto: "", otroMonto: true, efectivoMixtoTexto: ""
        ))
    }
}

// MARK: La hora del evento en la zona de su recinto (Taquilla, Puerta y Promotor)

@MainActor
final class HoraDelEventoEnEquiposTests: XCTestCase {

    private let inicio = "2026-12-12T03:00:00.000Z"

    private func decodificar<T: Decodable>(_ tipo: T.Type, _ texto: String) throws -> T {
        return try JSONDecoder().decode(tipo, from: Data(texto.utf8))
    }

    func testLaFuncionDeTaquillaSinZonaDiceLaHoraDeMexicoSinNota() throws {
        let f = try decodificar(TaquillaFuncion.self, "{\"id\":\"e1\",\"title\":\"Final\",\"startsAt\":\"\(inicio)\",\"venue\":{\"name\":\"Arena\"}}")
        XCTAssertNil(f.zona)
        XCTAssertFalse(f.detalle.contains("hora de"))
        XCTAssertTrue(f.detalle.contains("Arena"))
    }

    func testLaFuncionDeTaquillaConZonaDeCancunDiceSuHoraYLaNota() throws {
        let f = try decodificar(
            TaquillaFuncion.self,
            "{\"id\":\"e1\",\"title\":\"Final\",\"startsAt\":\"\(inicio)\",\"timezone\":\"America/Cancun\",\"venue\":{\"name\":\"Arena\"}}"
        )
        XCTAssertEqual(f.zona, "America/Cancun")
        XCTAssertTrue(f.detalle.contains("hora de Cancún"))
        let mexico = try decodificar(TaquillaFuncion.self, "{\"id\":\"e1\",\"title\":\"Final\",\"startsAt\":\"\(inicio)\"}")
        XCTAssertNotEqual(f.detalle, mexico.detalle)
    }

    func testLaZonaDelRecintoValeSiElEventoNoTraeLaSuya() throws {
        let f = try decodificar(
            TaquillaFuncion.self,
            "{\"id\":\"e1\",\"title\":\"Final\",\"startsAt\":\"\(inicio)\",\"venue\":{\"name\":\"Arena\",\"timezone\":\"America/Tijuana\"}}"
        )
        XCTAssertEqual(f.zona, "America/Tijuana")
        XCTAssertTrue(f.detalle.contains("hora de Tijuana"))
    }

    func testUnaZonaQueNoExisteCaeEnMexico() throws {
        let f = try decodificar(
            TaquillaFuncion.self, "{\"id\":\"e1\",\"title\":\"Final\",\"startsAt\":\"\(inicio)\",\"timezone\":\"No/Existe\"}"
        )
        XCTAssertFalse(f.detalle.contains("hora de"))
    }

    func testLaFuncionDePuertaTambienLeeLaZona() throws {
        let f = try decodificar(
            PuertaFuncion.self,
            "{\"id\":\"e1\",\"title\":\"Final\",\"startsAt\":\"\(inicio)\",\"venue\":{\"name\":\"Arena\",\"timezone\":\"America/Cancun\"}}"
        )
        XCTAssertEqual(f.zona, "America/Cancun")
        XCTAssertTrue(f.detalle.contains("hora de Cancún"))
        let sin = try decodificar(PuertaFuncion.self, "{\"id\":\"e1\",\"title\":\"Final\",\"startsAt\":\"\(inicio)\"}")
        XCTAssertNil(sin.zona)
        XCTAssertFalse(sin.detalle.contains("hora de"))
    }

    func testElEventoDelPromotorLeeLaZonaDelEventoOLaDeSuSede() throws {
        let propia = try decodificar(
            PromotorEvento.self, "{\"id\":\"e1\",\"title\":\"Final\",\"startsAt\":\"\(inicio)\",\"timezone\":\"America/Cancun\"}"
        )
        XCTAssertEqual(propia.zona, "America/Cancun")
        let deSede = try decodificar(
            PromotorEvento.self,
            "{\"id\":\"e1\",\"title\":\"Final\",\"startsAt\":\"\(inicio)\",\"venue\":{\"name\":\"Arena\",\"city\":\"Tijuana\",\"timezone\":\"America/Tijuana\"}}"
        )
        XCTAssertEqual(deSede.zona, "America/Tijuana")
        let sin = try decodificar(PromotorEvento.self, "{\"id\":\"e1\",\"title\":\"Final\",\"startsAt\":\"\(inicio)\"}")
        XCTAssertNil(sin.zona)
    }

    func testLaLineaDelEventoDelCobroDiceLaNotaSoloFueraDeMexico() {
        let cancun = V4TaqFormato.fechaHoraDelEvento(inicio, zonaId: "America/Cancun")
        XCTAssertTrue(cancun.hasSuffix("hora de Cancún"))
        let mexico = V4TaqFormato.fechaHoraDelEvento(inicio, zonaId: nil)
        XCTAssertFalse(mexico.contains("hora de"))
        XCTAssertEqual(V4TaqFormato.fechaHoraDelEvento(nil, zonaId: "America/Cancun"), "Fecha por confirmar")
    }
}
