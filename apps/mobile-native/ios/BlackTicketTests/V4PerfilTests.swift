import XCTest

@testable import BlackTicket

/// Perfil v4 (maquetas 13 y 14): lo que se decide sin pantalla.
final class V4PerfilTests: XCTestCase {

    private func evento(_ id: String, imagen: String?) -> EventoCatalogo {
        EventoCatalogo(
            id: id, slug: "slug-" + id, title: "Evento " + id, startsAt: nil,
            venueName: nil, city: nil, image: imagen, minPriceAllIn: 500, currency: "MXN",
            offers: [], venueAddress: nil, ageSummary: nil, eventMinAge: nil, supportWhatsapp: nil,
            boxOfficeHours: nil, artists: [], buyerTypes: [], category: nil, genre: nil,
            salesStartAt: nil, allowResale: true
        )
    }

    func testLosCartelesDeLaCabeceraSonLosPrimerosConImagenYNoPasanDeCuatro() {
        let lista: [EventoCatalogo] = [
            evento("a", imagen: nil),
            evento("b", imagen: "https://x.mx/b.jpg"),
            evento("c", imagen: "   "),
            evento("d", imagen: "https://x.mx/d.jpg"),
            evento("e", imagen: "https://x.mx/e.jpg"),
            evento("f", imagen: "https://x.mx/f.jpg"),
            evento("g", imagen: "https://x.mx/g.jpg"),
            evento("h", imagen: "https://x.mx/h.jpg"),
        ]
        let ids: [String] = V4PerfilLogica.carteles(lista).map { (e: EventoCatalogo) -> String in e.id }
        XCTAssertEqual(ids, ["b", "d", "e", "f"])
        XCTAssertEqual(V4PerfilLogica.carteles([]).count, 0)
    }

    func testLaHoraVaEnBlancoSoloMientrasLaCabeceraSigueBajoLaBarraDeEstado() {
        XCTAssertTrue(V4PerfilLogica.cabeceraALaVista(bajoDeCabecera: 330))
        XCTAssertTrue(V4PerfilLogica.cabeceraALaVista(bajoDeCabecera: 65))
        XCTAssertFalse(V4PerfilLogica.cabeceraALaVista(bajoDeCabecera: 64))
        XCTAssertFalse(V4PerfilLogica.cabeceraALaVista(bajoDeCabecera: -120))
    }

    func testLaFilaMarcadaYSinAccionNoLlevaFlecha() {
        let fila = V4PerfilFila(titulo: "Comprador", subtitulo: "Cartelera y tus boletos", chevron: false, marcada: true)
        XCTAssertNil(fila.accion)
        XCTAssertTrue(fila.marcada)
        XCTAssertEqual(fila.id, "Comprador")
    }
}
