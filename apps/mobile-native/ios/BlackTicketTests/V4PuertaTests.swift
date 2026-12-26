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

/// Los rechazos «YA ENTRÓ» y «PUERTA INCORRECTA» traen el boleto (titular y lugar) desde el API; sin él se ven como siempre.
final class V4PuertaRechazoConBoletoTests: XCTestCase {

    private func error(_ codigoHttp: Int, _ json: String) -> ApiError {
        return ApiError(
            codigo: codigoHttp, mensaje: "x", mensajeServidor: nil, razon: nil, codigoError: nil,
            reintentarEnSegundos: nil, cuerpo: Data(json.utf8)
        )
    }

    private func rechazo(_ resultado: ResultadoPuerta) -> RechazoPuerta? {
        if case .rechazo(let r) = resultado { return r }
        return nil
    }

    func testYaEntroTraeTitularYLugar() {
        let json: String = #"{"code":"TICKET_ALREADY_SCANNED","ticketCode":"BT-7K2M9","ticket":{"code":"BT-7K2M9","holderName":"Mariana Soto","section":"Platea baja","row":"F","seatNumber":"11","ticketType":"General"}}"#
        let resultado: ResultadoPuerta = InterpretePuerta.resultado(deApi: error(409, json), ahora: Date(), usuarioId: nil)
        let r: RechazoPuerta? = rechazo(resultado)
        XCTAssertEqual(r?.boleto?.titular, "Mariana Soto")
        XCTAssertEqual(r?.boleto?.seccion, "Platea baja")
        let aspecto: AspectoVeredicto = ConstructorDeAspecto.de(VeredictoPuerta(id: 1, resultado: resultado))
        XCTAssertEqual(aspecto.nombre, "Mariana Soto")
        // El lugar trae espacios que no se parten (nada queda colgado en el renglón): se compara con espacios normales.
        let normal: (String?) -> String? = { (t: String?) -> String? in t?.replacingOccurrences(of: "\u{00A0}", with: " ") }
        XCTAssertEqual(normal(aspecto.seccion), "Sección Platea baja")
        XCTAssertEqual(normal(aspecto.filaYAsiento), "Fila F · Asiento 11")
        XCTAssertEqual(aspecto.tipoDeBoleto, "General")
    }

    func testPuertaIncorrectaTraeTitular() {
        let json: String = #"{"code":"WRONG_GATE","correctGateLabel":"Puerta Sur","ticket":{"holderName":"Luis Pérez"}}"#
        let resultado: ResultadoPuerta = InterpretePuerta.resultado(deApi: error(400, json), ahora: Date(), usuarioId: nil)
        let aspecto: AspectoVeredicto = ConstructorDeAspecto.de(VeredictoPuerta(id: 2, resultado: resultado))
        XCTAssertEqual(aspecto.palabra, "PUERTA INCORRECTA")
        XCTAssertEqual(aspecto.nombre, "Luis Pérez")
        XCTAssertNil(aspecto.seccion)
        XCTAssertNil(aspecto.filaYAsiento)
    }

    func testSinTicketElRechazoSeVeComoSiempre() {
        let json: String = #"{"code":"TICKET_ALREADY_SCANNED","ticketCode":"BT-1"}"#
        let resultado: ResultadoPuerta = InterpretePuerta.resultado(deApi: error(409, json), ahora: Date(), usuarioId: nil)
        XCTAssertNil(rechazo(resultado)?.boleto)
        let aspecto: AspectoVeredicto = ConstructorDeAspecto.de(VeredictoPuerta(id: 3, resultado: resultado))
        XCTAssertNil(aspecto.nombre)
        XCTAssertNil(aspecto.seccion)
        XCTAssertNil(aspecto.tipoDeBoleto)
    }
}

// MARK: Hora de 24 horas

final class V4HoraTests: XCTestCase {

    func testLasHorasDeDoceHorasPasanAVeinticuatro() {
        XCTAssertEqual(V4Hora.a24("9:41 p. m."), "21:41")
        XCTAssertEqual(V4Hora.a24("9:05 a. m."), "09:05")
        XCTAssertEqual(V4Hora.a24("12:05 a. m."), "00:05")
        XCTAssertEqual(V4Hora.a24("12:30 p. m."), "12:30")
        XCTAssertEqual(V4Hora.a24("9:41\u{00A0}p.\u{00A0}m."), "21:41")
        XCTAssertEqual(V4Hora.a24("9:41 PM"), "21:41")
        XCTAssertEqual(V4Hora.a24("11:59pm"), "23:59")
    }

    func testSoloSeReescribeLaHoraYElRestoQuedaIgual() {
        XCTAssertEqual(V4Hora.a24("sáb 27 feb · 9:00 p. m. · Arena Ciudad"), "sáb 27 feb · 21:00 · Arena Ciudad")
        XCTAssertEqual(V4Hora.a24("a las 9:41 p. m. (hace 2 h)."), "a las 21:41 (hace 2 h).")
        XCTAssertEqual(V4Hora.a24("de las 4:45 p. m. No se pudo."), "de las 16:45. No se pudo.")
        XCTAssertEqual(V4Hora.a24("Entró a las 9:41 p. m. y a las 10:02 p. m."), "Entró a las 21:41 y a las 22:02")
    }

    func testLoQueYaEstaEnVeinticuatroOnoEsHoraNoCambia() {
        XCTAssertEqual(V4Hora.a24("21:00"), "21:00")
        XCTAssertEqual(V4Hora.a24("Puerta Norte · 148 dentro"), "Puerta Norte · 148 dentro")
        XCTAssertEqual(V4Hora.a24("3:15 pmx"), "3:15 pmx")
        XCTAssertEqual(V4Hora.a24("13:00 p. m."), "13:00 p. m.")
        XCTAssertEqual(V4Hora.a24(""), "")
    }
}
