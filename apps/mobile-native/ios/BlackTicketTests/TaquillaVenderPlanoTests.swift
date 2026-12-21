import XCTest
@testable import BlackTicket

// Rediseño 09 de Vender (20-12-2026): lista plana de zonas. Lógica pura: qué se enseña bajo el nombre de cada zona, cuándo la lista
// es de renglones y qué lugar de color le toca a cada precio. No dibuja nada ni toca la red.

final class TaquillaVenderPlanoTests: XCTestCase {

    private func oferta(_ id: String, _ nombre: String, _ precio: Double, libres: Int? = 10, disponible: Bool = true) -> TaquillaOferta {
        return TaquillaOferta(id: id, nombre: nombre, precio: precio, libres: libres, disponible: disponible)
    }

    func testBajoElNombreVaElPrecioYLosLugaresQueDiceElServidor() {
        XCTAssertEqual(TaquillaPlano.subtitulo(oferta("a", "Oro", 3490, libres: 12)), TaquillaTextos.precioDeZona(3490) + " · 12 disponibles")
        XCTAssertEqual(TaquillaPlano.subtitulo(oferta("a", "Oro", 3490, libres: 1)), TaquillaTextos.precioDeZona(3490) + " · 1 disponible")
    }

    func testSinCifraDelServidorSoloSeDiceElPrecio() {
        XCTAssertEqual(TaquillaPlano.subtitulo(oferta("a", "Oro", 500, libres: nil)), TaquillaTextos.precioDeZona(500))
        XCTAssertNil(TaquillaPlano.disponibles(libres: nil, agotada: false), "no se inventa cuántos quedan")
    }

    func testUnaZonaAgotadaDiceAgotadoAunqueTengaCifra() {
        XCTAssertEqual(TaquillaPlano.disponibles(libres: 0, agotada: true), "Agotado")
        XCTAssertEqual(TaquillaPlano.subtitulo(oferta("a", "Oro", 500, libres: 0)), TaquillaTextos.precioDeZona(500) + " · Agotado")
        XCTAssertEqual(TaquillaPlano.subtitulo(oferta("a", "Oro", 500, libres: 5, disponible: false)), TaquillaTextos.precioDeZona(500) + " · Agotado")
    }

    func testElPrecioDeListaDiceQueSumaCargosCuandoElServidorLoDice() {
        let o: TaquillaOferta = oferta("a", "General", 500, libres: 36)
        XCTAssertEqual(
            TaquillaPlano.subtitulo(o, conCargos: true),
            TaquillaTextos.precioDeZona(500) + " " + TaquillaTextos.cargosDeZona + " · 36 disponibles"
        )
        XCTAssertFalse(TaquillaPlano.subtitulo(o, conCargos: false).contains(TaquillaTextos.cargosDeZona))
    }

    func testHastaSeisZonasSonRenglonesYMasSeSiguenBuscando() {
        let seis: [TaquillaOferta] = (1...6).map { (n: Int) -> TaquillaOferta in oferta("z\(n)", "Zona \(n)", Double(n) * 100) }
        let siete: [TaquillaOferta] = (1...7).map { (n: Int) -> TaquillaOferta in oferta("z\(n)", "Zona \(n)", Double(n) * 100) }
        XCTAssertTrue(TaquillaPlano.usaRenglones(seis))
        XCTAssertFalse(TaquillaPlano.usaRenglones(siete), "con tantas zonas se busca por sección, no se lista")
        XCTAssertFalse(TaquillaPlano.usaRenglones([]), "sin zonas no hay lista")
    }

    func testLaZonaMasCaraEsLaDeLugarCeroYLasDelMismoPrecioComparten() {
        let zonas: [TaquillaOferta] = [
            oferta("a", "General", 500), oferta("b", "Oro", 3490), oferta("c", "Plata", 1800), oferta("d", "Palco", 3490),
        ]
        XCTAssertEqual(TaquillaPlano.rango(de: zonas[1], entre: zonas), 0)
        XCTAssertEqual(TaquillaPlano.rango(de: zonas[3], entre: zonas), 0, "mismo precio, mismo color")
        XCTAssertEqual(TaquillaPlano.rango(de: zonas[2], entre: zonas), 1)
        XCTAssertEqual(TaquillaPlano.rango(de: zonas[0], entre: zonas), 2)
    }

    func testLaCantidadSeLeeEnVozAltaEnSingularYPlural() {
        XCTAssertEqual(TaquillaPlano.cantidadHablada(1), "1 boleto")
        XCTAssertEqual(TaquillaPlano.cantidadHablada(2), "2 boletos")
    }
}
