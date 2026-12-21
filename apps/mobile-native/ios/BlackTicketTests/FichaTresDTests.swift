import XCTest
@testable import BlackTicket

/// La ficha con el recinto en 3D y «Desde tu asiento»: lo que dicen con palabras y números (maquetas 02 y 04).
final class FichaTresDTests: XCTestCase {

    private func oferta(_ id: String, precio: Double, disponible: Bool = true, quedan: Int? = nil) -> Oferta {
        Oferta(
            id: id, name: id, zone: nil, basePrice: precio, allInPrice: precio, remainingQuantity: quedan,
            isAvailable: disponible, minAge: nil, buyerTypePrices: [], desglose: nil, maxPerOrder: nil, minPerOrder: nil
        )
    }

    func testElConteoDiceZonasYAsientosConComas() {
        XCTAssertEqual(FichaTresD.conteo(zonas: 74, asientos: 17_599), "74 zonas · 17,599 asientos")
        XCTAssertEqual(FichaTresD.conteo(zonas: 1, asientos: 1), "1 zona · 1 asiento")
        XCTAssertEqual(FichaTresD.conteo(zonas: 6, asientos: 0), "6 zonas", "Sin asientos conocidos no se inventa la cifra")
        XCTAssertNil(FichaTresD.conteo(zonas: 0, asientos: 500), "Sin zonas no hay nada que contar")
    }

    func testElRangoDePreciosSaltaLasZonasAgotadas() {
        let ofertas: [Oferta] = [
            oferta("a", precio: 3_490), oferta("b", precio: 870.48), oferta("c", precio: 100, disponible: false),
            oferta("d", precio: 50, quedan: 0)
        ]
        let rango = FichaTresD.rangoDePrecios(ofertas)
        XCTAssertEqual(rango?.desde ?? 0, 870.48, accuracy: 0.001)
        XCTAssertEqual(rango?.hasta ?? 0, 3_490, accuracy: 0.001)
        XCTAssertNil(FichaTresD.rangoDePrecios([oferta("x", precio: 10, disponible: false)]))
        XCTAssertNil(FichaTresD.rangoDePrecios([]))
    }

    func testLosBotonesDelVecinoDicenElNumeroOSuDireccion() {
        XCTAssertEqual(FichaTresD.etiquetaDeVecino(numero: "27", paso: -1), "Asiento 27")
        XCTAssertEqual(FichaTresD.etiquetaDeVecino(numero: " 29 ", paso: 1), "Asiento 29")
        XCTAssertEqual(FichaTresD.etiquetaDeVecino(numero: nil, paso: -1), "Asiento anterior")
        XCTAssertEqual(FichaTresD.etiquetaDeVecino(numero: "", paso: 1), "Asiento siguiente")
    }

    func testElTituloDeUnAsientoJuntaZonaFilaYNumero() {
        XCTAssertEqual(FichaTresD.tituloDeAsiento(zona: "Platea", palco: 0, fila: "C", numero: "28"), "Platea · Fila C · Asiento 28")
        XCTAssertEqual(FichaTresD.tituloDeAsiento(zona: "Palcos", palco: 3, fila: "A", numero: "2"), "Palcos · Palco 3 · Fila A · Asiento 2")
        XCTAssertEqual(FichaTresD.tituloDeAsiento(zona: "", palco: 0, fila: "C", numero: "28"), "Fila C · Asiento 28")
        XCTAssertEqual(FichaTresD.tituloDeAsiento(zona: "Platea", palco: 0, fila: "", numero: ""), "Platea")
    }

    func testCuantosQuedanSoloSeDiceSiSeSabe() {
        XCTAssertEqual(FichaTresD.disponibles(67), "67 disponibles")
        XCTAssertEqual(FichaTresD.disponibles(1), "1 disponible")
        XCTAssertEqual(FichaTresD.disponibles(1_250), "1,250 disponibles")
        XCTAssertNil(FichaTresD.disponibles(nil))
        XCTAssertNil(FichaTresD.disponibles(0))
    }

    func testLaBarraDeAbajoOfreceElegirLugaresOOtraZona() {
        XCTAssertEqual(FichaTresD.botonDeElegir(zonaAgotada: nil), "Elegir lugares")
        XCTAssertEqual(FichaTresD.botonDeElegir(zonaAgotada: "  "), "Elegir lugares")
        XCTAssertEqual(FichaTresD.botonDeElegir(zonaAgotada: "Platea"), "Elegir otra")

        let normal = FichaTresD.apoyoDeElegir(zonaAgotada: nil, desde: 870.48)
        XCTAssertEqual(normal?.arriba, "desde")
        XCTAssertEqual(normal?.abajo, "$870.48")
        let agotada = FichaTresD.apoyoDeElegir(zonaAgotada: "Platea", desde: 870.48)
        XCTAssertEqual(agotada?.arriba, "Platea sin lugares")
        XCTAssertNil(agotada?.abajo)
        XCTAssertNil(FichaTresD.apoyoDeElegir(zonaAgotada: nil, desde: nil))
        XCTAssertNil(FichaTresD.apoyoDeElegir(zonaAgotada: nil, desde: 0))
    }

    func testLaInfoDeUnAsientoArmaSuTitulo() {
        let info = InfoDeAsientoVista(id: "s1", zona: "Oro", fila: "C", numero: "28", palco: 0, precio: 1_841.40, disponibles: 67, elegido: false)
        XCTAssertEqual(info.titulo, "Oro · Fila C · Asiento 28")
    }
}
