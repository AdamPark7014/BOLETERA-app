import XCTest
@testable import BlackTicket

// Mapa y ficha con mapa de la ronda 4 del capataz (iOS). Gemelas de `MapaRonda3Test.kt` y `CapatazRonda3Test.kt` de
// Android (commit 042b995): ninguna zona de antemano, mapa en la primera pantalla, rótulos que caben dentro de su zona,
// nombres de negocio y «N disponibles» en cada fila. Solo funciones puras: nada de pantalla.

private func ofertaDeFicha(
    _ id: String, _ nombre: String, zona: String, precio: Double, quedan: Int?, tope: Int? = nil
) -> Oferta {
    Oferta(
        id: id, name: nombre, zone: zona, basePrice: precio * 0.8, allInPrice: precio, remainingQuantity: quedan,
        isAvailable: true, minAge: nil, buyerTypePrices: [], desglose: nil, maxPerOrder: tope, minPerOrder: nil
    )
}

/// Un evento con una zona agotada (VIP), una general y una con tope de dos boletos por compra (Pareja).
private func fichaConZonas() -> EventoCatalogo {
    EventoCatalogo(
        id: "e1", slug: "noche-indie-cdmx", title: "Noche Indie CDMX", startsAt: "2027-02-20T03:00:00.000Z",
        venueName: "Foro Central", city: "Puebla", image: nil, minPriceAllIn: 650, currency: "MXN",
        offers: [
            ofertaDeFicha("o-vip", "VIP", zona: "V", precio: 1100, quedan: 0),
            ofertaDeFicha("o-gen", "General", zona: "G", precio: 650, quedan: nil),
            ofertaDeFicha("o-par", "Pareja", zona: "P", precio: 800, quedan: nil, tope: 2),
        ],
        venueAddress: nil, ageSummary: nil, eventMinAge: nil, supportWhatsapp: nil, boxOfficeHours: nil, artists: [],
        buyerTypes: [], category: "MUSIC", genre: nil, salesStartAt: nil, allowResale: true
    )
}

// MARK: Sin zona de antemano (MAPA-R3-03 y B-02)

final class SinZonaDeAntemanoTests: XCTestCase {

    func testSinAvisoNingunaZonaViveElegidaYConUnBoleto() {
        let ficha: EventoCatalogo = fichaConZonas()
        let eleccion = EsperaComprador.seleccionAlEntrar(evento: ficha, ofertaSugerida: nil, cantidadSugerida: nil)
        XCTAssertNil(eleccion.oferta, "Antes arrancaba en la primera disponible y se podía pagar sin ver el recinto")
        XCTAssertEqual(eleccion.cantidad, 1)
    }

    func testLaListaDeEsperaSiLlegaConSuZonaYSusBoletos() {
        let ficha: EventoCatalogo = fichaConZonas()
        let eleccion = EsperaComprador.seleccionAlEntrar(evento: ficha, ofertaSugerida: "o-gen", cantidadSugerida: 3)
        XCTAssertEqual(eleccion.oferta?.id, "o-gen")
        XCTAssertEqual(eleccion.cantidad, 3)
        let pareja = EsperaComprador.seleccionAlEntrar(evento: ficha, ofertaSugerida: "o-par", cantidadSugerida: 5)
        XCTAssertEqual(pareja.oferta?.id, "o-par")
        XCTAssertEqual(pareja.cantidad, 2, "La zona solo deja 2 por compra")
    }

    func testSiLaZonaDelAvisoSeAgotoQuedaSinZona() {
        let ficha: EventoCatalogo = fichaConZonas()
        let eleccion = EsperaComprador.seleccionAlEntrar(evento: ficha, ofertaSugerida: "o-vip", cantidadSugerida: 4)
        XCTAssertNil(eleccion.oferta)
        XCTAssertEqual(eleccion.cantidad, 1)
    }

    func testLaEleccionDeSiempreNoCambio() {
        // `seleccionInicial` (con zona por omisión) sigue igual para quien la use; la ficha ya no la usa.
        let ficha: EventoCatalogo = fichaConZonas()
        let antigua = EsperaComprador.seleccionInicial(evento: ficha, ofertaSugerida: nil, cantidadSugerida: nil)
        XCTAssertEqual(antigua.oferta?.id, "o-gen")
    }
}

// MARK: El mapa entra en la primera pantalla (MAPA-R3-03)

final class MedidasFichaConMapaTests: XCTestCase {

    func testElMapaOcupaAlMenos45PorCientoDeLaPantallaEnCualquierTelefonoVertical() {
        // iPhone SE (667), 13 mini (812), 16 Pro (874), 16 Pro Max (956), con y sin la barra del sistema.
        for alto in stride(from: 560.0, through: 950.0, by: 10.0) {
            let a: CGFloat = CompradorMedidas.altoMapaEnFicha(alto: CGFloat(alto))
            XCTAssertGreaterThanOrEqual(a / CGFloat(alto), 0.45, "alto de pantalla \(alto)")
            XCTAssertLessThanOrEqual(a, 520)
            XCTAssertGreaterThanOrEqual(a, 300)
        }
    }

    func testTopesDelAltoDelMapa() {
        XCTAssertEqual(CompradorMedidas.altoMapaEnFicha(alto: 400), 300)
        XCTAssertEqual(CompradorMedidas.altoMapaEnFicha(alto: 2000), 520)
        XCTAssertEqual(CompradorMedidas.altoMapaEnFicha(alto: 700), 385, accuracy: 0.001)
    }

    func testElCartelCompactoEsMuchoMasBajoQueElDeSiempre() {
        XCTAssertEqual(CompradorMedidas.altoCartelCompacto, 120)
        XCTAssertLessThan(CompradorMedidas.altoCartelCompacto, 250 / 2 + 1)
    }
}

// MARK: Una línea de cuándo y dónde

final class LineaCuandoYDondeTests: XCTestCase {

    func testFechaYRecintoVanEnUnaLineaSinSeparadorColgado() throws {
        let linea = try XCTUnwrap(
            CompradorLogica.lineaCuandoYDonde(inicio: "2026-12-20T02:30:00.000Z", recinto: "Foro Central")
        )
        XCTAssertTrue(linea.hasSuffix("Foro Central"), linea)
        XCTAssertFalse(linea.hasPrefix("·") || linea.hasPrefix(" ·"), linea)
        XCTAssertFalse(linea.hasSuffix("·") || linea.hasSuffix("· "), linea)
        XCTAssertFalse(linea.contains("\n"))
    }

    func testSinFechaSoloElRecintoYSinRecintoSoloLaFecha() throws {
        XCTAssertEqual(CompradorLogica.lineaCuandoYDonde(inicio: nil, recinto: "Foro Central"), "Foro Central")
        let soloFecha = try XCTUnwrap(CompradorLogica.lineaCuandoYDonde(inicio: "2026-12-20T02:30:00.000Z", recinto: nil))
        XCTAssertFalse(soloFecha.hasSuffix("·") || soloFecha.hasSuffix("· "), soloFecha)
        XCTAssertFalse(soloFecha.isEmpty)
    }

    func testSinNingunDatoNoHayLinea() {
        XCTAssertNil(CompradorLogica.lineaCuandoYDonde(inicio: nil, recinto: nil))
        XCTAssertNil(CompradorLogica.lineaCuandoYDonde(inicio: "", recinto: "  ", ciudad: " "))
    }

    func testSinRecintoSeUsaLaCiudadYElNombreLargoSeAcorta() {
        XCTAssertEqual(CompradorLogica.lineaCuandoYDonde(inicio: nil, recinto: nil, ciudad: "Puebla"), "Puebla")
        XCTAssertEqual(
            CompradorLogica.lineaCuandoYDonde(inicio: nil, recinto: "Arena Ciudad de México"), "Arena CDMX"
        )
    }
}

// MARK: Un rótulo solo se pone si cabe dentro de su zona (MAPA-R3-04)

final class RotulosDentroDeLaZonaTests: XCTestCase {

    private func variante(_ ancho: Double, alto: Double = 20, texto: String = "x") -> VarianteLetrero {
        VarianteLetrero(lineas: [texto], ancho: ancho, alto: alto)
    }

    func testUnRotuloQueCruzaLaFronteraDeLaFiguraNoCabe() {
        // Cuadrado de 0 a 100.
        let dentro: (Double, Double) -> Bool = { (x: Double, y: Double) -> Bool in
            x >= 0 && x <= 100 && y >= 0 && y <= 100
        }
        XCTAssertTrue(rectanguloDentro(cx: 50, cy: 50, ancho: 60, alto: 20, dentro: dentro))
        XCTAssertFalse(rectanguloDentro(cx: 50, cy: 50, ancho: 120, alto: 20, dentro: dentro))
        XCTAssertFalse(rectanguloDentro(cx: 95, cy: 50, ancho: 30, alto: 10, dentro: dentro))
    }

    func testEnUnaFiguraConHuecoSePruebanLasEsquinasYLosPuntosMedios() {
        // «Herradura»: un cuadrado de 0 a 100 con un hueco entre 40 y 60 en el centro.
        let herradura: (Double, Double) -> Bool = { (x: Double, y: Double) -> Bool in
            guard x >= 0, x <= 100, y >= 0, y <= 100 else { return false }
            return !(x > 40 && x < 60 && y > 40 && y < 60)
        }
        // El centro cae en el hueco: no cabe aunque las cuatro esquinas estén adentro.
        XCTAssertFalse(rectanguloDentro(cx: 50, cy: 50, ancho: 80, alto: 80, dentro: herradura))
        XCTAssertTrue(rectanguloDentro(cx: 20, cy: 20, ancho: 20, alto: 10, dentro: herradura))
    }

    func testElColocadorRespetaLaFiguraDeLaZona() {
        // La zona es el cuadrado de 80 a 120 en x y de 90 a 110 en y.
        let dentro: (Double, Double, Double, Double) -> Bool = { (cx: Double, cy: Double, ancho: Double, alto: Double) -> Bool in
            rectanguloDentro(cx: cx, cy: cy, ancho: ancho, alto: alto) { (x: Double, y: Double) -> Bool in
                x >= 80 && x <= 120 && y >= 90 && y <= 110
            }
        }
        let c = CandidatoLetrero(
            clave: "z", x: 100, y: 100, prioridad: 1, cajaAncho: 200, cajaAlto: 200,
            variantes: [variante(80, texto: "Platea Preferente 108"), variante(30, texto: "108")], cabe: dentro
        )
        let r = colocarLetreros([c], marcoAncho: 400, marcoAlto: 400, tolerancia: 1.0)
        XCTAssertEqual(r.count, 1)
        XCTAssertEqual(r.first?.variante, 1, "El nombre largo cruzaría la frontera de la zona: va el corto")
    }

    func testSiNingunaFormaCabeEnLaFiguraLaZonaSeQuedaSinRotulo() {
        let nada: (Double, Double, Double, Double) -> Bool = { (_: Double, _: Double, _: Double, _: Double) -> Bool in false }
        let c = CandidatoLetrero(
            clave: "z", x: 100, y: 100, prioridad: 1, cajaAncho: 200, cajaAlto: 200, variantes: [variante(30)], cabe: nada
        )
        XCTAssertTrue(colocarLetreros([c], marcoAncho: 400, marcoAlto: 400).isEmpty)
    }

    func testConToleranciaUnoElRotuloSoloEntraSiCabeCompleto() {
        let v = variante(80, texto: "Platea 103")
        let c = CandidatoLetrero(clave: "a", x: 100, y: 100, prioridad: 1, cajaAncho: 75, cajaAlto: 40, variantes: [v])
        XCTAssertTrue(colocarLetreros([c], marcoAncho: 300, marcoAlto: 300, tolerancia: 1.0).isEmpty)
        XCTAssertEqual(colocarLetreros([c], marcoAncho: 300, marcoAlto: 300, tolerancia: 1.1).count, 1)
    }
}

// MARK: Nombres de negocio y «N disponibles» (MAPA-R3 y Android M-07)

final class NombresYDisponiblesTests: XCTestCase {

    func testLaHojaUsaElNombreDeNegocioYNoLaClaveDeLaZona() throws {
        let mapa = MapaDePrueba.mapa()
        let zonas = ZonasMapa.construir(
            mapa, ofertas: [MapaDePrueba.oferta("platea-1", "Nivel 300 · 301 · Visibilidad limitada", precio: 982.8, quedan: 20)]
        )
        let z = try XCTUnwrap(zonas.zonas.first { (x: ZonaMapa) -> Bool in x.seccion.slug == "platea-1" })
        XCTAssertEqual(ZonasMapa.nombreDeNegocio(z), "Nivel 300 · Sección 301")
        XCTAssertTrue(ZonasMapa.resumenDePastilla(z).contains("20 disponibles"))
    }

    func testUnaZonaSinDetalleSeLlamaPorSuNivel() throws {
        let mapa = MapaDePrueba.mapa()
        let zonas = ZonasMapa.construir(mapa, ofertas: [MapaDePrueba.oferta("pista", "Pista General", precio: 450, quedan: 300)])
        let z = try XCTUnwrap(zonas.zonas.first { (x: ZonaMapa) -> Bool in x.seccion.slug == "pista" })
        XCTAssertEqual(ZonasMapa.nombreDeNegocio(z), "Pista General")
    }

    func testUnaSeccionSinOfertaConservaSuNombre() throws {
        let mapa = MapaDePrueba.mapa()
        let zonas = ZonasMapa.construir(mapa, ofertas: [])
        let z = try XCTUnwrap(zonas.zonas.first { (x: ZonaMapa) -> Bool in x.seccion.slug == "pista" })
        XCTAssertEqual(ZonasMapa.nombreDeNegocio(z), z.nombre)
    }

    func testCadaFilaDiceCuantosQuedan() {
        func de(_ quedan: Int?, disponible: Bool = true) -> Oferta {
            MapaDePrueba.oferta("z", "Zona", precio: 100, quedan: quedan, disponible: disponible)
        }
        XCTAssertEqual(ZonasMapa.disponiblesDeOferta(de(96)), "96 disponibles")
        XCTAssertEqual(ZonasMapa.disponiblesDeOferta(de(1)), "1 disponible")
        XCTAssertEqual(ZonasMapa.disponiblesDeOferta(de(1200)), "1,200 disponibles")
        XCTAssertNil(ZonasMapa.disponiblesDeOferta(de(nil)))
        XCTAssertNil(ZonasMapa.disponiblesDeOferta(de(0, disponible: false)))
    }

    func testLosMilesLlevanComaTambienEnElTextoDeLaPastilla() {
        XCTAssertEqual(ZonasMapa.textoDisponibles(1200), "1,200 disponibles")
        XCTAssertEqual(ZonasMapa.textoDisponibles(12), "12 disponibles")
        XCTAssertEqual(ZonasMapa.textoDisponibles(1), "1 disponible")
    }

    func testLasSeccionesNumeradasSeLlamanSeccionYNoZona() {
        let z = CompradorLogica.interpretarZona(
            MapaDePrueba.oferta("n300-301", "Nivel 300 · 301", precio: 982.8, quedan: 20)
        )
        XCTAssertEqual(z.rotulo, "Sección 301")
    }

    // MARK: Letreros de zona

    func testConElRecintoCompletoLosLetrerosSeQuedanAunqueLosPuntosYaSeanGrandes() {
        // Teléfono vertical: los asientos miden 14.5 pt con el recinto completo y los nombres de zona se ven (en bloques:
        // los asientos NO se dibujan con el recinto completo, ronda 6 MAPA-R4-03).
        XCTAssertTrue(LetrerosMapa.visibles(conAsientos: true, pasoPx: 14.5, escala: 1.0, escalaEncuadre: 1.0))
        XCTAssertTrue(LetrerosMapa.visibles(conAsientos: true, pasoPx: 20, escala: 1.0, escalaEncuadre: 1.0))
        XCTAssertTrue(LetrerosMapa.visibles(conAsientos: true, pasoPx: 30, escala: 1.0, escalaEncuadre: 1.0))
    }

    func testAlAcercarLosLetrerosDejanElLugarALosAsientos() {
        // Ronda 6: ya no se quedan hasta 1.6 veces el encuadre encima de los puntos; se quitan antes de que aparezcan
        // los asientos (1.5 veces con paso 20 ya no hay letrero de una zona con asientos).
        XCTAssertFalse(LetrerosMapa.visibles(conAsientos: true, pasoPx: 20, escala: 1.5, escalaEncuadre: 1.0))
        XCTAssertFalse(LetrerosMapa.visibles(conAsientos: true, pasoPx: 30, escala: 1.6, escalaEncuadre: 1.0))
        XCTAssertFalse(LetrerosMapa.visibles(conAsientos: true, pasoPx: 40, escala: 3.0, escalaEncuadre: 1.0))
    }

    func testSinAsientosOConAsientosChicosLosLetrerosSiempreSeVen() {
        XCTAssertTrue(LetrerosMapa.visibles(conAsientos: false, pasoPx: 99, escala: 9, escalaEncuadre: 1))
        XCTAssertTrue(LetrerosMapa.visibles(conAsientos: true, pasoPx: 8, escala: 9, escalaEncuadre: 1))
    }
}
