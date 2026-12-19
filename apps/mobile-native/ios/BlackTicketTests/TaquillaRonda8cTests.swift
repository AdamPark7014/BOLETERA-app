import SwiftUI
import XCTest
@testable import BlackTicket

// Ronda 8c de la taquilla (tanda 7b, 20-12-2026): fichas de monto con letra de accesibilidad (TQ7-01, TQ3-06), subtítulo y señal
// de la cabecera (TQ5-11, TQ7-06) y «Quedan 36» en un renglón (TQ7-05). Todo es lógica pura: no dibuja nada.

private let tamanosNormales: [DynamicTypeSize] = [.large, .xLarge, .xxLarge, .xxxLarge]
private let tamanosDeAccesibilidad: [DynamicTypeSize] = [
    .accessibility1, .accessibility2, .accessibility3, .accessibility4, .accessibility5
]

private func escala(_ tamano: DynamicTypeSize) -> CGFloat {
    return Adaptable.escalaDeLetra(tamano)
}

// MARK: Fichas de monto

final class TaqR8cFichasTests: XCTestCase {

    func testConLetraDeAccesibilidadLasFichasVanEnUnaColumna() {
        for tamano in tamanosDeAccesibilidad {
            XCTAssertTrue(TaquillaFichas.unaColumna(escala: escala(tamano)), "\(tamano)")
        }
    }

    func testConLetraNormalOGrandeLasFichasSiguenEnRejilla() {
        for tamano in tamanosNormales {
            XCTAssertFalse(TaquillaFichas.unaColumna(escala: escala(tamano)), "\(tamano)")
        }
    }

    func testLosAtajosDelFondoVanEnColumnaDesdeLaLetraGrande() {
        XCTAssertFalse(TaquillaFichas.atajosEnColumna(escala: escala(.large)))
        XCTAssertFalse(TaquillaFichas.atajosEnColumna(escala: escala(.xxLarge)))
        XCTAssertTrue(TaquillaFichas.atajosEnColumna(escala: escala(.xxxLarge)))
        for tamano in tamanosDeAccesibilidad {
            XCTAssertTrue(TaquillaFichas.atajosEnColumna(escala: escala(tamano)), "\(tamano)")
        }
    }

    func testLaColumnaMinimaConservaSuAnchoDeSiempreConLetraNormal() {
        XCTAssertEqual(TaquillaFichas.anchoMinimoDeColumna(compactas: false, escala: escala(.large)), 96, accuracy: 0.001)
        XCTAssertEqual(TaquillaFichas.anchoMinimoDeColumna(compactas: true, escala: escala(.large)), 70, accuracy: 0.001)
        XCTAssertEqual(TaquillaFichas.anchoMinimoDeColumna(compactas: false, escala: 1.1), 96, accuracy: 0.001)
    }

    func testLaColumnaMinimaCreceConLaLetraYSeDetieneEnLaEscalaDeAccesibilidad() {
        // iPad (la taquilla fuerza xxLarge = 1.24): 96 × 1.24 × 1.2 = 142.8 → 143.
        XCTAssertEqual(TaquillaFichas.anchoMinimoDeColumna(compactas: false, escala: escala(.xxLarge)), 143, accuracy: 0.001)
        XCTAssertEqual(TaquillaFichas.anchoMinimoDeColumna(compactas: true, escala: escala(.xxLarge)), 104, accuracy: 0.001)
        let enXxx: CGFloat = TaquillaFichas.anchoMinimoDeColumna(compactas: false, escala: escala(.xxxLarge))
        let enAx5: CGFloat = TaquillaFichas.anchoMinimoDeColumna(compactas: false, escala: escala(.accessibility5))
        XCTAssertEqual(enXxx, 156, accuracy: 0.001)
        // Tope: 96 × 1.5 × 1.2 = 172.8 → 173 (con esa letra la rejilla ya es de una columna).
        XCTAssertEqual(enAx5, 173, accuracy: 0.001)
    }

    func testLaColumnaMinimaNuncaBajaConMasLetra() {
        var anterior: CGFloat = 0
        for tamano in tamanosNormales + tamanosDeAccesibilidad {
            let ancho: CGFloat = TaquillaFichas.anchoMinimoDeColumna(compactas: false, escala: escala(tamano))
            XCTAssertGreaterThanOrEqual(ancho, anterior, "\(tamano)")
            XCTAssertGreaterThanOrEqual(ancho, 96, "\(tamano)")
            anterior = ancho
        }
    }
}

// MARK: Cabecera

final class TaqR8cCabeceraTests: XCTestCase {

    func testConLetraDeAccesibilidadLaSenalBajaAunConCabeceraCompacta() {
        for tamano in tamanosDeAccesibilidad {
            XCTAssertTrue(TaquillaCabeceraReglas.senalApilada(escala: escala(tamano), compacta: true), "\(tamano)")
            XCTAssertTrue(TaquillaCabeceraReglas.senalApilada(escala: escala(tamano), compacta: false), "\(tamano)")
        }
    }

    func testConLetraGrandeLaSenalBajaSoloSiLaCabeceraNoEsCompacta() {
        XCTAssertTrue(TaquillaCabeceraReglas.senalApilada(escala: escala(.xxxLarge), compacta: false))
        XCTAssertFalse(TaquillaCabeceraReglas.senalApilada(escala: escala(.xxxLarge), compacta: true))
    }

    func testConLetraNormalLaSenalSeQuedaALaDerecha() {
        XCTAssertFalse(TaquillaCabeceraReglas.senalApilada(escala: escala(.large), compacta: false))
        XCTAssertFalse(TaquillaCabeceraReglas.senalApilada(escala: escala(.large), compacta: true))
        XCTAssertFalse(TaquillaCabeceraReglas.senalApilada(escala: escala(.xxLarge), compacta: false))
    }

    func testElSubtituloCortoSoloVaConLaCabeceraCompactaYLetraSinAccesibilidad() {
        XCTAssertTrue(TaquillaCabeceraReglas.subtituloCorto(escala: escala(.large), compacta: true))
        XCTAssertTrue(TaquillaCabeceraReglas.subtituloCorto(escala: escala(.xxxLarge), compacta: true))
        XCTAssertFalse(TaquillaCabeceraReglas.subtituloCorto(escala: escala(.large), compacta: false))
        for tamano in tamanosDeAccesibilidad {
            XCTAssertFalse(TaquillaCabeceraReglas.subtituloCorto(escala: escala(tamano), compacta: true), "\(tamano)")
        }
    }

    func testElSubtituloCortoUsaDosRenglonesYElEnteroNoTieneLimite() {
        XCTAssertEqual(TaquillaCabeceraReglas.renglonesDelSubtitulo(escala: escala(.large), compacta: true), 2)
        XCTAssertNil(TaquillaCabeceraReglas.renglonesDelSubtitulo(escala: escala(.large), compacta: false))
        XCTAssertNil(TaquillaCabeceraReglas.renglonesDelSubtitulo(escala: escala(.accessibility5), compacta: true))
    }
}

// MARK: Subtítulo de la caja

final class TaqR8cSubtituloCajaTests: XCTestCase {

    func testElPrimerNombreEsLaPrimeraPalabra() {
        XCTAssertEqual(TaquillaSubtituloCaja.primerNombre("Cajero de Pruebas"), "Cajero")
        XCTAssertEqual(TaquillaSubtituloCaja.primerNombre("  Ana   López "), "Ana")
        XCTAssertEqual(TaquillaSubtituloCaja.primerNombre("Ana"), "Ana")
    }

    func testDeUnCorreoSeUsaLoQueVaAntesDeLaArroba() {
        XCTAssertEqual(TaquillaSubtituloCaja.primerNombre("cajero.prueba@correo.com"), "cajero.prueba")
        XCTAssertEqual(TaquillaSubtituloCaja.primerNombre("@correo.com"), "@correo.com")
    }

    func testSinNombreNoHayPrimerNombre() {
        XCTAssertEqual(TaquillaSubtituloCaja.primerNombre(""), "")
        XCTAssertEqual(TaquillaSubtituloCaja.primerNombre("   "), "")
    }

    func testElSubtituloEnteroConservaElNombreCompleto() {
        XCTAssertEqual(
            TaquillaSubtituloCaja.texto(nombreCaja: "Caja 1", turnoAbierto: true, cajero: "Cajero de Pruebas", corto: false),
            "Caja 1 · Turno de Cajero de Pruebas"
        )
    }

    func testElSubtituloCortoDejaSoloElPrimerNombre() {
        let corto: String = TaquillaSubtituloCaja.texto(
            nombreCaja: "Caja 1", turnoAbierto: true, cajero: "Cajero de Pruebas", corto: true
        )
        XCTAssertEqual(corto, "Caja 1 · Turno de Cajero")
        XCTAssertLessThan(corto.count, "Caja 1 · Turno de Cajero de Pruebas".count)
    }

    func testCerradaYSinNombreDicenLoMismoEnLasDosVersiones() {
        for corto in [false, true] {
            XCTAssertEqual(
                TaquillaSubtituloCaja.texto(nombreCaja: "Caja 1", turnoAbierto: false, cajero: "Ana López", corto: corto),
                "Caja 1 · cerrada"
            )
            XCTAssertEqual(
                TaquillaSubtituloCaja.texto(nombreCaja: "Caja 2", turnoAbierto: true, cajero: "", corto: corto),
                "Caja 2 · turno abierto"
            )
        }
    }

    func testUnNombreEnBlancoNoDejaUnTurnoDeVacioEnLaVersionCorta() {
        XCTAssertEqual(
            TaquillaSubtituloCaja.texto(nombreCaja: "Caja 1", turnoAbierto: true, cajero: "   ", corto: true),
            "Caja 1 · turno abierto"
        )
    }
}

// MARK: «Quedan 36»

final class TaqR8cQuedanTests: XCTestCase {

    func testQuedanYLaCifraVanUnidosConEspacioSinSalto() {
        XCTAssertEqual(TaquillaTextos.quedan(36), "Quedan\u{00A0}36")
        XCTAssertEqual(TaquillaTextos.quedan(0), "Quedan\u{00A0}0")
    }

    func testNoHayEspaciosNormalesDondeSePodriaPartirElRenglon() {
        for libres in [0, 1, 36, 999, 1200] {
            XCTAssertFalse(TaquillaTextos.quedan(libres).contains(" "), "\(libres)")
        }
    }

    func testLaCifraSaleConElFormatoDeLaApp() {
        XCTAssertEqual(TaquillaTextos.quedan(1200), "Quedan\u{00A0}" + Formato.entero(1200))
    }

    func testSeLeeComoDosPalabrasEnVozAlta() {
        // El espacio sin salto es un espacio para VoiceOver: se separa en «Quedan» y la cifra.
        let partes: [String] = TaquillaTextos.quedan(36).components(separatedBy: TaquillaTextos.espacioSinSalto)
        XCTAssertEqual(partes, ["Quedan", "36"])
    }
}
