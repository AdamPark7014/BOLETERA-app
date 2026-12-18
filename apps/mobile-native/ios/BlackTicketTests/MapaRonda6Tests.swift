import XCTest
@testable import BlackTicket

// Pruebas de la ronda 5 del capataz (18-12-2026) para el mapa del recinto. Lógica pura: no dibujan nada.

// MARK: MAPA-R4-01 · «Elegir asientos» en todas las variantes · MAPA-R4-02 · zona agotada coherente

final class MapaTarjetaReglasTests: XCTestCase {

    private func accion(
        elegible: Bool = true, agotada: Bool = false, oferta: Bool = true, asientos: Bool = true, deAsiento: Bool = false
    ) -> AccionDeTarjetaDeZona {
        MapaTarjetaReglas.accion(
            elegible: elegible, agotada: agotada, tieneOferta: oferta, tieneAsientos: asientos, esDeAsiento: deAsiento
        )
    }

    /// La zona con asientos numerados siempre trae «Elegir asientos»; ya no depende de que el mapa esté lejos.
    func testUnaZonaConAsientosSiempreOfreceElegirAsientos() {
        XCTAssertEqual(accion(), .elegirAsientos)
    }

    func testUnaZonaGeneralSinAsientosNoOfreceBotonYDiceAdmisionGeneral() {
        XCTAssertEqual(accion(asientos: false), .ninguna)
        XCTAssertEqual(
            MapaTarjetaReglas.nota(elegible: true, agotada: false, tieneOferta: true, tieneAsientos: false, visibilidadLimitada: false),
            MapaTarjetaReglas.notaAdmisionGeneral
        )
    }

    func testUnaZonaAgotadaOfreceLaListaDeEsperaYNoComprar() {
        XCTAssertEqual(accion(elegible: false, agotada: true), .avisarmeSiSeLibera)
        XCTAssertEqual(
            MapaTarjetaReglas.nota(elegible: false, agotada: true, tieneOferta: true, tieneAsientos: true, visibilidadLimitada: false),
            MapaTarjetaReglas.notaAgotada
        )
    }

    func testLaTarjetaDeUnAsientoNoPideElegirAsientos() {
        XCTAssertEqual(accion(deAsiento: true), .ninguna)
    }

    func testUnaZonaSinOfertaNoOfreceNada() {
        XCTAssertEqual(accion(elegible: false, oferta: false), .ninguna)
    }

    func testLaVisibilidadLimitadaSigueAvisandose() {
        XCTAssertEqual(
            MapaTarjetaReglas.nota(elegible: true, agotada: false, tieneOferta: true, tieneAsientos: true, visibilidadLimitada: true),
            "Visibilidad limitada"
        )
    }

    func testUnaZonaConAsientosYSinAclaracionNoLlevaNota() {
        XCTAssertNil(
            MapaTarjetaReglas.nota(elegible: true, agotada: false, tieneOferta: true, tieneAsientos: true, visibilidadLimitada: false)
        )
    }
}

@MainActor
final class MapaZonaAgotadaModeloTests: XCTestCase {

    private func zonas() -> MapaZonas {
        let ofertas: [Oferta] = [
            MapaDePrueba.oferta("platea-1", "Platea 1", precio: 1800, quedan: 12),
            MapaDePrueba.oferta("palco-1", "Palco 1", precio: 3200, quedan: 0),
            MapaDePrueba.oferta("pista", "Pista general", precio: 450, quedan: 300),
        ]
        return ZonasMapa.construir(MapaDePrueba.mapa(), ofertas: ofertas)
    }

    private func zona(_ slug: String, _ z: MapaZonas) throws -> ZonaMapa {
        try XCTUnwrap(z.zonas.first { (c: ZonaMapa) -> Bool in c.seccion.slug == slug })
    }

    private func asiento(_ n: Int) -> AsientoElegido {
        AsientoElegido(
            id: "p1-A-\(n)", ofertaId: "of-platea-1", zona: "Platea 1", fila: "A", numero: String(n),
            palco: 0, x: 100 + Double(n - 1) * 22, y: 300
        )
    }

    /// La captura: se eligió VIP, se tocó Balcón (agotada) y la lista y la barra seguían con VIP y «Comprar» activo.
    func testTocarUnaZonaAgotadaSueltaLaZonaYLosAsientosElegidos() throws {
        let z = zonas()
        let modelo = EventoModelo(slug: "evento-prueba")
        modelo.elegirAsientos([asiento(1), asiento(2)], zona: try zona("platea-1", z))
        XCTAssertEqual(modelo.ofertaId, "of-platea-1")
        XCTAssertEqual(modelo.asientosElegidos.count, 2)

        modelo.soltarPorAgotada(try zona("palco-1", z))
        XCTAssertNil(modelo.ofertaId, "la lista y la barra de compra no se quedan con otra zona")
        XCTAssertTrue(modelo.asientosElegidos.isEmpty)
        XCTAssertNil(modelo.ofertaId, "sin zona la barra de compra vuelve a «Elige una zona»")
    }

    func testUnaZonaConLugaresNoSeSueltaPorElCaminoDeLasAgotadas() throws {
        let z = zonas()
        let modelo = EventoModelo(slug: "evento-prueba")
        modelo.elegirDelMapa(try zona("pista", z))
        XCTAssertEqual(modelo.ofertaId, "of-pista")
        modelo.soltarPorAgotada(try zona("platea-1", z))
        XCTAssertEqual(modelo.ofertaId, "of-pista", "solo una zona agotada suelta la elección")
    }

    func testUnaSeccionSinOfertaNoSueltaNada() throws {
        let z = zonas()
        let modelo = EventoModelo(slug: "evento-prueba")
        modelo.elegirDelMapa(try zona("pista", z))
        let sinForma = ZonaMapa(
            seccion: try zona("pista", z).seccion, oferta: nil, nombre: "x", nombreCorto: "x", tramo: -1,
            agotada: true, sinVenta: true, visibilidadLimitada: false, relleno: 0, borde: 0, tinta: 0, area: 1
        )
        modelo.soltarPorAgotada(sinForma)
        XCTAssertEqual(modelo.ofertaId, "of-pista")
    }
}

// MARK: MAPA-R4-06 · la barra de compra no parte «Fila C: 7 · Fila D: 7» con el punto colgado

final class MapaBarraDeCompraLugaresTests: XCTestCase {

    private func asiento(_ n: Int, fila: String = "A", palco: Int = 0) -> AsientoElegido {
        AsientoElegido(
            id: "p1-\(fila)-\(n)", ofertaId: "of-platea-1", zona: "Platea 1", fila: fila, numero: String(n),
            palco: palco, x: 100, y: 300
        )
    }

    func testCadaFilaVaEnSuPropiaPieza() {
        let lista: [AsientoElegido] = [asiento(7, fila: "C"), asiento(7, fila: "D")]
        XCTAssertEqual(SeleccionAsientos.grupos(lista), ["Fila C: 7", "Fila D: 7"])
    }

    func testElResumenSigueSiendoLaUnionDeLasPiezas() {
        let lista: [AsientoElegido] = [asiento(1), asiento(2), asiento(3), asiento(5), asiento(7, fila: "B")]
        XCTAssertEqual(SeleccionAsientos.grupos(lista).joined(separator: " · "), SeleccionAsientos.resumen(lista))
        XCTAssertEqual(SeleccionAsientos.grupos(lista), ["Fila A: 1–3, 5", "Fila B: 7"])
        XCTAssertTrue(SeleccionAsientos.grupos([]).isEmpty)
    }

    func testNingunaPiezaEmpiezaConPuntoMedio() {
        let lista: [AsientoElegido] = [asiento(1, fila: "C"), asiento(2, fila: "D"), asiento(3, palco: 2)]
        for pieza in SeleccionAsientos.grupos(lista) {
            XCTAssertFalse(pieza.hasPrefix("·"), pieza)
            XCTAssertFalse(pieza.contains("·"), "una pieza es una sola fila: \(pieza)")
        }
    }

    func testElApoyoSinLugaresNoTraeLasFilas() {
        XCTAssertEqual(CompradorLogica.apoyoSinLugares(cantidad: 2, zona: "Platea"), "2 boletos · Platea")
        XCTAssertEqual(CompradorLogica.apoyoSinLugares(cantidad: 1, zona: " "), "1 boleto")
    }
}
