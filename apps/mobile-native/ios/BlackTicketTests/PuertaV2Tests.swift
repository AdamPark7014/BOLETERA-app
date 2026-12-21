import SwiftUI
import UIKit
import XCTest
@testable import BlackTicket

// Puerta v2 (20-12-2026): las puertas de la función y «mi puerta» (P1), el lector externo (P2), el código a mano (P3), deshacer una
// entrada (P4), zoom y enfoque (P5) y cómo se ve cada veredicto a pantalla completa. Lógica pura: no dibuja nada ni lee el reloj.

private enum PuertaV2Ayuda {
    static func boleto(nota: String? = nil, titular: String? = "Ana Pérez") -> PuertaBoleto {
        PuertaBoleto(
            codigo: "BT-7K2M9", seccion: "Cielo 301", fila: "C", asiento: "14", titular: titular, tipo: "General", nota: nota
        )
    }

    static func puertas() -> [PuertaDeAcceso] {
        [
            PuertaDeAcceso(id: "z-norte", nombre: "Puerta Norte"),
            PuertaDeAcceso(id: "z-sur", nombre: "Puerta Sur"),
            PuertaDeAcceso(id: "z-vip", nombre: "Puerta VIP", etiqueta: "VIP y palcos"),
        ]
    }

    /// Luminancia relativa (WCAG) de un color de SwiftUI.
    static func luminancia(_ color: Color) -> Double {
        var rojo: CGFloat = 0
        var verde: CGFloat = 0
        var azul: CGFloat = 0
        var alfa: CGFloat = 0
        UIColor(color).getRed(&rojo, green: &verde, blue: &azul, alpha: &alfa)
        func lineal(_ canal: CGFloat) -> Double {
            let c = Double(canal)
            return c <= 0.03928 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * lineal(rojo) + 0.7152 * lineal(verde) + 0.0722 * lineal(azul)
    }
}

// MARK: P1 · Las puertas de la función

final class PuertaV2PuertasTests: XCTestCase {
    func testLasPuertasSeLeenYUnaDanadaSeSalta() throws {
        let json = """
        {"eventId":"e1","gateRules":true,"gates":[
          {"id":"z1","name":"Puerta Norte","label":"Puerta Norte · General","capacity":500},
          {"name":"Sin id"},
          {"id":"z2","name":"Puerta Sur","label":"Puerta Sur","capacity":null}
        ]}
        """
        let datos = try JSONDecoder().decode(PuertasDeFuncion.self, from: Data(json.utf8))
        XCTAssertTrue(datos.reglas)
        XCTAssertEqual(datos.puertas.map { $0.id }, ["z1", "z2"])
        XCTAssertEqual(datos.puertas[0].etiqueta, "Puerta Norte · General")
        XCTAssertEqual(datos.puertas[0].capacidad, 500)
        XCTAssertNil(datos.puertas[1].etiqueta, "una etiqueta igual al nombre no se repite")
        XCTAssertTrue(datos.hayQueElegir)
    }

    func testSinPuertasONoHayQueElegir() throws {
        let vacio = try JSONDecoder().decode(PuertasDeFuncion.self, from: Data("{}".utf8))
        XCTAssertFalse(vacio.reglas)
        XCTAssertTrue(vacio.puertas.isEmpty)
        XCTAssertFalse(vacio.hayQueElegir)
        let una = PuertasDeFuncion(puertas: [PuertaDeAcceso(id: "z1", nombre: "Única")])
        XCTAssertFalse(una.hayQueElegir, "con una sola puerta no hay nada que elegir")
    }

    func testElChipDiceMiPuertaOPideElegirla() {
        let puertas = PuertaV2Ayuda.puertas()
        XCTAssertEqual(ReglasPuertas.textoDelChip(puertas: puertas, elegida: "z-sur", reglas: true), "Puerta Sur")
        XCTAssertEqual(ReglasPuertas.textoDelChip(puertas: puertas, elegida: nil, reglas: true), "Elige tu puerta")
        XCTAssertEqual(ReglasPuertas.textoDelChip(puertas: puertas, elegida: nil, reglas: false), "Sin puerta")
        XCTAssertNil(ReglasPuertas.textoDelChip(puertas: [puertas[0]], elegida: nil, reglas: true))
        XCTAssertTrue(ReglasPuertas.pideElegir(puertas: puertas, elegida: nil, reglas: true))
        XCTAssertFalse(ReglasPuertas.pideElegir(puertas: puertas, elegida: "z-norte", reglas: true))
        XCTAssertFalse(ReglasPuertas.pideElegir(puertas: puertas, elegida: nil, reglas: false))
    }

    func testUnaPuertaGuardadaQueYaNoExisteSeOlvida() {
        let puertas = PuertaV2Ayuda.puertas()
        XCTAssertEqual(ReglasPuertas.vigente("z-vip", en: puertas), "z-vip")
        XCTAssertNil(ReglasPuertas.vigente("z-vieja", en: puertas))
        XCTAssertNil(ReglasPuertas.vigente(nil, en: puertas))
        XCTAssertEqual(ReglasPuertas.nombre(de: "z-sur", en: puertas), "Puerta Sur")
        XCTAssertNil(ReglasPuertas.nombre(de: "nada", en: puertas))
    }

    func testElEscaneoMandaLaPuertaElegidaComoZoneId() {
        let conPuerta = CuerpoPuerta.escaneo(qr: " {\"t\":\"a\"} ", eventId: "e1", modo: .entrada, zonaId: "z-norte")
        XCTAssertEqual(conPuerta["zoneId"] as? String, "z-norte")
        XCTAssertEqual(conPuerta["qrPayload"] as? String, "{\"t\":\"a\"}")
        XCTAssertEqual(conPuerta["channel"] as? String, "MOBILE")
        let sinPuerta = CuerpoPuerta.escaneo(qr: "x", eventId: "e1", modo: .salida)
        XCTAssertNil(sinPuerta["zoneId"])
        XCTAssertEqual(sinPuerta["mode"] as? String, "EXIT")
        let vacia = CuerpoPuerta.escaneo(qr: "x", eventId: "e1", modo: .entrada, zonaId: "")
        XCTAssertNil(vacia["zoneId"], "una puerta vacía no se manda")
    }

    func testLasRutasNuevas() {
        XCTAssertEqual(CuerpoPuerta.rutaPuertas("e1"), "access/events/e1/gates")
        XCTAssertEqual(CuerpoPuerta.rutaDeshacer("e1"), "access/events/e1/undo-entry")
        XCTAssertEqual(CuerpoPuerta.deshacerEntrada(ticketId: "tk1")["ticketId"] as? String, "tk1")
    }

    func testMiPuertaSeGuardaPorFuncionYPorCuentaYSeOlvidaAlSalir() throws {
        let nombre = "puerta-v2-tests-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: nombre))
        defer { defaults.removePersistentDomain(forName: nombre) }
        let ana = PuertaLocal(usuarioId: "ana", defaults: defaults)
        let beto = PuertaLocal(usuarioId: "beto", defaults: defaults)
        XCTAssertNil(ana.puertaElegida(evento: "e1"))
        ana.guardarPuertaElegida("z-norte", evento: "e1")
        ana.guardarPuertaElegida("z-sur", evento: "e2")
        XCTAssertEqual(ana.puertaElegida(evento: "e1"), "z-norte")
        XCTAssertEqual(ana.puertaElegida(evento: "e2"), "z-sur")
        XCTAssertNil(beto.puertaElegida(evento: "e1"), "otra cuenta no hereda la puerta")
        ana.guardarPuertaElegida(nil, evento: "e1")
        XCTAssertNil(ana.puertaElegida(evento: "e1"))
        ana.olvidar()
        XCTAssertNil(ana.puertaElegida(evento: "e2"), "al salir de la cuenta se olvida la puerta")
    }

    func testEnVivoTraeLosRebotesPorPuertaEquivocada() throws {
        let json = """
        {"eventId":"e1","admitted":10,"expected":50,"remaining":40,"insideNow":9,"exited":1,"lastTenMinutes":3,
         "perMinute":[],"wrongGateTotal":4,
         "byGate":[
           {"zoneId":"z1","name":"Puerta Norte","admitted":6,"exited":0,"inside":6,"wrongGate":3},
           {"zoneId":"z2","name":"Puerta Sur","admitted":4,"exited":1,"inside":3}
         ],
         "at":"2026-12-12T03:00:00.000Z"}
        """
        let datos = try JSONDecoder().decode(PuertaEnVivo.self, from: Data(json.utf8))
        XCTAssertEqual(datos.rebotesPorPuerta, 4)
        XCTAssertEqual(datos.porPuerta[0].rebotes, 3)
        XCTAssertEqual(datos.porPuerta[1].rebotes, 0, "sin el campo, cero")
        let cifras = EnVivoPuerta.cifras(datos, sinConfirmar: ConteoDeCola(entradas: 0, salidas: 0))
        XCTAssertEqual(cifras.filas.first?.rebotes, 3)
        XCTAssertEqual(PuertaTextosV2.rebotes(1), "1 rebote por puerta equivocada")
        XCTAssertEqual(PuertaTextosV2.rebotes(3), "3 rebotes por puerta equivocada")
    }

    func testElBoletoDelEscaneoTraeSuIdSiElApiLoManda() throws {
        let con = try JSONDecoder().decode(PuertaBoleto.self, from: Data("{\"code\":\"BT-1\",\"ticketId\":\"tk9\"}".utf8))
        XCTAssertEqual(con.idBoleto, "tk9")
        let sin = try JSONDecoder().decode(PuertaBoleto.self, from: Data("{\"code\":\"BT-1\"}".utf8))
        XCTAssertNil(sin.idBoleto)
    }
}

// MARK: P2, P3 · Lector externo y código a mano

final class PuertaV2CodigoTests: XCTestCase {
    func testElLectorExternoJuntaLasTeclasYEntregaAlLlegarEnter() {
        var buffer = BufferLectorExterno()
        XCTAssertNil(buffer.agregar("BT-7K", ahoraMs: 1_000))
        XCTAssertNil(buffer.agregar("2M9", ahoraMs: 1_020))
        XCTAssertEqual(buffer.agregar("\n", ahoraMs: 1_040), "BT-7K2M9")
        XCTAssertEqual(buffer.texto, "", "tras entregar la lectura queda limpio")
    }

    func testElLectorExternoAceptaTabYDescartaLoQueSeQuedoViejo() {
        var buffer = BufferLectorExterno()
        XCTAssertNil(buffer.agregar("AB", ahoraMs: 0))
        // Pasó más de la pausa máxima: lo anterior era de una persona tecleando, no de un lector.
        XCTAssertNil(buffer.agregar("CD", ahoraMs: BufferLectorExterno.pausaMaximaMs + 100))
        XCTAssertEqual(buffer.agregar("\t", ahoraMs: BufferLectorExterno.pausaMaximaMs + 120), "CD")
    }

    func testUnEnterSoloNoEntregaNada() {
        var buffer = BufferLectorExterno()
        XCTAssertNil(buffer.agregar("\n", ahoraMs: 10))
        XCTAssertNil(buffer.agregar("   ", ahoraMs: 20))
        XCTAssertNil(buffer.agregar("\r", ahoraMs: 30))
    }

    func testElLectorExternoNoCrecePorSiempre() {
        var buffer = BufferLectorExterno()
        let largo = String(repeating: "A", count: BufferLectorExterno.largoMaximo + 500)
        XCTAssertNil(buffer.agregar(largo, ahoraMs: 0))
        XCTAssertEqual(buffer.texto.count, BufferLectorExterno.largoMaximo)
    }

    func testElCodigoEscritoSeNormaliza() {
        XCTAssertEqual(CodigoManual.normalizar("  bt-7k2m9 "), "BT-7K2M9")
        XCTAssertEqual(CodigoManual.normalizar("bt 7k2m9"), "BT7K2M9")
        let qr = "{\"v\":1,\"t\":\"abc\"}"
        XCTAssertEqual(CodigoManual.normalizar(qr), qr, "un QR pegado se deja como está")
        XCTAssertTrue(CodigoManual.esQr(" " + qr))
        XCTAssertFalse(CodigoManual.esQr("BT-7K2M9"))
    }

    func testQueCodigosSeAceptan() {
        XCTAssertTrue(CodigoManual.esValido("BT-7K2M9"))
        XCTAssertTrue(CodigoManual.esValido("ORD-7KQ2-MX9P-4TRB"))
        XCTAssertFalse(CodigoManual.esValido("AB"), "muy corto")
        XCTAssertFalse(CodigoManual.esValido("BT-7K@M9"), "un símbolo raro")
        XCTAssertFalse(CodigoManual.esValido(String(repeating: "A", count: CodigoManual.largoMaximo + 1)))
        XCTAssertNil(CodigoManual.problema(""), "vacío no regaña")
        XCTAssertNotNil(CodigoManual.problema("AB"))
        XCTAssertNotNil(CodigoManual.problema("BT-7K@M9"))
        XCTAssertNil(CodigoManual.problema("BT-7K2M9"))
    }

    func testElCodigoAManoVaComoTicketCodeYNuncaComoQr() {
        let cuerpo = CuerpoPuerta.escaneoPorCodigo(codigo: " BT-7K2M9 ", eventId: "e1", modo: .entrada, zonaId: "z-norte")
        XCTAssertEqual(cuerpo["ticketCode"] as? String, "BT-7K2M9")
        XCTAssertNil(cuerpo["qrPayload"])
        XCTAssertEqual(cuerpo["zoneId"] as? String, "z-norte")
        XCTAssertEqual(cuerpo["eventId"] as? String, "e1")
        XCTAssertEqual(cuerpo["mode"] as? String, "ENTRY")
    }
}

// MARK: P4 · Deshacer una entrada

final class PuertaV2DeshacerTests: XCTestCase {
    func testSoloUnaEntradaDentroDeLosDiezMinutosSeDeshace() {
        let marcada: Int64 = 1_000_000
        let diez = ReglasDeshacer.ventanaMs
        XCTAssertEqual(diez, 600_000)
        XCTAssertTrue(ReglasDeshacer.puede(accion: .entrada, marcadaMs: marcada, ahoraMs: marcada + 5_000))
        XCTAssertTrue(ReglasDeshacer.puede(accion: .reingreso, marcadaMs: marcada, ahoraMs: marcada + diez))
        XCTAssertFalse(ReglasDeshacer.puede(accion: .entrada, marcadaMs: marcada, ahoraMs: marcada + diez + 1))
        XCTAssertFalse(ReglasDeshacer.puede(accion: .salida, marcadaMs: marcada, ahoraMs: marcada + 1_000), "una salida no se deshace")
    }

    func testLosMinutosQueQuedan() {
        let marcada: Int64 = 0
        XCTAssertEqual(ReglasDeshacer.minutosRestantes(marcadaMs: marcada, ahoraMs: 0), 10)
        XCTAssertEqual(ReglasDeshacer.minutosRestantes(marcadaMs: marcada, ahoraMs: 9 * 60_000 + 30_000), 1)
        XCTAssertEqual(ReglasDeshacer.minutosRestantes(marcadaMs: marcada, ahoraMs: 11 * 60_000), 0)
    }

    func testElIdDelBoletoSaleDelQr() {
        XCTAssertEqual(ReglasDeshacer.idDeQr("{\"v\":1,\"t\":\"tk_123\",\"e\":\"e1\",\"s\":\"firma\"}"), "tk_123")
        XCTAssertEqual(ReglasDeshacer.idDeQr("  {\"t\":\"tk_9\"}  "), "tk_9")
        XCTAssertNil(ReglasDeshacer.idDeQr("BT-7K2M9"), "un código escrito no trae id")
        XCTAssertNil(ReglasDeshacer.idDeQr("{\"v\":1}"))
        XCTAssertNil(ReglasDeshacer.idDeQr("{roto"))
    }

    func testLosFallosDelServidorSeDicenEnPalabrasDeLaPuerta() {
        XCTAssertTrue(ReglasDeshacer.textoDeFallo(codigo: 0, mensaje: "").contains("señal"))
        XCTAssertTrue(ReglasDeshacer.textoDeFallo(codigo: 401, mensaje: "").contains("sesión"))
        XCTAssertEqual(ReglasDeshacer.textoDeFallo(codigo: 409, mensaje: "Ya pasaron 10 minutos."), "Ya pasaron 10 minutos.")
        XCTAssertFalse(ReglasDeshacer.textoDeFallo(codigo: 500, mensaje: "").isEmpty)
    }

    func testLaRespuestaDeDeshacerSeLee() throws {
        let json = "{\"ok\":true,\"ticketId\":\"tk1\",\"ticketCode\":\"BT-7K2M9\",\"status\":\"SOLD\",\"undone\":\"ENTRY\"}"
        let datos = try JSONDecoder().decode(RespuestaDeshacerPuerta.self, from: Data(json.utf8))
        XCTAssertTrue(datos.ok)
        XCTAssertEqual(datos.boletoId, "tk1")
        XCTAssertEqual(datos.codigo, "BT-7K2M9")
        XCTAssertEqual(datos.deshecho, "ENTRY")
    }

    func testElHistorialMarcaLaEntradaDeshechaYYaNoOfreceDeshacerla() {
        let pase = ResultadoPuerta.pase(.entrada, PuertaV2Ayuda.boleto())
        var historial = HistorialPuerta()
        historial.agregar(RegistroEscaneoPuerta(id: 7, ms: 1_000, resultado: pase, sinRed: false, boletoId: "tk1"))
        let ahora: Int64 = 1_000 + 60_000
        XCTAssertTrue(historial.registros[0].sePuedeDeshacer(ahoraMs: ahora))
        XCTAssertFalse(historial.registros[0].sePuedeDeshacer(ahoraMs: 1_000 + ReglasDeshacer.ventanaMs + 1))
        historial.marcarDeshecha(id: 7)
        XCTAssertTrue(historial.registros[0].deshecha)
        XCTAssertEqual(historial.registros[0].renglon.titulo, "ENTRADA DESHECHA")
        XCTAssertFalse(historial.registros[0].sePuedeDeshacer(ahoraMs: ahora))
    }

    func testUnaSalidaOLoValidadoSinSenalNoSeDeshace() {
        let salida = RegistroEscaneoPuerta(id: 1, ms: 0, resultado: .pase(.salida, PuertaV2Ayuda.boleto()), sinRed: false)
        XCTAssertFalse(salida.sePuedeDeshacer(ahoraMs: 1_000))
        let sinRed = RegistroEscaneoPuerta(id: 2, ms: 0, resultado: .pase(.entrada, PuertaV2Ayuda.boleto()), sinRed: true)
        XCTAssertFalse(sinRed.sePuedeDeshacer(ahoraMs: 1_000), "lo validado sin señal todavía no llegó al servidor")
        let rechazo = RegistroEscaneoPuerta(
            id: 3, ms: 0, resultado: .rechazo(RechazoPuerta(titulo: "YA ENTRÓ", detalle: "x", yaEntro: true)), sinRed: false
        )
        XCTAssertFalse(rechazo.sePuedeDeshacer(ahoraMs: 1_000))
    }
}

// MARK: P5 · Zoom y enfoque

final class PuertaV2CamaraTests: XCTestCase {
    func testElToqueSeConvierteAlPuntoDeEnfoqueSegunLaOrientacion() {
        // Vertical: el sensor está girado 90°: arriba-izquierda de la pantalla es (0, 1) del sensor.
        let arribaIzquierda = ReglasCamaraPuerta.puntoDeEnfoque(x: 0, y: 0, ancho: 400, alto: 800, orientacion: .vertical)
        XCTAssertEqual(arribaIzquierda.x, 0, accuracy: 0.001)
        XCTAssertEqual(arribaIzquierda.y, 1, accuracy: 0.001)
        let centro = ReglasCamaraPuerta.puntoDeEnfoque(x: 200, y: 400, ancho: 400, alto: 800, orientacion: .vertical)
        XCTAssertEqual(centro.x, 0.5, accuracy: 0.001)
        XCTAssertEqual(centro.y, 0.5, accuracy: 0.001)
        let derecha = ReglasCamaraPuerta.puntoDeEnfoque(x: 100, y: 50, ancho: 400, alto: 200, orientacion: .horizontalDerecha)
        XCTAssertEqual(derecha.x, 0.25, accuracy: 0.001)
        XCTAssertEqual(derecha.y, 0.25, accuracy: 0.001)
        let izquierda = ReglasCamaraPuerta.puntoDeEnfoque(x: 100, y: 50, ancho: 400, alto: 200, orientacion: .horizontalIzquierda)
        XCTAssertEqual(izquierda.x, 0.75, accuracy: 0.001)
        XCTAssertEqual(izquierda.y, 0.75, accuracy: 0.001)
    }

    func testUnToqueFueraDelVisorSeAcotaAlBorde() {
        let punto = ReglasCamaraPuerta.puntoDeEnfoque(x: -50, y: 9_999, ancho: 400, alto: 800, orientacion: .horizontalDerecha)
        XCTAssertEqual(punto.x, 0, accuracy: 0.001)
        XCTAssertEqual(punto.y, 1, accuracy: 0.001)
    }

    func testElZoomNuncaPasaDeLoQueLaCamaraAdmiteNiDeLoQueSeOfrece() {
        XCTAssertEqual(ReglasCamaraPuerta.limitarZoom(0.4, minimo: 1, maximo: 8), 1)
        XCTAssertEqual(ReglasCamaraPuerta.limitarZoom(3, minimo: 1, maximo: 8), 3)
        XCTAssertEqual(ReglasCamaraPuerta.limitarZoom(20, minimo: 1, maximo: 8), ReglasCamaraPuerta.zoomMaximoOfrecido)
        XCTAssertEqual(ReglasCamaraPuerta.limitarZoom(5, minimo: 1, maximo: 2), 2)
    }

    func testElBotonDeZoomDaSaltos() {
        XCTAssertEqual(ReglasCamaraPuerta.siguienteZoom(actual: 1, maximo: 8), 2)
        XCTAssertEqual(ReglasCamaraPuerta.siguienteZoom(actual: 2, maximo: 8), 3)
        XCTAssertEqual(ReglasCamaraPuerta.siguienteZoom(actual: 3, maximo: 8), 1)
        XCTAssertEqual(ReglasCamaraPuerta.siguienteZoom(actual: 1, maximo: 2), 2)
        XCTAssertEqual(ReglasCamaraPuerta.siguienteZoom(actual: 2, maximo: 2), 1)
        XCTAssertEqual(ReglasCamaraPuerta.siguienteZoom(actual: 1, maximo: 1), 1, "una cámara sin zoom se queda en 1×")
    }

    func testElPellizcoMultiplicaElZoomConElQueEmpezo() {
        XCTAssertEqual(ReglasCamaraPuerta.zoomPorPellizco(base: 2, escala: 1.5, minimo: 1, maximo: 8), 3, accuracy: 0.001)
        XCTAssertEqual(ReglasCamaraPuerta.zoomPorPellizco(base: 2, escala: 0.1, minimo: 1, maximo: 8), 1, accuracy: 0.001)
        XCTAssertEqual(
            ReglasCamaraPuerta.zoomPorPellizco(base: 4, escala: 5, minimo: 1, maximo: 8), ReglasCamaraPuerta.zoomMaximoOfrecido, accuracy: 0.001
        )
    }

    func testLaEtiquetaDelZoom() {
        XCTAssertEqual(ReglasCamaraPuerta.etiquetaDeZoom(1), "1×")
        XCTAssertEqual(ReglasCamaraPuerta.etiquetaDeZoom(2), "2×")
        XCTAssertEqual(ReglasCamaraPuerta.etiquetaDeZoom(2.5), "2.5×")
    }
}

// MARK: La palabra grande

final class PuertaV2PalabraTests: XCTestCase {
    func testLaPalabraOcupaEntreElOchentaYCincoYElNoventaPorCiento() {
        // «PASE» a 100 pt mide ~ 260 pt de ancho en una letra condensada.
        let anchoA100: CGFloat = 260
        let anchos: [CGFloat] = [320, 390, 430, 744]
        for ancho in anchos {
            let puntos = ReglasPalabra.puntos(anchoA100: anchoA100, anchoDisponible: ancho, altoDisponible: 3_000, renglones: 1)
            if puntos >= ReglasPalabra.puntosMaximos { continue }
            let fraccion = (anchoA100 * puntos / 100) / ancho
            XCTAssertGreaterThanOrEqual(fraccion, 0.85, "ancho \(ancho)")
            XCTAssertLessThanOrEqual(fraccion, 0.90, "ancho \(ancho)")
        }
    }

    func testEnHorizontalLaAlturaPoneElTecho() {
        let normal = ReglasPalabra.puntos(anchoA100: 260, anchoDisponible: 844, altoDisponible: 3_000, renglones: 1)
        let acostado = ReglasPalabra.puntos(anchoA100: 260, anchoDisponible: 844, altoDisponible: 300, renglones: 1)
        XCTAssertLessThan(acostado, normal)
        XCTAssertLessThanOrEqual(acostado, 300 * 0.36 + 0.001)
    }

    func testLaPalabraNuncaBajaDelMinimoNiPasaDelMaximo() {
        XCTAssertEqual(ReglasPalabra.puntos(anchoA100: 9_000, anchoDisponible: 200, altoDisponible: 800, renglones: 1), ReglasPalabra.puntosMinimos)
        XCTAssertEqual(ReglasPalabra.puntos(anchoA100: 10, anchoDisponible: 2_000, altoDisponible: 90_000, renglones: 1), ReglasPalabra.puntosMaximos)
    }

    func testUnTitularLargoSeParteEnDosRenglonesParejos() {
        XCTAssertEqual(ReglasPalabra.lineas("PASE"), ["PASE"])
        XCTAssertEqual(ReglasPalabra.lineas("YA ENTRÓ"), ["YA ENTRÓ"], "hasta 9 letras va en un renglón")
        let dos = ReglasPalabra.lineas("PUERTA INCORRECTA")
        XCTAssertEqual(dos, ["PUERTA", "INCORRECTA"])
        let tres = ReglasPalabra.lineas("BOLETO NO VÁLIDO")
        XCTAssertEqual(tres.count, 2)
        XCTAssertEqual(tres.joined(separator: " "), "BOLETO NO VÁLIDO", "no se pierde ni se inventa nada")
        XCTAssertEqual(ReglasPalabra.lineas("  EXPIRADO "), ["EXPIRADO"])
    }
}

// MARK: Cómo se ve cada veredicto

final class PuertaV2AspectoTests: XCTestCase {
    private func veredicto(_ resultado: ResultadoPuerta, sinRed: Bool = false, firma: Bool = false) -> VeredictoPuerta {
        VeredictoPuerta(id: 1, resultado: resultado, validadoEnTelefono: sinRed, firmaVerificada: firma)
    }

    func testUnPaseLimpioSeCierraSoloA1PuntoCincoSegundos() {
        let aspecto = ConstructorDeAspecto.de(veredicto(.pase(.entrada, PuertaV2Ayuda.boleto())))
        XCTAssertEqual(aspecto.familia, .pase)
        XCTAssertEqual(aspecto.palabra, "PASE")
        XCTAssertEqual(aspecto.segundosParaCerrar, 1.5)
        XCTAssertTrue(aspecto.cierraSolo)
        XCTAssertNil(aspecto.franja)
        XCTAssertNil(aspecto.boton)
        XCTAssertFalse(aspecto.bordeRayado)
        XCTAssertEqual(aspecto.haptico, .pase)
        XCTAssertEqual(aspecto.nombre, "Ana Pérez")
        XCTAssertNotNil(aspecto.seccion)
        XCTAssertEqual(aspecto.tipoDeBoleto, "General")
    }

    func testUnPaseConNotaLlevaFranjaYNoSeCierraSolo() {
        let aspecto = ConstructorDeAspecto.de(
            veredicto(.pase(.entrada, PuertaV2Ayuda.boleto(nota: "Credencial INAPAM vigente")))
        )
        XCTAssertEqual(aspecto.familia, .pase)
        XCTAssertEqual(aspecto.franja, "REVISA: Credencial INAPAM vigente")
        XCTAssertNil(aspecto.segundosParaCerrar)
        XCTAssertFalse(aspecto.cierraSolo)
        XCTAssertEqual(aspecto.boton, "Ya revisé · siguiente")
    }

    func testUnaSalidaDiceSalida() {
        let aspecto = ConstructorDeAspecto.de(veredicto(.pase(.salida, PuertaV2Ayuda.boleto())))
        XCTAssertEqual(aspecto.palabra, "SALIDA")
        XCTAssertEqual(aspecto.familia, .pase)
    }

    func testUnPaseSinPoderComprobarElCodigoPideId() {
        let aspecto = ConstructorDeAspecto.de(veredicto(.pase(.entrada, PuertaV2Ayuda.boleto()), sinRed: true, firma: false))
        XCTAssertEqual(aspecto.familia, .pideId)
        XCTAssertEqual(aspecto.palabra, "PIDE ID")
        XCTAssertEqual(aspecto.chip, "SIN SEÑAL · SIN COMPROBAR")
        XCTAssertTrue(aspecto.bordeRayado, "además del color, la forma lo distingue")
        XCTAssertNil(aspecto.segundosParaCerrar, "no se cierra solo")
        XCTAssertEqual(aspecto.boton, "Ya revisé · siguiente")
        XCTAssertEqual(aspecto.haptico, .aviso)
        XCTAssertEqual(aspecto.sonido, .aviso)
    }

    func testPideIdDiceLaOrdenCortaYElPorQueDebajo() {
        let aspecto = ConstructorDeAspecto.de(veredicto(.pase(.entrada, PuertaV2Ayuda.boleto()), sinRed: true, firma: false))
        XCTAssertEqual(aspecto.detalle, "Pide su identificación", "la orden va corta y grande")
        let porQue = aspecto.consejo ?? ""
        XCTAssertTrue(porQue.hasPrefix("Pasa según la lista del teléfono"), porQue)
        XCTAssertTrue(porQue.hasSuffix("No se pudo comprobar el código."), porQue)
        XCTAssertFalse(porQue.contains("pide su identificación"), "la orden no se repite")
    }

    func testElPorQueNoInventaNadaSiLaExplicacionCambia() {
        XCTAssertNil(ConstructorDeAspecto.porQueSePideIdentificacion(nil))
        XCTAssertNil(ConstructorDeAspecto.porQueSePideIdentificacion("  "))
        XCTAssertEqual(ConstructorDeAspecto.porQueSePideIdentificacion("Otra cosa."), "Otra cosa.")
    }

    func testYaEntroDiceLaHoraYLaPuertaDeLaPrimeraLectura() {
        let primera: Int64 = 1_766_000_000_000
        let rechazo = RechazoPuerta(
            titulo: "YA ENTRÓ", detalle: "Este boleto ya se escaneó.", consejo: "No se marcó nada.",
            codigoBoleto: "BT-7K2M9", yaEntro: true, primeraMs: primera, primeraPuertaId: "z-norte"
        )
        let aspecto = ConstructorDeAspecto.de(
            veredicto(.rechazo(rechazo)), puertas: PuertaV2Ayuda.puertas(), ahoraMs: primera + 4 * 60_000
        )
        XCTAssertEqual(aspecto.familia, .rechazo)
        XCTAssertEqual(aspecto.palabra, "YA ENTRÓ")
        XCTAssertEqual(aspecto.puertaDeLaPrimera, "Puerta Norte")
        let cuando = aspecto.cuando ?? ""
        XCTAssertTrue(cuando.contains("hace 4 min"), cuando)
        XCTAssertTrue(cuando.contains("·"), "la hora y cuánto pasó")
        XCTAssertEqual(aspecto.codigo, "Boleto BT-7K2M9")
        XCTAssertNil(aspecto.detalle, "con la hora a la vista el texto largo sobra")
        XCTAssertEqual(aspecto.boton, "Entendido · siguiente")
        XCTAssertNil(aspecto.segundosParaCerrar)
        XCTAssertEqual(aspecto.haptico, .rechazo)
    }

    func testYaEntroSinDatosDeLaPrimeraLecturaNoInventaNada() {
        let rechazo = RechazoPuerta(titulo: "YA ENTRÓ", detalle: "Este boleto ya se escaneó.", yaEntro: true)
        let aspecto = ConstructorDeAspecto.de(veredicto(.rechazo(rechazo)), puertas: PuertaV2Ayuda.puertas(), ahoraMs: 1)
        XCTAssertNil(aspecto.cuando)
        XCTAssertNil(aspecto.puertaDeLaPrimera)
        XCTAssertEqual(aspecto.detalle, "Este boleto ya se escaneó.")
    }

    func testUnRechazoComunDiceElMotivo() {
        let rechazo = RechazoPuerta(titulo: "NO ES UN BOLETO", detalle: "Este QR no es de un boleto de Black Ticket.")
        let aspecto = ConstructorDeAspecto.de(veredicto(.rechazo(rechazo)))
        XCTAssertEqual(aspecto.palabra, "NO ES UN BOLETO")
        XCTAssertEqual(aspecto.familia, .rechazo)
        XCTAssertEqual(aspecto.detalle, "Este QR no es de un boleto de Black Ticket.")
        XCTAssertEqual(ReglasPalabra.lineas(aspecto.palabra).count, 2)
    }

    func testSinSenalDiceRepiteYQueNoSeMarcoNada() {
        let aviso = AvisoPuerta(titulo: "SIN SEÑAL", detalle: "No se pudo conectar.", tipo: .sinSenal)
        let aspecto = ConstructorDeAspecto.de(veredicto(.aviso(aviso)))
        XCTAssertEqual(aspecto.familia, .repite)
        XCTAssertEqual(aspecto.palabra, "REPITE")
        XCTAssertEqual(aspecto.detalle, "No se marcó nada. Vuelve a escanear.")
        XCTAssertEqual(aspecto.icono, "wifi.slash")
        XCTAssertEqual(aspecto.boton, "Escanear de nuevo")
        XCTAssertNil(aspecto.segundosParaCerrar)
    }

    func testOtroAvisoConservaSuTitulo() {
        let aviso = AvisoPuerta(titulo: "SESIÓN VENCIDA", detalle: "Vuelve a entrar.", tipo: .sesionVencida)
        let aspecto = ConstructorDeAspecto.de(veredicto(.aviso(aviso)))
        XCTAssertEqual(aspecto.familia, .repite)
        XCTAssertEqual(aspecto.palabra, "SESIÓN VENCIDA")
        XCTAssertEqual(aspecto.boton, "Entendido · siguiente")
    }

    func testSoloUnPaseLimpioSeCierraSolo() {
        let resultados: [ResultadoPuerta] = [
            .pase(.entrada, PuertaV2Ayuda.boleto(nota: "Revisa")),
            .rechazo(RechazoPuerta(titulo: "X", detalle: "y")),
            .aviso(AvisoPuerta(titulo: "Y", detalle: "z", tipo: .otro)),
        ]
        for resultado in resultados {
            XCTAssertFalse(ConstructorDeAspecto.de(veredicto(resultado)).cierraSolo)
        }
    }

    func testLosCuatroColoresSeDistinguenPorLuminanciaEnBlancoYNegro() {
        let repite = PuertaV2Ayuda.luminancia(BtVeredicto.repite.fondo)
        let rechazo = PuertaV2Ayuda.luminancia(BtVeredicto.rechazo.fondo)
        let pase = PuertaV2Ayuda.luminancia(BtVeredicto.pase.fondo)
        let pideId = PuertaV2Ayuda.luminancia(BtVeredicto.pideId.fondo)
        XCTAssertLessThan(repite, rechazo)
        XCTAssertLessThan(rechazo, pase)
        XCTAssertLessThan(pase, pideId)
        // Lo que más importa: el rechazo y el pase no se confunden en gris (relación de contraste mínima 2:1).
        XCTAssertGreaterThan((pase + 0.05) / (rechazo + 0.05), 2.0)
    }

    func testLaLetraDeCadaVeredictoSeLeeSobreSuFondo() {
        let colores: [BtVeredictoColor] = [BtVeredicto.pase, BtVeredicto.pideId, BtVeredicto.rechazo, BtVeredicto.repite]
        for color in colores {
            let fondo = PuertaV2Ayuda.luminancia(color.fondo)
            let letra = PuertaV2Ayuda.luminancia(color.letra)
            let claro = max(fondo, letra)
            let oscuro = min(fondo, letra)
            XCTAssertGreaterThanOrEqual((claro + 0.05) / (oscuro + 0.05), 4.5)
        }
    }
}
