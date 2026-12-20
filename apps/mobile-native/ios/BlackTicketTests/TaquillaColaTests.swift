import XCTest
@testable import BlackTicket

// T5: vender sin señal. La cola de ventas en efectivo, el total estimado, lo que sí y no se puede vender sin señal y la
// respuesta de `offline/sync`. Lógica pura: no toca la red ni dibuja nada.

private func ventaEnCola(
    _ id: String, total: Double = 500, creada: Double = 1_000, estimado: Bool = false
) -> TaquillaVentaEnCola {
    return TaquillaVentaEnCola(
        clientSaleId: id,
        terminalId: "t-1",
        sessionId: "s-1",
        checkoutJson: #"{"eventId":"e-1","offerId":"o-1","quantity":1,"paymentMethod":"CASH","clientSaleId":"\#(id)"}"#,
        total: total,
        estimado: estimado,
        boletos: 1,
        resumen: "1 × General",
        creada: creada,
        intentos: 0,
        error: nil,
        recibido: 500,
        cambio: 0
    )
}

private func ventaDePrueba(
    metodo: TaquillaMetodoPago = .efectivo, tipos: [String: Int] = [:], codigo: String = ""
) -> TaquillaVenta {
    var venta = TaquillaVenta(eventId: "e-1", offerId: "o-1", cantidad: 2, metodo: metodo, tipos: tipos)
    venta.codigoPromo = codigo
    return venta
}

final class TaquillaColaTests: XCTestCase {

    func testLaMismaVentaNoSeGuardaDosVeces() {
        var cola = TaquillaCola()
        XCTAssertTrue(cola.agregar(ventaEnCola("a")))
        XCTAssertFalse(cola.agregar(ventaEnCola("a", total: 999)))
        XCTAssertEqual(cola.cantidad, 1)
        // Se queda la primera.
        XCTAssertEqual(cola.ventas[0].total, 500)
    }

    func testSeEnvianDeLaMasViejaALaMasNueva() {
        var cola = TaquillaCola()
        cola.agregar(ventaEnCola("tarde", creada: 3_000))
        cola.agregar(ventaEnCola("temprano", creada: 1_000))
        cola.agregar(ventaEnCola("medio", creada: 2_000))
        XCTAssertEqual(cola.ventas.map { $0.clientSaleId }, ["temprano", "medio", "tarde"])
        let reconstruida = TaquillaCola(ventas: [ventaEnCola("b", creada: 2), ventaEnCola("a", creada: 1)])
        XCTAssertEqual(reconstruida.ventas.map { $0.clientSaleId }, ["a", "b"])
    }

    func testElTotalPendienteSumaLoGuardado() {
        var cola = TaquillaCola()
        XCTAssertTrue(cola.estaVacia)
        XCTAssertEqual(cola.totalPendiente, 0)
        cola.agregar(ventaEnCola("a", total: 502.2))
        cola.agregar(ventaEnCola("b", total: 1004.4, creada: 2_000))
        XCTAssertEqual(cola.totalPendiente, 1506.6, accuracy: 0.001)
        cola.quitar(clientSaleId: "a")
        XCTAssertEqual(cola.cantidad, 1)
        XCTAssertEqual(cola.totalPendiente, 1004.4, accuracy: 0.001)
    }

    func testUnRechazoQuedaConSuMotivoYNoSaleDeLaCola() {
        var cola = TaquillaCola()
        cola.agregar(ventaEnCola("a"))
        cola.agregar(ventaEnCola("b", creada: 2_000))
        cola.marcarRechazo(clientSaleId: "a", motivo: "Los lugares ya no estaban disponibles.")
        XCTAssertEqual(cola.cantidad, 2)
        XCTAssertEqual(cola.rechazadas.map { $0.clientSaleId }, ["a"])
        XCTAssertEqual(cola.rechazadas[0].error, "Los lugares ya no estaban disponibles.")
        XCTAssertEqual(cola.rechazadas[0].intentos, 1)
    }

    func testUnIntentoSinSenalNoEsUnRechazo() {
        var cola = TaquillaCola()
        cola.agregar(ventaEnCola("a"))
        cola.marcarIntento(clientSaleId: "a")
        cola.marcarIntento(clientSaleId: "a")
        XCTAssertEqual(cola.ventas[0].intentos, 2)
        XCTAssertNil(cola.ventas[0].error)
        XCTAssertTrue(cola.rechazadas.isEmpty)
    }

    func testLaColaSeGuardaPorCuenta() {
        let suite = "bt.pruebas.cola.\(UUID().uuidString)"
        guard let defaults = UserDefaults(suiteName: suite) else { return XCTFail("sin UserDefaults de prueba") }
        defer { defaults.removePersistentDomain(forName: suite) }
        let almacen = TaquillaColaAlmacen(defaults: defaults)
        var cola = TaquillaCola()
        cola.agregar(ventaEnCola("a"))
        almacen.guardar(cola, usuarioId: "ana")
        XCTAssertEqual(almacen.leer(usuarioId: "ana").cantidad, 1)
        XCTAssertEqual(almacen.leer(usuarioId: "ana").ventas[0].clientSaleId, "a")
        // Otro cajero en el mismo teléfono no ve esas ventas.
        XCTAssertTrue(almacen.leer(usuarioId: "beto").estaVacia)
        // Vaciada, no queda nada guardado.
        almacen.guardar(TaquillaCola(), usuarioId: "ana")
        XCTAssertTrue(almacen.leer(usuarioId: "ana").estaVacia)
    }

    func testLaTransaccionLlevaElCheckoutComoObjeto() {
        let t = ventaEnCola("clave-1").transaccion()
        XCTAssertEqual(t["clientSaleId"] as? String, "clave-1")
        XCTAssertEqual(t["sessionId"] as? String, "s-1")
        let datos = t["checkoutData"] as? [String: Any]
        XCTAssertEqual(datos?["paymentMethod"] as? String, "CASH")
        XCTAssertEqual(datos?["clientSaleId"] as? String, "clave-1")
        XCTAssertEqual(datos?["quantity"] as? Int, 1)
    }

    func testLaVentaEnColaSobreviveAlJSON() throws {
        var venta = ventaEnCola("a", estimado: true)
        venta.error = "No"
        let copia = try JSONDecoder().decode(TaquillaVentaEnCola.self, from: JSONEncoder().encode(venta))
        XCTAssertEqual(copia, venta)
    }
}

final class TaquillaRespuestaSyncTests: XCTestCase {

    private func leer(_ texto: String) throws -> TaquillaResultadoSync {
        return try JSONDecoder().decode(TaquillaResultadoSync.self, from: Data(texto.utf8))
    }

    func testUnaVentaAceptada() throws {
        let r = try leer(#"{"synced":1,"failed":0,"errors":[],"mode":"offline"}"#)
        XCTAssertEqual(r.enviadas, 1)
        XCTAssertEqual(r.rechazadas, 0)
        XCTAssertTrue(r.aceptada)
    }

    func testUnaVentaRechazadaTraeSuMotivo() throws {
        let r = try leer(#"{"synced":0,"failed":1,"errors":["Tickets are no longer available"]}"#)
        XCTAssertFalse(r.aceptada)
        XCTAssertEqual(r.rechazadas, 1)
        XCTAssertEqual(r.errores, ["Tickets are no longer available"])
    }

    func testFailedComoListaSeCuenta() throws {
        let r = try leer(#"{"synced":0,"failed":["a","b"],"errors":[]}"#)
        XCTAssertEqual(r.rechazadas, 2)
    }

    func testSinNadaNoEsAceptada() throws {
        let r = try leer("{}")
        XCTAssertFalse(r.aceptada)
    }
}

final class TaquillaSinSenalTests: XCTestCase {

    func testSoloElEfectivoSimpleSeVendeSinSenal() {
        XCTAssertNil(TaquillaSinSenal.razonQueNoPuede(ventaDePrueba()))
        XCTAssertEqual(TaquillaSinSenal.razonQueNoPuede(ventaDePrueba(metodo: .tarjeta)), TaquillaSinSenal.soloEfectivo)
        XCTAssertEqual(TaquillaSinSenal.razonQueNoPuede(ventaDePrueba(metodo: .mixto)), TaquillaSinSenal.soloEfectivo)
        XCTAssertNotNil(TaquillaSinSenal.razonQueNoPuede(ventaDePrueba(metodo: .cortesia)))
        XCTAssertNotNil(TaquillaSinSenal.razonQueNoPuede(ventaDePrueba(codigo: "AMIGOS")))
        XCTAssertNotNil(TaquillaSinSenal.razonQueNoPuede(ventaDePrueba(tipos: ["nino": 1])))
        // Un código en blanco no cuenta.
        XCTAssertNil(TaquillaSinSenal.razonQueNoPuede(ventaDePrueba(codigo: "   ")))
    }

    func testElTotalEstimadoUsaLoQueSeSabe() {
        // Con una cotización del servidor se usa tal cual.
        let cotizado = TaquillaSinSenal.estimar(totalCotizado: 1004.4, porBoletoUltimo: 400, precioLista: 450, cantidad: 2)
        XCTAssertEqual(cotizado.total, 1004.4, accuracy: 0.001)
        XCTAssertFalse(cotizado.aproximado)
        // Sin ella, el último «por boleto» de la zona (con cargos e IVA).
        let recordado = TaquillaSinSenal.estimar(totalCotizado: nil, porBoletoUltimo: 502.2, precioLista: 450, cantidad: 2)
        XCTAssertEqual(recordado.total, 1004.4, accuracy: 0.001)
        XCTAssertTrue(recordado.aproximado)
        // Sin nada, el precio de lista.
        let lista = TaquillaSinSenal.estimar(totalCotizado: nil, porBoletoUltimo: nil, precioLista: 450, cantidad: 3)
        XCTAssertEqual(lista.total, 1350, accuracy: 0.001)
        XCTAssertTrue(lista.aproximado)
        // Una cotización en cero no sirve: se estima.
        let enCero = TaquillaSinSenal.estimar(totalCotizado: 0, porBoletoUltimo: nil, precioLista: 100, cantidad: 1)
        XCTAssertEqual(enCero.total, 100, accuracy: 0.001)
        XCTAssertTrue(enCero.aproximado)
    }

    func testElPorBoletoSalePorBoleto() {
        XCTAssertEqual(TaquillaSinSenal.porBoleto(total: 1004.4, cantidad: 2) ?? 0, 502.2, accuracy: 0.001)
        XCTAssertNil(TaquillaSinSenal.porBoleto(total: 0, cantidad: 2))
        XCTAssertNil(TaquillaSinSenal.porBoleto(total: 100, cantidad: 0))
    }

    func testLosTextosDeLasVentasSinEnviar() {
        XCTAssertEqual(TaquillaSinSenal.textoPendientes(3), "3 por enviar")
        XCTAssertTrue(TaquillaSinSenal.textoNoCerrar(1).contains("1 venta sin enviar"))
        XCTAssertTrue(TaquillaSinSenal.textoNoCerrar(4).contains("4 ventas sin enviar"))
    }

    func testElMotivoDelRechazoSeDiceParaElCajero() {
        XCTAssertTrue(TaquillaSinSenal.motivoDeRechazo(["Session not found"]).contains("turno"))
        XCTAssertTrue(TaquillaSinSenal.motivoDeRechazo(["Seats are not available"]).contains("lugares"))
        XCTAssertTrue(TaquillaSinSenal.motivoDeRechazo([]).contains("Avisa a tu supervisor"))
        XCTAssertTrue(TaquillaSinSenal.motivoDeRechazo(["Something odd happened"]).contains("Avisa a tu supervisor"))
        // Si el servidor ya habló en español, se dice tal cual.
        XCTAssertEqual(
            TaquillaSinSenal.motivoDeRechazo(["La función ya no está a la venta."]),
            "La función ya no está a la venta."
        )
    }
}

final class TaquillaCopiaDeFuncionesTests: XCTestCase {

    func testLasFuncionesYLosPreciosSeGuardanPorCuenta() {
        let suite = "bt.pruebas.copia.\(UUID().uuidString)"
        guard let defaults = UserDefaults(suiteName: suite) else { return XCTFail("sin UserDefaults de prueba") }
        defer { defaults.removePersistentDomain(forName: suite) }
        let almacen = TaquillaAlmacen(defaults: defaults)
        XCTAssertNil(almacen.funcionesEnCache(usuarioId: "ana"))
        XCTAssertNil(almacen.momentoDeLasFunciones(usuarioId: "ana"))
        let datos = Data(#"{"data":[]}"#.utf8)
        almacen.guardarFuncionesEnCache(datos, usuarioId: "ana")
        XCTAssertEqual(almacen.funcionesEnCache(usuarioId: "ana"), datos)
        XCTAssertNotNil(almacen.momentoDeLasFunciones(usuarioId: "ana"))
        XCTAssertNil(almacen.funcionesEnCache(usuarioId: "beto"))
        // Lo que pesa demasiado no se guarda.
        almacen.guardarFuncionesEnCache(Data(count: 950_000), usuarioId: "beto")
        XCTAssertNil(almacen.funcionesEnCache(usuarioId: "beto"))

        XCTAssertTrue(almacen.porBoleto(usuarioId: "ana").isEmpty)
        almacen.guardarPorBoleto(["o-1": 502.2], usuarioId: "ana")
        XCTAssertEqual(almacen.porBoleto(usuarioId: "ana")["o-1"] ?? 0, 502.2, accuracy: 0.001)
        XCTAssertTrue(almacen.porBoleto(usuarioId: "beto").isEmpty)
    }

    func testLaCopiaSirveHastaPorUnDiaYMedio() {
        XCTAssertEqual(TaquillaSinSenal.vigenciaDeLasFunciones, 36 * 3600, accuracy: 0.1)
    }
}
