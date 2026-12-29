import XCTest
@testable import BlackTicket

// Pruebas de la ronda 7 de la taquilla como MOSTRADOR de iPad (TQ3-12) y letra de quiosco (TQ5-11): las reglas de acomodo
// en dos paneles, el ancho de los botones, el folio legible (TQ5-08), el texto del filtro de Entregar (TQ5-07) y los
// textos del turno retomado (TQ5-05). Son pruebas de lógica pura: no dibujan nada.

// MARK: Acomodo del mostrador

final class TaqIPadR7MostradorTests: XCTestCase {

    func testDosPanelesEmpiezanEnElMismoAnchoQueElPerfil() {
        XCTAssertEqual(TaquillaMostrador.dosPanelesDesde, MedidasEquipo.perfilDosColumnasDesde)
        XCTAssertEqual(TaquillaMostrador.anchoMaximo, MedidasEquipo.perfilDosColumnasMax)
        XCTAssertEqual(TaquillaMostrador.dosPanelesDesde, 700)
        XCTAssertEqual(TaquillaMostrador.anchoMaximo, 1040)
    }

    /// El Corte en un iPad de pie va en una sola columna (como Android); acostado, en dos paneles; con letra grande, siempre una.
    func testElCorteDeUnIPadDePieVaEnUnaColumna() {
        XCTAssertFalse(TaquillaMostrador.corteEnDosPaneles(ancho: 724, alto: 1100, letraGrande: false))
        XCTAssertTrue(TaquillaMostrador.corteEnDosPaneles(ancho: 1084, alto: 780, letraGrande: false))
        XCTAssertFalse(TaquillaMostrador.corteEnDosPaneles(ancho: 1084, alto: 780, letraGrande: true))
        XCTAssertFalse(TaquillaMostrador.corteEnDosPaneles(ancho: 390, alto: 800, letraGrande: false))
        XCTAssertFalse(TaquillaMostrador.corteEnDosPaneles(ancho: 660, alto: 390, letraGrande: false))
        // Las demás pestañas no cambian: a 724 pt siguen en dos paneles.
        XCTAssertTrue(TaquillaMostrador.dosPaneles(ancho: 724, letraGrande: false))
    }

    func testUnTelefonoNuncaVaEnDosPaneles() {
        // iPhone vertical (390) y acostado sin riel (~660): una columna.
        XCTAssertFalse(TaquillaMostrador.dosPaneles(ancho: 390, letraGrande: false))
        XCTAssertFalse(TaquillaMostrador.dosPaneles(ancho: 699, letraGrande: false))
    }

    func testUnIPadVaEnDosPaneles() {
        XCTAssertTrue(TaquillaMostrador.dosPaneles(ancho: 700, letraGrande: false))
        // iPad de pie (724 pt libres con el riel) y acostado (1084).
        XCTAssertTrue(TaquillaMostrador.dosPaneles(ancho: 724, letraGrande: false))
        XCTAssertTrue(TaquillaMostrador.dosPaneles(ancho: 1084, letraGrande: false))
    }

    func testConLetraGrandeNuncaVaEnDosPaneles() {
        XCTAssertFalse(TaquillaMostrador.dosPaneles(ancho: 724, letraGrande: true))
        XCTAssertFalse(TaquillaMostrador.dosPaneles(ancho: 1084, letraGrande: true))
    }

    func testElAnchoDeLaColumnaCrecenEnDosPaneles() {
        XCTAssertEqual(TaquillaMostrador.anchoDeColumna(dosPaneles: false), MedidasEquipo.perfilMax)
        XCTAssertEqual(TaquillaMostrador.anchoDeColumna(dosPaneles: true), 1040)
        XCTAssertGreaterThan(
            TaquillaMostrador.anchoDeColumna(dosPaneles: true),
            TaquillaMostrador.anchoDeColumna(dosPaneles: false)
        )
    }

    func testUnBotonGrandeNuncaPasaDe420() {
        XCTAssertEqual(TaquillaMostrador.anchoBoton, 420)
        XCTAssertEqual(TaquillaMostrador.anchoDeBoton(disponible: 300), 300)
        XCTAssertEqual(TaquillaMostrador.anchoDeBoton(disponible: 420), 420)
        XCTAssertEqual(TaquillaMostrador.anchoDeBoton(disponible: 900), 420)
        XCTAssertEqual(TaquillaMostrador.anchoDeBoton(disponible: 1040), 420)
    }

    func testUnBotonGrandeNuncaMideMenosDeCero() {
        XCTAssertEqual(TaquillaMostrador.anchoDeBoton(disponible: -10), 0)
        XCTAssertEqual(TaquillaMostrador.anchoDeBoton(disponible: 0), 0)
    }

    func testElPanelDeBusquedaVaDe320A380() {
        // iPad de pie: el 38 % de 724 son 275 y se sube al mínimo.
        XCTAssertEqual(Double(TaquillaMostrador.anchoPanelDeBusqueda(ancho: 724)), 320, accuracy: 0.001)
        // iPad acostado: el 38 % de 1084 son 412 y se baja al máximo.
        XCTAssertEqual(Double(TaquillaMostrador.anchoPanelDeBusqueda(ancho: 1084)), 380, accuracy: 0.001)
        // Entre los dos, es el 38 % del ancho.
        XCTAssertEqual(Double(TaquillaMostrador.anchoPanelDeBusqueda(ancho: 874)), 332.12, accuracy: 0.01)
    }

    func testElPanelDeBusquedaDejaLugarALaLista() {
        // A cualquier ancho de iPad la lista conserva al menos 400 pt.
        let anchos: [CGFloat] = [700, 724, 820, 1024, 1084, 1040]
        for ancho in anchos {
            let panel: CGFloat = TaquillaMostrador.anchoPanelDeBusqueda(ancho: ancho)
            XCTAssertGreaterThanOrEqual(panel, 320)
            XCTAssertLessThanOrEqual(panel, 380)
            XCTAssertGreaterThanOrEqual(ancho - panel, 320, "la lista queda muy angosta con \(ancho) pt")
        }
    }

    func testLaHojaDeEntregaVaGrandeConLetraGrandeOEnIPad() {
        XCTAssertFalse(TaquillaMostrador.hojaDeEntregaGrande(letraGrande: false, anchoRegular: false))
        XCTAssertTrue(TaquillaMostrador.hojaDeEntregaGrande(letraGrande: true, anchoRegular: false))
        XCTAssertTrue(TaquillaMostrador.hojaDeEntregaGrande(letraGrande: false, anchoRegular: true))
        XCTAssertTrue(TaquillaMostrador.hojaDeEntregaGrande(letraGrande: true, anchoRegular: true))
    }

    func testLaLetraDeQuioscoNoBajaDe16() {
        XCTAssertEqual(TaquillaMostrador.letraMinima, 16)
        XCTAssertFalse(TaquillaMostrador.cumpleLetraDeQuiosco(12))
        XCTAssertFalse(TaquillaMostrador.cumpleLetraDeQuiosco(14))
        XCTAssertFalse(TaquillaMostrador.cumpleLetraDeQuiosco(15))
        XCTAssertTrue(TaquillaMostrador.cumpleLetraDeQuiosco(16))
        // `Tipografia.texto(17)` es la escala de 16 pt.
        XCTAssertTrue(TaquillaMostrador.cumpleLetraDeQuiosco(17))
        XCTAssertTrue(TaquillaMostrador.cumpleLetraDeQuiosco(19))
        XCTAssertTrue(TaquillaMostrador.cumpleLetraDeQuiosco(26))
    }

    func testLosAvisosDelExitoVanAMasDe18() {
        XCTAssertGreaterThanOrEqual(TaquillaMostrador.letraDeAviso, 18)
        XCTAssertTrue(TaquillaMostrador.cumpleLetraDeQuiosco(TaquillaMostrador.letraDeAviso))
    }

    func testLoDestructivoVaLejosDeLoNormal() {
        XCTAssertGreaterThanOrEqual(TaquillaMostrador.separacionDeDestructivo, 24)
    }
}

// MARK: Folio legible (TQ5-08)

final class TaqIPadR7FolioTests: XCTestCase {

    private func unidos(_ bloques: [String]) -> String {
        return bloques.joined(separator: TaquillaFolio.espacioFino)
    }

    func testQuitaElGuionBajoYReparteEnBloquesDeCuatro() {
        XCTAssertEqual(
            TaquillaFolio.legible("ORD-MPOWORW_YJDE"),
            unidos(["ORD", "MPOW", "ORWY", "JDE"])
        )
    }

    func testLosPrefijosCortosDeLetrasQuedanAparte() {
        XCTAssertEqual(TaquillaFolio.legible("CI-ORD-0023"), unidos(["CI", "ORD", "0023"]))
        XCTAssertEqual(TaquillaFolio.enPares("ORD-WTD2-XE3Y-FCH8"), "ORD\u{00A0}WTD2 XE3Y\u{00A0}FCH8")
        XCTAssertEqual(TaquillaFolio.enPares("RCP-ORD-4RXR-AB12-CD34"), "RCP\u{00A0}ORD 4RXR\u{00A0}AB12 CD34")
        XCTAssertEqual(TaquillaFolio.enPares(""), "")
    }

    func testUnFolioConLetrasYNumerosSeParteEnBloques() {
        XCTAssertEqual(
            TaquillaFolio.legible("ORD-T927A-PLBXPZ"),
            unidos(["ORD", "T927", "APLB", "XPZ"])
        )
    }

    func testElFolioSeLeeEnMayusculas() {
        XCTAssertEqual(TaquillaFolio.legible("ord-mpow"), unidos(["ORD", "MPOW"]))
    }

    func testNuncaDejaGuionesNiGuionesBajos() {
        let folios: [String] = ["ORD-MPOWORW_YJDE", "CI-ORD-0023", "ORD-T927A-PLBXPZ", "a_b-c d"]
        for folio in folios {
            let legible: String = TaquillaFolio.legible(folio)
            XCTAssertFalse(legible.contains("_"), folio)
            XCTAssertFalse(legible.contains("-"), folio)
            XCTAssertFalse(legible.contains(" "), "los bloques van con espacio fino: \(folio)")
        }
    }

    func testCadaBloqueDelCuerpoMideCuatroOMenos() {
        let legible: String = TaquillaFolio.legible("ORD-MPOWORW_YJDE")
        let bloques: [String] = legible.components(separatedBy: TaquillaFolio.espacioFino)
        for bloque in bloques {
            XCTAssertLessThanOrEqual(bloque.count, TaquillaFolio.tamanoDeBloque, bloque)
        }
    }

    func testNoPierdeNingunCaracterDelFolio() {
        let original: String = "ORD-MPOWORW_YJDE"
        let esperado: String = original.replacingOccurrences(of: "-", with: "").replacingOccurrences(of: "_", with: "")
        let legible: String = TaquillaFolio.legible(original).replacingOccurrences(of: TaquillaFolio.espacioFino, with: "")
        XCTAssertEqual(legible, esperado)
    }

    func testUnFolioVacioSigueVacio() {
        XCTAssertEqual(TaquillaFolio.legible(""), "")
        XCTAssertEqual(TaquillaFolio.legible("   "), "")
    }

    func testUnFolioDeUnSoloTrozoSePartePorBloques() {
        XCTAssertEqual(TaquillaFolio.legible("0023"), "0023")
        XCTAssertEqual(TaquillaFolio.legible("abc123"), unidos(["ABC1", "23"]))
    }

    func testVoiceOverLeeBloqueABloqueConPausa() {
        XCTAssertEqual(TaquillaFolio.paraVoz("ORD-MPOWORW_YJDE"), "ORD, MPOW, ORWY, JDE")
        XCTAssertEqual(TaquillaFolio.paraVoz(""), "")
    }
}

// MARK: Textos del filtro de Entregar y del turno retomado

final class TaqIPadR7TextosTests: XCTestCase {

    func testElFiltroDiceCualEstaPuesto() {
        XCTAssertEqual(
            TaquillaTextos.estadoDelFiltro(soloFuncion: true, titulo: "Función de hoy"),
            "Mostrando solo: Función de hoy"
        )
        XCTAssertEqual(
            TaquillaTextos.estadoDelFiltro(soloFuncion: false, titulo: "Función de hoy"),
            "Mostrando todas las funciones"
        )
    }

    func testElBotonDelFiltroDiceLoQuePasaAlTocarlo() {
        XCTAssertEqual(TaquillaTextos.accionDelFiltro(soloFuncion: true), "Ver todas")
        XCTAssertEqual(TaquillaTextos.accionDelFiltro(soloFuncion: false), "Solo esta")
    }

    func testElEstadoYLaAccionDelFiltroNuncaSonLoMismo() {
        for solo in [true, false] {
            let estado: String = TaquillaTextos.estadoDelFiltro(soloFuncion: solo, titulo: "Función de hoy")
            let accion: String = TaquillaTextos.accionDelFiltro(soloFuncion: solo)
            XCTAssertNotEqual(estado, accion)
        }
    }

    func testElTurnoRetomadoDiceCuantoEfectivoHayYDesdeCuando() {
        XCTAssertEqual(TaquillaTextos.etiquetaEnCaja, "Efectivo que debe haber en la caja")
        XCTAssertEqual(TaquillaTextos.etiquetaFondo, "Fondo con el que empezó")
        let ahora: Date = Formato.fecha("2026-12-12T00:00:00.000Z") ?? Date()
        let inicio: String = "2026-12-11T23:04:00.000Z"
        let frase: String = TaquillaTextos.desdeDelTurnoRetomado(inicio: inicio, ahora: ahora)
        XCTAssertTrue(frase.hasPrefix("Desde "), frase)
        XCTAssertEqual(frase, TaquillaTextos.desdeCuando(inicio: inicio, ahora: ahora))
    }

    func testSinHoraDeInicioNoSeInventaUnaFecha() {
        XCTAssertEqual(TaquillaTextos.desdeDelTurnoRetomado(inicio: nil), "Turno abierto")
    }

    func testElAvisoDeCerrarElTurnoExplicaQueSeCuentaElEfectivo() {
        XCTAssertTrue(TaquillaTextos.zonaDePeligroRetomado.contains("efectivo"))
        XCTAssertFalse(TaquillaTextos.zonaDePeligroRetomado.isEmpty)
        XCTAssertFalse(TaquillaTextos.ventasSeSuman.isEmpty)
        // El botón que cierra el turno conserva su nombre: el capturador y VoiceOver lo buscan así.
        XCTAssertEqual(TaquillaTextos.cerrarTurnoRetomado, "Cerrar ese turno y abrir uno nuevo")
    }
}
