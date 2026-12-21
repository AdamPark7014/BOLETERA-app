import XCTest

@testable import BlackTicket

/// Reventa, Transferencias y estados v4 (maquetas 62 a 66 y 70 a 82): lo que se decide sin pantalla.
final class V4ReventaTests: XCTestCase {

    private func evento(_ id: String) -> EventoCatalogo {
        EventoCatalogo(
            id: id, slug: "slug-" + id, title: "Evento " + id, startsAt: nil,
            venueName: nil, city: nil, image: nil, minPriceAllIn: 500, currency: "MXN",
            offers: [], venueAddress: nil, ageSummary: nil, eventMinAge: nil, supportWhatsapp: nil,
            boxOfficeHours: nil, artists: [], buyerTypes: [], category: nil, genre: nil,
            salesStartAt: nil, allowResale: true
        )
    }

    // MARK: Reventa

    func testElTotalEsElPrecioMasElCargoQueMandaElApi() {
        XCTAssertEqual(V4ReventaLogica.totalAPagar(precio: 850, cargo: 68), 918)
        XCTAssertEqual(V4ReventaLogica.totalAPagar(precio: 850, cargo: 0), 850)
    }

    func testSinCargoDelApiNoSeInventaUnTotal() {
        XCTAssertNil(V4ReventaLogica.totalAPagar(precio: 850, cargo: nil))
        XCTAssertNil(V4ReventaLogica.totalAPagar(precio: 850, cargo: -1))
        XCTAssertNil(V4ReventaLogica.totalAPagar(precio: 850, cargo: Double.nan))
    }

    func testElTonoDeUnaVentaSigueSuEstado() {
        XCTAssertEqual(V4ReventaLogica.tono(deEstado: "ACTIVE"), .ok)
        XCTAssertEqual(V4ReventaLogica.tono(deEstado: "active"), .ok)
        XCTAssertEqual(V4ReventaLogica.tono(deEstado: "SOLD"), .info)
        XCTAssertEqual(V4ReventaLogica.tono(deEstado: "CANCELLED"), .neutro)
        XCTAssertEqual(V4ReventaLogica.tono(deEstado: ""), .neutro)
    }

    func testElDepositoEstaHechoSoloConPaid() {
        XCTAssertTrue(V4ReventaLogica.depositado("PAID"))
        XCTAssertTrue(V4ReventaLogica.depositado("paid"))
        XCTAssertFalse(V4ReventaLogica.depositado("PENDING"))
        XCTAssertFalse(V4ReventaLogica.depositado(nil))
    }

    func testElCatalogoPorIdEncuentraElCartelDeCadaAnuncio() {
        let mapa: [String: EventoCatalogo] = V4ReventaLogica.catalogoPorId([evento("a"), evento("b")])
        XCTAssertEqual(mapa.count, 2)
        XCTAssertEqual(mapa["b"]?.title, "Evento b")
        XCTAssertNil(mapa["z"])
    }

    // MARK: Transferencias

    func testElTonoDeUnaTransferenciaDependeDeSuEstadoYDeQuienLaManda() {
        XCTAssertEqual(V4TransferenciasLogica.tono(estado: .pendiente, enviada: false), .porAceptar)
        XCTAssertEqual(V4TransferenciasLogica.tono(estado: .pendiente, enviada: true), .enviada)
        XCTAssertEqual(V4TransferenciasLogica.tono(estado: .aceptada, enviada: true), .aceptada)
        XCTAssertEqual(V4TransferenciasLogica.tono(estado: .cancelada, enviada: false), .cancelada)
        XCTAssertEqual(V4TransferenciasLogica.tono(estado: .vencida, enviada: false), .vencida)
    }

    func testElGlifoEsAvionSiLaMandasYBandejaSiLaRecibes() {
        XCTAssertEqual(V4TransferenciasLogica.glifo(enviada: true), "paper-plane-tilt")
        XCTAssertEqual(V4TransferenciasLogica.glifo(enviada: false), "tray")
    }

    func testElDetalleJuntaCuandoYDondeSoloConLoQueHay() {
        XCTAssertEqual(V4TransferenciasLogica.detalle(inicio: nil, zona: nil), "")
        XCTAssertEqual(V4TransferenciasLogica.detalle(inicio: nil, zona: ""), "")
        XCTAssertEqual(V4TransferenciasLogica.detalle(inicio: nil, zona: "Platea baja"), "Platea baja")
        XCTAssertTrue(V4TransferenciasLogica.detalle(inicio: "2027-02-27T21:00:00-06:00", zona: "Platea baja").hasSuffix(" · Platea baja"))
    }

    // MARK: Estados

    func testElErrorDiceSinSenalOQueNoSePudoCargar() {
        XCTAssertEqual(V4EstadosLogica.tituloDeError(sinSenal: true), "Sin señal")
        XCTAssertEqual(V4EstadosLogica.tituloDeError(sinSenal: false), "No se pudo cargar")
        XCTAssertEqual(V4EstadosLogica.glifoDeError(sinSenal: true), "wifi-slash")
        XCTAssertEqual(V4EstadosLogica.glifoDeError(sinSenal: false), "warning-octagon")
    }

    func testLosGlifosQueUsanLasPiezasNuevasTienenSuRecurso() {
        // Los nombres cambian de guion a guion bajo y llevan el sufijo del peso.
        XCTAssertEqual(V4Glifo.recurso("paper-plane-tilt", .relleno), "v4_paper_plane_tilt_fill")
        XCTAssertEqual(V4Glifo.recurso("tray", .relleno), "v4_tray_fill")
        XCTAssertEqual(V4Glifo.recurso("key", .relleno), "v4_key_fill")
        XCTAssertEqual(V4Glifo.recurso("x", .negrita), "v4_x_bold")
    }

    // MARK: Abonos

    private func abono(imagenes: [String?]) -> Abono {
        let eventos: [AbonoEvento] = imagenes.enumerated().map { (par: (offset: Int, element: String?)) -> AbonoEvento in
            AbonoEvento(slug: "e\(par.offset)", titulo: "Evento \(par.offset)", empieza: nil, imagen: par.element)
        }
        return Abono(id: "a1", nombre: "Abono", precio: 5480, numEventos: eventos.count, eventos: eventos)
    }

    func testLaTiraDeUnAbonoTraeSoloLosCartelesQueExistenYNoPasaDeCuatro() {
        let lista: [String?] = [nil, "https://x.mx/a.jpg", "  ", "https://x.mx/b.jpg", "https://x.mx/c.jpg", "https://x.mx/d.jpg", "https://x.mx/e.jpg"]
        let urls: [URL] = V4AbonosLogica.carteles(de: abono(imagenes: lista))
        XCTAssertEqual(urls.map { $0.lastPathComponent }, ["a.jpg", "b.jpg", "c.jpg", "d.jpg"])
        XCTAssertTrue(V4AbonosLogica.carteles(de: abono(imagenes: [nil, nil])).isEmpty)
        XCTAssertTrue(V4AbonosLogica.carteles(de: abono(imagenes: [])).isEmpty)
    }

    func testCadaMetodoDePagoTieneSuGlifoYSuColor() {
        XCTAssertEqual(V4AbonosLogica.metodo("CARD"), V4MetodoDeAbono(clave: "tarjeta", glifo: "credit-card", colorBase: .azul))
        XCTAssertEqual(V4AbonosLogica.metodo("spei"), V4MetodoDeAbono(clave: "spei", glifo: "bank", colorBase: .violeta))
        XCTAssertEqual(V4AbonosLogica.metodo("OXXO"), V4MetodoDeAbono(clave: "oxxo", glifo: "storefront", colorBase: .coral))
        XCTAssertEqual(V4AbonosLogica.metodo("otro").colorBase, .azul)
    }

    func testSinEventosEnElApiNoSeDiceIncluyeCero() {
        XCTAssertNil(V4AbonosLogica.textoDeEventos(0))
        XCTAssertEqual(V4AbonosLogica.textoDeEventos(4), "Incluye 4 eventos")
        XCTAssertEqual(V4AbonosLogica.textoDeEventos(1), "Incluye 1 evento")
    }
}
