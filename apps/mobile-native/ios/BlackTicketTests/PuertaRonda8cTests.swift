import SwiftUI
import XCTest
@testable import BlackTicket

// Ronda 8c de la PUERTA (tanda 7b del capataz R7, 20-12-2026): las reglas puras de lo que el capataz tachó con letra grande,
// letra máxima y el teléfono acostado. Lógica pura: no dibuja nada ni lee el reloj.

// MARK: PU7-01 · el veredicto se aprieta antes de desplazarse

final class PuertaR8cVeredictoApretadoTests: XCTestCase {

    /// Las medidas de un teléfono de pie con la palabra «ENTRÓ» (la de «YA ENTRÓ»).
    private func medidasDeTelefono() -> MedidasVeredicto {
        ReglasVeredicto.medidas(ancho: 402, alto: 781, palabra: "ENTRÓ")
    }

    func testElNivelCeroDevuelveLasMismasMedidas() {
        let m: MedidasVeredicto = medidasDeTelefono()
        XCTAssertEqual(VeredictoApretado.medidas(m, nivel: 0), m)
        XCTAssertEqual(VeredictoApretado.medidas(m, nivel: -1), m)
    }

    func testCadaNivelReduceLasMedidasPeroNuncaBajaDeSuPiso() {
        let m: MedidasVeredicto = medidasDeTelefono()
        let niveles: [Int] = [1, 2]
        for nivel in niveles {
            let a: MedidasVeredicto = VeredictoApretado.medidas(m, nivel: nivel)
            let f: CGFloat = VeredictoApretado.factor(nivel: nivel)
            XCTAssertEqual(a.palabra, max(m.palabra * f, VeredictoApretado.pisoDePalabra), accuracy: 0.001)
            XCTAssertEqual(a.titular, max(m.titular * f, VeredictoApretado.pisoDeTitular), accuracy: 0.001)
            XCTAssertEqual(a.detalle, max(m.detalle * f, VeredictoApretado.pisoDeDetalle), accuracy: 0.001)
            XCTAssertEqual(a.instruccion, max(m.instruccion * f, VeredictoApretado.pisoDeDetalle), accuracy: 0.001)
            XCTAssertLessThan(a.palabra, m.palabra)
            XCTAssertGreaterThanOrEqual(a.palabra, VeredictoApretado.pisoDePalabra)
            XCTAssertGreaterThanOrEqual(a.titular, VeredictoApretado.pisoDeTitular)
            XCTAssertGreaterThanOrEqual(a.detalle, VeredictoApretado.pisoDeDetalle)
        }
    }

    func testElNivelDosEsMasChicoQueElUnoYElUnoQueElCero() {
        let m: MedidasVeredicto = medidasDeTelefono()
        let n1: MedidasVeredicto = VeredictoApretado.medidas(m, nivel: 1)
        let n2: MedidasVeredicto = VeredictoApretado.medidas(m, nivel: 2)
        XCTAssertLessThan(VeredictoApretado.factor(nivel: 2), VeredictoApretado.factor(nivel: 1))
        XCTAssertLessThan(VeredictoApretado.factor(nivel: 1), VeredictoApretado.factor(nivel: 0))
        XCTAssertLessThan(n2.palabra, n1.palabra)
        XCTAssertLessThan(n1.palabra, m.palabra)
        XCTAssertLessThanOrEqual(n2.titular, n1.titular)
        XCTAssertLessThanOrEqual(n1.titular, m.titular)
        XCTAssertEqual(VeredictoApretado.niveles, 2, "Hay dos intentos de apretar antes de desplazar")
    }

    func testApretarNoCambiaElAnchoDelTextoYPasaALaHojaCompacta() {
        let m: MedidasVeredicto = medidasDeTelefono()
        XCTAssertFalse(m.compacta, "Un teléfono de pie empieza con la hoja alta")
        let n1: MedidasVeredicto = VeredictoApretado.medidas(m, nivel: 1)
        let n2: MedidasVeredicto = VeredictoApretado.medidas(m, nivel: 2)
        XCTAssertEqual(n1.anchoTexto, m.anchoTexto)
        XCTAssertEqual(n2.anchoTexto, m.anchoTexto)
        XCTAssertTrue(n1.compacta)
        XCTAssertTrue(n2.compacta)
    }

    func testUnaMedidaQueYaEstaPorDebajoDelPisoNoSeAgranda() {
        let chica = MedidasVeredicto(
            palabra: 40, titular: 20, detalle: 15, instruccion: 15, anchoTexto: 300, compacta: true
        )
        let n2: MedidasVeredicto = VeredictoApretado.medidas(chica, nivel: 2)
        XCTAssertEqual(n2.palabra, 40)
        XCTAssertEqual(n2.titular, 20)
        XCTAssertEqual(n2.detalle, 15)
        XCTAssertEqual(n2.instruccion, 15)
    }

    func testElPisoDelDetalleSostieneLos16PuntosDelQuiosco() {
        // El detalle se usa hasta a 0.9× («Boleto BT-…», el tipo de boleto): nunca por debajo de 16 pt.
        XCTAssertGreaterThanOrEqual(VeredictoApretado.pisoDeDetalle * 0.9, QuioscoPuerta.letraMinima)
        // El titular se usa hasta a 0.9× (el motivo del rechazo).
        XCTAssertGreaterThanOrEqual(VeredictoApretado.pisoDeTitular * 0.9, QuioscoPuerta.letraMinima)
    }

    func testElTopeDeLetraSoloBajaEnElNivelDos() {
        XCTAssertEqual(VeredictoApretado.topeDeLetra(nivel: 0), MedidasEquipo.letraTopeDinamica)
        XCTAssertEqual(VeredictoApretado.topeDeLetra(nivel: 1), MedidasEquipo.letraTopeDinamica)
        XCTAssertEqual(VeredictoApretado.topeDeLetra(nivel: 2), DynamicTypeSize.xLarge)
        XCTAssertLessThan(VeredictoApretado.topeDeLetra(nivel: 2), VeredictoApretado.topeDeLetra(nivel: 1))
        // Con el tope del nivel 2 el texto fijo de 16 pt sigue en 16 pt o más.
        XCTAssertGreaterThanOrEqual(Adaptable.escalaDeLetra(VeredictoApretado.topeDeLetra(nivel: 2)), 1.0)
    }

    func testElDesplazamientoDejaAireYUnDesvanecido() {
        XCTAssertGreaterThanOrEqual(VeredictoApretado.aireAbajoConScroll, VeredictoApretado.altoDelDesvanecido,
                                    "Lo último se lee entero: el aire de abajo es al menos tan alto como el desvanecido")
        XCTAssertGreaterThan(VeredictoApretado.altoDelDesvanecido, 0)
    }
}

// MARK: PU7-02 / PU7-03 / PU7-09 · la hoja de «Dejar pasar»

final class PuertaR8cHojaAdmisionTests: XCTestCase {

    func testElPieSeAcomodaAntesQueElCuerpo() {
        XCTAssertGreaterThan(HojaAdmisionR9.prioridadDelPie, HojaAdmisionR9.prioridadDelCuerpo)
    }

    func testLaEscalaEfectivaNuncaPasaDelTopeDeLasBarras() {
        let tope: CGFloat = Adaptable.escalaDeLetra(MedidasEquipo.letraTopeDinamica)
        XCTAssertEqual(HojaAdmisionR9.escalaEfectiva(3.12), tope, accuracy: 0.0001)
        XCTAssertEqual(HojaAdmisionR9.escalaEfectiva(Adaptable.escalaDeLetra(DynamicTypeSize.accessibility5)), tope, accuracy: 0.0001)
        XCTAssertEqual(HojaAdmisionR9.escalaEfectiva(1.0), 1.0, accuracy: 0.0001)
        XCTAssertEqual(HojaAdmisionR9.escalaEfectiva(1.2), 1.2, accuracy: 0.0001)
        XCTAssertEqual(HojaAdmisionR9.escalaEfectiva(0.82), 0.82, accuracy: 0.0001)
    }

    func testElTopeNoApagaLosReacomodosDeLetraGrande() {
        // Con letra máxima la hoja sigue poniendo el ícono arriba del texto, el chip en su fila y 4 renglones de botón.
        let maxima: CGFloat = Adaptable.escalaDeLetra(DynamicTypeSize.accessibility5)
        let acotada: CGFloat = HojaAdmisionR9.escalaEfectiva(maxima)
        XCTAssertTrue(EtiquetasDePuertaR8.iconoArriba(escalaDeLetra: acotada))
        XCTAssertTrue(EtiquetasDePuertaR8.chipEnSuPropiaFila(escalaDeLetra: acotada))
        XCTAssertEqual(
            EtiquetasDePuertaR8.renglonesMaximos(escalaDeLetra: acotada),
            EtiquetasDePuertaR8.renglonesMaximos(escalaDeLetra: maxima)
        )
        // Con letra normal no hay reacomodo ni tope.
        XCTAssertFalse(EtiquetasDePuertaR8.iconoArriba(escalaDeLetra: HojaAdmisionR9.escalaEfectiva(1.0)))
    }
}

// MARK: PU7-06 · el estado vacío con la pantalla baja

final class PuertaR8cEstadoVacioTests: XCTestCase {

    func testIconoYTituloEnLaMismaFilaSoloConPantallaBajaYLetraNormal() {
        XCTAssertTrue(EstadoVacioPuertaR9.enFila(alturaBaja: true, escalaDeLetra: 1.0))
        XCTAssertTrue(EstadoVacioPuertaR9.enFila(alturaBaja: true, escalaDeLetra: 1.24))
        XCTAssertFalse(EstadoVacioPuertaR9.enFila(alturaBaja: true, escalaDeLetra: 1.35), "Con letra grande, en columna")
        XCTAssertFalse(EstadoVacioPuertaR9.enFila(alturaBaja: false, escalaDeLetra: 1.0), "De pie, en columna")
    }

    func testConPantallaBajaElAireEsMenor() {
        XCTAssertEqual(EstadoVacioPuertaR9.relleno(alturaBaja: false), Esp.l)
        XCTAssertEqual(EstadoVacioPuertaR9.relleno(alturaBaja: true), Esp.s + Esp.mini)
        XCTAssertLessThan(EstadoVacioPuertaR9.relleno(alturaBaja: true), EstadoVacioPuertaR9.relleno(alturaBaja: false))
    }

    func testElDesplazamientoUnicoDejaAireAbajo() {
        XCTAssertGreaterThanOrEqual(EstadoVacioPuertaR9.aireAbajoDelDesplazamiento, Esp.l)
    }
}

// MARK: PU7-07 · el anillo de En vivo

final class PuertaR8cAnilloTests: XCTestCase {

    func testConLetraNormalElAnilloMideLoDeSiempre() {
        XCTAssertEqual(AnilloEnVivoR9.diametro(escalaDeLetra: 1.0), 124, accuracy: 0.0001)
        XCTAssertEqual(AnilloEnVivoR9.diametro(escalaDeLetra: 0.82), 124, accuracy: 0.0001, "Con letra chica no se encoge")
    }

    func testConLetraGrandeCreceHastaElTopeDeLasBarras() {
        let tope: CGFloat = Adaptable.escalaDeLetra(MedidasEquipo.letraTopeDinamica)
        XCTAssertEqual(AnilloEnVivoR9.diametro(escalaDeLetra: 1.2), 124 * 1.2, accuracy: 0.0001)
        XCTAssertEqual(AnilloEnVivoR9.diametro(escalaDeLetra: 3.12), 124 * tope, accuracy: 0.0001)
        XCTAssertEqual(
            AnilloEnVivoR9.diametro(escalaDeLetra: 3.12), AnilloEnVivoR9.diametro(escalaDeLetra: tope), accuracy: 0.0001
        )
    }

    func testElPorcentajeSeMideContraElHuecoDeAdentro() {
        XCTAssertEqual(AnilloEnVivoR9.anchoInterior(diametro: 124), 84, accuracy: 0.0001)
        let grande: CGFloat = AnilloEnVivoR9.diametro(escalaDeLetra: 3.12)
        XCTAssertGreaterThan(AnilloEnVivoR9.anchoInterior(diametro: grande), AnilloEnVivoR9.anchoInterior(diametro: 124))
        XCTAssertLessThan(AnilloEnVivoR9.anchoInterior(diametro: grande), grande - 2 * AnilloEnVivoR9.grosor + 0.0001)
        XCTAssertEqual(AnilloEnVivoR9.anchoInterior(diametro: 10), 40, accuracy: 0.0001, "Nunca menos de 40 pt")
    }
}

// MARK: PU7-10 · Escanear sin cámara

final class PuertaR8cSinCamaraTests: XCTestCase {

    func testSinCamaraLaCabeceraAcotaSuLetraYConCamaraNoCambiaNada() {
        XCTAssertEqual(EscanerSinCamaraR9.topeDeLetraDeLaCabecera(sinCamara: true), MedidasEquipo.letraTopeDinamica)
        XCTAssertEqual(EscanerSinCamaraR9.topeDeLetraDeLaCabecera(sinCamara: false), DynamicTypeSize.accessibility5)
        XCTAssertLessThan(
            EscanerSinCamaraR9.topeDeLetraDeLaCabecera(sinCamara: true),
            EscanerSinCamaraR9.topeDeLetraDeLaCabecera(sinCamara: false)
        )
    }

    func testElRellenoDeLaTarjetaBajaConLetraGrande() {
        XCTAssertEqual(EscanerSinCamaraR9.relleno(escalaDeLetra: 1.0), Esp.l)
        XCTAssertEqual(EscanerSinCamaraR9.relleno(escalaDeLetra: 1.29), Esp.l)
        XCTAssertEqual(EscanerSinCamaraR9.relleno(escalaDeLetra: 1.3), Esp.m)
        XCTAssertEqual(EscanerSinCamaraR9.relleno(escalaDeLetra: 3.12), Esp.m)
    }
}

// MARK: PU7-01 (7c) · ningún texto del veredicto termina en «…» con letra grande

final class PuertaR8cTextosDelVeredictoTests: XCTestCase {

    func testConLetraNormalQuedaElTopeDeSiempre() {
        let dos: Int? = 2
        let uno: Int? = 1
        XCTAssertEqual(TextosDelVeredictoR9.renglones(conLetraNormal: 2, escalaDeLetra: 1.0), dos, "El nombre y el tipo: 2 renglones")
        XCTAssertEqual(TextosDelVeredictoR9.renglones(conLetraNormal: 1, escalaDeLetra: 1.0), uno, "La función: 1 renglón")
        XCTAssertEqual(TextosDelVeredictoR9.renglones(conLetraNormal: 2, escalaDeLetra: 0.82), dos, "Con letra chica, igual")
        XCTAssertEqual(TextosDelVeredictoR9.renglones(conLetraNormal: 2, escalaDeLetra: 1.12), dos, "xLarge: el tope de siempre")
        XCTAssertEqual(TextosDelVeredictoR9.renglones(conLetraNormal: 2, escalaDeLetra: 1.29), dos, "Justo debajo de la letra grande")
    }

    func testDesdeLaLetraGrandeYaNoHayTopeDeRenglones() {
        XCTAssertNil(TextosDelVeredictoR9.renglones(conLetraNormal: 2, escalaDeLetra: Adaptable.letraGrande))
        XCTAssertNil(TextosDelVeredictoR9.renglones(conLetraNormal: 1, escalaDeLetra: 1.35), "xxxLarge: sin tope")
        XCTAssertNil(TextosDelVeredictoR9.renglones(conLetraNormal: 2, escalaDeLetra: 3.12), "Letra máxima: sin tope")
        let tope: CGFloat = Adaptable.escalaDeLetra(MedidasEquipo.letraTopeDinamica)
        XCTAssertNil(
            TextosDelVeredictoR9.renglones(conLetraNormal: 2, escalaDeLetra: tope),
            "La letra con que se dibuja la hoja (tope de las barras) ya es letra grande"
        )
    }

    func testElNivelDosDelVeredictoVuelveAlTopeDeSiempreSoloPorqueLaLetraBajaAXLarge() {
        // En el nivel 2 la hoja acota la letra a `xLarge` (1.12×): ahí el nombre ya no está en letra grande.
        let escalaNivelDos: CGFloat = Adaptable.escalaDeLetra(VeredictoApretado.topeDeLetra(nivel: 2))
        XCTAssertLessThan(escalaNivelDos, Adaptable.letraGrande)
        let dos: Int? = 2
        XCTAssertEqual(TextosDelVeredictoR9.renglones(conLetraNormal: 2, escalaDeLetra: escalaNivelDos), dos)
    }
}

// MARK: PU8-01 · el código del boleto crece con la letra

final class PuertaR8cCodigoDeBoletoTests: XCTestCase {

    func testConLetraNormalMideLoDeSiempre() {
        XCTAssertEqual(CodigoDeBoletoPuerta.puntos(escalaDeLetra: 1.0), 16, accuracy: 0.0001)
        XCTAssertEqual(CodigoDeBoletoPuerta.puntos(escalaDeLetra: 0.82), 16, accuracy: 0.0001, "Con letra chica no se encoge")
        XCTAssertEqual(CodigoDeBoletoPuerta.puntosBase, QuioscoPuerta.letraMinima, accuracy: 0.0001, "16 pt: el mínimo del quiosco")
    }

    func testCreceConLaLetraHastaElTopeDeLasBarras() {
        let tope: CGFloat = Adaptable.escalaDeLetra(MedidasEquipo.letraTopeDinamica)
        XCTAssertEqual(CodigoDeBoletoPuerta.puntos(escalaDeLetra: 1.2), 16 * 1.2, accuracy: 0.0001)
        XCTAssertEqual(CodigoDeBoletoPuerta.puntos(escalaDeLetra: 3.12), 16 * tope, accuracy: 0.0001)
        XCTAssertEqual(
            CodigoDeBoletoPuerta.puntos(escalaDeLetra: 3.12), CodigoDeBoletoPuerta.puntos(escalaDeLetra: tope), accuracy: 0.0001
        )
        XCTAssertGreaterThan(CodigoDeBoletoPuerta.puntos(escalaDeLetra: 3.12), CodigoDeBoletoPuerta.puntos(escalaDeLetra: 1.0))
    }

    func testNuncaBajaDelMinimoDelQuiosco() {
        let escalas: [CGFloat] = [0.5, 0.82, 1.0, 1.12, 1.35, 3.12]
        for escala in escalas {
            XCTAssertGreaterThanOrEqual(CodigoDeBoletoPuerta.puntos(escalaDeLetra: escala), QuioscoPuerta.letraMinima)
        }
    }

    func testUnCodigoDeVeintitresCaracteresSigueCabiendoEnUnRenglonConLaLetraMaxima() {
        // Por eso el tope: un monoespaciado mide ≈0.6 em por carácter y «CI-FUNCIONDEHOY-VIP-003» (23) debe caber en lo que deja
        // una fila de iPhone (402 pt − 32 de la lista − 32 de la fila − 26 del chevron y su aire ≈ 312 pt).
        let puntos: CGFloat = CodigoDeBoletoPuerta.puntos(escalaDeLetra: 3.12)
        let ancho: CGFloat = 23 * 0.6 * puntos
        XCTAssertLessThanOrEqual(ancho, 312)
    }
}
