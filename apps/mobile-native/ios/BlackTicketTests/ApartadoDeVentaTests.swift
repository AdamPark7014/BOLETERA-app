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

    func testLaRenovacionPideAunqueElApartadoSigaVigente() {
        // Antes: a los 90 s volvía sin hacer nada porque el apartado seguía vigente y era de la misma venta.
        XCTAssertTrue(ApartadoDeVenta.hayQuePedir(renovar: true, vigente: true, mismaVenta: true))
        XCTAssertFalse(ApartadoDeVenta.hayQuePedir(renovar: false, vigente: true, mismaVenta: true))
        XCTAssertTrue(ApartadoDeVenta.hayQuePedir(renovar: false, vigente: false, mismaVenta: true))
        XCTAssertTrue(ApartadoDeVenta.hayQuePedir(renovar: false, vigente: true, mismaVenta: false))
        XCTAssertTrue(TaquillaApartados.debeRenovar(apartado, ahora: apartado.vence.addingTimeInterval(-90)))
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
