import XCTest
@testable import BlackTicket

/// Las decisiones de Guardados y Mis compras (láminas 147–150): la etiqueta de cada evento, lo que pide algo, «En curso» y el recibo.
final class CuentaMaquetaTests: XCTestCase {

    /// Jueves 18 de febrero de 2027, 12:00 en la Ciudad de México.
    private let ahora: Date = Formato.fecha("2027-02-18T18:00:00.000Z") ?? Date(timeIntervalSince1970: 0)

    private func guardado(estado: String? = "PUBLISHED", inicio: String? = "2027-03-06T02:00:00.000Z") -> Guardado {
        Guardado(eventId: "e", slug: "e", titulo: "T", imagen: nil, inicio: inicio, estado: estado, recinto: nil, ciudad: nil, guardadoEn: nil)
    }

    private func evento(id: String = "ev", cancelado: Bool = false, inicio: String = "2027-02-28T02:00:00.000Z") -> EventoDeCompra {
        EventoDeCompra(
            id: id, titulo: "Noche de Stand Up", slug: "stand-up", inicio: inicio,
            estado: cancelado ? "CANCELLED" : "PUBLISHED", motivoDeCancelacion: nil, recinto: nil, ciudad: nil
        )
    }

    private func compra(
        folio: String = "F1", crudo: String = "COMPLETED", estado: EstadoDeCompra = .pagada, total: Double = 1160,
        metodo: String = "CARD", vence: String? = nil, boletos: Int = 2, evento: EventoDeCompra? = nil,
        reembolsos: [ReembolsoDeCompra] = []
    ) -> Compra {
        Compra(
            folio: folio, estadoCrudo: crudo, estado: estado, total: total, moneda: "MXN", metodo: metodo,
            creadaEn: "2027-02-18T16:00:00.000Z", venceEn: vence, boletos: boletos, evento: evento, reembolsos: reembolsos,
            diasDeLiquidacion: 5, diasDeBanco: 5
        )
    }

    private func reembolso(estado: String = "PENDING", clabe: String? = nil) -> ReembolsoDeCompra {
        ReembolsoDeCompra(
            id: "r1", monto: 1160, estado: estado, motivo: nil, solicitadoEn: nil, procesadoEn: nil, clabe: clabe, titular: nil
        )
    }

    // MARK: Guardados

    func testLaEtiquetaDiceCuandoAbreLaVenta() {
        let lunes = VentaDeGuardado(abreVenta: "2027-02-22T16:00:00.000Z", desde: 812)
        XCTAssertEqual(
            CuentaMaqueta.insigniaDeGuardado(guardado(), venta: lunes, ahora: ahora),
            InsigniaDeCuenta(texto: "Abre lun 22 feb · 10:00", tono: .oro)
        )
        let hoy = VentaDeGuardado(abreVenta: "2027-02-19T00:00:00.000Z")
        XCTAssertEqual(CuentaMaqueta.insigniaDeGuardado(guardado(), venta: hoy, ahora: ahora)?.texto, "Abre hoy 18:00")
        let manana = VentaDeGuardado(abreVenta: "2027-02-19T16:00:00.000Z")
        XCTAssertEqual(CuentaMaqueta.insigniaDeGuardado(guardado(), venta: manana, ahora: ahora)?.texto, "Abre mañana 10:00")
    }

    func testConLaVentaAbiertaDiceAgotadoOElPrecio() {
        let agotado = VentaDeGuardado(abreVenta: "2027-02-01T16:00:00.000Z", desde: 812, agotado: true)
        XCTAssertEqual(
            CuentaMaqueta.insigniaDeGuardado(guardado(), venta: agotado, ahora: ahora),
            InsigniaDeCuenta(texto: "Agotado", tono: .gris)
        )
        let enVenta = VentaDeGuardado(desde: 812)
        XCTAssertEqual(
            CuentaMaqueta.insigniaDeGuardado(guardado(), venta: enVenta, ahora: ahora),
            InsigniaDeCuenta(texto: "Desde $812.00", tono: .info)
        )
        XCTAssertNil(CuentaMaqueta.insigniaDeGuardado(guardado(), venta: VentaDeGuardado(), ahora: ahora), "sin precio no se inventa")
        XCTAssertNil(CuentaMaqueta.insigniaDeGuardado(guardado(), venta: nil, ahora: ahora), "sin ficha no hay etiqueta")
    }

    func testLoCanceladoYLoPasadoMandanSobreLaVenta() {
        let venta = VentaDeGuardado(desde: 812)
        let cancelado = guardado(estado: "CANCELLED")
        XCTAssertEqual(CuentaMaqueta.insigniaDeGuardado(cancelado, venta: venta, ahora: ahora)?.texto, "Cancelado")
        XCTAssertFalse(CuentaMaqueta.necesitaVenta(cancelado, ahora: ahora))
        XCTAssertTrue(CuentaMaqueta.seApaga(cancelado, venta: nil, ahora: ahora))
        let pasado = guardado(inicio: "2027-02-01T02:00:00.000Z")
        XCTAssertEqual(CuentaMaqueta.insigniaDeGuardado(pasado, venta: venta, ahora: ahora)?.texto, "Ya pasó")
        XCTAssertFalse(CuentaMaqueta.seApaga(guardado(), venta: venta, ahora: ahora))
    }

    func testLaListaDeGuardadosYaTraeLaVenta() {
        let datos = Data("""
        {"items":[
          {"eventId":"a","event":{"status":"PUBLISHED","salesStartAt":"2027-02-22T16:00:00.000Z","minPriceAllIn":812,"soldOut":false}},
          {"eventId":"b","event":{"status":"PUBLISHED","salesStartAt":null,"minPriceAllIn":null,"soldOut":true}},
          {"eventId":"c","event":{"status":"PUBLISHED"}}
        ]}
        """.utf8)
        let ventas = CuentaMaqueta.ventasDeLaLista(datos)
        XCTAssertEqual(ventas["a"], VentaDeGuardado(abreVenta: "2027-02-22T16:00:00.000Z", desde: 812))
        XCTAssertEqual(ventas["b"], VentaDeGuardado(agotado: true))
        XCTAssertNil(ventas["c"], "un servidor sin estos campos: se pide la ficha")
        XCTAssertTrue(CuentaMaqueta.ventasDeLaLista(Data("[]".utf8)).isEmpty)
    }

    // MARK: Mis compras

    func testArribaVaPrimeroLaCuentaQueFaltaYLuegoElPago() {
        let cuenta = compra(
            folio: "OXXO", crudo: "PENDING_REFUND", estado: .reembolsoEnCurso, metodo: "OXXO",
            evento: evento(id: "standup", cancelado: true), reembolsos: [reembolso()]
        )
        let pago = compra(
            folio: "PAGO", crudo: "FAILED", estado: .fallida, vence: "2027-02-18T18:10:00.000Z", evento: evento(id: "jazz")
        )
        let pendientes = CuentaMaqueta.pendientes([cuenta, pago], ahora: ahora)
        XCTAssertEqual(pendientes.map { $0.folio }, ["OXXO", "PAGO"])
        XCTAssertEqual(pendientes[1].accion, .terminarPago)
        XCTAssertEqual(pendientes[1].titulo, "El banco rechazó el pago")
        XCTAssertEqual(pendientes[0].accion, .darCuenta(reembolsoId: "r1"))
        XCTAssertEqual(
            pendientes[0].detalle,
            "«Noche de Stand Up» se canceló. Danos una CLABE a tu nombre y te devolvemos $1,160.00."
        )
    }

    func testUnPagoYaResueltoOVencidoNoPideNada() {
        let pagada = compra(folio: "NUEVA", evento: evento(id: "jazz"))
        let vieja = compra(folio: "VIEJA", crudo: "FAILED", estado: .fallida, vence: "2027-02-18T18:10:00.000Z", evento: evento(id: "jazz"))
        XCTAssertTrue(CuentaMaqueta.pendientes([pagada, vieja], ahora: ahora).isEmpty)
        let vencida = compra(crudo: "FAILED", estado: .fallida, vence: "2027-02-18T17:00:00.000Z", evento: evento())
        XCTAssertTrue(CuentaMaqueta.pendientes([vencida], ahora: ahora).isEmpty)
    }

    func testEnCursoEsLoQueViene() {
        XCTAssertTrue(CuentaMaqueta.enCurso(compra(evento: evento()), ahora: ahora))
        let pasada = compra(evento: evento(inicio: "2027-01-10T02:00:00.000Z"))
        XCTAssertFalse(CuentaMaqueta.enCurso(pasada, ahora: ahora))
        XCTAssertFalse(CuentaMaqueta.enCurso(compra(evento: evento(cancelado: true)), ahora: ahora))
        let enCamino = compra(
            crudo: "PENDING_REFUND", estado: .reembolsoEnCurso, evento: evento(cancelado: true), reembolsos: [reembolso()]
        )
        XCTAssertTrue(CuentaMaqueta.enCurso(enCamino, ahora: ahora), "con tarjeta el dinero va en camino")
        let parcial = compra(evento: evento(), reembolsos: [reembolso()])
        XCTAssertEqual(CuentaMaqueta.insignia(parcial, ahora: ahora), InsigniaDeCuenta(texto: "Pagada", tono: .ok))
        XCTAssertEqual(CuentaMaqueta.subtituloDeFila(parcial, ahora: ahora), "2 boletos · Reembolso de $1,160.00 en camino")
        let sinCuenta = compra(crudo: "PENDING_REFUND", estado: .reembolsoEnCurso, metodo: "OXXO", reembolsos: [reembolso()])
        XCTAssertFalse(CuentaMaqueta.enCurso(sinCuenta, ahora: ahora), "lo que falta de cuenta se ve arriba y en el historial")
        XCTAssertEqual(CuentaMaqueta.insignia(sinCuenta, ahora: ahora), InsigniaDeCuenta(texto: "Falta tu cuenta", tono: .aviso))
    }

    func testLaFilaDiceQuePasoYCuantoSeCobro() {
        let pagada = compra(evento: evento())
        XCTAssertEqual(CuentaMaqueta.subtituloDeFila(pagada, ahora: ahora), "2 boletos · sáb 27 feb")
        XCTAssertEqual(CuentaMaqueta.insignia(pagada, ahora: ahora), InsigniaDeCuenta(texto: "Pagada", tono: .ok))
        XCTAssertEqual(CuentaMaqueta.montoDeFila(pagada, ahora: ahora), 1160, accuracy: 0.001)

        let rechazada = compra(crudo: "FAILED", estado: .fallida, vence: "2027-02-18T17:00:00.000Z", boletos: 1, evento: evento())
        XCTAssertEqual(CuentaMaqueta.subtituloDeFila(rechazada, ahora: ahora), "1 boleto · El banco rechazó el pago")
        XCTAssertEqual(CuentaMaqueta.insignia(rechazada, ahora: ahora), InsigniaDeCuenta(texto: "No te cobramos", tono: .gris))
        XCTAssertEqual(CuentaMaqueta.montoDeFila(rechazada, ahora: ahora), 0, accuracy: 0.001)

        let cancelada = compra(evento: evento(cancelado: true))
        XCTAssertEqual(CuentaMaqueta.subtituloDeFila(cancelada, ahora: ahora), "2 boletos · El evento se canceló")
        XCTAssertEqual(CuentaMaqueta.subtituloDeDetalle(cancelada, ahora: ahora), "Comprada el jue 18 feb · Tarjeta")
    }

    // MARK: Recibo

    func testLosLugaresSeJuntanPorSeccionYFila() {
        let asientos = [
            AsientoDeCompra(seccion: "Platea baja", fila: "F", numero: "12"),
            AsientoDeCompra(seccion: "Platea baja", fila: "F", numero: "11"),
            AsientoDeCompra(seccion: "Balcón", fila: "Fila 2", numero: "10"),
            AsientoDeCompra(seccion: "Balcón", fila: "Fila 2", numero: "9"),
        ]
        XCTAssertEqual(CuentaMaqueta.lugares(asientos), ["Platea baja · Fila F · 11 y 12", "Balcón · Fila 2 · 9 y 10"])
        let general = [AsientoDeCompra(seccion: "Pista", fila: "GENERAL", numero: "41")]
        XCTAssertEqual(CuentaMaqueta.lugares(general), ["Pista"], "admisión general no tiene fila ni asiento")
        XCTAssertEqual(CuentaMaqueta.enLista(["3", "4", "5"]), "3, 4 y 5")
    }

    func testElDesgloseQueCuadraSeEnsena() {
        let extra = ExtraDeCompra(
            subtotal: 3000, cargos: 300, impuestos: 48, descuento: 0,
            asientos: [
                AsientoDeCompra(seccion: "Platea baja", fila: "F", numero: "11"),
                AsientoDeCompra(seccion: "Platea baja", fila: "F", numero: "12"),
            ]
        )
        let recibo = CuentaMaqueta.recibo(compra(total: 3348), extra: extra, ahora: ahora)
        XCTAssertEqual(recibo.lineas.map { $0.titulo }, ["2 × Platea baja · Fila F · 11 y 12", "Cargo por servicio", "IVA"])
        XCTAssertEqual(recibo.lineas.compactMap { $0.monto }, [3000, 300, 48])
        XCTAssertEqual(recibo.etiquetaDelTotal, "Total pagado")
        XCTAssertNil(recibo.nota)
    }

    func testElIvaIncluidoSeDiceSinSumarloDosVeces() {
        let extra = ExtraDeCompra(subtotal: 1000, cargos: 100, impuestos: 137.93)
        let recibo = CuentaMaqueta.recibo(compra(total: 1100), extra: extra, ahora: ahora)
        XCTAssertEqual(recibo.lineas.map { $0.titulo }, ["2 boletos", "Cargo por servicio"])
        XCTAssertEqual(recibo.nota, "Incluye $137.93 de IVA.")
    }

    func testElDescuentoRestaUnaSolaVez() {
        let extra = ExtraDeCompra(subtotal: 1000, cargos: 0, impuestos: 0, descuento: 200)
        let recibo = CuentaMaqueta.recibo(compra(total: 800), extra: extra, ahora: ahora)
        XCTAssertEqual(recibo.lineas.map { $0.titulo }, ["2 boletos", "Descuento"])
        XCTAssertEqual(recibo.lineas.compactMap { $0.monto }, [1000, -200])
    }

    func testSiNoCuadraNoSeInventanImportes() {
        let raro = ExtraDeCompra(subtotal: 500, cargos: 10, impuestos: 0)
        for extra in [raro, nil] as [ExtraDeCompra?] {
            let recibo = CuentaMaqueta.recibo(compra(total: 1160), extra: extra, ahora: ahora)
            XCTAssertEqual(recibo.lineas.count, 1)
            XCTAssertNil(recibo.lineas.first?.monto)
            XCTAssertEqual(recibo.total, 1160, accuracy: 0.001)
        }
    }

    func testDeLaListaSeLeenImagenDesgloseYLugares() {
        let datos = Data("""
        [{"publicId":"BT-1","subtotal":"3000.00","fees":300,"taxAmount":"48.00","discountAmount":"0",
          "event":{"image":"/img/obra.jpg"},
          "items":[{"quantity":2,"tickets":[{"section":"Platea","row":"F","seatNumber":"11"},{"section":"Platea","row":"F","seatNumber":12}]}]},
         {"sinFolio":true}]
        """.utf8)
        let extras = ExtraDeCompraParser.extras(datos)
        XCTAssertEqual(extras.count, 1)
        XCTAssertEqual(extras["BT-1"]?.imagen, "/img/obra.jpg")
        XCTAssertEqual(extras["BT-1"]?.subtotal, 3000)
        XCTAssertEqual(extras["BT-1"]?.cargos, 300)
        XCTAssertEqual(extras["BT-1"]?.impuestos, 48)
        XCTAssertEqual(extras["BT-1"]?.asientos.map { $0.numero }, ["11", "12"])
        XCTAssertTrue(ExtraDeCompraParser.extras(Data("{}".utf8)).isEmpty)
    }
}
