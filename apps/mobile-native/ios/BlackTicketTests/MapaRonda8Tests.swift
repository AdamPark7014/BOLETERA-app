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
        XCTAssertEqual(t.precio, "$3,200.00")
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
