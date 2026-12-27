import SwiftUI
import XCTest
@testable import BlackTicket

// Pruebas de la ronda 7 del mapa del comprador (capataz r6, 19-12-2026): el encuadre de «Elegir asientos» con el ancho completo
// de la zona, los asientos que se dibujan por su paso, las letras de fila en carriles, el área de toque de 44 pt, cómo se
// reparte la ficha (iPhone y iPad, vertical y horizontal, letra grande y la más grande), el aviso único, la tarjeta con precio,
// la leyenda, el color de zona y el indicador del escenario. Todo es lógica pura: no dibuja nada.
//
// Medidas de los casos (puntos): iPhone 393×852 y 852×393; iPad de 11" 834×1194 y 1194×834. Los planos salen de repartir cada
// ventana como lo hace `DisposicionMapa` (ancho de la ficha menos márgenes; alto de lo que deja la barra de compra).

// MARK: Datos de los casos

private struct PlanoDePrueba {
    let nombre: String
    let ancho: Double
    let alto: Double
}

/// El plano del mapa (lo que mide el lienzo) en cada pantalla de la matriz.
private let planosDePrueba: [PlanoDePrueba] = [
    PlanoDePrueba(nombre: "iPhone vertical", ancho: 361, alto: 300),
    PlanoDePrueba(nombre: "iPhone horizontal", ancho: 346, alto: 300),
    PlanoDePrueba(nombre: "iPad vertical", ancho: 393, alto: 930),
    PlanoDePrueba(nombre: "iPad horizontal", ancho: 573, alto: 570),
    PlanoDePrueba(nombre: "iPhone letra más grande", ancho: 297, alto: 357),
]

/// Un recinto de unas 360 × 530 unidades, como el de las capturas del capataz.
private let recintoDePrueba = LimitesMapa(minX: -40, minY: -120, maxX: 320, maxY: 410)

/// Una zona de `filas` filas de `porFila` asientos, a 22 unidades de separación y 38 entre filas.
private func asientosSinteticos(porFila: Int, filas: Int) -> (xs: [Double], ys: [Double]) {
    var xs: [Double] = []
    var ys: [Double] = []
    for f in 0..<filas {
        for n in 0..<porFila {
            xs.append(Double(n) * 22)
            ys.append(Double(f) * 38)
        }
    }
    return (xs, ys)
}

private func encuadreDe(
    _ plano: PlanoDePrueba, porFila: Int, filas: Int
) throws -> (resultado: EncuadreDeAsientos, limites: LimitesMapa) {
    let enc: Camara = CamaraMapa.encuadre(recintoDePrueba, ancho: plano.ancho, alto: plano.alto)
    let escMax: Double = CamaraMapa.escalaMaxima(enc, pasoAsiento: 22, densidad: 1, conAsientos: true)
    let a = asientosSinteticos(porFila: porFila, filas: filas)
    let limites: LimitesMapa = try XCTUnwrap(EncuadreAsientos.limites(xs: a.xs, ys: a.ys, paso: 22))
    let resultado: EncuadreDeAsientos = EncuadreAsientos.camara(
        asientos: limites, pasoAsiento: 22, ancho: plano.ancho, alto: plano.alto, carril: CarrilesDeFila.ancho,
        escalaMin: CamaraMapa.escalaMinima(enc), escalaMax: escMax
    )
    return (resultado, limites)
}

// MARK: MAPA-R6-03 · «Elegir asientos» encuadra el ancho completo de la zona

final class MapaR8EncuadreTests: XCTestCase {

    func testLosLimitesSalenDeLosAsientosMasMediaSeparacion() throws {
        let a = asientosSinteticos(porFila: 14, filas: 5)
        let l: LimitesMapa = try XCTUnwrap(EncuadreAsientos.limites(xs: a.xs, ys: a.ys, paso: 22))
        XCTAssertEqual(l.minX, -11, accuracy: 0.001)
        XCTAssertEqual(l.maxX, 297, accuracy: 0.001)
        XCTAssertEqual(l.ancho, 308, accuracy: 0.001)
        XCTAssertEqual(l.minY, -11, accuracy: 0.001)
        XCTAssertEqual(l.alto, 174, accuracy: 0.001)
        XCTAssertNil(EncuadreAsientos.limites(xs: [], ys: [], paso: 22))
        XCTAssertNil(EncuadreAsientos.limites(xs: [1, 2], ys: [1], paso: 22))
    }

    func testElAnchoCompletoDeLaZonaCabeEntreLosCarrilesEnCadaPantalla() throws {
        for plano in planosDePrueba {
            let e = try encuadreDe(plano, porFila: 14, filas: 5)
            XCTAssertTrue(e.resultado.cabeAncho, "cabe el ancho en \(plano.nombre)")
            let cam: Camara = e.resultado.camara
            // Los asientos 1 y 14 (los de las puntas) quedan dentro del marco, entre los dos carriles de las letras de fila.
            let izquierda: Double = EncuadreAsientos.pantallaX(cam, x: e.limites.minX, ancho: plano.ancho)
            let derecha: Double = EncuadreAsientos.pantallaX(cam, x: e.limites.maxX, ancho: plano.ancho)
            XCTAssertGreaterThanOrEqual(izquierda, CarrilesDeFila.ancho - 0.5, "borde izquierdo en \(plano.nombre)")
            XCTAssertLessThanOrEqual(derecha, plano.ancho - CarrilesDeFila.ancho + 0.5, "borde derecho en \(plano.nombre)")
        }
    }

    func testLaZonaCompletaSeVeCuandoCabeConUnPasoComodo() throws {
        for plano in planosDePrueba {
            let e = try encuadreDe(plano, porFila: 14, filas: 5)
            XCTAssertTrue(e.resultado.cabeTodo, "cabe la zona entera en \(plano.nombre)")
        }
    }

    func testElPasoQuedaEntreCatorceYTreintaYSeisPuntos() throws {
        for plano in planosDePrueba {
            for porFila in [6, 14, 30] {
                let e = try encuadreDe(plano, porFila: porFila, filas: 5)
                let paso: Double = e.resultado.camara.escala * 22
                XCTAssertGreaterThanOrEqual(paso, 14 - 0.001, "paso mínimo en \(plano.nombre) con \(porFila) por fila")
                XCTAssertLessThanOrEqual(paso, 36 + 0.001, "paso máximo en \(plano.nombre) con \(porFila) por fila")
            }
        }
    }

    func testNumerosDeIPhoneVerticalYDeIPadHorizontal() throws {
        let telefono = try encuadreDe(planosDePrueba[0], porFila: 14, filas: 5)
        XCTAssertEqual(telefono.resultado.camara.escala * 22, 21.78, accuracy: 0.05)
        let tableta = try encuadreDe(planosDePrueba[3], porFila: 14, filas: 5)
        // Con mucho lugar el paso no pasa de 36 pt: más grande no ayuda a nadie.
        XCTAssertEqual(tableta.resultado.camara.escala * 22, 36, accuracy: 0.001)
    }

    func testLaLetraMasGrandeSigueConAsientosTocables() throws {
        let e = try encuadreDe(planosDePrueba[4], porFila: 14, filas: 5)
        XCTAssertGreaterThanOrEqual(e.resultado.camara.escala * 22, 16)
        XCTAssertTrue(e.resultado.cabeAncho)
    }

    func testUnaZonaMuyAnchaConservaElPasoTocableYSeRecorre() throws {
        // 30 asientos por fila (660 unidades) no caben entre los carriles de un iPhone con 14 pt de paso: se prefiere el paso
        // tocable y la zona se recorre; el encuadre lo dice.
        let e = try encuadreDe(planosDePrueba[0], porFila: 30, filas: 5)
        XCTAssertEqual(e.resultado.camara.escala * 22, 14, accuracy: 0.001)
        XCTAssertFalse(e.resultado.cabeAncho)
    }

    func testLaZonaSeCentraEnElMarco() throws {
        for plano in planosDePrueba {
            let e = try encuadreDe(plano, porFila: 14, filas: 5)
            let cam: Camara = e.resultado.camara
            XCTAssertEqual(cam.cx, e.limites.cx, accuracy: 0.001)
            XCTAssertEqual(cam.cy, e.limites.cy, accuracy: 0.001)
        }
    }

    func testElContornoDeLaZonaNoManda() throws {
        // Una zona cuyo contorno es mucho más grande que sus asientos (como la Platea de las capturas) se encuadra por sus
        // asientos: los límites del contorno no entran en la cuenta.
        let a = asientosSinteticos(porFila: 14, filas: 5)
        let porAsientos: LimitesMapa = try XCTUnwrap(EncuadreAsientos.limites(xs: a.xs, ys: a.ys, paso: 22))
        let contorno = LimitesMapa(minX: -80, minY: -80, maxX: 400, maxY: 300)
        XCTAssertLessThan(porAsientos.ancho, contorno.ancho)
        let enc: Camara = CamaraMapa.encuadre(recintoDePrueba, ancho: 393, alto: 930)
        let r: EncuadreDeAsientos = EncuadreAsientos.camara(
            asientos: porAsientos, pasoAsiento: 22, ancho: 393, alto: 930, carril: 28,
            escalaMin: enc.escala, escalaMax: 4
        )
        XCTAssertTrue(r.cabeAncho)
    }
}

// MARK: MAPA-R6-03 · los asientos se ven y se tocan por su paso cuando se pidió «Elegir asientos»

final class MapaR8ModoAsientosTests: XCTestCase {

    func testElModoSigueVigenteCercaDeLaCamaraPedida() {
        XCTAssertTrue(ModoDeAsientos.vigente(escala: 1.094, escalaDeEntrada: 1.094))
        XCTAssertTrue(ModoDeAsientos.vigente(escala: 0.95, escalaDeEntrada: 1.094))
        XCTAssertFalse(ModoDeAsientos.vigente(escala: 0.90, escalaDeEntrada: 1.094))
        XCTAssertFalse(ModoDeAsientos.vigente(escala: 5, escalaDeEntrada: nil))
    }

    func testConElModoElAvanceSoloDependeDelPaso() {
        XCTAssertEqual(ModoDeAsientos.avance(pasoPx: 5, zoomRelativo: 1, modo: true), 0, accuracy: 0.0001)
        XCTAssertEqual(ModoDeAsientos.avance(pasoPx: 9.5, zoomRelativo: 1, modo: true), 0.5, accuracy: 0.0001)
        XCTAssertEqual(ModoDeAsientos.avance(pasoPx: 14, zoomRelativo: 1, modo: true), 1, accuracy: 0.0001)
        XCTAssertEqual(ModoDeAsientos.avance(pasoPx: 40, zoomRelativo: 1, modo: true), 1, accuracy: 0.0001)
    }

    func testSinElModoSigueLaReglaDeSiempre() {
        let antes: Double = VistaAsientos.avance(pasoPx: 24, zoomRelativo: 1.1)
        XCTAssertEqual(ModoDeAsientos.avance(pasoPx: 24, zoomRelativo: 1.1, modo: false), antes, accuracy: 0.0001)
        XCTAssertFalse(ModoDeAsientos.asientosTocables(pasoPx: 24, zoomRelativo: 1.1, modo: false))
    }

    func testEnIPadVerticalLosAsientosSeTocanConElModoAunqueElZoomSeaCasiElDelRecinto() {
        // iPad vertical: «Elegir asientos» deja el paso en 24 pt con un zoom de 1.16 respecto al recinto completo. Con la regla de
        // 1.6× no se dibujaba ni un asiento (r6).
        XCTAssertFalse(VistaAsientos.asientosTocables(pasoPx: 24, zoomRelativo: 1.16))
        XCTAssertTrue(ModoDeAsientos.asientosTocables(pasoPx: 24, zoomRelativo: 1.16, modo: true))
    }

    func testConElModoUnPasoMenorQueCatorceNoSeToca() {
        XCTAssertFalse(ModoDeAsientos.asientosTocables(pasoPx: 13, zoomRelativo: 3, modo: true))
        XCTAssertTrue(ModoDeAsientos.asientosTocables(pasoPx: 14, zoomRelativo: 1, modo: true))
    }
}

// MARK: MAPA-R6-03 · letras de fila en carriles propios

final class MapaR8CarrilesTests: XCTestCase {

    func testElCarrilSoloExisteConAsientosTocablesYUnMarcoAncho() {
        XCTAssertEqual(CarrilesDeFila.carril(pasoPx: 24, marcoAncho: 393, hayAsientos: true), 28, accuracy: 0.0001)
        XCTAssertEqual(CarrilesDeFila.carril(pasoPx: 13, marcoAncho: 393, hayAsientos: true), 0, accuracy: 0.0001)
        XCTAssertEqual(CarrilesDeFila.carril(pasoPx: 24, marcoAncho: 393, hayAsientos: false), 0, accuracy: 0.0001)
        XCTAssertEqual(CarrilesDeFila.carril(pasoPx: 24, marcoAncho: 100, hayAsientos: true), 0, accuracy: 0.0001)
    }

    func testLaPlacaDeLaFilaIzquierdaNuncaTapaElPrimerAsiento() throws {
        // El primer asiento queda pegado al carril (su borde izquierdo a 1 pt de él): la letra se va al carril y su placa (20 pt)
        // termina antes del asiento.
        let pasos: [Double] = [14, 18, 22, 24, 30, 36]
        for paso in pasos {
            let primero: Double = 28 + paso * 0.4 + 1
            let p: PuestoLetraFila = try XCTUnwrap(CarrilesDeFila.puesto(
                asientoX: primero, asientoY: 100, ux: -1, uy: 0, finX: 300,
                pasoPx: paso, marcoAncho: 393, marcoAlto: 300, carril: 28
            ))
            XCTAssertTrue(p.fija)
            XCTAssertEqual(p.x, 14, accuracy: 0.0001)
            XCTAssertLessThanOrEqual(p.x + LetrasFila.mediaPlaca, 28 + 0.0001, "la placa cabe en el carril con paso \(paso)")
            XCTAssertLessThan(p.x + LetrasFila.mediaPlaca, primero - paso * 0.4, "la placa no toca el asiento con paso \(paso)")
        }
    }

    func testLaPlacaDeLaFilaDerechaVaEnElCarrilDeLaDerecha() throws {
        let p: PuestoLetraFila = try XCTUnwrap(CarrilesDeFila.puesto(
            asientoX: 350, asientoY: 100, ux: 1, uy: 0, finX: 100,
            pasoPx: 24, marcoAncho: 393, marcoAlto: 300, carril: 28
        ))
        XCTAssertTrue(p.fija)
        XCTAssertEqual(p.x, 393 - 14, accuracy: 0.0001)
    }

    func testConElPrimerAsientoLejosDelBordeLaLetraVaJuntoAEl() throws {
        let p: PuestoLetraFila = try XCTUnwrap(CarrilesDeFila.puesto(
            asientoX: 160, asientoY: 100, ux: -1, uy: 0, finX: 300,
            pasoPx: 24, marcoAncho: 393, marcoAlto: 300, carril: 28
        ))
        XCTAssertFalse(p.fija)
        XCTAssertEqual(p.x, 160 - LetrasFila.distanciaPx(pasoPx: 24), accuracy: 0.0001)
        XCTAssertTrue(CarrilesDeFila.dentroDelInterior(x: p.x, marcoAncho: 393, carril: 28))
    }

    func testUnaFilaQueYaNoTieneAsientosEntreLosCarrilesNoLlevaLetra() {
        XCTAssertNil(CarrilesDeFila.puesto(
            asientoX: -200, asientoY: 100, ux: -1, uy: 0, finX: 10,
            pasoPx: 24, marcoAncho: 393, marcoAlto: 300, carril: 28
        ))
        XCTAssertNil(CarrilesDeFila.puesto(
            asientoX: 160, asientoY: 400, ux: -1, uy: 0, finX: 300,
            pasoPx: 24, marcoAncho: 393, marcoAlto: 300, carril: 28
        ))
    }

    func testSinCarrilEsLaReglaDeSiempre() {
        let nueva: PuestoLetraFila? = CarrilesDeFila.puesto(
            asientoX: 40, asientoY: 100, ux: -1, uy: 0, finX: 300,
            pasoPx: 24, marcoAncho: 393, marcoAlto: 300, carril: 0
        )
        let vieja: PuestoLetraFila? = LetrasFila.puesto(
            asientoX: 40, asientoY: 100, ux: -1, uy: 0, finX: 300, pasoPx: 24, marcoAncho: 393, marcoAlto: 300
        )
        XCTAssertEqual(nueva, vieja)
    }
}

// MARK: MAPA-R6-07 · cada asiento responde en un círculo de 44 pt

final class MapaR8ToqueTests: XCTestCase {

    func testElRadioDeToqueNuncaBajaDeVeintidosPuntos() {
        var paso: Double = 4
        while paso <= 48 {
            let radio: Double = ToqueDeAsiento.radio(pasoPx: paso)
            XCTAssertGreaterThanOrEqual(radio * 2, ToqueDeAsiento.diametroMinimo, "44 pt de diámetro con paso \(paso)")
            XCTAssertLessThanOrEqual(radio, 30)
            paso += 2
        }
        XCTAssertEqual(ToqueDeAsiento.radio(pasoPx: 14), 22, accuracy: 0.0001)
        XCTAssertEqual(ToqueDeAsiento.radio(pasoPx: 36), 22, accuracy: 0.0001)
        XCTAssertEqual(ToqueDeAsiento.radio(pasoPx: 40), 24, accuracy: 0.0001)
        XCTAssertEqual(ToqueDeAsiento.radio(pasoPx: 60), 30, accuracy: 0.0001)
    }

    func testAntesUnDedoAVeintePuntosNoElegiaNada() {
        // La regla de antes con asientos a 14 pt: 10 pt de radio.
        XCTAssertEqual(ZonasMapa.radioDeToqueAsiento(pasoPx: 14, densidad: 1), 10, accuracy: 0.0001)
        XCTAssertGreaterThan(ToqueDeAsiento.radio(pasoPx: 14), ZonasMapa.radioDeToqueAsiento(pasoPx: 14, densidad: 1))
    }

    func testUnToqueACatorcePuntosDeUnAsientoSueltoLoElige() throws {
        let mapa: MapaRecinto = MapaDePrueba.mapa()
        let zonas: MapaZonas = ZonasMapa.construir(mapa, ofertas: [
            MapaDePrueba.oferta("platea-1", "Platea 1", precio: 1200, quedan: 12),
            MapaDePrueba.oferta("palco-1", "Palco 1", precio: 3000, quedan: 4),
            MapaDePrueba.oferta("pista", "Pista general", precio: 500, quedan: 300),
        ])
        // El palco queda en el centro del marco, con 14 pt entre sus dos asientos y lejos de los demás.
        let cam = Camara(escala: 14.0 / 22.0, cx: 400, cy: 150)
        let paso: Double = 22 * cam.escala
        let radio: Double = ToqueDeAsiento.radio(pasoPx: paso)
        // 20 pt por debajo del asiento: dentro del círculo de 44 pt.
        let acierto = ZonasMapa.asientoEnPunto(
            zonas.zonas, camara: cam, ancho: 300, alto: 300, px: 150, py: 170, radioPx: radio
        )
        let a = try XCTUnwrap(acierto)
        XCTAssertEqual(zonas.zonas[a.zona].seccion.slug, "palco-1")
        XCTAssertEqual(a.asiento, 0)
        // Con el radio de antes no pasaba nada.
        let antes = ZonasMapa.asientoEnPunto(
            zonas.zonas, camara: cam, ancho: 300, alto: 300, px: 150, py: 170,
            radioPx: ZonasMapa.radioDeToqueAsiento(pasoPx: paso, densidad: 1)
        )
        XCTAssertNil(antes)
    }

    func testDosAsientosJuntosGanaElMasCercanoAlDedo() throws {
        let mapa: MapaRecinto = MapaDePrueba.mapa()
        let zonas: MapaZonas = ZonasMapa.construir(mapa, ofertas: [
            MapaDePrueba.oferta("palco-1", "Palco 1", precio: 3000, quedan: 4),
        ])
        let cam = Camara(escala: 14.0 / 22.0, cx: 411, cy: 150)
        // Los dos asientos del palco quedan en x = 143 y x = 157; un toque en x = 151 está a 8 pt del primero y a 6 pt del
        // segundo: gana el segundo, el más cercano, aunque los dos están dentro del círculo de 44 pt.
        let acierto = ZonasMapa.asientoEnPunto(
            zonas.zonas, camara: cam, ancho: 300, alto: 300, px: 151, py: 150,
            radioPx: ToqueDeAsiento.radio(pasoPx: 14)
        )
        let a = try XCTUnwrap(acierto)
        XCTAssertEqual(a.asiento, 1)
    }
}

// MARK: MAPA-R6-01 y MAPA-R6-02 · cómo se reparte la ficha

final class MapaR8DisposicionTests: XCTestCase {

    private let normal: Double = 1.0
    private let letraGrande: Double = 1.35
    private let letraMasGrande: Double = 3.12

    func testIPhoneVerticalConLetraNormalEsUnaColumnaConTodoDebajoDelPlano() throws {
        let d: DisposicionMapa = DisposicionMapa.calcular(ancho: 393, alto: 852, claseCompacta: false, escalaLetra: normal)
        XCTAssertEqual(d.modo, .columna)
        XCTAssertTrue(d.tarjetaDentro)
        XCTAssertTrue(d.leyendaDentro)
        XCTAssertFalse(d.controlesEnColumna)
        XCTAssertFalse(d.leyendaPlegada)
        let alto: Double = try XCTUnwrap(d.altoPlano)
        XCTAssertGreaterThanOrEqual(alto, 300)
        XCTAssertLessThanOrEqual(alto, 520)
    }

    func testEnUnaColumnaElPlanoLaTarjetaLaLeyendaYLaBarraCabenEnLaPantalla() {
        var altoVentana: Double = 720
        while altoVentana <= 1100 {
            let plano: Double = DisposicionMapa.altoPlanoColumna(altoContenedor: altoVentana)
            let suma: Double = plano + DisposicionMapa.alturaDeControles + DisposicionMapa.alturaDeLeyenda
                + DisposicionMapa.alturaDeTarjeta + DisposicionMapa.alturaDeBarra + DisposicionMapa.aireVertical
            XCTAssertLessThanOrEqual(suma, altoVentana + 0.001, "cabe todo con \(altoVentana) pt")
            XCTAssertGreaterThanOrEqual(plano, 300)
            XCTAssertLessThanOrEqual(plano, 520)
            altoVentana += 20
        }
        XCTAssertEqual(DisposicionMapa.altoPlanoColumna(altoContenedor: 852), 434, accuracy: 0.001)
        XCTAssertEqual(DisposicionMapa.altoPlanoColumna(altoContenedor: 1000), 520, accuracy: 0.001)
    }

    // MARK: Letra grande (ronda 7, captura de CI con AX5): el mapa se fija solo si sobra el 40 % del alto

    /// Taquilla: la tarjeta de la zona (el único camino a los asientos) cabe completa debajo del plano, sin desplazar.
    func testTaquillaDejaVerElegirAsientosSinDesplazar() {
        XCTAssertTrue(DisposicionMapa.taquilla.ajustesDelPie.tarjetaPrimero)
        XCTAssertTrue(DisposicionMapa.taquilla.ajustesDelPie.plegarLeyendaConZona)
        for alto: Double in [650, 693, 740, 800] {
            let plano: Double = DisposicionMapa.altoPlanoTaquilla(altoContenedor: alto)
            let usado: Double = DisposicionMapa.alturaDeCabeceraTaquilla + plano + DisposicionMapa.alturaDeControles
                + DisposicionMapa.alturaDeTarjeta + DisposicionMapa.aireVertical
            XCTAssertLessThanOrEqual(usado, alto, "alto \(alto)")
            XCTAssertGreaterThanOrEqual(plano, 220, "alto \(alto)")
        }
        // Teléfono chico: el plano no baja de 220 (se desplaza un poco). iPad: nunca más que el de una columna.
        XCTAssertEqual(DisposicionMapa.altoPlanoTaquilla(altoContenedor: 480), 220, accuracy: 0.001)
        XCTAssertEqual(DisposicionMapa.altoPlanoTaquilla(altoContenedor: 1200), 520, accuracy: 0.001)
    }

    /// Con la letra normal (hasta 1.24) NADA cambia: una columna, el plano de `altoPlanoColumna`, tarjeta y leyenda debajo.
    func testConLetraNormalLaDisposicionNoCambia() {
        for escala in [0.82, 0.94, normal, 1.12, 1.24] {
            for alto in [600.0, 667.0, 715.0, 852.0, 932.0] {
                let d: DisposicionMapa = DisposicionMapa.calcular(ancho: 393, alto: alto, claseCompacta: false, escalaLetra: escala)
                XCTAssertEqual(d.modo, .columna, "letra \(escala), alto \(alto)")
                XCTAssertEqual(d.altoPlano ?? 0, DisposicionMapa.altoPlanoColumna(altoContenedor: alto), accuracy: 0.0001)
                XCTAssertFalse(d.controlesEnColumna)
                XCTAssertTrue(d.tarjetaDentro)
                XCTAssertTrue(d.leyendaDentro)
                XCTAssertFalse(d.leyendaPlegada)
            }
        }
    }

    /// Letra de accesibilidad (AX1 a AX5): el mapa NO se fija; entra en el scroll con el resto, ~38 % del alto, sus controles en una
    /// fila debajo y la tarjeta y la leyenda completas bajo ellos.
    func testConLetraDeAccesibilidadElMapaEntraEnElScrollALaMedida() {
        for escala in [1.65, 1.94, 2.35, 2.76, letraMasGrande] {
            for alto in [600.0, 667.0, 715.0, 760.0, 852.0, 932.0] {
                let d: DisposicionMapa = DisposicionMapa.calcular(ancho: 393, alto: alto, claseCompacta: false, escalaLetra: escala)
                XCTAssertEqual(d.modo, .columna, "letra \(escala), alto \(alto)")
                XCTAssertFalse(d.controlesEnColumna)
                XCTAssertTrue(d.tarjetaDentro)
                XCTAssertTrue(d.leyendaDentro)
                XCTAssertFalse(d.leyendaPlegada)
                let plano: Double = d.altoPlano ?? 0
                XCTAssertGreaterThanOrEqual(plano / alto, 0.38 - 0.0001, "mapa moderado: letra \(escala), alto \(alto)")
                XCTAssertLessThanOrEqual(plano / alto, 0.40 + 0.0001, "mapa moderado: letra \(escala), alto \(alto)")
            }
        }
        // El contenedor de un iPhone 16 Pro (852 pt) sin la barra de navegación ronda los 750: ~285 pt de plano.
        XCTAssertEqual(DisposicionMapa.altoPlanoLetraGrande(altoContenedor: 750), 285, accuracy: 0.01)
        XCTAssertEqual(DisposicionMapa.altoPlanoLetraGrande(altoContenedor: 400), 240, accuracy: 0.01)
        XCTAssertEqual(DisposicionMapa.altoPlanoLetraGrande(altoContenedor: 2000), 520, accuracy: 0.01)
    }

    /// El caso de la captura: AX5 en un contenedor de ~750 pt. Con el plano fijo quedaba una rendija de ~25 %; ni con el plano
    /// moderado llegaría al 40 % libre.
    func testElCasoDeAX5DeLaCapturaNoDejaElCuarentaPorCientoLibre() {
        let libre: Double = DisposicionMapa.espacioLibreConPlanoFijo(altoContenedor: 750, escalaLetra: letraMasGrande)
        XCTAssertEqual(libre, 750 - 285 - 16 - 187.58, accuracy: 0.5)
        XCTAssertLessThan(libre / 750, 0.40)
        XCTAssertFalse(DisposicionMapa.fijaElPlano(altoContenedor: 750, escalaLetra: letraMasGrande))
        XCTAssertEqual(DisposicionMapa.alturaDeBarraConLetra(escalaLetra: 1.0), 96, accuracy: 0.0001)
        XCTAssertEqual(DisposicionMapa.alturaDeBarraConLetra(escalaLetra: letraMasGrande), 187.58, accuracy: 0.5)
        XCTAssertLessThanOrEqual(DisposicionMapa.alturaDeBarraConLetra(escalaLetra: 9), 192)
    }

    /// Letra grande sin ser de accesibilidad (1.3 a 1.6): el plano se fija arriba solo si debajo sobra el 40 % del alto.
    func testConLetraGrandeElPlanoSeFijaSoloSiSobraElCuarentaPorCiento() {
        let amplio: DisposicionMapa = DisposicionMapa.calcular(ancho: 393, alto: 852, claseCompacta: false, escalaLetra: letraGrande)
        XCTAssertEqual(amplio.modo, .columnaLetraGrande)
        XCTAssertTrue(amplio.controlesEnColumna)
        XCTAssertTrue(amplio.leyendaPlegada)
        XCTAssertFalse(amplio.tarjetaDentro)
        XCTAssertFalse(amplio.leyendaDentro)
        XCTAssertEqual(amplio.altoPlano ?? 0, 323.76, accuracy: 0.01)
        // Un contenedor corto (iPhone SE con la barra de navegación): no sobra ni el 40 %, el mapa entra en el scroll.
        let corto: DisposicionMapa = DisposicionMapa.calcular(ancho: 375, alto: 600, claseCompacta: false, escalaLetra: letraGrande)
        XCTAssertEqual(corto.modo, .columna)
        XCTAssertEqual(corto.altoPlano ?? 0, 240, accuracy: 0.01)
        XCTAssertTrue(corto.tarjetaDentro)
        XCTAssertFalse(corto.leyendaPlegada)
    }

    // MARK: MAPA-R6-01 y R4-06 (7b) · letra grande: «Elegir asientos» sobre la barra de compra

    /// Letra grande (o de accesibilidad) sin plano fijo, iPhone vertical: la tarjeta de la zona va ANTES del aviso y la leyenda, y con
    /// una zona elegida la leyenda se pliega a una línea. Sin zona se ve completa (no hay tarjeta que dejar sobre la barra).
    func testConLetraGrandeSinPlanoFijoLaTarjetaVaPrimeroYLaLeyendaSePliegaAlElegirZona() {
        let casos: [(escala: Double, alto: Double)] = [(1.35, 600), (1.65, 852), (2.35, 750), (3.12, 750), (3.12, 932)]
        for c in casos {
            let d: DisposicionMapa = DisposicionMapa.calcular(ancho: 393, alto: c.alto, claseCompacta: false, escalaLetra: c.escala)
            let donde: String = "letra \(c.escala), alto \(c.alto)"
            XCTAssertEqual(d.modo, .columna, donde)
            XCTAssertTrue(d.tarjetaDentro, donde)
            XCTAssertTrue(d.leyendaDentro, donde)
            XCTAssertTrue(d.tarjetaPrimero, donde)
            XCTAssertTrue(d.leyendaPlegadaConZona, donde)
            XCTAssertFalse(d.leyendaPlegada, "sin zona la leyenda se ve completa: \(donde)")
            XCTAssertFalse(
                DisposicionMapa.leyendaPlegadaAhora(plegada: d.leyendaPlegada, plegadaConZona: d.leyendaPlegadaConZona, hayZona: false),
                "sin zona: \(donde)"
            )
            XCTAssertTrue(
                DisposicionMapa.leyendaPlegadaAhora(plegada: d.leyendaPlegada, plegadaConZona: d.leyendaPlegadaConZona, hayZona: true),
                "con zona elegida: \(donde)"
            )
        }
    }

    func testLaLeyendaPlegadaAhoraSigueLaTablaDeVerdad() {
        // Plegada siempre (plano fijo con letra grande): con o sin zona.
        XCTAssertTrue(DisposicionMapa.leyendaPlegadaAhora(plegada: true, plegadaConZona: false, hayZona: false))
        XCTAssertTrue(DisposicionMapa.leyendaPlegadaAhora(plegada: true, plegadaConZona: false, hayZona: true))
        // Plegada solo con zona.
        XCTAssertFalse(DisposicionMapa.leyendaPlegadaAhora(plegada: false, plegadaConZona: true, hayZona: false))
        XCTAssertTrue(DisposicionMapa.leyendaPlegadaAhora(plegada: false, plegadaConZona: true, hayZona: true))
        // Nunca plegada (letra normal, iPad).
        XCTAssertFalse(DisposicionMapa.leyendaPlegadaAhora(plegada: false, plegadaConZona: false, hayZona: false))
        XCTAssertFalse(DisposicionMapa.leyendaPlegadaAhora(plegada: false, plegadaConZona: false, hayZona: true))
    }

    /// Con letra normal nada cambia (aviso, leyenda completa y luego la tarjeta); en iPad la tarjeta no se ordena con el aviso;
    /// con el plano fijo la tarjeta ya iba primero y la leyenda plegada; con el teléfono acostado la tarjeta va primero.
    func testElOrdenDeLaTarjetaNoCambiaFueraDeLetraGrandeSinPlanoFijo() {
        for escala in [0.82, normal, 1.24] {
            for alto in [600.0, 852.0] {
                let d: DisposicionMapa = DisposicionMapa.calcular(ancho: 393, alto: alto, claseCompacta: false, escalaLetra: escala)
                XCTAssertEqual(d.modo, .columna, "letra \(escala), alto \(alto)")
                XCTAssertFalse(d.tarjetaPrimero, "letra \(escala), alto \(alto)")
                XCTAssertFalse(d.leyendaPlegadaConZona, "letra \(escala), alto \(alto)")
            }
        }
        let fijo: DisposicionMapa = DisposicionMapa.calcular(ancho: 393, alto: 852, claseCompacta: false, escalaLetra: letraGrande)
        XCTAssertEqual(fijo.modo, .columnaLetraGrande)
        XCTAssertTrue(fijo.tarjetaPrimero)
        XCTAssertTrue(fijo.leyendaPlegada)
        XCTAssertFalse(fijo.leyendaPlegadaConZona)
        let tableta: DisposicionMapa = DisposicionMapa.calcular(ancho: 834, alto: 1194, claseCompacta: false, escalaLetra: normal)
        XCTAssertEqual(tableta.modo, .panelesTableta)
        XCTAssertFalse(tableta.tarjetaPrimero)
        XCTAssertFalse(tableta.leyendaPlegadaConZona)
        let acostado: DisposicionMapa = DisposicionMapa.calcular(ancho: 852, alto: 393, claseCompacta: true, escalaLetra: normal)
        XCTAssertEqual(acostado.modo, .panelesTelefono)
        XCTAssertTrue(acostado.tarjetaPrimero)
        XCTAssertFalse(acostado.leyendaPlegadaConZona)
        XCTAssertFalse(DisposicionMapa.columnaBase.tarjetaPrimero)
        XCTAssertFalse(DisposicionMapa.columnaBase.leyendaPlegadaConZona)
    }

    // MARK: MAPA-R7-01 · las banderas llegan al pie del mapa

    /// MAPA-R7-01: en la captura de CI la ficha de una columna con letra grande llamaba a `MapaDeFicha` sin su disposición (usaba
    /// `.columnaBase`) y la tarjeta seguía después de la leyenda sin plegar. `ajustesDelPie` es lo único que `PieDelMapa` toma de la
    /// disposición: con letra grande o de accesibilidad sin plano fijo trae la tarjeta primero y la leyenda plegable con zona. La
    /// llamada de `EventoDetalleView.cuerpoConMapa` ya no puede olvidarla: `MapaDeFicha.disposicion` no tiene valor por omisión.
    func testConLetraGrandeOAccesibilidadLosAjustesDelPieTraenLaTarjetaPrimeroYLaLeyendaPlegableConZona() {
        let casos: [(escala: Double, alto: Double)] = [(1.35, 600), (1.65, 852), (2.35, 750), (3.12, 750), (3.12, 932)]
        for c in casos {
            let d: DisposicionMapa = DisposicionMapa.calcular(ancho: 393, alto: c.alto, claseCompacta: false, escalaLetra: c.escala)
            let esperado: AjustesDelPieDelMapa = AjustesDelPieDelMapa(
                conTarjeta: true, conLeyenda: true, tarjetaPrimero: true, plegarLeyenda: false, plegarLeyendaConZona: true
            )
            XCTAssertEqual(d.ajustesDelPie, esperado, "letra \(c.escala), alto \(c.alto)")
            XCTAssertNotEqual(d.ajustesDelPie, DisposicionMapa.columnaBase.ajustesDelPie, "letra \(c.escala), alto \(c.alto)")
        }
    }

    /// Con letra normal el pie queda exactamente como antes (la disposición de siempre): iPhone vertical no cambia.
    func testConLetraNormalLosAjustesDelPieSonLosDeLaColumnaBase() {
        let base: AjustesDelPieDelMapa = DisposicionMapa.columnaBase.ajustesDelPie
        XCTAssertEqual(
            base,
            AjustesDelPieDelMapa(
                conTarjeta: true, conLeyenda: true, tarjetaPrimero: false, plegarLeyenda: false, plegarLeyendaConZona: false
            )
        )
        for escala in [0.82, normal, 1.24] {
            for alto in [600.0, 852.0] {
                let d: DisposicionMapa = DisposicionMapa.calcular(ancho: 393, alto: alto, claseCompacta: false, escalaLetra: escala)
                XCTAssertEqual(d.ajustesDelPie, base, "letra \(escala), alto \(alto)")
            }
        }
    }

    /// iPad, teléfono acostado y plano fijo con letra grande: los ajustes siguen lo que ya hacían (la letra de accesibilidad no los
    /// cambia en iPad ni en horizontal).
    func testLosAjustesDelPieEnIPadHorizontalYPlanoFijoNoCambian() {
        for escala in [normal, letraGrande, letraMasGrande] {
            let tableta: DisposicionMapa = DisposicionMapa.calcular(ancho: 834, alto: 1194, claseCompacta: false, escalaLetra: escala)
            XCTAssertEqual(
                tableta.ajustesDelPie,
                AjustesDelPieDelMapa(
                    conTarjeta: false, conLeyenda: true, tarjetaPrimero: false, plegarLeyenda: false, plegarLeyendaConZona: false
                ),
                "iPad, letra \(escala)"
            )
            let acostado: DisposicionMapa = DisposicionMapa.calcular(ancho: 852, alto: 393, claseCompacta: true, escalaLetra: escala)
            XCTAssertEqual(
                acostado.ajustesDelPie,
                AjustesDelPieDelMapa(
                    conTarjeta: false, conLeyenda: false, tarjetaPrimero: true, plegarLeyenda: false, plegarLeyendaConZona: false
                ),
                "iPhone horizontal, letra \(escala)"
            )
        }
        let fijo: DisposicionMapa = DisposicionMapa.calcular(ancho: 393, alto: 852, claseCompacta: false, escalaLetra: letraGrande)
        XCTAssertEqual(
            fijo.ajustesDelPie,
            AjustesDelPieDelMapa(
                conTarjeta: false, conLeyenda: false, tarjetaPrimero: true, plegarLeyenda: true, plegarLeyendaConZona: false
            )
        )
    }

    /// Para cualquier alto y letra grande sin accesibilidad: el modo fijo solo sale con el 40 % libre, y la disposición coincide con
    /// la función pura.
    func testElModoFijoSoloSaleConElEspacioLibreSuficiente() {
        for escala in [1.3, letraGrande, 1.5] {
            var alto: Double = 500
            while alto <= 1000 {
                let d: DisposicionMapa = DisposicionMapa.calcular(ancho: 393, alto: alto, claseCompacta: false, escalaLetra: escala)
                let libre: Double = DisposicionMapa.espacioLibreConPlanoFijo(altoContenedor: alto, escalaLetra: escala)
                if d.modo == .columnaLetraGrande {
                    XCTAssertGreaterThanOrEqual(libre / alto, 0.40 - 0.000001, "letra \(escala), alto \(alto)")
                } else {
                    XCTAssertEqual(d.modo, .columna, "letra \(escala), alto \(alto)")
                    XCTAssertLessThan(libre / alto, 0.40, "letra \(escala), alto \(alto)")
                }
                XCTAssertEqual(d.modo == .columnaLetraGrande, DisposicionMapa.fijaElPlano(altoContenedor: alto, escalaLetra: escala))
                alto += 10
            }
        }
    }

    /// El corte «letra de accesibilidad» de la disposición es el mismo que el del sistema (`isAccessibilitySize`).
    func testLaLetraDeAccesibilidadCoincideConLaDelSistema() {
        for tamano in DynamicTypeSize.allCases {
            let escala: Double = Double(Adaptable.escalaDeLetra(tamano))
            XCTAssertEqual(DisposicionMapa.esLetraDeAccesibilidad(escala), tamano.isAccessibilitySize, "\(tamano)")
        }
    }

    func testIPhoneHorizontalDaTodoElAltoAlPlanoYSusControlesVanAlLado() {
        for escala in [normal, letraGrande, letraMasGrande] {
            let d: DisposicionMapa = DisposicionMapa.calcular(ancho: 852, alto: 393, claseCompacta: true, escalaLetra: escala)
            XCTAssertEqual(d.modo, .panelesTelefono, "letra \(escala)")
            XCTAssertNil(d.altoPlano)
            XCTAssertTrue(d.controlesEnColumna)
            XCTAssertFalse(d.tarjetaDentro)
            XCTAssertFalse(d.leyendaDentro)
            XCTAssertEqual(DisposicionMapa.fraccionDelPlanoEnPanel(altoPanel: 300, modo: d.modo), 1, accuracy: 0.0001)
        }
    }

    func testIPadEnLasDosOrientacionesUsaDosPanelesYElPlanoSeLlevaMasDeSetentaPorCiento() {
        let medidas: [(ancho: Double, alto: Double, panel: Double)] = [
            (834, 1194, 1084),
            (1194, 834, 724),
        ]
        for m in medidas {
            for escala in [normal, letraGrande, letraMasGrande] {
                let d: DisposicionMapa = DisposicionMapa.calcular(ancho: m.ancho, alto: m.alto, claseCompacta: false, escalaLetra: escala)
                XCTAssertEqual(d.modo, .panelesTableta, "\(m.ancho)×\(m.alto), letra \(escala)")
                XCTAssertNil(d.altoPlano)
                XCTAssertFalse(d.tarjetaDentro, "la tarjeta va fija arriba de la lista, no bajo el plano")
                XCTAssertTrue(d.leyendaDentro)
                XCTAssertFalse(d.controlesEnColumna)
                let fraccion: Double = DisposicionMapa.fraccionDelPlanoEnPanel(altoPanel: m.panel, modo: d.modo)
                XCTAssertGreaterThanOrEqual(fraccion, 0.70, "el plano ocupa al menos 70 % en \(m.ancho)×\(m.alto)")
            }
        }
    }

    func testCuandoUnaVentanaPasaAUnaSolaColumna() {
        XCTAssertFalse(DisposicionMapa.dosPaneles(ancho: 599, alto: 900))
        XCTAssertTrue(DisposicionMapa.dosPaneles(ancho: 600, alto: 900))
        XCTAssertTrue(DisposicionMapa.dosPaneles(ancho: 852, alto: 393))
        XCTAssertFalse(DisposicionMapa.dosPaneles(ancho: 393, alto: 852))
        XCTAssertFalse(DisposicionMapa.dosPaneles(ancho: 0, alto: 0))
        // Antes de medir la ventana (0×0) la disposición no se rompe.
        let d: DisposicionMapa = DisposicionMapa.calcular(ancho: 0, alto: 0, claseCompacta: false, escalaLetra: normal)
        XCTAssertEqual(d.modo, .columna)
        XCTAssertEqual(d.altoPlano ?? 0, 300, accuracy: 0.001)
    }
}

// MARK: MAPA-R6-04 · un solo aviso, que cambia con el estado

final class MapaR8AvisoTests: XCTestCase {

    func testElEstadoSaleDeLaZonaYDelAcercamiento() {
        XCTAssertEqual(HintDelMapa.estado(hayZona: false, acercado: false), .sinZona)
        XCTAssertEqual(HintDelMapa.estado(hayZona: true, acercado: false), .zonaElegida)
        XCTAssertEqual(HintDelMapa.estado(hayZona: true, acercado: true), .acercado)
        XCTAssertEqual(HintDelMapa.estado(hayZona: false, acercado: true), .acercado)
    }

    func testCadaEstadoDiceUnaSolaCosa() {
        XCTAssertEqual(
            HintDelMapa.texto(estado: .sinZona, zonaConAsientos: false, hayEleccion: false),
            "Toca una zona del mapa para ver su precio y cuántos quedan."
        )
        XCTAssertEqual(
            HintDelMapa.texto(estado: .zonaElegida, zonaConAsientos: true, hayEleccion: false),
            HintDelMapa.textoZonaConAsientos
        )
        XCTAssertNil(HintDelMapa.texto(estado: .zonaElegida, zonaConAsientos: false, hayEleccion: false))
        // Sin el botón a la vista (taquilla con la tarjeta cerrada) el aviso no lo nombra.
        XCTAssertEqual(
            HintDelMapa.texto(estado: .zonaElegida, zonaConAsientos: true, hayEleccion: false, hayBoton: false),
            HintDelMapa.textoZonaSinBoton
        )
        XCTAssertFalse(HintDelMapa.textoZonaSinBoton.contains("Elegir asientos"))
        XCTAssertEqual(
            HintDelMapa.texto(estado: .acercado, zonaConAsientos: true, hayEleccion: false),
            HintDelMapa.textoAcercado
        )
    }

    func testConAsientosElegidosYaNoHayInstruccion() {
        XCTAssertNil(HintDelMapa.texto(estado: .acercado, zonaConAsientos: true, hayEleccion: true))
        XCTAssertNil(HintDelMapa.texto(estado: .zonaElegida, zonaConAsientos: true, hayEleccion: true))
    }

    func testNingunTextoRepiteOtro() {
        let textos: [String] = [HintDelMapa.textoSinZona, HintDelMapa.textoZonaConAsientos, HintDelMapa.textoAcercado]
        XCTAssertEqual(Set(textos).count, textos.count)
    }
}

// MARK: MAPA-R6-06 y MAPA-R6-08 · lo que dice la tarjeta de la zona

final class MapaR8TarjetaTests: XCTestCase {

    private func zonas() -> MapaZonas {
        ZonasMapa.construir(MapaDePrueba.mapa(), ofertas: [
            MapaDePrueba.oferta("platea-1", "Platea 1", precio: 1227.6, quedan: 12),
            MapaDePrueba.oferta("palco-1", "Palco 1", precio: 3200, quedan: 0, disponible: false),
            MapaDePrueba.oferta("pista", "Pista general", precio: 558, quedan: 300),
        ])
    }

    private func zona(_ slug: String) throws -> ZonaMapa {
        try XCTUnwrap(zonas().zonas.first { (z: ZonaMapa) -> Bool in z.seccion.slug == slug })
    }

    func testUnaZonaConLugaresDicePrecioYCuantosQuedan() throws {
        let platea: ZonaMapa = try zona("platea-1")
        let t: ContenidoDeTarjeta = TarjetaDeZona.contenido(
            zona: platea, indiceAsiento: nil, estadoAsiento: nil, elegido: false, mensaje: nil
        )
        XCTAssertEqual(t.precio, "$1,227.60")
        XCTAssertEqual(t.estado, "12 disponibles")
        XCTAssertFalse(t.esDeAsiento)
    }

    func testUnaZonaAgotadaTambienLlevaSuPrecio() throws {
        let agotada: ZonaMapa = try zona("palco-1")
        XCTAssertTrue(agotada.agotada)
        let t: ContenidoDeTarjeta = TarjetaDeZona.contenido(
            zona: agotada, indiceAsiento: nil, estadoAsiento: nil, elegido: false, mensaje: nil
        )
        XCTAssertEqual(t.precio, "$3,200")
        XCTAssertEqual(t.estado, "Agotada")
        XCTAssertEqual(t.nota, MapaTarjetaReglas.notaAgotada)
    }

    func testElPrecioSiempreEstaCuandoHayOfertaEnCualquierEstado() {
        let z: MapaZonas = zonas()
        for zona in z.zonas where zona.oferta != nil {
            let t: ContenidoDeTarjeta = TarjetaDeZona.contenido(
                zona: zona, indiceAsiento: nil, estadoAsiento: nil, elegido: false, mensaje: "Un aviso cualquiera"
            )
            XCTAssertNotNil(t.precio, "precio en \(zona.seccion.slug)")
        }
    }

    func testUnaZonaSinOfertaNoSeVendeYNoInventaUnPrecio() throws {
        let sinOfertas: MapaZonas = ZonasMapa.construir(MapaDePrueba.mapa(), ofertas: [])
        let pista: ZonaMapa = try XCTUnwrap(sinOfertas.zonas.first { (z: ZonaMapa) -> Bool in z.seccion.slug == "pista" })
        let t: ContenidoDeTarjeta = TarjetaDeZona.contenido(
            zona: pista, indiceAsiento: nil, estadoAsiento: nil, elegido: false, mensaje: nil
        )
        XCTAssertNil(t.precio)
        XCTAssertEqual(t.estado, "Sin boletos a la venta")
    }

    func testLaTarjetaDeUnAsientoHablaDeEseAsientoYNoRepiteLosDemas() throws {
        let platea: ZonaMapa = try zona("platea-1")
        let a: AsientosMapa = try XCTUnwrap(platea.seccion.asientos)
        let t: ContenidoDeTarjeta = TarjetaDeZona.contenido(
            zona: platea, indiceAsiento: 1, estadoAsiento: nil, elegido: true, mensaje: nil
        )
        XCTAssertTrue(t.esDeAsiento)
        XCTAssertEqual(t.titulo, a.descripcion(1))
        XCTAssertEqual(t.estado, "Elegido")
        XCTAssertFalse(t.estado.lowercased().contains("tus asientos"))
        XCTAssertEqual(t.precio, "$1,227.60")
        XCTAssertNotNil(t.subtitulo)
        let libre: ContenidoDeTarjeta = TarjetaDeZona.contenido(
            zona: platea, indiceAsiento: 0, estadoAsiento: .disponible, elegido: false, mensaje: nil
        )
        XCTAssertEqual(libre.estado, "Libre")
    }

    func testUnAvisoReemplazaElEstadoDelAsiento() throws {
        let platea: ZonaMapa = try zona("platea-1")
        let t: ContenidoDeTarjeta = TarjetaDeZona.contenido(
            zona: platea, indiceAsiento: 0, estadoAsiento: nil, elegido: false,
            mensaje: "Máximo 6 asientos por compra."
        )
        XCTAssertEqual(t.estado, "Máximo 6 asientos por compra.")
    }

    private func elegido(_ fila: String, _ numero: Int) -> AsientoElegido {
        AsientoElegido(
            id: "a-\(fila)-\(numero)", ofertaId: "of-platea-1", zona: "Platea", fila: fila, numero: String(numero),
            palco: 0, x: 0, y: 0
        )
    }

    // 2.º arreglo de la ronda 7 (captura del iPad): con D7 y D8 elegidos la tarjeta decía solo «Fila D · Asiento 8».
    func testConDosAsientosElegidosLaTarjetaDiceCuantosYCuales() throws {
        let platea: ZonaMapa = try zona("platea-1")
        let elegidos: [AsientoElegido] = [elegido("C", 7), elegido("C", 8)]
        let t: ContenidoDeTarjeta = TarjetaDeZona.contenido(
            zona: platea, indiceAsiento: 1, estadoAsiento: nil, elegido: true, mensaje: nil, elegidos: elegidos
        )
        XCTAssertTrue(t.esDeAsiento)
        XCTAssertEqual(t.titulo, "2 asientos elegidos")
        // MAPA-R6-08 (7b): la lista de lugares ya la dan los chips «Tus asientos» y la barra; la tarjeta solo cuenta y nombra la zona.
        let lugares: String = TextoBarraMapa.asientosCompactos(elegidos)
        XCTAssertEqual(lugares, "C7, C8")
        XCTAssertEqual(t.subtitulo, ZonasMapa.nombreDeNegocio(platea))
        XCTAssertFalse((t.subtitulo ?? "").contains("C7"))
        XCTAssertFalse((t.subtitulo ?? "").contains("C8"))
        XCTAssertEqual(t.precio, "$1,227.60")
        XCTAssertEqual(t.estado, "por boleto")
        XCTAssertNil(t.nota)
    }

    func testElResumenCuentaTodosLosElegidosSeaCualSeaElUltimoTocado() throws {
        let platea: ZonaMapa = try zona("platea-1")
        let elegidos: [AsientoElegido] = [elegido("C", 7), elegido("C", 8), elegido("C", 9), elegido("D", 7)]
        for indice in [0, 1, 2] {
            let t: ContenidoDeTarjeta = TarjetaDeZona.contenido(
                zona: platea, indiceAsiento: indice, estadoAsiento: nil, elegido: true, mensaje: nil, elegidos: elegidos
            )
            XCTAssertEqual(t.titulo, "4 asientos elegidos", "con el asiento \(indice)")
            // La zona sola: «C7–9, D7» ya está en los chips y en la barra de compra (MAPA-R6-08, 7b).
            XCTAssertEqual(t.subtitulo, ZonasMapa.nombreDeNegocio(platea), "con el asiento \(indice)")
        }
    }

    func testUnSoloAsientoElegidoOUnoSinElegirSigueHablandoDeEseAsiento() throws {
        let platea: ZonaMapa = try zona("platea-1")
        let a: AsientosMapa = try XCTUnwrap(platea.seccion.asientos)
        let uno: ContenidoDeTarjeta = TarjetaDeZona.contenido(
            zona: platea, indiceAsiento: 1, estadoAsiento: nil, elegido: true, mensaje: nil, elegidos: [elegido("C", 7)]
        )
        XCTAssertEqual(uno.titulo, a.descripcion(1))
        XCTAssertEqual(uno.estado, "Elegido")
        // Un asiento libre que se toca con otros dos elegidos: la tarjeta habla de ESE asiento libre.
        let libre: ContenidoDeTarjeta = TarjetaDeZona.contenido(
            zona: platea, indiceAsiento: 3, estadoAsiento: .disponible, elegido: false, mensaje: nil,
            elegidos: [elegido("C", 7), elegido("C", 8)]
        )
        XCTAssertEqual(libre.titulo, a.descripcion(3))
        XCTAssertEqual(libre.estado, "Libre")
    }

    func testElAvisoDeMaximoSiguePorEncimaDelResumen() throws {
        let platea: ZonaMapa = try zona("platea-1")
        let t: ContenidoDeTarjeta = TarjetaDeZona.contenido(
            zona: platea, indiceAsiento: 1, estadoAsiento: nil, elegido: true, mensaje: "Máximo 2 asientos por compra.",
            elegidos: [elegido("C", 7), elegido("C", 8)]
        )
        XCTAssertEqual(t.estado, "Máximo 2 asientos por compra.")
        XCTAssertNotEqual(t.titulo, "2 asientos elegidos")
    }
}

// MARK: MAPA-R3-08, MAPA-R6-08 y MAPA-R6-11 · leyenda y color de zona

final class MapaR8LeyendaYColorTests: XCTestCase {

    func testLaLeyendaSoloExplicaLoQueSeVe() {
        XCTAssertEqual(LeyendaDelMapa.estadosDeAsiento(conAsientos: false, acercado: true, hayEleccion: true), [])
        XCTAssertEqual(LeyendaDelMapa.estadosDeAsiento(conAsientos: true, acercado: false, hayEleccion: false), [])
        XCTAssertEqual(
            LeyendaDelMapa.estadosDeAsiento(conAsientos: true, acercado: true, hayEleccion: false), [.ocupado, .apartado]
        )
        XCTAssertEqual(
            LeyendaDelMapa.estadosDeAsiento(conAsientos: true, acercado: true, hayEleccion: true),
            [.ocupado, .apartado, .elegido]
        )
    }

    func testTuEleccionNoSaleSinNingunaEleccion() {
        for acercado in [true, false] {
            let lista: [EstadoVisualAsiento] = LeyendaDelMapa.estadosDeAsiento(conAsientos: true, acercado: acercado, hayEleccion: false)
            XCTAssertFalse(lista.contains(.elegido))
        }
        XCTAssertEqual(LeyendaDelMapa.estadosDeAsiento(conAsientos: true, acercado: false, hayEleccion: true), [.elegido])
    }

    func testLasEtiquetasSonLasDeSiempre() {
        XCTAssertEqual(LeyendaDelMapa.etiqueta(.ocupado), "Ocupado")
        XCTAssertEqual(LeyendaDelMapa.etiqueta(.apartado), "Apartado")
        XCTAssertEqual(LeyendaDelMapa.etiqueta(.elegido), "Tu elección")
        XCTAssertEqual(LeyendaDelMapa.etiqueta(.libre), "Libre")
    }

    func testElPuntoDeLaListaEsElMismoColorQueElMapa() throws {
        let zonas: MapaZonas = ZonasMapa.construir(MapaDePrueba.mapa(), ofertas: [
            MapaDePrueba.oferta("platea-1", "Platea 1", precio: 1227.6, quedan: 12),
            MapaDePrueba.oferta("palco-1", "Palco 1", precio: 3200, quedan: 0, disponible: false),
            MapaDePrueba.oferta("pista", "Pista general", precio: 558, quedan: 300),
        ])
        let platea: ZonaMapa = try XCTUnwrap(zonas.zonas.first { (z: ZonaMapa) -> Bool in z.seccion.slug == "platea-1" })
        let color: UInt32 = try XCTUnwrap(zonas.colorDeZona(ofertaId: "of-platea-1"))
        XCTAssertEqual(color, zonas.tramos[platea.tramo].color)
        let pista: UInt32 = try XCTUnwrap(zonas.colorDeZona(ofertaId: "of-pista"))
        XCTAssertNotEqual(color, pista, "dos tramos de precio, dos colores")
        // Una zona agotada se pinta en gris con rayas: no tiene color de tramo.
        XCTAssertNil(zonas.colorDeZona(ofertaId: "of-palco-1"))
        XCTAssertNil(zonas.colorDeZona(ofertaId: nil))
        XCTAssertNil(zonas.colorDeZona(ofertaId: "no-existe"))
    }
}

// MARK: MAPA-R6-09, MAPA-R6-12 y MAPA-R6-01 · escenario, zona agotada tocada y zona a la vista

final class MapaR8EscenarioYZonaTests: XCTestCase {

    func testConElEscenarioFueraArribaElIndicadorVaPegadoAlBordeDeArriba() {
        let p: PuestoIndicadorEscenario = IndicadorDeEscenario.puesto(
            cx: 196, cy: -400, marcoAncho: 393, marcoAlto: 300, ancho: 110, alto: 22
        )
        XCTAssertTrue(p.senala)
        XCTAssertEqual(p.x, 196, accuracy: 0.0001)
        XCTAssertEqual(p.y, IndicadorDeEscenario.margen + 11, accuracy: 0.0001)
        XCTAssertEqual(p.giro, 0, accuracy: 0.5)
    }

    func testConElEscenarioFueraALaIzquierdaLaFlechaApuntaALaIzquierda() {
        let p: PuestoIndicadorEscenario = IndicadorDeEscenario.puesto(
            cx: -300, cy: 150, marcoAncho: 393, marcoAlto: 300, ancho: 110, alto: 22
        )
        XCTAssertTrue(p.senala)
        XCTAssertEqual(p.x, IndicadorDeEscenario.margen + 55, accuracy: 0.0001)
        XCTAssertEqual(p.giro, -90, accuracy: 0.5)
    }

    func testElIndicadorNuncaSeSaleDelMarco() {
        let casos: [(cx: Double, cy: Double)] = [(-900, -900), (1500, -50), (200, 900), (900, 900), (-5, 150)]
        for c in casos {
            let p: PuestoIndicadorEscenario = IndicadorDeEscenario.puesto(
                cx: c.cx, cy: c.cy, marcoAncho: 393, marcoAlto: 300, ancho: 110, alto: 22
            )
            XCTAssertGreaterThanOrEqual(p.x - 55, 0, "izquierda con \(c)")
            XCTAssertLessThanOrEqual(p.x + 55, 393, "derecha con \(c)")
            XCTAssertGreaterThanOrEqual(p.y - 11, 0, "arriba con \(c)")
            XCTAssertLessThanOrEqual(p.y + 11, 300, "abajo con \(c)")
        }
    }

    func testConElEscenarioALaVistaElIndicadorNoSenala() {
        let p: PuestoIndicadorEscenario = IndicadorDeEscenario.puesto(
            cx: 200, cy: 100, marcoAncho: 393, marcoAlto: 300, ancho: 110, alto: 22
        )
        XCTAssertFalse(p.senala)
        XCTAssertEqual(p.x, 200, accuracy: 0.0001)
        XCTAssertEqual(p.y, 100, accuracy: 0.0001)
    }

    func testUnaZonaAgotadaTocadaSeResaltaYUnaElegidaNo() {
        XCTAssertTrue(ResaltoDeZona.agotadaTocada(indice: 2, zonaPastilla: 2, zonaElegida: -1, agotada: true))
        XCTAssertFalse(ResaltoDeZona.agotadaTocada(indice: 2, zonaPastilla: 2, zonaElegida: 2, agotada: true))
        XCTAssertFalse(ResaltoDeZona.agotadaTocada(indice: 2, zonaPastilla: 2, zonaElegida: -1, agotada: false))
        XCTAssertFalse(ResaltoDeZona.agotadaTocada(indice: 1, zonaPastilla: 2, zonaElegida: -1, agotada: true))
    }

    func testUnaZonaCortadaEnElBordeSeCentraAlTocarla() {
        let zona = LimitesMapa(minX: 100, minY: 100, maxX: 200, maxY: 200)
        let centrada = Camara(escala: 1, cx: 150, cy: 150)
        XCTAssertTrue(VisibilidadDeZona.cabeEnMarco(zona, camara: centrada, ancho: 300, alto: 300, margen: 8))
        let corrida = Camara(escala: 1, cx: 250, cy: 150)
        XCTAssertFalse(VisibilidadDeZona.cabeEnMarco(zona, camara: corrida, ancho: 300, alto: 300, margen: 8))
        let muyCerca = Camara(escala: 4, cx: 150, cy: 150)
        XCTAssertFalse(VisibilidadDeZona.cabeEnMarco(zona, camara: muyCerca, ancho: 300, alto: 300, margen: 8))
    }
}

// MARK: MAPA-R6-03 · «Elegir asientos» en el control del mapa

@MainActor
final class MapaR8ControlTests: XCTestCase {

    private func platea(_ zonas: MapaZonas) throws -> ZonaMapa {
        try XCTUnwrap(zonas.zonas.first { (z: ZonaMapa) -> Bool in z.seccion.slug == "platea-1" })
    }

    func testElegirAsientosEncuadraTodosLosAsientosDeLaZonaEnUnIPadVertical() throws {
        let mapa: MapaRecinto = MapaDePrueba.mapa()
        let zonas: MapaZonas = ZonasMapa.construir(mapa, ofertas: [
            MapaDePrueba.oferta("platea-1", "Platea 1", precio: 1227.6, quedan: 12),
        ])
        let zona: ZonaMapa = try platea(zonas)
        let control = ControlMapa(mapa: mapa)
        control.reducido = true
        control.medir(CGSize(width: 393, height: 930))
        XCTAssertNil(control.escalaDeModo)
        control.volarAAsientos(zona)
        let cam: Camara = try XCTUnwrap(control.camara)
        XCTAssertNotNil(control.escalaDeModo)
        XCTAssertTrue(control.modoDeAsientos)
        XCTAssertTrue(control.asientosTocables)
        let a: AsientosMapa = try XCTUnwrap(zona.seccion.asientos)
        let carril: Double = CarrilesDeFila.ancho
        for k in 0..<a.cantidad {
            let px: Double = CamaraMapa.mundoAPantallaX(cam, a.xs[k], ancho: 393)
            let py: Double = CamaraMapa.mundoAPantallaY(cam, a.ys[k], alto: 930)
            XCTAssertGreaterThanOrEqual(px, carril, "el asiento \(a.descripcion(k)) no queda debajo del carril izquierdo")
            XCTAssertLessThanOrEqual(px, 393 - carril, "el asiento \(a.descripcion(k)) no queda debajo del carril derecho")
            XCTAssertGreaterThanOrEqual(py, 0)
            XCTAssertLessThanOrEqual(py, 930)
        }
        XCTAssertGreaterThanOrEqual(cam.escala * mapa.pasoAsiento, 14)
    }

    func testVerTodoYElegirUnaZonaSalenDelModoDeAsientos() throws {
        let mapa: MapaRecinto = MapaDePrueba.mapa()
        let zonas: MapaZonas = ZonasMapa.construir(mapa, ofertas: [
            MapaDePrueba.oferta("platea-1", "Platea 1", precio: 1227.6, quedan: 12),
        ])
        let zona: ZonaMapa = try platea(zonas)
        let control = ControlMapa(mapa: mapa)
        control.reducido = true
        control.medir(CGSize(width: 393, height: 930))
        control.volarAAsientos(zona)
        XCTAssertNotNil(control.escalaDeModo)
        control.verTodo()
        XCTAssertNil(control.escalaDeModo)
        XCTAssertFalse(control.modoDeAsientos)
        control.volarAAsientos(zona)
        control.volarAZona(zona)
        XCTAssertNil(control.escalaDeModo)
    }

    func testAlejarMuchoSaleDelModoDeAsientos() throws {
        let mapa: MapaRecinto = MapaDePrueba.mapa()
        let zonas: MapaZonas = ZonasMapa.construir(mapa, ofertas: [
            MapaDePrueba.oferta("platea-1", "Platea 1", precio: 1227.6, quedan: 12),
        ])
        let zona: ZonaMapa = try platea(zonas)
        let control = ControlMapa(mapa: mapa)
        control.reducido = true
        control.medir(CGSize(width: 393, height: 930))
        control.volarAAsientos(zona)
        control.acercar(1 / 1.8)
        control.acercar(1 / 1.8)
        XCTAssertNil(control.escalaDeModo)
    }
}

// MARK: MAPA-R7-09 (2.º arreglo) · la franja de la píldora «ESCENARIO»

final class MapaR8FranjaDelEscenarioTests: XCTestCase {

    private let zooms: [Double] = [1, 2.5, 6]

    /// Cámaras en un plano: la del recinto completo, centradas en el escenario y desplazadas arriba y abajo del recinto, con cada zoom.
    private func camaras(_ mapa: MapaRecinto, ancho: Double, alto: Double) -> [(nombre: String, camara: Camara)] {
        let enc: Camara = CamaraMapa.encuadre(mapa.limites, ancho: ancho, alto: alto)
        var lista: [(nombre: String, camara: Camara)] = []
        for z in zooms {
            let escala: Double = enc.escala * z
            lista.append(("centro zoom \(z)", Camara(escala: escala, cx: enc.cx, cy: enc.cy)))
            lista.append(("arriba zoom \(z)", Camara(escala: escala, cx: enc.cx, cy: mapa.limites.minY)))
            lista.append(("abajo zoom \(z)", Camara(escala: escala, cx: enc.cx, cy: mapa.limites.maxY)))
            lista.append(("izquierda zoom \(z)", Camara(escala: escala, cx: mapa.limites.minX, cy: enc.cy)))
            lista.append(("derecha zoom \(z)", Camara(escala: escala, cx: mapa.limites.maxX, cy: enc.cy)))
            if let e = mapa.escenario {
                lista.append(("escenario zoom \(z)", Camara(escala: escala, cx: e.cx, cy: e.cy)))
            }
        }
        return lista
    }

    func testConElRecintoCompletoElEscenarioSeVeYNoHayFranja() {
        let mapa: MapaRecinto = MapaDePrueba.mapa()
        for plano in planosDePrueba {
            let enc: Camara = CamaraMapa.encuadre(mapa.limites, ancho: plano.ancho, alto: plano.alto)
            XCTAssertFalse(
                FranjaDelEscenario.activa(escenario: mapa.escenario?.limitesMundo, camara: enc, marcoAncho: plano.ancho, marcoAlto: plano.alto),
                "sin franja con el recinto completo en \(plano.nombre)"
            )
        }
    }

    func testAcercadoAlFondoDelRecintoElEscenarioSaleYHayFranja() {
        let mapa: MapaRecinto = MapaDePrueba.mapa()
        for plano in planosDePrueba {
            let enc: Camara = CamaraMapa.encuadre(mapa.limites, ancho: plano.ancho, alto: plano.alto)
            // Con zoom 1 un plano muy alto (iPad vertical) todavía ve el escenario desde el fondo: la prueba es de acercar.
            for z in zooms where z > 1 {
                let cam = Camara(escala: enc.escala * z, cx: enc.cx, cy: mapa.limites.maxY)
                XCTAssertTrue(
                    FranjaDelEscenario.activa(escenario: mapa.escenario?.limitesMundo, camara: cam, marcoAncho: plano.ancho, marcoAlto: plano.alto),
                    "franja en \(plano.nombre) con zoom \(z) abajo"
                )
            }
        }
    }

    func testCentradoEnElEscenarioNuncaHayFranja() {
        let mapa: MapaRecinto = MapaDePrueba.mapa()
        guard let e = mapa.escenario else { return XCTFail("el mapa de prueba tiene escenario") }
        for plano in planosDePrueba {
            let enc: Camara = CamaraMapa.encuadre(mapa.limites, ancho: plano.ancho, alto: plano.alto)
            for z in zooms {
                let cam = Camara(escala: enc.escala * z, cx: e.cx, cy: e.cy)
                XCTAssertFalse(
                    FranjaDelEscenario.activa(escenario: e.limitesMundo, camara: cam, marcoAncho: plano.ancho, marcoAlto: plano.alto),
                    "el chip «Escenario» deja el escenario a la vista en \(plano.nombre) con zoom \(z)"
                )
            }
        }
    }

    func testLaFranjaYElContenidoNuncaSeCruzanConNingunZoomNiDesplazamiento() {
        let mapa: MapaRecinto = MapaDePrueba.mapa()
        for plano in planosDePrueba {
            for caso in camaras(mapa, ancho: plano.ancho, alto: plano.alto) {
                let activa: Bool = FranjaDelEscenario.activa(
                    escenario: mapa.escenario?.limitesMundo, camara: caso.camara, marcoAncho: plano.ancho, marcoAlto: plano.alto
                )
                let franja: CGRect = FranjaDelEscenario.franja(marcoAncho: plano.ancho, activa: activa)
                let contenido: CGRect = FranjaDelEscenario.contenido(marcoAncho: plano.ancho, marcoAlto: plano.alto, activa: activa)
                let donde: String = "\(plano.nombre), \(caso.nombre)"
                XCTAssertLessThanOrEqual(franja.maxY, contenido.minY, "la franja termina donde empieza el mapa: \(donde)")
                XCTAssertEqual(franja.height + contenido.height, plano.alto, accuracy: 0.0001, "juntos llenan el marco: \(donde)")
                XCTAssertEqual(franja.width, plano.ancho, accuracy: 0.0001)
                XCTAssertEqual(contenido.width, plano.ancho, accuracy: 0.0001)
                XCTAssertEqual(franja.minY, 0, accuracy: 0.0001)
                if activa {
                    XCTAssertEqual(franja.height, FranjaDelEscenario.altoDeLaFranja, accuracy: 0.0001, donde)
                    XCTAssertEqual(contenido.minY, FranjaDelEscenario.altoDeLaFranja, accuracy: 0.0001, donde)
                } else {
                    // Con el escenario a la vista el mapa se ve como siempre: todo el marco y ninguna franja.
                    XCTAssertEqual(franja.height, 0, accuracy: 0.0001, donde)
                    XCTAssertEqual(contenido, CGRect(x: 0, y: 0, width: plano.ancho, height: plano.alto), donde)
                }
            }
        }
    }

    /// Antes (MAPA-R6-09, 7b) bastaba con que el escenario TOCARA el marco; ahora debe verse lo bastante: el 60 % de su ancho y, de
    /// su alto, el 60 % o lo que mide una píldora (28 pt) lo que sea menos. El oráculo cuenta en el mundo del mapa con el rectángulo
    /// visible de la cámara y con los números escritos a mano (0.6 y 28), no con las funciones de la franja.
    func testHayFranjaExactamenteCuandoElEscenarioNoSeVeLoSuficiente() {
        let mapa: MapaRecinto = MapaDePrueba.mapa()
        guard let e = mapa.escenario else { return XCTFail("el mapa de prueba tiene escenario") }
        let l: LimitesMapa = e.limitesMundo
        for plano in planosDePrueba {
            for caso in camaras(mapa, ancho: plano.ancho, alto: plano.alto) {
                let v: LimitesMapa = CamaraMapa.rectVisible(caso.camara, ancho: plano.ancho, alto: plano.alto)
                let esc: Double = caso.camara.escala
                let toca: Bool = l.maxX >= v.minX && l.minX <= v.maxX && l.maxY >= v.minY && l.minY <= v.maxY
                let anchoPx: Double = (l.maxX - l.minX) * esc
                let altoPx: Double = (l.maxY - l.minY) * esc
                let visibleX: Double = (min(l.maxX, v.maxX) - max(l.minX, v.minX)) * esc
                let visibleY: Double = (min(l.maxY, v.maxY) - max(l.minY, v.minY)) * esc
                let requeridoX: Double = 0.6 * min(anchoPx, plano.ancho)
                let requeridoY: Double = min(0.6 * min(altoPx, plano.alto), 28)
                // Un caso que cae justo sobre el umbral se salta: el redondeo del doble no es lo que se prueba.
                if toca && (abs(visibleX - requeridoX) < 0.01 || abs(visibleY - requeridoY) < 0.01) { continue }
                let seVe: Bool = toca && visibleX >= requeridoX && visibleY >= requeridoY
                let activa: Bool = FranjaDelEscenario.activa(
                    escenario: l, camara: caso.camara, marcoAncho: plano.ancho, marcoAlto: plano.alto
                )
                XCTAssertEqual(activa, !seVe, "\(plano.nombre), \(caso.nombre)")
            }
        }
    }

    // MAPA-R6-09 y R4-05 (7b): una rendija del escenario no es «escenario a la vista» (iPad horizontal con asientos elegidos).

    private let marcoRendija: (ancho: Double, alto: Double) = (400, 300)

    /// Una cámara con `escala` y el centro vertical tal que el borde de abajo del escenario de prueba (y = 80) cae en `bordeAbajo`
    /// de la pantalla; a lo ancho el escenario (x 100 a 300) queda centrado en el marco de 400.
    private func camaraConElBordeDeAbajoEn(_ bordeAbajo: Double, escala: Double) -> Camara {
        let cy: Double = 80 + (marcoRendija.alto / 2 - bordeAbajo) / escala
        return Camara(escala: escala, cx: 200, cy: cy)
    }

    private func hayFranja(_ camara: Camara, marco: (ancho: Double, alto: Double)) -> Bool {
        FranjaDelEscenario.activa(
            escenario: MapaDePrueba.mapa().escenario?.limitesMundo, camara: camara, marcoAncho: marco.ancho, marcoAlto: marco.alto
        )
    }

    func testUnaRendijaDeOchoPuntosDelEscenarioNoLoDaPorVisto() {
        let cam: Camara = camaraConElBordeDeAbajoEn(8, escala: 2)
        // La preparación: el escenario mide 120 pt de alto y solo asoman 8 por arriba del marco.
        XCTAssertEqual(CamaraMapa.mundoAPantallaY(cam, 80, alto: marcoRendija.alto), 8, accuracy: 0.0001)
        XCTAssertEqual(CamaraMapa.mundoAPantallaY(cam, 20, alto: marcoRendija.alto), -112, accuracy: 0.0001)
        XCTAssertTrue(hayFranja(cam, marco: marcoRendija), "8 pt de borde sin texto: va la franja con su píldora")
    }

    func testConElEscenarioEnteroNoHayFranja() {
        let cam: Camara = Camara(escala: 2, cx: 200, cy: 50)
        XCTAssertEqual(CamaraMapa.mundoAPantallaY(cam, 20, alto: marcoRendija.alto), 90, accuracy: 0.0001)
        XCTAssertEqual(CamaraMapa.mundoAPantallaY(cam, 80, alto: marcoRendija.alto), 210, accuracy: 0.0001)
        XCTAssertFalse(hayFranja(cam, marco: marcoRendija))
    }

    /// El escenario mide 120 pt en pantalla: con una píldora de alto a la vista (28 pt) ya cabe la placa «ESCENARIO» y no hace falta franja.
    func testUnEscenarioAltoBastaConVerLoQueMideLaPildora() {
        XCTAssertEqual(FranjaDelEscenario.altoMinimoVisible, 28, accuracy: 0.0001)
        let justo: Camara = camaraConElBordeDeAbajoEn(FranjaDelEscenario.altoMinimoVisible, escala: 2)
        XCTAssertFalse(hayFranja(justo, marco: marcoRendija), "28 pt a la vista: la placa cabe")
        let casi: Camara = camaraConElBordeDeAbajoEn(FranjaDelEscenario.altoMinimoVisible - 1, escala: 2)
        XCTAssertTrue(hayFranja(casi, marco: marcoRendija), "27 pt: ya no cabe la píldora")
        // Con la mitad del escenario visible (60 pt de 120) tampoco hay franja.
        let mitad: Camara = camaraConElBordeDeAbajoEn(60, escala: 2)
        XCTAssertFalse(hayFranja(mitad, marco: marcoRendija))
    }

    /// Un escenario bajo (30 pt en pantalla): manda el 60 % de su alto (18 pt), que es menos que una píldora.
    func testUnEscenarioBajoNecesitaVerElSesentaPorCientoDeSuAlto() {
        let bajo17: Camara = camaraConElBordeDeAbajoEn(17, escala: 0.5)
        XCTAssertEqual(CamaraMapa.mundoAPantallaY(bajo17, 20, alto: marcoRendija.alto), -13, accuracy: 0.0001)
        XCTAssertTrue(hayFranja(bajo17, marco: marcoRendija), "17 de 30 pt es menos del 60 %")
        let bajo19: Camara = camaraConElBordeDeAbajoEn(19, escala: 0.5)
        XCTAssertFalse(hayFranja(bajo19, marco: marcoRendija), "19 de 30 pt pasa del 60 %")
        XCTAssertEqual(FranjaDelEscenario.altoVisibleRequerido(altoEscenario: 30, marcoAlto: 300), 18, accuracy: 0.0001)
        XCTAssertEqual(FranjaDelEscenario.altoVisibleRequerido(altoEscenario: 120, marcoAlto: 300), 28, accuracy: 0.0001)
        // Un escenario más alto que el marco: manda el 60 % del marco, y no pasa de la píldora.
        XCTAssertEqual(FranjaDelEscenario.altoVisibleRequerido(altoEscenario: 900, marcoAlto: 20), 12, accuracy: 0.0001)
        XCTAssertEqual(FranjaDelEscenario.altoVisibleRequerido(altoEscenario: 900, marcoAlto: 300), 28, accuracy: 0.0001)
    }

    /// A lo ancho cuenta igual: con solo una rendija del escenario por un lado del marco, va la franja.
    func testUnaRendijaDeLadoTampocoLoDaPorVisto() {
        // El borde izquierdo del escenario (x = 100) cae a 392 pt de 400: asoman 8 pt por la derecha.
        let derecha: Camara = Camara(escala: 2, cx: 4, cy: 50)
        XCTAssertEqual(CamaraMapa.mundoAPantallaX(derecha, 100, ancho: marcoRendija.ancho), 392, accuracy: 0.0001)
        XCTAssertTrue(hayFranja(derecha, marco: marcoRendija))
        // El 60 % del ancho (240 de 400 pt) ya se cuenta como visto.
        XCTAssertEqual(FranjaDelEscenario.anchoVisibleRequerido(anchoEscenario: 400, marcoAncho: 400), 240, accuracy: 0.0001)
        // Con el borde izquierdo en x = 170 asoman 230 de los 240 pt que hacen falta (franja); en x = 150 asoman 250 y ya no.
        let casi: Camara = Camara(escala: 2, cx: 115, cy: 50)
        XCTAssertEqual(CamaraMapa.mundoAPantallaX(casi, 100, ancho: marcoRendija.ancho), 170, accuracy: 0.0001)
        XCTAssertTrue(hayFranja(casi, marco: marcoRendija))
        let suficiente: Camara = Camara(escala: 2, cx: 125, cy: 50)
        XCTAssertEqual(CamaraMapa.mundoAPantallaX(suficiente, 100, ancho: marcoRendija.ancho), 150, accuracy: 0.0001)
        XCTAssertFalse(hayFranja(suficiente, marco: marcoRendija))
    }

    /// Un escenario más grande que el marco (muy acercado y centrado en él) llena el marco: se ve, sin franja; solo con una rendija
    /// de su lado más lejano habría franja.
    func testUnEscenarioMasGrandeQueElMarcoSeVeSiLlenaElMarco() {
        let marco: (ancho: Double, alto: Double) = (100, 100)
        let centrado: Camara = Camara(escala: 6, cx: 200, cy: 50)
        XCTAssertFalse(hayFranja(centrado, marco: marco))
        // El borde derecho del escenario (x = 300) cae a 20 pt del marco de 100: solo asoman 20 de los 60 que hacen falta.
        let rendija: Camara = Camara(escala: 6, cx: 305, cy: 50)
        XCTAssertEqual(CamaraMapa.mundoAPantallaX(rendija, 300, ancho: marco.ancho), 20, accuracy: 0.0001)
        XCTAssertTrue(hayFranja(rendija, marco: marco))
    }

    func testElEscenarioFueraDelMarcoSigueTeniendoFranja() {
        // El borde de abajo del escenario justo en y = 0 y más arriba: nada que ver.
        XCTAssertTrue(hayFranja(camaraConElBordeDeAbajoEn(0, escala: 2), marco: marcoRendija))
        XCTAssertTrue(hayFranja(camaraConElBordeDeAbajoEn(-40, escala: 2), marco: marcoRendija))
    }

    func testSinEscenarioNuncaHayFranja() {
        XCTAssertFalse(FranjaDelEscenario.activa(
            escenario: nil, camara: Camara(escala: 2, cx: 100, cy: 100), marcoAncho: 361, marcoAlto: 300
        ))
        XCTAssertFalse(FranjaDelEscenario.activa(
            escenario: LimitesMapa(minX: 0, minY: 0, maxX: 10, maxY: 10), camara: Camara(escala: 2, cx: 5, cy: 5),
            marcoAncho: 0, marcoAlto: 0
        ))
    }

    func testLaPildoraSiempreQuedaDentroDeLaFranjaYNuncaSobreElMapa() {
        let franja: CGRect = FranjaDelEscenario.franja(marcoAncho: 361, activa: true)
        let contenido: CGRect = FranjaDelEscenario.contenido(marcoAncho: 361, marcoAlto: 300, activa: true)
        let ancho: Double = 130
        let alto: Double = FranjaDelEscenario.altoDeLaPildora(altoDeTexto: 15)
        let escenarios: [(cx: Double, cy: Double)] = [
            (180, -400), (-900, -900), (1500, -50), (180, 900), (900, 900), (-5, 150), (180, 150),
        ]
        for c in escenarios {
            let p: PuestoIndicadorEscenario = FranjaDelEscenario.puestoDeLaPildora(
                cx: c.cx, cy: c.cy, marcoAncho: 361, marcoAlto: 300, ancho: ancho, alto: alto
            )
            let caja = CGRect(x: p.x - ancho / 2, y: p.y - alto / 2, width: ancho, height: alto)
            XCTAssertGreaterThanOrEqual(caja.minY, franja.minY, "arriba con \(c)")
            XCTAssertLessThanOrEqual(caja.maxY, franja.maxY, "abajo con \(c)")
            XCTAssertLessThanOrEqual(caja.maxY, contenido.minY, "la píldora no toca el mapa con \(c)")
            XCTAssertGreaterThanOrEqual(caja.minX, 0, "izquierda con \(c)")
            XCTAssertLessThanOrEqual(caja.maxX, 361, "derecha con \(c)")
            XCTAssertTrue(p.senala)
        }
    }

    func testLaFlechaDeLaPildoraApuntaHaciaDondeQuedoElEscenario() {
        let arriba: PuestoIndicadorEscenario = FranjaDelEscenario.puestoDeLaPildora(
            cx: 180, cy: -400, marcoAncho: 361, marcoAlto: 300, ancho: 130, alto: 21
        )
        XCTAssertEqual(arriba.giro, 0, accuracy: 0.5)
        XCTAssertEqual(arriba.y, FranjaDelEscenario.altoDeLaFranja / 2, accuracy: 0.0001)
        let izquierda: PuestoIndicadorEscenario = FranjaDelEscenario.puestoDeLaPildora(
            cx: -300, cy: 150, marcoAncho: 361, marcoAlto: 300, ancho: 130, alto: 21
        )
        XCTAssertEqual(izquierda.giro, -90, accuracy: 0.5)
        XCTAssertEqual(izquierda.x, IndicadorDeEscenario.margen + 65, accuracy: 0.0001)
    }

    func testLaPildoraCabeEnLaFranjaConLaLetraMasGrandeDelMapa() {
        // El texto mide 12 pt por hasta ×1.3 de escala de letra (tope del mapa) y un renglón de ~1.2 veces el cuerpo.
        let altoDeTexto: Double = 12 * 1.3 * 1.2
        XCTAssertTrue(FranjaDelEscenario.cabeLaPildora(alto: FranjaDelEscenario.altoDeLaPildora(altoDeTexto: altoDeTexto)))
        XCTAssertFalse(FranjaDelEscenario.cabeLaPildora(alto: FranjaDelEscenario.altoDeLaFranja))
    }

    func testUnToqueEnLaFranjaNoEligeNadaPeroSoloCuandoLaHay() {
        XCTAssertTrue(FranjaDelEscenario.enLaFranja(y: 0, activa: true))
        XCTAssertTrue(FranjaDelEscenario.enLaFranja(y: FranjaDelEscenario.altoDeLaFranja - 0.5, activa: true))
        XCTAssertFalse(FranjaDelEscenario.enLaFranja(y: FranjaDelEscenario.altoDeLaFranja, activa: true))
        XCTAssertFalse(FranjaDelEscenario.enLaFranja(y: 5, activa: false))
        XCTAssertEqual(FranjaDelEscenario.tope(activa: false), 0)
        XCTAssertEqual(FranjaDelEscenario.tope(activa: true), FranjaDelEscenario.altoDeLaFranja)
    }

    // «Elegir asientos» con franja: la primera fila de la zona no cae debajo de ella.

    func testElMargenSuperiorDejaLaPrimeraFilaDebajoDeLaFranja() throws {
        let a = asientosSinteticos(porFila: 14, filas: 5)
        let l: LimitesMapa = try XCTUnwrap(EncuadreAsientos.limites(xs: a.xs, ys: a.ys, paso: 22))
        let alto: Double = 200
        let sin: EncuadreDeAsientos = EncuadreAsientos.camara(
            asientos: l, pasoAsiento: 22, ancho: 361, alto: alto, carril: CarrilesDeFila.ancho, escalaMin: 0.1, escalaMax: 10
        )
        let con: EncuadreDeAsientos = EncuadreAsientos.camara(
            asientos: l, pasoAsiento: 22, ancho: 361, alto: alto, carril: CarrilesDeFila.ancho, escalaMin: 0.1, escalaMax: 10,
            margenSuperior: FranjaDelEscenario.altoDeLaFranja
        )
        // Sin margen la fila de arriba quedaba bajo la franja (es el defecto de la captura)…
        XCTAssertLessThan(CamaraMapa.mundoAPantallaY(sin.camara, l.minY, alto: alto), FranjaDelEscenario.altoDeLaFranja)
        // …con margen queda debajo de ella y la zona sigue entera en lo que resta del marco.
        XCTAssertGreaterThanOrEqual(CamaraMapa.mundoAPantallaY(con.camara, l.minY, alto: alto), FranjaDelEscenario.altoDeLaFranja)
        XCTAssertLessThanOrEqual(
            CamaraMapa.mundoAPantallaY(con.camara, l.maxY, alto: alto), alto - EncuadreAsientos.aireVertical + 0.001
        )
        XCTAssertTrue(con.cabeAncho)
        XCTAssertTrue(con.cabeTodo)
        XCTAssertEqual(con.camara.cx, sin.camara.cx, accuracy: 0.0001)
    }

    func testSinMargenSuperiorElEncuadreEsElDeSiempre() throws {
        let a = asientosSinteticos(porFila: 14, filas: 5)
        let l: LimitesMapa = try XCTUnwrap(EncuadreAsientos.limites(xs: a.xs, ys: a.ys, paso: 22))
        for plano in planosDePrueba {
            let enc: Camara = CamaraMapa.encuadre(recintoDePrueba, ancho: plano.ancho, alto: plano.alto)
            let escMax: Double = CamaraMapa.escalaMaxima(enc, pasoAsiento: 22, densidad: 1, conAsientos: true)
            let base: EncuadreDeAsientos = EncuadreAsientos.camara(
                asientos: l, pasoAsiento: 22, ancho: plano.ancho, alto: plano.alto, carril: CarrilesDeFila.ancho,
                escalaMin: CamaraMapa.escalaMinima(enc), escalaMax: escMax
            )
            let cero: EncuadreDeAsientos = EncuadreAsientos.camara(
                asientos: l, pasoAsiento: 22, ancho: plano.ancho, alto: plano.alto, carril: CarrilesDeFila.ancho,
                escalaMin: CamaraMapa.escalaMinima(enc), escalaMax: escMax, margenSuperior: 0
            )
            XCTAssertEqual(base, cero, plano.nombre)
        }
    }
}

// MARK: MAPA-R7-09 (2.º arreglo) · «Elegir asientos» con el escenario fuera del marco

@MainActor
final class MapaR8FranjaControlTests: XCTestCase {

    func testElegirAsientosConLaFranjaDejaLosAsientosDebajoDeElla() throws {
        let mapa: MapaRecinto = MapaDePrueba.mapa()
        let zonas: MapaZonas = ZonasMapa.construir(mapa, ofertas: [
            MapaDePrueba.oferta("platea-1", "Platea 1", precio: 1227.6, quedan: 12),
        ])
        let zona: ZonaMapa = try XCTUnwrap(zonas.zonas.first { (z: ZonaMapa) -> Bool in z.seccion.slug == "platea-1" })
        let control = ControlMapa(mapa: mapa)
        control.reducido = true
        control.medir(CGSize(width: 393, height: 420))
        XCTAssertFalse(control.franjaDelEscenario, "con el recinto completo el escenario se ve")
        control.volarAAsientos(zona)
        let cam: Camara = try XCTUnwrap(control.camara)
        XCTAssertTrue(control.franjaDelEscenario, "la platea queda lejos del escenario: arriba va la franja")
        let a: AsientosMapa = try XCTUnwrap(zona.seccion.asientos)
        for k in 0..<a.cantidad {
            let py: Double = CamaraMapa.mundoAPantallaY(cam, a.ys[k], alto: 420)
            XCTAssertGreaterThanOrEqual(py, FranjaDelEscenario.altoDeLaFranja, "el asiento \(a.descripcion(k)) queda bajo la franja")
            XCTAssertLessThanOrEqual(py, 420)
        }
        // «Ver todo» devuelve el escenario al marco y la franja desaparece.
        control.verTodo()
        XCTAssertFalse(control.franjaDelEscenario)
    }

    func testUnRecintoSinEscenarioNuncaTieneFranja() {
        guard let sinEscenario = parseMapaRecinto(MapaDePrueba.snapshot(conEscenario: false)) else {
            return XCTFail("el mapa de prueba sin escenario se lee")
        }
        let control = ControlMapa(mapa: sinEscenario)
        control.reducido = true
        control.medir(CGSize(width: 393, height: 420))
        XCTAssertFalse(control.franjaDelEscenario)
        control.acercar(4, fx: 100, fy: 100)
        XCTAssertFalse(control.franjaDelEscenario)
    }
}

// MARK: MAPA-R7 (2.º arreglo) · el precio y el total nunca se parten ni se cortan

final class MapaR8PrecioYBarraTests: XCTestCase {

    private let panelesDePrueba: [Double] = [340, 420, 460, 560]
    private let preciosDePrueba: [String] = ["$558.00", "$725.40", "$1,227.60", "$2,008.80", "$12,345.67"]
    private let totalesDePrueba: [String] = ["$558.00", "$2,455.20", "$12,345.67"]
    private let apoyoCorto: String = "2 boletos · Platea · D7, D8"

    // La tarjeta de zona: el precio, entero y debajo del nombre si junto a él no cabe.

    func testElPrecioVaAlLadoSoloSiAlNombreLeQuedaLoMinimo() {
        for panel in panelesDePrueba {
            let fila: Double = PrecioEnTarjetaDeZona.anchoDeLaFila(anchoDePanel: panel)
            for precio in preciosDePrueba {
                let bloque: Double = PrecioEnTarjetaDeZona.anchoDelBloque(precio: precio, escalaLetra: 1)
                let apila: Bool = PrecioEnTarjetaDeZona.apilar(anchoDeLaFila: fila, precio: precio, escalaLetra: 1)
                let libre: Double = fila - bloque - PrecioEnTarjetaDeZona.espacio
                XCTAssertEqual(apila, libre < PrecioEnTarjetaDeZona.anchoMinimoDelNombre, "panel \(panel), \(precio)")
                // Apilado o al lado, el precio entero cabe en el ancho de la fila: nunca se parte en dos renglones.
                XCTAssertLessThanOrEqual(bloque, fila, "el precio cabe entero en su renglón: panel \(panel), \(precio)")
            }
        }
    }

    func testConElPanelDeCuatrocientosSesentaElPrecioVaAlLadoDelNombre() {
        for panel in [460.0, 560.0] {
            let fila: Double = PrecioEnTarjetaDeZona.anchoDeLaFila(anchoDePanel: panel)
            for precio in preciosDePrueba {
                XCTAssertFalse(
                    PrecioEnTarjetaDeZona.apilar(anchoDeLaFila: fila, precio: precio, escalaLetra: 1), "panel \(panel), \(precio)"
                )
            }
        }
        // 420 pt también: el precio más largo del caso («$12,345.67») sigue cabiendo al lado.
        let fila420: Double = PrecioEnTarjetaDeZona.anchoDeLaFila(anchoDePanel: 420)
        XCTAssertFalse(PrecioEnTarjetaDeZona.apilar(anchoDeLaFila: fila420, precio: "$12,345.67", escalaLetra: 1))
    }

    func testConElPanelAngostoLosPreciosLargosPasanDebajoDelNombre() {
        let fila: Double = PrecioEnTarjetaDeZona.anchoDeLaFila(anchoDePanel: 340)
        XCTAssertFalse(PrecioEnTarjetaDeZona.apilar(anchoDeLaFila: fila, precio: "$558.00", escalaLetra: 1))
        for precio in ["$1,227.60", "$2,008.80", "$12,345.67"] {
            XCTAssertTrue(PrecioEnTarjetaDeZona.apilar(anchoDeLaFila: fila, precio: precio, escalaLetra: 1), precio)
        }
    }

    func testLaCapturaDelIPadConElPanelDeTrescientosSieteApilaLosCuatroPrecios() {
        let fila: Double = PrecioEnTarjetaDeZona.anchoDeLaFila(anchoDePanel: 307)
        for precio in ["$558.00", "$1,227.60", "$2,008.80", "$725.40"] {
            XCTAssertTrue(PrecioEnTarjetaDeZona.apilar(anchoDeLaFila: fila, precio: precio, escalaLetra: 1), precio)
        }
    }

    func testSinMedirTodaviaElPrecioNoSeApilaYConLetraMayorSeApilaAntes() {
        XCTAssertFalse(PrecioEnTarjetaDeZona.apilar(anchoDeLaFila: 0, precio: "$12,345.67", escalaLetra: 1))
        let fila: Double = PrecioEnTarjetaDeZona.anchoDeLaFila(anchoDePanel: 460)
        XCTAssertFalse(PrecioEnTarjetaDeZona.apilar(anchoDeLaFila: fila, precio: "$1,227.60", escalaLetra: 1))
        XCTAssertFalse(PrecioEnTarjetaDeZona.apilar(anchoDeLaFila: fila, precio: "$1,227.60", escalaLetra: 1.35))
        XCTAssertTrue(PrecioEnTarjetaDeZona.apilar(anchoDeLaFila: fila, precio: "$1,227.60", escalaLetra: 2))
    }

    // La barra de compra: el total entero; el botón cede; si no caben, uno debajo del otro.

    func testElTotalCabeEnteroEnCadaPanelYElBotonNuncaBajaDeSuMinimo() {
        for panel in panelesDePrueba {
            let fila: Double = BarraDeCompraAncha.anchoDeLaFila(anchoDePanel: panel)
            for total in totalesDePrueba {
                let forma: BarraDeCompraAncha.Forma = BarraDeCompraAncha.forma(
                    anchoDeLaFila: fila, total: total, apoyo: apoyoCorto, escalaLetra: 1, letraGrande: false
                )
                let totalAncho: Double = BarraDeCompraAncha.anchoDelTotal(total: total, escalaLetra: 1)
                switch forma {
                case .fila(let boton):
                    XCTAssertGreaterThanOrEqual(boton, BarraDeCompraAncha.anchoMinimoDelBoton, "botón mínimo: \(panel), \(total)")
                    XCTAssertLessThanOrEqual(boton, BarraDeCompraAncha.anchoPreferidoDelBoton, "botón máximo: \(panel), \(total)")
                    XCTAssertGreaterThanOrEqual(
                        fila - boton - BarraDeCompraAncha.espacio, totalAncho, "el total cabe entero: \(panel), \(total)"
                    )
                case .apilada:
                    XCTAssertLessThanOrEqual(totalAncho, fila, "apilado, el total cabe en su renglón: \(panel), \(total)")
                }
            }
        }
    }

    func testConElPanelDeCuatrocientosSesentaYMasLaBarraVaEnUnaFilaConElBotonDeSiempre() {
        for panel in [460.0, 560.0] {
            let fila: Double = BarraDeCompraAncha.anchoDeLaFila(anchoDePanel: panel)
            for total in totalesDePrueba {
                XCTAssertEqual(
                    BarraDeCompraAncha.forma(anchoDeLaFila: fila, total: total, apoyo: apoyoCorto, escalaLetra: 1, letraGrande: false),
                    .fila(anchoBoton: BarraDeCompraAncha.anchoPreferidoDelBoton), "panel \(panel), \(total)"
                )
            }
        }
    }

    func testConElPanelAngostoElBotonCedeAnchoAlTotal() {
        // «$2,455.20» (el caso de la captura) en un panel de 340 pt: el botón baja de 168 a lo que sobra, sin pasar de su mínimo.
        let fila: Double = BarraDeCompraAncha.anchoDeLaFila(anchoDePanel: 340)
        let forma: BarraDeCompraAncha.Forma = BarraDeCompraAncha.forma(
            anchoDeLaFila: fila, total: "$2,455.20", apoyo: apoyoCorto, escalaLetra: 1, letraGrande: false
        )
        guard case .fila(let boton) = forma else { return XCTFail("cabe en una fila con el botón más angosto") }
        XCTAssertLessThan(boton, BarraDeCompraAncha.anchoPreferidoDelBoton)
        XCTAssertGreaterThanOrEqual(boton, BarraDeCompraAncha.anchoMinimoDelBoton)
        XCTAssertEqual(boton, 148, accuracy: 1)
        XCTAssertNotNil(forma.anchoDelBoton)
        XCTAssertFalse(forma.esApilada)
    }

    func testSiNiCediendoElBotonCabenElTotalVaEnSuRenglonYElBotonDebajo() {
        // El panel de la captura (307 pt): fila de 275 pt. El total de $2,455.20 con su ícono necesita ~152 pt: sobran 115 < 128.
        let fila: Double = BarraDeCompraAncha.anchoDeLaFila(anchoDePanel: 307)
        let forma: BarraDeCompraAncha.Forma = BarraDeCompraAncha.forma(
            anchoDeLaFila: fila, total: "$2,455.20", apoyo: apoyoCorto, escalaLetra: 1, letraGrande: false
        )
        XCTAssertEqual(forma, .apilada)
        XCTAssertTrue(forma.esApilada)
        XCTAssertNil(forma.anchoDelBoton)
        // $12,345.67 ya apila con un panel de 320 pt.
        XCTAssertEqual(
            BarraDeCompraAncha.forma(
                anchoDeLaFila: BarraDeCompraAncha.anchoDeLaFila(anchoDePanel: 320), total: "$12,345.67", apoyo: apoyoCorto,
                escalaLetra: 1, letraGrande: false
            ),
            .apilada
        )
    }

    func testConLetraGrandeSiempreVaApiladaYSinMedirUsaLaFila() {
        XCTAssertEqual(
            BarraDeCompraAncha.forma(anchoDeLaFila: 900, total: "$558.00", apoyo: "", escalaLetra: 1.4, letraGrande: true), .apilada
        )
        XCTAssertEqual(
            BarraDeCompraAncha.forma(anchoDeLaFila: 0, total: "$12,345.67", apoyo: apoyoCorto, escalaLetra: 1, letraGrande: false),
            .fila(anchoBoton: BarraDeCompraAncha.anchoPreferidoDelBoton)
        )
    }

    func testUnApoyoLargoPideMasAnchoParaNoPasarDeDosLineas() {
        let largo: String = String(repeating: "Zona muy larga · ", count: 5)
        let fila: Double = BarraDeCompraAncha.anchoDeLaFila(anchoDePanel: 460)
        XCTAssertEqual(
            BarraDeCompraAncha.forma(anchoDeLaFila: fila, total: "$2,455.20", apoyo: apoyoCorto, escalaLetra: 1, letraGrande: false),
            .fila(anchoBoton: BarraDeCompraAncha.anchoPreferidoDelBoton)
        )
        XCTAssertEqual(
            BarraDeCompraAncha.forma(anchoDeLaFila: fila, total: "$2,455.20", apoyo: largo, escalaLetra: 1, letraGrande: false),
            .apilada
        )
    }

    func testElAnchoEstimadoCreceConLaLetraYNuncaEncogeBajoLaNormal() {
        XCTAssertEqual(AnchoDeCifras.cifra("$12,345.67", tamano: 24, escalaLetra: 1), 10 * 24 * 0.62, accuracy: 0.0001)
        XCTAssertEqual(AnchoDeCifras.cifra("$12,345.67", tamano: 24, escalaLetra: 0.8), AnchoDeCifras.cifra("$12,345.67", tamano: 24, escalaLetra: 1))
        XCTAssertGreaterThan(
            AnchoDeCifras.cifra("$12,345.67", tamano: 24, escalaLetra: 1.5), AnchoDeCifras.cifra("$12,345.67", tamano: 24, escalaLetra: 1)
        )
        XCTAssertGreaterThan(AnchoDeCifras.texto("2 boletos · Platea", tamano: 14, escalaLetra: 1), 0)
    }
}
