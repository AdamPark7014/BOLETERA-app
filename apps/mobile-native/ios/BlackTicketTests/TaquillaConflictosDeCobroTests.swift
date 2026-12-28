import XCTest

@testable import BlackTicket

// Los tres 409 del cobro de taquilla (21-12-2026): ORDER_TOTAL_CHANGED, SETTLEMENT_REFUND_REQUIRED y ORDER_FAILED, y el
// `expectedTotal` que los provoca. Contra el API inventado (`ProtocoloFalso`): no sale ninguna petición real ni se cobra nada.
// Los textos son los de `packages/shared/src/checkout-conflict.ts` (web y Android).

private let cuerpoTotalCambio = #"{"statusCode":409,"code":"ORDER_TOTAL_CHANGED","message":"El total cambió de $500.00 a $575.00. Confírmalo para continuar.","expectedTotal":500,"total":"575","currency":"MXN"}"#
private let cuerpoPorDevolver = #"{"statusCode":409,"code":"SETTLEMENT_REFUND_REQUIRED","message":"No se pudieron emitir los boletos. Devuelve $500.00 en efectivo al cliente.","publicId":"BT-12","refundAmount":500,"currency":"MXN","paymentMethod":"CASH","reason":"seat_lost"}"#
private let cuerpoFallida = #"{"statusCode":409,"code":"ORDER_FAILED","message":"La venta BT-9 no se completó. Vuelve a intentarlo desde el inicio.","publicId":"BT-9"}"#
private let cuerpoEnProceso = #"{"statusCode":409,"code":"ORDER_PENDING","message":"La venta BT-7 sigue en proceso. Se volverá a intentar.","publicId":"BT-7"}"#
private let cuerpoVentaPorDevolver = #"{"statusCode":409,"code":"VENTA_POR_DEVOLVER","message":"Esa venta quedó por devolver."}"#
private let cuerpoVentaAnulada = #"{"statusCode":409,"code":"VENTA_ANULADA","message":"Esa venta se anuló."}"#
private let cuerpoVentaDevuelta = #"{"statusCode":409,"code":"VENTA_DEVUELTA","message":"Esa venta ya se devolvió."}"#
/// Lo que contesta un API sin la ruta de ventas de caja.
private let sinLaRutaDeVentas = #"{"statusCode":404,"message":"Cannot GET /api/v1/taquilla/ventas","error":"Not Found"}"#
private let cobroListo = #"{"orderId":"ord-1","publicId":"BT-1","total":500,"quantity":1,"paymentMethod":"CASH"}"#
private let cobroListo575 = #"{"orderId":"ord-1","publicId":"BT-1","total":575,"quantity":1,"paymentMethod":"CASH"}"#

/// Lo que contesta el API inventado a una ruta, en orden; la última respuesta se repite. Una clase aparte (y no el `self` de la
/// prueba) porque `ProtocoloFalso` la llama desde otro hilo.
private final class GuionDeRespuestas: @unchecked Sendable {
    private let cerrojo = NSLock()
    private var respuestas: [(codigo: Int, cuerpo: String)] = []
    private var llamadas = 0

    func poner(_ nuevas: [(codigo: Int, cuerpo: String)]) {
        cerrojo.lock(); defer { cerrojo.unlock() }
        respuestas = nuevas
        llamadas = 0
    }

    func siguiente() -> (codigo: Int, cuerpo: String) {
        cerrojo.lock(); defer { cerrojo.unlock() }
        let i: Int = min(llamadas, max(0, respuestas.count - 1))
        llamadas += 1
        if respuestas.isEmpty { return (codigo: 500, cuerpo: "{}") }
        return respuestas[i]
    }

    var cantidad: Int {
        cerrojo.lock(); defer { cerrojo.unlock() }
        return llamadas
    }
}

/// El reloj de la cola en las pruebas: se adelanta a mano para no esperar los reintentos espaciados.
private final class RelojDePrueba: @unchecked Sendable {
    var ahora: Double
    init(_ inicio: Double) { ahora = inicio }
}

/// Las claves de la caja que viven en `UserDefaults.standard` (cola, avisos de cobro y devoluciones): cada prueba empieza sin ellas.
private func limpiarClavesDeLaCaja() {
    for clave in ["taquilla.cola.u1", "taquilla.incidentes.u1", "taquilla.devoluciones.u1"] {
        UserDefaults.standard.removeObject(forKey: clave)
    }
}

private func error409(_ cuerpo: String) -> ApiError {
    return ApiError.desde(codigo: 409, cuerpo: Data(cuerpo.utf8))
}

private func venta(metodo: TaquillaMetodoPago = .efectivo, efectivoMixto: Double? = nil) -> TaquillaVenta {
    var v = TaquillaVenta(eventId: "e1", offerId: "o1", cantidad: 1, metodo: metodo, tipos: [:])
    v.efectivoMixto = efectivoMixto
    return v
}

// MARK: Lectura del 409 y textos (lógica pura)

final class TaquillaConflictosLecturaTests: XCTestCase {

    func testLosTresCodigosSeLeenDelCuerpo() {
        let total = TaquillaConflictoDeCobro.desde(error409(cuerpoTotalCambio))
        XCTAssertEqual(total?.tipo, .totalCambio)
        XCTAssertEqual(total?.esperado, 500)
        XCTAssertEqual(total?.total, 575, "El total llega como texto y se lee igual")
        XCTAssertEqual(total?.diferencia, 75)

        let devolver = TaquillaConflictoDeCobro.desde(error409(cuerpoPorDevolver))
        XCTAssertEqual(devolver?.tipo, .porDevolver)
        XCTAssertEqual(devolver?.monto, 500)
        XCTAssertEqual(devolver?.folio, "BT-12")
        XCTAssertEqual(devolver?.metodo, "CASH")
        XCTAssertEqual(devolver?.motivo, "seat_lost")

        let fallida = TaquillaConflictoDeCobro.desde(error409(cuerpoFallida))
        XCTAssertEqual(fallida?.tipo, .ventaFallida)
        XCTAssertEqual(fallida?.folio, "BT-9")
    }

    func testOrderPendingSeLeeComoVentaEnProcesoYNuncaDiceDevolverNiCobrar() {
        let delCuerpo = TaquillaConflictoDeCobro.desde(error409(cuerpoEnProceso))
        XCTAssertEqual(delCuerpo?.tipo, .enProceso)
        XCTAssertEqual(delCuerpo?.folio, "BT-7")
        XCTAssertEqual(TaquillaConflictoDeCobro.desde(cuerpo: ["code": "ORDER_PENDING", "publicId": "BT-7"])?.tipo, .enProceso)
        // Sin `failures` se reconoce por el texto del servidor.
        XCTAssertEqual(
            TaquillaConflictoDeCobro.desde(texto: "La venta BT-7 sigue en proceso. Se volverá a intentar.")?.tipo, .enProceso
        )
        let consejo = TaquillaTextosConflicto.consejoPorRevisar(delCuerpo, monto: 500)
        XCTAssertEqual(
            consejo, "La venta sigue en proceso. No devuelvas el dinero ni cobres otra vez: se vuelve a enviar sola."
        )
        XCTAssertFalse(consejo.contains("Avisa a tu supervisor"))
        XCTAssertEqual(TaquillaTextosConflicto.accionPorRevisar(delCuerpo), "Reintentar ahora")
        XCTAssertEqual(
            TaquillaTextosConflicto.ayudaDelCortePorRevisar(enProceso: 0, total: 2), TaquillaTextosConflicto.ayudaPorRevisar
        )
        XCTAssertEqual(
            TaquillaTextosConflicto.ayudaDelCortePorRevisar(enProceso: 2, total: 2), TaquillaTextosConflicto.ayudaEnProceso
        )
        XCTAssertTrue(TaquillaTextosConflicto.ayudaEnProceso.contains("no devuelvas ni cobres otra vez"))
        // Una mezcla no dice «no se envían solas»: las que siguen en proceso sí.
        let mezclada = TaquillaTextosConflicto.ayudaDelCortePorRevisar(enProceso: 1, total: 2)
        XCTAssertEqual(mezclada, TaquillaTextosConflicto.ayudaMezclada)
        XCTAssertTrue(mezclada.contains("se envían solas"))
        XCTAssertFalse(mezclada.contains("ni se envían solas"))
    }

    func testElAvisoDeCerrarConSupervisorDiceQueQuedanPorRevisar() {
        XCTAssertEqual(
            TaquillaTextosConflicto.avisoCierreConSupervisor(cantidad: 1),
            "Hay 1 venta todavía en proceso en el servidor. Un supervisor puede cerrar con su PIN: quedan «Por revisar»."
        )
        XCTAssertTrue(TaquillaTextosConflicto.avisoCierreConSupervisor(cantidad: 3).contains("3 ventas todavía en proceso"))
    }

    func testSoloUn409ConUnCodigoConocidoEsDeEsteContrato() {
        XCTAssertNil(TaquillaConflictoDeCobro.desde(ApiError.desde(codigo: 400, cuerpo: Data(cuerpoFallida.utf8))))
        XCTAssertNil(TaquillaConflictoDeCobro.desde(error409(#"{"statusCode":409,"code":"OTRO","message":"x"}"#)))
        XCTAssertNil(TaquillaConflictoDeCobro.desde(error409(#"{"statusCode":409,"message":"Eso ya no está disponible."}"#)))
        XCTAssertNil(TaquillaConflictoDeCobro.desde(ApiError.sinConexion))
        // Sin cifras que sirvan no se enseña «$0.00»: cae al mensaje del servidor.
        XCTAssertNil(TaquillaConflictoDeCobro.desde(error409(#"{"code":"ORDER_TOTAL_CHANGED","expectedTotal":10}"#)))
    }

    func testPorDevolverSinCifraUsaLoQueValiaLaVentaPeroUnaCortesiaNoDevuelveNada() {
        let sinCifra = error409(#"{"code":"SETTLEMENT_REFUND_REQUIRED","publicId":"BT-3","message":"x"}"#)
        XCTAssertEqual(TaquillaConflictoDeCobro.desde(sinCifra, totalPorOmision: 500)?.monto, 500)
        XCTAssertNil(TaquillaConflictoDeCobro.desde(sinCifra, totalPorOmision: nil))
        // Una cortesía: el servidor manda importe cero. No hay dinero que devolver: la venta no se completó y se empieza de nuevo.
        let cortesia = error409(#"{"code":"SETTLEMENT_REFUND_REQUIRED","publicId":"BT-4","refundAmount":0,"message":"x"}"#)
        XCTAssertEqual(TaquillaConflictoDeCobro.desde(cortesia, totalPorOmision: 500)?.tipo, .ventaFallida)
    }

    func testSinCodigoSeReconocePorElTextoDelServidor() {
        let total = TaquillaConflictoDeCobro.desde(texto: "El total cambió de $500.00 a $1,575.50. Confírmalo para continuar.")
        XCTAssertEqual(total?.tipo, .totalCambio)
        XCTAssertEqual(total?.esperado, 500)
        XCTAssertEqual(total?.total, 1575.5)
        let devolver = TaquillaConflictoDeCobro.desde(
            texto: "No se pudieron emitir los boletos. Devuelve $500.00 en efectivo al cliente: la venta BT-12 quedó marcada «por devolver»."
        )
        XCTAssertEqual(devolver?.tipo, .porDevolver)
        XCTAssertEqual(devolver?.monto, 500)
        XCTAssertEqual(
            TaquillaConflictoDeCobro.desde(texto: "La venta BT-9 no se completó. Vuelve a intentarlo desde el inicio.")?.tipo, .ventaFallida
        )
        XCTAssertNil(TaquillaConflictoDeCobro.desde(texto: "Session not found"))
        XCTAssertNil(TaquillaConflictoDeCobro.desde(texto: nil))
    }

    func testElDineroSeEscribeComoEnWebYAndroid() {
        XCTAssertEqual(Formato.moneda(1250), "$1,250.00")
    }

    func testTextoDeTotalCambiadoEnEfectivoEsAntesYAhora() {
        let a = TaquillaTextosConflicto.avisoTotalCambiado(forma: .efectivo, antes: 500, ahora: 575, tarjeta: 0)
        XCTAssertEqual(a.titulo, "El total cambió")
        XCTAssertEqual(a.lineas, ["Antes $500.00", "Ahora $575.00", "Confírmalo con el cliente antes de cobrar."])
        XCTAssertEqual(a.confirmar, "Cobrar $575.00")
        XCTAssertEqual(a.cancelar, "Cancelar")
        XCTAssertNil(a.devolverAlCancelar)
        XCTAssertEqual(a.diferencia, 75)
    }

    func testConLaTerminalYaCobradaSoloSePideLaDiferenciaOSeCancelaParaDevolver() {
        let tarjeta = TaquillaTextosConflicto.avisoTotalCambiado(forma: .tarjeta, antes: 500, ahora: 575, tarjeta: 500)
        XCTAssertEqual(tarjeta.lineas, ["La terminal ya cobró $500.00. El total ahora es $575.00: faltan $75.00."])
        XCTAssertEqual(tarjeta.confirmar, "Ya cobré los $75.00")
        XCTAssertEqual(tarjeta.cancelar, "Cancelar y devolver $500.00")
        XCTAssertEqual(tarjeta.devolverAlCancelar, 500)

        let mixto = TaquillaTextosConflicto.avisoTotalCambiado(forma: .mixto, antes: 500, ahora: 575, tarjeta: 450)
        XCTAssertEqual(mixto.lineas, ["La tarjeta ya cobró $450.00. El total ahora es $575.00: faltan $75.00 en efectivo."])
        XCTAssertEqual(mixto.confirmar, "Ya recibí los $75.00")
        XCTAssertEqual(mixto.cancelar, "Cancelar y devolver $500.00")
    }

    func testLaDevolucionSeRepartePorEfectivoYTarjeta() {
        func partes(_ metodo: TaquillaMetodoPago, _ tarjeta: Double) -> [Double] {
            let r = TaquillaTextosConflicto.repartirDevolucion(monto: 500, metodo: metodo, tarjeta: tarjeta)
            return [r.efectivo, r.tarjeta]
        }
        XCTAssertEqual(partes(.efectivo, 0), [500, 0])
        XCTAssertEqual(partes(.tarjeta, 500), [0, 500])
        XCTAssertEqual(partes(.mixto, 450), [50, 450])
        XCTAssertEqual(partes(.mixto, 900), [0, 500])
    }

    func testLaPantallaDeDevolverDiceDevuelveYNuncaVendido() {
        let conflicto = TaquillaConflictoDeCobro.desde(error409(cuerpoPorDevolver))
        let d = TaquillaDevolucion.desde(conflicto!, metodo: .mixto, tarjeta: 450, ahora: "2026-12-21T17:00:00.000Z")
        XCTAssertEqual(d?.id, "BT-12")
        XCTAssertEqual(d?.origen, .servidor)
        let t = TaquillaTextosConflicto.pantallaDevolver(d!)
        XCTAssertEqual(t.titulo, "Devuelve $500.00 al cliente")
        XCTAssertEqual(t.introduccion, "La venta no se completó: no se emitieron boletos.")
        XCTAssertEqual(t.folio, "Venta BT-12")
        XCTAssertEqual(t.lineas, ["Efectivo $50.00", "Tarjeta $450.00: anula el cobro en la terminal"])
        XCTAssertEqual(t.advertencia, "No entregues boletos ni imprimas nada.")
        XCTAssertEqual(t.boton, "Ya lo devolví")
        var piezas: [String] = [t.titulo, t.introduccion, t.boton, t.advertencia]
        piezas.append(contentsOf: t.lineas)
        if let folio = t.folio { piezas.append(folio) }
        let todo: String = piezas.joined(separator: " ")
        XCTAssertFalse(todo.lowercased().contains("vendid"))
    }

    func testCancelarPorTotalCambiadoDejaUnaDevolucionLocalSinFolio() {
        let d = TaquillaDevolucion.porCancelar(
            monto: 500, metodo: .tarjeta, tarjeta: 500, moneda: "MXN", idLocal: "local-1", ahora: "2026-12-21T17:00:00.000Z"
        )
        XCTAssertEqual(d.origen, .totalCancelado)
        XCTAssertEqual(d.tarjeta, 500)
        let t = TaquillaTextosConflicto.pantallaDevolver(d)
        XCTAssertEqual(t.introduccion, "Cancelaste la venta porque el total cambió.")
        XCTAssertNil(t.folio)
    }

    func testLaVentaFallidaDiceVuelveACobrarOSoloRegistrarSiLaTerminalYaCobro() {
        XCTAssertEqual(
            TaquillaTextosConflicto.ventaFallida(metodo: .efectivo, terminalCobro: false),
            "Esa venta no se completó y no hubo cobro. Vuelve a cobrar."
        )
        XCTAssertEqual(
            TaquillaTextosConflicto.ventaFallida(metodo: .tarjeta, terminalCobro: true),
            "Esa venta no se completó. La terminal ya cobró: no la cobres otra vez, solo vuelve a registrarla."
        )
    }

    func testPorRevisarDiceQueHacerYTieneSuBoton() {
        let devolver = TaquillaConflictoDeCobro.desde(error409(cuerpoPorDevolver))
        XCTAssertEqual(TaquillaTextosConflicto.accionPorRevisar(devolver), "Ya devolví")
        XCTAssertEqual(
            TaquillaTextosConflicto.consejoPorRevisar(devolver, monto: 500),
            "Devuelve $500.00 en efectivo al cliente: no se pudieron emitir los boletos y la venta quedó «por devolver»."
        )
        let total = TaquillaConflictoDeCobro.desde(error409(cuerpoTotalCambio))
        XCTAssertEqual(TaquillaTextosConflicto.accionPorRevisar(total), "Confirmar $575.00 y enviar")
        XCTAssertEqual(
            TaquillaTextosConflicto.consejoPorRevisar(total, monto: 500),
            "El total cambió de $500.00 a $575.00. Cobra $75.00 más al cliente y avisa a tu supervisor."
        )
        let fallida = TaquillaConflictoDeCobro.desde(error409(cuerpoFallida))
        XCTAssertEqual(TaquillaTextosConflicto.accionPorRevisar(fallida), "Ya la resolví")
        XCTAssertEqual(
            TaquillaTextosConflicto.consejoPorRevisar(fallida, monto: 500),
            "La venta de $500.00 no se completó y no se registró. Véndela otra vez con una venta nueva o devuelve el efectivo al cliente."
        )
        XCTAssertEqual(
            TaquillaTextosConflicto.consejoPorRevisar(nil, monto: 500),
            "No se registró la venta de $500.00. El cliente ya pagó en efectivo: avisa a tu supervisor antes de devolverle el dinero."
        )
    }

    func testPorRevisarSiElTotalBajoDiceDevolver() {
        let bajo = TaquillaConflictoDeCobro(tipo: .totalCambio, esperado: 540, total: 500)
        XCTAssertEqual(
            TaquillaTextosConflicto.consejoPorRevisar(bajo, monto: 540),
            "El total bajó de $540.00 a $500.00. Devuelve $40.00 al cliente y avisa a tu supervisor."
        )
    }

    func testUnaDevolucionGuardadaSeLeeIgualAlReabrirLaApp() {
        let suite = "TaquillaConflictos.devoluciones"
        let defaults = UserDefaults(suiteName: suite) ?? UserDefaults.standard
        defaults.removePersistentDomain(forName: suite)
        let almacen = TaquillaDevolucionesAlmacen(defaults: defaults)
        let d = TaquillaDevolucion.porCancelar(
            monto: 500, metodo: .mixto, tarjeta: 300, moneda: "MXN", idLocal: "local-1", ahora: "2026-12-21T17:00:00.000Z"
        )
        XCTAssertTrue(almacen.guardar([d], usuarioId: "u1"))
        XCTAssertEqual(TaquillaDevolucionesAlmacen(defaults: defaults).lista(usuarioId: "u1"), [d])
        // El dinero es de la caja: otro cajero del mismo teléfono también la ve.
        XCTAssertEqual(almacen.lista(usuarioId: "u2"), [d])
        almacen.guardar([], usuarioId: "u1")
        XCTAssertEqual(almacen.lista(usuarioId: "u1"), [])
    }
}

// MARK: expectedTotal en el cuerpo del cobro

final class TaquillaCuerpoDeCobroExpectedTotalTests: XCTestCase {

    private func datos(_ cuerpo: [String: Any]) -> [String: Any] {
        return (cuerpo["checkoutData"] as? [String: Any]) ?? [:]
    }

    func testElTotalQueElCajeroVioViajaComoExpectedTotal() {
        let cuerpo = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "u1", venta: venta(), clientSaleId: "c1", recibido: 600, cambio: 25,
            comprador: TaquillaComprador(), pin: nil, motivo: nil, total: 575, totalEsperado: 575.004
        )
        XCTAssertEqual(datos(cuerpo)["expectedTotal"] as? Double, 575)
        XCTAssertEqual(datos(cuerpo)["clientSaleId"] as? String, "c1")
    }

    func testSinTotalEsperadoNoSeMandaNada() {
        let cuerpo = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "u1", venta: venta(), clientSaleId: "c1", recibido: nil, cambio: nil,
            comprador: TaquillaComprador(), pin: nil, motivo: nil
        )
        XCTAssertNil(datos(cuerpo)["expectedTotal"])
    }

    func testLaCortesiaNoLoMandaPorqueNoCobraNada() {
        let cuerpo = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "u1", venta: venta(metodo: .cortesia), clientSaleId: "c1", recibido: nil,
            cambio: nil, comprador: TaquillaComprador(), pin: "1234", motivo: "house", total: 500, totalEsperado: 500
        )
        XCTAssertNil(datos(cuerpo)["expectedTotal"])
    }

    func testEnElMixtoEsElTotalCompletoYLasPartesSumanLoMismo() {
        let cuerpo = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "u1", venta: venta(metodo: .mixto, efectivoMixto: 275), clientSaleId: "c1",
            recibido: 275, cambio: 0, comprador: TaquillaComprador(), pin: nil, motivo: nil, total: 575, totalEsperado: 575
        )
        let d = datos(cuerpo)
        XCTAssertEqual(d["expectedTotal"] as? Double, 575)
        let partes = (d["paymentParts"] as? [[String: Any]]) ?? []
        let suma: Double = partes.reduce(0) { (s: Double, p: [String: Any]) in s + ((p["amount"] as? Double) ?? 0) }
        XCTAssertEqual(suma, 575, accuracy: 0.001)
    }

    func testConfirmarElTotalConservaLaMismaClaveDeLaVenta() {
        var intento = TaquillaIntento()
        let id = intento.id(para: "firma-A|mx=200")
        intento.conservarId(para: "firma-A|mx=275")
        XCTAssertEqual(intento.id(para: "firma-A|mx=275"), id, "Es la misma venta: la misma clave")
        var sinId = TaquillaIntento()
        sinId.conservarId(para: "x")
        XCTAssertNil(sinId.clientSaleId)
    }
}

// MARK: TaquillaServicio.cobrar y TaquillaVenderModelo.cobrar contra el API inventado

@MainActor
final class TaquillaConflictosDeCobroModeloTests: XCTestCase {

    /// Lo que contesta `POST taquilla/checkout`, en orden; el último se repite.
    private let guion = GuionDeRespuestas()

    private var cobros: [(codigo: Int, cuerpo: String)] {
        get { return [] }
        set { guion.poner(newValue) }
    }

    override func setUp() {
        super.setUp()
        limpiarClavesDeLaCaja()
    }

    override func tearDown() {
        limpiarClavesDeLaCaja()
        super.tearDown()
    }

    private func cajero() -> Usuario {
        return Usuario(id: "u1", email: "ana@correo.com", firstName: "Ana", role: "TAQUILLA", organizationId: "org1")
    }

    private func almacenNuevo(_ nombre: String) -> TaquillaAlmacen {
        let suite = "TaquillaConflictosModelo.\(nombre)"
        let defaults = UserDefaults(suiteName: suite) ?? UserDefaults.standard
        defaults.removePersistentDomain(forName: suite)
        return TaquillaAlmacen(defaults: defaults)
    }

    private func apiFalsa() -> ApiClient {
        ProtocoloFalso.reiniciar()
        let guion = self.guion
        let inicio: String = Formato.iso(Date().addingTimeInterval(2 * 3600))
        let funciones = #"[{"id":"e1","title":"Gala en el Foro","startsAt":"\#(inicio)","venue":{"name":"Foro Central"},"offers":[{"id":"o1","name":"General","zone":"GEN","basePrice":500,"remainingQuantity":50,"isAvailable":true}],"buyerTypes":[]}]"#
        let cotizacion = #"{"subtotal":500,"fees":0,"taxes":0,"total":500,"discount":0}"#
        let vence: String = Formato.iso(Date().addingTimeInterval(900))
        let apartado = #"{"holdIds":["h1"],"seatIds":[],"expiresAt":"\#(vence)","ttlSeconds":900}"#
        ProtocoloFalso.respuesta = { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            let ruta: String = peticion.url?.path ?? ""
            if ruta.hasSuffix("/taquilla/events") { return (200, funciones) }
            if ruta.hasSuffix("/pricing/calculate-cart") { return (200, cotizacion) }
            if ruta.hasSuffix("/taquilla/checkout") { return guion.siguiente() }
            // En mixto el ensayo del API dice cuánto va en efectivo; sin eso no hay cifra para la terminal.
            if ruta.hasSuffix("/taquilla/checkout/ensayo") { return (200, cotizacion.replacingOccurrences(of: "}", with: #","cashDue":200}"#)) }
            if ruta.hasSuffix("/taquilla/holds") || ruta.hasSuffix("/holds/renew") { return (200, apartado) }
            if ruta.hasSuffix("/taquilla/holds/release") { return (200, "{}") }
            if ruta.hasSuffix("/anotar") { return (200, "{}") }
            if ruta.hasSuffix("/taquilla/ventas") { return (404, sinLaRutaDeVentas) }
            return (404, "{}")
        }
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        return ApiClient(
            base: URL(string: "https://api.prueba.test/api/v1")!, caja: CajaDeToken(), sesion: URLSession(configuration: config)
        )
    }

    private func esperar(_ condicion: () -> Bool, segundos: Double = 6) async -> Bool {
        let limite = Date().addingTimeInterval(segundos)
        while Date() < limite {
            if condicion() { return true }
            try? await Task.sleep(nanoseconds: 50_000_000)
        }
        return condicion()
    }

    /// Una caja abierta, la función de prueba elegida y su cotización a la vista, lista para cobrar.
    private func armar(
        _ nombre: String, metodo: TaquillaMetodoPago = .efectivo, almacen: TaquillaAlmacen? = nil
    ) async throws -> (TaquillaVenderModelo, TaquillaCaja, TaquillaAlmacen) {
        let almacen = almacen ?? almacenNuevo(nombre)
        almacen.guardarTerminal(TaquillaTerminal(id: "t1", nombre: "Caja 1"), organizacionId: "org1")
        almacen.guardarTurno(TaquillaTurnoLocal(sessionId: "s1", fondo: 500), usuarioId: "u1")
        let caja = TaquillaCaja(almacen: almacen)
        caja.configurar(usuario: cajero(), api: apiFalsa())
        let modelo = TaquillaVenderModelo()
        modelo.configurar(caja: caja)
        await modelo.cargar()
        modelo.elegirFuncion("e1")
        modelo.elegirMetodo(metodo)
        let listo: Bool = await esperar { modelo.cotizacion != nil && !modelo.cotizando }
        XCTAssertTrue(listo, "La cotización del API inventado no llegó")
        if metodo == .tarjeta || metodo == .mixto {
            let verificado: Bool = await modelo.verificarTotalParaTerminal()
            XCTAssertTrue(verificado)
        }
        return (modelo, caja, almacen)
    }

    /// Los cuerpos de `POST taquilla/ventas/:clientSaleId/anotar`.
    private func anotaciones() -> [[String: Any]] {
        var salida: [[String: Any]] = []
        for (i, p) in ProtocoloFalso.peticiones.enumerated() where (p.url?.path ?? "").hasSuffix("/anotar") {
            guard i < ProtocoloFalso.cuerpos.count else { continue }
            if let objeto = (try? JSONSerialization.jsonObject(with: ProtocoloFalso.cuerpos[i])) as? [String: Any] {
                salida.append(objeto)
            }
        }
        return salida
    }

    /// El orden en que salieron «anotar» y el checkout.
    private func ordenDeRegistro() -> [String] {
        return ProtocoloFalso.peticiones.compactMap { (p: URLRequest) -> String? in
            let ruta: String = p.url?.path ?? ""
            if ruta.hasSuffix("/anotar") { return "anotar" }
            if ruta.hasSuffix("/taquilla/checkout") { return "checkout" }
            return nil
        }
    }

    /// Confirma el total, abre la terminal y pulsa «Ya cobré».
    private func cobrarEnTerminal(_ modelo: TaquillaVenderModelo, referencia: String = "AUT9182") async {
        let abierta: Bool = await modelo.abrirTerminal()
        XCTAssertTrue(abierta, modelo.avisoCobro ?? modelo.errorVerificacion ?? "la terminal no se abrió")
        modelo.referenciaTarjeta = referencia
        await modelo.yaCobre()
    }

    private func pedidosDeCobro() -> [[String: Any]] {
        var salida: [[String: Any]] = []
        for (i, p) in ProtocoloFalso.peticiones.enumerated() where (p.url?.path ?? "").hasSuffix("/taquilla/checkout") {
            guard i < ProtocoloFalso.cuerpos.count else { continue }
            let crudo: Data = ProtocoloFalso.cuerpos[i]
            if let objeto = (try? JSONSerialization.jsonObject(with: crudo)) as? [String: Any],
               let datos = objeto["checkoutData"] as? [String: Any] {
                salida.append(datos)
            }
        }
        return salida
    }

    // MARK: TaquillaServicio.cobrar

    func testElServicioDejaPasarElCuerpoDelConflictoParaLeerlo() async throws {
        let api = apiFalsa()
        cobros = [(409, cuerpoTotalCambio)]
        let servicio = TaquillaServicio(api: api)
        do {
            _ = try await servicio.cobrar(["terminalId": "t1", "sessionId": "s1", "checkoutData": ["clientSaleId": "c1"]])
            XCTFail("Un 409 debe lanzar")
        } catch {
            XCTAssertEqual((error as? ApiError)?.codigo, 409)
            XCTAssertEqual(TaquillaConflictoDeCobro.desde(error)?.tipo, .totalCambio)
        }
    }

    // MARK: expectedTotal y un solo cobro a la vez

    func testElCobroMandaElTotalQueElCajeroVioYUnSoloCobroALaVez() async throws {
        cobros = [(200, cobroListo)]
        let (modelo, _, _) = try await armar("uno-a-la-vez")
        async let a: Void = modelo.cobrar(recibidoTexto: "")
        async let b: Void = modelo.cobrar(recibidoTexto: "")
        await a
        await b
        let pedidos = pedidosDeCobro()
        XCTAssertEqual(pedidos.count, 1, "Un doble toque no manda dos cobros")
        XCTAssertEqual(pedidos.first?["expectedTotal"] as? Double, 500)
        XCTAssertNotNil(modelo.cobrado)
    }

    // MARK: ORDER_TOTAL_CHANGED

    func testTotalCambiadoEnEfectivoNoCobraHastaConfirmarYReenviaConLaMismaClave() async throws {
        cobros = [(409, cuerpoTotalCambio), (200, cobroListo575)]
        let (modelo, caja, _) = try await armar("total-efectivo")
        await modelo.cobrar(recibidoTexto: "")
        XCTAssertNil(modelo.cobrado, "Nada se cobra hasta confirmar")
        XCTAssertEqual(modelo.totalCambiado?.antes, 500)
        XCTAssertEqual(modelo.totalCambiado?.ahora, 575)
        XCTAssertTrue(caja.incidentes.isEmpty, "En efectivo no hay nada que devolver")
        XCTAssertEqual(pedidosDeCobro().count, 1)

        // Con la hoja abierta no se puede cobrar otra vez.
        await modelo.cobrar(recibidoTexto: "")
        XCTAssertEqual(pedidosDeCobro().count, 1)

        let esperado = modelo.aceptarTotalCambiado()
        XCTAssertEqual(esperado, 575)
        XCTAssertEqual(modelo.cotizacion?.total, 575)
        await modelo.cobrar(recibidoTexto: "", totalEsperado: esperado)
        let pedidos = pedidosDeCobro()
        XCTAssertEqual(pedidos.count, 2)
        XCTAssertEqual(pedidos[1]["expectedTotal"] as? Double, 575)
        XCTAssertEqual(pedidos[0]["clientSaleId"] as? String, pedidos[1]["clientSaleId"] as? String, "Misma clave en cada reintento")
        XCTAssertNotNil(modelo.cobrado)
    }

    func testCancelarElTotalCambiadoEnEfectivoVuelveALaVentaSinDevolverNada() async throws {
        cobros = [(409, cuerpoTotalCambio)]
        let (modelo, caja, _) = try await armar("total-cancelar-efectivo")
        await modelo.cobrar(recibidoTexto: "")
        XCTAssertNotNil(modelo.totalCambiado)
        XCTAssertTrue(modelo.cancelarTotalCambiado())
        XCTAssertNil(modelo.totalCambiado)
        XCTAssertNil(caja.devolucionActual)
        XCTAssertNotNil(modelo.venta, "La venta sigue armada")
        XCTAssertNil(modelo.cobrado)
    }

    // MARK: La terminal en dos pasos

    /// Contesta otra cotización a partir de aquí (el precio cambió en el servidor).
    private func cotizarAhora(_ total: Int) {
        let antes = ProtocoloFalso.respuesta
        ProtocoloFalso.respuesta = { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            let ruta: String = peticion.url?.path ?? ""
            if ruta.hasSuffix("/pricing/calculate-cart") || ruta.hasSuffix("/taquilla/checkout/ensayo") {
                return (200, #"{"subtotal":\#(total),"fees":0,"taxes":0,"total":\#(total),"discount":0}"#)
            }
            return antes?(peticion) ?? (404, "{}")
        }
    }

    private func cotizaciones() -> Int {
        return ProtocoloFalso.peticiones.filter { (p: URLRequest) -> Bool in
            let ruta: String = p.url?.path ?? ""
            return ruta.hasSuffix("/pricing/calculate-cart") || ruta.hasSuffix("/taquilla/checkout/ensayo")
        }.count
    }

    func testAbrirLaTerminalCongelaLaVentaSinMandarNada() async throws {
        let (modelo, caja, almacen) = try await armar("abre-terminal", metodo: .tarjeta)
        let abierta: Bool = await modelo.abrirTerminal()
        XCTAssertTrue(abierta, modelo.avisoCobro ?? modelo.errorVerificacion ?? "")
        XCTAssertEqual(caja.cobroEnTerminal?.total, 500)
        XCTAssertEqual(caja.cobroEnTerminal?.tarjeta, 500)
        XCTAssertEqual(caja.cobroEnTerminal?.paso, .enTerminal)

        let antes = cotizaciones()
        cotizarAhora(575)
        let sigue: Bool = await modelo.verificarTotalParaTerminal(forzar: true)
        XCTAssertTrue(sigue)
        XCTAssertEqual(cotizaciones(), antes, "Con la terminal abierta la cifra ya no se mueve")
        XCTAssertEqual(modelo.totalACobrar, 500)

        modelo.elegirMetodo(.efectivo)
        XCTAssertEqual(modelo.metodo, .tarjeta, "Con la terminal abierta la forma de pago no se cambia")
        XCTAssertNotNil(modelo.cobroEnTerminal)
        await modelo.cobrar(recibidoTexto: "", totalEsperado: 500)
        XCTAssertTrue(pedidosDeCobro().isEmpty, "Nada se manda antes de «Ya cobré»")
        XCTAssertTrue(anotaciones().isEmpty)

        let reabierta = TaquillaCaja(almacen: almacen)
        reabierta.configurar(usuario: cajero(), api: apiFalsa())
        XCTAssertEqual(reabierta.cobroEnTerminal?.clientSaleId, caja.cobroEnTerminal?.clientSaleId, "Se pregunta por la misma venta")
    }

    func testSiElTotalCambioAlRevisarNoSeAbreLaTerminal() async throws {
        let (modelo, caja, _) = try await armar("terminal-cambio", metodo: .tarjeta)
        cotizarAhora(575)
        let abierta: Bool = await modelo.abrirTerminal()
        XCTAssertFalse(abierta, "Primero se enseña el total nuevo")
        XCTAssertNil(caja.cobroEnTerminal)
        XCTAssertEqual(modelo.totalACobrar, 575)
        XCTAssertNotNil(modelo.avisoCobro)
        XCTAssertTrue(pedidosDeCobro().isEmpty)

        let otraVez: Bool = await modelo.abrirTerminal()
        XCTAssertTrue(otraVez, modelo.avisoCobro ?? modelo.errorVerificacion ?? "")
        XCTAssertEqual(caja.cobroEnTerminal?.total, 575)
    }

    func testYaCobreAnotaYDespuesRegistraConLaMismaClave() async throws {
        cobros = [(200, cobroListo)]
        let (modelo, caja, _) = try await armar("anota-y-registra", metodo: .tarjeta)
        await cobrarEnTerminal(modelo)
        XCTAssertEqual(ordenDeRegistro(), ["anotar", "checkout"])
        XCTAssertEqual(anotaciones().first?["monto"] as? Double, 500)
        XCTAssertEqual(anotaciones().first?["forma"] as? String, "CARD")
        XCTAssertEqual(anotaciones().first?["referencia"] as? String, "AUT9182")
        XCTAssertEqual(anotaciones().first?["sessionId"] as? String, "s1")
        XCTAssertNotNil(modelo.cobrado)
        XCTAssertNil(caja.cobroEnTerminal)
        XCTAssertNil(caja.devolucionActual)
    }

    func testSiElServidorDicePorDevolverQuedaLaDevolucionYNoSeReenvia() async throws {
        cobros = [(409, cuerpoVentaPorDevolver)]
        let (modelo, caja, almacen) = try await armar("por-devolver-del-servidor", metodo: .tarjeta)
        await cobrarEnTerminal(modelo)

        let d = caja.devolucionActual
        XCTAssertEqual(d?.origen, .cobradoSinBoleto)
        XCTAssertEqual(d?.monto, 500)
        XCTAssertEqual(d?.tarjeta, 500)
        XCTAssertEqual(d?.efectivo, 0)
        XCTAssertEqual(d?.referencia, "AUT9182")
        XCTAssertEqual(d?.clientSaleId, pedidosDeCobro().first?["clientSaleId"] as? String)
        XCTAssertEqual(d?.terminalId, "t1")
        XCTAssertEqual(d?.sessionId, "s1")
        XCTAssertNil(caja.cobroEnTerminal)
        XCTAssertNil(modelo.cobrado)
        XCTAssertTrue(modelo.devolverAlCerrar)

        await modelo.reintentarRegistro()
        await modelo.revisarPendientes()
        XCTAssertEqual(pedidosDeCobro().count, 1, "No se reenvía")

        let reabierta = TaquillaCaja(almacen: almacen)
        reabierta.configurar(usuario: cajero(), api: apiFalsa())
        XCTAssertEqual(reabierta.devolucionActual?.referencia, "AUT9182", "Cerrar la app no pierde el cobro")
    }

    func testUnaVentaYaDevueltaNiSeRegistraNiSeDevuelveOtraVez() async throws {
        cobros = [(409, cuerpoVentaDevuelta)]
        let (modelo, caja, _) = try await armar("ya-devuelta", metodo: .tarjeta)
        await cobrarEnTerminal(modelo)
        XCTAssertNil(caja.devolucionActual)
        XCTAssertNil(caja.cobroEnTerminal)
        XCTAssertNil(modelo.cobrado)
        XCTAssertEqual(modelo.avisoDeAnotado, CobroConTerminal.yaDevuelta)
    }

    func testSinRespuestaLaVentaSigueCobradaYSeReenviaConLaMismaClave() async throws {
        cobros = [(502, "{}"), (200, cobroListo)]
        let (modelo, caja, _) = try await armar("sin-respuesta", metodo: .tarjeta)
        await cobrarEnTerminal(modelo)
        XCTAssertEqual(caja.cobroEnTerminal?.paso, .cobrada)
        XCTAssertNotNil(modelo.errorRegistro)
        XCTAssertNil(caja.devolucionActual)
        XCTAssertNil(modelo.cobrado)

        await modelo.reintentarRegistro()
        XCTAssertNotNil(modelo.cobrado)
        XCTAssertNil(caja.cobroEnTerminal)
        let pedidos = pedidosDeCobro()
        XCTAssertEqual(pedidos.count, 2)
        XCTAssertEqual(pedidos[0]["clientSaleId"] as? String, pedidos[1]["clientSaleId"] as? String)
        XCTAssertEqual(anotaciones().count, 1, "Lo que el servidor ya sabe no se vuelve a anotar")
    }

    func testAnotarParaElGerenteLiberaLaCajaYLaVentaSeRegistraSola() async throws {
        cobros = [(502, "{}"), (200, cobroListo)]
        let (modelo, caja, _) = try await armar("anotar-gerente", metodo: .tarjeta)
        await cobrarEnTerminal(modelo)
        XCTAssertNil(modelo.anotarParaElGerente(referencia: "", motivo: ""), "Ya tiene la referencia de la terminal")
        XCTAssertNil(caja.cobroEnTerminal, "La caja queda libre")
        XCTAssertEqual(caja.cobrosAnotados.count, 1)
        XCTAssertEqual(caja.sinRegistrarAlCerrar, 1)

        await modelo.revisarPendientes()
        XCTAssertTrue(caja.cobrosAnotados.isEmpty)
        XCTAssertNil(caja.devolucionActual)
        XCTAssertNotNil(modelo.avisoDeAnotado)
        let pedidos = pedidosDeCobro()
        XCTAssertEqual(pedidos.count, 2)
        XCTAssertEqual(pedidos[0]["clientSaleId"] as? String, pedidos[1]["clientSaleId"] as? String)
    }

    func testEnElMixtoLaDevolucionReparteEfectivoYTarjeta() async throws {
        cobros = [(409, cuerpoVentaAnulada)]
        let (modelo, caja, _) = try await armar("sin-boleto-mixto", metodo: .mixto)
        modelo.cambiarEfectivoMixto("200")
        await cobrarEnTerminal(modelo)
        XCTAssertEqual(anotaciones().first?["forma"] as? String, "MIXED")
        XCTAssertEqual(caja.devolucionActual?.origen, .cobradoSinBoleto)
        XCTAssertEqual(caja.devolucionActual?.monto, 500)
        XCTAssertEqual(caja.devolucionActual?.tarjeta, 300)
        XCTAssertEqual(caja.devolucionActual?.efectivo, 200)
    }

    func testSinLaFilaDeLaVentaAnuladaNoSePideDevolver() async throws {
        cobros = [(409, cuerpoVentaAnulada)]
        let (modelo, caja, _) = try await armar("anulada-sin-fila", metodo: .tarjeta)
        let antes = ProtocoloFalso.respuesta
        ProtocoloFalso.respuesta = { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            if (peticion.url?.path ?? "").hasSuffix("/taquilla/ventas") { return (200, #"{"ventas":[]}"#) }
            return antes?(peticion) ?? (404, "{}")
        }
        await cobrarEnTerminal(modelo)
        XCTAssertNil(caja.devolucionActual)
        XCTAssertEqual(caja.cobroEnTerminal?.paso, .cobrada)
        XCTAssertEqual(modelo.errorRegistro, CobroConTerminal.sinRevisarAnulada)
    }

    func testSinCifraDelApiNoHayToqueNiSePuedeMarcarSinMotivo() async throws {
        cobros = [(409, cuerpoVentaPorDevolver)]
        let (modelo, caja, _) = try await armar("sin-cifra")
        await modelo.cobrar(recibidoTexto: "")
        let d: TaquillaDevolucion = try XCTUnwrap(caja.devolucionActual)
        XCTAssertEqual(d.montoPorConfirmar, true)
        XCTAssertFalse(caja.esDeUnToque(d))
        XCTAssertFalse(d.puedeMarcarDevuelta(referencia: "", motivo: "", pin: "", pidePin: false))
        XCTAssertTrue(d.puedeMarcarDevuelta(referencia: "", motivo: "se le dio", pin: "", pidePin: false))
    }

    func testSoloUnEstadoFinalDelServidorDejaDeReenviarse() {
        for cuerpo in [cuerpoVentaPorDevolver, cuerpoVentaAnulada, cuerpoVentaDevuelta, cuerpoTotalCambio, cuerpoPorDevolver,
                       cuerpoFallida] {
            XCTAssertNotNil(CobroConTerminal.codigoFinal(error409(cuerpo)), cuerpo)
        }
        let ocupado = #"{"statusCode":409,"message":"Seat A1 held by another user","error":"Conflict"}"#
        let transicion = #"{"statusCode":409,"code":"TRANSICION_INVALIDA","message":"Esa venta no admite el cambio."}"#
        let enCurso = #"{"statusCode":409,"message":"Ya existe una orden en curso con esa clave de idempotencia"}"#
        for cuerpo in [cuerpoEnProceso, ocupado, transicion, enCurso] {
            XCTAssertNil(CobroConTerminal.codigoFinal(error409(cuerpo)), cuerpo)
        }
        let vencido = ApiError.desde(codigo: 400, cuerpo: Data(#"{"message":"Some holds expired or missing"}"#.utf8))
        XCTAssertNil(CobroConTerminal.codigoFinal(vencido), "Quién queda por devolver lo decide el servidor")
    }

    func testLaPantallaDeCobradoSinBoletoDiceQueSeDevuelveEnLaTerminal() {
        let d = TaquillaDevolucion.sinBoleto(
            monto: 630, metodo: .tarjeta, tarjeta: 630, moneda: "MXN", referencia: " 4821 ",
            clientSaleId: "c1", terminalId: "t1", sessionId: "s1", ahora: "2026-12-25T12:00:00Z"
        )
        let t = TaquillaTextosConflicto.pantallaDevolver(d)
        XCTAssertEqual(t.titulo, "Cobrado sin boleto: devuelve en la terminal")
        XCTAssertEqual(t.folio, "Referencia de la terminal: 4821")
        XCTAssertEqual(t.lineas, ["Tarjeta $630.00: anula el cobro en la terminal"])
        XCTAssertEqual(d.id, "c1", "El mismo cobro no se anota dos veces")
    }

    // MARK: SETTLEMENT_REFUND_REQUIRED

    func testPorDevolverNoVendeYDejaLaDevolucionGuardadaParaQueCerrarLaAppNoLaPierda() async throws {
        cobros = [(409, cuerpoPorDevolver)]
        let (modelo, caja, almacen) = try await armar("por-devolver")
        await modelo.cobrar(recibidoTexto: "")
        XCTAssertNil(modelo.cobrado, "Nunca «vendido»")
        XCTAssertFalse(modelo.guardadaSinSenal)
        XCTAssertNil(modelo.avisoCobro)
        XCTAssertEqual(caja.devolucionActual?.monto, 500)
        XCTAssertEqual(caja.devolucionActual?.efectivo, 500)
        XCTAssertEqual(caja.devolucionActual?.folio, "BT-12")
        XCTAssertTrue(modelo.devolverAlCerrar)
        XCTAssertNil(modelo.intento.clientSaleId, "La venta ya no se cobra con esa clave")
        XCTAssertTrue(caja.incidentes.isEmpty)

        // Cerrar la app y abrirla: la devolución sigue.
        let reabierta = TaquillaCaja(almacen: almacen)
        reabierta.configurar(usuario: cajero(), api: apiFalsa())
        XCTAssertEqual(reabierta.devolucionActual?.id, "BT-12")

        // Cerrar la hoja de cobro empieza otra venta; la devolución se quita solo con «Ya lo devolví».
        modelo.alCerrarCobro()
        XCTAssertFalse(modelo.devolverAlCerrar)
        XCTAssertNotNil(caja.devolucionActual)
        caja.resolverDevolucion(id: "BT-12")
        XCTAssertNil(caja.devolucionActual)
        let sinDevolucion = TaquillaCaja(almacen: almacen)
        sinDevolucion.configurar(usuario: cajero(), api: apiFalsa())
        XCTAssertNil(sinDevolucion.devolucionActual)
    }

    func testPorDevolverConTarjetaDevuelveEnLaTerminalYNoEnEfectivo() async throws {
        cobros = [(409, cuerpoPorDevolver)]
        let (modelo, caja, _) = try await armar("por-devolver-tarjeta", metodo: .tarjeta)
        await cobrarEnTerminal(modelo)
        XCTAssertEqual(caja.devolucionActual?.tarjeta, 500)
        XCTAssertEqual(caja.devolucionActual?.efectivo, 0)
    }

    func testPorDevolverEnUnMixtoSeReparteEnEfectivoYTarjeta() async throws {
        cobros = [(409, cuerpoPorDevolver)]
        let (modelo, caja, _) = try await armar("por-devolver-mixto", metodo: .mixto)
        modelo.cambiarEfectivoMixto("200")
        await cobrarEnTerminal(modelo)
        XCTAssertEqual(caja.devolucionActual?.efectivo, 200)
        XCTAssertEqual(caja.devolucionActual?.tarjeta, 300)
    }

    // MARK: ORDER_FAILED

    func testVentaFallidaEmpiezaDeNuevoConClaveNuevaYLaVentaArmada() async throws {
        cobros = [(409, cuerpoFallida), (200, cobroListo)]
        let (modelo, caja, _) = try await armar("fallida")
        await modelo.cobrar(recibidoTexto: "")
        XCTAssertEqual(modelo.avisoCobro, "Esa venta no se completó y no hubo cobro. Vuelve a cobrar.")
        XCTAssertNil(modelo.cobrado)
        XCTAssertNotNil(modelo.venta, "La venta sigue armada")
        XCTAssertNil(modelo.intento.clientSaleId)
        XCTAssertNil(caja.devolucionActual)
        await modelo.cobrar(recibidoTexto: "")
        let pedidos = pedidosDeCobro()
        XCTAssertEqual(pedidos.count, 2)
        XCTAssertNotEqual(pedidos[0]["clientSaleId"] as? String, pedidos[1]["clientSaleId"] as? String, "Venta fallida: clave NUEVA")
        XCTAssertNotNil(modelo.cobrado)
    }

    func testVentaFallidaConTarjetaQuedaPorDevolverConSuClave() async throws {
        cobros = [(409, cuerpoFallida)]
        let (modelo, caja, _) = try await armar("fallida-tarjeta", metodo: .tarjeta)
        await cobrarEnTerminal(modelo)
        XCTAssertEqual(caja.devolucionActual?.clientSaleId, pedidosDeCobro().first?["clientSaleId"] as? String)
        XCTAssertEqual(pedidosDeCobro().count, 1, "Una venta cobrada no se manda con otra clave")
        XCTAssertNil(modelo.cobrado)
    }

    // MARK: ORDER_PENDING con el cajero presente

    func testOrderPendingEnLineaNoEsRechazoYElSiguienteCobrarLlevaLaMismaClave() async throws {
        cobros = [(409, cuerpoEnProceso), (200, cobroListo)]
        let (modelo, caja, _) = try await armar("pendiente-en-linea")
        await modelo.cobrar(recibidoTexto: "")
        XCTAssertNil(modelo.cobrado, "Todavía no está vendida")
        XCTAssertEqual(modelo.avisoCobro, TaquillaTextosConflicto.enProcesoEnLinea)
        XCTAssertFalse(modelo.avisoCobro?.contains("Vuelve a cobrar") ?? false)
        XCTAssertTrue(modelo.hayCobroSinConfirmar, "Sigue incierto: misma clave en el siguiente intento")
        XCTAssertNotNil(modelo.venta, "La venta sigue armada")
        XCTAssertNil(caja.devolucionActual)
        XCTAssertTrue(caja.incidentes.isEmpty, "En efectivo no hay cobro de terminal que avisar")
        await modelo.cobrar(recibidoTexto: "")
        let pedidos = pedidosDeCobro()
        XCTAssertEqual(pedidos.count, 2)
        XCTAssertEqual(pedidos[0]["clientSaleId"] as? String, pedidos[1]["clientSaleId"] as? String, "ORDER_PENDING: la MISMA clave")
        XCTAssertNotNil(modelo.cobrado)
    }

    func testOrderPendingConTarjetaSigueCobradaYSeRegistraConLaMismaClave() async throws {
        cobros = [(409, cuerpoEnProceso), (200, cobroListo)]
        let (modelo, caja, _) = try await armar("pendiente-tarjeta", metodo: .tarjeta)
        await cobrarEnTerminal(modelo)
        XCTAssertNil(modelo.cobrado)
        XCTAssertEqual(caja.cobroEnTerminal?.paso, .cobrada)
        XCTAssertNil(caja.devolucionActual, "La venta puede completarse: nada que devolver")
        await modelo.reintentarRegistro()
        let pedidos = pedidosDeCobro()
        XCTAssertEqual(pedidos.count, 2)
        XCTAssertEqual(pedidos[0]["clientSaleId"] as? String, pedidos[1]["clientSaleId"] as? String)
        XCTAssertNotNil(modelo.cobrado)
        XCTAssertNil(caja.cobroEnTerminal)
    }

    // MARK: Reintento incierto: misma clave

    func testUnReintentoPorMalaSenalLlevaLaMismaClave() async throws {
        // 502 y no 503: el cliente reintenta solo los 503 (con espera) y aquí se prueba el reintento del cajero.
        cobros = [(502, "{}"), (200, cobroListo)]
        let (modelo, _, _) = try await armar("incierto")
        await modelo.cobrar(recibidoTexto: "")
        XCTAssertTrue(modelo.hayCobroSinConfirmar)
        await modelo.cobrar(recibidoTexto: "")
        // Lo que contestó el API inventado: si algún día falla, dice si el segundo cobro no salió o solo no quedó anotado.
        XCTAssertEqual(guion.cantidad, 2, "El segundo toque sí manda el cobro. Aviso: \(modelo.avisoCobro ?? "ninguno")")
        let pedidos = pedidosDeCobro()
        XCTAssertEqual(pedidos.count, 2)
        guard pedidos.count == 2 else { return }
        XCTAssertEqual(pedidos[0]["clientSaleId"] as? String, pedidos[1]["clientSaleId"] as? String)
        XCTAssertNotNil(modelo.cobrado)
    }
}

// MARK: La cola sin señal y «Por revisar»

@MainActor
final class TaquillaConflictosDeCobroColaTests: XCTestCase {

    private let guion = GuionDeRespuestas()

    private var respuestasDeSync: [String] {
        get { return [] }
        set { guion.poner(newValue.map { (cuerpo: String) -> (codigo: Int, cuerpo: String) in (200, cuerpo) }) }
    }

    private var enviosDeSync: Int { return guion.cantidad }

    override func setUp() {
        super.setUp()
        limpiarClavesDeLaCaja()
    }

    override func tearDown() {
        limpiarClavesDeLaCaja()
        super.tearDown()
    }

    private func cajero() -> Usuario {
        return Usuario(id: "u1", email: "ana@correo.com", firstName: "Ana", role: "TAQUILLA", organizationId: "org1")
    }

    private func cajaConCola(_ nombre: String, ventas: [TaquillaVentaEnCola]) -> TaquillaCaja {
        let suite = "TaquillaConflictosCola.\(nombre)"
        let defaults = UserDefaults(suiteName: suite) ?? UserDefaults.standard
        defaults.removePersistentDomain(forName: suite)
        let almacen = TaquillaAlmacen(defaults: defaults)
        almacen.guardarTerminal(TaquillaTerminal(id: "t1", nombre: "Caja 1"), organizacionId: "org1")
        almacen.guardarTurno(TaquillaTurnoLocal(sessionId: "s1", fondo: 500), usuarioId: "u1")
        ProtocoloFalso.reiniciar()
        let guion = self.guion
        ProtocoloFalso.respuesta = { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            if (peticion.url?.path ?? "").contains("/taquilla/offline/sync/") { return guion.siguiente() }
            if (peticion.url?.path ?? "").hasSuffix("/taquilla/ventas") { return (404, sinLaRutaDeVentas) }
            return (404, "{}")
        }
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let api = ApiClient(
            base: URL(string: "https://api.prueba.test/api/v1")!, caja: CajaDeToken(), sesion: URLSession(configuration: config)
        )
        let caja = TaquillaCaja(almacen: almacen)
        caja.configurar(usuario: cajero(), api: api)
        for v in ventas { caja.encolar(v) }
        return caja
    }

    private func ventaEnCola(_ id: String = "c1", total: Double = 500) -> TaquillaVentaEnCola {
        return TaquillaVentaEnCola(
            clientSaleId: id, terminalId: "t1", sessionId: "s1",
            checkoutJson: #"{"eventId":"e1","offerId":"o1","quantity":1,"paymentMethod":"CASH","clientSaleId":"\#(id)","buyerName":"Ana Pérez","cashReceived":600,"changeGiven":100,"expectedTotal":500}"#,
            total: total, estimado: false, boletos: 1, resumen: "1 × General", creada: 1_766_000_000, intentos: 0, error: nil,
            recibido: 600, cambio: 100
        )
    }

    private let rechazoTotal = #"{"synced":0,"failed":1,"errors":["El total cambió de $500.00 a $575.00. Confírmalo para continuar."],"mode":"ONLINE"}"#
    private let rechazoDevolver = #"{"synced":0,"failed":1,"errors":["x"],"failures":[{"clientSaleId":"c1","code":"SETTLEMENT_REFUND_REQUIRED","message":"x","publicId":"BT-12","refundAmount":500,"currency":"MXN","paymentMethod":"CASH"}],"mode":"ONLINE"}"#
    private let rechazoFallida = #"{"synced":0,"failed":1,"errors":["La venta BT-9 no se completó. Vuelve a intentarlo desde el inicio."],"mode":"ONLINE"}"#
    private let aceptada = #"{"synced":1,"failed":0,"errors":[],"mode":"ONLINE"}"#

    private func transaccionesEnviadas() -> [[String: Any]] {
        var salida: [[String: Any]] = []
        for (i, p) in ProtocoloFalso.peticiones.enumerated() where (p.url?.path ?? "").contains("/taquilla/offline/sync/") {
            guard i < ProtocoloFalso.cuerpos.count else { continue }
            if let o = (try? JSONSerialization.jsonObject(with: ProtocoloFalso.cuerpos[i])) as? [String: Any],
               let lista = o["transactions"] as? [[String: Any]] {
                salida.append(contentsOf: lista)
            }
        }
        return salida
    }

    func testElTotalCambiadoDeUnaVentaSinSenalPasaAPorRevisarYNoSeReenviaSola() async {
        respuestasDeSync = [rechazoTotal]
        let caja = cajaConCola("total", ventas: [ventaEnCola()])
        await caja.sincronizarCola()
        XCTAssertEqual(caja.porRevisar.count, 1)
        XCTAssertEqual(caja.porRevisar.first?.conflicto?.tipo, .totalCambio)
        XCTAssertEqual(caja.pendientesSinSenal, 1, "Sigue en la cola: no se descarta")
        XCTAssertEqual(caja.porRevisar.first?.cliente, "Ana Pérez")
        XCTAssertEqual(TaquillaTextosConflicto.lineaPorRevisar(caja.porRevisar[0]).hasPrefix("Ana Pérez · $500.00"), true)

        // Ni sola ni con «Reintentar»: la misma clave daría lo mismo (o cobraría otra vez con otra).
        await caja.sincronizarCola()
        await caja.sincronizarCola(reintentarRechazadas: true)
        XCTAssertEqual(enviosDeSync, 1)
        XCTAssertEqual(caja.pendientesSinSenal, 1)
    }

    func testConfirmarElTotalReenviaLaMismaVentaConLaMismaClaveYElTotalNuevo() async {
        respuestasDeSync = [rechazoTotal, aceptada]
        let caja = cajaConCola("confirmar", ventas: [ventaEnCola()])
        await caja.sincronizarCola()
        await caja.confirmarTotalDeLaCola(clientSaleId: "c1")
        let enviadas = transaccionesEnviadas()
        XCTAssertEqual(enviadas.count, 2)
        XCTAssertEqual(enviadas[0]["clientSaleId"] as? String, enviadas[1]["clientSaleId"] as? String)
        let datos = enviadas[1]["checkoutData"] as? [String: Any]
        XCTAssertEqual(datos?["expectedTotal"] as? Double, 575)
        XCTAssertEqual(datos?["cashReceived"] as? Double, 675, "Lo que el cliente puso de más por la diferencia")
        XCTAssertEqual(caja.pendientesSinSenal, 0, "Aceptada por el servidor")
    }

    func testPorDevolverSeLeeDeFailuresYSoloLoQuitaElCajero() async {
        respuestasDeSync = [rechazoDevolver]
        let caja = cajaConCola("devolver", ventas: [ventaEnCola()])
        await caja.sincronizarCola()
        XCTAssertEqual(caja.porRevisar.first?.conflicto?.tipo, .porDevolver)
        XCTAssertEqual(caja.porRevisar.first?.conflicto?.folio, "BT-12")
        await caja.sincronizarCola(reintentarRechazadas: true)
        XCTAssertEqual(enviosDeSync, 1)
        XCTAssertEqual(caja.pendientesSinSenal, 1)
        caja.resolverPorRevisar(clientSaleId: "c1")
        XCTAssertEqual(caja.pendientesSinSenal, 0)
        // Queda anotada como devuelta: nadie la devuelve otra vez aunque el servidor la tenga sin registrar.
        XCTAssertEqual(caja.devoluciones.first?.clientSaleId, "c1")
        XCTAssertNotNil(caja.devoluciones.first?.devuelto)
        XCTAssertEqual(caja.devoluciones.first?.motivo, CobroConTerminal.resueltaEnCaja)
        XCTAssertNil(caja.devolucionActual)
    }

    func testVentaFallidaEnLaColaNoSeReintentaEnBucle() async {
        respuestasDeSync = [rechazoFallida]
        let caja = cajaConCola("fallida", ventas: [ventaEnCola()])
        await caja.sincronizarCola()
        XCTAssertEqual(caja.porRevisar.first?.conflicto?.tipo, .ventaFallida)
        for _ in 0..<3 { await caja.sincronizarCola(reintentarRechazadas: true) }
        XCTAssertEqual(enviosDeSync, 1)
        XCTAssertEqual(caja.pendientesSinSenal, 1)
    }

    func testUnRechazoCualquieraNoSeConfundeConPorRevisarYSeReintenta() async {
        respuestasDeSync = [#"{"synced":0,"failed":1,"errors":["Session not found"]}"#, aceptada]
        let caja = cajaConCola("generico", ventas: [ventaEnCola()])
        await caja.sincronizarCola()
        XCTAssertTrue(caja.porRevisar.isEmpty)
        XCTAssertEqual(caja.rechazadasSinSenal.count, 1)
        // Solo lo que NO tiene un 409 del cobro se puede quitar con «Ya la resolví»: lo demás se reintenta.
        caja.resolverPorRevisar(clientSaleId: "c1")
        XCTAssertEqual(caja.pendientesSinSenal, 1, "Una rechazada cualquiera no se descarta desde «Por revisar»")
        await caja.sincronizarCola(reintentarRechazadas: true)
        XCTAssertEqual(enviosDeSync, 2)
        XCTAssertEqual(caja.pendientesSinSenal, 0)
    }

    func testPorRevisarSobreviveAReabrirLaApp() {
        let suite = "TaquillaConflictosCola.reabrir"
        let defaults = UserDefaults(suiteName: suite) ?? UserDefaults.standard
        defaults.removePersistentDomain(forName: suite)
        var cola = TaquillaCola()
        var venta = ventaEnCola()
        cola.agregar(venta)
        cola.marcarConflicto(
            clientSaleId: "c1",
            conflicto: TaquillaConflictoDeCobro(tipo: .porDevolver, monto: 500, folio: "BT-12", metodo: "CASH")
        )
        venta = cola.ventas[0]
        let almacen = TaquillaColaAlmacen(defaults: defaults)
        almacen.guardar(cola, usuarioId: "u1")
        let leida = almacen.leer(usuarioId: "u1")
        XCTAssertEqual(leida.porRevisar.count, 1)
        XCTAssertEqual(leida.porRevisar.first?.conflicto, venta.conflicto)
        XCTAssertNotNil(leida.porRevisar.first?.error, "Lleva el consejo para el Corte")
    }

    func testLasVentasGuardadasAntesDeEstaVersionSiguenLeyendose() throws {
        let viejo = #"{"clientSaleId":"c1","terminalId":"t1","sessionId":"s1","checkoutJson":"{}","total":500,"estimado":false,"boletos":1,"resumen":"1 × General","creada":1766000000,"intentos":0}"#
        let venta = try JSONDecoder().decode(TaquillaVentaEnCola.self, from: Data(viejo.utf8))
        XCTAssertNil(venta.conflicto)
        XCTAssertNil(venta.error)
    }

    // MARK: ORDER_PENDING: la venta sigue en proceso en el servidor

    private let enProceso = #"{"synced":0,"failed":1,"errors":["La venta BT-7 sigue en proceso. Se volverá a intentar."],"failures":[{"clientSaleId":"c1","code":"ORDER_PENDING","message":"La venta BT-7 sigue en proceso. Se volverá a intentar.","publicId":"BT-7"}],"mode":"ONLINE"}"#
    private let enProcesoSinCodigo = #"{"synced":0,"failed":1,"errors":["La venta BT-7 sigue en proceso. Se volverá a intentar."],"mode":"ONLINE"}"#
    private let inicio: Double = 1_766_100_000

    /// La caja con la cola de una venta y su reloj de prueba.
    private func cajaEnProceso(_ nombre: String, reloj: RelojDePrueba) -> TaquillaCaja {
        let caja = cajaConCola(nombre, ventas: [ventaEnCola()])
        caja.reloj = { () -> Double in reloj.ahora }
        return caja
    }

    func testEnProcesoNoSeMuestraComoRechazadaYSeQuedaEnPorRevisarSinAccion() async {
        respuestasDeSync = [enProceso]
        let reloj = RelojDePrueba(inicio)
        let caja = cajaEnProceso("proceso-uno", reloj: reloj)
        await caja.sincronizarCola()
        XCTAssertEqual(caja.porRevisar.count, 1)
        XCTAssertEqual(caja.enProceso.count, 1)
        XCTAssertEqual(caja.porRevisar.first?.conflicto?.tipo, .enProceso)
        XCTAssertEqual(caja.porRevisar.first?.conflicto?.folio, "BT-7")
        XCTAssertTrue(caja.rechazadasSinSenal.isEmpty, "No es un rechazo: no sale con «El servidor no aceptó», ni «Avisa a tu supervisor»")
        XCTAssertEqual(caja.pendientesSinSenal, 1, "Sigue en la cola: no se descarta")
        XCTAssertEqual(
            caja.porRevisar.first?.error,
            "La venta sigue en proceso. No devuelvas el dinero ni cobres otra vez: se vuelve a enviar sola."
        )
        XCTAssertEqual(caja.porRevisar.first?.seguimiento?.reintentos, 0)
        let linea = TaquillaTextosConflicto.lineaPorRevisar(caja.porRevisar[0])
        XCTAssertTrue(linea.hasPrefix("Ana Pérez · $500.00"), linea)
        XCTAssertTrue(linea.hasSuffix("BT-7"), "El Corte muestra monto y folio: " + linea)
        // «Ya la resolví» NO existe para una venta en proceso: todavía puede completarse.
        caja.resolverPorRevisar(clientSaleId: "c1")
        XCTAssertEqual(caja.pendientesSinSenal, 1)
    }

    func testEnProcesoSinCodigoSeReconocePorElTexto() async {
        respuestasDeSync = [enProcesoSinCodigo]
        let reloj = RelojDePrueba(inicio)
        let caja = cajaEnProceso("proceso-texto", reloj: reloj)
        await caja.sincronizarCola()
        XCTAssertEqual(caja.enProceso.count, 1)
        XCTAssertTrue(caja.rechazadasSinSenal.isEmpty)
    }

    func testEnProcesoSeReenviaSolaEspaciadaYConLaMismaClave() async {
        respuestasDeSync = [enProceso, enProceso, aceptada]
        let reloj = RelojDePrueba(inicio)
        let caja = cajaEnProceso("proceso-espaciado", reloj: reloj)
        await caja.sincronizarCola()
        XCTAssertEqual(enviosDeSync, 1)
        // Antes de los 15 s no sale: ni el ciclo de 30 s, ni «Reintentar», ni volver la señal.
        reloj.ahora = inicio + 10
        await caja.sincronizarCola()
        await caja.sincronizarCola(reintentarRechazadas: true)
        XCTAssertEqual(enviosDeSync, 1)
        // A los 15 s sale sola, y el siguiente espera 30 s.
        reloj.ahora = inicio + 16
        await caja.sincronizarCola()
        XCTAssertEqual(enviosDeSync, 2)
        XCTAssertEqual(caja.porRevisar.first?.seguimiento?.reintentos, 1)
        reloj.ahora = inicio + 40
        await caja.sincronizarCola()
        XCTAssertEqual(enviosDeSync, 2, "Faltan 30 s desde la última respuesta")
        reloj.ahora = inicio + 47
        await caja.sincronizarCola()
        XCTAssertEqual(enviosDeSync, 3)
        XCTAssertEqual(caja.pendientesSinSenal, 0, "El servidor la terminó: sale de la cola sin que nadie la resuelva")
        let enviadas = transaccionesEnviadas()
        XCTAssertEqual(Set(enviadas.compactMap { (t: [String: Any]) -> String? in t["clientSaleId"] as? String }), ["c1"])
        XCTAssertEqual(enviadas.count, 3)
    }

    func testReintentarAhoraNoMandaDosEnviosPorUnDobleToque() async {
        respuestasDeSync = [enProceso]
        let reloj = RelojDePrueba(inicio)
        let caja = cajaEnProceso("proceso-doble", reloj: reloj)
        await caja.sincronizarCola()
        XCTAssertEqual(enviosDeSync, 1)
        // 1 s después de la última respuesta: ni siquiera «Reintentar ahora».
        reloj.ahora = inicio + 1
        await caja.sincronizarCola(ahoraManual: true)
        XCTAssertEqual(enviosDeSync, 1)
        // 6 s después sí, pero dos toques seguidos mandan UN envío.
        reloj.ahora = inicio + 6
        async let uno: Void = caja.sincronizarCola(ahoraManual: true)
        async let dos: Void = caja.sincronizarCola(ahoraManual: true)
        await uno
        await dos
        XCTAssertEqual(enviosDeSync, 2)
        // Y un tercer toque, ya terminado el envío, tampoco: tienen que pasar 5 s.
        await caja.sincronizarCola(ahoraManual: true)
        XCTAssertEqual(enviosDeSync, 2)
    }

    func testUnReintentoQueFallaPorLaRedTambienEsperaSuTurno() async {
        guion.poner([(200, enProceso), (502, "{}"), (200, aceptada)])
        let reloj = RelojDePrueba(inicio)
        let caja = cajaEnProceso("proceso-falla-red", reloj: reloj)
        await caja.sincronizarCola()
        reloj.ahora = inicio + 16
        await caja.sincronizarCola()
        XCTAssertEqual(enviosDeSync, 2)
        XCTAssertEqual(caja.enProceso.count, 1, "Un fallo de red no la saca de «en proceso»")
        XCTAssertEqual(caja.porRevisar.first?.seguimiento?.reintentos, 0, "No hubo una respuesta más de «en proceso»")
        // No sale en cada ciclo de 30 s ni en cada cambio de red: vuelve a esperar 15 s desde ESE envío.
        reloj.ahora = inicio + 20
        await caja.sincronizarCola()
        XCTAssertEqual(enviosDeSync, 2)
        XCTAssertFalse(caja.hayEnProcesoPorReintentar())
        reloj.ahora = inicio + 32
        XCTAssertTrue(caja.hayEnProcesoPorReintentar())
        await caja.sincronizarCola()
        XCTAssertEqual(enviosDeSync, 3)
        XCTAssertEqual(caja.pendientesSinSenal, 0)
    }

    func testMientrasSeCierraElTurnoLaColaNoSeEnvia() async {
        respuestasDeSync = [aceptada]
        let reloj = RelojDePrueba(inicio)
        let caja = cajaEnProceso("cierre-en-curso", reloj: reloj)
        caja.cierreEnCurso = true
        await caja.sincronizarCola()
        XCTAssertEqual(enviosDeSync, 0)
        XCTAssertEqual(caja.pendientesSinSenal, 1)
        caja.cierreEnCurso = false
        await caja.sincronizarCola()
        XCTAssertEqual(enviosDeSync, 1)
        XCTAssertEqual(caja.pendientesSinSenal, 0)
    }

    func testElRelojAtrasadoNoDejaLaVentaEsperandoParaSiempre() {
        let s = TaquillaSeguimiento(desde: inicio, reintentos: 4, ultima: inicio, proximo: inicio + 300)
        // El teléfono se atrasó una hora: ni el reintento automático ni «Reintentar ahora» se quedan esperando.
        XCTAssertTrue(s.tocaReintentar(ahora: inicio - 3_600))
        XCTAssertTrue(s.puedeReintentarYa(ahora: inicio - 3_600))
        XCTAssertFalse(s.tocaReintentar(ahora: inicio + 100))
        XCTAssertFalse(s.puedeReintentarYa(ahora: inicio + 2))
        XCTAssertTrue(s.puedeReintentarYa(ahora: inicio + 5))
    }

    func testUnaEnProcesoSinSeguimientoSale() {
        var venta = ventaEnCola()
        venta.conflicto = TaquillaConflictoDeCobro(tipo: .enProceso, folio: "BT-7")
        XCTAssertNil(venta.seguimiento)
        XCTAssertTrue(TaquillaCola.puedeEnviarse(venta, ahora: inicio, reintentarRechazadas: false, ahoraManual: false))
        // Las demás «por revisar» nunca salen, y una rechazada cualquiera solo con «Reintentar».
        venta.conflicto = TaquillaConflictoDeCobro(tipo: .ventaFallida)
        XCTAssertFalse(TaquillaCola.puedeEnviarse(venta, ahora: inicio, reintentarRechazadas: true, ahoraManual: true))
        venta.conflicto = nil
        venta.error = "Session not found"
        XCTAssertFalse(TaquillaCola.puedeEnviarse(venta, ahora: inicio, reintentarRechazadas: false, ahoraManual: false))
        XCTAssertTrue(TaquillaCola.puedeEnviarse(venta, ahora: inicio, reintentarRechazadas: true, ahoraManual: false))
    }

    func testLosPlazosDeLosReintentosSeEspaciaYTopanEnCincoMinutos() {
        XCTAssertEqual(TaquillaSeguimiento.espera(reintentos: 0), 15)
        XCTAssertEqual(TaquillaSeguimiento.espera(reintentos: 1), 30)
        XCTAssertEqual(TaquillaSeguimiento.espera(reintentos: 2), 60)
        XCTAssertEqual(TaquillaSeguimiento.espera(reintentos: 3), 120)
        XCTAssertEqual(TaquillaSeguimiento.espera(reintentos: 4), 300)
        XCTAssertEqual(TaquillaSeguimiento.espera(reintentos: 40), 300)
    }

    func testSiDespuesLlegaOtroConflictoPasaAEseYYaNoSeReenvia() async {
        respuestasDeSync = [enProceso, rechazoDevolver]
        let reloj = RelojDePrueba(inicio)
        let caja = cajaEnProceso("proceso-luego-devolver", reloj: reloj)
        await caja.sincronizarCola()
        reloj.ahora = inicio + 16
        await caja.sincronizarCola()
        XCTAssertEqual(caja.porRevisar.first?.conflicto?.tipo, .porDevolver)
        XCTAssertNil(caja.porRevisar.first?.seguimiento)
        XCTAssertTrue(caja.enProceso.isEmpty)
        reloj.ahora = inicio + 4_000
        await caja.sincronizarCola()
        XCTAssertEqual(enviosDeSync, 2, "Una devolución no sale sola")
        caja.resolverPorRevisar(clientSaleId: "c1")
        XCTAssertEqual(caja.pendientesSinSenal, 0)
    }

    func testSiDespuesLlegaUnRechazoCualquieraYaNoEstaEnProceso() async {
        respuestasDeSync = [enProceso, #"{"synced":0,"failed":1,"errors":["Session not found"]}"#]
        let reloj = RelojDePrueba(inicio)
        let caja = cajaEnProceso("proceso-luego-rechazo", reloj: reloj)
        await caja.sincronizarCola()
        reloj.ahora = inicio + 16
        await caja.sincronizarCola()
        XCTAssertTrue(caja.enProceso.isEmpty)
        XCTAssertTrue(caja.porRevisar.isEmpty)
        XCTAssertEqual(caja.rechazadasSinSenal.count, 1)
        XCTAssertNil(caja.rechazadasSinSenal.first?.seguimiento)
    }

    func testUnaEnProcesoGuardadaSobreviveAReabrirLaApp() {
        let suite = "TaquillaConflictosCola.reabrir-proceso"
        let defaults = UserDefaults(suiteName: suite) ?? UserDefaults.standard
        defaults.removePersistentDomain(forName: suite)
        var cola = TaquillaCola()
        cola.agregar(ventaEnCola())
        cola.marcarConflicto(clientSaleId: "c1", conflicto: TaquillaConflictoDeCobro(tipo: .enProceso, folio: "BT-7"), ahora: inicio)
        let almacen = TaquillaColaAlmacen(defaults: defaults)
        almacen.guardar(cola, usuarioId: "u1")
        let leida = almacen.leer(usuarioId: "u1")
        XCTAssertEqual(leida.enProceso.count, 1)
        XCTAssertEqual(leida.enProceso.first?.seguimiento?.desde, inicio)
        XCTAssertEqual(leida.porRevisarConAccion.count, 0)
    }

    // MARK: Cerrar la caja con ventas en proceso: solo un supervisor, y no antes

    private func colaConEnProceso(reintentos: Int) -> TaquillaCola {
        var cola = TaquillaCola()
        cola.agregar(ventaEnCola())
        let proceso = TaquillaConflictoDeCobro(tipo: .enProceso, folio: "BT-7")
        let momentos: [Double] = [0, 16, 47, 108, 400]
        for i in 0...reintentos {
            cola.marcarConflicto(clientSaleId: "c1", conflicto: proceso, ahora: inicio + momentos[i])
        }
        return cola
    }

    func testUnSupervisorSoloPuedeCerrarPasadosQuinceMinutosYTresReintentos() {
        let conTres = colaConEnProceso(reintentos: 3)
        XCTAssertEqual(conTres.ventas[0].seguimiento?.reintentos, 3)
        // Tres reintentos pero solo 2 minutos: todavía no.
        XCTAssertFalse(TaquillaCierreConPendientes.puedeCerrarConSupervisor(ventas: conTres.ventas, ahora: inicio + 120))
        // Exactamente 15 minutos no es «más de 15 minutos».
        XCTAssertFalse(TaquillaCierreConPendientes.puedeCerrarConSupervisor(ventas: conTres.ventas, ahora: inicio + 900))
        XCTAssertTrue(TaquillaCierreConPendientes.puedeCerrarConSupervisor(ventas: conTres.ventas, ahora: inicio + 901))
        // Más de 15 minutos pero solo 2 reintentos: tampoco.
        let conDos = colaConEnProceso(reintentos: 2)
        XCTAssertFalse(TaquillaCierreConPendientes.puedeCerrarConSupervisor(ventas: conDos.ventas, ahora: inicio + 5_000))
        XCTAssertFalse(TaquillaCierreConPendientes.puedeCerrarConSupervisor(ventas: [], ahora: inicio + 5_000))
    }

    func testCualquierOtraVentaPendienteSigueBloqueandoElCierreAunConSupervisor() {
        var cola = colaConEnProceso(reintentos: 3)
        let tarde: Double = inicio + 5_000
        XCTAssertTrue(TaquillaCierreConPendientes.puedeCerrarConSupervisor(ventas: cola.ventas, ahora: tarde))
        // Una venta normal sin enviar.
        cola.agregar(ventaEnCola("c2"))
        XCTAssertFalse(TaquillaCierreConPendientes.puedeCerrarConSupervisor(ventas: cola.ventas, ahora: tarde))
        // Una por revisar que sí pide una acción (devolver).
        cola.marcarConflicto(
            clientSaleId: "c2", conflicto: TaquillaConflictoDeCobro(tipo: .porDevolver, monto: 500, folio: "BT-12", metodo: "CASH"),
            ahora: tarde
        )
        XCTAssertFalse(TaquillaCierreConPendientes.puedeCerrarConSupervisor(ventas: cola.ventas, ahora: tarde))
        // Una rechazada por otra causa.
        var otra = colaConEnProceso(reintentos: 3)
        otra.agregar(ventaEnCola("c3"))
        otra.marcarRechazo(clientSaleId: "c3", motivo: "Los lugares ya no estaban disponibles. Avisa a tu supervisor.")
        XCTAssertFalse(TaquillaCierreConPendientes.puedeCerrarConSupervisor(ventas: otra.ventas, ahora: tarde))
    }

    private func resumenParaCerrar() -> TaquillaResumen {
        return TaquillaResumen(
            transacciones: 4, ventaTotal: 1_130, efectivo: 630, tarjeta: 500, cortesias: 0, fondo: 0, retiros: 0,
            efectivoEsperado: 630, umbralPin: 50, inicio: "2026-12-11T23:04:00.000Z", recientes: []
        )
    }

    private func pedidosA(_ ruta: String) -> Int {
        return ProtocoloFalso.peticiones.filter { (p: URLRequest) -> Bool in (p.url?.path ?? "").hasSuffix(ruta) }.count
    }

    /// La caja con una venta que ya lleva 4 respuestas de «en proceso» (3 reintentos), el API inventado con el PIN y el cierre, y el
    /// modelo de Corte.
    private func cajaParaCerrarConSupervisor(
        _ nombre: String, reloj: RelojDePrueba, pin: GuionDeRespuestas
    ) async -> (TaquillaCaja, TaquillaCorteModelo) {
        respuestasDeSync = [enProceso]
        let caja = cajaEnProceso(nombre, reloj: reloj)
        for atraso in [0.0, 16, 47, 108] {
            reloj.ahora = inicio + atraso
            await caja.sincronizarCola()
        }
        XCTAssertEqual(caja.porRevisar.first?.seguimiento?.reintentos, 3)
        let sync = self.guion
        let cierre = #"{"expectedCash":630,"closingCashCounted":630,"variance":0,"totalRevenue":1130,"totalTransactions":4}"#
        ProtocoloFalso.respuesta = { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            let ruta: String = peticion.url?.path ?? ""
            if ruta.contains("/taquilla/offline/sync/") { return sync.siguiente() }
            if ruta.hasSuffix("/taquilla/manager-pin/verify") { return pin.siguiente() }
            if ruta.hasSuffix("/taquilla/session/end") { return (200, cierre) }
            if ruta.hasSuffix("/taquilla/ventas") { return (404, sinLaRutaDeVentas) }
            return (404, "{}")
        }
        let modelo = TaquillaCorteModelo()
        modelo.configurar(caja: caja)
        modelo.registrar(resumen: resumenParaCerrar())
        return (caja, modelo)
    }

    func testCerrarConSupervisorPideElPinLoComprueboYDejaLaVentaPorRevisar() async {
        let pin = GuionDeRespuestas()
        pin.poner([(403, #"{"statusCode":403,"message":"PIN de gerente inválido"}"#), (200, "{}")])
        let reloj = RelojDePrueba(inicio)
        let (caja, modelo) = await cajaParaCerrarConSupervisor("cerrar-supervisor", reloj: reloj, pin: pin)

        // 2 minutos después todavía no hay salida: ni con PIN.
        reloj.ahora = inicio + 120
        XCTAssertFalse(caja.cierreConSupervisorPosible)
        modelo.empezarCierre(con: resumenParaCerrar(), conSupervisor: true)
        await modelo.cerrar(contadoTexto: "630", pin: "1234")
        XCTAssertNil(modelo.cierre)
        XCTAssertEqual(pedidosA("/taquilla/session/end"), 0)
        XCTAssertEqual(pedidosA("/taquilla/manager-pin/verify"), 0, "Ni se pregunta el PIN antes de tiempo")

        // Pasados los 15 minutos: se pide el PIN; sin él no se cierra.
        reloj.ahora = inicio + 1_000
        XCTAssertTrue(caja.cierreConSupervisorPosible)
        modelo.empezarCierre(con: resumenParaCerrar(), conSupervisor: true)
        await modelo.cerrar(contadoTexto: "630", pin: "")
        XCTAssertNil(modelo.cierre)
        XCTAssertEqual(pedidosA("/taquilla/session/end"), 0)

        // PIN equivocado: no cierra.
        await modelo.cerrar(contadoTexto: "630", pin: "0000")
        XCTAssertNil(modelo.cierre)
        XCTAssertEqual(modelo.pinFallo, .invalido)
        XCTAssertEqual(pedidosA("/taquilla/session/end"), 0)

        // PIN bueno: cierra y la venta queda en la cola, «Por revisar», sin borrarla ni darla por vendida o devuelta.
        await modelo.cerrar(contadoTexto: "630", pin: "1234")
        XCTAssertNotNil(modelo.cierre)
        XCTAssertEqual(pedidosA("/taquilla/session/end"), 1)
        XCTAssertEqual(caja.pendientesSinSenal, 1)
        XCTAssertEqual(caja.enProceso.count, 1)
        XCTAssertEqual(modelo.enProcesoAlCerrar.count, 1)
        XCTAssertTrue(caja.devoluciones.isEmpty)
        XCTAssertTrue(TaquillaTextosConflicto.lineaPorRevisar(modelo.enProcesoAlCerrar[0]).contains("BT-7"))
    }

    func testSinElModoSupervisorCerrarConUnaVentaEnProcesoSigueBloqueado() async {
        let pin = GuionDeRespuestas()
        pin.poner([(200, "{}")])
        let reloj = RelojDePrueba(inicio)
        let (caja, modelo) = await cajaParaCerrarConSupervisor("cerrar-sin-modo", reloj: reloj, pin: pin)
        reloj.ahora = inicio + 5_000
        XCTAssertTrue(caja.cierreConSupervisorPosible)
        // La hoja normal (sin «Cerrar con supervisor») ni siquiera con un PIN bueno cierra.
        modelo.empezarCierre(con: resumenParaCerrar())
        await modelo.cerrar(contadoTexto: "630", pin: "1234")
        XCTAssertNil(modelo.cierre)
        XCTAssertNotNil(modelo.errorCierre)
        XCTAssertEqual(pedidosA("/taquilla/session/end"), 0)
        XCTAssertEqual(pedidosA("/taquilla/manager-pin/verify"), 0)
    }
}
