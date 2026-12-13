import XCTest
@testable import BlackTicket

/// Los letreros del mapa: completos, sin encimarse, dentro de su zona y del marco.
/// Gemelo de `LetrerosTest.kt` de Android.
final class MapaLetrerosTests: XCTestCase {

    private func variante(_ ancho: Double, alto: Double = 16, texto: String = "x") -> VarianteLetrero {
        VarianteLetrero(lineas: [texto], ancho: ancho, alto: alto)
    }

    private func candidato(
        _ clave: String, _ x: Double, _ y: Double, _ prioridad: Double, caja: Double = 200, _ variantes: [VarianteLetrero]
    ) -> CandidatoLetrero {
        CandidatoLetrero(clave: clave, x: x, y: y, prioridad: prioridad, cajaAncho: caja, cajaAlto: caja, variantes: variantes)
    }

    func testEntreDosLetrerosQueChocanSeQuedaElDeMayorPrioridad() {
        let r = colocarLetreros(
            [
                candidato("barata", 100, 100, 1, [variante(80)]),
                candidato("elegida", 110, 104, 1000, [variante(80)]),
            ],
            marcoAncho: 400, marcoAlto: 400
        )
        XCTAssertEqual(r.map { (l: LetreroColocado) -> String in l.clave }, ["elegida"])
    }

    func testSiElNombreCompletoNoCabeEnSuZonaSeUsaLaFormaCorta() {
        let r = colocarLetreros(
            [candidato("z", 100, 100, 1, caja: 50, [variante(120, texto: "Platea Preferente 108"), variante(40, texto: "108")])],
            marcoAncho: 400, marcoAlto: 400
        )
        XCTAssertEqual(r.count, 1)
        XCTAssertEqual(r.first?.variante, 1)
    }

    func testSiNingunaFormaCabeLaZonaSeQuedaSinLetrero() {
        let r = colocarLetreros([candidato("z", 100, 100, 1, caja: 20, [variante(120), variante(60)])], marcoAncho: 400, marcoAlto: 400)
        XCTAssertTrue(r.isEmpty)
    }

    func testUnLetreroQueSeSaldriaDelMarcoNoSePone() {
        let r = colocarLetreros([candidato("z", 10, 100, 1, [variante(80)])], marcoAncho: 400, marcoAlto: 400)
        XCTAssertTrue(r.isEmpty)
    }

    func testLoReservadoComoElLetreroDelEscenarioNoSeTapa() {
        let r = colocarLetreros(
            [candidato("z", 100, 100, 1, [variante(80)])],
            marcoAncho: 400, marcoAlto: 400,
            reservas: [ReservaLetrero(x: 100, y: 100, ancho: 90, alto: 20)]
        )
        XCTAssertTrue(r.isEmpty)
    }

    func testAlChocarLaZonaPruebaLaFormaMasCortaAntesDeRendirse() {
        let r = colocarLetreros(
            [
                candidato("a", 100, 100, 10, [variante(90)]),
                // Choca con la forma larga, pero la corta cabe al lado.
                candidato("b", 165, 100, 1, [variante(90), variante(30)]),
            ],
            marcoAncho: 400, marcoAlto: 400,
            separacion: 4
        )
        XCTAssertEqual(r.count, 2)
        XCTAssertEqual(r.first { (l: LetreroColocado) -> Bool in l.clave == "b" }?.variante, 1)
    }

    /// Un generador de números repetible: las pruebas no dependen del azar del sistema.
    private struct Azar {
        var estado: UInt64
        mutating func siguiente() -> Double {
            estado = estado &* 6364136223846793005 &+ 1442695040888963407
            return Double((estado >> 33) & 0xFFFFFF) / Double(0x1000000)
        }
    }

    func testConCienLetrerosRevueltosNingunoSeEncimaNiSeSaleDelMarco() {
        var azar = Azar(estado: 42)
        var candidatos: [CandidatoLetrero] = []
        for i in 0..<100 {
            let x = azar.siguiente() * 400
            let y = azar.siguiente() * 300
            let prioridad = azar.siguiente() * 100
            let ancho = 60 + azar.siguiente() * 30
            candidatos.append(candidato("z\(i)", x, y, prioridad, caja: 120, [variante(ancho), variante(30)]))
        }
        let sep = 3.0
        let r = colocarLetreros(candidatos, marcoAncho: 400, marcoAlto: 300, separacion: sep, margenMarco: 2)
        XCTAssertFalse(r.isEmpty)
        for a in r {
            XCTAssertTrue(a.x - a.ancho / 2 >= 2 - 0.001 && a.x + a.ancho / 2 <= 398 + 0.001)
            XCTAssertTrue(a.y - a.alto / 2 >= 2 - 0.001 && a.y + a.alto / 2 <= 298 + 0.001)
        }
        for i in 0..<r.count {
            for j in (i + 1)..<max(r.count, i + 1) {
                let a = r[i]
                let b = r[j]
                let encima = abs(a.x - b.x) < (a.ancho + b.ancho) / 2 + sep && abs(a.y - b.y) < (a.alto + b.alto) / 2 + sep
                XCTAssertFalse(encima, "\(a.clave) y \(b.clave) se encimaron")
            }
        }
        // Cada zona tiene a lo más un letrero.
        XCTAssertEqual(r.count, Set(r.map { (l: LetreroColocado) -> String in l.clave }).count)
    }

    func testSinCandidatosNoHayLetreros() {
        XCTAssertTrue(colocarLetreros([], marcoAncho: 100, marcoAlto: 100).isEmpty)
        XCTAssertNil(colocarLetreros([], marcoAncho: 100, marcoAlto: 100).first)
    }

    func testElMismoPedidoDaSiempreElMismoResultado() {
        let candidatos: [CandidatoLetrero] = [
            candidato("a", 100, 100, 5, [variante(80)]),
            candidato("b", 110, 100, 5, [variante(80)]),
            candidato("c", 300, 200, 5, [variante(80)]),
        ]
        let primero = colocarLetreros(candidatos, marcoAncho: 400, marcoAlto: 400).map { (l: LetreroColocado) -> String in l.clave }
        for _ in 0..<20 {
            let otra = colocarLetreros(candidatos, marcoAncho: 400, marcoAlto: 400).map { (l: LetreroColocado) -> String in l.clave }
            XCTAssertEqual(otra, primero)
        }
        XCTAssertEqual(primero, ["a", "c"], "con igual prioridad gana el que va primero")
    }
}
