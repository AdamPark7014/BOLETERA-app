import XCTest

@testable import BlackTicket

// Pruebas de la ronda 3 del capataz (13-12-2026) en el perfil comprador: barra de compra de una línea, admisión general
// sin fila ni asiento, puerta y tipo de boleto solo si dicen algo, agotados al final, rejilla de categorías y
// disposición de la ficha. Todo es lógica pura: no hay red ni pantallas.

private func ofertaR4(id: String = "of_1", disponible: Bool = true, quedan: Int? = nil) -> Oferta {
    Oferta(
        id: id, name: "Platea", zone: nil, basePrice: 650, allInPrice: 650, remainingQuantity: quedan,
        isAvailable: disponible, minAge: nil, buyerTypePrices: []
    )
}

private func eventoR4(_ id: String, agotado: Bool = false) -> EventoCatalogo {
    EventoCatalogo(
        id: id, slug: "slug-" + id, title: "Evento " + id, startsAt: "2026-12-12T21:00:00.000Z",
        venueName: "Foro Sol", city: "Ciudad de México", image: nil, minPriceAllIn: 650, currency: "MXN",
        offers: [ofertaR4(id: "of_" + id, disponible: !agotado)], venueAddress: nil, ageSummary: nil,
        eventMinAge: nil, supportWhatsapp: nil, boxOfficeHours: nil, artists: [], buyerTypes: [], category: "MUSIC",
        genre: nil, salesStartAt: nil, allowResale: true
    )
}

private func boletoR4(section: String? = nil, row: String? = nil, seat: String? = nil, tipo: String? = nil, gate: String? = nil)
    throws -> WalletTicket
{
    func campo(_ clave: String, _ valor: String?) -> String {
        guard let valor else { return "" }
        return ",\"\(clave)\":\"\(valor)\""
    }
    let json = "{\"id\":\"t1\",\"code\":\"BLT-0001\",\"status\":\"SOLD\""
        + campo("section", section) + campo("row", row) + campo("seatNumber", seat)
        + campo("ticketType", tipo) + campo("gate", gate)
        + ",\"signingKey\":\"" + String(repeating: "ab", count: 32) + "\"}"
    return try JSONDecoder().decode(WalletTicket.self, from: Data(json.utf8))
}

// MARK: Barra de compra

final class CompradorBarraDeCompraTests: XCTestCase {

    func testApoyoDeCompraDiceCantidadYZona() {
        XCTAssertEqual(CompradorLogica.apoyoDeCompra(cantidad: 1, zona: "General", asientos: nil), "1 boleto · General")
        XCTAssertEqual(CompradorLogica.apoyoDeCompra(cantidad: 3, zona: "Platea 1", asientos: ""), "3 boletos · Platea 1")
    }

    func testApoyoDeCompraPoneLosAsientosPrimero() {
        XCTAssertEqual(
            CompradorLogica.apoyoDeCompra(cantidad: 2, zona: "Platea 1", asientos: "Fila A: 1–2"),
            "Fila A: 1–2 · 2 boletos · Platea 1"
        )
    }

    func testApoyoDeCompraSinZonaQuedaSoloLaCantidad() {
        XCTAssertEqual(CompradorLogica.apoyoDeCompra(cantidad: 1, zona: "  ", asientos: nil), "1 boleto")
    }

    func testEtiquetaDelTotalLeeTotalApoyoYLaAccion() {
        let texto = CompradorLogica.etiquetaDelTotal(total: 650, apoyo: "1 boleto · General")
        XCTAssertTrue(texto.hasPrefix("Total "))
        XCTAssertTrue(texto.contains("1 boleto · General"))
        XCTAssertTrue(texto.hasSuffix("Ver desglose"))
    }
}

// MARK: Admisión general

final class CompradorAdmisionGeneralTests: XCTestCase {

    func testLaFilaGeneralNoEsUnaFilaDeVerdad() {
        XCTAssertTrue(CompradorBoletosLogica.esFilaDeAdmisionGeneral("GENERAL"))
        XCTAssertTrue(CompradorBoletosLogica.esFilaDeAdmisionGeneral(" general "))
        XCTAssertFalse(CompradorBoletosLogica.esFilaDeAdmisionGeneral("B"))
        XCTAssertFalse(CompradorBoletosLogica.esFilaDeAdmisionGeneral(nil))
    }

    func testAdmisionGeneralNoTraeCeldasDeFilaNiAsiento() {
        // El API manda fila «GENERAL» y un asiento corrido: no se enseñan como «Fila GENERAL · Asiento 1».
        XCTAssertTrue(CompradorBoletosLogica.celdas(zona: "General", fila: "GENERAL", asiento: "1").isEmpty)
        XCTAssertTrue(CompradorBoletosLogica.celdas(zona: nil, fila: "General", asiento: "27").isEmpty)
    }

    func testUnaFilaRealSigueTeniendoSusTresCeldas() {
        let celdas = CompradorBoletosLogica.celdas(zona: "Platea", fila: "B", asiento: "12")
        XCTAssertEqual(celdas.map { $0.etiqueta }, ["Zona", "Fila", "Asiento"])
    }

    func testLaUbicacionDeAdmisionGeneralDiceSoloAdmisionGeneral() throws {
        let general = try boletoR4(section: "General", row: "GENERAL", seat: "1")
        XCTAssertEqual(general.ubicacion, "Admisión general")
        XCTAssertFalse(general.ubicacion.contains("Fila"))
        XCTAssertFalse(general.ubicacion.contains("Asiento"))
    }

    func testUnaZonaConNombreSeConservaEnAdmisionGeneral() throws {
        let pista = try boletoR4(section: "Pista", row: "GENERAL", seat: "9")
        XCTAssertEqual(pista.ubicacion, "Pista · Admisión general")
    }

    func testLaUbicacionDeUnLugarNumeradoNoCambia() throws {
        let platea = try boletoR4(section: "Platea", row: "B", seat: "12")
        XCTAssertEqual(platea.ubicacion, "Platea · Fila B · Asiento 12")
    }

    func testZonaConNombreIgnoraGeneralYVacios() {
        XCTAssertNil(CompradorBoletosLogica.zonaConNombre("General"))
        XCTAssertNil(CompradorBoletosLogica.zonaConNombre("admisión general"))
        XCTAssertNil(CompradorBoletosLogica.zonaConNombre("  "))
        XCTAssertNil(CompradorBoletosLogica.zonaConNombre(nil))
        XCTAssertEqual(CompradorBoletosLogica.zonaConNombre(" Pista VIP "), "Pista VIP")
    }
}

// MARK: Puerta y tipo de boleto

final class CompradorPuertaYTipoTests: XCTestCase {

    func testSinPuertaNoSeInventaUnaFila() {
        XCTAssertEqual(CompradorBoletosLogica.puerta("Puerta 3"), "Puerta 3")
        XCTAssertNil(CompradorBoletosLogica.puerta(nil))
        XCTAssertNil(CompradorBoletosLogica.puerta(""))
        XCTAssertNil(CompradorBoletosLogica.puerta("   "))
    }

    func testElTipoDeBoletoSoloSeEnsenaSiDiceAlgoNuevo() {
        // «General» repetiría lo que ya dice «Admisión general».
        XCTAssertNil(CompradorBoletosLogica.tipoVisible(tipo: "General", zona: "General", fila: "GENERAL"))
        XCTAssertNil(CompradorBoletosLogica.tipoVisible(tipo: "Admisión general", zona: nil, fila: nil))
        XCTAssertNil(CompradorBoletosLogica.tipoVisible(tipo: nil, zona: "Platea", fila: "B"))
        // Igual a la zona: ya se dijo.
        XCTAssertNil(CompradorBoletosLogica.tipoVisible(tipo: "Platea", zona: "platea", fila: "B"))
        // Algo distinto sí se enseña.
        XCTAssertEqual(CompradorBoletosLogica.tipoVisible(tipo: "Preventa", zona: "Platea", fila: "B"), "Preventa")
    }
}

// MARK: Agotados al final

final class CompradorAgotadosAlFinalTests: XCTestCase {

    func testLosAgotadosVanAlFinalSinCambiarElOrdenDeCadaGrupo() {
        let lista = [
            eventoR4("a", agotado: true), eventoR4("b"), eventoR4("c", agotado: true), eventoR4("d"), eventoR4("e"),
        ]
        let ordenada = CompradorLogica.agotadosAlFinal(lista)
        XCTAssertEqual(ordenada.map { $0.id }, ["b", "d", "e", "a", "c"])
    }

    func testSinAgotadosNoCambiaNada() {
        let lista = [eventoR4("a"), eventoR4("b")]
        XCTAssertEqual(CompradorLogica.agotadosAlFinal(lista).map { $0.id }, ["a", "b"])
    }

    func testListaVaciaQuedaVacia() {
        XCTAssertTrue(CompradorLogica.agotadosAlFinal([]).isEmpty)
    }
}

// MARK: Barra de pestañas e insignia

final class CompradorBarraPestanasTests: XCTestCase {

    func testSoloBoletosLlevaInsignia() {
        XCTAssertEqual(CompradorBarraRegla.insignia(de: .boletos, proximos: 3), 3)
        XCTAssertEqual(CompradorBarraRegla.insignia(de: .inicio, proximos: 3), 0)
        XCTAssertEqual(CompradorBarraRegla.insignia(de: .buscar, proximos: 3), 0)
        XCTAssertEqual(CompradorBarraRegla.insignia(de: .perfil, proximos: 3), 0)
    }

    func testLaInsigniaNuncaEsNegativa() {
        XCTAssertEqual(CompradorBarraRegla.insignia(de: .boletos, proximos: -2), 0)
    }

    func testTextoDeInsigniaTopaEn99() {
        XCTAssertEqual(CompradorBarraRegla.textoInsignia(7), "7")
        XCTAssertEqual(CompradorBarraRegla.textoInsignia(99), "99")
        XCTAssertEqual(CompradorBarraRegla.textoInsignia(100), "99+")
    }

    func testLasCuatroPestanasTienenTituloEIcono() {
        XCTAssertEqual(CompradorPestana.allCases.count, 4)
        for pestana in CompradorPestana.allCases {
            XCTAssertFalse(pestana.titulo.isEmpty)
            XCTAssertFalse(pestana.icono.isEmpty)
        }
    }
}

// MARK: Medidas: categorías y ficha

final class CompradorMedidasRonda4Tests: XCTestCase {

    func testColumnasDeCategoriasCrecenConElAncho() {
        XCTAssertEqual(CompradorMedidas.columnasDeCategorias(panel: 390), 2)
        XCTAssertEqual(CompradorMedidas.columnasDeCategorias(panel: 599), 2)
        XCTAssertEqual(CompradorMedidas.columnasDeCategorias(panel: 600), 3)
        XCTAssertEqual(CompradorMedidas.columnasDeCategorias(panel: 820), 3)
        XCTAssertEqual(CompradorMedidas.columnasDeCategorias(panel: 900), 4)
        XCTAssertEqual(CompradorMedidas.columnasDeCategorias(panel: 1180), 4)
    }

    func testLaFichaSinMapaVaEnDosColumnasSoloEnHorizontalAncho() {
        // Teléfono vertical e iPad vertical: una columna.
        XCTAssertFalse(CompradorMedidas.fichaEnDosColumnas(ancho: 390, alto: 844))
        XCTAssertFalse(CompradorMedidas.fichaEnDosColumnas(ancho: 820, alto: 1180))
        // Teléfono acostado (844 × 390) y iPad horizontal (1180 × 820): dos columnas.
        XCTAssertTrue(CompradorMedidas.fichaEnDosColumnas(ancho: 844, alto: 390))
        XCTAssertTrue(CompradorMedidas.fichaEnDosColumnas(ancho: 1180, alto: 820))
        // Un teléfono chico acostado (menos de 560 pt de ancho) no se reparte.
        XCTAssertFalse(CompradorMedidas.fichaEnDosColumnas(ancho: 480, alto: 320))
    }

    func testElCartelEnColumnaTieneTopes() {
        XCTAssertEqual(CompradorMedidas.altoCartelEnColumna(alto: 300), 150)
        XCTAssertEqual(CompradorMedidas.altoCartelEnColumna(alto: 390), 156, accuracy: 0.001)
        XCTAssertEqual(CompradorMedidas.altoCartelEnColumna(alto: 1000), 260)
    }
}
