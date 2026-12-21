import XCTest

@testable import BlackTicket

// Inicio del comprador, maqueta 01: evento principal, lista plana, sobretítulo y subtítulo. Lógica pura, sin red ni pantallas.

private func ofertaIM(id: String, disponible: Bool) -> Oferta {
    Oferta(
        id: id, name: "Platea", zone: nil, basePrice: 650, allInPrice: 650, remainingQuantity: nil,
        isAvailable: disponible, minAge: nil, buyerTypePrices: []
    )
}

private func eventoIM(
    _ id: String, agotado: Bool = false, inicio: String = "2030-03-14T02:00:00.000Z", venta: String? = nil,
    recinto: String? = "Foro Sol"
) -> EventoCatalogo {
    EventoCatalogo(
        id: id, slug: "slug-" + id, title: "Evento " + id, startsAt: inicio,
        venueName: recinto, city: "Ciudad de México", image: nil, minPriceAllIn: 650, currency: "MXN",
        offers: [ofertaIM(id: "of_" + id, disponible: !agotado)], venueAddress: nil, ageSummary: nil,
        eventMinAge: nil, supportWhatsapp: nil, boxOfficeHours: nil, artists: [], buyerTypes: [], category: "MUSIC",
        genre: nil, salesStartAt: venta, allowResale: true
    )
}

final class InicioMaquetaTests: XCTestCase {

    func testSinEventosNoHayPrincipal() {
        XCTAssertNil(InicioMaquetaLogica.principal([]))
    }

    func testElPrincipalEsUnEventoConLugaresYNoSeRepiteEnLaLista() {
        let eventos: [EventoCatalogo] = [eventoIM("a", agotado: true), eventoIM("b"), eventoIM("c")]
        let principal: EventoCatalogo? = InicioMaquetaLogica.principal(eventos)
        XCTAssertEqual(principal?.id, "b", "el agotado no puede ser el principal si hay otros con lugares")
        let lista: [EventoCatalogo] = InicioMaquetaLogica.lista(eventos, sin: principal)
        XCTAssertFalse(lista.contains { (e: EventoCatalogo) -> Bool in e.id == "b" })
        XCTAssertEqual(lista.count, 2)
    }

    func testLaListaDejaLosAgotadosAlFinal() {
        let eventos: [EventoCatalogo] = [eventoIM("a", agotado: true), eventoIM("b"), eventoIM("c")]
        let lista: [EventoCatalogo] = InicioMaquetaLogica.lista(eventos, sin: nil)
        XCTAssertEqual(lista.map { (e: EventoCatalogo) -> String in e.id }, ["b", "c", "a"])
    }

    func testSinPrincipalLaListaTraeTodo() {
        let eventos: [EventoCatalogo] = [eventoIM("a"), eventoIM("b")]
        XCTAssertEqual(InicioMaquetaLogica.lista(eventos, sin: nil).count, 2)
    }

    func testSubtituloUneDiaYRecintoConPuntoMedio() {
        XCTAssertEqual(InicioMaquetaLogica.subtitulo(dia: "Vie 25 dic", recinto: "Arena Monterrey"), "Vie 25 dic · Arena Monterrey")
        XCTAssertEqual(InicioMaquetaLogica.subtitulo(dia: "Vie 25 dic", recinto: nil), "Vie 25 dic")
        XCTAssertEqual(InicioMaquetaLogica.subtitulo(dia: "", recinto: "Foro Sol"), "Foro Sol")
        XCTAssertEqual(InicioMaquetaLogica.subtitulo(dia: "  ", recinto: "  "), "")
    }

    func testSubtituloAcortaCiudadDeMexico() {
        XCTAssertEqual(
            InicioMaquetaLogica.subtitulo(dia: "Sáb 3 ene", recinto: "Arena Ciudad de México"), "Sáb 3 ene · Arena CDMX"
        )
    }

    func testSobretituloDeHoyYDeMananaLlevaPuntoMedio() throws {
        // 02:00 UTC es 20:00 del día anterior en México.
        let evento: EventoCatalogo = eventoIM("h", inicio: "2026-12-21T02:00:00.000Z")
        let hoy: Date = try XCTUnwrap(Formato.fecha("2026-12-20T16:00:00.000Z"))
        let ayer: Date = try XCTUnwrap(Formato.fecha("2026-12-19T16:00:00.000Z"))
        XCTAssertTrue(InicioMaquetaLogica.sobretitulo(evento, ahora: hoy).hasPrefix("HOY · "))
        XCTAssertTrue(InicioMaquetaLogica.sobretitulo(evento, ahora: ayer).hasPrefix("MAÑANA · "))
    }

    func testSobretituloDeUnEventoLejanoEsLaFechaEnMayusculas() throws {
        let evento: EventoCatalogo = eventoIM("l", inicio: "2030-03-14T02:00:00.000Z")
        let ahora: Date = try XCTUnwrap(Formato.fecha("2026-12-20T16:00:00.000Z"))
        let texto: String = InicioMaquetaLogica.sobretitulo(evento, ahora: ahora)
        XCTAssertEqual(texto, texto.uppercased())
        XCTAssertTrue(texto.contains(" · "))
        XCTAssertFalse(texto.hasPrefix("HOY"))
        XCTAssertFalse(texto.hasPrefix("ESTA SEMANA"))
    }

    func testPreventaMuestraCuandoAbreLaVenta() throws {
        let ahora: Date = try XCTUnwrap(Formato.fecha("2026-12-20T16:00:00.000Z"))
        let evento: EventoCatalogo = eventoIM("p", inicio: "2027-02-01T02:00:00.000Z", venta: "2026-12-21T17:00:00.000Z")
        XCTAssertTrue(InicioMaquetaLogica.sobretitulo(evento, ahora: ahora).hasPrefix("VENTA ABRE"))
        XCTAssertNotNil(InicioMaquetaLogica.avisoDeVenta(evento, ahora: ahora))
        let abierta: EventoCatalogo = eventoIM("q", inicio: "2027-02-01T02:00:00.000Z", venta: "2026-12-01T17:00:00.000Z")
        XCTAssertNil(InicioMaquetaLogica.avisoDeVenta(abierta, ahora: ahora))
    }
}
