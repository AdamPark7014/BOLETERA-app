import XCTest

@testable import BlackTicket

// El código de descuento en el pago del iPhone: la clave de la cotización lleva el cupón, el modelo lo pone y lo quita, y mientras no
// llega el total del servidor con él no se puede pagar. Sin red: lo que sí toca al servidor se prueba en `CuponCompradorTests`.

private func apartadoDeCupon(cantidad: Int = 2) -> CompraApartado {
    let zona = Oferta(
        id: "of_c", name: "Platea", zone: nil, basePrice: 650, allInPrice: 650, remainingQuantity: nil,
        isAvailable: true, minAge: nil, buyerTypePrices: []
    )
    let evento = EventoCatalogo(
        id: "ev_c", slug: "slug-c", title: "Evento C", startsAt: "2099-03-14T02:00:00.000Z",
        venueName: "Foro Sol", city: "Ciudad de México", image: nil, minPriceAllIn: 650, currency: "MXN",
        offers: [zona], venueAddress: nil, ageSummary: nil, eventMinAge: nil, supportWhatsapp: nil,
        boxOfficeHours: nil, artists: [], buyerTypes: [], category: "MUSIC", genre: nil, salesStartAt: nil, allowResale: true
    )
    return CompraApartado(
        evento: evento, oferta: zona, cantidad: cantidad, holdIds: ["h1", "h2"], expiresAt: "2099-01-01T00:00:00.000Z",
        etiquetasLugares: [], config: ConfigPago.respaldo
    )
}

final class CuponPagoLogicaTests: XCTestCase {

    func testSinCuponLaClaveEsLaDeSiempre() {
        XCTAssertEqual(CuponPagoLogica.sufijoDeClave(nil), "")
        XCTAssertEqual(CuponPagoLogica.sufijoDeClave("   "), "")
        XCTAssertEqual(CuponPagoLogica.clave(seleccion: [:], codigo: nil), "")
        XCTAssertEqual(CuponPagoLogica.clave(seleccion: ["bt_n": 2], codigo: nil), "bt_n:2")
    }

    func testConCuponLaClaveCambiaYNoDistingueMayusculas() {
        XCTAssertEqual(CuponPagoLogica.clave(seleccion: [:], codigo: "verano"), "|promo:VERANO")
        XCTAssertEqual(CuponPagoLogica.clave(seleccion: ["bt_n": 1], codigo: " Verano "), "bt_n:1|promo:VERANO")
        XCTAssertNotEqual(
            CuponPagoLogica.clave(seleccion: [:], codigo: "verano"), CuponPagoLogica.clave(seleccion: [:], codigo: "invierno")
        )
    }

    func testTextoAplicadoDiceElCodigoYQueElTotalYaLoIncluye() {
        XCTAssertEqual(CuponPagoLogica.textoAplicado("VERANO"), "Código VERANO aplicado. El total ya lo incluye.")
    }

    func testParaValidarRecortaYPoneMayusculas() {
        XCTAssertEqual(CuponPagoLogica.paraValidar("  verano10 "), "VERANO10")
        XCTAssertNil(CuponPagoLogica.paraValidar("   "))
        XCTAssertNil(CuponPagoLogica.paraValidar(""))
    }
}

@MainActor
final class CheckoutCodigoModeloTests: XCTestCase {

    func testAplicarUnCodigoLoGuardaEnMayusculasYCambiaLaClave() {
        let modelo = CheckoutModelo(apartado: apartadoDeCupon())
        XCTAssertNil(modelo.codigoPromo)
        XCTAssertEqual(modelo.claveCotizacion, "")
        modelo.aplicarCodigo("  verano ")
        XCTAssertEqual(modelo.codigoPromo, "VERANO")
        XCTAssertEqual(modelo.claveCotizacion, "|promo:VERANO")
    }

    func testConUnCodigoNuevoElTotalAnteriorNoValeYNoSePuedePagar() {
        let modelo = CheckoutModelo(apartado: apartadoDeCupon())
        modelo.aplicarCodigo("VERANO")
        // Todavía no llega la cotización del servidor con el cupón: no hay total que cobrar.
        XCTAssertFalse(modelo.hayTotal)
        XCTAssertNil(modelo.total)
        XCTAssertFalse(modelo.puedePagar)
    }

    func testQuitarElCodigoVuelveALaClaveSinCupon() {
        let modelo = CheckoutModelo(apartado: apartadoDeCupon())
        modelo.aplicarCodigo("VERANO")
        modelo.quitarCodigo()
        XCTAssertNil(modelo.codigoPromo)
        XCTAssertEqual(modelo.claveCotizacion, "")
        XCTAssertNil(modelo.motivoCodigo)
        XCTAssertNil(modelo.avisoCodigo)
    }

    func testAplicarVacioONilNoPoneNada() {
        let modelo = CheckoutModelo(apartado: apartadoDeCupon())
        modelo.aplicarCodigo("   ")
        XCTAssertNil(modelo.codigoPromo)
        modelo.aplicarCodigo(nil)
        XCTAssertNil(modelo.codigoPromo)
        XCTAssertEqual(modelo.claveCotizacion, "")
    }

    func testElMismoCodigoDosVecesNoReiniciaNada() {
        let modelo = CheckoutModelo(apartado: apartadoDeCupon())
        modelo.aplicarCodigo("VERANO")
        let clave: String = modelo.claveCotizacion
        modelo.aplicarCodigo("verano")
        XCTAssertEqual(modelo.claveCotizacion, clave)
        XCTAssertEqual(modelo.codigoPromo, "VERANO")
    }

    func testOtroCodigoOtraClave() {
        let modelo = CheckoutModelo(apartado: apartadoDeCupon())
        modelo.aplicarCodigo("VERANO")
        let primera: String = modelo.claveCotizacion
        modelo.aplicarCodigo("INVIERNO")
        XCTAssertNotEqual(modelo.claveCotizacion, primera)
    }

    func testLaHuellaDelCobroCambiaConElCupon() {
        let sin: String = CompraLlaveIntento.calcularHuella(
            holdIds: ["h1"], metodo: "CARD", mensualidades: nil, tipos: [], nombre: "Ana Pérez", correo: "a@b.mx", celular: ""
        )
        let con: String = CompraLlaveIntento.calcularHuella(
            holdIds: ["h1"], metodo: "CARD", mensualidades: nil, tipos: [], nombre: "Ana Pérez", correo: "a@b.mx", celular: "",
            promocion: "verano"
        )
        XCTAssertNotEqual(sin, con, "con otro cupón es otro intento: otro total, otra llave")
    }

    func testEscribirDeNuevoLimpiaElMotivoAnterior() {
        let modelo = CheckoutModelo(apartado: apartadoDeCupon())
        modelo.editoElCodigo()
        XCTAssertNil(modelo.motivoCodigo)
    }
}
