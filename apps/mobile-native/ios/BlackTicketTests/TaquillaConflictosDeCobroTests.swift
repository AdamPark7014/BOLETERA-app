import XCTest

@testable import BlackTicket

// Los tres 409 del cobro de taquilla (21-12-2026): ORDER_TOTAL_CHANGED, SETTLEMENT_REFUND_REQUIRED y ORDER_FAILED, y el
// `expectedTotal` que los provoca. Contra el API inventado (`ProtocoloFalso`): no sale ninguna petición real ni se cobra nada.
// Los textos son los de `packages/shared/src/checkout-conflict.ts` (web y Android).

private let cuerpoTotalCambio = #"{"statusCode":409,"code":"ORDER_TOTAL_CHANGED","message":"El total cambió de $500.00 a $575.00. Confírmalo para continuar.","expectedTotal":500,"total":"575","currency":"MXN"}"#
private let cuerpoPorDevolver = #"{"statusCode":409,"code":"SETTLEMENT_REFUND_REQUIRED","message":"No se pudieron emitir los boletos. Devuelve $500.00 en efectivo al cliente.","publicId":"BT-12","refundAmount":500,"currency":"MXN","paymentMethod":"CASH","reason":"seat_lost"}"#
private let cuerpoFallida = #"{"statusCode":409,"code":"ORDER_FAILED","message":"La venta BT-9 no se completó. Vuelve a intentarlo desde el inicio.","publicId":"BT-9"}"#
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

    func testUnaDevolucionGuardadaSeLeeIgualAlReabrirLaApp() {
        let suite = "TaquillaConflictos.devoluciones"
        let defaults = UserDefaults(suiteName: suite) ?? UserDefaults.standard
        defaults.removePersistentDomain(forName: suite)
        let almacen = TaquillaDevolucionesAlmacen(defaults: defaults)
        let d = TaquillaDevolucion.porCancelar(
            monto: 500, metodo: .mixto, tarjeta: 300, moneda: "MXN", idLocal: "local-1", ahora: "2026-12-21T17:00:00.000Z"
        )
        almacen.guardar([d], usuarioId: "u1")
        XCTAssertEqual(TaquillaDevolucionesAlmacen(defaults: defaults).lista(usuarioId: "u1"), [d])
        XCTAssertEqual(almacen.lista(usuarioId: "u2"), [])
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
        ProtocoloFalso.respuesta = { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            let ruta: String = peticion.url?.path ?? ""
            if ruta.hasSuffix("/taquilla/events") { return (200, funciones) }
            if ruta.hasSuffix("/pricing/calculate-cart") { return (200, cotizacion) }
            if ruta.hasSuffix("/taquilla/checkout") { return guion.siguiente() }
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

    func testTotalCambiadoConLaTerminalYaCobradaPideLaDiferenciaYGuardaElAvisoEnElCorte() async throws {
        cobros = [(409, cuerpoTotalCambio), (200, cobroListo575)]
        let (modelo, caja, _) = try await armar("total-tarjeta", metodo: .tarjeta)
        await modelo.cobrar(recibidoTexto: "", totalEsperado: 500)
        XCTAssertEqual(modelo.totalCambiado?.enTerminal, 500)
        XCTAssertEqual(modelo.totalCambiado?.aviso.confirmar, "Ya cobré los $75.00")
        XCTAssertEqual(modelo.totalCambiado?.aviso.cancelar, "Cancelar y devolver $500.00")
        XCTAssertEqual(caja.incidentes.first?.tipo, .totalCambio, "Si se cierra la app, el cobro de la terminal sigue en el Corte")
        XCTAssertEqual(caja.incidentes.first?.monto, 500)

        let esperado = modelo.aceptarTotalCambiado()
        await modelo.cobrar(recibidoTexto: "", totalEsperado: esperado)
        let pedidos = pedidosDeCobro()
        XCTAssertEqual(pedidos.count, 2)
        XCTAssertEqual(pedidos[0]["clientSaleId"] as? String, pedidos[1]["clientSaleId"] as? String)
        XCTAssertEqual(pedidos[1]["expectedTotal"] as? Double, 575)
        XCTAssertNotNil(modelo.cobrado)
        XCTAssertTrue(caja.incidentes.isEmpty, "Al registrarse la venta el aviso se resuelve solo")
    }

    func testCancelarConLaTerminalYaCobradaDejaLaDevolucionDeTodoLoCobrado() async throws {
        cobros = [(409, cuerpoTotalCambio)]
        let (modelo, caja, _) = try await armar("total-cancelar-tarjeta", metodo: .tarjeta)
        await modelo.cobrar(recibidoTexto: "", totalEsperado: 500)
        XCTAssertTrue(modelo.cancelarTotalCambiado())
        let d = caja.devolucionActual
        XCTAssertEqual(d?.monto, 500)
        XCTAssertEqual(d?.tarjeta, 500)
        XCTAssertEqual(d?.efectivo, 0)
        XCTAssertEqual(d?.origen, .totalCancelado)
        XCTAssertTrue(caja.incidentes.isEmpty, "La devolución ya lo dice: no se cuenta dos veces")
        XCTAssertTrue(modelo.devolverAlCerrar)
        let antes = pedidosDeCobro().count
        await modelo.cobrar(recibidoTexto: "", totalEsperado: 500)
        XCTAssertEqual(pedidosDeCobro().count, antes, "Con una devolución por hacer no se cobra")
    }

    func testEnElMixtoLaDiferenciaSubeElEfectivoYLaTarjetaYaCobradaNoSeMueve() async throws {
        cobros = [(409, cuerpoTotalCambio), (200, cobroListo575)]
        let (modelo, _, _) = try await armar("total-mixto", metodo: .mixto)
        modelo.efectivoMixtoTexto = "200"
        await modelo.cobrar(recibidoTexto: "", totalEsperado: 500)
        XCTAssertEqual(modelo.totalCambiado?.enTerminal, 300, "La terminal cobró la parte de tarjeta")
        XCTAssertEqual(
            modelo.totalCambiado?.aviso.lineas,
            ["La tarjeta ya cobró $300.00. El total ahora es $575.00: faltan $75.00 en efectivo."]
        )
        let esperado = modelo.aceptarTotalCambiado()
        XCTAssertEqual(modelo.efectivoMixto, 275)
        await modelo.cobrar(recibidoTexto: "", totalEsperado: esperado)
        let pedidos = pedidosDeCobro()
        XCTAssertEqual(pedidos.count, 2)
        let partes = (pedidos[1]["paymentParts"] as? [[String: Any]]) ?? []
        let efectivo: Double = partes.first(where: { ($0["method"] as? String) == "CASH" })?["amount"] as? Double ?? -1
        let tarjeta: Double = partes.first(where: { ($0["method"] as? String) == "CARD" })?["amount"] as? Double ?? -1
        XCTAssertEqual(efectivo, 275, accuracy: 0.001)
        XCTAssertEqual(tarjeta, 300, accuracy: 0.001)
        XCTAssertEqual(pedidos[0]["clientSaleId"] as? String, pedidos[1]["clientSaleId"] as? String)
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
        await modelo.cobrar(recibidoTexto: "", totalEsperado: 500)
        XCTAssertEqual(caja.devolucionActual?.tarjeta, 500)
        XCTAssertEqual(caja.devolucionActual?.efectivo, 0)
    }

    func testPorDevolverEnUnMixtoSeReparteEnEfectivoYTarjeta() async throws {
        cobros = [(409, cuerpoPorDevolver)]
        let (modelo, caja, _) = try await armar("por-devolver-mixto", metodo: .mixto)
        modelo.efectivoMixtoTexto = "200"
        await modelo.cobrar(recibidoTexto: "", totalEsperado: 500)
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

    func testVentaFallidaConTarjetaDejaElAvisoDeLaTerminalHastaQueLaVentaSeRegistra() async throws {
        cobros = [(409, cuerpoFallida), (200, cobroListo)]
        let (modelo, caja, _) = try await armar("fallida-tarjeta", metodo: .tarjeta)
        await modelo.cobrar(recibidoTexto: "", totalEsperado: 500)
        XCTAssertEqual(caja.incidentes.first?.tipo, .ventaFallida)
        XCTAssertEqual(caja.incidentes.count, 1)
        _ = await esperar { modelo.totalVerificado }
        await modelo.cobrar(recibidoTexto: "", totalEsperado: 500)
        XCTAssertNotNil(modelo.cobrado)
        XCTAssertTrue(caja.incidentes.isEmpty, "Registrada con la clave nueva: el cobro de la terminal ya tiene venta")
    }

    // MARK: Reintento incierto: misma clave

    func testUnReintentoPorMalaSenalLlevaLaMismaClave() async throws {
        // 502 y no 503: el cliente reintenta solo los 503 (con espera) y aquí se prueba el reintento del cajero.
        cobros = [(502, "{}"), (200, cobroListo)]
        let (modelo, _, _) = try await armar("incierto")
        await modelo.cobrar(recibidoTexto: "")
        XCTAssertTrue(modelo.hayCobroSinConfirmar)
        await modelo.cobrar(recibidoTexto: "")
        let pedidos = pedidosDeCobro()
        XCTAssertEqual(pedidos.count, 2)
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
}
