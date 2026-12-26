import SwiftUI
import XCTest
@testable import BlackTicket

// Pruebas de la ronda 7 de arreglos del capataz para la taquilla (informe B de la ronda 6, 19-12-2026). Lógica pura:
// no dibujan nada. (El archivo se llama «Ronda8» porque las reglas viven en `Data/TaquillaRonda8.swift`.)
// Una prueba por regla cambiada.

private func errorApi(_ codigo: Int, servidor: String? = nil) -> ApiError {
    return ApiError(
        codigo: codigo, mensaje: "Mensaje", mensajeServidor: servidor,
        razon: nil, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil
    )
}

private func ventaDePrueba(_ metodo: TaquillaMetodoPago, efectivoMixto: Double? = nil) -> TaquillaVenta {
    var venta = TaquillaVenta(eventId: "ev1", offerId: "o1", cantidad: 2, metodo: metodo, tipos: [:])
    venta.efectivoMixto = efectivoMixto
    return venta
}

// MARK: TQ3-12 / TQ5-11 · quiosco

final class TaqR8QuioscoTests: XCTestCase {

    func testLasMedidasDeQuioscoSonLasDeLaVara() {
        XCTAssertEqual(TaquillaQuiosco.letraMinima, 16)
        XCTAssertEqual(TaquillaQuiosco.toqueMinimo, 48)
        XCTAssertEqual(TaquillaQuiosco.contrasteMinimo, 7)
        XCTAssertEqual(TaquillaQuiosco.altoDegradado, 16)
    }

    func testLaLetraMinimaDelIPadEsMasGrandeQueLaDelTelefono() {
        XCTAssertEqual(TaquillaQuiosco.letraMinimaDinamica(tableta: true), DynamicTypeSize.xxLarge)
        XCTAssertEqual(TaquillaQuiosco.letraMinimaDinamica(tableta: false), DynamicTypeSize.large)
    }

    func testNingunToqueMideMenosDe48() {
        XCTAssertEqual(TaquillaQuiosco.alto(44), 48)
        XCTAssertEqual(TaquillaQuiosco.alto(48), 48)
        XCTAssertEqual(TaquillaQuiosco.alto(64), 64)
    }
}

// MARK: TQ6-06 · el desglose solo se enseña si dice algo

final class TaqR8DesgloseTests: XCTestCase {

    func testSinCargosNiIvaNiDescuentoElDesgloseNoSeEnseña() {
        let c = TaquillaCotizacion(subtotal: 500, cargos: 0, impuestos: 0, total: 500, descuento: 0)
        XCTAssertFalse(TaquillaDesglose.aportaAlgo(cargos: 0, impuestos: 0, descuento: 0))
        XCTAssertNil(c.desgloseSiAporta, "«$500.00» repetiría el total sin rótulo")
    }

    func testConCargoIvaODescuentoElDesgloseSeEnseña() {
        XCTAssertTrue(TaquillaDesglose.aportaAlgo(cargos: 120, impuestos: 0, descuento: 0))
        XCTAssertTrue(TaquillaDesglose.aportaAlgo(cargos: 0, impuestos: 62.4, descuento: 0))
        XCTAssertTrue(TaquillaDesglose.aportaAlgo(cargos: 0, impuestos: 0, descuento: 50))
        let c = TaquillaCotizacion(subtotal: 780, cargos: 120, impuestos: 82.8, total: 982.8, descuento: 0)
        XCTAssertEqual(c.desgloseSiAporta, c.desglose)
    }
}

// MARK: TQ6-07 · una sola regla para el sello «Total confirmado»

final class TaqR8SelloTotalTests: XCTestCase {

    func testElEfectivoLlevaElSelloConLaCotizacion() {
        XCTAssertEqual(
            TaquillaSelloTotal.texto(metodo: .efectivo, total: 500, verificado: false, hayCotizacion: true),
            TaquillaTotalVerificado.confirmado(total: 500)
        )
    }

    func testTarjetaYMixtoSoloLoLlevanYaVerificado() {
        for metodo in [TaquillaMetodoPago.tarjeta, TaquillaMetodoPago.mixto] {
            XCTAssertNil(TaquillaSelloTotal.texto(metodo: metodo, total: 500, verificado: false, hayCotizacion: true))
            XCTAssertEqual(
                TaquillaSelloTotal.texto(metodo: metodo, total: 500, verificado: true, hayCotizacion: true),
                TaquillaTotalVerificado.confirmado(total: 500)
            )
        }
    }

    func testSinCifraDelServidorNoHaySello() {
        XCTAssertNil(TaquillaSelloTotal.texto(metodo: .efectivo, total: 500, verificado: true, hayCotizacion: false))
        XCTAssertNil(TaquillaSelloTotal.texto(metodo: .efectivo, total: nil, verificado: true, hayCotizacion: true))
    }

    func testLaCortesiaNoLlevaSello() {
        XCTAssertNil(TaquillaSelloTotal.texto(metodo: .cortesia, total: 0, verificado: true, hayCotizacion: true))
    }
}

// MARK: TQ6-02 · asientos apartados

final class TaqR8ApartadosTests: XCTestCase {

    private let ahora = Date(timeIntervalSince1970: 1_800_000_000)

    func testElCuerpoDeApartarLlevaZonaYCantidad() {
        let c = TaquillaApartados.cuerpoApartar(
            terminalId: "t1", sessionId: "s1", eventId: "ev1", offerId: "o1", cantidad: 3
        )
        XCTAssertEqual(c["terminalId"] as? String, "t1")
        XCTAssertEqual(c["sessionId"] as? String, "s1")
        XCTAssertEqual(c["eventId"] as? String, "ev1")
        XCTAssertEqual(c["offerId"] as? String, "o1")
        XCTAssertEqual(c["quantity"] as? Int, 3)
        XCTAssertNil(c["heredaDe"], "El primer apartado de la hoja no hereda de nadie")
    }

    func testVolverAApartarEnLaMismaHojaDiceDeCualesViene() {
        let c = TaquillaApartados.cuerpoApartar(
            terminalId: "t1", sessionId: "s1", eventId: "ev1", offerId: "o1", cantidad: 1, heredaDe: ["h1", "h2"]
        )
        XCTAssertEqual(c["heredaDe"] as? [String], ["h1", "h2"])
    }

    func testSiElServidorNoPuedeDevolverSeAvisaQueSigueApartado() async {
        let aviso = await TaquillaApartados.devolver(["h1"]) { _ in throw errorApi(500) }
        let porQue = TaquillaErrores.aviso(errorApi(500), porOmision: "No se pudo quitar el lugar.")
        XCTAssertEqual(aviso, porQue + " Sigue apartado en esta venta.")
    }

    func testDevueltoNoAvisaYSinLugaresNoSeLlama() async {
        var llamadas = 0
        let bien = await TaquillaApartados.devolver(["h1"]) { _ in llamadas += 1 }
        let vacio = await TaquillaApartados.devolver([]) { _ in llamadas += 1 }
        XCTAssertNil(bien)
        XCTAssertNil(vacio)
        XCTAssertEqual(llamadas, 1)
    }

    func testElCuerpoDeLiberarLlevaLosIds() {
        XCTAssertEqual(TaquillaApartados.cuerpoLiberar(["h1", "h2"])["holdIds"] as? [String], ["h1", "h2"])
    }

    func testLaRespuestaDelServidorSeLeeFlexible() throws {
        let json = #"{"holdIds":["h1","h2"],"expiresAt":"2026-12-19T20:05:00.000Z","ttlSeconds":300}"#
        let r = try JSONDecoder().decode(TaquillaRespuestaApartado.self, from: Data(json.utf8))
        XCTAssertEqual(r.holdIds, ["h1", "h2"])
        XCTAssertEqual(r.expiraEn, "2026-12-19T20:05:00.000Z")
        XCTAssertEqual(r.segundos, 300)
        let sinNada = try JSONDecoder().decode(TaquillaRespuestaApartado.self, from: Data("{}".utf8))
        XCTAssertEqual(sinNada.holdIds, [])
        XCTAssertNil(sinNada.expiraEn)
    }

    func testElApartadoVenceCuandoDiceElServidor() {
        let vence = ahora.addingTimeInterval(240)
        let r = TaquillaRespuestaApartado(holdIds: ["h1"], expiraEn: Formato.iso(vence), segundos: 300)
        let a = TaquillaApartados.apartado(de: r, ahora: ahora)
        XCTAssertEqual(a?.holdIds, ["h1"])
        XCTAssertEqual(a?.segundosRestantes(ahora: ahora), 240)
        XCTAssertEqual(a?.vigente(ahora: ahora), true)
    }

    func testSinFechaUsaLosSegundosOLos300DelApi() {
        let conTtl = TaquillaRespuestaApartado(holdIds: ["h1"], expiraEn: nil, segundos: 120)
        XCTAssertEqual(TaquillaApartados.apartado(de: conTtl, ahora: ahora)?.segundosRestantes(ahora: ahora), 120)
        let sinNada = TaquillaRespuestaApartado(holdIds: ["h1"], expiraEn: nil, segundos: nil)
        XCTAssertEqual(
            TaquillaApartados.apartado(de: sinNada, ahora: ahora)?.segundosRestantes(ahora: ahora),
            TaquillaApartados.segundosPorOmision
        )
    }

    func testUnaFechaYaPasadaNoSirveYSinIdsNoHayApartado() {
        let pasada = TaquillaRespuestaApartado(
            holdIds: ["h1"], expiraEn: Formato.iso(ahora.addingTimeInterval(-60)), segundos: nil
        )
        // Cae a los 300 s de siempre: nunca un apartado que nace vencido.
        XCTAssertEqual(
            TaquillaApartados.apartado(de: pasada, ahora: ahora)?.segundosRestantes(ahora: ahora),
            TaquillaApartados.segundosPorOmision
        )
        let sinIds = TaquillaRespuestaApartado(holdIds: ["", ""], expiraEn: nil, segundos: 300)
        XCTAssertNil(TaquillaApartados.apartado(de: sinIds, ahora: ahora))
    }

    func testSeRenuevaConMenosDe90Segundos() {
        let largo = TaquillaApartado(holdIds: ["h1"], vence: ahora.addingTimeInterval(200))
        let justo = TaquillaApartado(holdIds: ["h1"], vence: ahora.addingTimeInterval(90))
        let corto = TaquillaApartado(holdIds: ["h1"], vence: ahora.addingTimeInterval(30))
        let vencido = TaquillaApartado(holdIds: ["h1"], vence: ahora.addingTimeInterval(-5))
        XCTAssertFalse(TaquillaApartados.debeRenovar(largo, ahora: ahora))
        XCTAssertTrue(TaquillaApartados.debeRenovar(justo, ahora: ahora))
        XCTAssertTrue(TaquillaApartados.debeRenovar(corto, ahora: ahora))
        XCTAssertTrue(TaquillaApartados.debeRenovar(vencido, ahora: ahora))
        XCTAssertFalse(vencido.vigente(ahora: ahora))
        XCTAssertEqual(vencido.segundosRestantes(ahora: ahora), 0)
    }

    func testLaEtiquetaDiceLosMinutosQueQuedan() {
        XCTAssertEqual(TaquillaApartados.etiqueta(segundos: 300), "Asientos apartados · 5 min")
        XCTAssertEqual(TaquillaApartados.etiqueta(segundos: 241), "Asientos apartados · 5 min")
        XCTAssertEqual(TaquillaApartados.etiqueta(segundos: 61), "Asientos apartados · 2 min")
        XCTAssertEqual(TaquillaApartados.etiqueta(segundos: 60), "Asientos apartados · menos de 1 min")
        XCTAssertEqual(TaquillaApartados.etiqueta(segundos: 0), "Asientos apartados · menos de 1 min")
    }

    func testUnOcupadoEsUn409YUnApartadoVencidoUn400ConHold() {
        XCTAssertTrue(TaquillaApartados.esOcupado(errorApi(409, servidor: "Seat A1 held by another user")))
        XCTAssertFalse(TaquillaApartados.esOcupado(errorApi(400)))
        XCTAssertTrue(TaquillaApartados.esApartadoVencido(errorApi(400, servidor: "Some holds expired or missing")))
        XCTAssertTrue(TaquillaApartados.esApartadoVencido(errorApi(400, servidor: "Invalid or expired holds")))
        XCTAssertFalse(TaquillaApartados.esApartadoVencido(errorApi(400, servidor: "Session not found")))
        XCTAssertFalse(TaquillaApartados.esApartadoVencido(errorApi(409, servidor: "Some holds expired or missing")))
    }

    func testLosTextosDelOcupadoCambianConLaCantidad() {
        XCTAssertTrue(TaquillaApartados.textoOcupado(cantidad: 1).contains("ese asiento"))
        XCTAssertTrue(TaquillaApartados.textoOcupado(cantidad: 3).contains("esos asientos"))
    }

    func testElEstadoSabeSiYaHayApartadoOSiEstaOcupado() {
        let a = TaquillaApartado(holdIds: ["h1"], vence: ahora.addingTimeInterval(300))
        XCTAssertEqual(TaquillaEstadoApartado.listo(a).apartado, a)
        XCTAssertNil(TaquillaEstadoApartado.ninguno.apartado)
        XCTAssertNil(TaquillaEstadoApartado.apartando.apartado)
        XCTAssertTrue(TaquillaEstadoApartado.ocupado("x").estaOcupado)
        XCTAssertFalse(TaquillaEstadoApartado.sinApartar("x").estaOcupado)
        XCTAssertFalse(TaquillaEstadoApartado.listo(a).estaOcupado)
    }

    func testElCobroManda_holdIds_SiempreTambienVacio() {
        let venta = ventaDePrueba(.efectivo)
        let con = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "u1", venta: venta, clientSaleId: "id",
            recibido: nil, cambio: nil, comprador: TaquillaComprador(), pin: nil, motivo: nil, total: 500,
            holdIds: ["h1", "h2"]
        )
        XCTAssertEqual((con["checkoutData"] as? [String: Any])?["holdIds"] as? [String], ["h1", "h2"])
        let sin = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "u1", venta: venta, clientSaleId: "id",
            recibido: nil, cambio: nil, comprador: TaquillaComprador(), pin: nil, motivo: nil, total: 500
        )
        // La lista vacía le dice al servidor «no sueltes nada»; si falta, suelta por cantidad apartados que pueden ser de otra venta.
        XCTAssertEqual((sin["checkoutData"] as? [String: Any])?["holdIds"] as? [String], [String]())
        let vacio = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "u1", venta: venta, clientSaleId: "id",
            recibido: nil, cambio: nil, comprador: TaquillaComprador(), pin: nil, motivo: nil, total: 500,
            holdIds: []
        )
        XCTAssertEqual((vacio["checkoutData"] as? [String: Any])?["holdIds"] as? [String], [String]())
    }

    func testLoQueSeGuardaSinSenalConservaSusApartados() throws {
        let venta = ventaDePrueba(.efectivo)
        for ids in [["h1", "h2"], [String]()] {
            let cuerpo = TaquillaCuerpos.cobro(
                terminalId: "t1", sessionId: "s1", cajeroId: "u1", venta: venta, clientSaleId: "id",
                recibido: 500, cambio: 0, comprador: TaquillaComprador(), pin: nil, motivo: nil, total: 500,
                holdIds: ids
            )
            let texto = try XCTUnwrap(TaquillaCuerpos.datosParaLaCola(cuerpo))
            let datos = try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(texto.utf8)) as? [String: Any])
            XCTAssertEqual(datos["holdIds"] as? [String], ids)
        }
    }
}

// MARK: TQ6-01 · cobro sin venta

final class TaqR8CobroPerdidoTests: XCTestCase {

    private let ahora = Date(timeIntervalSince1970: 1_800_000_000)

    func testLoQueCobraLaTerminalDependeDelMetodo() {
        XCTAssertEqual(TaquillaCobroPerdido.montoEnTerminal(metodo: .tarjeta, total: 500, efectivoMixto: nil), 500, accuracy: 0.001)
        XCTAssertEqual(TaquillaCobroPerdido.montoEnTerminal(metodo: .mixto, total: 500, efectivoMixto: 200), 300, accuracy: 0.001)
        XCTAssertEqual(TaquillaCobroPerdido.montoEnTerminal(metodo: .mixto, total: 500, efectivoMixto: 900), 0, accuracy: 0.001)
        XCTAssertEqual(TaquillaCobroPerdido.montoEnTerminal(metodo: .efectivo, total: 500, efectivoMixto: nil), 0, accuracy: 0.001)
        XCTAssertEqual(TaquillaCobroPerdido.montoEnTerminal(metodo: .cortesia, total: 500, efectivoMixto: nil), 0, accuracy: 0.001)
    }

    func testUnRechazoDespuesDeLaTarjetaEsCobroSinVenta() {
        XCTAssertEqual(
            TaquillaCobroPerdido.tipo(metodo: .tarjeta, monto: 500, error: errorApi(400, servidor: "Some holds expired or missing")),
            .sinVenta
        )
        XCTAssertEqual(
            TaquillaCobroPerdido.tipo(metodo: .mixto, monto: 300, error: errorApi(400, servidor: "Las partes del pago no suman el total cobrado: la tarjeta cobró $600.00 y la venta es de $500.00. Cancela ese cobro en la terminal.")),
            .sinVenta
        )
    }

    func testSinSenalOError5xxDespuesDeLaTarjetaEsSinConfirmar() {
        XCTAssertEqual(TaquillaCobroPerdido.tipo(metodo: .tarjeta, monto: 500, error: ApiError.sinConexion), .sinConfirmar)
        XCTAssertEqual(TaquillaCobroPerdido.tipo(metodo: .tarjeta, monto: 500, error: errorApi(503)), .sinConfirmar)
        XCTAssertEqual(TaquillaCobroPerdido.tipo(metodo: .mixto, monto: 300, error: errorApi(500)), .sinConfirmar)
    }

    func testEnEfectivoOCortesiaOConTarjetaDeCeroNoSePerdioDinero() {
        XCTAssertNil(TaquillaCobroPerdido.tipo(metodo: .efectivo, monto: 500, error: errorApi(400)))
        XCTAssertNil(TaquillaCobroPerdido.tipo(metodo: .cortesia, monto: 0, error: errorApi(400)))
        XCTAssertNil(TaquillaCobroPerdido.tipo(metodo: .tarjeta, monto: 0, error: errorApi(400)))
    }

    func testElIncidenteLlevaElMontoLaReferenciaYLaHora() throws {
        let i = try XCTUnwrap(TaquillaCobroPerdido.incidente(
            metodo: .tarjeta, total: 500, efectivoMixto: nil, referencia: "  4821  ", clientSaleId: "venta-1",
            error: errorApi(400), ahora: ahora
        ))
        XCTAssertEqual(i.id, "venta-1")
        XCTAssertEqual(i.tipo, .sinVenta)
        XCTAssertEqual(i.monto, 500, accuracy: 0.001)
        XCTAssertEqual(i.referencia, "4821")
        XCTAssertEqual(i.hora, Formato.iso(ahora))
        XCTAssertEqual(i.total, 500, accuracy: 0.001)
    }

    func testSinReferenciaElIncidenteNoInventaUna() throws {
        let i = try XCTUnwrap(TaquillaCobroPerdido.incidente(
            metodo: .mixto, total: 500, efectivoMixto: 200, referencia: "   ", clientSaleId: "venta-2",
            error: errorApi(400), ahora: ahora
        ))
        XCTAssertNil(i.referencia)
        XCTAssertEqual(i.monto, 300, accuracy: 0.001)
        XCTAssertNil(TaquillaCobroPerdido.incidente(
            metodo: .efectivo, total: 500, efectivoMixto: nil, referencia: "", clientSaleId: "venta-3",
            error: errorApi(400), ahora: ahora
        ))
    }

    func testElAvisoDiceCuantoDevolverEnLaTerminal() {
        let i = TaquillaIncidenteCobro(
            id: "v1", tipo: .sinVenta, monto: 500, metodo: "CARD", referencia: "4821",
            hora: Formato.iso(ahora), total: 500
        )
        XCTAssertEqual(TaquillaCobroPerdido.titulo(i), "COBRO SIN VENTA: devuelve $500.00 en la terminal")
        XCTAssertTrue(TaquillaCobroPerdido.linea(i).hasPrefix("Devuelve $500.00 · Tarjeta · ref 4821"))
        let dudoso = TaquillaIncidenteCobro(
            id: "v2", tipo: .sinConfirmar, monto: 300, metodo: "MIXTO", referencia: nil,
            hora: Formato.iso(ahora), total: 500
        )
        XCTAssertEqual(TaquillaCobroPerdido.titulo(dudoso), "Cobro sin confirmar: $300.00 en la terminal")
        XCTAssertTrue(TaquillaCobroPerdido.linea(dudoso).contains("Mixto (parte de tarjeta)"))
        XCTAssertFalse(TaquillaCobroPerdido.linea(dudoso).contains("ref "))
        XCTAssertEqual(TaquillaCobroPerdido.tituloDelCorte(cantidad: 1), "1 cobro sin venta por resolver")
        XCTAssertEqual(TaquillaCobroPerdido.tituloDelCorte(cantidad: 3), "3 cobros sin venta por resolver")
    }

    func testAgregarReemplazaElDelMismoCobroYQuitarLoResuelve() {
        let a = TaquillaIncidenteCobro(id: "v1", tipo: .sinConfirmar, monto: 500, metodo: "CARD", referencia: nil, hora: "x", total: 500)
        let b = TaquillaIncidenteCobro(id: "v2", tipo: .sinVenta, monto: 100, metodo: "CARD", referencia: nil, hora: "x", total: 100)
        let aDefinitivo = TaquillaIncidenteCobro(id: "v1", tipo: .sinVenta, monto: 500, metodo: "CARD", referencia: nil, hora: "y", total: 500)
        var lista = TaquillaIncidentes.agregar(a, a: [])
        lista = TaquillaIncidentes.agregar(b, a: lista)
        XCTAssertEqual(lista.count, 2)
        lista = TaquillaIncidentes.agregar(aDefinitivo, a: lista)
        XCTAssertEqual(lista.count, 2)
        XCTAssertEqual(lista.first(where: { (i: TaquillaIncidenteCobro) in i.id == "v1" })?.tipo, .sinVenta)
        lista = TaquillaIncidentes.quitar(id: "v1", de: lista)
        XCTAssertEqual(lista.map { (i: TaquillaIncidenteCobro) in i.id }, ["v2"])
    }

    func testLosIncidentesSobrevivenAlReinicioPorCajero() throws {
        let nombre = "taquilla.pruebas.ronda8." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: nombre))
        defer { defaults.removePersistentDomain(forName: nombre) }
        let almacen = TaquillaIncidentesAlmacen(defaults: defaults)
        let i = TaquillaIncidenteCobro(id: "v1", tipo: .sinVenta, monto: 500, metodo: "CARD", referencia: "4821", hora: "x", total: 500)
        XCTAssertEqual(almacen.lista(usuarioId: "u1"), [])
        almacen.guardar([i], usuarioId: "u1")
        XCTAssertEqual(almacen.lista(usuarioId: "u1"), [i])
        XCTAssertEqual(almacen.lista(usuarioId: "u2"), [], "cada cajero ve los suyos")
        almacen.guardar([], usuarioId: "u1")
        XCTAssertEqual(almacen.lista(usuarioId: "u1"), [])
    }
}

// MARK: TQ4-03 / TQ4-12 / TQ6-09 · Vender acostado y con letra grande

final class TaqR8VistaVenderTests: XCTestCase {

    func testLaFormaDePagoVaEnLaBarraConLetraNormalAunqueEsteAcostado() {
        XCTAssertTrue(TaquillaVistaVender.pagoEnBarra(letraGrande: false))
        XCTAssertFalse(TaquillaVistaVender.pagoEnBarra(letraGrande: true))
    }

    func testElEncabezadoSeCompactaAcostadoOConLetraGrande() {
        XCTAssertFalse(TaquillaVistaVender.encabezadoCompacto(telefonoApaisado: false, letraGrande: false))
        XCTAssertTrue(TaquillaVistaVender.encabezadoCompacto(telefonoApaisado: true, letraGrande: false))
        XCTAssertTrue(TaquillaVistaVender.encabezadoCompacto(telefonoApaisado: false, letraGrande: true))
    }

    func testLosControlesDeLaBarraNuncaBajanDe48() {
        for apaisado in [false, true] {
            for grande in [false, true] {
                XCTAssertGreaterThanOrEqual(
                    TaquillaVistaVender.altoDelSelector(apaisado: apaisado, grande: grande), TaquillaQuiosco.toqueMinimo
                )
                XCTAssertGreaterThanOrEqual(
                    TaquillaVistaVender.altoDelBotonDeCobro(apaisado: apaisado, grande: grande), TaquillaQuiosco.toqueMinimo
                )
            }
        }
        XCTAssertEqual(TaquillaVistaVender.altoDelSelector(apaisado: true, grande: false), 48)
        XCTAssertEqual(TaquillaVistaVender.altoDelBotonDeCobro(apaisado: true, grande: false), 56)
    }

    func testElPanelDelIPadMuestraSoloLasUltimasCinco() {
        let ventas: [TaquillaVentaReciente] = (1...8).map { (n: Int) in
            TaquillaVentaReciente(
                id: "v\(n)", folio: "F\(n)", funcion: "Función", total: 100, metodo: "CASH", boletos: 1,
                creada: nil, cortesia: false
            )
        }
        XCTAssertEqual(TaquillaVistaVender.ventasParaElPanel(ventas).count, TaquillaVistaVender.ventasRecientesEnIPad)
        XCTAssertEqual(TaquillaVistaVender.ventasParaElPanel(ventas).first?.id, "v1")
        XCTAssertEqual(TaquillaVistaVender.ventasParaElPanel([]).count, 0)
    }
}

// MARK: TQ6-08 · una sola hora

final class TaqR8HoraTests: XCTestCase {

    func testLaHoraDelTurnoSaleDelMismoFormateadorDe24Horas() {
        let iso = "2026-12-11T17:22:00.000Z"
        XCTAssertEqual(TaquillaTurno.hora(iso), Formato.hora(iso: iso))
        XCTAssertEqual(TaquillaTurno.hora(iso), "11:22", "hora de México, no la de UTC")
    }

    func testElAvisoDeTurnoLargoNoDuplicaElPunto() {
        let ahora: Date = Formato.fecha("2026-12-11T20:00:00.000Z") ?? Date()
        let aviso = TaquillaTurno.avisoDeTurnoLargo("2026-12-11T06:30:00.000Z", ahora: ahora) ?? ""
        XCTAssertFalse(aviso.contains(".."), aviso)
        XCTAssertTrue(aviso.hasSuffix("Lleva más de 12 h abierto: ciérralo en Corte."), aviso)
    }
}
