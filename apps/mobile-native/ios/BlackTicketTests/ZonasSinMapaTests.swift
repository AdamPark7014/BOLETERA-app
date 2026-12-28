import XCTest
@testable import BlackTicket

// El recinto sin mapa: las zonas como plano esquemático (orden, color, sangría y qué zona se elige al tocar un nivel).

private func ofertaSinMapa(_ id: String, _ nombre: String, _ precio: Double, agotada: Bool = false) -> Oferta {
    Oferta(
        id: id, name: nombre, zone: nil, basePrice: precio, allInPrice: precio, remainingQuantity: agotada ? 0 : 20,
        isAvailable: !agotada, minAge: nil, buyerTypePrices: []
    )
}

final class ZonasSinMapaTests: XCTestCase {

    private func niveles() -> [CompradorNivel] {
        CompradorLogica.agruparZonas([
            ofertaSinMapa("o1", "General", 400),
            ofertaSinMapa("o2", "VIP", 1800),
            ofertaSinMapa("o3", "Platea", 900),
            ofertaSinMapa("o4", "Palcos", 2500, agotada: true),
        ])
    }

    func testElPlanoVaDelMasCaroAlMasBaratoYLosAgotadosAlFinal() {
        let orden = ZonasSinMapaView.ordenarParaElPlano(niveles()).map { $0.nombre }
        XCTAssertEqual(orden, ["VIP", "Platea", "General", "Palcos"])
    }

    func testLosLadosDeUnaZonaSeJuntanSoloSiCuestanLoMismo() {
        let iguales: [Oferta] = [
            ofertaSinMapa("1", "Luneta Central", 900), ofertaSinMapa("2", "Luneta Derecha", 900),
            ofertaSinMapa("3", "Luneta Izquierda", 900), ofertaSinMapa("4", "Balcón", 500),
        ]
        let juntas = CompradorLogica.agruparZonas(iguales)
        XCTAssertEqual(juntas.map { $0.nombre }, ["Balcón", "Luneta"])
        XCTAssertEqual(juntas[1].zonas.map { $0.detalle }, ["Central", "Derecha", "Izquierda"])
        XCTAssertEqual(CompradorLogica.agruparZonas(iguales, juntandoLados: false).count, 4, "Sin plano no se elige un lado por la persona")

        let otroPrecio = CompradorLogica.agruparZonas([ofertaSinMapa("1", "Luneta Central", 1200), ofertaSinMapa("2", "Luneta Derecha", 900)])
        XCTAssertEqual(otroPrecio.map { $0.nombre }, ["Luneta Derecha", "Luneta Central"])

        let conSecciones = CompradorLogica.agruparZonas([ofertaSinMapa("1", "Grada Norte · 101", 900), ofertaSinMapa("2", "Grada Sur · 201", 900)])
        XCTAssertEqual(conSecciones.map { $0.nombre }, ["Grada Norte", "Grada Sur"], "Con secciones, cada lado conserva sus números")
    }

    func testAlTocarUnNivelSeEligeLaZonaMasBarataQueQueda() {
        let n = CompradorLogica.agruparZonas([
            ofertaSinMapa("a", "Platea 101", 1200),
            ofertaSinMapa("b", "Platea 102", 900),
            ofertaSinMapa("c", "Platea 103", 700, agotada: true),
        ])
        XCTAssertEqual(n.count, 1)
        XCTAssertEqual(ZonasSinMapaView.zonaParaElegir(n[0])?.oferta.id, "b", "La agotada no se elige aunque sea la más barata")
        let agotado = CompradorLogica.agruparZonas([ofertaSinMapa("x", "Palcos", 100, agotada: true)])
        XCTAssertNil(ZonasSinMapaView.zonaParaElegir(agotado[0]))
    }

    func testElPasoDeLaRampaSigueElPrecio_masClaroMientrasMasCaro() {
        XCTAssertEqual(ZonasSinMapaView.pasoDeLaRampa(posicion: 0, de: 5, pasos: 5), 4, "El de arriba, el más caro, el más claro")
        XCTAssertEqual(ZonasSinMapaView.pasoDeLaRampa(posicion: 4, de: 5, pasos: 5), 0, "El de abajo, el más barato, el más oscuro")
        XCTAssertEqual(ZonasSinMapaView.pasoDeLaRampa(posicion: 2, de: 5, pasos: 5), 2)
        XCTAssertEqual(ZonasSinMapaView.pasoDeLaRampa(posicion: 0, de: 1, pasos: 5), 4, "Un solo nivel: el color más claro")
        XCTAssertEqual(ZonasSinMapaView.pasoDeLaRampa(posicion: 0, de: 3, pasos: 1), 0)
        // Nunca se sale de la rampa, con cualquier cantidad de niveles o una posición fuera de rango.
        for total in 1...9 {
            for i in -1...total {
                let paso = ZonasSinMapaView.pasoDeLaRampa(posicion: i, de: total, pasos: 5)
                XCTAssertTrue((0...4).contains(paso), "posicion \(i) de \(total)")
            }
        }
        // De arriba abajo el paso nunca sube.
        var anterior = Int.max
        for i in 0..<7 {
            let paso = ZonasSinMapaView.pasoDeLaRampa(posicion: i, de: 7, pasos: 5)
            XCTAssertLessThanOrEqual(paso, anterior)
            anterior = paso
        }
    }

    func testLaSangriaSeEnsanchaHaciaElFondoYTieneTope() {
        XCTAssertEqual(ZonasSinMapaView.sangria(posicion: 0, de: 1), 0)
        XCTAssertEqual(ZonasSinMapaView.sangria(posicion: 2, de: 3), 0, "El último nivel ocupa todo el ancho")
        XCTAssertEqual(ZonasSinMapaView.sangria(posicion: 0, de: 3), 20)
        XCTAssertEqual(ZonasSinMapaView.sangria(posicion: 0, de: 12), 40, "Tope de cuatro escalones")
        XCTAssertGreaterThan(ZonasSinMapaView.sangria(posicion: 0, de: 4), ZonasSinMapaView.sangria(posicion: 1, de: 4))
    }
}
