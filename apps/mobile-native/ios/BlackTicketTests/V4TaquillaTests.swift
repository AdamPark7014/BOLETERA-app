import SwiftUI
import XCTest
@testable import BlackTicket

// Taquilla con el sistema v4 (maquetas 08, 53, 54, 67, 68, 69 y 94): las cuentas de texto, de formato y de color de las piezas nuevas.
// Lógica pura: no dibuja nada y no toca lo que se cobra, entrega o cuenta.

final class V4TaquillaFormatoTests: XCTestCase {

    func testLaHoraVaEnVeinticuatroHorasEnHoraDeMexico() {
        // 2026-02-28 03:00 UTC = 27 feb 21:00 en la Ciudad de México.
        XCTAssertEqual(V4TaqFormato.hora(iso: "2026-02-28T03:00:00Z"), "21:00")
        XCTAssertEqual(V4TaqFormato.hora(iso: "2026-02-28T00:00:00Z"), "18:00")
        XCTAssertEqual(V4TaqFormato.hora(iso: nil), "")
        XCTAssertEqual(V4TaqFormato.hora(iso: "no es fecha"), "")
    }

    func testFechaYHoraJuntas() {
        let texto: String = V4TaqFormato.fechaHora("2026-02-28T03:00:00Z")
        XCTAssertTrue(texto.hasSuffix(" · 21:00"), texto)
        XCTAssertTrue(texto.contains("27"), texto)
        XCTAssertEqual(V4TaqFormato.fechaHora(nil), "Fecha por confirmar")
    }

    func testElTurnoDiceDesdeCuandoYCuantoLleva() {
        let inicio: String = "2026-02-28T00:00:00Z"
        let ahora: Date = Date(timeIntervalSince1970: 1_772_236_800 + (3 * 60 + 41) * 60)
        XCTAssertEqual(V4TaqFormato.turnoDesde(inicio: inicio, ahora: ahora), "Turno desde las 18:00 · lleva 3 h 41 min")
        XCTAssertNil(V4TaqFormato.turnoDesde(inicio: nil, ahora: ahora))
    }

    func testElTurnoDeUnRatoDiceSoloMinutos() {
        let ahora: Date = Date(timeIntervalSince1970: 1_772_236_800 + 12 * 60)
        XCTAssertEqual(V4TaqFormato.turnoDesde(inicio: "2026-02-28T00:00:00Z", ahora: ahora), "Turno desde las 18:00 · lleva 12 min")
    }

    func testElPrecioCortoOmiteLosCentavosSoloSiSonRedondos() {
        XCTAssertEqual(V4TaqFormato.precioCorto(1500), "$1,500")
        XCTAssertEqual(V4TaqFormato.precioCorto(1500.5), "$1,500.50")
        XCTAssertEqual(V4TaqFormato.precioCorto(0), "$0")
    }
}

final class V4TaquillaTextosTests: XCTestCase {

    func testLasInicialesSonDosLetras() {
        XCTAssertEqual(V4TaqIniciales.de("Ana López Pérez"), "AL")
        XCTAssertEqual(V4TaqIniciales.de("  luis  "), "L")
        XCTAssertEqual(V4TaqIniciales.de(""), "?")
        XCTAssertEqual(V4TaqIniciales.de("   "), "?")
        XCTAssertEqual(V4TaqIniciales.de("érika núñez"), "ÉN")
    }

    func testCadaFormaDePagoTieneSuIconoDeModulo() {
        XCTAssertEqual(V4TaqMetodo.clave(etiqueta: "Efectivo"), "efectivo")
        XCTAssertEqual(V4TaqMetodo.clave(etiqueta: " tarjeta "), "tarjeta")
        XCTAssertEqual(V4TaqMetodo.clave(etiqueta: "Mixto"), "mixto")
        XCTAssertEqual(V4TaqMetodo.clave(etiqueta: "Cortesía"), "cortesia")
        XCTAssertEqual(V4TaqMetodo.clave(etiqueta: nil), "boletos")
        XCTAssertEqual(V4TaqMetodo.clave(etiqueta: "Transferencia"), "boletos")
    }

    @MainActor
    func testElSelectorDePagoUsaLosIconosDelCatalogo() {
        XCTAssertEqual(TaquillaSelectorMetodo.claveDeModulo(.efectivo), "efectivo")
        XCTAssertEqual(TaquillaSelectorMetodo.claveDeModulo(.tarjeta), "tarjeta")
        XCTAssertEqual(TaquillaSelectorMetodo.claveDeModulo(.mixto), "mixto")
        XCTAssertEqual(TaquillaSelectorMetodo.claveDeModulo(.cortesia), "cortesia")
    }
}

final class V4TaquillaCierreTests: XCTestCase {

    func testLaDiferenciaSeEscribeConSuSigno() {
        XCTAssertEqual(V4TaqCierre.texto(diferencia: 0), "Cuadra")
        XCTAssertEqual(V4TaqCierre.texto(diferencia: 0.001), "Cuadra")
        XCTAssertEqual(V4TaqCierre.texto(diferencia: -20), "Falta $20.00")
        XCTAssertEqual(V4TaqCierre.texto(diferencia: 35.5), "Sobra $35.50")
    }

    func testSinContarLaDiferenciaEsUnGuion() {
        XCTAssertEqual(V4TaqCierre.textoDiferencia(contado: nil, esperado: 500), "—")
        XCTAssertEqual(V4TaqCierre.textoDiferencia(contado: 500, esperado: 500), "Cuadra")
        XCTAssertEqual(V4TaqCierre.textoDiferencia(contado: 480, esperado: 500), "Falta $20.00")
        XCTAssertEqual(V4TaqCierre.textoDiferencia(contado: 520, esperado: 500), "Sobra $20.00")
    }

    func testElBotonDeCierreAvisaSiNoCuadra() {
        XCTAssertEqual(V4TaqCierre.tituloBoton(tono: .cuadra), "Cerrar turno")
        XCTAssertEqual(V4TaqCierre.tituloBoton(tono: .sinContar), "Cerrar turno")
        XCTAssertEqual(V4TaqCierre.tituloBoton(tono: .noCuadra), "Cerrar con diferencia")
    }
}

final class V4TaquillaZonasTests: XCTestCase {

    func testLaZonaMasCaraEsLaMasFirmeYLaMasBarataLaMasClara() {
        let precios: [(String, Double)] = [("luneta", 2800), ("baja", 1500), ("alta", 1000), ("balcon", 600)]
        XCTAssertEqual(V4TaqZona.opacidad(de: "luneta", precios: precios), 1, accuracy: 0.0001)
        XCTAssertEqual(V4TaqZona.opacidad(de: "balcon", precios: precios), 0.4, accuracy: 0.0001)
        let baja: Double = V4TaqZona.opacidad(de: "baja", precios: precios)
        let alta: Double = V4TaqZona.opacidad(de: "alta", precios: precios)
        XCTAssertTrue(baja > alta && baja < 1 && alta > 0.4)
    }

    func testUnaSolaZonaVaConElTonoCompleto() {
        XCTAssertEqual(V4TaqZona.opacidad(de: "unica", precios: [("unica", 500)]), 1, accuracy: 0.0001)
        XCTAssertEqual(V4TaqZona.opacidad(de: "no-existe", precios: [("a", 500), ("b", 400)]), 1, accuracy: 0.0001)
    }

    func testLaBarraSoloSaleSiElServidorDiceElCupo() {
        XCTAssertNil(V4TaqZona.fraccionLibre(libres: 39, total: nil))
        XCTAssertNil(V4TaqZona.fraccionLibre(libres: nil, total: 200))
        XCTAssertNil(V4TaqZona.fraccionLibre(libres: 10, total: 0))
        XCTAssertEqual(V4TaqZona.fraccionLibre(libres: 50, total: 200) ?? -1, 0.25, accuracy: 0.0001)
        XCTAssertEqual(V4TaqZona.fraccionLibre(libres: 300, total: 200) ?? -1, 1, accuracy: 0.0001)
        XCTAssertEqual(V4TaqZona.fraccionLibre(libres: 0, total: 200) ?? -1, 0, accuracy: 0.0001)
    }

    func testPocasDisponiblesSePintanDeAmbar() {
        XCTAssertTrue(V4TaqZona.quedanPocas(libres: 4))
        XCTAssertTrue(V4TaqZona.quedanPocas(libres: 10))
        XCTAssertFalse(V4TaqZona.quedanPocas(libres: 11))
        XCTAssertFalse(V4TaqZona.quedanPocas(libres: 0))
        XCTAssertFalse(V4TaqZona.quedanPocas(libres: nil))
    }

    func testDisponiblesEnSingularYPlural() {
        XCTAssertEqual(V4TaqZona.disponibles(1), "1 disponible")
        XCTAssertEqual(V4TaqZona.disponibles(39), "39 disponibles")
    }
}

final class V4TaquillaModelosTests: XCTestCase {

    private func ofertas(_ json: String) throws -> TaquillaFuncion {
        return try JSONDecoder().decode(TaquillaFuncion.self, from: Data(json.utf8))
    }

    func testElArteYElCupoSonOpcionales() throws {
        let sin: TaquillaFuncion = try ofertas(#"{"id":"f1","title":"Daniel","offers":[{"id":"o1","name":"Luneta","basePrice":2800,"remainingQuantity":4,"isAvailable":true}]}"#)
        XCTAssertNil(sin.imagen)
        XCTAssertNil(sin.banner)
        XCTAssertNil(sin.ofertas[0].cupoTotal)
        let con: TaquillaFuncion = try ofertas(#"{"id":"f1","title":"Daniel","image":"/uploads/a.jpg","bannerImage":"/uploads/b.jpg","offers":[{"id":"o1","name":"Luneta","basePrice":2800,"remainingQuantity":4,"totalQuantity":100,"isAvailable":true}]}"#)
        XCTAssertEqual(con.imagen, "/uploads/a.jpg")
        XCTAssertEqual(con.banner, "/uploads/b.jpg")
        XCTAssertEqual(con.ofertas[0].cupoTotal, 100)
        XCTAssertEqual(con.ofertas[0].libres, 4)
    }
}

// MARK: Zonas de las ventas recientes (`zoneName`, `zones`)

final class V4TaqVentaZonasTests: XCTestCase {

    private func venta(_ json: String) throws -> TaquillaVentaReciente {
        try JSONDecoder().decode(TaquillaVentaReciente.self, from: Data(json.utf8))
    }

    func testUnaZonaSeNombraConLaCantidad() throws {
        let v: TaquillaVentaReciente = try venta(#"{"orderId":"o1","total":3000,"paymentMethod":"CASH","quantity":2,"zoneName":"Platea baja","zones":[{"offerId":"z1","name":"Platea baja","quantity":2}]}"#)
        XCTAssertEqual(v.zonaNombre, "Platea baja")
        XCTAssertEqual(v.zonas, [TaquillaVentaZona(nombre: "Platea baja", cantidad: 2)])
        XCTAssertEqual(V4TaqVentaTexto.titulo(v), "2 × Platea baja")
        // La cantidad ya va en el título: el renglón de abajo es «21:36 · Efectivo».
        XCTAssertEqual(V4TaqVentaTexto.partes(v, hora: "21:36"), ["21:36", "Efectivo"])
    }

    func testUnaVentaMixtaDiceCuantoFueDeCadaForma() throws {
        let v: TaquillaVentaReciente = try venta(#"{"orderId":"o1","total":1000,"paymentMethod":"CASH","quantity":2,"zoneName":"Mezanine","paymentParts":[{"method":"CASH","amount":100},{"method":"CARD","amount":900}]}"#)
        XCTAssertEqual(V4TaqVentaTexto.partes(v, hora: "21:36", referencia: "123"), ["21:36", "Mixto", "$100 ef. + $900 tj.", "ref. 123"])
        var sinMontos: TaquillaVentaReciente = try venta(#"{"orderId":"o2","total":1000,"paymentMethod":"CASH","quantity":2,"zoneName":"Mezanine"}"#)
        sinMontos.mixtoLocal = true
        XCTAssertEqual(V4TaqVentaTexto.partes(sinMontos, hora: "21:36"), ["21:36", "Mixto"])
    }

    func testVariasZonasSeNombranUnaPorUna() throws {
        let v: TaquillaVentaReciente = try venta(#"{"orderId":"o1","total":4500,"paymentMethod":"CARD","quantity":3,"zoneName":"Platea baja + Luneta","zones":[{"offerId":"z1","name":"Platea baja","quantity":2},{"offerId":"z2","name":"Luneta","quantity":1}]}"#)
        XCTAssertEqual(V4TaqVentaTexto.titulo(v), "2 × Platea baja + 1 × Luneta")
    }

    func testSinDesgloseSeUsaElNombreYSinNombreLaFilaQuedaComoHoy() throws {
        let solo: TaquillaVentaReciente = try venta(#"{"orderId":"o1","total":10,"paymentMethod":"CASH","quantity":4,"zoneName":"Balcón"}"#)
        XCTAssertEqual(V4TaqVentaTexto.titulo(solo), "4 × Balcón")
        let varios: TaquillaVentaReciente = try venta(#"{"orderId":"o1","total":10,"paymentMethod":"CASH","quantity":4,"zoneName":"Balcón + Luneta"}"#)
        XCTAssertEqual(V4TaqVentaTexto.titulo(varios), "Balcón + Luneta")
        let viejo: TaquillaVentaReciente = try venta(#"{"orderId":"o1","eventTitle":"Gala","total":10,"paymentMethod":"CASH","quantity":2,"zoneName":null,"zones":[]}"#)
        XCTAssertNil(viejo.zonaNombre)
        XCTAssertEqual(viejo.zonas, [])
        XCTAssertNil(V4TaqVentaTexto.titulo(viejo))
        XCTAssertEqual(V4TaqVentaTexto.partes(viejo, hora: "21:36"), ["21:36", "2 boletos", "Efectivo"])
    }

    func testUnaZonaDanadaSeOmiteYLasDemasSeConservan() throws {
        let v: TaquillaVentaReciente = try venta(#"{"orderId":"o1","total":10,"paymentMethod":"CASH","quantity":3,"zones":[{"offerId":"z1","quantity":1},{"offerId":"z2","name":"Luneta","quantity":3}]}"#)
        XCTAssertEqual(v.zonas, [TaquillaVentaZona(nombre: "Luneta", cantidad: 3)])
    }
}
