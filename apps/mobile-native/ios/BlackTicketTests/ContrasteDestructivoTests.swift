import SwiftUI
import XCTest
@testable import BlackTicket

/// El botón destructivo (cerrar sesión, borrar, anular, cerrar caja) lleva texto blanco sobre un rojo de relleno que llega a
/// 4.5:1 en TODAS las pieles. Antes usaba el `peligro` de la piel, pensado como texto sobre fondo oscuro: 2.28:1 en la
/// taquilla, 2.39:1 en el admin oscuro y 3.3:1 en el comprador (ronda 3 del capataz: TQ3-01, ADM-R3-02 y COMP-R3-07).
final class ContrasteDestructivoTests: XCTestCase {

    private let pieles: [(nombre: String, piel: Piel)] = [
        (nombre: "comprador", piel: Pieles.comprador),
        (nombre: "admin", piel: Pieles.admin),
        (nombre: "adminOscuro", piel: Pieles.adminOscuro),
        (nombre: "promotor", piel: Pieles.promotor),
        (nombre: "taquilla", piel: Pieles.taquilla),
        (nombre: "puerta", piel: Pieles.puerta),
    ]

    func testElTextoBlancoSobreElRellenoDestructivoLlegaA45EnCadaPiel() {
        for caso in pieles {
            let relleno: UInt32 = PielContraste.rellenoDestructivo(caso.piel.hex.peligro)
            let contraste: Double = contrasteWcag(0xFFFFFF, relleno)
            XCTAssertGreaterThanOrEqual(contraste, PielContraste.minimo, "piel \(caso.nombre): \(contraste):1")
        }
    }

    func testElContrasteQueSeMideEsElDelRellenoQueSePinta() {
        for caso in pieles {
            let relleno: UInt32 = PielContraste.rellenoDestructivo(caso.piel.hex.peligro)
            XCTAssertEqual(
                PielContraste.contrasteBotonDestructivo(caso.piel), contrasteWcag(0xFFFFFF, relleno), accuracy: 0.0001,
                "piel \(caso.nombre)")
        }
    }

    /// Los rojos de las pieles de la taquilla, el admin oscuro y el comprador NO llegaban: sin el relleno propio, el botón
    /// seguiría fallando. Si algún día cambian estos rojos y pasan solos, esta prueba avisa de que el ajuste ya no hace falta.
    func testLosRojosCrudosDeTaquillaAdminOscuroYCompradorNoLlegabanA45() {
        let crudos: [UInt32] = [
            Pieles.taquilla.hex.peligro, Pieles.adminOscuro.hex.peligro, Pieles.comprador.hex.peligro,
        ]
        for rojo in crudos {
            XCTAssertLessThan(contrasteWcag(0xFFFFFF, rojo), PielContraste.minimo)
        }
    }

    func testUnRojoQueYaContrastaSeQuedaIgual() {
        for caso in pieles {
            let crudo: UInt32 = caso.piel.hex.peligro
            if contrasteWcag(0xFFFFFF, crudo) >= PielContraste.minimo {
                XCTAssertEqual(PielContraste.rellenoDestructivo(crudo), crudo, "piel \(caso.nombre)")
            }
        }
    }

    func testElRellenoNuncaEsMasClaroQueElRojoDeLaPiel() {
        for caso in pieles {
            let crudo: UInt32 = caso.piel.hex.peligro
            let relleno: UInt32 = PielContraste.rellenoDestructivo(crudo)
            XCTAssertLessThanOrEqual(luminanciaRelativa(relleno), luminanciaRelativa(crudo) + 0.0001, "piel \(caso.nombre)")
        }
    }

    /// Oscurecer no lo vuelve café ni gris: sigue siendo un rojo (el canal rojo manda sobre el verde y el azul).
    func testElRellenoSigueSiendoRojo() {
        for caso in pieles {
            let relleno: UInt32 = PielContraste.rellenoDestructivo(caso.piel.hex.peligro)
            let rojo: UInt32 = (relleno >> 16) & 0xFF
            let verde: UInt32 = (relleno >> 8) & 0xFF
            let azul: UInt32 = relleno & 0xFF
            XCTAssertGreaterThan(rojo, verde + 40, "piel \(caso.nombre)")
            XCTAssertGreaterThan(rojo, azul + 40, "piel \(caso.nombre)")
        }
    }

    func testElRellenoDeLaPielEsElMismoQueElDeLaFuncionPura() {
        for caso in pieles {
            XCTAssertEqual(
                caso.piel.peligroRelleno, Color(hex: PielContraste.rellenoDestructivo(caso.piel.hex.peligro)),
                "piel \(caso.nombre)")
        }
    }
}
