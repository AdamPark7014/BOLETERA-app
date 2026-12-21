import SwiftUI
import XCTest
@testable import BlackTicket

// Puerta con el sistema v4 (maquetas 20 a 23): las cuentas de texto y de medida del veredicto y los destinos de la barra. Lógica pura:
// no dibuja nada, y no toca la validación del boleto.

final class V4PuertaTextosTests: XCTestCase {

    func testLaPuertaIncorrectaSeLeeEquivocada() {
        XCTAssertEqual(V4PuertaTextos.palabraVisible("PUERTA INCORRECTA"), "PUERTA EQUIVOCADA")
        XCTAssertEqual(V4PuertaTextos.palabraVisible("YA ENTRÓ"), "YA ENTRÓ")
        XCTAssertEqual(V4PuertaTextos.palabraVisible("PASE"), "PASE")
    }

    func testLaPuertaBuenaSaleDelDetalleDelServidor() {
        XCTAssertEqual(V4PuertaTextos.puertaCorrecta(titulo: "PUERTA INCORRECTA", detalle: "Pasa por Puerta Sur"), "Puerta Sur")
        XCTAssertNil(V4PuertaTextos.puertaCorrecta(titulo: "PUERTA INCORRECTA", detalle: "Este boleto entra por otra puerta."))
        XCTAssertNil(V4PuertaTextos.puertaCorrecta(titulo: "PUERTA INCORRECTA", detalle: "Pasa por "))
        XCTAssertNil(V4PuertaTextos.puertaCorrecta(titulo: "YA ENTRÓ", detalle: "Pasa por Puerta Sur"))
        XCTAssertNil(V4PuertaTextos.puertaCorrecta(titulo: "PUERTA INCORRECTA", detalle: nil))
    }

    func testYaSeUsoSoloConElHace() {
        XCTAssertEqual(V4PuertaTextos.yaSeUso(cuando: "9:37 p. m. · hace 4 min"), "Este boleto ya se usó hace 4 min.")
        XCTAssertEqual(V4PuertaTextos.yaSeUso(cuando: "9:37 p. m. · hace 2 h"), "Este boleto ya se usó hace 2 h.")
        XCTAssertNil(V4PuertaTextos.yaSeUso(cuando: "9:37 p. m."))
        XCTAssertNil(V4PuertaTextos.yaSeUso(cuando: nil))
    }

    func testElConsejoDeLaPuertaEquivocada() {
        XCTAssertEqual(
            V4PuertaTextos.consejo(puertaBuena: "Puerta Sur", consejo: "No se marcó como usado."),
            "Mándalo a la puerta Sur. No se marcó como usado."
        )
        XCTAssertEqual(V4PuertaTextos.consejo(puertaBuena: "Acceso 3", consejo: nil), "Mándalo a Acceso 3.")
        XCTAssertEqual(V4PuertaTextos.consejo(puertaBuena: nil, consejo: " Habla con supervisión. "), "Habla con supervisión.")
        XCTAssertNil(V4PuertaTextos.consejo(puertaBuena: nil, consejo: "  "))
        XCTAssertNil(V4PuertaTextos.consejo(puertaBuena: nil, consejo: nil))
    }

    func testCadaIconoDelVeredictoTieneSuGlifoPhosphor() {
        let iconos: [String] = [
            "person.text.rectangle.fill", "wifi.slash", "exclamationmark.triangle.fill",
            "arrow.triangle.turn.up.right.diamond.fill", "calendar.badge.exclamationmark",
            "xmark.octagon.fill", "person.fill.xmark", "checkmark.circle.fill",
        ]
        for icono in iconos {
            let glifo = V4PuertaTextos.glifo(deIcono: icono)
            XCTAssertFalse(glifo.nombre.isEmpty, icono)
        }
        XCTAssertEqual(V4PuertaTextos.glifo(deIcono: "arrow.triangle.turn.up.right.diamond.fill").nombre, "door")
        XCTAssertEqual(V4PuertaTextos.glifo(deIcono: "simbolo.desconocido").nombre, "warning")
    }
}

final class V4PuertaMedidaTests: XCTestCase {

    /// La palabra en Archivo ancho mide algo y una palabra más larga mide más.
    func testLaPalabraLargaMideMasQueLaCorta() {
        let corta: CGFloat = V4PuertaMedidor.anchoA100("PASE")
        let larga: CGFloat = V4PuertaMedidor.anchoA100("EQUIVOCADA")
        XCTAssertGreaterThan(corta, 1)
        XCTAssertGreaterThan(larga, corta)
    }

    /// Con la medida de Archivo ancho el renglón más largo de «PUERTA EQUIVOCADA» ocupa el 88 % del ancho de un teléfono.
    func testLaPalabraNoSePasaDelAnchoDelTelefono() {
        let lineas: [String] = ReglasPalabra.lineas(V4PuertaTextos.palabraVisible("PUERTA INCORRECTA"))
        XCTAssertEqual(lineas.count, 2)
        var masAncha: CGFloat = 100
        for linea in lineas { masAncha = max(masAncha, V4PuertaMedidor.anchoA100(linea)) }
        let ancho: CGFloat = 402
        let puntos: CGFloat = ReglasPalabra.puntos(anchoA100: masAncha, anchoDisponible: ancho, altoDisponible: 3_000, renglones: 2)
        if puntos > ReglasPalabra.puntosMinimos && puntos < ReglasPalabra.puntosMaximos {
            XCTAssertEqual(masAncha * puntos / 100, ancho * ReglasPalabra.fraccionDelAncho, accuracy: 1)
        }
    }
}

@MainActor
final class V4PuertaDestinosTests: XCTestCase {

    func testLaBarraDeLaPuertaTieneSusCuatroDestinosEnOrden() {
        let ids: [String] = PuertaContenedorView.destinos.map { (d: V4DestinoEquipo) -> String in d.id }
        XCTAssertEqual(ids, ["escanear", "enVivo", "buscar", "perfil"])
        let titulos: [String] = PuertaContenedorView.destinos.map { (d: V4DestinoEquipo) -> String in d.titulo }
        XCTAssertEqual(titulos, ["Escanear", "En vivo", "Buscar", "Perfil"])
    }

    func testCadaDestinoLlevaSuGlifoYSuSimboloDeRiel() {
        for destino in PuertaContenedorView.destinos {
            XCTAssertFalse(destino.glifo.isEmpty, destino.id)
            XCTAssertFalse(destino.simbolo.isEmpty, destino.id)
            XCTAssertEqual(destino.itemBarra.id, destino.id)
            XCTAssertEqual(destino.itemRiel.id, destino.id)
        }
    }
}
