import SwiftUI
import XCTest
@testable import BlackTicket

// Reglas de pantalla de las apps de equipo (Promotor, Taquilla y Puerta): cuándo hay riel, cuánto mide la columna, si el
// teclado numérico cabe y de qué color va la letra del avatar. Gemela de `AdaptativoTest.kt` de Android (commit 307a157).

final class AdaptableEquipoTests: XCTestCase {

    // MARK: Riel y columnas

    func testElRielEmpiezaALos600PuntosOConElAparatoAcostado() {
        XCTAssertFalse(MedidasEquipo.usaRiel(ancho: 390, alto: 844), "Teléfono de pie: barra abajo")
        XCTAssertFalse(MedidasEquipo.usaRiel(ancho: 599, alto: 900))
        XCTAssertTrue(MedidasEquipo.usaRiel(ancho: 600, alto: 900), "Desde 600 pt, riel")
        XCTAssertTrue(MedidasEquipo.usaRiel(ancho: 844, alto: 390), "Teléfono acostado: riel")
        XCTAssertTrue(MedidasEquipo.usaRiel(ancho: 820, alto: 1180), "iPad de pie: riel")
        XCTAssertFalse(MedidasEquipo.usaRiel(ancho: 390, alto: 390))
    }

    func testLasColumnasNoPasanDeSuTopeYNuncaSonNegativas() {
        XCTAssertEqual(MedidasEquipo.anchoDeColumna(disponible: 1024, maximo: MedidasEquipo.columnaMax, margen: 16), 600)
        XCTAssertEqual(MedidasEquipo.anchoDeColumna(disponible: 390, maximo: MedidasEquipo.columnaMax, margen: 16), 358)
        XCTAssertEqual(MedidasEquipo.anchoDeColumna(disponible: 20, maximo: MedidasEquipo.columnaMax, margen: 16), 0)
        XCTAssertEqual(MedidasEquipo.tecladoMax, 480)
        XCTAssertEqual(MedidasEquipo.escanerMax, 480)
        XCTAssertEqual(MedidasEquipo.columnaMax, 600)
        XCTAssertEqual(MedidasEquipo.perfilMax, 640)
        XCTAssertEqual(MedidasEquipo.promotorMax, 720)
        XCTAssertEqual(MedidasEquipo.letraTope, 1.3)
    }

    // MARK: Teclado de la caja

    func testElTecladoNecesitaCuatroFilasDe56() {
        XCTAssertEqual(ReglasTeclado.altoMinimo, 4 * 56 + 3 * 8)
        XCTAssertEqual(ReglasTeclado.altoMinimo, 248)
        XCTAssertTrue(ReglasTeclado.cabe(alto: 248))
        XCTAssertFalse(ReglasTeclado.cabe(alto: 247.9))
        XCTAssertTrue(ReglasTeclado.cabe(alto: 700))
        XCTAssertFalse(ReglasTeclado.cabe(alto: 120), "Teléfono acostado con teclado del sistema: no cabe, va el campo")
    }

    func testLaAlturaDeLaTeclaSeRepartePeroSeAcota() {
        XCTAssertEqual(ReglasTeclado.alturaDeTecla(alto: 1000), 96, "Tope de 96")
        XCTAssertEqual(ReglasTeclado.alturaDeTecla(alto: 200), 56, "Piso de 56")
        XCTAssertEqual(ReglasTeclado.alturaDeTecla(alto: 400), 94, accuracy: 0.001)
        XCTAssertEqual(ReglasTeclado.alturaDeTecla(alto: 248), 56, accuracy: 0.001)
    }

    func testLoQueSeEscribeEnElCampoPasaPorLasReglasDelTeclado() {
        XCTAssertEqual(filtrarMonto("1,5"), "1.5", "La coma cuenta como punto")
        XCTAssertEqual(filtrarMonto("abc"), "")
        XCTAssertEqual(filtrarMonto("12.345"), "12.34", "Dos decimales")
        XCTAssertEqual(filtrarMonto("123456789"), "1234567", "Siete enteros")
        XCTAssertEqual(filtrarMonto("1.2.3"), "1.23", "Un solo punto")
        XCTAssertEqual(filtrarMonto("007"), "7", "Sin ceros a la izquierda")
        XCTAssertEqual(filtrarMonto(".5"), "0.5")
        XCTAssertEqual(filtrarMonto("$ 1,5"), "1.5", "El símbolo y los espacios se ignoran")
        XCTAssertEqual(filtrarMonto("٣"), "", "Solo dígitos ASCII")
        XCTAssertEqual(filtrarMonto(""), "")
    }

    func testLaHojaDeAbrirCajaTieneCuatroEstadosConPrioridad() {
        XCTAssertEqual(estadoDeApertura(abriendo: false, enLinea: true, error: nil), .listo)
        XCTAssertEqual(estadoDeApertura(abriendo: true, enLinea: true, error: nil), .abriendo)
        XCTAssertEqual(estadoDeApertura(abriendo: false, enLinea: false, error: nil), .sinSenal)
        XCTAssertEqual(estadoDeApertura(abriendo: false, enLinea: true, error: "No se pudo"), .error)
        XCTAssertEqual(estadoDeApertura(abriendo: true, enLinea: false, error: "No se pudo"), .abriendo, "Abriendo manda sobre todo")
        XCTAssertEqual(estadoDeApertura(abriendo: false, enLinea: false, error: "No se pudo"), .sinSenal, "Sin señal manda sobre el error")
    }

    func testLosTextosDeAbrirCajaDicenPorQue() {
        XCTAssertEqual(TextosApertura.abriendo, "Abriendo el turno…")
        XCTAssertTrue(TextosApertura.sinSenal.contains("Sin señal"))
        XCTAssertTrue(TextosApertura.sinSenal.contains("conexión"))
        XCTAssertEqual(TextosApertura.botonReintentar, "Reintentar")
        XCTAssertTrue(TextosApertura.botonSinSenal.contains("Sin señal"))
    }

    // MARK: Avatar legible

    func testElContrasteDeWcagEsElDeLaFormula() {
        XCTAssertEqual(contrasteWcag(0xFFFFFF, 0x000000), 21, accuracy: 0.01)
        XCTAssertEqual(contrasteWcag(0x777777, 0x777777), 1, accuracy: 0.001)
        XCTAssertEqual(contrasteWcag(0xFFFFFF, 0x000000), contrasteWcag(0x000000, 0xFFFFFF), accuracy: 0.0001)
    }

    func testElAvatarSobreFondoClaroLlevaTintaOscura() {
        XCTAssertTrue(avatarUsaTintaOscura(fondo: 0xD9901F), "Ámbar de la taquilla: el blanco no llega a 3:1")
        XCTAssertTrue(avatarUsaTintaOscura(fondo: 0x4ADE80), "Verde claro de la puerta en oscuro")
        XCTAssertGreaterThanOrEqual(contrasteWcag(TintaAvatar.oscura, 0xD9901F), 3)
        XCTAssertGreaterThanOrEqual(contrasteWcag(TintaAvatar.oscura, 0x4ADE80), 3)
    }

    func testElAvatarSobreFondoOscuroSigueBlanco() {
        XCTAssertFalse(avatarUsaTintaOscura(fondo: 0x15803D), "Verde de la puerta")
        XCTAssertFalse(avatarUsaTintaOscura(fondo: 0x1E7A55), "Verde del promotor")
        XCTAssertFalse(avatarUsaTintaOscura(fondo: 0x141414), "Tinta del admin")
        XCTAssertFalse(avatarUsaTintaOscura(fondo: 0xA68A6B), "Cobre: el blanco llega a 3:1")
        XCTAssertFalse(avatarUsaTintaOscura(fondo: 0x000000))
    }

    func testLosColoresDeLosPerfilesSeLeenComoHexadecimal() {
        XCTAssertEqual(Color(hex: 0xD9901F).hexSRGB, 0xD9901F)
        XCTAssertEqual(Color(hex: 0x1A1205).hexSRGB, 0x1A1205)
        XCTAssertEqual(Color(hex: 0xFFFFFF).hexSRGB, 0xFFFFFF)
    }
}
