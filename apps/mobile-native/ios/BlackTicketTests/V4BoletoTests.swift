import XCTest

@testable import BlackTicket

/// Boleto v4 (maqueta 06): lo que se calcula sin pantalla.
final class V4BoletoTests: XCTestCase {
    func testElSubtituloDiceZonaYFilaYNoElAsiento() {
        let celdas = CompradorBoletosLogica.celdas(zona: "Platea baja", fila: "F", asiento: "11")
        XCTAssertEqual(V4BoletoLogica.ubicacionCorta(celdas: celdas, respaldo: "x"), "Platea baja · Fila F")
    }

    func testSinFilaElSubtituloEsSoloLaZona() {
        let celdas = CompradorBoletosLogica.celdas(zona: "Balcón", fila: nil, asiento: nil)
        XCTAssertEqual(V4BoletoLogica.ubicacionCorta(celdas: celdas, respaldo: "x"), "Balcón")
    }

    func testLaAdmisionGeneralUsaElTextoCompletoDeSiempre() {
        // Admisión general: el API manda la fila «GENERAL»; no hay celdas y se conserva «Zona · Admisión general».
        let celdas = CompradorBoletosLogica.celdas(zona: "Pista", fila: "GENERAL", asiento: "37")
        XCTAssertTrue(celdas.isEmpty)
        XCTAssertEqual(V4BoletoLogica.ubicacionCorta(celdas: celdas, respaldo: "Pista · Admisión general"), "Pista · Admisión general")
    }

    func testElAnilloSeVaciaDeLlenoAVacioYNuncaSalePorLosLados() {
        XCTAssertEqual(V4BoletoLogica.avance(milisRestantes: 15_000, segundosTotales: 15), 1, accuracy: 0.0001)
        XCTAssertEqual(V4BoletoLogica.avance(milisRestantes: 7_500, segundosTotales: 15), 0.5, accuracy: 0.0001)
        XCTAssertEqual(V4BoletoLogica.avance(milisRestantes: 0, segundosTotales: 15), 0, accuracy: 0.0001)
        XCTAssertEqual(V4BoletoLogica.avance(milisRestantes: 99_000, segundosTotales: 15), 1, "pasado de la ventana se queda en lleno")
        XCTAssertEqual(V4BoletoLogica.avance(milisRestantes: -5, segundosTotales: 15), 0, "negativo se queda en vacío")
        XCTAssertEqual(V4BoletoLogica.avance(milisRestantes: 5_000, segundosTotales: 0), 0, "sin ventana no hay división entre cero")
    }

    func testLasFrasesDeEstadoSonLasDeLaMaqueta() {
        XCTAssertEqual(V4BoletoLogica.renovacion(segundos: 9), "Se renueva en 9 s")
        XCTAssertEqual(V4BoletoLogica.conexion(sincronizada: true), "funciona sin internet")
        XCTAssertEqual(V4BoletoLogica.conexion(sincronizada: false), "Sin conexión · copia guardada")
        XCTAssertEqual(V4BoletoLogica.listo(sincronizada: true), "Listo para entrar, con o sin señal")
        XCTAssertEqual(V4BoletoLogica.listo(sincronizada: false), "Sin conexión · copia guardada")
        XCTAssertTrue(V4BoletoLogica.vozDelEstado(segundos: 4, sincronizada: true).contains("Se renueva en 4 segundos"))
        XCTAssertTrue(V4BoletoLogica.vozDelEstado(segundos: 4, sincronizada: false).contains("Sin conexión"))
    }

    func testElAvisoDeAmbarEmpiezaEnLosUltimosTresSegundos() {
        XCTAssertEqual(V4BoletoLogica.segundosDeAviso, 3)
    }

    // MARK: Tarjeta ancha (tableta)

    func testElQRCreceEnUnaTarjetaAnchaYNoEnElTelefono() {
        // Teléfono (350 pt de tarjeta): el de siempre, de 140 a 184.
        XCTAssertEqual(V4BoletoLogica.ladoDelQR(ancho: 350), 232)
        XCTAssertEqual(V4BoletoLogica.ladoDelQR(ancho: 300), 232)
        XCTAssertGreaterThanOrEqual(V4BoletoLogica.ladoDelQR(ancho: 240), 140)
        // Tableta vertical (560 pt): 252, y la placa con su anillo (x 1.1) cabe en la tarjeta con su aire.
        XCTAssertEqual(V4BoletoLogica.ladoDelQR(ancho: V4BoletoLogica.columnaDeTableta), 252)
        XCTAssertLessThanOrEqual(252 * 1.1 + 2 * V4Espacio.s5, V4BoletoLogica.columnaDeTableta)
    }

    func testElCartelChicoNoSeLlevaElTitulo() {
        // El título reserva el ancho del cartel (84) y su aire: en un teléfono de 350 pt le quedan 214 pt para el título.
        let reserva: CGFloat = V4BoletoLogica.anchoDelCartel + V4Espacio.s3
        let disponible: CGFloat = 350 - 2 * V4Espacio.s5 - reserva
        XCTAssertGreaterThan(disponible, 200)
        XCTAssertEqual(V4BoletoLogica.anchoDelCartel, 84)
    }

}
