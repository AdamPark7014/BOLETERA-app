import XCTest
import SwiftUI
@testable import BlackTicket

/// Sistema v2 (Fase 1 iOS): íconos Phosphor, colores con significado, pieles del comprador y pestañas.
/// Todo son funciones puras o activos del paquete: se prueban sin pantalla.
final class BtSistemaTests: XCTestCase {

    // MARK: Íconos

    /// Cada ícono del mapa SF → Phosphor existe como activo del paquete (un `ph_*` que no existe se vería como un hueco).
    func testCadaIconoDelMapaExisteEnElCatalogo() {
        XCTAssertGreaterThan(PhMapa.deSF.count, 100)
        for (sf, ph) in PhMapa.deSF {
            XCTAssertNotNil(UIImage(named: ph), "«\(sf)» apunta a «\(ph)», que no está en Assets.xcassets/Phosphor")
        }
    }

    /// Los que se declaran con gemelo relleno lo tienen de verdad.
    func testCadaGemeloRellenoExiste() {
        for ph in PhMapa.conRelleno {
            XCTAssertNotNil(UIImage(named: ph + "_fill"), "falta \(ph)_fill")
        }
    }

    func testElNombreFinalUsaElRellenoSoloSiExiste() {
        XCTAssertEqual(PhMapa.final("ph_house", relleno: true), "ph_house_fill")
        XCTAssertEqual(PhMapa.final("ph_house", relleno: false), "ph_house")
        // «caret_down» no tiene gemelo relleno: pedirlo no inventa un nombre.
        XCTAssertEqual(PhMapa.final("ph_caret_down", relleno: true), "ph_caret_down")
    }

    func testUnSimboloDeSFConEquivalenteSeResuelveYUnPhSeDejaIgual() {
        XCTAssertEqual(IconoBT.activoPh(de: "ph_ticket"), "ph_ticket")
        XCTAssertEqual(IconoBT.activoPh(de: "magnifyingglass"), "ph_magnifying_glass")
        XCTAssertEqual(IconoBT.activoPh(de: "ticket.fill"), "ph_ticket")
        XCTAssertNil(IconoBT.activoPh(de: "este.simbolo.no.existe"))
    }

    /// Las cuatro pestañas del comprador usan ícono de la familia única, con su gemelo relleno para cuando están activas.
    func testLasPestanasUsanPhosphorConRelleno() {
        for pestana in CompradorPestana.allCases {
            XCTAssertTrue(pestana.phIcono.hasPrefix("ph_"), "\(pestana)")
            XCTAssertNotNil(UIImage(named: pestana.phIcono), "\(pestana)")
            XCTAssertNotNil(UIImage(named: pestana.phIcono + "_fill"), "\(pestana) sin relleno")
        }
    }

    // MARK: Logo

    /// El logo real está en el paquete: sin él la pantalla de entrada caería al ícono de reserva.
    func testElLogoDeLaMarcaEstaEnElPaquete() {
        XCTAssertNotNil(UIImage(named: "LogoMarca"))
    }

    // MARK: Colores con significado

    private func resuelto(_ color: Color, oscuro: Bool) -> UInt32 {
        let rasgos = UITraitCollection(userInterfaceStyle: oscuro ? .dark : .light)
        let ui = UIColor(color).resolvedColor(with: rasgos)
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        ui.getRed(&r, green: &g, blue: &b, alpha: &a)
        return (UInt32((r * 255).rounded()) << 16) | (UInt32((g * 255).rounded()) << 8) | UInt32((b * 255).rounded())
    }

    func testLosColoresDeAccionSiguenAlTema() {
        XCTAssertEqual(resuelto(BtAccion.marca, oscuro: true), 0xD6B27A)
        XCTAssertEqual(resuelto(BtAccion.marca, oscuro: false), 0x7D5F33)
        XCTAssertEqual(resuelto(BtAccion.exito, oscuro: true), 0x4CC38A)
        XCTAssertEqual(resuelto(BtAccion.exito, oscuro: false), 0x17724A)
        XCTAssertEqual(resuelto(BtAccion.aviso, oscuro: false), 0x8F5200)
        XCTAssertEqual(resuelto(BtAccion.peligro, oscuro: true), 0xFF6B70)
    }

    /// El oro de acción se lee sobre el fondo de su tema: 4.5:1 como texto (WCAG), en Noche y en Marfil.
    func testElOroDeAccionLlegaA45EnCadaTema() {
        let noche = contrasteWcag(resuelto(BtAccion.marca, oscuro: true), Pieles.comprador.hex.fondo)
        let marfil = contrasteWcag(resuelto(BtAccion.marca, oscuro: false), Pieles.compradorMarfil.hex.fondo)
        XCTAssertGreaterThanOrEqual(noche, 4.5)
        XCTAssertGreaterThanOrEqual(marfil, 4.5)
    }

    /// Los estados (éxito, aviso, peligro) también llegan a 4.5:1 como texto sobre la tarjeta de cada tema.
    func testLosEstadosLlegaA45SobreLaTarjeta() {
        let tarjetaNoche = Pieles.comprador.hex.superficie
        let tarjetaMarfil = Pieles.compradorMarfil.hex.superficie
        for estado in [BtAccion.exito, BtAccion.aviso, BtAccion.peligro, BtAccion.neutro] {
            XCTAssertGreaterThanOrEqual(contrasteWcag(resuelto(estado, oscuro: true), tarjetaNoche), 4.5)
            XCTAssertGreaterThanOrEqual(contrasteWcag(resuelto(estado, oscuro: false), tarjetaMarfil), 4.5)
        }
    }

    /// La letra sobre el botón principal llega a 4.5:1 (oro con tinta casi negra en Noche; tinta con oro claro en Marfil).
    func testElBotonPrincipalSeLeeEnAmbosTemas() {
        let noche = BtTemas.noche
        let marfil = BtTemas.marfil
        // Se mide contra el tono medio del degradado de Noche y contra la tinta de Marfil.
        XCTAssertGreaterThanOrEqual(contrasteWcag(resuelto(noche.onPrimary, oscuro: true), 0xD2AB6F), 4.5)
        XCTAssertGreaterThanOrEqual(contrasteWcag(resuelto(marfil.onPrimary, oscuro: false), 0x0A0A0C), 4.5)
    }

    /// El botón principal de Noche es dorado PLANO con el mismo token que `V4Boton` (`ink`/`onInk`), no un degradado: la letra llega a 7:1.
    func testElBotonPrincipalDeNocheEsDoradoPlanoYSeLee() {
        let noche = BtTemas.noche
        let relleno = resuelto(V4Paleta.noche.ink, oscuro: true)
        let letra = resuelto(noche.letraPrincipal, oscuro: true)
        XCTAssertEqual(relleno, 0xD8C3A3)
        XCTAssertEqual(letra, resuelto(V4Paleta.noche.onInk, oscuro: true))
        XCTAssertGreaterThanOrEqual(contrasteWcag(letra, relleno), 7.0)
        // En Marfil la letra sigue siendo la de siempre.
        XCTAssertEqual(resuelto(BtTemas.marfil.letraPrincipal, oscuro: false), resuelto(BtTemas.marfil.onPrimary, oscuro: false))
    }
}
