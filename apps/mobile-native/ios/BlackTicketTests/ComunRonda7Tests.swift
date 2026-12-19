import SwiftUI
import XCTest
@testable import BlackTicket

// Ronda 7 de lo COMÚN (capataz R6): un solo «Cerrar sesión», un solo borde de control y el Perfil en dos columnas.
// Lógica pura: no dibuja nada.

final class ComunR7CerrarSesionTests: XCTestCase {

    private let pieles: [(nombre: String, piel: Piel)] = [
        (nombre: "comprador", piel: Pieles.comprador),
        (nombre: "admin", piel: Pieles.admin),
        (nombre: "adminOscuro", piel: Pieles.adminOscuro),
        (nombre: "promotor", piel: Pieles.promotor),
        (nombre: "taquilla", piel: Pieles.taquilla),
        (nombre: "puerta", piel: Pieles.puerta),
    ]

    func testElTextoBlancoSobreElRojoUnicoLlegaA45() {
        XCTAssertGreaterThanOrEqual(ControlesComunes.contrasteTextoSobreRojo, PielContraste.minimo)
    }

    func testElRojoUnicoSeSeparaDelFondoYDeLaSuperficieDeCadaPielAlMenos3a1() {
        for caso in pieles {
            let conFondo: Double = contrasteWcag(ControlesComunes.rojoCierre, caso.piel.hex.fondo)
            let conSuperficie: Double = contrasteWcag(ControlesComunes.rojoCierre, caso.piel.hex.superficie)
            XCTAssertGreaterThanOrEqual(conFondo, 3.0, "piel \(caso.nombre) contra el fondo: \(conFondo):1")
            XCTAssertGreaterThanOrEqual(conSuperficie, 3.0, "piel \(caso.nombre) contra la superficie: \(conSuperficie):1")
        }
    }

    /// Antes cada perfil pintaba su propio rojo en la hoja (taquilla 4,65:1, promotor 5,44:1, puerta 6,47:1): ahora es el mismo.
    func testElRojoDeLaHojaYDelBotonEsUnoSoloEnTodasLasPieles() {
        let unico: Color = Color(hex: ControlesComunes.rojoCierre)
        for caso in pieles {
            XCTAssertEqual(caso.piel.rojoCierre, unico, "piel \(caso.nombre)")
        }
    }

    func testElBordeDeControlLlegaA3a1ContraElFondoYLaSuperficieDeCadaPiel() {
        for caso in pieles {
            let borde: UInt32 = caso.piel.bordeControlHex
            let conFondo: Double = contrasteWcag(borde, caso.piel.hex.fondo)
            let conSuperficie: Double = contrasteWcag(borde, caso.piel.hex.superficie)
            XCTAssertGreaterThanOrEqual(conFondo, ControlesComunes.minimoBordeDeControl, "piel \(caso.nombre) fondo: \(conFondo):1")
            XCTAssertGreaterThanOrEqual(conSuperficie, ControlesComunes.minimoBordeDeControl, "piel \(caso.nombre) superficie: \(conSuperficie):1")
        }
    }

    /// El borde suave de la piel (para separar tarjetas) NO llegaba a 3:1: sin el ajuste el contorno del botón seguiría invisible.
    func testElBordeSuaveDeLaPielNoLlegabaA3a1ContraSuFondo() {
        for caso in pieles {
            let crudo: Double = contrasteWcag(caso.piel.hex.borde, caso.piel.hex.fondo)
            XCTAssertLessThan(crudo, ControlesComunes.minimoBordeDeControl, "piel \(caso.nombre): \(crudo):1")
        }
    }

    func testUnBordeQueYaContrastaSeQuedaIgual() {
        let igual: UInt32 = ControlesComunes.bordeDeControl(borde: 0x808080, fondo: 0x000000, superficie: 0x101010)
        XCTAssertEqual(igual, 0x808080)
    }

    func testElBordeDeControlAclaraEnPielOscuraYOscureceEnPielClara() {
        let oscura: UInt32 = ControlesComunes.bordeDeControl(borde: 0x2A2A2A, fondo: 0x000000, superficie: 0x141414)
        XCTAssertGreaterThan(luminanciaRelativa(oscura), luminanciaRelativa(0x2A2A2A))
        let clara: UInt32 = ControlesComunes.bordeDeControl(borde: 0xDDE6DF, fondo: 0xF3F6F2, superficie: 0xFFFFFF)
        XCTAssertLessThan(luminanciaRelativa(clara), luminanciaRelativa(0xDDE6DF))
    }

    func testElTextoDeLaHojaDiceElAparatoYAgregaElAvisoDelPerfil() {
        let ipad: String = TextosSalida.mensaje(perfil: .puerta, aparato: "iPad", aviso: "Tienes 2 escaneos sin enviar.")
        XCTAssertTrue(ipad.contains("en este iPad"), ipad)
        XCTAssertTrue(ipad.hasSuffix("Tienes 2 escaneos sin enviar."), ipad)
        XCTAssertFalse(ipad.contains("teléfono"), ipad)
    }
}

final class ComunR7PerfilEnDosColumnasTests: XCTestCase {

    func testDesdeSetecientosPuntosYConLetraNormalVaEnDosColumnas() {
        XCTAssertTrue(MedidasEquipo.perfilEnDosColumnas(ancho: 700, letraGrande: false))
        XCTAssertTrue(MedidasEquipo.perfilEnDosColumnas(ancho: 820, letraGrande: false))
        XCTAssertTrue(MedidasEquipo.perfilEnDosColumnas(ancho: 1180, letraGrande: false))
        XCTAssertTrue(MedidasEquipo.perfilEnDosColumnas(ancho: 756, letraGrande: false), "iPhone acostado con riel")
    }

    func testConPocoAnchoOConLetraGrandeSigueEnUnaColumna() {
        XCTAssertFalse(MedidasEquipo.perfilEnDosColumnas(ancho: 699, letraGrande: false))
        XCTAssertFalse(MedidasEquipo.perfilEnDosColumnas(ancho: 390, letraGrande: false))
        XCTAssertFalse(MedidasEquipo.perfilEnDosColumnas(ancho: 1180, letraGrande: true))
        XCTAssertFalse(MedidasEquipo.perfilEnDosColumnas(ancho: 820, letraGrande: true))
    }

    func testLaColumnaDelPerfilEs640EnUnaColumnaY1040EnDos() {
        XCTAssertEqual(MedidasEquipo.columnaDePerfil(dosColumnas: false), MedidasEquipo.perfilMax)
        XCTAssertEqual(MedidasEquipo.columnaDePerfil(dosColumnas: true), 1040)
        XCTAssertEqual(MedidasEquipo.columnaDePerfil(dosColumnas: false, columnaUnica: 1040), 1040)
        XCTAssertEqual(MedidasEquipo.columnaDePerfil(dosColumnas: true, columnaUnica: 320), 1040)
    }

    /// El título de Ventas, Entradas y Perfil del promotor empieza en la misma x: las tres usan la misma columna.
    func testLaColumnaDelPerfilEnDosColumnasEsLaDelPromotor() {
        XCTAssertEqual(MedidasEquipo.perfilDosColumnasMax, PromotorMedidas.anchoMaximo)
        XCTAssertEqual(MedidasEquipo.perfilDosColumnasDesde, PromotorMedidas.dosColumnasDesde)
    }

    // PR4-08: «Pídesela a él» daba por hecho quién administra la cuenta.
    func testLaBajaDeCuentaNoDaPorHechoQuienAdministra() {
        XCTAssertFalse(BajaDeCuenta.textoEquipo.contains("a él"), BajaDeCuenta.textoEquipo)
        XCTAssertTrue(BajaDeCuenta.textoEquipo.contains("administrador"), BajaDeCuenta.textoEquipo)
        XCTAssertTrue(BajaDeCuenta.textoEquipo.contains("esa persona"), BajaDeCuenta.textoEquipo)
    }
}

final class ComunR7FilaTests: XCTestCase {

    func testElValorDestacadoNaceApagadoYSePuedeEncender() {
        let normal = DatosFila(titulo: "Escaneos", valor: "12")
        XCTAssertFalse(normal.valorDestacado)
        let destacada = DatosFila(titulo: "Escaneos", valor: "12", chevron: false, valorDestacado: true)
        XCTAssertTrue(destacada.valorDestacado)
        XCTAssertEqual(destacada.valor, "12")
    }
}
