import XCTest
@testable import BlackTicket

// Pruebas de la ronda 6 del mapa del comprador (capataz r5, 18-12-2026): precio único, cuándo se ven asientos y letreros,
// estados del asiento con forma y contraste, letras de fila fijas, contorno de zona, barra de una línea y botón apagado.
// Todo es lógica pura: no dibuja nada.

// MARK: MAPA-R4-03 · un solo formato de precio

final class MapaR7PrecioTests: XCTestCase {

    func testElPrecioSiempreLlevaCentavos() {
        XCTAssertEqual(PrecioFicha.texto(558), "$558.00")
        XCTAssertEqual(PrecioFicha.texto(1227.6), "$1,227.60")
        XCTAssertEqual(PrecioFicha.texto(2455), "$2,455.00")
        XCTAssertEqual(PrecioFicha.texto(982.8), "$982.80")
    }

    func testUnRangoUsaElMismoFormatoEnLosDosExtremos() {
        XCTAssertEqual(PrecioFicha.rango(desde: 725.4, hasta: 1227.6), "$725.40 – $1,227.60")
        XCTAssertEqual(PrecioFicha.rango(desde: 558, hasta: 558), "$558.00")
    }

    func testLaPastillaYLaLeyendaDicenElPrecioComoLaLista() throws {
        let mapa = MapaDePrueba.mapa()
        let zonas = ZonasMapa.construir(mapa, ofertas: [
            MapaDePrueba.oferta("platea-1", "Platea 1", precio: 1227.6, quedan: 12),
            MapaDePrueba.oferta("pista", "Pista general", precio: 558, quedan: 300),
        ])
        let platea = try XCTUnwrap(zonas.zonas.first { (z: ZonaMapa) -> Bool in z.seccion.slug == "platea-1" })
        let pista = try XCTUnwrap(zonas.zonas.first { (z: ZonaMapa) -> Bool in z.seccion.slug == "pista" })
        XCTAssertTrue(ZonasMapa.resumenDePastilla(platea).hasPrefix("$1,227.60"))
        // Antes salía «$558» junto a «$1,227.60» (MAPA-R4-03).
        XCTAssertTrue(ZonasMapa.resumenDePastilla(pista).hasPrefix("$558.00"))
        let etiquetas: [String] = zonas.tramos.map { (t: TramoPrecio) -> String in t.etiqueta }
        XCTAssertEqual(etiquetas.count, 2)
        for etiqueta in etiquetas {
            XCTAssertTrue(etiqueta.hasSuffix(".00") || etiqueta.contains(".60"), "centavos en \(etiqueta)")
        }
        XCTAssertTrue(etiquetas.contains("$558.00"))
        XCTAssertTrue(etiquetas.contains("$1,227.60"))
    }

    func testElResumenDeUnNivelUsaCentavos() {
        let a = MapaDePrueba.oferta("n300-301", "Nivel 300 · 301", precio: 982.8, quedan: 20)
        let b = MapaDePrueba.oferta("n300-302", "Nivel 300 · 302", precio: 1000, quedan: 20)
        let dos: [CompradorNivel] = CompradorLogica.agruparZonas([a, b])
        XCTAssertEqual(dos.count, 1)
        XCTAssertEqual(PrecioFicha.resumenNivel(dos[0]), "2 secciones · desde $982.80")
        let una: [CompradorNivel] = CompradorLogica.agruparZonas([a])
        XCTAssertEqual(PrecioFicha.resumenNivel(una[0]), "1 sección · $982.80")
        let agotada = MapaDePrueba.oferta("n300-303", "Nivel 300 · 303", precio: 982.8, quedan: 0, disponible: false)
        let sinBoletos: [CompradorNivel] = CompradorLogica.agruparZonas([agotada])
        XCTAssertEqual(PrecioFicha.resumenNivel(sinBoletos[0]), "Agotado")
    }
}

// MARK: MAPA-R4-03 · cuándo se ven los asientos y los letreros

final class MapaR7VistaAsientosTests: XCTestCase {

    // «Elegir asientos» tiene que dejar los asientos dibujados y tocables en cualquier tamaño de mapa (r6: en iPad vertical
    // el botón no movía el mapa porque el recinto completo ya traía asientos a más de 22 pt).
    func testElegirAsientosDejaLosAsientosTocablesEnUnMapaGrande() {
        // iPad vertical: encuadre con paso de 28 pt (más que los 22 «cómodos»).
        let paso: Double = 10
        let encuadre: Double = 2.8
        let escala = CamaraMapa.escalaParaElegirAsientos(pasoAsiento: paso, densidad: 1, escalaEncuadre: encuadre)
        XCTAssertGreaterThan(escala, encuadre, "debe acercar, no quedarse en el recinto completo")
        let zoom = VistaAsientos.zoomRelativo(escala: escala, escalaEncuadre: encuadre)
        XCTAssertTrue(VistaAsientos.asientosTocables(pasoPx: escala * paso, zoomRelativo: zoom))
        let p = VistaAsientos.avance(pasoPx: escala * paso, zoomRelativo: zoom)
        XCTAssertEqual(VistaAsientos.alfaAsientos(avance: p), 1, accuracy: 0.0001)
        XCTAssertEqual(VistaAsientos.alfaLetreroConAsientos(avance: p), 0, accuracy: 0.0001)
    }

    func testElegirAsientosEnUnTelefonoSigueDandoElPasoComodo() {
        // iPhone: el encuadre deja los asientos a 4 pt; el paso cómodo (22 pt) manda y ya pasa de 1.6×.
        let paso: Double = 10
        let encuadre: Double = 0.4
        let escala = CamaraMapa.escalaParaElegirAsientos(pasoAsiento: paso, densidad: 1, escalaEncuadre: encuadre)
        XCTAssertEqual(escala * paso, ReglasCamara.asientoComodo, accuracy: 0.0001)
        let zoom = VistaAsientos.zoomRelativo(escala: escala, escalaEncuadre: encuadre)
        XCTAssertTrue(VistaAsientos.asientosTocables(pasoPx: escala * paso, zoomRelativo: zoom))
    }

    func testElegirAsientosNuncaQuedaMenosCercaQueElRecintoCompleto() {
        for encuadre in [0.2, 0.5, 1.0, 2.0, 3.5, 6.0] {
            for paso in [4.0, 8.0, 14.0, 30.0] {
                let escala = CamaraMapa.escalaParaElegirAsientos(pasoAsiento: paso, densidad: 1, escalaEncuadre: encuadre)
                XCTAssertGreaterThanOrEqual(escala, encuadre * (1 + VistaAsientos.zoomRecorrido) - 0.000001, "encuadre \(encuadre) paso \(paso)")
            }
        }
    }

    func testConElRecintoCompletoNuncaSeDibujanAsientosAunqueMidanMucho() {
        for paso in [3.0, 10.0, 14.0, 22.0, 48.0] {
            let p = VistaAsientos.avance(pasoPx: paso, zoomRelativo: 1)
            XCTAssertEqual(VistaAsientos.alfaAsientos(avance: p), 0, accuracy: 0.0001, "paso \(paso)")
            XCTAssertEqual(VistaAsientos.alfaLetreroConAsientos(avance: p), 1, accuracy: 0.0001, "paso \(paso)")
        }
    }

    func testAcercadoDeVerdadSeVenLosAsientosYNoLosLetreros() {
        let p = VistaAsientos.avance(pasoPx: 22, zoomRelativo: 1.6)
        XCTAssertEqual(VistaAsientos.alfaAsientos(avance: p), 1, accuracy: 0.0001)
        XCTAssertEqual(VistaAsientos.alfaLetreroConAsientos(avance: p), 0, accuracy: 0.0001)
    }

    func testUnLetreroNuncaSeVeAlMismoTiempoQueLosAsientos() {
        var cruces = 0
        var zoom: Double = 1
        while zoom <= 6 {
            var paso: Double = 2
            while paso <= 60 {
                let p = VistaAsientos.avance(pasoPx: paso, zoomRelativo: zoom)
                let asientos = VistaAsientos.alfaAsientos(avance: p)
                let letrero = VistaAsientos.alfaLetreroConAsientos(avance: p)
                if asientos > 0 && letrero > 0 { cruces += 1 }
                paso += 1
            }
            zoom += 0.01
        }
        XCTAssertEqual(cruces, 0, "un letrero con asientos dibujados tapa asientos")
    }

    func testHayUnaBandaSinLetreroNiAsientosParaNoParpadear() {
        // Con avance 0.45 (entre 0.35 y 0.55) se ve el bloque solo.
        XCTAssertEqual(VistaAsientos.alfaAsientos(avance: 0.45), 0, accuracy: 0.0001)
        XCTAssertEqual(VistaAsientos.alfaLetreroConAsientos(avance: 0.45), 0, accuracy: 0.0001)
    }

    func testLosCambiosSonContinuosAlPellizcar() {
        var anteriorAsientos: Double = 0
        var anteriorLetrero: Double = 1
        var zoom: Double = 1
        var saltoMayor: Double = 0
        while zoom <= 3 {
            let p = VistaAsientos.avance(pasoPx: 30, zoomRelativo: zoom)
            let a = VistaAsientos.alfaAsientos(avance: p)
            let l = VistaAsientos.alfaLetreroConAsientos(avance: p)
            saltoMayor = max(saltoMayor, abs(a - anteriorAsientos), abs(l - anteriorLetrero))
            anteriorAsientos = a
            anteriorLetrero = l
            zoom += 0.001
        }
        XCTAssertLessThan(saltoMayor, 0.02, "un cuadro no cambia más de 2 % la opacidad")
    }

    func testElAvanceNuncaBajaAlAcercar() {
        var anterior: Double = 0
        var zoom: Double = 1
        while zoom <= 4 {
            let p = VistaAsientos.avance(pasoPx: 8 * zoom, zoomRelativo: zoom)
            XCTAssertGreaterThanOrEqual(p + 0.000001, anterior)
            anterior = p
            zoom += 0.01
        }
    }

    func testUnEstadioConAsientosMinusculosMantieneSusLetreros() {
        // Paso de 3 pt con el recinto completo y hasta con zoom: aún no hay asientos que dibujar, el letrero se queda.
        let p = VistaAsientos.avance(pasoPx: 3, zoomRelativo: 3)
        XCTAssertEqual(VistaAsientos.alfaAsientos(avance: p), 0, accuracy: 0.0001)
        XCTAssertEqual(VistaAsientos.alfaLetreroConAsientos(avance: p), 1, accuracy: 0.0001)
    }

    func testSoloSeTocanAsientosCuandoSeDibujanYSeAciertaConElDedo() {
        XCTAssertTrue(VistaAsientos.asientosTocables(pasoPx: 22, zoomRelativo: 1.6))
        XCTAssertTrue(VistaAsientos.asientosTocables(pasoPx: 22, zoomRelativo: 1.5))
        // Recinto completo: un toque elige la zona, aunque el paso mida 14.5 pt.
        XCTAssertFalse(VistaAsientos.asientosTocables(pasoPx: 14.5, zoomRelativo: 1))
        XCTAssertFalse(VistaAsientos.asientosTocables(pasoPx: 22, zoomRelativo: 1.3))
        // Con el paso chico se confunde con el vecino.
        XCTAssertFalse(VistaAsientos.asientosTocables(pasoPx: 13, zoomRelativo: 2))
    }

    func testElZoomRelativoUsaElEncuadre() {
        XCTAssertEqual(VistaAsientos.zoomRelativo(escala: 3, escalaEncuadre: 1.5), 2, accuracy: 0.0001)
        XCTAssertEqual(VistaAsientos.zoomRelativo(escala: 3, escalaEncuadre: 0), 1, accuracy: 0.0001)
    }

    func testLaReglaVieja_DelLetreroSigueDelegandoEnLaNueva() {
        XCTAssertTrue(LetrerosMapa.visiblesConAvance(pasoPx: 20, escala: 1, escalaEncuadre: 1))
        XCTAssertFalse(LetrerosMapa.visiblesConAvance(pasoPx: 20, escala: 1.6, escalaEncuadre: 1))
    }
}

// MARK: MAPA-R5-01 · estados del asiento

final class MapaR7EstiloAsientoTests: XCTestCase {

    private func bloques() -> [UInt32] {
        var lista: [UInt32] = []
        for nivel in PaletaMapa.niveles {
            let relleno: UInt32 = ZonasMapa.mezclar(nivel, fraccion: 0.86, fondo: PaletaMapa.fondo)
            lista.append(EstiloAsiento.bloqueConAsientos(relleno: relleno))
        }
        lista.append(EstiloAsiento.bloqueConAsientos(relleno: PaletaMapa.agotada))
        lista.append(EstiloAsiento.bloqueConAsientos(relleno: PaletaMapa.sinVenta))
        return lista
    }

    func testUnAsientoOcupadoSeLeeContraSuBloqueYContraElFondo() {
        for bloque in bloques() {
            XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(EstiloAsiento.ocupado, bloque), 3.0)
        }
        XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(EstiloAsiento.ocupado, PaletaMapa.fondo), 3.0)
        XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(EstiloAsiento.ocupado, EstiloAsiento.fondoClaro), 3.0)
        // Y contra las rayas de una zona agotada, donde también se dibuja.
        XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(EstiloAsiento.ocupado, PaletaMapa.agotadaBorde), 3.0)
    }

    func testUnAsientoApartadoSeLeeContraSuBloqueYContraElFondo() {
        for bloque in bloques() {
            XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(EstiloAsiento.apartado, bloque), 3.0)
        }
        XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(EstiloAsiento.apartado, PaletaMapa.fondo), 3.0)
        XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(EstiloAsiento.apartado, EstiloAsiento.fondoClaro), 3.0)
    }

    func testUnAsientoLibreYUnoElegidoSeLeenContraElBloque() {
        for nivel in PaletaMapa.niveles {
            let relleno: UInt32 = ZonasMapa.mezclar(nivel, fraccion: 0.86, fondo: PaletaMapa.fondo)
            let bloque: UInt32 = EstiloAsiento.bloqueConAsientos(relleno: relleno)
            let libre: UInt32 = ZonasMapa.aclarar(nivel, fraccion: 0.28)
            XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(libre, bloque), 3.0)
            XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(PaletaMapa.tintaClara, bloque), 3.0)
            XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(PaletaMapa.elegida, bloque), 3.0)
        }
    }

    func testCadaEstadoTieneUnaFormaDistintaSinMirarElColor() {
        for diametro in [3.0, 8.0, 11.9, 12.0, 24.0, 40.0] {
            let formas: [FormaAsiento] = EstadoVisualAsiento.allCases.map { (e: EstadoVisualAsiento) -> FormaAsiento in
                EstiloAsiento.forma(e, diametro: diametro)
            }
            for i in 0..<formas.count {
                for j in (i + 1)..<formas.count {
                    XCTAssertNotEqual(formas[i], formas[j], "diámetro \(diametro): \(i) y \(j) se ven igual")
                }
            }
        }
    }

    func testOcupadoLlevaRayaYApartadoRelojSoloCuandoCaben() {
        XCTAssertEqual(EstiloAsiento.forma(.ocupado, diametro: 24).marca, .tacha)
        XCTAssertEqual(EstiloAsiento.forma(.apartado, diametro: 24).marca, .reloj)
        XCTAssertEqual(EstiloAsiento.forma(.ocupado, diametro: 10).marca, .ninguna)
        XCTAssertEqual(EstiloAsiento.forma(.apartado, diametro: 10).marca, .ninguna)
        XCTAssertFalse(EstiloAsiento.forma(.ocupado, diametro: 24).relleno)
        XCTAssertTrue(EstiloAsiento.forma(.apartado, diametro: 24).discontinuo)
        XCTAssertTrue(EstiloAsiento.forma(.libre, diametro: 24).relleno)
    }

    func testElDiametroYElGrosorSiguenAlPaso() {
        XCTAssertEqual(EstiloAsiento.diametro(pasoPx: 33), 33 * 0.74, accuracy: 0.0001)
        XCTAssertEqual(EstiloAsiento.diametro(pasoPx: 1), 2.4, accuracy: 0.0001)
        XCTAssertGreaterThanOrEqual(EstiloAsiento.grosorDeContorno(diametro: 5), 1.4)
    }
}

// MARK: MAPA-R5-01 y MAPA-R4-04 · contorno de zona y polígono

final class MapaR7ContornoTests: XCTestCase {

    func testElContornoDeCadaZonaLlegaA3a1ContraSuBloque() {
        for nivel in PaletaMapa.niveles {
            let relleno: UInt32 = ZonasMapa.mezclar(nivel, fraccion: 0.86, fondo: PaletaMapa.fondo)
            let borde: UInt32 = ZonasMapa.aclarar(nivel, fraccion: 0.28)
            let contorno: UInt32 = ContornoMapa.contorno(borde: borde, relleno: relleno)
            XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(contorno, relleno), 3.0, "nivel \(String(nivel, radix: 16))")
        }
        for base in [PaletaMapa.agotada, PaletaMapa.sinVenta] {
            let contorno: UInt32 = ContornoMapa.contorno(borde: PaletaMapa.agotadaBorde, relleno: base)
            XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(contorno, base), 3.0)
        }
    }

    func testPistaGeneralEnAzulGrisaceoSeCorrige() {
        // Pista general medida por el capataz: bloque #5E7BA5, contorno de su color a menos de 3:1.
        let bloque: UInt32 = 0x5E7BA5
        let borde: UInt32 = 0x7C9AC2
        XCTAssertLessThan(ZonasMapa.contraste(borde, bloque), 3.0)
        let contorno: UInt32 = ContornoMapa.contorno(borde: borde, relleno: bloque)
        XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(contorno, bloque), 3.0)
    }

    func testUnContornoQueYaPasaNoSeToca() {
        XCTAssertEqual(ContornoMapa.contorno(borde: 0xFFFFFF, relleno: 0x000000), 0xFFFFFF)
    }

    // MARK: Polígono hacia afuera de cada lado

    private func distanciaAlContorno(_ x: Double, _ y: Double, _ p: [Double]) -> Double {
        var mejor: Double = Double.greatestFiniteMagnitude
        let n: Int = p.count / 2
        var j: Int = n - 1
        for i in 0..<n {
            let ax: Double = p[2 * j], ay: Double = p[2 * j + 1]
            let bx: Double = p[2 * i], by: Double = p[2 * i + 1]
            let dx: Double = bx - ax, dy: Double = by - ay
            let largo2: Double = dx * dx + dy * dy
            var t: Double = largo2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / largo2 : 0
            t = min(max(t, 0), 1)
            let qx: Double = ax + t * dx, qy: Double = ay + t * dy
            mejor = min(mejor, ((x - qx) * (x - qx) + (y - qy) * (y - qy)).squareRoot())
            j = i
        }
        return mejor
    }

    func testInflarEmpujaHaciaAfueraDeCadaLadoEnCualquierSentido() {
        let horario: [Double] = [0, 0, 10, 0, 10, 10, 0, 10]
        let a = inflar(horario, pad: 2)
        let esperadoA: [Double] = [-2, -2, 12, -2, 12, 12, -2, 12]
        let contrario: [Double] = [0, 0, 0, 10, 10, 10, 10, 0]
        let b = inflar(contrario, pad: 2)
        let esperadoB: [Double] = [-2, -2, -2, 12, 12, 12, 12, -2]
        XCTAssertEqual(a.count, 8)
        XCTAssertEqual(b.count, 8)
        for k in 0..<8 {
            XCTAssertEqual(a[k], esperadoA[k], accuracy: 0.0001)
            XCTAssertEqual(b[k], esperadoB[k], accuracy: 0.0001)
        }
    }

    func testInflarNoSeRompeConPuntosRepetidos() {
        let p: [Double] = [0, 0, 0, 0, 10, 0, 10, 10, 0, 10]
        let salida = inflar(p, pad: 1)
        XCTAssertEqual(salida.count, p.count)
        for v in salida { XCTAssertFalse(v.isNaN) }
    }

    /// Una zona curva como la «corbatín»: filas que se arquean y cambian de largo.
    private func mapaCurvo() -> MapaRecinto? {
        var asientos: [[String: Any]] = []
        let letras: [Character] = Array("ABCDE")
        for f in 0..<5 {
            let letra: String = String(letras[f])
            let porFila: Int = 8 + f * 2
            for n in 1...porFila {
                let x: Double = Double(n - 1) * 22 - Double(f) * 11
                let centro: Double = Double(porFila - 1) / 2
                let y: Double = Double(f) * 38 + 0.35 * (Double(n - 1) - centro) * (Double(n - 1) - centro)
                asientos.append(MapaDePrueba.asiento("c-\(letra)-\(n)", fila: letra, numero: n, x: x, y: y))
            }
        }
        let seccion = MapaDePrueba.seccion("curva", "Curva", nivel: "n1", asientos: asientos)
        let venue: [String: Any] = ["levels": [["id": "n1", "name": "Nivel 1", "zIndex": 0] as [String: Any]]]
        return parseMapaRecinto(["venue": venue, "sections": [seccion]])
    }

    func testTodosLosAsientosQuedanDentroDelContornoDeSuZona() throws {
        let curvo: MapaRecinto = try XCTUnwrap(mapaCurvo())
        let mapas: [MapaRecinto] = [MapaDePrueba.mapa(), curvo]
        for mapa in mapas {
            for s in mapa.secciones {
                guard let a = s.asientos else { continue }
                for i in 0..<a.cantidad {
                    XCTAssertTrue(
                        ZonasMapa.puntoEnPoligono(a.xs[i], a.ys[i], s.poligono),
                        "\(s.slug): asiento \(a.ids[i]) fuera del contorno"
                    )
                    // El disco del asiento (radio 0.37 del paso) cabe entero, no solo su centro.
                    XCTAssertGreaterThanOrEqual(
                        distanciaAlContorno(a.xs[i], a.ys[i], s.poligono), mapa.pasoAsiento * 0.37,
                        "\(s.slug): asiento \(a.ids[i]) toca el borde"
                    )
                }
            }
        }
    }
}

// MARK: MAPA-R4-05 · letras de fila

final class MapaR7LetrasFilaTests: XCTestCase {

    func testConLaFilaALaVistaLaLetraVaJuntoAlPrimerAsiento() throws {
        let p = try XCTUnwrap(LetrasFila.puesto(
            asientoX: 100, asientoY: 200, ux: -1, uy: 0, finX: 300, pasoPx: 30, marcoAncho: 400, marcoAlto: 600
        ))
        XCTAssertFalse(p.fija)
        XCTAssertEqual(p.x, 100 - LetrasFila.distanciaPx(pasoPx: 30), accuracy: 0.0001)
        XCTAssertEqual(p.y, 200, accuracy: 0.0001)
    }

    func testAlAcercarLaLetraSeQuedaFijaAlMargenIzquierdo() throws {
        // El primer asiento ya salió del marco por la izquierda: la placa va sobre los asientos que pasan por debajo.
        let p = try XCTUnwrap(LetrasFila.puesto(
            asientoX: -30, asientoY: 200, ux: -1, uy: 0, finX: 600, pasoPx: 33, marcoAncho: 400, marcoAlto: 600
        ))
        XCTAssertTrue(p.fija)
        XCTAssertEqual(p.x, LetrasFila.margen, accuracy: 0.0001)
        XCTAssertEqual(p.y, 200, accuracy: 0.0001)
    }

    func testLaLetraFijaTambienFuncionaPorLaDerecha() throws {
        let p = try XCTUnwrap(LetrasFila.puesto(
            asientoX: 430, asientoY: 100, ux: 1, uy: 0, finX: -200, pasoPx: 33, marcoAncho: 400, marcoAlto: 600
        ))
        XCTAssertTrue(p.fija)
        XCTAssertEqual(p.x, 400 - LetrasFila.margen, accuracy: 0.0001)
    }

    /// MAPA-R6: la placa de la letra fija no tapa un primer asiento que está a la vista (el Balcón, con «A» sobre el asiento 1).
    func testLaPlacaFijaNoTapaUnPrimerAsientoQueSeVe() {
        // Por la izquierda: el primer asiento a 20 pt del borde, justo donde cae la placa (de 2 a 22 pt).
        XCTAssertNil(LetrasFila.puesto(
            asientoX: 20, asientoY: 200, ux: -1, uy: 0, finX: 600, pasoPx: 33, marcoAncho: 400, marcoAlto: 600
        ))
        // Por la derecha.
        XCTAssertNil(LetrasFila.puesto(
            asientoX: 380, asientoY: 100, ux: 1, uy: 0, finX: -200, pasoPx: 33, marcoAncho: 400, marcoAlto: 600
        ))
        XCTAssertTrue(LetrasFila.placaTapaAlAsiento(placaX: 12, asientoX: 20, pasoPx: 33))
        XCTAssertFalse(LetrasFila.placaTapaAlAsiento(placaX: 12, asientoX: -30, pasoPx: 33))
        XCTAssertFalse(LetrasFila.placaTapaAlAsiento(placaX: 12, asientoX: 60, pasoPx: 33))
    }

    func testSiLaFilaYaNoSeVeLaLetraDesaparece() {
        // Toda la fila quedó a la izquierda del marco.
        XCTAssertNil(LetrasFila.puesto(
            asientoX: -100, asientoY: 200, ux: -1, uy: 0, finX: -20, pasoPx: 33, marcoAncho: 400, marcoAlto: 600
        ))
        // Toda la fila quedó a la derecha.
        XCTAssertNil(LetrasFila.puesto(
            asientoX: 500, asientoY: 200, ux: 1, uy: 0, finX: 700, pasoPx: 33, marcoAncho: 400, marcoAlto: 600
        ))
        // La fila está arriba o abajo del marco.
        XCTAssertNil(LetrasFila.puesto(
            asientoX: 100, asientoY: -30, ux: -1, uy: 0, finX: 300, pasoPx: 33, marcoAncho: 400, marcoAlto: 600
        ))
        // Sin saber dónde acaba la fila, una letra fuera del marco no se inventa.
        XCTAssertNil(LetrasFila.puesto(
            asientoX: 20, asientoY: 200, ux: -1, uy: 0, finX: nil, pasoPx: 33, marcoAncho: 400, marcoAlto: 600
        ))
    }

    func testLaLetraQuedaMasLejosQueElAnilloDeSeleccion() {
        for paso in [14.0, 22.0, 33.0, 48.0] {
            let anillo: Double = max(paso * 0.46, 5) + 2.5
            XCTAssertGreaterThan(LetrasFila.distanciaPx(pasoPx: paso), anillo + 5, "paso \(paso)")
        }
    }

    func testElMapaLeDaACadaLetraSuDireccionYSuFila() throws {
        let mapa = MapaDePrueba.mapa()
        let platea = try XCTUnwrap(mapa.secciones.first { (s: SeccionMapa) -> Bool in s.slug == "platea-1" })
        let a = try XCTUnwrap(platea.asientos)
        let primera = try XCTUnwrap(a.letrerosDeFila.first)
        XCTAssertEqual(primera.etiqueta, "A")
        XCTAssertEqual(primera.ux, -1, accuracy: 0.0001)
        XCTAssertEqual(primera.uy, 0, accuracy: 0.0001)
        XCTAssertEqual(primera.primeroX, 100, accuracy: 0.0001)
        XCTAssertEqual(primera.ultimoX ?? 0, 188, accuracy: 0.0001)
        XCTAssertEqual(primera.x, 100 - 22 * 1.05, accuracy: 0.0001)
    }
}

// MARK: MAPA-R4-06, MAPA-R5-03 y MAPA-R5-04 · barra, ficha y botón apagado

final class MapaR7BarraTests: XCTestCase {

    private func asiento(_ fila: String, _ numero: Int, palco: Int = 0) -> AsientoElegido {
        AsientoElegido(
            id: "a-\(palco)-\(fila)-\(numero)", ofertaId: "of-platea-1", zona: "Platea", fila: fila, numero: String(numero),
            palco: palco, x: 0, y: 0
        )
    }

    func testLosAsientosVanCompactosEnUnaLinea() {
        XCTAssertEqual(TextoBarraMapa.asientosCompactos([asiento("C", 7), asiento("D", 7)]), "C7, D7")
        XCTAssertEqual(
            TextoBarraMapa.asientosCompactos([asiento("C", 7), asiento("C", 8), asiento("C", 9), asiento("D", 7)]),
            "C7–9, D7"
        )
        XCTAssertEqual(TextoBarraMapa.asientosCompactos([asiento("C", 7), asiento("C", 9)]), "C7, C9")
        XCTAssertEqual(TextoBarraMapa.asientosCompactos([]), "")
    }

    func testUnPalcoSeNombraConSuNumero() {
        XCTAssertEqual(
            TextoBarraMapa.asientosCompactos([asiento("P", 1, palco: 3), asiento("P", 2, palco: 3)]),
            "P3 P1, P2"
        )
    }

    func testLaLineaDeLaBarraEsUnaSolaFraseSinPuntoColgado() {
        XCTAssertEqual(
            TextoBarraMapa.linea(cantidad: 2, zona: "Platea", asientos: [asiento("C", 7), asiento("D", 7)]),
            "2 boletos · Platea · C7, D7"
        )
        XCTAssertEqual(TextoBarraMapa.linea(cantidad: 1, zona: "General", asientos: []), "1 boleto · General")
        XCTAssertEqual(TextoBarraMapa.linea(cantidad: 2, zona: "  ", asientos: []), "2 boletos")
        let frase = TextoBarraMapa.linea(cantidad: 2, zona: "Platea", asientos: [asiento("C", 7), asiento("D", 7)])
        XCTAssertFalse(frase.contains("\n"))
        XCTAssertFalse(frase.hasPrefix("·"))
        XCTAssertFalse(frase.hasSuffix("·"))
    }

    func testElBotonApagadoSeLeeComoForma() {
        let barra: UInt32 = Pieles.comprador.hex.superficie
        XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(BotonApagado.relleno, barra), 3.0)
        XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(BotonApagado.relleno, Pieles.comprador.hex.fondo), 3.0)
        XCTAssertGreaterThanOrEqual(ZonasMapa.contraste(BotonApagado.tinta, BotonApagado.relleno), 4.5)
    }

    func testSiMapaYTarjetaCabenElMapaSePegaArribaYSiNoElFondoDeLaTarjeta() {
        // iPhone grande: 874 pt de alto, mapa de 480 pt.
        XCTAssertEqual(FichaConMapa.ancla(altoMapa: 480, altoVisible: 874), .mapaArriba)
        // iPhone chico: 667 pt de alto, mapa de 367 pt: el bloque no cabe.
        XCTAssertEqual(FichaConMapa.ancla(altoMapa: 367, altoVisible: 667), .hojaAbajo)
        // Teléfono acostado: nunca cabe.
        XCTAssertEqual(FichaConMapa.ancla(altoMapa: 200, altoVisible: 393), .hojaAbajo)
    }
}
