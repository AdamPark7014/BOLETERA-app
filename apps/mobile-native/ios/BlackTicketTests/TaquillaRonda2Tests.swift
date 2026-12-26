import XCTest
@testable import BlackTicket

// Pruebas de la ronda 2 de la taquilla (gemelas de `TaquillaRonda2Test.kt` de Android): cobro con desglose,
// mixto, cortesía y código con PIN, retiro, zonas por nivel con búsqueda, turno retomado, momentos de función,
// entregar y disposición de la pantalla. Las horas son de México aunque el teléfono tenga otra zona.

/// Viernes 11 de diciembre de 2026, 14:00 en la Ciudad de México.
private let ahoraDePrueba: Date = Formato.fecha("2026-12-11T20:00:00.000Z") ?? Date()

/// El ISO de «hace tantas horas» respecto a `ahoraDePrueba`.
private func hace(horas: Double) -> String {
    return Formato.iso(ahoraDePrueba.addingTimeInterval(-horas * 3600))
}

private func oferta(
    _ id: String,
    _ nombre: String,
    precio: Double,
    libres: Int? = 10,
    disponible: Bool = true
) -> TaquillaOferta {
    return TaquillaOferta(id: id, nombre: nombre, precio: precio, libres: libres, disponible: disponible)
}

private func funcion(_ id: String, inicio: String?) -> TaquillaFuncion {
    return TaquillaFuncion(id: id, titulo: "Evento \(id)", inicio: inicio, recinto: nil, ofertas: [], tipos: [])
}

private func orden(
    _ id: String,
    funcion: String = "Concierto de Cierre",
    entregada: Bool = false,
    boletos: [TaquillaBoleto] = []
) -> TaquillaOrden {
    return TaquillaOrden(
        id: id, folio: "F-\(id)", comprador: "Ana", correo: nil, total: 100,
        funcion: funcion, inicioFuncion: nil, canal: nil,
        entregadaEn: entregada ? "2026-12-11T19:00:00.000Z" : nil, entregadaPor: nil,
        boletos: boletos
    )
}

private func boleto(_ codigo: String, lugar: String) -> TaquillaBoleto {
    return TaquillaBoleto(codigo: codigo, estado: "VALID", lugar: lugar)
}

// MARK: Dinero, desglose y cantidad

@MainActor
final class TaquillaRonda2DineroTests: XCTestCase {

    func testMontoTecleadoPonePesosYComas() {
        XCTAssertEqual(TaquillaDinero.montoTecleado(""), "$0")
        XCTAssertEqual(TaquillaDinero.montoTecleado("0"), "$0")
        XCTAssertEqual(TaquillaDinero.montoTecleado("500"), "$500")
        XCTAssertEqual(TaquillaDinero.montoTecleado("1000"), "$1,000")
        XCTAssertEqual(TaquillaDinero.montoTecleado("1234567.5"), "$1,234,567.5")
        XCTAssertEqual(TaquillaDinero.montoTecleado("12."), "$12.")
        XCTAssertEqual(TaquillaDinero.montoTecleado("0."), "$0.")
    }

    func testAtajosDelFondoDeCaja() {
        XCTAssertEqual(TaquillaAbrirCajaView.fondosRapidos, [0, 500, 1000])
        // Cada atajo pone en el campo un texto que el teclado y el servidor entienden.
        XCTAssertEqual(TaquillaDinero.textoDeMonto(0), "0")
        XCTAssertEqual(TaquillaDinero.textoDeMonto(500), "500")
        XCTAssertEqual(TaquillaDinero.textoDeMonto(1000), "1000")
        XCTAssertEqual(TaquillaDinero.montoDeTexto("1000") ?? -1, 1000, accuracy: 0.001)
        XCTAssertEqual(TaquillaDinero.montoTecleado("1000"), "$1,000")
    }

    func testCambioDeEfectivo() {
        let exacto = TaquillaDinero.calcularCambio(total: 780, recibidoTexto: "")
        XCTAssertTrue(exacto.suficiente, "Campo vacío = importe exacto")
        XCTAssertEqual(exacto.cambio, 0, accuracy: 0.001)

        let conCambio = TaquillaDinero.calcularCambio(total: 780, recibidoTexto: "1000")
        XCTAssertTrue(conCambio.suficiente)
        XCTAssertEqual(conCambio.cambio, 220, accuracy: 0.001)

        let corto = TaquillaDinero.calcularCambio(total: 780, recibidoTexto: "500")
        XCTAssertFalse(corto.suficiente)
        XCTAssertEqual(corto.falta, 280, accuracy: 0.001)
    }

    func testFichasRapidasIncluyenElExactoYLosBilletes() {
        let opciones = TaquillaDinero.opcionesEfectivoRapido(total: 782.8)
        XCTAssertEqual(opciones.first ?? 0, 782.8, accuracy: 0.001)
        XCTAssertTrue(opciones.contains(1000))
        XCTAssertLessThanOrEqual(opciones.count, 6)
    }

    func testEfectivoDeMixtoSeAcotaEntreCeroYElTotal() {
        XCTAssertEqual(TaquillaDinero.efectivoDeMixto(total: 780, tecleado: ""), 0, accuracy: 0.001)
        XCTAssertEqual(TaquillaDinero.efectivoDeMixto(total: 780, tecleado: "300"), 300, accuracy: 0.001)
        XCTAssertEqual(TaquillaDinero.efectivoDeMixto(total: 780, tecleado: "900"), 780, accuracy: 0.001)
        XCTAssertEqual(TaquillaDinero.efectivoDeMixto(total: 780, tecleado: "basura"), 0, accuracy: 0.001)
        XCTAssertEqual(TaquillaDinero.efectivoDeMixto(total: 0, tecleado: "50"), 0, accuracy: 0.001)
        XCTAssertEqual(TaquillaDinero.efectivoDeMixto(total: 780, tecleado: "300.456"), 300.46, accuracy: 0.001)
    }

    func testMixtoPideUnRepartoReal() {
        XCTAssertEqual(TaquillaMixto.falta(total: 780, efectivoTexto: ""), "Escribe cuánto paga en efectivo.")
        XCTAssertEqual(TaquillaMixto.falta(total: 780, efectivoTexto: "0"), "Escribe cuánto paga en efectivo.")
        XCTAssertEqual(TaquillaMixto.falta(total: 780, efectivoTexto: "780"), "Si todo es efectivo, elige Efectivo.")
        XCTAssertEqual(TaquillaMixto.falta(total: 780, efectivoTexto: "900"), "Si todo es efectivo, elige Efectivo.")
        XCTAssertNil(TaquillaMixto.falta(total: 780, efectivoTexto: "300"))
        XCTAssertEqual(TaquillaMixto.tarjeta(total: 780, efectivoTexto: "300"), 480, accuracy: 0.001)
        XCTAssertEqual(TaquillaMixto.tarjeta(total: 780, efectivoTexto: ""), 780, accuracy: 0.001)
    }

    func testDesgloseMasCargoMasIva() {
        let completo = TaquillaDesglose.texto(subtotal: 780, cargos: 120, impuestos: 82.8)
        XCTAssertEqual(completo, "\(Formato.moneda(780)) + cargo \(Formato.moneda(120)) + IVA \(Formato.moneda(82.8))")

        let sinCargo = TaquillaDesglose.texto(subtotal: 780, cargos: 0, impuestos: 62.4)
        XCTAssertEqual(sinCargo, "\(Formato.moneda(780)) + IVA \(Formato.moneda(62.4))")
        XCTAssertFalse(sinCargo.contains("cargo"))

        let soloSubtotal = TaquillaDesglose.texto(subtotal: 500, cargos: 0, impuestos: 0)
        XCTAssertEqual(soloSubtotal, Formato.moneda(500))

        let conDescuento = TaquillaDesglose.texto(subtotal: 780, cargos: 120, impuestos: 82.8, descuento: 50)
        XCTAssertTrue(conDescuento.hasSuffix(" − descuento \(Formato.moneda(50))"))
    }

    func testLaCotizacionDaSuDesglose() {
        let c = TaquillaCotizacion(subtotal: 780, cargos: 120, impuestos: 82.8, total: 982.8, descuento: 0)
        XCTAssertEqual(c.desglose, TaquillaDesglose.texto(subtotal: 780, cargos: 120, impuestos: 82.8))
    }

    func testCantidadMinimaYMaxima() {
        XCTAssertEqual(TaquillaCantidad.maximo(libres: 3, agotada: false), 3)
        XCTAssertEqual(TaquillaCantidad.maximo(libres: 250, agotada: false), 99)
        XCTAssertEqual(TaquillaCantidad.maximo(libres: nil, agotada: false), 99)
        XCTAssertEqual(TaquillaCantidad.maximo(libres: 0, agotada: false), 0)
        XCTAssertEqual(TaquillaCantidad.maximo(libres: 10, agotada: true), 0)

        XCTAssertEqual(TaquillaCantidad.acotar(0, maximo: 5), 1)
        XCTAssertEqual(TaquillaCantidad.acotar(-4, maximo: 99), 1)
        XCTAssertEqual(TaquillaCantidad.acotar(3, maximo: 5), 3)
        XCTAssertEqual(TaquillaCantidad.acotar(10, maximo: 5), 5)
        XCTAssertEqual(TaquillaCantidad.acotar(120, maximo: 99), 99)
        XCTAssertEqual(TaquillaCantidad.acotar(3, maximo: 0), 1, "Con la zona agotada se queda en 1, sin pasar de ahí")
    }

    func testDenominacionesDelCorte() {
        XCTAssertEqual(TaquillaDenominaciones.todas, [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1])
        XCTAssertEqual(TaquillaDenominaciones.total([500: 2, 20: 3]), 1060, accuracy: 0.001)
        XCTAssertEqual(TaquillaDenominaciones.total([100: -3, 50: 1]), 50, accuracy: 0.001, "Lo negativo cuenta cero")
        XCTAssertEqual(TaquillaDenominaciones.total([:]), 0, accuracy: 0.001)
        XCTAssertTrue(TaquillaDenominaciones.hayConteo([5: 1]))
        XCTAssertFalse(TaquillaDenominaciones.hayConteo([5: 0, 10: -1]))
    }
}

// MARK: PIN de gerente: cortesía, código y retiro

final class TaquillaRonda2AutorizarTests: XCTestCase {

    func testCortesiaPideElPin() {
        XCTAssertEqual(TaquillaAutorizar.faltaParaCortesia(pin: ""), "Escribe el PIN del gerente.")
        XCTAssertEqual(TaquillaAutorizar.faltaParaCortesia(pin: "   "), "Escribe el PIN del gerente.")
        XCTAssertNil(TaquillaAutorizar.faltaParaCortesia(pin: "4321"))
    }

    func testCodigoPideElCodigoYElPin() {
        XCTAssertEqual(TaquillaAutorizar.faltaParaCodigo(codigo: "", pin: "4321"), "Escribe el código de descuento.")
        XCTAssertEqual(TaquillaAutorizar.faltaParaCodigo(codigo: "  ", pin: ""), "Escribe el código de descuento.")
        XCTAssertEqual(TaquillaAutorizar.faltaParaCodigo(codigo: "PRENSA20", pin: ""), "Escribe el PIN del gerente.")
        XCTAssertNil(TaquillaAutorizar.faltaParaCodigo(codigo: "PRENSA20", pin: "4321"))
    }

    func testRetiroPideMontoMayorACeroYPin() {
        XCTAssertEqual(TaquillaAutorizar.faltaParaRetiro(monto: nil, pin: "4321"), "Escribe cuánto vas a retirar.")
        XCTAssertEqual(TaquillaAutorizar.faltaParaRetiro(monto: 0, pin: "4321"), "Escribe cuánto vas a retirar.")
        XCTAssertEqual(TaquillaAutorizar.faltaParaRetiro(monto: 200, pin: ""), "Escribe el PIN del gerente.")
        XCTAssertNil(TaquillaAutorizar.faltaParaRetiro(monto: 200, pin: "4321"))
    }

    func testUnCodigoSinDescuentoNoVale() {
        let sinDescuento = TaquillaCotizacion(subtotal: 780, cargos: 0, impuestos: 0, total: 780, descuento: 0)
        let casiCero = TaquillaCotizacion(subtotal: 780, cargos: 0, impuestos: 0, total: 780, descuento: 0.004)
        let conDescuento = TaquillaCotizacion(subtotal: 780, cargos: 0, impuestos: 0, total: 730, descuento: 50)
        XCTAssertFalse(TaquillaAutorizar.codigoDaDescuento(sinDescuento))
        XCTAssertFalse(TaquillaAutorizar.codigoDaDescuento(casiCero))
        XCTAssertTrue(TaquillaAutorizar.codigoDaDescuento(conDescuento))
        XCTAssertEqual(TaquillaAutorizar.codigoSinDescuento, "Ese código no da descuento en esta venta.")
    }

    func testMensajesDeFalloDePin() {
        XCTAssertNil(TaquillaAutorizar.mensajeDeFallo(.ninguno))
        XCTAssertEqual(TaquillaAutorizar.mensajeDeFallo(.invalido), "PIN de gerente incorrecto.")
        XCTAssertNotNil(TaquillaAutorizar.mensajeDeFallo(.noConfigurado))
    }

    func testMotivoDeCortesiaSinEscribirEsHouse() {
        XCTAssertEqual(TaquillaAutorizar.motivoDeCortesia(""), "house")
        XCTAssertEqual(TaquillaAutorizar.motivoDeCortesia("  "), "house")
        XCTAssertEqual(TaquillaAutorizar.motivoDeCortesia(" Prensa "), "Prensa")
    }
}

// MARK: Lo que se envía

final class TaquillaRonda2CuerposTests: XCTestCase {

    private func venta(
        _ metodo: TaquillaMetodoPago,
        mixto: Double? = nil,
        codigo: String = ""
    ) -> TaquillaVenta {
        return TaquillaVenta(
            eventId: "ev1", offerId: "o1", cantidad: 2, metodo: metodo, tipos: [:],
            efectivoMixto: mixto, codigoPromo: codigo
        )
    }

    private func cobro(
        _ venta: TaquillaVenta,
        recibido: Double? = nil,
        cambio: Double? = nil,
        pin: String? = nil,
        motivo: String? = nil,
        total: Double? = nil
    ) -> [String: Any] {
        let cuerpo = TaquillaCuerpos.cobro(
            terminalId: "t1", sessionId: "s1", cajeroId: "u1", venta: venta,
            clientSaleId: "cs-1", recibido: recibido, cambio: cambio,
            comprador: TaquillaComprador(), pin: pin, motivo: motivo, total: total
        )
        return (cuerpo["checkoutData"] as? [String: Any]) ?? [:]
    }

    func testMixtoViajaComoEfectivoConPartes() {
        let d = cobro(venta(.mixto, mixto: 300), recibido: 300, cambio: 0, total: 780)
        XCTAssertEqual(d["paymentMethod"] as? String, "CASH")
        XCTAssertEqual(d["cashReceived"] as? Double, 300)
        XCTAssertEqual(d["changeGiven"] as? Double, 0)
        let partes = (d["paymentParts"] as? [[String: Any]]) ?? []
        XCTAssertEqual(partes.count, 2)
        XCTAssertEqual(partes.first?["method"] as? String, "CASH")
        XCTAssertEqual(partes.first?["amount"] as? Double, 300)
        XCTAssertEqual(partes.last?["method"] as? String, "CARD")
        XCTAssertEqual(partes.last?["amount"] as? Double, 480)
    }

    func testMixtoSinTotalNoArmaPartes() {
        let d = cobro(venta(.mixto, mixto: 300), recibido: 300, cambio: 0, total: nil)
        XCTAssertNil(d["paymentParts"])
    }

    func testMixtoNuncaPasaDelTotal() {
        let d = cobro(venta(.mixto, mixto: 900), recibido: 900, cambio: 0, total: 780)
        let partes = (d["paymentParts"] as? [[String: Any]]) ?? []
        XCTAssertEqual(partes.first?["amount"] as? Double, 780)
        XCTAssertEqual(partes.last?["amount"] as? Double, 0)
    }

    func testTarjetaNoLlevaEfectivoNiPartes() {
        let d = cobro(venta(.tarjeta), recibido: 800, cambio: 20, total: 780)
        XCTAssertEqual(d["paymentMethod"] as? String, "CARD")
        XCTAssertNil(d["cashReceived"])
        XCTAssertNil(d["changeGiven"])
        XCTAssertNil(d["paymentParts"])
    }

    func testCortesiaSinMotivoLlevaHouseYNoLlevaCodigoNiPartes() {
        let d = cobro(venta(.cortesia, codigo: "PRENSA20"), pin: "4321", motivo: nil, total: 780)
        XCTAssertEqual(d["paymentMethod"] as? String, "COMP")
        XCTAssertEqual(d["isComp"] as? Bool, true)
        XCTAssertEqual(d["compReason"] as? String, "house")
        XCTAssertEqual(d["managerPin"] as? String, "4321")
        XCTAssertNil(d["discountCode"])
        XCTAssertNil(d["paymentParts"])
        XCTAssertNil(d["cashReceived"])
    }

    func testCortesiaConMotivoLoLimpia() {
        let d = cobro(venta(.cortesia), pin: "4321", motivo: " Prensa ")
        XCTAssertEqual(d["compReason"] as? String, "Prensa")
    }

    func testCodigoDeDescuentoViajaComoDiscountCode() {
        let d = cobro(venta(.efectivo, codigo: " PRENSA20 "), recibido: 800, cambio: 0)
        XCTAssertEqual(d["discountCode"] as? String, "PRENSA20")
        let sinCodigo = cobro(venta(.efectivo), recibido: 800, cambio: 0)
        XCTAssertNil(sinCodigo["discountCode"])
    }

    func testCotizacionLlevaElCodigoSoloSiHay() {
        let con = TaquillaCuerpos.cotizacion(eventId: "ev1", offerId: "o1", cantidad: 2, tipos: [:], codigoPromo: " PRENSA20 ")
        XCTAssertEqual(con["promotionCode"] as? String, "PRENSA20")
        let sin = TaquillaCuerpos.cotizacion(eventId: "ev1", offerId: "o1", cantidad: 2, tipos: [:])
        XCTAssertNil(sin["promotionCode"])
        let vacio = TaquillaCuerpos.cotizacion(eventId: "ev1", offerId: "o1", cantidad: 2, tipos: [:], codigoPromo: "  ")
        XCTAssertNil(vacio["promotionCode"])
    }

    func testRetiroLlevaMontoPinYNotaLimpia() {
        let cuerpo = TaquillaCuerpos.retiro(sessionId: "s1", cajeroId: "u1", monto: 200, nota: " A resguardo ", pin: "4321")
        XCTAssertEqual(cuerpo["sessionId"] as? String, "s1")
        XCTAssertEqual(cuerpo["amount"] as? Double, 200)
        XCTAssertEqual(cuerpo["managerPin"] as? String, "4321")
        XCTAssertEqual(cuerpo["cashierId"] as? String, "u1")
        XCTAssertEqual(cuerpo["note"] as? String, "A resguardo")

        let sinNota = TaquillaCuerpos.retiro(sessionId: "s1", cajeroId: nil, monto: 50.5, nota: "  ", pin: "4321")
        XCTAssertNil(sinNota["note"])
        XCTAssertNil(sinNota["cashierId"])
        XCTAssertEqual(sinNota["amount"] as? Double, 50.5)
    }

    func testVerificarPinLlevaOrganizacionYPin() {
        let cuerpo = TaquillaCuerpos.verificarPin(organizacionId: "org1", pin: "4321")
        XCTAssertEqual(cuerpo["organizationId"] as? String, "org1")
        XCTAssertEqual(cuerpo["pin"] as? String, "4321")
    }

    func testLaFirmaDistingueElRepartoMixtoYElMetodo() {
        XCTAssertEqual(venta(.mixto, mixto: 300).firma, venta(.mixto, mixto: 300).firma)
        XCTAssertNotEqual(venta(.mixto, mixto: 300).firma, venta(.mixto, mixto: 400).firma)
        XCTAssertNotEqual(venta(.mixto, mixto: 300).firma, venta(.tarjeta).firma)
        XCTAssertNotEqual(venta(.efectivo).firma, venta(.cortesia).firma)
    }

    /// TQ5-01: desde 54399dc la cotización lleva `paymentMethod` y las reglas de cobro pueden depender de él. Efectivo y
    /// mixto se cotizan igual (los dos son `CASH`); la tarjeta pide otra cotización.
    func testElCodigoYLaFormaDePagoDelServidorCambianLaCotizacion() {
        XCTAssertNotEqual(venta(.efectivo, codigo: "PRENSA20").firmaCotizacion, venta(.efectivo).firmaCotizacion)
        XCTAssertEqual(venta(.efectivo, codigo: "prensa20").firmaCotizacion, venta(.efectivo, codigo: "PRENSA20").firmaCotizacion)
        XCTAssertNotEqual(venta(.efectivo).firmaCotizacion, venta(.tarjeta).firmaCotizacion)
        XCTAssertEqual(venta(.efectivo).firmaCotizacion, venta(.mixto, mixto: 300).firmaCotizacion)
    }

    func testElMixtoSeLlamaMixtoYNoSeConfundeConEfectivo() {
        XCTAssertEqual(TaquillaMetodoPago.mixto.api, "CASH")
        XCTAssertNotEqual(TaquillaMetodoPago.mixto.rawValue, TaquillaMetodoPago.efectivo.rawValue)
        XCTAssertEqual(TaquillaMetodoPago.deCobro, [.efectivo, .tarjeta, .mixto])
        XCTAssertFalse(TaquillaMetodoPago.deCobro.contains(.cortesia), "La cortesía se autoriza aparte, no se elige en la barra")
    }
}

// MARK: Zonas por nivel y búsqueda

final class TaquillaRonda2ZonasTests: XCTestCase {

    func testSinAcentos() {
        XCTAssertEqual(TaquillaZonas.sinAcentos("  Sección ÚNICA "), "seccion unica")
        XCTAssertEqual(TaquillaZonas.sinAcentos("Palcos"), "palcos")
    }

    func testPartirZona() {
        XCTAssertEqual(TaquillaZonas.partir("Cielo 301"), TaquillaZonaPartida(nivel: "Cielo", seccion: "301"))
        XCTAssertEqual(TaquillaZonas.partir("Nivel 300 · 310"), TaquillaZonaPartida(nivel: "Nivel 300", seccion: "310"))
        XCTAssertEqual(
            TaquillaZonas.partir("Palcos primeros · Centro"),
            TaquillaZonaPartida(nivel: "Palcos primeros", seccion: "Centro")
        )
        XCTAssertEqual(
            TaquillaZonas.partir("Platea 101 · Visibilidad limitada"),
            TaquillaZonaPartida(nivel: "Platea · Visibilidad limitada", seccion: "101")
        )
        XCTAssertEqual(TaquillaZonas.partir("Pista General"), TaquillaZonaPartida(nivel: "Pista General", seccion: nil))
        XCTAssertEqual(TaquillaZonas.partir("Palco · A"), TaquillaZonaPartida(nivel: "Palco", seccion: "A"))
        XCTAssertEqual(TaquillaZonas.partir("Cielo 12B"), TaquillaZonaPartida(nivel: "Cielo", seccion: "12B"))
    }

    func testNombreCortoEsLaSeccion() {
        XCTAssertEqual(TaquillaZonas.nombreCorto("Cielo 301"), "301")
        XCTAssertEqual(TaquillaZonas.nombreCorto("Pista General"), "Pista General")
    }

    private func estadio() -> [TaquillaOferta] {
        return [
            oferta("c310", "Cielo 310", precio: 780),
            oferta("c302", "Cielo 302", precio: 780),
            oferta("c301", "Cielo 301", precio: 780),
            oferta("c305", "Cielo 305", precio: 780, libres: 0),
            oferta("p101", "Platea 101", precio: 1500),
            oferta("pg", "Pista General", precio: 500),
            oferta("c400", "Cielo 400", precio: 900),
        ]
    }

    func testAgruparPorNivelPoneElMasCaroPrimero() {
        let niveles = TaquillaZonas.agruparPorNivel(estadio())
        XCTAssertEqual(niveles.map { $0.nombre }, ["Platea", "Cielo", "Cielo", "Pista General"])
        XCTAssertEqual(niveles.map { $0.precio }, [1500, 900, 780, 500])
    }

    func testLasSeccionesDeUnNivelVanPorNumero() {
        let niveles = TaquillaZonas.agruparPorNivel(estadio())
        let cielo780 = niveles.first(where: { $0.nombre == "Cielo" && $0.precio == 780 })
        XCTAssertEqual(cielo780?.zonas.map { $0.id } ?? [], ["c301", "c302", "c305", "c310"])
    }

    func testNivelSumaLibresYSabeSiEstaAgotado() {
        let niveles = TaquillaZonas.agruparPorNivel(estadio())
        let cielo780 = niveles.first(where: { $0.nombre == "Cielo" && $0.precio == 780 })
        XCTAssertEqual(cielo780?.libres, 30)
        XCTAssertEqual(cielo780?.agotado, false)
        XCTAssertEqual(cielo780?.esUnaZona, false)

        let agotado = TaquillaNivel(
            clave: "x", nombre: "X", precio: 100,
            zonas: [oferta("a", "X 1", precio: 100, libres: 0), oferta("b", "X 2", precio: 100, disponible: false)]
        )
        XCTAssertTrue(agotado.agotado)

        let sinDato = TaquillaNivel(
            clave: "y", nombre: "Y", precio: 100,
            zonas: [oferta("a", "Y 1", precio: 100, libres: 5), oferta("b", "Y 2", precio: 100, libres: nil)]
        )
        XCTAssertNil(sinDato.libres, "Si una zona no dijo cuántos quedan, el nivel tampoco")
    }

    func testEtiquetaDelNivel() {
        let niveles = TaquillaZonas.agruparPorNivel(estadio())
        let cielo780 = niveles.first(where: { $0.nombre == "Cielo" && $0.precio == 780 })
        XCTAssertEqual(cielo780?.etiqueta(precioTexto: "$780"), "Cielo $780 · 4 secciones")
        let platea = niveles.first(where: { $0.nombre == "Platea" })
        XCTAssertEqual(platea?.etiqueta(precioTexto: "$1,500"), "Platea $1,500")
        XCTAssertEqual(platea?.esUnaZona, true)
    }

    func testBuscarPorNumeroDeSeccion() {
        let zonas = [
            oferta("a", "Nivel 300 · 305", precio: 700),
            oferta("b", "Nivel 300 · 310", precio: 700),
            oferta("c", "Cielo 305", precio: 780),
            oferta("d", "Sección Única", precio: 400),
        ]
        XCTAssertEqual(TaquillaZonas.buscar(zonas, consulta: "305").map { $0.id }, ["a", "c"])
        XCTAssertEqual(TaquillaZonas.buscar(zonas, consulta: "seccion").map { $0.id }, ["d"])
        XCTAssertEqual(TaquillaZonas.buscar(zonas, consulta: "NIVEL").map { $0.id }, ["a", "b"])
        XCTAssertEqual(TaquillaZonas.buscar(zonas, consulta: "999").count, 0)
        XCTAssertEqual(TaquillaZonas.buscar(zonas, consulta: "   ").count, 0, "Sin texto no hay resultados")
    }

    func testConvieneAgruparSoloConMuchasZonasYVariosNiveles() {
        XCTAssertFalse(TaquillaZonas.conviene(agrupar: Array(estadio().prefix(6))))
        XCTAssertTrue(TaquillaZonas.conviene(agrupar: estadio()))
        var unNivel: [TaquillaOferta] = []
        for n in 301...310 { unNivel.append(oferta("z\(n)", "Cielo \(n)", precio: 780)) }
        XCTAssertFalse(TaquillaZonas.conviene(agrupar: unNivel), "Con un solo nivel no hay qué agrupar")
    }
}

// MARK: Turno, funciones y entregas

final class TaquillaRonda2TurnoTests: XCTestCase {

    func testEtiquetaDeTurnoDeHoy() {
        let texto = TaquillaTurno.etiqueta(hace(horas: 2.5), ahora: ahoraDePrueba)
        XCTAssertEqual(texto, "Turno desde las " + Formato.hora(iso: hace(horas: 2.5)), "TQ6-08: la hora sale del mismo formateador de 12 horas que el resto de la app")
        XCTAssertTrue(texto.contains("11:30"), "20:00 UTC menos 2.5 h = 17:30 UTC = 11:30 en México: \(texto)")
        XCTAssertTrue(TaquillaTurno.esDeHoy(hace(horas: 2), ahora: ahoraDePrueba))
    }

    func testEtiquetaDeTurnoDeHoyConHoraExacta() {
        // 17:22 UTC = 11:22 en la Ciudad de México.
        let texto = TaquillaTurno.etiqueta("2026-12-11T17:22:00.000Z", ahora: ahoraDePrueba)
        XCTAssertEqual(texto, "Turno desde las " + Formato.hora(iso: "2026-12-11T17:22:00.000Z"))
    }

    func testEtiquetaDeTurnoDeOtroDiaLlevaLaFecha() {
        let texto = TaquillaTurno.etiqueta("2026-12-10T17:22:00.000Z", ahora: ahoraDePrueba)
        XCTAssertTrue(texto.hasPrefix("Turno desde "), texto)
        XCTAssertFalse(texto.hasPrefix("Turno desde las "), texto)
        XCTAssertTrue(texto.contains("10 de dic"), texto)
        XCTAssertTrue(texto.contains("11:22"), texto)
        XCTAssertFalse(TaquillaTurno.esDeHoy("2026-12-10T17:22:00.000Z", ahora: ahoraDePrueba))
    }

    func testTurnoSinFechaSeDiceTurnoAbierto() {
        XCTAssertEqual(TaquillaTurno.etiqueta(nil, ahora: ahoraDePrueba), "Turno abierto")
        XCTAssertEqual(TaquillaTurno.etiqueta("no es una fecha", ahora: ahoraDePrueba), "Turno abierto")
        XCTAssertTrue(TaquillaTurno.esDeHoy(nil, ahora: ahoraDePrueba), "Sin fecha no se alarma")
        XCTAssertFalse(TaquillaTurno.demasiadoLargo(nil, ahora: ahoraDePrueba))
        XCTAssertNil(TaquillaTurno.avisoDeTurnoLargo(nil, ahora: ahoraDePrueba))
    }

    func testTurnoDemasiadoLargoPasaDeDoceHoras() {
        XCTAssertEqual(TaquillaTurno.horasTurnoLargo, 12)
        XCTAssertFalse(TaquillaTurno.demasiadoLargo(hace(horas: 8), ahora: ahoraDePrueba))
        XCTAssertFalse(TaquillaTurno.demasiadoLargo(hace(horas: 11.9), ahora: ahoraDePrueba))
        XCTAssertTrue(TaquillaTurno.demasiadoLargo(hace(horas: 12.1), ahora: ahoraDePrueba))
        XCTAssertTrue(TaquillaTurno.demasiadoLargo(hace(horas: 30), ahora: ahoraDePrueba))
    }

    func testAvisoDeTurnoLargoEnVender() {
        XCTAssertNil(TaquillaTurno.avisoDeTurnoLargo("2026-12-11T17:22:00.000Z", ahora: ahoraDePrueba), "De hoy y corto: sin aviso")
        // 06:30 UTC = 00:30 de hoy en México, ya con 13 h y media abierto.
        let deHoyYLargo = TaquillaTurno.avisoDeTurnoLargo("2026-12-11T06:30:00.000Z", ahora: ahoraDePrueba)
        XCTAssertEqual(deHoyYLargo, "Turno desde las " + Formato.hora(iso: "2026-12-11T06:30:00.000Z") + ". Lleva más de 12 h abierto: ciérralo en Corte.")
        // De otro día: lleva la fecha completa.
        let deAyer = TaquillaTurno.avisoDeTurnoLargo("2026-12-10T17:22:00.000Z", ahora: ahoraDePrueba) ?? ""
        XCTAssertTrue(deAyer.contains("10 de dic"), deAyer)
        XCTAssertTrue(deAyer.hasSuffix("Lleva más de 12 h abierto: ciérralo en Corte."), deAyer)
    }

    func testRetomaste() {
        let deHoy = TaquillaRetomado(inicio: "2026-12-11T17:22:00.000Z", fondo: 500)
        XCTAssertEqual(deHoy.titulo(ahora: ahoraDePrueba), "Retomaste el turno de las " + Formato.hora(iso: "2026-12-11T17:22:00.000Z"))
        XCTAssertFalse(deHoy.demasiadoLargo(ahora: ahoraDePrueba))

        let deAyer = TaquillaRetomado(inicio: "2026-12-10T17:22:00.000Z", fondo: 500)
        let titulo = deAyer.titulo(ahora: ahoraDePrueba)
        XCTAssertTrue(titulo.hasPrefix("Retomaste el turno de "), titulo)
        XCTAssertTrue(titulo.contains("10 de dic"), titulo)
        XCTAssertTrue(deAyer.demasiadoLargo(ahora: ahoraDePrueba))

        let sinFecha = TaquillaRetomado(inicio: nil, fondo: 0)
        XCTAssertEqual(sinFecha.titulo(ahora: ahoraDePrueba), "Retomaste un turno abierto")
        XCTAssertFalse(sinFecha.demasiadoLargo(ahora: ahoraDePrueba))
    }

    // MARK: Funciones

    func testMomentoDeLaFuncion() {
        XCTAssertEqual(TaquillaFunciones.momento(hace(horas: 2), ahora: ahoraDePrueba), .enCurso)
        XCTAssertEqual(TaquillaFunciones.momento(hace(horas: 5.5), ahora: ahoraDePrueba), .enCurso)
        // Hace 7 h = 07:00 de hoy en México: ya no está en curso, pero es de hoy.
        XCTAssertEqual(TaquillaFunciones.momento(hace(horas: 7), ahora: ahoraDePrueba), .hoy)
        // 02:00 UTC del 12 = 20:00 de hoy en México: todavía no empieza.
        XCTAssertEqual(TaquillaFunciones.momento("2026-12-12T02:00:00.000Z", ahora: ahoraDePrueba), .hoy)
        XCTAssertEqual(TaquillaFunciones.momento("2026-12-13T02:00:00.000Z", ahora: ahoraDePrueba), .proxima)
        XCTAssertEqual(TaquillaFunciones.momento("2026-12-01T02:00:00.000Z", ahora: ahoraDePrueba), .pasada)
        XCTAssertEqual(TaquillaFunciones.momento(nil, ahora: ahoraDePrueba), .proxima)
        XCTAssertEqual(TaquillaMomento.enCurso.etiqueta, "En curso")
        XCTAssertEqual(TaquillaMomento.hoy.etiqueta, "Hoy")
        XCTAssertNil(TaquillaMomento.proxima.etiqueta)
        XCTAssertNil(TaquillaMomento.pasada.etiqueta)
    }

    func testOrdenarFuncionesParaElegir() {
        let todas = [
            funcion("pasada", inicio: "2026-12-01T02:00:00.000Z"),
            funcion("lejana", inicio: "2027-01-20T02:00:00.000Z"),
            funcion("proxima", inicio: "2026-12-14T02:00:00.000Z"),
            funcion("hoy", inicio: "2026-12-12T02:00:00.000Z"),
            funcion("curso", inicio: hace(horas: 1)),
        ]
        let ordenadas = TaquillaFunciones.ordenarParaElegir(todas, ahora: ahoraDePrueba).map { $0.id }
        XCTAssertEqual(ordenadas, ["curso", "hoy", "proxima", "lejana", "pasada"])
    }

    func testFuncionesParaHoyDescartaLasQueEmpezaronHaceMasDeDoceHoras() {
        let todas = [
            funcion("vieja", inicio: hace(horas: 13)),
            funcion("curso", inicio: hace(horas: 2)),
            funcion("manana", inicio: "2026-12-13T02:00:00.000Z"),
        ]
        XCTAssertEqual(TaquillaFunciones.paraHoy(todas, ahora: ahoraDePrueba).map { $0.id }, ["curso", "manana"])

        let soloViejas = [funcion("a", inicio: hace(horas: 30)), funcion("b", inicio: hace(horas: 50))]
        XCTAssertEqual(
            TaquillaFunciones.paraHoy(soloViejas, ahora: ahoraDePrueba).map { $0.id }, ["a", "b"],
            "Si no queda ninguna vigente se muestran todas"
        )
    }

    // MARK: Perfil

    func testCifrasDelPerfil() {
        XCTAssertEqual(TaquillaPerfilLogica.cifras(resumen: nil, inicio: "2026-12-11T17:22:00.000Z", hayTurno: false), [])

        let sinCorte = TaquillaPerfilLogica.cifras(resumen: nil, inicio: "2026-12-11T17:22:00.000Z", hayTurno: true)
        XCTAssertEqual(sinCorte, [CifraPerfil(valor: Formato.hora(iso: "2026-12-11T17:22:00.000Z"), etiqueta: "Turno desde")])
        XCTAssertEqual(TaquillaPerfilLogica.cifras(resumen: nil, inicio: nil, hayTurno: true), [])

        let resumen = TaquillaResumen(
            transacciones: 3, ventaTotal: 2400, efectivo: 1500, tarjeta: 900, cortesias: 1,
            fondo: 500, retiros: 200, efectivoEsperado: 1800, umbralPin: 50,
            inicio: "2026-12-11T17:22:00.000Z", recientes: []
        )
        let cifras = TaquillaPerfilLogica.cifras(resumen: resumen, inicio: nil, hayTurno: true)
        XCTAssertEqual(cifras.map { $0.etiqueta }, ["Ventas", "Vendido", "En caja"])
        XCTAssertEqual(cifras.first?.valor, Formato.entero(3))
        XCTAssertEqual(cifras.last?.valor, Formato.pesos(1800))
    }

    // MARK: Disposición

    func testDosPanelesEnIpadYTelefonoHorizontal() {
        XCTAssertTrue(TaquillaDisposicion.dosPaneles(ancho: 834, alto: 1194), "iPad vertical")
        XCTAssertTrue(TaquillaDisposicion.dosPaneles(ancho: 1194, alto: 834), "iPad horizontal")
        XCTAssertTrue(TaquillaDisposicion.dosPaneles(ancho: 844, alto: 390), "Teléfono horizontal")
        XCTAssertTrue(TaquillaDisposicion.dosPaneles(ancho: 667, alto: 375), "iPhone chico horizontal")
        XCTAssertFalse(TaquillaDisposicion.dosPaneles(ancho: 390, alto: 844), "Teléfono vertical")
        XCTAssertFalse(TaquillaDisposicion.dosPaneles(ancho: 430, alto: 932), "Teléfono grande vertical")
    }

    func testAnchoDelPanelDeVentaVaDe320A400() {
        XCTAssertEqual(TaquillaDisposicion.anchoDelPanelDeVenta(ancho: 568), 320, accuracy: 0.001)
        XCTAssertEqual(TaquillaDisposicion.anchoDelPanelDeVenta(ancho: 1024), 389.12, accuracy: 0.01)
        XCTAssertEqual(TaquillaDisposicion.anchoDelPanelDeVenta(ancho: 1366), 400, accuracy: 0.001)
    }
}

final class TaquillaRonda2EntregarTests: XCTestCase {

    func testLasSinEntregarVanPrimeroYConservanSuOrden() {
        let ordenes = [
            orden("a", entregada: true),
            orden("b"),
            orden("c", entregada: true),
            orden("d"),
        ]
        XCTAssertEqual(TaquillaEntregas.sinEntregarPrimero(ordenes).map { $0.id }, ["b", "d", "a", "c"])
    }

    func testFiltrarPorLaFuncionDelTurnoIgnoraAcentosYMayusculas() {
        let ordenes = [
            orden("a", funcion: "Concierto de Cierre"),
            orden("b", funcion: "Otro Evento"),
            orden("c", funcion: "CONCIERTO DE CIERRE"),
            orden("d", funcion: "Sección Única"),
        ]
        XCTAssertEqual(TaquillaEntregas.deLaFuncion(ordenes, titulo: "concierto de cierre").map { $0.id }, ["a", "c"])
        XCTAssertEqual(TaquillaEntregas.deLaFuncion(ordenes, titulo: "SECCION UNICA").map { $0.id }, ["d"])
        XCTAssertEqual(TaquillaEntregas.deLaFuncion(ordenes, titulo: nil).count, 4, "Sin función: todas")
        XCTAssertEqual(TaquillaEntregas.deLaFuncion(ordenes, titulo: "  ").count, 4)
        XCTAssertEqual(TaquillaEntregas.deLaFuncion(ordenes, titulo: "No existe").count, 0)
    }

    func testResumenDeBoletos() {
        XCTAssertEqual(TaquillaEntregas.resumenDeBoletos([]), "Sin boletos")
        XCTAssertEqual(
            TaquillaEntregas.resumenDeBoletos([boleto("1", lugar: "GA"), boleto("2", lugar: "GA")]),
            "2 × Admisión general"
        )
        XCTAssertEqual(TaquillaEntregas.resumenDeBoletos([boleto("1", lugar: "GA")]), "Admisión general")
        XCTAssertEqual(
            TaquillaEntregas.resumenDeBoletos([
                boleto("1", lugar: "GA"), boleto("2", lugar: "101-C-3"), boleto("3", lugar: "GA"),
            ]),
            "2 × Admisión general, 101-C-3"
        )
    }
}

// MARK: Turno guardado en el teléfono

@MainActor
final class TaquillaRonda2CajaTests: XCTestCase {

    private func almacenNuevo(_ nombre: String) -> TaquillaAlmacen {
        let suite = "TaquillaRonda2Tests.\(nombre)"
        let defaults = UserDefaults(suiteName: suite) ?? UserDefaults.standard
        defaults.removePersistentDomain(forName: suite)
        return TaquillaAlmacen(defaults: defaults)
    }

    private func cajero() -> Usuario {
        return Usuario(id: "u1", email: "ana@correo.com", firstName: "Ana", role: "TAQUILLA", organizationId: "org1")
    }

    func testElTurnoGuardaCuandoSeAbrio() {
        let almacen = almacenNuevo("inicio")
        almacen.guardarTurno(
            TaquillaTurnoLocal(sessionId: "s1", fondo: 500, inicio: "2026-12-11T17:22:00.000Z"),
            usuarioId: "u1"
        )
        let leido = almacen.turno(usuarioId: "u1")
        XCTAssertEqual(leido?.inicio, "2026-12-11T17:22:00.000Z")
        XCTAssertEqual(leido?.sessionId, "s1")

        almacen.guardarTurno(TaquillaTurnoLocal(sessionId: "s1", fondo: 500), usuarioId: "u1")
        XCTAssertNil(almacen.turno(usuarioId: "u1")?.inicio, "Sin inicio no se queda el viejo")

        almacen.borrarTurno(usuarioId: "u1")
        XCTAssertNil(almacen.turno(usuarioId: "u1"))
    }

    func testLaReferenciaDeTarjetaSoloSeGuardaEnElTelefono() {
        let almacen = almacenNuevo("referencia")
        XCTAssertNil(almacen.referencia(orderId: "o1"))
        almacen.guardarReferencia("  4242  ", orderId: "o1")
        XCTAssertEqual(almacen.referencia(orderId: "o1"), "4242")
        almacen.guardarReferencia("   ", orderId: "o2")
        XCTAssertNil(almacen.referencia(orderId: "o2"), "Una referencia vacía no se guarda")
        almacen.guardarReferencia(String(repeating: "A", count: 40), orderId: "o3")
        XCTAssertEqual(almacen.referencia(orderId: "o3")?.count, 24)
        XCTAssertNil(almacen.referencia(orderId: "o4"))
    }

    func testCajaConTurnoGuardadoSabeDesdeCuando() {
        let almacen = almacenNuevo("caja-inicio")
        almacen.guardarTurno(
            TaquillaTurnoLocal(sessionId: "s1", fondo: 100, inicio: "2026-12-10T17:22:00.000Z"),
            usuarioId: "u1"
        )
        let caja = TaquillaCaja(almacen: almacen)
        caja.configurar(usuario: cajero(), api: ApiClient())
        XCTAssertTrue(caja.abierta)
        XCTAssertEqual(caja.inicioDelTurno, "2026-12-10T17:22:00.000Z")
        XCTAssertNil(caja.retomado, "Un turno que ya estaba en el teléfono no se anuncia como retomado")
    }

    func testCerrarElTurnoRetomadoDejaElCierreListoEnCorte() {
        let almacen = almacenNuevo("cerrar-retomado")
        almacen.guardarTurno(TaquillaTurnoLocal(sessionId: "s1", fondo: 100), usuarioId: "u1")
        let caja = TaquillaCaja(almacen: almacen)
        caja.configurar(usuario: cajero(), api: ApiClient())
        XCTAssertFalse(caja.cierreRetomadoPendiente)

        caja.cerrarTurnoRetomado()
        XCTAssertTrue(caja.cierreRetomadoPendiente)
        XCTAssertNil(caja.retomado)

        caja.cierreRetomadoAtendido()
        XCTAssertFalse(caja.cierreRetomadoPendiente)

        caja.cerrarTurnoRetomado()
        caja.olvidarTurno()
        XCTAssertFalse(caja.cierreRetomadoPendiente, "Sin turno no queda nada por cerrar")
    }

    func testSeguirConElTurnoRetomadoNoCambiaLaCaja() {
        let almacen = almacenNuevo("seguir-retomado")
        almacen.guardarTurno(TaquillaTurnoLocal(sessionId: "s1", fondo: 100), usuarioId: "u1")
        let caja = TaquillaCaja(almacen: almacen)
        caja.configurar(usuario: cajero(), api: ApiClient())
        caja.mostrarRetomadoSiHay()
        caja.seguirConTurnoRetomado()
        XCTAssertTrue(caja.abierta)
        XCTAssertFalse(caja.cierreRetomadoPendiente)
        XCTAssertNil(caja.retomado)
    }

    func testRetomadoTieneIdentidadParaLaHoja() {
        let a = TaquillaRetomado(inicio: "2026-12-11T17:22:00.000Z", fondo: 500)
        let b = TaquillaRetomado(inicio: "2026-12-11T17:22:00.000Z", fondo: 500)
        XCTAssertEqual(a.id, b.id)
        XCTAssertNotEqual(a.id, TaquillaRetomado(inicio: nil, fondo: 500).id)
    }
}

// MARK: Modelo de Vender (sin red)

@MainActor
final class TaquillaRonda2VenderModeloTests: XCTestCase {

    func testSinZonaNoHayVentaNiCobro() {
        let modelo = TaquillaVenderModelo()
        XCTAssertNil(modelo.venta)
        XCTAssertFalse(modelo.puedeCobrar)
        XCTAssertEqual(modelo.maxCantidad, 0)
        XCTAssertEqual(modelo.cantidad, 1)
        XCTAssertEqual(modelo.metodoEfectivo, .efectivo)
        XCTAssertFalse(modelo.esCortesia)
        XCTAssertNil(modelo.faltaParaCobrar)
        XCTAssertEqual(modelo.codigoPromo, "")
    }

    func testLaBarraSoloEligeEfectivoTarjetaOMixto() {
        let modelo = TaquillaVenderModelo()
        modelo.elegirMetodo(.tarjeta)
        XCTAssertEqual(modelo.metodo, .tarjeta)
        modelo.elegirMetodo(.mixto)
        XCTAssertEqual(modelo.metodo, .mixto)
        modelo.elegirMetodo(.cortesia)
        XCTAssertEqual(modelo.metodo, .mixto, "La cortesía no se elige en la barra: pide el PIN del gerente")
        modelo.elegirMetodo(.efectivo)
        XCTAssertEqual(modelo.metodo, .efectivo)
    }

    func testLaCantidadNoSaleDelRango() {
        let modelo = TaquillaVenderModelo()
        modelo.cambiarCantidad(0)
        XCTAssertEqual(modelo.cantidad, 1)
        modelo.cambiarCantidad(-3)
        XCTAssertEqual(modelo.cantidad, 1)
        modelo.cambiarCantidad(500)
        XCTAssertEqual(modelo.cantidad, 1, "Sin zona elegida no hay de dónde vender más de uno")
    }

    func testQuitarLoQueNoHayNoHaceNada() {
        let modelo = TaquillaVenderModelo()
        modelo.quitarCodigo()
        modelo.quitarCortesia()
        XCTAssertEqual(modelo.codigoPromo, "")
        XCTAssertNil(modelo.cortesia)
    }
}
