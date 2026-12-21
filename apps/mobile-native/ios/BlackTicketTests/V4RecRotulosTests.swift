import Foundation
import XCTest
@testable import BlackTicket

// Dónde va el nombre de cada zona sobre el plano (`V4RecRotulos`): dentro de la zona de pie, a la izquierda de las de butacas, el lado libre
// más cercano si no cabe, y nunca sobre butacas ni pegado a otra zona. Las cajas son puntos de pantalla, como las que arma el lienzo.

final class V4RecRotulosTests: XCTestCase {

    private let alto: CGFloat = 24

    /// Un letrero con su nombre completo y su nombre corto (el que va fuera de la zona).
    private func zona(
        _ id: String, _ caja: CGRect, dePie: Bool = false, nombre ancho: CGFloat = 60, maximoFuera: CGFloat = V4RecRotulos.anchoMaximoFuera
    ) -> V4RecRotulos.Entrada {
        V4RecRotulos.Entrada(
            id: id, caja: caja, dePie: dePie, tamano: CGSize(width: ancho + 14, height: alto),
            tamanoFuera: CGSize(width: min(ancho + 14, maximoFuera), height: alto))
    }

    /// Lo que no se puede romper nunca: el letrero está en el área, no toca otra zona (ni el escenario) y no se encima a otro.
    private func verificar(
        _ salidas: [V4RecRotulos.Salida], _ zonas: [V4RecRotulos.Entrada], area: CGRect, obstaculos: [CGRect] = [],
        archivo: StaticString = #filePath, linea: UInt = #line
    ) {
        for s in salidas {
            XCTAssertTrue(area.contains(s.caja), "\(s.id) se sale del área: \(s.caja)", file: archivo, line: linea)
            for o in obstaculos {
                XCTAssertFalse(s.caja.intersects(o), "\(s.id) toca un obstáculo: \(o)", file: archivo, line: linea)
            }
            for z in zonas {
                if z.id == s.id && s.lado == .dentro { continue }
                XCTAssertFalse(s.caja.intersects(z.caja), "\(s.id) toca la zona \(z.id)", file: archivo, line: linea)
            }
            for otro in salidas where otro.id != s.id {
                XCTAssertFalse(s.caja.intersects(otro.caja), "\(s.id) se encima a \(otro.id)", file: archivo, line: linea)
            }
        }
    }

    // MARK: Teléfono vertical

    /// El plano de «Foro Central» como lo deja el encuadre en un teléfono de pie: escenario, VIP, Platea, Balcón, Pista general (de pie) y
    /// Mezanine, con 92 pt libres a la izquierda para los letreros y los botones de zoom a la derecha.
    private var telefonoVertical: (zonas: [V4RecRotulos.Entrada], area: CGRect, escenario: CGRect) {
        let escenario = CGRect(x: 126, y: 12, width: 128, height: 24)
        let zonas: [V4RecRotulos.Entrada] = [
            zona("balcon", CGRect(x: 100, y: 176, width: 186, height: 48), nombre: 46),
            zona("platea", CGRect(x: 118, y: 96, width: 150, height: 66), nombre: 46),
            zona("pista", CGRect(x: 112, y: 236, width: 162, height: 48), dePie: true, nombre: 84),
            zona("vip", CGRect(x: 138, y: 50, width: 112, height: 30), nombre: 24),
            zona("mezanine", CGRect(x: 138, y: 296, width: 100, height: 32), nombre: 62),
        ]
        return (zonas, CGRect(x: 6, y: 4, width: 355 - 62 - 12, height: 352), escenario)
    }

    func testEnElTelefonoDePieLasZonasConButacasLlevanSuNombreALaIzquierdaCentrado() {
        let t = telefonoVertical
        let salidas = V4RecRotulos.colocar(t.zonas, area: t.area, obstaculos: [t.escenario])
        verificar(salidas, t.zonas, area: t.area, obstaculos: [t.escenario])
        for id in ["balcon", "platea", "vip", "mezanine"] {
            guard let s = salidas.first(where: { (x: V4RecRotulos.Salida) -> Bool in x.id == id }),
                  let z = t.zonas.first(where: { (x: V4RecRotulos.Entrada) -> Bool in x.id == id }) else {
                return XCTFail("\(id) se quedó sin letrero")
            }
            XCTAssertEqual(s.lado, .izquierda, id)
            XCTAssertEqual(s.caja.midY, z.caja.midY, accuracy: 0.5, "\(id) va centrado en la altura de su bloque")
            XCTAssertEqual(s.caja.maxX, z.caja.minX - V4RecRotulos.hueco, accuracy: 0.5, "\(id) pegado a su bloque con el hueco justo")
            XCTAssertTrue(s.usaNombreCorto)
        }
    }

    func testLaZonaDePieLlevaSuNombreCompletoDentroDeSuRectangulo() throws {
        let t = telefonoVertical
        let salidas = V4RecRotulos.colocar(t.zonas, area: t.area, obstaculos: [t.escenario])
        let pista = try XCTUnwrap(salidas.first(where: { (x: V4RecRotulos.Salida) -> Bool in x.id == "pista" }))
        XCTAssertEqual(pista.lado, .dentro)
        XCTAssertFalse(pista.usaNombreCorto)
        let rectangulo = CGRect(x: 112, y: 236, width: 162, height: 48)
        XCTAssertTrue(rectangulo.contains(pista.caja))
        XCTAssertEqual(pista.caja.midX, rectangulo.midX, accuracy: 0.5)
        XCTAssertEqual(pista.caja.midY, rectangulo.midY, accuracy: 0.5)
    }

    func testElLetreroDeUnaZonaNuncaCaeSobreLasButacasDeLaVecina() {
        // «Platea» y «Balcón» están a 14 pt una de otra: el letrero de la de arriba no puede bajar al hueco ni tocar a la de abajo.
        let t = telefonoVertical
        let salidas = V4RecRotulos.colocar(t.zonas, area: t.area, obstaculos: [t.escenario])
        for s in salidas where s.lado != .dentro {
            for z in t.zonas where z.id != s.id { XCTAssertFalse(s.caja.intersects(z.caja), "\(s.id) toca \(z.id)") }
        }
    }

    // MARK: Teléfono acostado

    func testEnElTelefonoAcostadoElMapaChicoDejaElHuecoDeLaIzquierda() {
        // 520 × 270: el plano encuadrado por la altura queda angosto y centrado, con mucho aire a los lados.
        let area = CGRect(x: 6, y: 4, width: 520 - 62 - 12, height: 262)
        let zonas: [V4RecRotulos.Entrada] = [
            zona("vip", CGRect(x: 200, y: 40, width: 80, height: 22), nombre: 24),
            zona("platea", CGRect(x: 190, y: 74, width: 100, height: 48), nombre: 46),
            zona("balcon", CGRect(x: 182, y: 132, width: 116, height: 34), nombre: 46),
            zona("pista", CGRect(x: 175, y: 176, width: 130, height: 36), dePie: true, nombre: 84),
        ]
        let escenario = CGRect(x: 206, y: 8, width: 70, height: 18)
        let salidas = V4RecRotulos.colocar(zonas, area: area, obstaculos: [escenario])
        verificar(salidas, zonas, area: area, obstaculos: [escenario])
        XCTAssertEqual(salidas.filter { (s: V4RecRotulos.Salida) -> Bool in s.lado == .izquierda }.count, 3)
        XCTAssertEqual(salidas.first(where: { (s: V4RecRotulos.Salida) -> Bool in s.id == "pista" })?.lado, .dentro)
    }

    // MARK: iPad

    func testEnElIPadTodosCabenALaIzquierdaYElNombreLargoSeAcorta() {
        let area = CGRect(x: 6, y: 4, width: 760 - 62 - 12, height: 880)
        let maximo = V4RecRotulos.anchoMaximoFuera(reserva: V4RecRotulos.reserva(paraAncho: 760))
        let zonas: [V4RecRotulos.Entrada] = [
            zona("platea", CGRect(x: 132, y: 200, width: 360, height: 180), nombre: 140, maximoFuera: maximo),
            zona("balcon", CGRect(x: 128, y: 420, width: 400, height: 120), nombre: 140, maximoFuera: maximo),
            zona("preferente", CGRect(x: 140, y: 580, width: 320, height: 90), nombre: 190, maximoFuera: maximo),
        ]
        let salidas = V4RecRotulos.colocar(zonas, area: area, obstaculos: [CGRect(x: 260, y: 80, width: 280, height: 60)])
        verificar(salidas, zonas, area: area, obstaculos: [CGRect(x: 260, y: 80, width: 280, height: 60)])
        XCTAssertEqual(salidas.count, 3)
        for s in salidas {
            XCTAssertEqual(s.lado, .izquierda)
            XCTAssertLessThanOrEqual(s.caja.width, maximo + 0.01, "un nombre largo no pasa del ancho que el encuadre le reservó")
        }
    }

    func testDondeHayLugarDeSobraElNombreVaCompletoYDondeNoVaAcortado() throws {
        let area = CGRect(x: 6, y: 4, width: 700, height: 400)
        let zonas: [V4RecRotulos.Entrada] = [
            zona("holgada", CGRect(x: 300, y: 40, width: 200, height: 60), nombre: 140),
            zona("al_borde", CGRect(x: 100, y: 200, width: 200, height: 60), nombre: 140),
        ]
        let salidas = V4RecRotulos.colocar(zonas, area: area, obstaculos: [])
        verificar(salidas, zonas, area: area)
        let holgada = try XCTUnwrap(salidas.first(where: { (s: V4RecRotulos.Salida) -> Bool in s.id == "holgada" }))
        XCTAssertEqual(holgada.lado, .izquierda)
        XCTAssertFalse(holgada.usaNombreCorto)
        XCTAssertEqual(holgada.caja.width, 154, accuracy: 0.01)
        let alBorde = try XCTUnwrap(salidas.first(where: { (s: V4RecRotulos.Salida) -> Bool in s.id == "al_borde" }))
        XCTAssertEqual(alBorde.lado, .izquierda, "a la izquierda sigue siendo el lugar, con el nombre acortado")
        XCTAssertTrue(alBorde.usaNombreCorto)
        XCTAssertEqual(alBorde.caja.width, V4RecRotulos.anchoMaximoFuera, accuracy: 0.01)
    }

    func testUnNombreLargoSeAcortaConPuntosSuspensivos() {
        let texto = V4RecRotulos.anchoMaximoFuera - 14
        XCTAssertEqual(V4RecRotulos.nombreCorto("VIP", ancho: texto), "VIP")
        XCTAssertEqual(V4RecRotulos.nombreCorto("Platea", ancho: texto), "Platea")
        let largo = V4RecRotulos.nombreCorto("Pista general preferente", ancho: texto)
        XCTAssertTrue(largo.hasSuffix("…"))
        XCTAssertLessThan(largo.count, "Pista general preferente".count)
        XCTAssertLessThanOrEqual(CGFloat(largo.count) * V4RecRotulos.anchoPorCaracter, texto + V4RecRotulos.anchoPorCaracter)
        XCTAssertFalse(largo.contains(" …"), "no deja un espacio colgando antes de los puntos")
        // Un hueco diminuto no lo deja en una sola letra.
        XCTAssertGreaterThanOrEqual(V4RecRotulos.nombreCorto("Balcón preferente", ancho: 4).count, 4)
    }

    func testLaReservaDeLaIzquierdaCrecePocoEnIPadYNuncaComeLaVista() {
        XCTAssertEqual(V4RecRotulos.reserva(paraAncho: 360), 92)
        XCTAssertEqual(V4RecRotulos.reserva(paraAncho: 430), 92)
        XCTAssertEqual(V4RecRotulos.reserva(paraAncho: 760), 760 * 0.16, accuracy: 0.01)
        XCTAssertEqual(V4RecRotulos.reserva(paraAncho: 1300), 150)
        XCTAssertLessThanOrEqual(V4RecRotulos.reserva(paraAncho: 200), 200 * 0.3, "en una vista diminuta no se come más del 30 %")
        XCTAssertEqual(V4RecRotulos.anchoMaximoFuera(reserva: 92), V4RecRotulos.anchoMaximoFuera)
        XCTAssertGreaterThan(V4RecRotulos.anchoMaximoFuera(reserva: V4RecRotulos.reserva(paraAncho: 820)), V4RecRotulos.anchoMaximoFuera)
    }

    func testElNombreSeAcortaConElAnchoRealDelTextoNoConUnPromedio() {
        // Las letras anchas («W», «M») miden más que el promedio: el nombre acortado tiene que caber de verdad.
        let anchos: [Character: CGFloat] = ["W": 12, "M": 11, "i": 3, "l": 3]
        let medir: (String) -> CGFloat = { (texto: String) -> CGFloat in
            texto.reduce(0) { (suma: CGFloat, c: Character) -> CGFloat in suma + (anchos[c] ?? 7) }
        }
        let nombre = V4RecRotulos.nombreCorto("WWMM Premium Workshop", ancho: 64, medir: medir)
        XCTAssertLessThanOrEqual(medir(nombre), 64)
        XCTAssertTrue(nombre.hasSuffix("…"))
        XCTAssertEqual(V4RecRotulos.nombreCorto("VIP", ancho: 64, medir: medir), "VIP")
    }

    // MARK: Tres zonas juntas y lados alternos

    func testTresZonasPegadasNoSeEncimanSusLetreros() {
        // Tres franjas bajitas, a 4 pt una de otra: los letreros de 24 pt de alto no caben todos centrados a la izquierda.
        let area = CGRect(x: 6, y: 4, width: 300, height: 200)
        let zonas: [V4RecRotulos.Entrada] = [
            zona("a", CGRect(x: 110, y: 60, width: 140, height: 16), nombre: 30),
            zona("b", CGRect(x: 110, y: 80, width: 140, height: 16), nombre: 30),
            zona("c", CGRect(x: 110, y: 100, width: 140, height: 16), nombre: 30),
        ]
        let salidas = V4RecRotulos.colocar(zonas, area: area, obstaculos: [])
        verificar(salidas, zonas, area: area)
        XCTAssertNotNil(salidas.first(where: { (s: V4RecRotulos.Salida) -> Bool in s.id == "a" }), "la primera siempre tiene su lugar")
        XCTAssertGreaterThanOrEqual(salidas.count, 2)
    }

    func testPegadaAlBordeIzquierdoUsaLaDerecha() throws {
        let area = CGRect(x: 6, y: 4, width: 300, height: 300)
        let zonas = [zona("borde", CGRect(x: 10, y: 100, width: 80, height: 60), nombre: 40)]
        let salidas = V4RecRotulos.colocar(zonas, area: area, obstaculos: [])
        verificar(salidas, zonas, area: area)
        let s = try XCTUnwrap(salidas.first)
        XCTAssertEqual(s.lado, .derecha)
        XCTAssertEqual(s.caja.minX, 90 + V4RecRotulos.hueco, accuracy: 0.5)
        XCTAssertEqual(s.caja.midY, 130, accuracy: 0.5)
    }

    func testSiOtraZonaOcupaLaIzquierdaElLetreroVaALaDerecha() throws {
        // Dos palcos lado a lado con 8 pt entre ellos: el de la derecha no puede poner su nombre a la izquierda, sobre el de al lado.
        let area = CGRect(x: 6, y: 4, width: 340, height: 300)
        let zonas: [V4RecRotulos.Entrada] = [
            zona("izquierdo", CGRect(x: 100, y: 100, width: 60, height: 80), nombre: 40),
            zona("derecho", CGRect(x: 168, y: 100, width: 60, height: 80), nombre: 40),
        ]
        let salidas = V4RecRotulos.colocar(zonas, area: area, obstaculos: [])
        verificar(salidas, zonas, area: area)
        XCTAssertEqual(salidas.first(where: { (s: V4RecRotulos.Salida) -> Bool in s.id == "izquierdo" })?.lado, .izquierda)
        XCTAssertEqual(salidas.first(where: { (s: V4RecRotulos.Salida) -> Bool in s.id == "derecho" })?.lado, .derecha)
    }

    func testUnaZonaEnLNoLeQuitaElLugarALaDeSuHueco() throws {
        // La caja de la «L» envuelve a la zona de su hueco; con el contorno real, el nombre de la del hueco cabe a su izquierda sin tocar la «L».
        let area = CGRect(x: 6, y: 4, width: 400, height: 260)
        var ele = zona("ele", CGRect(x: 120, y: 10, width: 200, height: 200), nombre: 20)
        ele.contorno = [
            CGPoint(x: 120, y: 10), CGPoint(x: 320, y: 10), CGPoint(x: 320, y: 50),
            CGPoint(x: 160, y: 50), CGPoint(x: 160, y: 210), CGPoint(x: 120, y: 210),
        ]
        let hueco = zona("hueco", CGRect(x: 230, y: 100, width: 60, height: 40), nombre: 30)
        let salidas = V4RecRotulos.colocar([hueco, ele], area: area, obstaculos: [])
        let s = try XCTUnwrap(salidas.first(where: { (x: V4RecRotulos.Salida) -> Bool in x.id == "hueco" }))
        XCTAssertEqual(s.lado, .izquierda)
        XCTAssertGreaterThan(s.caja.minX, 160, "queda dentro del hueco de la «L», sin pisar su brazo")
        // Y con la caja entera (sin contorno) ese lugar estaba vetado: no se rendía a una zona que no estorba.
        var sinContorno = ele
        sinContorno.contorno = []
        let sin = V4RecRotulos.colocar([hueco, sinContorno], area: area, obstaculos: [])
        XCTAssertNotEqual(sin.first(where: { (x: V4RecRotulos.Salida) -> Bool in x.id == "hueco" })?.lado, .izquierda)
    }

    func testElContornoSiEstorbaCuandoElLetreroLoCruza() {
        var ele = zona("ele", CGRect(x: 120, y: 10, width: 200, height: 200), nombre: 20)
        ele.contorno = [
            CGPoint(x: 120, y: 10), CGPoint(x: 320, y: 10), CGPoint(x: 320, y: 50),
            CGPoint(x: 160, y: 50), CGPoint(x: 160, y: 210), CGPoint(x: 120, y: 210),
        ]
        XCTAssertTrue(V4RecRotulos.toca(CGRect(x: 100, y: 100, width: 30, height: 20), ele), "cruza el brazo vertical")
        XCTAssertTrue(V4RecRotulos.toca(CGRect(x: 200, y: 20, width: 30, height: 20), ele), "está dentro del brazo horizontal")
        XCTAssertTrue(V4RecRotulos.toca(CGRect(x: 100, y: 5, width: 300, height: 100), ele), "la envuelve")
        XCTAssertFalse(V4RecRotulos.toca(CGRect(x: 170, y: 80, width: 60, height: 24), ele), "en el hueco no toca")
    }

    func testElEscenarioNoSeTapa() {
        let area = CGRect(x: 6, y: 4, width: 300, height: 300)
        let escenario = CGRect(x: 20, y: 90, width: 60, height: 80)
        let zonas = [zona("z", CGRect(x: 100, y: 100, width: 80, height: 60), nombre: 40)]
        let salidas = V4RecRotulos.colocar(zonas, area: area, obstaculos: [escenario])
        verificar(salidas, zonas, area: area, obstaculos: [escenario])
        XCTAssertNotEqual(salidas.first?.lado, .izquierda)
        XCTAssertEqual(salidas.count, 1)
    }

    // MARK: Zona de pie

    func testUnaZonaDePieChicaLlevaSuNombreAfuera() throws {
        let area = CGRect(x: 6, y: 4, width: 300, height: 300)
        let zonas = [zona("pista", CGRect(x: 140, y: 100, width: 50, height: 20), dePie: true, nombre: 84)]
        let salidas = V4RecRotulos.colocar(zonas, area: area, obstaculos: [])
        verificar(salidas, zonas, area: area)
        let s = try XCTUnwrap(salidas.first)
        XCTAssertEqual(s.lado, .izquierda)
        XCTAssertFalse(s.usaNombreCorto, "a la izquierda hay lugar para el nombre completo")
        XCTAssertEqual(s.caja.maxX, 140 - V4RecRotulos.hueco, accuracy: 0.5)
    }

    func testUnaZonaDePieAMediasVisibleCentraSuNombreEnLoQueSeVe() throws {
        // El rectángulo se sale por la derecha del área (se acercó el mapa): el nombre se centra en la parte visible.
        let area = CGRect(x: 6, y: 4, width: 300, height: 300)
        let zonas = [zona("pista", CGRect(x: 200, y: 100, width: 400, height: 80), dePie: true, nombre: 84)]
        let salidas = V4RecRotulos.colocar(zonas, area: area, obstaculos: [])
        let s = try XCTUnwrap(salidas.first)
        XCTAssertEqual(s.lado, .dentro)
        XCTAssertTrue(area.contains(s.caja))
        XCTAssertEqual(s.caja.midX, (200 + 306) / 2, accuracy: 0.5)
    }

    // MARK: Cuando no hay lugar

    func testSinLugarLibreElLetreroSeOmiteEnVezDeTaparButacas() {
        // La zona llena el área: ni a un lado ni arriba ni abajo cabe un letrero sin tocarla.
        let area = CGRect(x: 6, y: 4, width: 200, height: 200)
        let zonas = [zona("todo", CGRect(x: 6, y: 4, width: 200, height: 200), nombre: 40)]
        XCTAssertTrue(V4RecRotulos.colocar(zonas, area: area, obstaculos: []).isEmpty)
    }

    func testLaZonaElegidaVaPrimeraYGanaElLugarContendido() throws {
        // Dos zonas que se disputan el mismo hueco de la derecha: gana la que llega primero en la lista.
        let area = CGRect(x: 6, y: 4, width: 240, height: 200)
        let zonas: [V4RecRotulos.Entrada] = [
            zona("elegida", CGRect(x: 10, y: 60, width: 100, height: 20), nombre: 40),
            zona("otra", CGRect(x: 10, y: 70, width: 100, height: 20), nombre: 40),
        ]
        let salidas = V4RecRotulos.colocar(zonas, area: area, obstaculos: [])
        verificar(salidas, zonas, area: area)
        let primera = try XCTUnwrap(salidas.first)
        XCTAssertEqual(primera.id, "elegida")
        XCTAssertEqual(primera.lado, .derecha)
    }
}
