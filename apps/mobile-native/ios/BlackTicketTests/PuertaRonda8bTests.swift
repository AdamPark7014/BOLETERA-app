import SwiftUI
import XCTest
@testable import BlackTicket

// Ronda 8b de la PUERTA (19-12-2026): el buscador del API trae por boleto cuándo y por cuál puerta entró (`enteredAt`,
// `enteredGate`), su último movimiento (`lastScan`) y el correo ENMASCARADO. Todo es opcional: un API anterior no lo manda.
// Lógica pura: no dibuja nada ni lee el reloj. Las horas son de la Ciudad de México (UTC-6 en diciembre).

private enum PuertaR8bAyuda {
    static func boleto(_ json: String) throws -> PuertaBoletoBuscado {
        try JSONDecoder().decode(PuertaBoletoBuscado.self, from: Data(json.utf8))
    }

    /// Una hora de 12 h escrita como la escribe la app (con «p. m.» que no se parte).
    static func hora(_ texto: String) -> String { PuertaFormatos.unificarHoras(texto) }

    /// Lo que manda el API nuevo para un boleto que entró por la Puerta 2 a las 8:42 p. m. (02:42 UTC) y salió por la Puerta 1
    /// a las 9:10 p. m. (03:10 UTC).
    static let entroYSalio = """
    {"id":"t1","code":"BT-AAA11","buyerName":"Ana Ruiz","buyerEmail":"a***@mail.com","section":"A","row":"3","seatNumber":"12",
     "status":"USED","holderName":"Ana Ruiz","ticketType":"General","doorNote":null,
     "enteredAt":"2026-12-19T02:42:00.000Z","enteredGate":"Puerta 2",
     "lastScan":{"action":"EXIT","at":"2026-12-19T03:10:00.000Z","gate":"Puerta 1"}}
    """
}

// MARK: Decodificación: todo lo nuevo es opcional

final class PuertaR8bDecodificacionTests: XCTestCase {

    func testLeeLaEntradaLaSalidaYElCorreoEnmascarado() throws {
        let b: PuertaBoletoBuscado = try PuertaR8bAyuda.boleto(PuertaR8bAyuda.entroYSalio)
        XCTAssertNotNil(b.entroEn)
        XCTAssertEqual(b.entroPorPuerta, "Puerta 2")
        XCTAssertEqual(b.ultimoMovimiento?.tipo, .salida)
        XCTAssertEqual(b.ultimoMovimiento?.puerta, "Puerta 1")
        XCTAssertNotNil(b.ultimoMovimiento?.cuando)
        XCTAssertEqual(b.correo, "a***@mail.com", "El correo enmascarado se guarda tal cual, sin tocarlo")
    }

    func testUnApiAnteriorSinLosCamposNuevosSigueLeyendose() throws {
        let b: PuertaBoletoBuscado = try PuertaR8bAyuda.boleto(
            "{\"id\":\"t1\",\"code\":\"BT-1\",\"buyerName\":\"Ana Ruiz\",\"buyerEmail\":\"ana@mail.com\",\"status\":\"USED\"}"
        )
        XCTAssertNil(b.entroEn)
        XCTAssertNil(b.entroPorPuerta)
        XCTAssertNil(b.ultimoMovimiento)
        XCTAssertEqual(b.estadoLegible, "Ya entró")
        XCTAssertEqual(MovimientosDeBoletoPuerta.renglones(de: b), [])
        XCTAssertEqual(MovimientosDeBoletoPuerta.paraVoz(de: b), "")
    }

    func testUnBoletoQueNoHaEntradoTraeNulosYNoDiceNada() throws {
        let b: PuertaBoletoBuscado = try PuertaR8bAyuda.boleto(
            "{\"id\":\"t2\",\"code\":\"BT-2\",\"status\":\"SOLD\",\"enteredAt\":null,\"enteredGate\":null,\"lastScan\":null}"
        )
        XCTAssertNil(b.entroEn)
        XCTAssertNil(b.entroPorPuerta)
        XCTAssertNil(b.ultimoMovimiento)
        XCTAssertEqual(MovimientosDeBoletoPuerta.renglones(de: b), [])
    }

    func testUnMovimientoRaroNoRompeLaLectura() throws {
        let b: PuertaBoletoBuscado = try PuertaR8bAyuda.boleto(
            "{\"id\":\"t3\",\"code\":\"BT-3\",\"status\":\"USED\",\"enteredAt\":\"no es fecha\",\"lastScan\":{\"action\":\"OTRA\",\"at\":12}}"
        )
        XCTAssertNil(b.entroEn)
        XCTAssertNil(b.ultimoMovimiento?.tipo)
        XCTAssertNil(b.ultimoMovimiento?.cuando)
        XCTAssertEqual(MovimientosDeBoletoPuerta.renglones(de: b), [])
    }

    func testLaListaDelBuscadorMezclaBoletosViejosYNuevos() throws {
        let json = """
        {"tickets":[
          {"id":"t1","code":"BT-1","buyerName":"Ana Ruiz","status":"SOLD"},
          {"id":"t2","code":"BT-2","buyerName":"Ana Ruiz","status":"USED","enteredAt":"2026-12-19T02:42:00.000Z","enteredGate":"Puerta 2"}
        ]}
        """
        let busqueda: PuertaBusqueda = try JSONDecoder().decode(PuertaBusqueda.self, from: Data(json.utf8))
        XCTAssertEqual(busqueda.boletos.count, 2)
        XCTAssertNil(busqueda.boletos[0].entroEn)
        XCTAssertNotNil(busqueda.boletos[1].entroEn)
    }

    /// El código y el id van como TEXTO: si el servidor los mandara como número, la app los lee igual y los manda como texto.
    func testElCodigoYElIdSiempreSonTexto() throws {
        let b: PuertaBoletoBuscado = try PuertaR8bAyuda.boleto("{\"id\":123,\"code\":456,\"status\":\"SOLD\"}")
        XCTAssertEqual(b.id, "123")
        XCTAssertEqual(b.codigo, "456")
        let escaneo: [String: Any] = CuerpoPuerta.escaneo(qr: "  qr-1 ", eventId: "evt_1", modo: .entrada)
        XCTAssertTrue(escaneo["qrPayload"] is String)
        XCTAssertTrue(escaneo["eventId"] is String)
        XCTAssertNil(escaneo["ticketCode"], "De la cámara solo va el QR firmado; el código escrito no se manda")
        let manual: [String: Any] = CuerpoPuerta.admisionManual(ticketId: b.id, nombreConfirmado: "Ana", modo: .entrada)
        XCTAssertTrue(manual["ticketId"] is String)
    }
}

// MARK: Frases: «Entró a las 8:42 p. m. por Puerta 2»

final class PuertaR8bMovimientosTests: XCTestCase {

    func testEntroYSalioDiceLasDosFrasesEnOrden() throws {
        let b: PuertaBoletoBuscado = try PuertaR8bAyuda.boleto(PuertaR8bAyuda.entroYSalio)
        XCTAssertEqual(
            MovimientosDeBoletoPuerta.renglones(de: b),
            [
                "Entró a las " + PuertaR8bAyuda.hora("8:42 p. m.") + " por Puerta 2",
                "Salió a las " + PuertaR8bAyuda.hora("9:10 p. m.") + " por Puerta 1",
            ]
        )
    }

    func testSoloEntroDiceUnaFrase() throws {
        let b: PuertaBoletoBuscado = try PuertaR8bAyuda.boleto(
            "{\"id\":\"t1\",\"code\":\"BT-1\",\"status\":\"USED\",\"enteredAt\":\"2026-12-19T02:42:00.000Z\",\"enteredGate\":\"Puerta 2\","
                + "\"lastScan\":{\"action\":\"ENTRY\",\"at\":\"2026-12-19T02:42:00.000Z\",\"gate\":\"Puerta 2\"}}"
        )
        XCTAssertEqual(
            MovimientosDeBoletoPuerta.renglones(de: b),
            ["Entró a las " + PuertaR8bAyuda.hora("8:42 p. m.") + " por Puerta 2"],
            "El último movimiento es la misma entrada: no se repite"
        )
    }

    func testSinPuertaLaFraseNoInventaNinguna() throws {
        let b: PuertaBoletoBuscado = try PuertaR8bAyuda.boleto(
            "{\"id\":\"t1\",\"code\":\"BT-1\",\"status\":\"USED\",\"enteredAt\":\"2026-12-19T02:42:00.000Z\",\"enteredGate\":null,"
                + "\"lastScan\":{\"action\":\"EXIT\",\"at\":\"2026-12-19T03:10:00.000Z\",\"gate\":null}}"
        )
        XCTAssertEqual(
            MovimientosDeBoletoPuerta.renglones(de: b),
            [
                "Entró a las " + PuertaR8bAyuda.hora("8:42 p. m."),
                "Salió a las " + PuertaR8bAyuda.hora("9:10 p. m."),
            ]
        )
    }

    func testSinHoraPeroConPuertaDiceSoloLaPuerta() throws {
        let b: PuertaBoletoBuscado = try PuertaR8bAyuda.boleto(
            "{\"id\":\"t1\",\"code\":\"BT-1\",\"status\":\"USED\",\"enteredGate\":\"Puerta 2\"}"
        )
        XCTAssertEqual(MovimientosDeBoletoPuerta.renglones(de: b), ["Entró por Puerta 2"])
    }

    func testUnaSalidaSinHoraNiPuertaSoloDiceSalio() throws {
        let b: PuertaBoletoBuscado = try PuertaR8bAyuda.boleto(
            "{\"id\":\"t1\",\"code\":\"BT-1\",\"status\":\"USED\",\"lastScan\":{\"action\":\"EXIT\"}}"
        )
        XCTAssertEqual(MovimientosDeBoletoPuerta.renglones(de: b), ["Salió"])
    }

    func testUnReingresoDistintoDeLaPrimeraEntradaSeDice() throws {
        let b: PuertaBoletoBuscado = try PuertaR8bAyuda.boleto(
            "{\"id\":\"t1\",\"code\":\"BT-1\",\"status\":\"USED\",\"enteredAt\":\"2026-12-19T02:42:00.000Z\",\"enteredGate\":\"Puerta 2\","
                + "\"lastScan\":{\"action\":\"ENTRY\",\"at\":\"2026-12-19T03:30:00.000Z\",\"gate\":\"Puerta 1\"}}"
        )
        XCTAssertEqual(
            MovimientosDeBoletoPuerta.renglones(de: b),
            [
                "Entró a las " + PuertaR8bAyuda.hora("8:42 p. m.") + " por Puerta 2",
                "Reingresó a las " + PuertaR8bAyuda.hora("9:30 p. m.") + " por Puerta 1",
            ]
        )
    }

    func testLaUnaVaEnSingular() {
        // 19:05 UTC = 1:05 de la tarde en la Ciudad de México.
        let instante: Date = Formato.fecha("2026-12-19T19:05:00.000Z") ?? Date(timeIntervalSince1970: 0)
        let texto: String = MovimientosDeBoletoPuerta.frase(verbo: "Entró", cuando: instante, puerta: "Puerta 3")
        XCTAssertEqual(texto, "Entró a la " + PuertaR8bAyuda.hora("1:05 p. m.") + " por Puerta 3")
    }

    func testLasOnceYLasDoceVanEnPlural() {
        // 17:30 UTC = 11:30 de la mañana; 18:15 UTC = 12:15 del día.
        let once: Date = Formato.fecha("2026-12-19T17:30:00.000Z") ?? Date(timeIntervalSince1970: 0)
        let doce: Date = Formato.fecha("2026-12-19T18:15:00.000Z") ?? Date(timeIntervalSince1970: 0)
        XCTAssertEqual(MovimientosDeBoletoPuerta.aLaHora(once), "a las " + PuertaR8bAyuda.hora("11:30 a. m."))
        XCTAssertEqual(MovimientosDeBoletoPuerta.aLaHora(doce), "a las " + PuertaR8bAyuda.hora("12:15 p. m."))
    }

    func testLaHoraNuncaSeParteEnDosRenglones() throws {
        let b: PuertaBoletoBuscado = try PuertaR8bAyuda.boleto(PuertaR8bAyuda.entroYSalio)
        for renglon in MovimientosDeBoletoPuerta.renglones(de: b) {
            XCTAssertTrue(renglon.contains("\u{00A0}p.\u{00A0}m."), "«p. m.» con espacios que no se parten: \(renglon)")
            XCTAssertFalse(renglon.contains("p.m."), renglon)
        }
    }

    func testParaVozJuntaLosRenglonesConPunto() throws {
        let b: PuertaBoletoBuscado = try PuertaR8bAyuda.boleto(PuertaR8bAyuda.entroYSalio)
        let esperado: String = MovimientosDeBoletoPuerta.renglones(de: b).joined(separator: ". ") + "."
        XCTAssertEqual(MovimientosDeBoletoPuerta.paraVoz(de: b), esperado)
    }
}

// MARK: Folios ORD-XXXX-XXXX-XXXX

final class PuertaR8bFoliosTests: XCTestCase {

    func testUnFolioDeOrdenSeQuedaEnteroYNoSeRecortaABT() {
        XCTAssertTrue(ReglasPuerta.esFolioDeOrden("ORD-7KQ2-MX9P-4TRB"))
        XCTAssertEqual(ReglasPuerta.codigoLegible("ORD-7KQ2-MX9P-4TRB"), "ORD-7KQ2-MX9P-4TRB")
        XCTAssertEqual(ReglasPuerta.codigoLegible(" ord-7kq2-mx9p-4trb "), "ORD-7KQ2-MX9P-4TRB")
    }

    func testLosFoliosMalFormadosNoSeConfundenConUnFolio() {
        XCTAssertFalse(ReglasPuerta.esFolioDeOrden("ORD--L_XOUV1UGKO"))
        XCTAssertFalse(ReglasPuerta.esFolioDeOrden("ORD-7KQ-MX9P-4TRB"))
        XCTAssertFalse(ReglasPuerta.esFolioDeOrden("ORD-7KQ2-MX9P"))
        XCTAssertFalse(ReglasPuerta.esFolioDeOrden("BT-7K2M9"))
    }

    func testElCodigoDeBoletoSigueIgual() {
        XCTAssertEqual(ReglasPuerta.codigoLegible("BT-7K2M9"), "BT-7K2M9")
        XCTAssertEqual(ReglasPuerta.codigoLegible("cm4x9k2p7q"), "BT-9K2P7Q")
    }
}

// MARK: Letra grande y de accesibilidad: el chip y los botones no se cortan

final class PuertaR8bLetraGrandeTests: XCTestCase {

    func testConLetraNormalElChipSigueALaDerechaSiCabe() {
        let tamanos: [DynamicTypeSize] = [.small, .large, .xLarge, .xxLarge]
        for tamano in tamanos {
            let escala: CGFloat = Adaptable.escalaDeLetra(tamano)
            XCTAssertFalse(EtiquetasDePuertaR8.chipEnSuPropiaFila(escalaDeLetra: escala), "\(tamano)")
            XCTAssertFalse(EtiquetasDePuertaR8.iconoArriba(escalaDeLetra: escala), "\(tamano)")
        }
    }

    /// La captura del capataz: con la letra máxima «Ya entró» salía «Ya e…» a la derecha del código.
    func testConLetraGrandeOMaximaElChipBajaASuPropiaFila() {
        let tamanos: [DynamicTypeSize] = [.xxxLarge, .accessibility1, .accessibility3, .accessibility5]
        for tamano in tamanos {
            let escala: CGFloat = Adaptable.escalaDeLetra(tamano)
            XCTAssertTrue(EtiquetasDePuertaR8.chipEnSuPropiaFila(escalaDeLetra: escala), "\(tamano)")
            XCTAssertTrue(EtiquetasDePuertaR8.iconoArriba(escalaDeLetra: escala), "\(tamano)")
        }
    }

    func testLaReglaCoincideConLaLetraGrandeDeTodaLaApp() {
        let tamanos: [DynamicTypeSize] = [.large, .xxLarge, .xxxLarge, .accessibility2, .accessibility5]
        for tamano in tamanos {
            XCTAssertEqual(
                EtiquetasDePuertaR8.esLetraGrande(escalaDeLetra: Adaptable.escalaDeLetra(tamano)),
                Adaptable.esLetraGrande(tamano),
                "\(tamano)"
            )
        }
    }

    func testElTextoDeUnBotonTieneAireYMasRenglonesConLetraGrande() {
        XCTAssertGreaterThanOrEqual(EtiquetasDePuertaR8.paddingHorizontalDeBoton, 16)
        let normal: Int = EtiquetasDePuertaR8.renglonesMaximos(escalaDeLetra: Adaptable.escalaDeLetra(.large))
        let maxima: Int = EtiquetasDePuertaR8.renglonesMaximos(escalaDeLetra: Adaptable.escalaDeLetra(.accessibility5))
        XCTAssertEqual(normal, 2)
        XCTAssertGreaterThan(maxima, normal)
    }
}

// MARK: Botones rápidos del escáner, con y sin cámara

final class PuertaR8bControlesTests: XCTestCase {

    func testConCamaraHayLinternaHistorialYSonido() {
        XCTAssertEqual(
            ControlesDeEscanerPuerta.botones(hayCamara: true, tieneLinterna: true, esIpad: false),
            [.linterna, .historial, .sonido]
        )
    }

    /// El hallazgo: sin cámara (simulador o lector caído) el portero perdía el historial de la sesión. La linterna no sirve.
    func testSinCamaraSiguenHistorialYSonidoYNoLaLinterna() {
        XCTAssertEqual(
            ControlesDeEscanerPuerta.botones(hayCamara: false, tieneLinterna: true, esIpad: false),
            [.historial, .sonido]
        )
        XCTAssertEqual(
            ControlesDeEscanerPuerta.botones(hayCamara: false, tieneLinterna: false, esIpad: false),
            [.historial, .sonido]
        )
    }

    func testSinLinternaEnElAparatoNoSeOfrece() {
        XCTAssertEqual(
            ControlesDeEscanerPuerta.botones(hayCamara: true, tieneLinterna: false, esIpad: false),
            [.historial, .sonido]
        )
    }

    func testEnElIpadElHistorialEsLaColumnaYNoHayBoton() {
        XCTAssertEqual(
            ControlesDeEscanerPuerta.botones(hayCamara: true, tieneLinterna: true, esIpad: true),
            [.linterna, .sonido]
        )
        XCTAssertEqual(
            ControlesDeEscanerPuerta.botones(hayCamara: false, tieneLinterna: true, esIpad: true),
            [.sonido]
        )
    }

    func testElSonidoSiempreEstaALaMano() {
        for hayCamara in [true, false] {
            for linterna in [true, false] {
                for ipad in [true, false] {
                    XCTAssertTrue(
                        ControlesDeEscanerPuerta.botones(hayCamara: hayCamara, tieneLinterna: linterna, esIpad: ipad).contains(.sonido)
                    )
                }
            }
        }
    }
}

// MARK: Historial con letra máxima: la fila se apila

final class PuertaR8bHistorialApiladoTests: XCTestCase {

    func testConLetraNormalLaFilaSigueEnColumnas() {
        let tamanos: [DynamicTypeSize] = [.small, .large, .xLarge, .xxLarge]
        for tamano in tamanos {
            XCTAssertFalse(HistorialPuertaR8.filaApilada(escalaDeLetra: Adaptable.escalaDeLetra(tamano)), "\(tamano)")
        }
    }

    /// La captura del capataz: con la letra máxima «SALIDA» salía «SALID/A» y la hora «9:17 a./m.» en columnas angostas.
    func testConLetraGrandeOMaximaLaFilaSeApila() {
        let tamanos: [DynamicTypeSize] = [.xxxLarge, .accessibility1, .accessibility3, .accessibility5]
        for tamano in tamanos {
            XCTAssertTrue(HistorialPuertaR8.filaApilada(escalaDeLetra: Adaptable.escalaDeLetra(tamano)), "\(tamano)")
        }
    }

    func testLasLineasVanEnOrdenResultadoNombreCodigoLugarYMomento() {
        let lineas: [HistorialPuertaR8.LineaApilada] = HistorialPuertaR8.lineasApiladas(
            titulo: "PASE · SIN SEÑAL",
            principal: "Ana López Pérez",
            apoyo: "BT-7K2M9 · Sección Cielo 301 · Fila C · Asiento 14",
            modo: "Salida",
            hora: "9:17 a. m."
        )
        let hora: String = PuertaFormatos.unificarHoras("9:17 a. m.")
        XCTAssertEqual(
            lineas,
            [
                HistorialPuertaR8.LineaApilada(papel: .resultado, texto: "PASE"),
                HistorialPuertaR8.LineaApilada(papel: .resultado, texto: "SIN SEÑAL"),
                HistorialPuertaR8.LineaApilada(papel: .nombre, texto: "Ana López Pérez"),
                HistorialPuertaR8.LineaApilada(papel: .apoyo, texto: "BT-7K2M9"),
                HistorialPuertaR8.LineaApilada(papel: .apoyo, texto: "Sección Cielo 301"),
                HistorialPuertaR8.LineaApilada(papel: .apoyo, texto: "Fila C"),
                HistorialPuertaR8.LineaApilada(papel: .apoyo, texto: "Asiento 14"),
                HistorialPuertaR8.LineaApilada(papel: .momento, texto: "Salida"),
                HistorialPuertaR8.LineaApilada(papel: .momento, texto: hora),
            ]
        )
    }

    func testSinApoyoNiModoSoloQuedanResultadoNombreYHora() {
        let lineas: [HistorialPuertaR8.LineaApilada] = HistorialPuertaR8.lineasApiladas(
            titulo: "YA ENTRÓ", principal: "Entrada general", apoyo: nil, modo: nil, hora: "9:17 a. m."
        )
        XCTAssertEqual(lineas.map { (l: HistorialPuertaR8.LineaApilada) -> HistorialPuertaR8.LineaApilada.Papel in l.papel },
                       [.resultado, .nombre, .momento])
    }

    func testUnaFilaDeOtroDiaPoneLaFechaYLaHoraEnLineasSeparadas() {
        let lineas: [HistorialPuertaR8.LineaApilada] = HistorialPuertaR8.lineasApiladas(
            titulo: "PASE", principal: "Ana", apoyo: nil, modo: "Entrada", hora: "12 dic · 9:17 a. m."
        )
        let momentos: [String] = lineas
            .filter { (l: HistorialPuertaR8.LineaApilada) -> Bool in l.papel == .momento }
            .map { (l: HistorialPuertaR8.LineaApilada) -> String in l.texto }
        XCTAssertEqual(momentos, ["Entrada", "12 dic", PuertaFormatos.unificarHoras("9:17 a. m.")])
    }

    func testNingunaLineaQuedaVaciaNiConPuntoMedioSuelto() {
        let lineas: [HistorialPuertaR8.LineaApilada] = HistorialPuertaR8.lineasApiladas(
            titulo: " · PASE · ", principal: "  ", apoyo: "BT-1 ·  · Fila C", modo: "  ", hora: "9:17 p.m."
        )
        for linea in lineas {
            XCTAssertFalse(linea.texto.isEmpty)
            XCTAssertFalse(linea.texto.contains("·"), linea.texto)
        }
        XCTAssertEqual(lineas.first?.texto, "PASE")
    }

    func testLaHoraSiempreSaleConElFormatoUnicoQueNoSeParte() {
        let lineas: [HistorialPuertaR8.LineaApilada] = HistorialPuertaR8.lineasApiladas(
            titulo: "PASE", principal: "Ana", apoyo: nil, modo: nil, hora: "9:17 p.m."
        )
        XCTAssertEqual(lineas.last?.texto, "9:17\u{00A0}p.\u{00A0}m.")
    }
}

// MARK: Pestañas con letra máxima: una sola línea, sin bajar de 16 pt

final class PuertaR8bPestanasTests: XCTestCase {

    func testElRotuloNuncaBajaDe16PuntosConLaLetraAcotadaDeLaBarra() {
        // La barra acota la letra a xxxLarge (1.35): con cualquier letra del sistema el rótulo más chico es el mismo.
        let escalas: [CGFloat] = [1.35, 1.65, 3.12]
        for escala in escalas {
            let tamano: CGFloat = PestanasPuertaR8.tamanoMinimoDeRotulo(letraBase: 16, escalaDelSistema: escala)
            XCTAssertGreaterThanOrEqual(tamano, 16, "escala \(escala)")
        }
    }

    func testLaEscalaMinimaEstaEntreCeroYUno() {
        XCTAssertGreaterThan(PestanasPuertaR8.escalaMinimaDeRotulo, 0.5)
        XCTAssertLessThan(PestanasPuertaR8.escalaMinimaDeRotulo, 1.0)
    }
}
