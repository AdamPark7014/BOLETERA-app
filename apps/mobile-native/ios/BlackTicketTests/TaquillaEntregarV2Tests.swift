import AVFoundation
import Vision
import XCTest
@testable import BlackTicket

// Pruebas de Entregar v2 (jerarquía móvil, 20-12-2026): leer el código de la cámara (T9), reenviar o dar los boletos (T4),
// la búsqueda mientras se escribe y los estados del lector. Son pruebas de lógica pura: no dibujan nada ni llaman al servidor.

private func ordenV2(
    _ id: String = "ord-1",
    folio: String = "ORD-7KQ2-MX9P-4TRB",
    correo: String? = nil,
    boletos: [TaquillaBoleto] = []
) -> TaquillaOrden {
    return TaquillaOrden(
        id: id, folio: folio, comprador: "Ana Pérez", correo: correo, total: 450,
        funcion: "Concierto de Cierre", inicioFuncion: nil, canal: "TAQUILLA",
        entregadaEn: nil, entregadaPor: nil, boletos: boletos
    )
}

private func boletoV2(_ lugar: String, codigo: String = "TKT-1") -> TaquillaBoleto {
    return TaquillaBoleto(codigo: codigo, estado: "SOLD", lugar: lugar)
}

// MARK: T9 · lo que lee la cámara

final class TaquillaEscaneoTests: XCTestCase {

    func testLaLigaDeLaOrdenDaSuFolio() {
        XCTAssertEqual(
            TaquillaEscaneo.textoParaBuscar("https://blackticket.mx/orders/ORD-7KQ2-MX9P-4TRB"),
            "ORD-7KQ2-MX9P-4TRB"
        )
    }

    func testLaLigaConParametrosBarraFinalOSinEsquemaTambienSirve() {
        XCTAssertEqual(
            TaquillaEscaneo.textoParaBuscar("https://blackticket.mx/orders/ORD-7KQ2-MX9P-4TRB?utm_source=qr#boletos"),
            "ORD-7KQ2-MX9P-4TRB"
        )
        XCTAssertEqual(TaquillaEscaneo.textoParaBuscar("blackticket.mx/orders/ORD-AAAA-BBBB-CCCC/"), "ORD-AAAA-BBBB-CCCC")
        XCTAssertEqual(TaquillaEscaneo.textoParaBuscar("https://blackticket.mx/Orders/ORD-AAAA-BBBB-CCCC"), "ORD-AAAA-BBBB-CCCC")
    }

    func testLaLigaConElFolioCodificadoSeDecodifica() {
        XCTAssertEqual(TaquillaEscaneo.textoParaBuscar("https://blackticket.mx/orders/ORD%2DAAAA"), "ORD-AAAA")
    }

    func testUnaLigaQueNoEsDeUnaOrdenNoSirve() {
        XCTAssertNil(TaquillaEscaneo.textoParaBuscar("https://blackticket.mx/events/123"))
        XCTAssertNil(TaquillaEscaneo.textoParaBuscar("https://blackticket.mx/orders/"))
        XCTAssertNil(TaquillaEscaneo.textoParaBuscar("https://blackticket.mx/orders"))
    }

    func testElFolioDelReciboPierdeSuPrefijo() {
        XCTAssertEqual(TaquillaEscaneo.textoParaBuscar("RCP-ORD-7KQ2-MX9P-4TRB"), "ORD-7KQ2-MX9P-4TRB")
        XCTAssertEqual(TaquillaEscaneo.textoParaBuscar("rcp-ord-7kq2-mx9p-4trb"), "ord-7kq2-mx9p-4trb")
    }

    func testElFolioDeLaOrdenYElCodigoDeUnBoletoSeBuscanTalCual() {
        XCTAssertEqual(TaquillaEscaneo.textoParaBuscar("ORD-7KQ2-MX9P-4TRB"), "ORD-7KQ2-MX9P-4TRB")
        XCTAssertEqual(TaquillaEscaneo.textoParaBuscar("TKT_9F2A41"), "TKT_9F2A41")
    }

    func testEspaciosYSaltosDeLineaSeQuitan() {
        XCTAssertEqual(TaquillaEscaneo.textoParaBuscar("  ORD-AAAA-BBBB-CCCC \n"), "ORD-AAAA-BBBB-CCCC")
    }

    func testElQrFirmadoDeUnBoletoSeResuelveConElServidor() {
        let qr = "{\"v\":2,\"t\":\"clx9ticket01\",\"e\":\"3\",\"s\":\"firma-base64\"}"
        XCTAssertNil(TaquillaEscaneo.textoParaBuscar(qr), "El ID del boleto no es un folio: hay que preguntarle al servidor")
        XCTAssertEqual(TaquillaEscaneo.idDeBoleto(qr), "clx9ticket01")
        XCTAssertEqual(TaquillaEscaneo.interpretar(qr), .boleto("clx9ticket01"))
    }

    func testUnJsonSinIdDeBoletoNoSirve() {
        XCTAssertEqual(TaquillaEscaneo.interpretar("{\"e\":\"3\",\"s\":\"x\"}"), .ilegible)
        XCTAssertEqual(TaquillaEscaneo.interpretar("{\"t\":7,\"e\":\"3\",\"s\":\"x\"}"), .ilegible)
        XCTAssertEqual(TaquillaEscaneo.interpretar("{\"t\":\"  \",\"e\":\"3\",\"s\":\"x\"}"), .ilegible)
        XCTAssertEqual(TaquillaEscaneo.interpretar("{esto no es json"), .ilegible)
        XCTAssertNil(TaquillaEscaneo.idDeBoleto("ORD-AAAA-BBBB-CCCC"))
    }

    func testLoQueNoEsDeLaTaquillaSeRechaza() {
        XCTAssertEqual(TaquillaEscaneo.interpretar(""), .ilegible)
        XCTAssertEqual(TaquillaEscaneo.interpretar("   "), .ilegible)
        XCTAssertEqual(TaquillaEscaneo.interpretar("A"), .ilegible, "El servidor pide al menos 2 letras o números")
        XCTAssertEqual(TaquillaEscaneo.interpretar("RCP-"), .ilegible)
        XCTAssertEqual(TaquillaEscaneo.interpretar("hola mundo"), .ilegible)
        XCTAssertEqual(TaquillaEscaneo.interpretar("WIFI:S:casa;T:WPA;P:clave;;"), .ilegible)
        XCTAssertEqual(TaquillaEscaneo.interpretar(String(repeating: "A", count: 3_000)), .ilegible)
    }

    func testElCuerpoDelEscaneoLlevaLaTerminalSiempre() {
        let con = TaquillaCuerpos.escanear(terminalId: "term-1", barcode: " clx9ticket01 ")
        XCTAssertEqual(con["terminalId"] as? String, "term-1")
        XCTAssertEqual(con["barcode"] as? String, "clx9ticket01")
        let sin = TaquillaCuerpos.escanear(terminalId: nil, barcode: "x")
        XCTAssertEqual(sin["terminalId"] as? String, "")
    }

    func testLaRespuestaDeUnBoletoDaElFolioDeSuOrden() throws {
        let json = """
        {"ticketId":"clx9ticket01","status":"SOLD","eventId":"ev1","eventTitle":"Concierto de Cierre",
         "seatInfo":"GA","valid":true,"orderId":"clx9order01","publicId":"ORD-7KQ2-MX9P-4TRB",
         "paymentMethod":"CASH","total":450}
        """
        let r = try JSONDecoder().decode(TaquillaEscaneoResultado.self, from: Data(json.utf8))
        XCTAssertEqual(r.orderId, "clx9order01")
        XCTAssertEqual(r.publicId, "ORD-7KQ2-MX9P-4TRB")
        XCTAssertEqual(r.textoParaBuscar, "ORD-7KQ2-MX9P-4TRB")
        XCTAssertEqual(r.funcion, "Concierto de Cierre")
        XCTAssertTrue(r.valido)
    }

    func testSinFolioNoHayAQuienBuscar() throws {
        // Un boleto suelto, sin orden: el servidor no manda `publicId`. `willcall/lookup` no busca por el ID interno.
        let json = "{\"ticketId\":\"clx9ticket01\",\"status\":\"SOLD\",\"valid\":true}"
        let r = try JSONDecoder().decode(TaquillaEscaneoResultado.self, from: Data(json.utf8))
        XCTAssertNil(r.publicId)
        XCTAssertNil(r.textoParaBuscar)
        XCTAssertNil(TaquillaEscaneoResultado(ticketId: nil, orderId: "o1", publicId: " ", valido: false, funcion: "").textoParaBuscar)
    }
}

// MARK: Buscar mientras se escribe

@MainActor
final class TaquillaEntregarBusquedaTests: XCTestCase {

    func testSoloSeBuscaConDosLetrasOMas() {
        XCTAssertFalse(TaquillaEntregarReglas.puedeBuscar(""))
        XCTAssertFalse(TaquillaEntregarReglas.puedeBuscar(" a "))
        XCTAssertTrue(TaquillaEntregarReglas.puedeBuscar("an"))
        XCTAssertTrue(TaquillaEntregarReglas.puedeBuscar("  42  "))
    }

    func testNoSeRepiteLaBusquedaDelMismoTexto() {
        XCTAssertTrue(TaquillaEntregarReglas.debeBuscar(consulta: "ana", ultimaBuscada: ""))
        XCTAssertTrue(TaquillaEntregarReglas.debeBuscar(consulta: "ana p", ultimaBuscada: "ana"))
        XCTAssertFalse(TaquillaEntregarReglas.debeBuscar(consulta: "ana", ultimaBuscada: "ana"))
        XCTAssertFalse(TaquillaEntregarReglas.debeBuscar(consulta: " ana ", ultimaBuscada: "ana"), "Los espacios de las orillas no cuentan")
        XCTAssertFalse(TaquillaEntregarReglas.debeBuscar(consulta: "a", ultimaBuscada: ""))
    }

    func testLaPausaEsCortaPeroNoCero() {
        XCTAssertGreaterThan(TaquillaEntregarReglas.retardoDeBusquedaNs, 0)
        XCTAssertLessThanOrEqual(TaquillaEntregarReglas.retardoDeBusquedaNs, 500_000_000)
    }

    func testBorrarHastaUnaLetraVuelveLaInstruccion() {
        let modelo = TaquillaEntregarModelo()
        modelo.consulta = "a"
        modelo.consultaCambio()
        guard case .inicial = modelo.estado else {
            XCTFail("Con una sola letra no hay resultados: vuelve «Busca una orden»")
            return
        }
        XCTAssertEqual(modelo.terminoBuscado, "")
        XCTAssertFalse(modelo.buscando)
    }

    func testLimpiarDejaTodoComoAlPrincipio() {
        let modelo = TaquillaEntregarModelo()
        modelo.consulta = "ana"
        modelo.avisoDeEscaneo = "algo"
        modelo.limpiar()
        XCTAssertEqual(modelo.consulta, "")
        XCTAssertNil(modelo.avisoDeEscaneo)
        XCTAssertFalse(modelo.sinPermiso)
        guard case .inicial = modelo.estado else {
            XCTFail("Limpiar vuelve al estado inicial")
            return
        }
    }

    func testEscanearUnFolioLoEscribeEnElCampo() async {
        let modelo = TaquillaEntregarModelo()
        await modelo.aplicarEscaneo("https://blackticket.mx/orders/ORD-7KQ2-MX9P-4TRB")
        XCTAssertEqual(modelo.consulta, "ORD-7KQ2-MX9P-4TRB")
        XCTAssertNil(modelo.avisoDeEscaneo)
        modelo.limpiar()
    }

    func testEscanearAlgoAjenoAvisaYNoToca() async {
        let modelo = TaquillaEntregarModelo()
        modelo.consulta = "ana"
        await modelo.aplicarEscaneo("hola mundo")
        XCTAssertEqual(modelo.avisoDeEscaneo, TaquillaEntregarReglas.escaneoIlegible)
        XCTAssertEqual(modelo.consulta, "ana", "Un código ajeno no borra lo que se escribió")
    }

    func testElAvisoDeLaCamaraSeQuitaAlEscribir() {
        let modelo = TaquillaEntregarModelo()
        modelo.avisoDeEscaneo = TaquillaEntregarReglas.escaneoSinOrden
        modelo.consulta = "ana"
        modelo.consultaCambio()
        XCTAssertNil(modelo.avisoDeEscaneo)
        modelo.limpiar()
    }
}

// MARK: T4 · reenviar o dar los boletos

@MainActor
final class TaquillaEntregarReenvioTests: XCTestCase {

    func testConCorreoDiceReenviar() {
        XCTAssertEqual(TaquillaEntregarReglas.tituloDeReenvio(tieneCorreo: true), "Reenviar boletos")
        XCTAssertEqual(TaquillaEntregarReglas.tituloDeReenvio(ordenV2(correo: "ana@correo.com")), "Reenviar boletos")
    }

    func testSinCorreoDiceDarBoleto() {
        XCTAssertEqual(TaquillaEntregarReglas.tituloDeReenvio(tieneCorreo: false), "Dar boleto")
        XCTAssertEqual(TaquillaEntregarReglas.tituloDeReenvio(ordenV2(correo: nil)), "Dar boleto")
        XCTAssertEqual(TaquillaEntregarReglas.tituloDeReenvio(ordenV2(correo: "  ")), "Dar boleto")
    }

    func testLaHojaRecibeLosDatosDeLaOrden() {
        let orden = ordenV2("ord-9", folio: "ORD-AAAA-BBBB-CCCC", correo: "ana@correo.com", boletos: [boletoV2("GA"), boletoV2("GA")])
        let datos = TaquillaEntregarReglas.datosParaDar(orden)
        XCTAssertEqual(datos.orderId, "ord-9")
        XCTAssertEqual(datos.folio, "ORD-AAAA-BBBB-CCCC")
        XCTAssertEqual(datos.boletos, 2)
        XCTAssertEqual(datos.total, 450)
        XCTAssertEqual(datos.correo, "ana@correo.com")
        XCTAssertEqual(datos.id, "ord-9")
    }

    func testElIdentificadorDeReenviarLlevaElIdDeLaOrden() {
        XCTAssertEqual(TaquillaEntregarIds.reenviar("ord-9"), "taquilla.entregar.reenviar.ord-9")
        XCTAssertTrue(TaquillaEntregarIds.reenviar("ord-9").hasPrefix(TaquillaEntregarIds.prefijoReenviar))
        XCTAssertNotEqual(TaquillaEntregarIds.reenviar("ord-9"), TaquillaIds.botonEntregar("ord-9"))
        XCTAssertNotEqual(TaquillaEntregarIds.reenviar("ord-9"), TaquillaIds.orden("ord-9"))
    }
}

// MARK: La tarjeta de la orden

@MainActor
final class TaquillaEntregarTarjetaTests: XCTestCase {

    func testLosTextosDeCantidad() {
        XCTAssertEqual(TaquillaEntregarReglas.textoOrdenes(1), "1 orden")
        XCTAssertEqual(TaquillaEntregarReglas.textoOrdenes(3), "3 órdenes")
        XCTAssertEqual(TaquillaEntregarReglas.textoBoletos(1), "1 boleto")
        XCTAssertEqual(TaquillaEntregarReglas.textoBoletos(4), "4 boletos")
    }

    func testEntradaGeneralNoRepiteLosLugares() {
        let orden = ordenV2(boletos: [boletoV2("GA"), boletoV2("GA")])
        XCTAssertEqual(TaquillaEntregarReglas.resumenDeBoletos(orden), "2 boletos · Admisión general")
        XCTAssertEqual(TaquillaEntregarReglas.lugares(orden), [])
    }

    func testConLugaresMarcadosSeDiceUnoPorRenglon() {
        let orden = ordenV2(boletos: [boletoV2("Platea-A-1"), boletoV2("Platea-A-2")])
        XCTAssertEqual(TaquillaEntregarReglas.resumenDeBoletos(orden), "2 boletos")
        XCTAssertEqual(
            TaquillaEntregarReglas.lugares(orden),
            ["Platea · fila A · asiento 1", "Platea · fila A · asiento 2"]
        )
    }

    func testMasDeSeisLugaresSeResumen() {
        var boletos: [TaquillaBoleto] = []
        for i in 1...8 { boletos.append(boletoV2("Platea-B-\(i)")) }
        let lineas = TaquillaEntregarReglas.lugares(ordenV2(boletos: boletos))
        XCTAssertEqual(lineas.count, 7)
        XCTAssertEqual(lineas.last, "y 2 más")
    }

    func testUnaOrdenSinBoletosLoDice() {
        XCTAssertEqual(TaquillaEntregarReglas.resumenDeBoletos(ordenV2(boletos: [])), "Sin boletos")
        XCTAssertEqual(TaquillaEntregarReglas.lugares(ordenV2(boletos: [])), [])
    }
}

// MARK: El lector de la cámara

final class TaquillaEscanerReglasTests: XCTestCase {

    func testPermisoNegadoOMandadoNoPideOtraVezPeroAvisa() {
        XCTAssertEqual(TaquillaEscanerReglas.estado(autorizacion: .denied, soportado: true, disponible: false), .sinPermiso)
        XCTAssertEqual(TaquillaEscanerReglas.estado(autorizacion: .restricted, soportado: true, disponible: false), .sinPermiso)
    }

    func testLaPrimeraVezSePideElPermiso() {
        XCTAssertEqual(TaquillaEscanerReglas.estado(autorizacion: .notDetermined, soportado: true, disponible: false), .preparando)
    }

    func testConPermisoYLectorSeLee() {
        XCTAssertEqual(TaquillaEscanerReglas.estado(autorizacion: .authorized, soportado: true, disponible: true), .lista)
    }

    func testConPermisoPeroSinLectorDisponibleSeDice() {
        XCTAssertEqual(TaquillaEscanerReglas.estado(autorizacion: .authorized, soportado: true, disponible: false), .noDisponible)
    }

    func testSinLectorEnElAparatoNuncaSePideNada() {
        // El simulador y los equipos sin cámara: ni el permiso cambia el resultado.
        for permiso: AVAuthorizationStatus in [.authorized, .notDetermined, .denied, .restricted] {
            XCTAssertEqual(TaquillaEscanerReglas.estado(autorizacion: permiso, soportado: false, disponible: false), .noDisponible)
        }
    }

    func testSeLeenLosQrYLosCodigosDeBarrasDeUnBoleto() {
        XCTAssertTrue(TaquillaEscanerReglas.simbologias.contains(.qr))
        XCTAssertFalse(TaquillaEscanerReglas.simbologias.isEmpty)
    }
}

final class TaquillaEntregarAsientosTests: XCTestCase {
    private func juntos(_ lugares: [String]) -> (lugar: String, asientos: [String])? {
        TaquillaEntregarAsientos.juntos(lugares.map { (l: String) -> TaquillaBoleto in boletoV2(l) })
    }

    func testLosDeLaMismaFilaVanJuntos() {
        let r = juntos(["Luneta-E-27", "Luneta-E-28"])
        XCTAssertEqual(r?.lugar, "Luneta, fila E")
        XCTAssertEqual(r?.asientos, ["27", "28"])
    }

    func testFilasDistintasOAdmisionGeneralVanEnRenglones() {
        XCTAssertNil(juntos(["Luneta-E-27", "Luneta-F-1"]))
        XCTAssertNil(juntos(["General-GENERAL-6"]))
        XCTAssertNil(juntos(["GA"]))
        XCTAssertNil(juntos([]))
        XCTAssertNil(juntos((1...9).map { (n: Int) -> String in "Luneta-E-\(n)" }))
    }
}
