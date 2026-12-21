import XCTest
@testable import BlackTicket

/// La cámara del mapa: encuadre de 70 a 90 %, centrado, zoom con límites y un punto fijo bajo el dedo.
/// Gemelo de `CamaraTest.kt` de Android (mismos números, en puntos).
final class MapaCamaraTests: XCTestCase {

    private let densidad: Double = 2.75
    private let recintos: [LimitesMapa] = [
        LimitesMapa(minX: 0, minY: 0, maxX: 1000, maxY: 500),       // ancho, como un estadio visto de frente
        LimitesMapa(minX: 0, minY: 0, maxX: 400, maxY: 900),        // alto y angosto
        LimitesMapa(minX: -300, minY: -100, maxX: 700, maxY: 900),  // cuadrado, con origen negativo
    ]
    /// Teléfono vertical, teléfono horizontal, tableta vertical y tableta horizontal.
    private let marcos: [(Double, Double)] = [(990, 1155), (2320, 860), (2200, 1900), (3300, 2000)]

    func testElRecintoOcupaEntre70Y90PorCientoDelMarcoEnTodosLosTamanos() {
        for r in recintos {
            for (w, h) in marcos {
                let c = CamaraMapa.encuadre(r, ancho: w, alto: h)
                let o = CamaraMapa.ocupacion(c, limites: r, ancho: w, alto: h)
                XCTAssertTrue(
                    o >= ReglasCamara.ocupacionMin - 1e-9 && o <= ReglasCamara.ocupacionMax + 1e-9,
                    "ocupacion \(o) en \(w) x \(h)"
                )
            }
        }
    }

    func testElRecintoQuedaCentradoEnElMarco() {
        for r in recintos {
            for (w, h) in marcos {
                let c = CamaraMapa.encuadre(r, ancho: w, alto: h)
                XCTAssertEqual(CamaraMapa.mundoAPantallaX(c, r.cx, ancho: w), w / 2, accuracy: 0.01)
                XCTAssertEqual(CamaraMapa.mundoAPantallaY(c, r.cy, alto: h), h / 2, accuracy: 0.01)
                // Cabe entero dentro del marco.
                XCTAssertGreaterThanOrEqual(CamaraMapa.mundoAPantallaX(c, r.minX, ancho: w), 0)
                XCTAssertLessThanOrEqual(CamaraMapa.mundoAPantallaX(c, r.maxX, ancho: w), w)
                XCTAssertGreaterThanOrEqual(CamaraMapa.mundoAPantallaY(c, r.minY, alto: h), 0)
                XCTAssertLessThanOrEqual(CamaraMapa.mundoAPantallaY(c, r.maxY, alto: h), h)
            }
        }
    }

    func testMundoYPantallaSeIdaYVuelvenSinPerderElPunto() {
        let c = Camara(escala: 3.2, cx: 120, cy: -40)
        let px = CamaraMapa.mundoAPantallaX(c, 77, ancho: 800)
        let py = CamaraMapa.mundoAPantallaY(c, -12, alto: 600)
        XCTAssertEqual(CamaraMapa.pantallaAMundoX(c, px, ancho: 800), 77, accuracy: 0.001)
        XCTAssertEqual(CamaraMapa.pantallaAMundoY(c, py, alto: 600), -12, accuracy: 0.001)
    }

    func testElZoomDejaFijoElPuntoQueEstaBajoElDedo() {
        let (w, h) = marcos[0]
        let enc = CamaraMapa.encuadre(recintos[0], ancho: w, alto: h)
        let minimo = CamaraMapa.escalaMinima(enc)
        let maximo = CamaraMapa.escalaMaxima(enc, pasoAsiento: 22, densidad: densidad, conAsientos: true)
        let fx = 300.0
        let fy = 700.0
        let antesX = CamaraMapa.pantallaAMundoX(enc, fx, ancho: w)
        let antesY = CamaraMapa.pantallaAMundoY(enc, fy, alto: h)
        let z = CamaraMapa.zoomAlrededor(enc, factor: 2.5, fx: fx, fy: fy, ancho: w, alto: h, escalaMin: minimo, escalaMax: maximo)
        XCTAssertGreaterThan(z.escala, enc.escala)
        XCTAssertEqual(CamaraMapa.pantallaAMundoX(z, fx, ancho: w), antesX, accuracy: 0.01)
        XCTAssertEqual(CamaraMapa.pantallaAMundoY(z, fy, alto: h), antesY, accuracy: 0.01)
    }

    func testElZoomRespetaElMinimoYElMaximo() {
        let (w, h) = marcos[0]
        let enc = CamaraMapa.encuadre(recintos[1], ancho: w, alto: h)
        let minimo = CamaraMapa.escalaMinima(enc)
        let maximo = CamaraMapa.escalaMaxima(enc, pasoAsiento: 22, densidad: densidad, conAsientos: true)
        let lejos = CamaraMapa.zoomAlrededor(enc, factor: 0.2, fx: 10, fy: 10, ancho: w, alto: h, escalaMin: minimo, escalaMax: maximo)
        XCTAssertEqual(lejos.escala, minimo, accuracy: 0.0001)
        let cerca = CamaraMapa.zoomAlrededor(enc, factor: 1000, fx: 10, fy: 10, ancho: w, alto: h, escalaMin: minimo, escalaMax: maximo)
        XCTAssertEqual(cerca.escala, maximo, accuracy: 0.0001)
    }

    func testConAsientosElMaximoDeja48EntreAsientosYConZonasOchoVecesElEncuadre() {
        let enc = CamaraMapa.encuadre(recintos[0], ancho: 990, alto: 1155)
        let conAsientos = CamaraMapa.escalaMaxima(enc, pasoAsiento: 22, densidad: densidad, conAsientos: true)
        XCTAssertEqual(22 * conAsientos / densidad, ReglasCamara.asientoTope, accuracy: 0.5)
        // Nunca menos de cuatro veces el encuadre.
        XCTAssertGreaterThanOrEqual(conAsientos, enc.escala * ReglasCamara.acercamientoMin)
        XCTAssertEqual(
            CamaraMapa.escalaMaxima(enc, pasoAsiento: 22, densidad: densidad, conAsientos: false),
            enc.escala * ReglasCamara.acercamientoZonas,
            accuracy: 0.0001
        )
    }

    func testLosAsientosQuedanComodosParaElDedoA22() {
        let e = CamaraMapa.escalaParaAsientos(ReglasCamara.asientoComodo, pasoAsiento: 22, densidad: densidad)
        XCTAssertEqual(22 * e / densidad, 22, accuracy: 0.001)
    }

    func testElRecintoNuncaSePierdeAlArrastrarNiAlAlejar() {
        let r = recintos[0]
        let (w, h) = marcos[0]
        let enc = CamaraMapa.encuadre(r, ancho: w, alto: h)
        let margen = ReglasCamara.margen * densidad
        let minimo = CamaraMapa.escalaMinima(enc)
        let maximo = CamaraMapa.escalaMaxima(enc, pasoAsiento: 22, densidad: densidad, conAsientos: true)
        let locas: [Camara] = [
            Camara(escala: maximo, cx: -5000, cy: -5000), Camara(escala: maximo, cx: 9000, cy: 9000),
            Camara(escala: minimo * 0.1, cx: 400, cy: 4000), Camara(escala: minimo * 2, cx: 2000, cy: 250),
            Camara(escala: maximo * 3, cx: 500, cy: 250),
        ]
        for loca in locas {
            let c = CamaraMapa.limitar(loca, limites: r, ancho: w, alto: h, escalaMin: minimo, escalaMax: maximo, margen: margen)
            XCTAssertTrue(c.escala >= minimo - 0.0001 && c.escala <= maximo + 0.0001, "escala \(c.escala)")
            let v = CamaraMapa.rectVisible(c, ancho: w, alto: h)
            XCTAssertTrue(CamaraMapa.seCruzan(v, r), "el recinto se perdio con \(loca)")
            // Algo del recinto siempre se ve en el marco: al menos el margen en cada eje.
            let px = (min(v.maxX, r.maxX) - max(v.minX, r.minX)) * c.escala
            let py = (min(v.maxY, r.maxY) - max(v.minY, r.minY)) * c.escala
            XCTAssertTrue(px >= margen - 1 || r.ancho * c.escala <= w, "lo visible en x: \(px)")
            XCTAssertTrue(py >= margen - 1 || r.alto * c.escala <= h, "lo visible en y: \(py)")
        }
    }

    func testEnElEncuadreCompletoElRecintoSeCentraSolo() {
        let r = recintos[0]
        let (w, h) = marcos[0]
        let enc = CamaraMapa.encuadre(r, ancho: w, alto: h)
        let c = CamaraMapa.limitar(
            Camara(escala: enc.escala, cx: 50, cy: 10), limites: r, ancho: w, alto: h,
            escalaMin: enc.escala, escalaMax: enc.escala * 4, margen: ReglasCamara.margen * densidad
        )
        XCTAssertEqual(c.cx, r.cx, accuracy: 0.01)
        XCTAssertEqual(c.cy, r.cy, accuracy: 0.01)
    }

    func testArrastrarMueveElContenidoConElDedo() {
        let c = Camara(escala: 2, cx: 100, cy: 100)
        let m = CamaraMapa.moverPantalla(c, dx: 40, dy: -20)
        XCTAssertEqual(m.cx, 80, accuracy: 0.001)
        XCTAssertEqual(m.cy, 110, accuracy: 0.001)
        XCTAssertEqual(m.escala, c.escala)
    }

    func testInterpolarLlegaALosExtremosYSubeElZoomParejo() {
        let a = Camara(escala: 1, cx: 0, cy: 0)
        let b = Camara(escala: 4, cx: 100, cy: 50)
        XCTAssertEqual(CamaraMapa.interpolar(a, b, 0), a)
        let fin = CamaraMapa.interpolar(a, b, 1)
        XCTAssertEqual(fin.escala, 4, accuracy: 0.0001)
        XCTAssertEqual(fin.cx, 100, accuracy: 0.0001)
        let medio = CamaraMapa.interpolar(a, b, 0.5)
        XCTAssertEqual(medio.escala, 2, accuracy: 0.0001) // media geométrica de 1 y 4
        XCTAssertEqual(medio.cx, 50, accuracy: 0.0001)
    }

    func testCentrarUnaZonaLaDejaOcupandoCercaDeDosTercios() {
        let zona = LimitesMapa(minX: 400, minY: 100, maxX: 500, maxY: 160)
        let (w, h) = marcos[0]
        let enc = CamaraMapa.encuadre(recintos[0], ancho: w, alto: h)
        let maximo = CamaraMapa.escalaMaxima(enc, pasoAsiento: 22, densidad: densidad, conAsientos: true)
        let c = CamaraMapa.camaraParaRect(zona, ancho: w, alto: h, fraccion: 0.62, escalaMin: CamaraMapa.escalaMinima(enc), escalaMax: maximo)
        XCTAssertEqual(c.cx, zona.cx, accuracy: 0.001)
        XCTAssertEqual(c.cy, zona.cy, accuracy: 0.001)
        let o = CamaraMapa.ocupacion(c, limites: zona, ancho: w, alto: h)
        XCTAssertTrue(abs(o - 0.62) < 0.02 || c.escala >= maximo - 0.001, "ocupa \(o)")
    }

    func testSoloElEncuadreCompletoCuentaComoVerTodo() {
        let enc = CamaraMapa.encuadre(recintos[0], ancho: 990, alto: 1155)
        XCTAssertTrue(CamaraMapa.estaEnEncuadre(enc, enc))
        XCTAssertFalse(CamaraMapa.estaEnEncuadre(Camara(escala: enc.escala * 1.5, cx: enc.cx, cy: enc.cy), enc))
    }

    func testLaOcupacionPorOmisionEs86PorCiento() {
        XCTAssertEqual(ReglasCamara.ocupacion, 0.86, accuracy: 1e-9)
        XCTAssertEqual(ReglasCamara.asientoVisible, 5)
        XCTAssertEqual(ReglasCamara.asientoTocable, 14)
        XCTAssertEqual(ReglasCamara.toqueMin, 48)
    }

    // MARK: Encuadre del marco de tableta (24 pt de aire)

    func testEnUnMarcoDeTabletaElRecintoDeja24PtDeAire() {
        for r in recintos {
            for (w, h) in [(640.0, 525.0), (990.0, 1155.0), (670.0, 467.0)] {
                let base = CamaraMapa.encuadre(r, ancho: w, alto: h)
                let c = CamaraMapa.encuadreDelMarco(r, ancho: w, alto: h)
                XCTAssertGreaterThanOrEqual(c.escala, base.escala - 1e-9, "nunca menos que el 86 % de siempre")
                let o = CamaraMapa.ocupacion(c, limites: r, ancho: w, alto: h)
                XCTAssertLessThanOrEqual(o, ReglasCamara.ocupacionMax + 1e-9, "sin pasar del 90 % (\(w)x\(h))")
                // El recinto entero cabe con 24 pt por cada lado, salvo que el tope del 90 % pida más aire.
                let ancho = r.ancho * c.escala, alto = r.alto * c.escala
                let aireMenor = min((w - ancho) / 2, (h - alto) / 2)
                XCTAssertGreaterThanOrEqual(aireMenor, min(ReglasCamara.margenDeEncuadre, (1 - ReglasCamara.ocupacionMax) / 2 * min(w, h)) - 1e-6)
                XCTAssertEqual(c.cx, r.cx)
                XCTAssertEqual(c.cy, r.cy)
            }
        }
    }

    func testEnElTelefonoElEncuadreNoCambia() {
        for r in recintos {
            for (w, h) in [(361.0, 300.0), (393.0, 930.0), (393.0, 420.0), (297.0, 357.0)] {
                XCTAssertEqual(
                    CamaraMapa.encuadreDelMarco(r, ancho: w, alto: h), CamaraMapa.encuadre(r, ancho: w, alto: h),
                    "el teléfono (\(w)x\(h)) sigue al 86 %")
            }
        }
    }

}
