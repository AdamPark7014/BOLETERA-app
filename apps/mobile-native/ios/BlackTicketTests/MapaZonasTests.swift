import XCTest
@testable import BlackTicket

/// Zonas del mapa: unión con la oferta, colores por precio, texto del lector de pantalla y «¿qué toqué?».
/// Gemelo de `MapaZonasTest.kt` de Android.
final class MapaZonasTests: XCTestCase {

    private let ofertas: [Oferta] = [
        MapaDePrueba.oferta("platea-1", "Platea 1", precio: 1800, quedan: 12),
        MapaDePrueba.oferta("palco-1", "Palco 1", precio: 3200, quedan: 0),
        MapaDePrueba.oferta("pista", "Pista general", precio: 450, quedan: 300),
    ]
    private let mapa: MapaRecinto = MapaDePrueba.mapa()

    private var zonas: MapaZonas { ZonasMapa.construir(mapa, ofertas: ofertas) }

    private func zona(_ slug: String, en z: MapaZonas? = nil) throws -> ZonaMapa {
        let todas: MapaZonas = z ?? zonas
        return try XCTUnwrap(todas.zonas.first { (x: ZonaMapa) -> Bool in x.seccion.slug == slug })
    }

    // MARK: Unión con las ofertas y colores

    func testCadaSeccionSeUneConLaOfertaDeSuSlug() throws {
        let z = zonas
        XCTAssertEqual(try zona("platea-1", en: z).ofertaId, "of-platea-1")
        XCTAssertEqual(try zona("pista", en: z).ofertaId, "of-pista")
        XCTAssertEqual(z.deOferta("of-pista")?.seccion.slug, "pista")
        XCTAssertNil(z.deOferta("no-existe"))
        XCTAssertNil(z.deOferta(nil))
    }

    func testLaZonaAgotadaNoSeEligeYLaQueTieneLugaresSi() throws {
        let z = zonas
        XCTAssertTrue(try zona("palco-1", en: z).agotada)
        XCTAssertFalse(try zona("palco-1", en: z).elegible)
        XCTAssertTrue(try zona("platea-1", en: z).elegible)
        XCTAssertTrue(z.hayAgotadas)
    }

    func testUnaSeccionSinOfertaSeDibujaPeroNoSeVende() throws {
        let sinPista = ZonasMapa.construir(mapa, ofertas: ofertas.filter { (o: Oferta) -> Bool in o.zone != "pista" })
        let pista = try zona("pista", en: sinPista)
        XCTAssertTrue(pista.sinVenta)
        XCTAssertFalse(pista.elegible)
        XCTAssertEqual(pista.tramo, -1)
        XCTAssertEqual(pista.nombre, "Pista general")
    }

    func testLosColoresVanDelMasBaratoAlMasCaroYLasAgotadasNoCuentan() throws {
        // Solo cuentan las que se venden: pista 450 y platea 1,800 (el palco agotado no pinta su precio).
        let z = zonas
        XCTAssertEqual(z.tramos.count, 2)
        XCTAssertEqual(try zona("pista", en: z).tramo, 0)
        XCTAssertEqual(try zona("platea-1", en: z).tramo, 1)
        XCTAssertEqual(try zona("palco-1", en: z).tramo, -1)
        XCTAssertNotEqual(z.tramos[0].color, z.tramos[1].color)
    }

    func testHastaSeisTramosDePrecioRepartidosParejo() {
        XCTAssertTrue(ZonasMapa.tramosDePrecio([]).isEmpty)
        XCTAssertEqual(ZonasMapa.tramosDePrecio([450, 450]).count, 1)
        let tres = ZonasMapa.tramosDePrecio([300, 500, 900])
        XCTAssertEqual(tres.count, 3)
        XCTAssertEqual(tres.first?.color, PaletaMapa.niveles.first)
        XCTAssertEqual(tres.last?.color, PaletaMapa.niveles.last)
        let precios: [Double] = (1...10).map { (i: Int) -> Double in Double(i) * 100 }
        let diez = ZonasMapa.tramosDePrecio(precios)
        XCTAssertEqual(diez.count, 6)
        XCTAssertEqual(Set(diez.map { (t: TramoPrecio) -> UInt32 in t.color }).count, 6)
        // Ordenados y sin huecos: cada precio cae en algún tramo y el tramo crece con el precio.
        var anterior = -1
        for p in precios {
            let t = ZonasMapa.tramoDe(diez, precio: p)
            XCTAssertGreaterThanOrEqual(t, anterior)
            anterior = t
        }
        XCTAssertEqual(ZonasMapa.tramoDe(diez, precio: 100), 0)
        XCTAssertEqual(ZonasMapa.tramoDe(diez, precio: 1000), 5)
    }

    func testLaPaletaDelMapaSonLosSeisColoresDeAndroid() {
        XCTAssertEqual(PaletaMapa.niveles, [0x6C8EBF, 0x45B3A6, 0x93C56A, 0xE8B84D, 0xF08A5D, 0xE67AA3])
    }

    func testElTextoDeCadaZonaSeLeeConContrasteDe45A1SobreSuRelleno() {
        for color in PaletaMapa.niveles {
            let relleno = ZonasMapa.mezclar(color, fraccion: 0.86, fondo: PaletaMapa.fondo)
            let c = ZonasMapa.contraste(ZonasMapa.tintaSobre(relleno), relleno)
            XCTAssertGreaterThanOrEqual(c, 4.5, "relleno \(String(relleno, radix: 16)) contraste \(c)")
        }
        XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(ZonasMapa.tintaSobre(PaletaMapa.agotada), PaletaMapa.agotada), 4.5)
        XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(ZonasMapa.tintaSobre(PaletaMapa.sinVenta), PaletaMapa.sinVenta), 4.5)
    }

    func testElContornoDeCadaColorSeSeparaDelFondoAlMenos3A1() {
        for color in PaletaMapa.niveles {
            let borde = ZonasMapa.aclarar(color, fraccion: 0.28)
            XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(borde, PaletaMapa.fondo), 3.0)
        }
        // La zona elegida se distingue de todas: su contorno dorado claro es el color más claro del mapa.
        XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(PaletaMapa.elegida, PaletaMapa.fondo), 12.0)
    }

    // MARK: Lector de pantalla

    func testElLectorDePantallaDiceZonaPrecioYCuantosQuedan() throws {
        let vip = ZonasMapa.construir(mapa, ofertas: [MapaDePrueba.oferta("platea-1", "VIP", precio: 1800, quedan: 12)])
        let z = try zona("platea-1", en: vip)
        XCTAssertEqual(ZonasMapa.textoAccesibleZona(z), "Zona VIP, 1,800 pesos, 12 disponibles")
        XCTAssertEqual(ZonasMapa.textoAccesibleZona(z, elegida: true), "Zona VIP, 1,800 pesos, 12 disponibles, elegida")
    }

    func testElTextoAccesibleCubreAgotadaSinVentaYUnSoloLugar() throws {
        XCTAssertEqual(ZonasMapa.textoAccesibleZona(try zona("palco-1")), "Zona Palco 1, agotada")
        let sin = ZonasMapa.construir(mapa, ofertas: [])
        XCTAssertEqual(ZonasMapa.textoAccesibleZona(try zona("pista", en: sin)), "Zona Pista general, sin boletos a la venta")
        let uno = ZonasMapa.construir(mapa, ofertas: [MapaDePrueba.oferta("pista", "Zona Pista", precio: 982.8, quedan: 1)])
        XCTAssertEqual(ZonasMapa.textoAccesibleZona(try zona("pista", en: uno)), "Zona Pista, 982.80 pesos, 1 disponible")
    }

    func testLaPastillaResumePrecioYLugaresEnUnaLinea() throws {
        let platea = try zona("platea-1")
        XCTAssertTrue(ZonasMapa.resumenDePastilla(platea).contains("12 disponibles"))
        XCTAssertTrue(ZonasMapa.resumenDePastilla(platea).contains("1,800"))
        XCTAssertEqual(ZonasMapa.resumenDePastilla(try zona("palco-1")), "Agotada")
        let sin = ZonasMapa.construir(mapa, ofertas: [])
        XCTAssertEqual(ZonasMapa.resumenDePastilla(sin.zonas[0]), "Sin boletos a la venta")
    }

    func testLosPesosSeDicenComoSeHablan() {
        XCTAssertEqual(ZonasMapa.pesosHablados(1800), "1,800 pesos")
        XCTAssertEqual(ZonasMapa.pesosHablados(982.8), "982.80 pesos")
        XCTAssertEqual(ZonasMapa.pesosHablados(450), "450 pesos")
        XCTAssertEqual(ZonasMapa.pesosHablados(1234567), "1,234,567 pesos")
    }

    // MARK: ¿Qué tocó el dedo?

    private let densidad: Double = 2
    private let marco: Double = 1000
    private var camara: Camara { CamaraMapa.encuadre(mapa.limites, ancho: marco, alto: marco) }
    private var radio: Double { ReglasCamara.toqueMin / 2 * densidad }

    private func pantallaX(_ x: Double) -> Double { CamaraMapa.mundoAPantallaX(camara, x, ancho: marco) }
    private func pantallaY(_ y: Double) -> Double { CamaraMapa.mundoAPantallaY(camara, y, alto: marco) }

    func testTocarDentroDeUnaZonaLaElige() throws {
        let z = zonas
        let s = try zona("platea-1", en: z).seccion
        let i = ZonasMapa.zonaEnPunto(z.zonas, camara: camara, ancho: marco, alto: marco, px: pantallaX(s.cx), py: pantallaY(s.cy), radioPx: radio)
        XCTAssertEqual(i.map { (k: Int) -> String in z.zonas[k].seccion.slug }, "platea-1")
    }

    func testTocarLaZonaAgotadaLaDevuelvePeroNoEsElegible() throws {
        let z = zonas
        let s = try zona("palco-1", en: z).seccion
        let i = try XCTUnwrap(
            ZonasMapa.zonaEnPunto(z.zonas, camara: camara, ancho: marco, alto: marco, px: pantallaX(s.cx), py: pantallaY(s.cy), radioPx: radio)
        )
        XCTAssertEqual(z.zonas[i].seccion.slug, "palco-1")
        XCTAssertFalse(z.zonas[i].elegible)
    }

    func testTocarElVacioNoEligeNada() {
        XCTAssertNil(ZonasMapa.zonaEnPunto(zonas.zonas, camara: camara, ancho: marco, alto: marco, px: 2, py: 2, radioPx: radio))
    }

    private func zonaFalsa(
        _ slug: String, _ poligono: [Double], _ limites: LimitesMapa, nombre: String
    ) -> ZonaMapa {
        let sec = SeccionMapa(
            id: slug, slug: slug, nombre: nombre, nivelId: nil, orden: 0, poligono: poligono, limites: limites,
            cx: limites.cx, cy: limites.cy, capacidad: nil, asientos: nil
        )
        return ZonaMapa(
            seccion: sec, oferta: MapaDePrueba.oferta(slug, nombre, precio: 100, quedan: 5), nombre: nombre, nombreCorto: nombre,
            tramo: 0, agotada: false, sinVenta: false, visibilidadLimitada: false,
            relleno: 0x224466, borde: 0x88AACC, tinta: 0xFFFFFF, area: abs(areaConSigno(poligono))
        )
    }

    private func zonaChica() -> ZonaMapa {
        zonaFalsa("chica", [0, 0, 4, 0, 4, 4, 0, 4], LimitesMapa(minX: 0, minY: 0, maxX: 4, maxY: 4), nombre: "Chica")
    }

    func testUnaZonaDiminutaRespondeDentroDeUnCirculoDe48() {
        let z = zonaChica()
        let c = Camara(escala: 2, cx: 2, cy: 2) // la zona mide 8 px en pantalla
        let w = 400.0
        // Centro de la zona en pantalla: (200, 200). Dedo a 30 px del borde (dentro de 48 px de radio).
        XCTAssertEqual(ZonasMapa.zonaEnPunto([z], camara: c, ancho: w, alto: w, px: 200 + 4 + 30, py: 200, radioPx: radio), 0)
        // A 70 px del borde ya queda fuera del círculo.
        XCTAssertNil(ZonasMapa.zonaEnPunto([z], camara: c, ancho: w, alto: w, px: 200 + 4 + 70, py: 200, radioPx: radio))
    }

    func testEntreDosZonasGanaLaQueTieneElDedoAdentroYEntreDosAdentroLaMasChica() {
        let chica = zonaChica()
        let grande = zonaFalsa(
            "grande", [-20, -20, 24, -20, 24, 24, -20, 24], LimitesMapa(minX: -20, minY: -20, maxX: 24, maxY: 24), nombre: "Grande"
        )
        let c = Camara(escala: 4, cx: 2, cy: 2)
        // Sobre la chica: gana la chica aunque la grande también la cubre.
        XCTAssertEqual(ZonasMapa.zonaEnPunto([grande, chica], camara: c, ancho: 400, alto: 400, px: 200, py: 200, radioPx: radio), 1)
        // Fuera de la chica pero dentro de la grande: la grande.
        XCTAssertEqual(ZonasMapa.zonaEnPunto([grande, chica], camara: c, ancho: 400, alto: 400, px: 200 + 4 * 8, py: 200, radioPx: radio), 0)
    }

    func testElAsientoMasCercanoAlDedoSeEligeDentroDelRadio() throws {
        let z = zonas
        let plateaIndice = try XCTUnwrap(z.zonas.firstIndex { (x: ZonaMapa) -> Bool in x.seccion.slug == "platea-1" })
        let c = Camara(escala: 2, cx: 144, cy: 338)
        let w = 600.0
        let a = try XCTUnwrap(z.zonas[plateaIndice].seccion.asientos)
        let radioAsiento = ZonasMapa.radioDeToqueAsiento(pasoPx: 22 * c.escala, densidad: densidad)
        // Justo encima del asiento A-1 (100, 300).
        let px = CamaraMapa.mundoAPantallaX(c, a.xs[0], ancho: w)
        let py = CamaraMapa.mundoAPantallaY(c, a.ys[0], alto: w)
        let t = try XCTUnwrap(
            ZonasMapa.asientoEnPunto(z.zonas, camara: c, ancho: w, alto: w, px: px + 3, py: py - 2, radioPx: radioAsiento)
        )
        XCTAssertEqual(t.asiento, 0)
        XCTAssertEqual(t.zona, plateaIndice)
        // Lejos de todo asiento: nada.
        XCTAssertNil(ZonasMapa.asientoEnPunto(z.zonas, camara: c, ancho: w, alto: w, px: px - 200, py: py - 200, radioPx: radioAsiento))
    }

    func testElRadioDeToqueDeUnAsientoSeAdaptaALaSeparacion() {
        // Asientos lejos: 24 pt. Juntos: 60 % de la separación, nunca menos de 10 pt.
        XCTAssertEqual(ZonasMapa.radioDeToqueAsiento(pasoPx: 200, densidad: densidad), 24 * densidad, accuracy: 0.001)
        XCTAssertEqual(ZonasMapa.radioDeToqueAsiento(pasoPx: 30, densidad: 1), 0.6 * 30, accuracy: 0.001)
        XCTAssertEqual(ZonasMapa.radioDeToqueAsiento(pasoPx: 5, densidad: densidad), 10 * densidad, accuracy: 0.001)
    }

    func testPuntoEnPoligonoYDistanciaAlContorno() {
        let cuadro: [Double] = [0, 0, 10, 0, 10, 10, 0, 10]
        XCTAssertTrue(ZonasMapa.puntoEnPoligono(5, 5, cuadro))
        XCTAssertFalse(ZonasMapa.puntoEnPoligono(15, 5, cuadro))
        XCTAssertEqual(ZonasMapa.distanciaAPoligono(5, 5, cuadro), 0, accuracy: 0.0001)
        XCTAssertEqual(ZonasMapa.distanciaAPoligono(15, 5, cuadro), 5, accuracy: 0.0001)
    }

    func testSiDosOfertasComparten1ZonaGanaLaUltima() throws {
        // Dos ofertas con la misma zona: gana la última, como `associateBy` de Android.
        let doble = ZonasMapa.construir(mapa, ofertas: [
            MapaDePrueba.oferta("pista", "Pista vieja", precio: 450, quedan: 10),
            Oferta(
                id: "of-pista-2", name: "Pista nueva", zone: "pista", basePrice: 500, allInPrice: 600,
                remainingQuantity: 4, isAvailable: true, minAge: nil, buyerTypePrices: []
            ),
        ])
        XCTAssertEqual(try zona("pista", en: doble).ofertaId, "of-pista-2")
    }
}
