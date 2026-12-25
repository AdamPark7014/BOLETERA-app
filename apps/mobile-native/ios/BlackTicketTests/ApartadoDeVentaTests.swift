import XCTest

@testable import BlackTicket

/// La caja nunca manda apartados de otra venta (400 `HOLDS_MISMATCH` del API).
final class ApartadoDeVentaTests: XCTestCase {

    private let apartado = TaquillaApartado(holdIds: ["h1", "h2", "h3"], vence: Date(timeIntervalSince1970: 1_798_200_000))

    private func clave(cantidad: Int = 3, zona: String = "luneta", funcion: String = "ev1", asientos: [String] = []) -> String {
        var venta = TaquillaVenta(eventId: funcion, offerId: zona, cantidad: cantidad, metodo: .efectivo, tipos: [:])
        venta.asientos = asientos
        return ApartadoDeVenta.clave(sessionId: "turno1", venta: venta)
    }

    func testLaClaveCambiaConCantidadZonaFuncionOAsientos() {
        let base: String = clave()
        XCTAssertNotEqual(base, clave(cantidad: 2))
        XCTAssertNotEqual(base, clave(zona: "balcon"))
        XCTAssertNotEqual(base, clave(funcion: "ev2"))
        XCTAssertNotEqual(base, clave(asientos: ["a1", "a2", "a3"]))
        XCTAssertEqual(clave(asientos: ["a2", "a1"]), clave(asientos: ["a1", "a2"]))
    }

    func testSoloSeMandanLosApartadosDeEstaVenta() {
        XCTAssertEqual(ApartadoDeVenta.holdIds(apartado, claveApartada: clave(), claveVenta: clave()), ["h1", "h2", "h3"])
        // La reconciliación bajó la cantidad o cambió la zona con los apartados de antes en la mano.
        XCTAssertNil(ApartadoDeVenta.holdIds(apartado, claveApartada: clave(), claveVenta: clave(cantidad: 2)))
        XCTAssertNil(ApartadoDeVenta.holdIds(apartado, claveApartada: clave(), claveVenta: clave(zona: "balcon")))
        XCTAssertNil(ApartadoDeVenta.holdIds(apartado, claveApartada: nil, claveVenta: clave()))
        XCTAssertNil(ApartadoDeVenta.holdIds(nil, claveApartada: clave(), claveVenta: clave()))
    }

    func testConOtraVentaSeReapartaYSiNoSePuedeNoSeCobra() {
        XCTAssertEqual(
            ApartadoDeVenta.alCobrar(hayApartado: true, claveApartada: clave(), claveVenta: clave(), cambioPendiente: false), .cobrar)
        XCTAssertEqual(
            ApartadoDeVenta.alCobrar(hayApartado: true, claveApartada: clave(), claveVenta: clave(cantidad: 2), cambioPendiente: false),
            .reapartar)
        XCTAssertEqual(
            ApartadoDeVenta.alCobrar(hayApartado: false, claveApartada: nil, claveVenta: clave(cantidad: 2), cambioPendiente: true),
            .bloquear)
        // Sin haber apartado nunca (sin señal al abrir) se sigue como siempre: el servidor aparta al cobrar.
        XCTAssertEqual(
            ApartadoDeVenta.alCobrar(hayApartado: false, claveApartada: nil, claveVenta: clave(), cambioPendiente: false), .cobrar)
    }

    func testLibresNoRecortaLoQueYaEstaApartado() {
        XCTAssertTrue(
            ApartadoDeVenta.eleccionAsegurada(cobroAbierto: true, hayApartado: true, claveApartada: clave(), claveVenta: clave()))
        XCTAssertFalse(
            ApartadoDeVenta.eleccionAsegurada(cobroAbierto: false, hayApartado: true, claveApartada: clave(), claveVenta: clave()))
        XCTAssertFalse(
            ApartadoDeVenta.eleccionAsegurada(cobroAbierto: true, hayApartado: false, claveApartada: clave(), claveVenta: clave()))
        XCTAssertFalse(
            ApartadoDeVenta.eleccionAsegurada(
                cobroAbierto: true, hayApartado: true, claveApartada: clave(), claveVenta: clave(cantidad: 2)))
        XCTAssertFalse(
            ApartadoDeVenta.eleccionAsegurada(cobroAbierto: true, hayApartado: true, claveApartada: nil, claveVenta: nil))
    }

    func testSoloSePidenLugaresSiNoHayLosDeEstaVenta() {
        XCTAssertFalse(ApartadoDeVenta.hayQuePedir(vigente: true, mismaVenta: true))
        XCTAssertTrue(ApartadoDeVenta.hayQuePedir(vigente: false, mismaVenta: true))
        XCTAssertTrue(ApartadoDeVenta.hayQuePedir(vigente: true, mismaVenta: false))
        XCTAssertTrue(TaquillaApartados.debeRenovar(apartado, ahora: apartado.vence.addingTimeInterval(-90)))
    }

    private func falla(_ codigo: Int, _ error: String? = nil) -> () async throws -> TaquillaApartado {
        let json: String = error == nil ? #"{"message":"x"}"# : "{\"code\":\"\(error ?? "")\",\"message\":\"x\"}"
        return { throw ApiError.desde(codigo: codigo, cuerpo: Data(json.utf8)) }
    }

    func testRenovarYConsultarUsanLasRutasDeLaCajaYLosSegundosDelServidor() {
        XCTAssertEqual(TaquillaApartados.rutaRenovar, "inventory/staff/holds/renew")
        XCTAssertEqual(TaquillaApartados.rutaEstado, "inventory/staff/holds/status")
        let ahora = Date(timeIntervalSince1970: 1_798_000_000)
        let conDos = TaquillaRespuestaApartado(holdIds: ["h1"], expiraEn: Formato.iso(ahora.addingTimeInterval(900)), segundos: 90)
        XCTAssertEqual(TaquillaApartados.apartadoConTiempo(conDos, ahora: ahora)?.segundosRestantes(ahora: ahora), 90)
        let enCero = TaquillaRespuestaApartado(holdIds: ["h1"], expiraEn: nil, segundos: 0)
        XCTAssertEqual(TaquillaApartados.apartadoConTiempo(enCero, ahora: ahora)?.segundosRestantes(ahora: ahora), 0)
        XCTAssertNil(TaquillaApartados.apartadoConTiempo(
            TaquillaRespuestaApartado(holdIds: ["h1"], expiraEn: nil, segundos: nil), ahora: ahora))
    }

    func testLaCajaSoloRenuevaSiLaCajeraSigueEnElCobro() {
        let abierto = apartado.vence.addingTimeInterval(-300)
        // Sin tocar nada desde que abrió el cobro: al faltar 90 s ya pasaron más de 3 minutos.
        let alguna: Bool = (0...300).contains { (t: Int) in
            TaquillaApartados.tocaRenovar(apartado, ahora: abierto.addingTimeInterval(Double(t)), ultimaActividad: abierto)
        }
        XCTAssertFalse(alguna)
        let alFinal = apartado.vence.addingTimeInterval(-80)
        XCTAssertTrue(TaquillaApartados.tocaRenovar(apartado, ahora: alFinal, ultimaActividad: alFinal.addingTimeInterval(-60)))
        XCTAssertFalse(TaquillaApartados.tocaRenovar(apartado, ahora: alFinal, ultimaActividad: nil))
    }

    func testLoQueDiceElServidorDecideSiElApartadoSigue() async {
        let vivo = apartado
        let conVida = await ApartadoDeVenta.preguntar { vivo }
        XCTAssertEqual(conVida, .vivo(vivo))
        for codigo in ["HOLD_EXPIRED", "HOLD_NOT_YOURS", "HOLD_CONVERTED"] {
            let r = await ApartadoDeVenta.preguntar(falla(409, codigo))
            XCTAssertEqual(r, .muerto, codigo)
        }
        // API anterior (sin la ruta), tope o pagando: no se suelta ni se insiste; corre el reloj.
        for quieto in [falla(404), falla(409, "HOLD_RENEW_LIMIT"), falla(409, "SEAT_PAYING")] {
            let r = await ApartadoDeVenta.preguntar(quieto)
            XCTAssertEqual(r, .conservar(volverAProbar: false))
        }
        let caido = await ApartadoDeVenta.preguntar(falla(503))
        XCTAssertEqual(caido, .conservar(volverAProbar: true))
    }

    func testAlReabrirSeConsultaYSiViveSeSigueConElSinSoltarlo() async {
        let antes = apartado.vence.addingTimeInterval(-200)
        var mio = apartado
        mio.venta = "venta"
        let otro = TaquillaApartado(holdIds: ["x"], vence: apartado.vence, venta: "otra")
        let nuevoVence = apartado.vence.addingTimeInterval(100)
        let r = await ApartadoDeVenta.retomar([otro, mio], venta: "venta", ahora: antes) { ids in
            TaquillaApartado(holdIds: ids, vence: nuevoVence)
        }
        XCTAssertEqual(r.sigue, TaquillaApartado(holdIds: mio.holdIds, vence: nuevoVence, venta: "venta"))
        XCTAssertEqual(r.porSoltar, [otro])
        XCTAssertEqual(r.enDuda, [])
        // API anterior: no sabe contestar, así que no se suelta y corre el reloj que había.
        let sinRuta = falla(404)
        let viejo = await ApartadoDeVenta.retomar([mio], venta: "venta", ahora: antes) { _ in try await sinRuta() }
        XCTAssertEqual(viejo.sigue, mio)
        XCTAssertEqual(viejo.porSoltar, [])
        // Sin respuesta: ni se usa ni se suelta. Ya no vive: se pide otro.
        let caido = falla(503)
        let duda = await ApartadoDeVenta.retomar([mio], venta: "venta", ahora: antes) { _ in try await caido() }
        XCTAssertNil(duda.sigue)
        XCTAssertEqual(duda.enDuda, [mio])
        let vencido = falla(409, "HOLD_EXPIRED")
        let muerto = await ApartadoDeVenta.retomar([mio], venta: "venta", ahora: antes) { _ in try await vencido() }
        XCTAssertEqual(muerto, ApartadoRetomado())
        // Lo que el servidor ya rechazó (sin venta) no se consulta.
        var preguntas = 0
        let rechazado = await ApartadoDeVenta.retomar([apartado], venta: "venta", ahora: antes) { ids in
            preguntas += 1
            return TaquillaApartado(holdIds: ids, vence: nuevoVence)
        }
        XCTAssertNil(rechazado.sigue)
        XCTAssertEqual(rechazado.porSoltar, [apartado])
        XCTAssertEqual(preguntas, 0)
    }

    func testSiSePierdeLaRespuestaAlSoltarSeVuelveAPreguntarAlServidorYNoSeReutiliza() async {
        var pedidos: [[String]] = []
        let antes = apartado.vence.addingTimeInterval(-200)
        // El servidor soltó, pero la respuesta no llegó: la caja no sabe y lo guarda como pendiente.
        let pendientes = await ApartadoDeVenta.soltarPendientes([apartado], ahora: antes) { ids in
            pedidos.append(ids)
            throw ApiError.desde(codigo: 500, cuerpo: nil)
        }
        XCTAssertEqual(pendientes, [apartado])
        // Al reabrir se vuelve a soltar (el API lo acepta dos veces) y ya no queda nada: los lugares se piden nuevos.
        let despues = await ApartadoDeVenta.soltarPendientes(pendientes, ahora: antes) { ids in pedidos.append(ids) }
        XCTAssertEqual(despues, [])
        XCTAssertEqual(pedidos, [apartado.holdIds, apartado.holdIds])
        // Lo vencido ya se soltó solo: ni se pregunta.
        let vencidos = await ApartadoDeVenta.soltarPendientes([apartado], ahora: apartado.vence.addingTimeInterval(1)) { ids in
            pedidos.append(ids)
        }
        XCTAssertEqual(vencidos, [])
        XCTAssertEqual(pedidos.count, 2)
    }

    @MainActor
    func testAlReabrirRapidoNoSePideNadaHastaQueTerminaElSoltado() async {
        @MainActor final class Registro {
            var orden: [String] = []
            var seguir: CheckedContinuation<Void, Never>?
        }
        let registro = Registro()
        let fila = FilaDeApartado()
        let soltar = fila.agregar {
            await withCheckedContinuation { registro.seguir = $0 }
            registro.orden.append("soltado")
        }
        let apartar = fila.agregar { registro.orden.append("apartado") }
        while registro.seguir == nil { await Task.yield() }
        XCTAssertEqual(registro.orden, [])
        registro.seguir?.resume()
        await soltar.value
        await apartar.value
        XCTAssertEqual(registro.orden, ["soltado", "apartado"])
    }

    func testReconoceElHoldsMismatchDelServidor() {
        let cuerpo = Data(#"{"code":"HOLDS_MISMATCH","message":"Los lugares apartados (3) no son los de la venta (2)."}"#.utf8)
        XCTAssertTrue(ApartadoDeVenta.noSonLosLugares(ApiError.desde(codigo: 400, cuerpo: cuerpo)))
        let vencidos = Data(#"{"message":"Some holds expired or missing"}"#.utf8)
        XCTAssertFalse(ApartadoDeVenta.noSonLosLugares(ApiError.desde(codigo: 400, cuerpo: vencidos)))
        XCTAssertFalse(ApartadoDeVenta.noSonLosLugares(ApiError.desde(codigo: 409, cuerpo: cuerpo)))
    }
}
