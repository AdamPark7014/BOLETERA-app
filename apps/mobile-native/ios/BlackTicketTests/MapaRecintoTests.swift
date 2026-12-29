import XCTest
@testable import BlackTicket

/// El mapa que manda el API se lee completo: zonas, asientos, escenario, niveles y estados.
/// Gemelo de `MapaRecintoTest.kt` de Android, más lo propio de iOS (ficha completa, estados por sección).
final class MapaRecintoTests: XCTestCase {

    private func seccion(_ mapa: MapaRecinto, _ slug: String) throws -> SeccionMapa {
        try XCTUnwrap(mapa.secciones.first { (s: SeccionMapa) -> Bool in s.slug == slug })
    }

    func testLeeLasSeccionesQueSePuedenDibujarYSaltaLaQueNoTrajoNada() {
        let m = MapaDePrueba.mapa()
        XCTAssertEqual(m.secciones.map { (s: SeccionMapa) -> String in s.slug }, ["platea-1", "palco-1", "pista"])
        XCTAssertEqual(m.totalAsientos, 17)
        XCTAssertTrue(m.tieneAsientos)
        XCTAssertEqual(m.pasoAsiento, MapaDePrueba.paso, accuracy: 0.001)
    }

    func testUneElNivelDeCadaSeccionConSuOrden() throws {
        let m = MapaDePrueba.mapa()
        XCTAssertEqual(try seccion(m, "platea-1").orden, 0)
        XCTAssertEqual(try seccion(m, "palco-1").orden, 1)
        XCTAssertEqual(m.niveles.map { (n: NivelMapa) -> String in n.nombre }, ["Nivel 1", "Nivel 2"])
    }

    func testElEscenarioYLaCanchaSeDistinguen() {
        XCTAssertEqual(MapaDePrueba.mapa("stage").escenario?.tipo, .escenario)
        XCTAssertEqual(MapaDePrueba.mapa("field").escenario?.tipo, .cancha)
        XCTAssertEqual(TipoEscenario.de(clase: "field", superficie: "dirt"), .pista)
        XCTAssertEqual(TipoEscenario.de(clase: "field", superficie: ""), .cancha)
        // La tierra solo cuenta en una pista: un escenario sigue siendo escenario.
        XCTAssertEqual(TipoEscenario.de(clase: "stage", superficie: "dirt"), .escenario)
    }

    func testUnaPistaSinAsientosUsaElPoligonoDibujadoYGuardaSuAforo() throws {
        let pista = try seccion(MapaDePrueba.mapa(), "pista")
        XCTAssertFalse(pista.tieneAsientos)
        XCTAssertEqual(pista.capacidad, 500)
        XCTAssertEqual(pista.poligono.count, 8)
        XCTAssertEqual(pista.limites.minX, 100, accuracy: 0.001)
        XCTAssertEqual(pista.limites.maxX, 300, accuracy: 0.001)
    }

    func testElNumeroDelAsientoSaleDeLaEtiquetaYElPalcoDeMetadata() throws {
        let m = MapaDePrueba.mapa()
        let platea = try XCTUnwrap(try seccion(m, "platea-1").asientos)
        XCTAssertEqual(platea.filas[0], "A")
        XCTAssertEqual(platea.numeros[0], "1")
        XCTAssertEqual(platea.numeros[4], "5")
        XCTAssertEqual(platea.descripcion(0), "Fila A · Asiento 1")
        let palco = try XCTUnwrap(try seccion(m, "palco-1").asientos)
        XCTAssertEqual(palco.palcos[0], 1)
        XCTAssertTrue(palco.restringido[0])
        XCTAssertFalse(palco.restringido[1])
        XCTAssertEqual(palco.descripcion(1), "Palco 1 · Fila P · Asiento 2")
    }

    func testLaManchaDeUnaSeccionConAsientosCubreTodosSusAsientosYSobraMedioPaso() throws {
        let s = try seccion(MapaDePrueba.mapa(), "platea-1")
        let a = try XCTUnwrap(s.asientos)
        for i in 0..<a.cantidad {
            XCTAssertTrue(ZonasMapa.puntoEnPoligono(a.xs[i], a.ys[i], s.poligono), "asiento \(i) dentro")
        }
        // Los asientos van de x 100 a 188 y de y 300 a 376: la mancha se pasa unas 15 unidades de cada lado.
        XCTAssertLessThan(s.limites.minX, 100 - 8)
        XCTAssertGreaterThan(s.limites.maxX, 188 + 8)
        XCTAssertLessThan(s.limites.minY, 300 - 8)
        XCTAssertGreaterThan(s.limites.maxY, 376 + 8)
    }

    func testUnaSolaFilaDeAsientosTambienTieneManchaConArea() throws {
        let s = try seccion(MapaDePrueba.mapa(), "palco-1")
        let a = try XCTUnwrap(s.asientos)
        XCTAssertTrue(ZonasMapa.puntoEnPoligono(a.xs[0], a.ys[0], s.poligono))
        XCTAssertTrue(ZonasMapa.puntoEnPoligono(a.xs[1], a.ys[1], s.poligono))
        XCTAssertGreaterThan(s.limites.alto, MapaDePrueba.paso)
    }

    func testLosLimitesDelMapaIncluyenElEscenario() {
        let m = MapaDePrueba.mapa()
        XCTAssertEqual(m.limites.minY, 20, accuracy: 0.001)
        XCTAssertGreaterThan(m.limites.maxY, 376)
        XCTAssertLessThanOrEqual(m.limites.minX, 100)
        XCTAssertGreaterThanOrEqual(m.limites.maxX, 300)
    }

    func testSinMapaOSinNadaQueDibujarDevuelveNilYLaFichaLoDice() {
        XCTAssertNil(parseMapaRecinto(nil))
        XCTAssertNil(parseMapaRecinto([String: Any]()))
        let soloVacias: [String: Any] = ["sections": [MapaDePrueba.seccion("x", "X", nivel: "n1")]]
        XCTAssertNil(parseMapaRecinto(soloVacias))
    }

    func testSinEscenarioElMapaSigueSirviendo() {
        let m = parseMapaRecinto(MapaDePrueba.snapshot(conEscenario: false))
        XCTAssertNotNil(m)
        XCTAssertNil(m?.escenario)
        if let m { XCTAssertNil(ZonasMapa.ubicacionDelEscenario(m)) }
    }

    func testElEscenarioEstaArribaDeLaGrada() throws {
        let m = MapaDePrueba.mapa()
        XCTAssertEqual(ZonasMapa.ubicacionDelEscenario(m), "arriba")
        let g = try XCTUnwrap(direccionDelEscenario(m))
        XCTAssertTrue(g >= 225 && g <= 315, "direccion \(g)")
    }

    func testElLectorDePantallaSabeDondeEstaElEscenarioYQueHayBotones() {
        let t = ZonasMapa.textoDelMapa(MapaDePrueba.mapa())
        XCTAssertTrue(t.contains("El escenario está arriba"), t)
        XCTAssertTrue(t.contains("acercar, alejar y ver todo"), t)
        XCTAssertTrue(ZonasMapa.textoDelMapa(MapaDePrueba.mapa("field")).contains("La cancha está arriba"))
    }

    func testTraduceLosEstadosDeAsientoDelAPI() {
        XCTAssertEqual(estadoDeAsiento("AVAILABLE"), .disponible)
        XCTAssertEqual(estadoDeAsiento("held"), .apartado)
        XCTAssertEqual(estadoDeAsiento("SOLD"), .vendido)
        XCTAssertEqual(estadoDeAsiento("BLOCKED"), .vendido)
        XCTAssertEqual(estadoDeAsiento(nil), .vendido)
    }

    func testLeeUnaPaginaDeEstadosConSuCursor() throws {
        let crudo = """
        {"eventId":"e1","items":[
            {"id":"t1","seatId":"s-1","status":"AVAILABLE"},
            {"id":"t2","seatId":"s-2","status":"HELD"},
            {"id":"t3","seatId":"s-3","status":"SOLD"},
            {"id":"t4","status":"AVAILABLE"}],"limit":5000,"nextCursor":"t4"}
        """
        let p = try parsePaginaAsientos(Data(crudo.utf8))
        XCTAssertEqual(p.estados.count, 3)
        XCTAssertEqual(p.estados["s-1"], .disponible)
        XCTAssertEqual(p.estados["s-2"], .apartado)
        XCTAssertEqual(p.estados["s-3"], .vendido)
        XCTAssertEqual(p.siguiente, "t4")
    }

    func testLaUltimaPaginaNoTraeCursor() throws {
        XCTAssertNil(try parsePaginaAsientos(Data(#"{"items":[],"nextCursor":null}"#.utf8)).siguiente)
        XCTAssertNil(try parsePaginaAsientos(Data(#"{"items":[]}"#.utf8)).siguiente)
    }

    func testUnaRespuestaQueNoEsUnObjetoNoSeAcepta() {
        XCTAssertThrowsError(try parsePaginaAsientos(Data("[1,2]".utf8)))
        XCTAssertThrowsError(try parsePaginaAsientos(Data("no es json".utf8)))
    }

    func testElNumeroDeAsientoSeSacaDeLaEtiquetaConOSinFila() {
        XCTAssertEqual(numeroDeEtiqueta("A-12", fila: "A"), "12")
        XCTAssertEqual(numeroDeEtiqueta("106-A-7", fila: "A"), "7")
        XCTAssertEqual(numeroDeEtiqueta("", fila: "A"), "")
    }

    // MARK: La ficha completa

    func testLeeElMapaDeLaFichaCompletaDelAPI() throws {
        let m = try XCTUnwrap(parseMapaDeFicha(datos: MapaDePrueba.fichaJSON()))
        XCTAssertEqual(m.totalAsientos, 17)
        XCTAssertEqual(m.secciones.count, 3)
    }

    func testElMapaPuedeVenirComoTextoJSONDentroDeLaFicha() throws {
        let m = try XCTUnwrap(parseMapaDeFicha(datos: MapaDePrueba.fichaJSON(comoTexto: true)))
        XCTAssertEqual(m.totalAsientos, 17)
    }

    func testUnaFichaSinMapaNoDaMapa() {
        XCTAssertNil(parseMapaDeFicha(datos: MapaDePrueba.fichaJSON(conMapa: false)))
        XCTAssertNil(parseMapaDeFicha(datos: Data("{}".utf8)))
        XCTAssertNil(parseMapaDeFicha(datos: Data("basura".utf8)))
    }

    func testLaLecturaRapidaDiceSiLaFichaTraeMapaSinAnalizarla() {
        XCTAssertTrue(fichaTraeMapa(datos: MapaDePrueba.fichaJSON()))
        XCTAssertTrue(fichaTraeMapa(datos: MapaDePrueba.fichaJSON(comoTexto: true)))
        XCTAssertFalse(fichaTraeMapa(datos: MapaDePrueba.fichaJSON(conMapa: false)))
        XCTAssertFalse(fichaTraeMapa(datos: Data(#"{"seatMap":{"snapshotData": null}}"#.utf8)))
        XCTAssertFalse(fichaTraeMapa(datos: Data(#"{"title":"x"}"#.utf8)))
    }

    // MARK: Estados de asiento por sección

    func testLosEstadosSeAcomodanPorSeccionYLoQueFaltaSeTomaPorOcupado() throws {
        let m = MapaDePrueba.mapa()
        let estados = EstadosAsientos(mapa: m, porId: [
            "p1-A-1": .disponible, "p1-A-2": .apartado, "p1-A-3": .vendido, "pa-P-1": .disponible,
        ])
        XCTAssertEqual(estados.porSeccion.count, m.secciones.count)
        XCTAssertEqual(estados.porSeccion[0].count, 15)
        XCTAssertEqual(Array(estados.porSeccion[0].prefix(4)), [1, 2, 3, 3])
        XCTAssertEqual(estados.porSeccion[1], [1, 3])
        XCTAssertTrue(estados.porSeccion[2].isEmpty, "la pista no tiene asientos")
        XCTAssertEqual(estados.estado(seccion: 0, indice: 0), .disponible)
        XCTAssertEqual(estados.estado(seccion: 0, indice: 1), .apartado)
        XCTAssertEqual(estados.estado(seccion: 0, indice: 14), .vendido)
        XCTAssertEqual(estados.estado(seccion: 9, indice: 0), .vendido)
        XCTAssertEqual(estados.estado(seccion: 0, indice: 99), .vendido)
    }
}
