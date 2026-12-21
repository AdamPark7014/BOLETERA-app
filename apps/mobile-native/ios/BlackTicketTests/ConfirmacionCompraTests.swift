import XCTest
@testable import BlackTicket

// La confirmación de pago: el resumen (evento, cuándo, dónde, lugares, total, folio) y el archivo de calendario.
// Todo puro, sin pantalla.

private func eventoDeConfirmacion(
    titulo: String = "Gira Sol 2026",
    inicio: String? = "2026-12-12T21:00:00.000Z",
    recinto: String? = "Foro Sol",
    ciudad: String? = "Ciudad de México"
) -> EventoCatalogo {
    EventoCatalogo(
        id: "ev_1", slug: "gira-sol", title: titulo, startsAt: inicio,
        venueName: recinto, city: ciudad, image: nil, minPriceAllIn: 650, currency: "MXN",
        offers: [], venueAddress: nil, ageSummary: nil, eventMinAge: nil, supportWhatsapp: nil,
        boxOfficeHours: nil, artists: [], buyerTypes: [], category: "MUSIC", genre: nil,
        salesStartAt: nil, allowResale: true
    )
}

private func apartadoDeConfirmacion(
    evento: EventoCatalogo = eventoDeConfirmacion(),
    cantidad: Int = 2,
    lugares: [String] = []
) -> CompraApartado {
    let zona = Oferta(
        id: "of_1", name: "Platea", zone: nil, basePrice: 650, allInPrice: 650, remainingQuantity: nil,
        isAvailable: true, minAge: nil, buyerTypePrices: []
    )
    return CompraApartado(
        evento: evento, oferta: zona, cantidad: cantidad, holdIds: ["h1"], expiresAt: nil,
        etiquetasLugares: lugares, config: ConfigPago.respaldo
    )
}

final class ConfirmacionResumenTests: XCTestCase {

    func testResumenTrae_evento_zona_recinto_y_folio() {
        let r = ResumenDeConfirmacion.armar(apartado: apartadoDeConfirmacion(), total: 1965.6, totalDeLaOrden: nil, folio: " BT-1234 ")
        XCTAssertEqual(r.evento, "Gira Sol 2026")
        XCTAssertEqual(r.boletos, "2 boletos · Platea")
        XCTAssertEqual(r.donde, "Foro Sol · Ciudad de México")
        XCTAssertEqual(r.folio, "BT-1234")
        XCTAssertEqual(r.total, Formato.precio(1965.6))
        XCTAssertNil(r.lugares, "Una zona sin lugares numerados no inventa lugares")
    }

    func testTotalDeLaOrdenSoloSeUsaSiElServidorNoDioElSuyo() {
        let ambos = ResumenDeConfirmacion.armar(apartado: apartadoDeConfirmacion(), total: 100, totalDeLaOrden: "999.00", folio: nil)
        XCTAssertEqual(ambos.total, Formato.precio(100))
        let soloOrden = ResumenDeConfirmacion.armar(apartado: apartadoDeConfirmacion(), total: nil, totalDeLaOrden: "1,300.50", folio: nil)
        XCTAssertEqual(soloOrden.total, Formato.precio(1300.5))
    }

    func testSinTotalConocidoNoSeInventaUnoNiSeEscribeCero() {
        XCTAssertNil(ResumenDeConfirmacion.armar(apartado: apartadoDeConfirmacion(), total: nil, totalDeLaOrden: nil, folio: nil).total)
        XCTAssertNil(ResumenDeConfirmacion.armar(apartado: apartadoDeConfirmacion(), total: 0, totalDeLaOrden: "", folio: nil).total)
        XCTAssertNil(ResumenDeConfirmacion.armar(apartado: apartadoDeConfirmacion(), total: nil, totalDeLaOrden: "abc", folio: nil).total)
        XCTAssertNil(ResumenDeConfirmacion.totalDeOrden("-5"))
        XCTAssertEqual(ResumenDeConfirmacion.totalDeOrden("450"), 450)
    }

    func testRecintoYCiudadSinRepetirNiDejarHuecos() {
        let repetida = apartadoDeConfirmacion(evento: eventoDeConfirmacion(recinto: "Auditorio de Guadalajara", ciudad: "Guadalajara"))
        XCTAssertEqual(ResumenDeConfirmacion.armar(apartado: repetida, total: nil, totalDeLaOrden: nil, folio: nil).donde, "Auditorio de Guadalajara")
        let soloCiudad = apartadoDeConfirmacion(evento: eventoDeConfirmacion(recinto: nil, ciudad: "Puebla"))
        XCTAssertEqual(ResumenDeConfirmacion.armar(apartado: soloCiudad, total: nil, totalDeLaOrden: nil, folio: nil).donde, "Puebla")
        let nada = apartadoDeConfirmacion(evento: eventoDeConfirmacion(recinto: "  ", ciudad: nil))
        XCTAssertNil(ResumenDeConfirmacion.armar(apartado: nada, total: nil, totalDeLaOrden: nil, folio: nil).donde)
    }

    func testFechaPorConfirmarSiElApiNoLaTrae() {
        let sinFecha = apartadoDeConfirmacion(evento: eventoDeConfirmacion(inicio: nil))
        XCTAssertEqual(ResumenDeConfirmacion.armar(apartado: sinFecha, total: nil, totalDeLaOrden: nil, folio: nil).cuando, "Fecha por confirmar")
    }

    func testLugaresSeEnumeranYSeResumenCuandoSonMuchos() {
        let tres = ["Fila A · Asiento 1", "Fila A · Asiento 2", "Fila A · Asiento 3"]
        XCTAssertEqual(ResumenDeConfirmacion.resumirLugares(tres), "Fila A · Asiento 1, Fila A · Asiento 2, Fila A · Asiento 3")
        let diez = (1...10).map { "F · \($0)" }
        let texto: String? = ResumenDeConfirmacion.resumirLugares(diez)
        XCTAssertEqual(texto, "F · 1, F · 2, F · 3, F · 4, F · 5, F · 6 y 4 más")
        XCTAssertNil(ResumenDeConfirmacion.resumirLugares([]))
        XCTAssertNil(ResumenDeConfirmacion.resumirLugares(["  ", ""]))
        let conLugares = apartadoDeConfirmacion(lugares: tres)
        XCTAssertNotNil(ResumenDeConfirmacion.armar(apartado: conLugares, total: nil, totalDeLaOrden: nil, folio: nil).lugares)
    }
}

final class ArchivoCalendarioTests: XCTestCase {

    private let inicio = Date(timeIntervalSince1970: 1_797_109_200) // 2026-12-12T21:00:00Z
    private let creado = Date(timeIntervalSince1970: 1_790_000_000)

    func testFechasEnUtcConFormatoDeCalendario() {
        XCTAssertEqual(ArchivoCalendario.fechaUtc(inicio), "20261212T210000Z")
    }

    func testContenidoTrae_evento_lugar_hora_fin_y_un_aviso() {
        let ics = ArchivoCalendario.contenido(
            titulo: "Gira Sol 2026", inicio: inicio, lugar: "Foro Sol, Ciudad de México",
            notas: "2 boletos · Platea", identificador: "BT-1", creado: creado
        )
        XCTAssertTrue(ics.hasPrefix("BEGIN:VCALENDAR\r\n"))
        XCTAssertTrue(ics.hasSuffix("END:VCALENDAR\r\n"))
        XCTAssertTrue(ics.contains("SUMMARY:Gira Sol 2026\r\n"))
        XCTAssertTrue(ics.contains("DTSTART:20261212T210000Z\r\n"))
        XCTAssertTrue(ics.contains("DTEND:20261213T000000Z\r\n"), "Sin fin del API dura tres horas")
        XCTAssertTrue(ics.contains("LOCATION:Foro Sol\\, Ciudad de México\r\n"), "La coma se escapa")
        XCTAssertTrue(ics.contains("UID:BT-1@blackticket\r\n"))
        XCTAssertTrue(ics.contains("TRIGGER:-PT1H"))
        XCTAssertFalse(ics.contains("\n\n"), "Sin renglones vacíos")
    }

    func testSinLugarNiNotasNoSeEscribenEsosCampos() {
        let ics = ArchivoCalendario.contenido(titulo: "X", inicio: inicio, lugar: "  ", notas: nil, identificador: "a", creado: creado)
        XCTAssertFalse(ics.contains("LOCATION"))
        XCTAssertFalse(ics.contains("DESCRIPTION:2"))
    }

    func testEscapadoDeTextoPeligroso() {
        XCTAssertEqual(ArchivoCalendario.escapar("a;b,c\\d\ne"), "a\\;b\\,c\\\\d\\ne")
    }

    func testRenglonesLargosSePliegan_a_75_octetos_sin_partir_acentos() {
        let largo = "SUMMARY:" + String(repeating: "ñandú ", count: 40)
        let plegado = ArchivoCalendario.plegar(largo)
        let renglones = plegado.components(separatedBy: "\r\n")
        XCTAssertGreaterThan(renglones.count, 1)
        for (i, r) in renglones.enumerated() {
            XCTAssertLessThanOrEqual(r.utf8.count, 75, "renglón \(i)")
            if i > 0 { XCTAssertTrue(r.hasPrefix(" ")) }
        }
        // Al desplegar (quitar \r\n + espacio) vuelve el original.
        XCTAssertEqual(plegado.replacingOccurrences(of: "\r\n ", with: ""), largo)
    }

    func testNombreDeArchivoSeguroYCorto() {
        XCTAssertEqual(ArchivoCalendario.nombreDeArchivo("Gira Sol 2026"), "Gira Sol 2026.ics")
        XCTAssertEqual(ArchivoCalendario.nombreDeArchivo("AC/DC: «Power Up»?"), "AC DC «Power Up».ics")
        XCTAssertEqual(ArchivoCalendario.nombreDeArchivo("///"), "Evento.ics")
        XCTAssertLessThanOrEqual(ArchivoCalendario.nombreDeArchivo(String(repeating: "a", count: 300)).count, 64)
    }
}
