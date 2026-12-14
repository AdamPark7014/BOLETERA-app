import SwiftUI
import XCTest
@testable import BlackTicket

/// Ronda 3 del capataz, perfil Promotor (iOS): dos columnas en pantallas anchas, textos que no se parten y etiquetas de la
/// gráfica. Todo son funciones puras: se prueban sin pantalla.
final class PromotorRonda4Tests: XCTestCase {

    // MARK: PR-03 · medidas

    func testElTelefonoDePieVaEnUnaColumnaYLaTabletEnDos() {
        // iPhone 16 Pro de pie: 402 pt. iPhone acostado sin el riel (96 pt): unos 778. iPad 11" de pie sin riel: 738.
        XCTAssertFalse(PromotorMedidas.usaDosColumnas(ancho: 402))
        XCTAssertFalse(PromotorMedidas.usaDosColumnas(ancho: 699))
        XCTAssertTrue(PromotorMedidas.usaDosColumnas(ancho: 700))
        XCTAssertTrue(PromotorMedidas.usaDosColumnas(ancho: 738))
        XCTAssertTrue(PromotorMedidas.usaDosColumnas(ancho: 1084))
    }

    func testLaColumnaNuncaPasaDelTope() {
        XCTAssertEqual(PromotorMedidas.anchoDeColumna(disponible: 402), 402)
        XCTAssertEqual(PromotorMedidas.anchoDeColumna(disponible: 1084), 1040)
        XCTAssertEqual(PromotorMedidas.anchoDeColumna(disponible: 2000), PromotorMedidas.anchoMaximo)
        XCTAssertEqual(PromotorMedidas.anchoDeColumna(disponible: -5), 0)
    }

    func testCadaColumnaEsLaMitadDeLoQueQuedaTrasLosMargenesYElHueco() {
        // iPad de pie: 738 de zona, 16 de margen a cada lado y 16 entre columnas = 345 cada una.
        XCTAssertEqual(PromotorMedidas.anchoDeCadaColumna(columna: 738, margen: 16, hueco: 16), 345)
        XCTAssertEqual(PromotorMedidas.anchoDeCadaColumna(columna: 10, margen: 16, hueco: 16), 0)
    }

    func testElHeroeDeUnaColumnaCabeConSusTresElementosEnUnIpadDePie() {
        // «8», «de 80» y «10 %» necesitan unos 200 pt; la columna del iPad de pie da más de 300 menos el relleno de 40.
        let columna = PromotorMedidas.anchoDeCadaColumna(columna: 738, margen: 16, hueco: 16)
        XCTAssertGreaterThan(columna - 40, 200)
    }

    // MARK: PR-10 · el punto no queda colgado

    func testLosSeparadoresSePeganALasPalabrasDeAmbosLados() {
        let pegado = PromotorTextoLinea.pegarSeparadores("mié 16 de dic · 2:00 p.m. · en 3 días")
        XCTAssertFalse(pegado.contains(" · "))
        XCTAssertEqual(pegado.components(separatedBy: "\u{00A0}·\u{00A0}").count, 3)
        // El texto visible es el mismo: solo cambian los espacios.
        XCTAssertEqual(
            pegado.replacingOccurrences(of: "\u{00A0}", with: " "),
            "mié 16 de dic · 2:00 p.m. · en 3 días")
    }

    func testUnTextoSinSeparadoresNoCambia() {
        XCTAssertEqual(PromotorTextoLinea.pegarSeparadores("Noche Indie"), "Noche Indie")
        XCTAssertEqual(PromotorTextoLinea.pegarSeparadores(""), "")
    }

    // MARK: PR-04 · encabezado del selector

    func testElEncabezadoDelSelectorConVariosEventos() {
        XCTAssertEqual(
            PromotorEncabezadoTexto.texto(posicion: "1 de 2 eventos", puedeCambiar: true, letraGrande: false),
            "1 de 2 eventos · toca para cambiar")
    }

    func testConLetraGrandeElEncabezadoNoArrastraElInvitar() {
        XCTAssertEqual(
            PromotorEncabezadoTexto.texto(posicion: "1 de 2 eventos", puedeCambiar: true, letraGrande: true),
            "1 de 2 eventos")
        XCTAssertEqual(PromotorEncabezadoTexto.texto(posicion: nil, puedeCambiar: true, letraGrande: true), "Evento")
    }

    func testConUnSoloEventoDiceTuEvento() {
        XCTAssertEqual(PromotorEncabezadoTexto.texto(posicion: nil, puedeCambiar: false, letraGrande: false), "Tu evento")
        XCTAssertEqual(PromotorEncabezadoTexto.texto(posicion: nil, puedeCambiar: false, letraGrande: true), "Tu evento")
    }

    // MARK: PR-13 · Entradas

    func testSinEntradasEnLaUltimaHoraEsUnCeroNeutro() {
        XCTAssertEqual(PromotorEntradasTexto.ultimaHora(0), "0")
        XCTAssertFalse(PromotorEntradasTexto.ultimaHoraTieneMovimiento(0))
        XCTAssertEqual(PromotorEntradasTexto.ultimaHora(35), "+35")
        XCTAssertTrue(PromotorEntradasTexto.ultimaHoraTieneMovimiento(35))
        XCTAssertEqual(PromotorEntradasTexto.ultimaHora(1200), "+1,200")
    }

    func testElAnilloVacioEsMasChicoYConLetraGrandeCrece() {
        XCTAssertEqual(PromotorEntradasTexto.ladoDelAnillo(adentro: 0, letraGrande: false), 150)
        XCTAssertEqual(PromotorEntradasTexto.ladoDelAnillo(adentro: 12, letraGrande: false), 190)
        XCTAssertEqual(PromotorEntradasTexto.ladoDelAnillo(adentro: 12, letraGrande: true), 230)
    }

    // MARK: PR-14 · etiquetas de la gráfica

    func testLasEtiquetasDeBoletosCabenHastaDoceBarras() {
        XCTAssertTrue(PromotorEtiquetasGrafica.mostrar(puntos: 1, metrica: .boletos))
        XCTAssertTrue(PromotorEtiquetasGrafica.mostrar(puntos: 12, metrica: .boletos))
        XCTAssertFalse(PromotorEtiquetasGrafica.mostrar(puntos: 13, metrica: .boletos))
        XCTAssertFalse(PromotorEtiquetasGrafica.mostrar(puntos: 0, metrica: .boletos))
    }

    func testLasEtiquetasDeIngresoSonMasAnchasYSoloVanConPocasBarras() {
        XCTAssertTrue(PromotorEtiquetasGrafica.mostrar(puntos: 5, metrica: .ingreso))
        XCTAssertFalse(PromotorEtiquetasGrafica.mostrar(puntos: 6, metrica: .ingreso))
    }

    func testElTextoDeLaEtiquetaSigueLaMetrica() {
        XCTAssertEqual(PromotorEtiquetasGrafica.texto(3, metrica: .boletos), "3")
        XCTAssertEqual(PromotorEtiquetasGrafica.texto(900, metrica: .ingreso), Formato.pesos(900))
    }
}
