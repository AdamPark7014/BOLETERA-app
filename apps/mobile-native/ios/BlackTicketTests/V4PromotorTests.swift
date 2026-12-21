import SwiftUI
import XCTest
@testable import BlackTicket

// Promotor con el sistema v4 (maqueta 55): el tema que se ve, el saludo, la curva de ventas, los colores de zona y los glifos de los
// estados. Lógica pura: no dibuja nada, y no toca el API, el dinero ni los permisos.

private func zonaV4(_ id: String, precio: Double, nombre: String? = nil) -> PromotorZona {
    PromotorZona(id: id, nombre: nombre ?? id, precio: precio, capacidad: 100, vendidos: 10)
}

private func diaV4(_ dia: String, boletos: Int) -> PromotorDia {
    PromotorDia(dia: dia, ordenes: 1, boletos: boletos, ingreso: Double(boletos) * 100)
}

// MARK: Tema

final class V4PromotorTemaTests: XCTestCase {

    func testSinElegirNadaSeVeClaroAunqueElModoGuardadoSeaAutomatico() {
        XCTAssertEqual(V4PromotorTema.modo(eligio: false, elegido: .automatico), .claro)
        XCTAssertEqual(V4PromotorTema.modo(eligio: false, elegido: .oscuro), .claro)
        XCTAssertFalse(V4PromotorTema.oscuro(eligio: false, elegido: .automatico, sistemaOscuro: true))
    }

    func testLoQueSeEligeManda() {
        XCTAssertEqual(V4PromotorTema.modo(eligio: true, elegido: .oscuro), .oscuro)
        XCTAssertTrue(V4PromotorTema.oscuro(eligio: true, elegido: .oscuro, sistemaOscuro: false))
        XCTAssertFalse(V4PromotorTema.oscuro(eligio: true, elegido: .claro, sistemaOscuro: true))
    }

    func testAutomaticaSigueAlTelefono() {
        XCTAssertTrue(V4PromotorTema.oscuro(eligio: true, elegido: .automatico, sistemaOscuro: true))
        XCTAssertFalse(V4PromotorTema.oscuro(eligio: true, elegido: .automatico, sistemaOscuro: false))
    }

    func testLaEtiquetaDeLaFilaApariencia() {
        XCTAssertEqual(V4PromotorTema.etiqueta(eligio: false, elegido: .automatico), "Clara")
        XCTAssertEqual(V4PromotorTema.etiqueta(eligio: true, elegido: .oscuro), "Oscura")
        XCTAssertEqual(V4PromotorTema.etiqueta(eligio: true, elegido: .automatico), "Automática")
    }

    func testLaHojaTrae_lasTresOpciones_conUnaSolaMarcada() {
        let opciones: [OpcionHoja] = V4PromotorTema.opciones(eligio: true, elegido: .oscuro)
        XCTAssertEqual(opciones.map { (o: OpcionHoja) -> String in o.clave }, ModoApariencia.allCases.map { (m: ModoApariencia) -> String in m.rawValue })
        XCTAssertEqual(opciones.filter { (o: OpcionHoja) -> Bool in o.elegida }.map { (o: OpcionHoja) -> String in o.clave }, ["oscuro"])
    }

    func testSinElegirLaHojaMarcaLaClara() {
        let opciones: [OpcionHoja] = V4PromotorTema.opciones(eligio: false, elegido: .automatico)
        XCTAssertEqual(opciones.filter { (o: OpcionHoja) -> Bool in o.elegida }.map { (o: OpcionHoja) -> String in o.clave }, ["claro"])
    }
}

// MARK: Textos

final class V4PromotorTextoTests: XCTestCase {

    func testElSaludoUsaElPrimerNombre() {
        XCTAssertEqual(V4PromotorTexto.saludo(nombre: "Rodrigo Andrés Pérez"), "Hola, Rodrigo")
        XCTAssertEqual(V4PromotorTexto.saludo(nombre: "  Ana  "), "Hola, Ana")
    }

    func testSinNombreElSaludoNoInventaNada() {
        XCTAssertEqual(V4PromotorTexto.saludo(nombre: nil), "Hola")
        XCTAssertEqual(V4PromotorTexto.saludo(nombre: "   "), "Hola")
        XCTAssertNil(V4PromotorTexto.primerNombre(""))
    }

    func testElSubtituloLlevaElRolYLaOrganizacion() {
        XCTAssertEqual(V4PromotorTexto.subtitulo(rol: "PROMOTER", organizacion: "Escenario Puebla"), "Promotor · Escenario Puebla")
        XCTAssertEqual(V4PromotorTexto.subtitulo(rol: "PROMOTER", organizacion: nil), "Promotor")
        XCTAssertEqual(V4PromotorTexto.subtitulo(rol: "PROMOTER", organizacion: "  "), "Promotor")
    }

    func testElBotonDelArchivo() {
        XCTAssertEqual(V4PromotorTexto.botonCsv(hayArchivo: false), "Ventas en CSV")
        XCTAssertEqual(V4PromotorTexto.botonCsv(hayArchivo: true), "Descargar de nuevo")
    }

    func testElMensajeParaCompartirDiceLasCifrasDeLaTarjeta() {
        let totales: PromotorTotales = PromotorTotales(capacidad: 738, vendidos: 535, disponibles: 203)
        let texto: String = V4PromotorTexto.resumenParaCompartir(titulo: "Gala", totales: totales)
        XCTAssertTrue(texto.contains("Gala"), texto)
        XCTAssertTrue(texto.contains("535"), texto)
        XCTAssertTrue(texto.contains("738"), texto)
        XCTAssertTrue(texto.contains("72 %"), texto)
    }

    func testLoQueLeeVoiceOverDelAvance() {
        let totales: PromotorTotales = PromotorTotales(capacidad: 738, vendidos: 535, disponibles: 203)
        let texto: String = V4PromotorTexto.descripcionDelAvance(totales)
        XCTAssertTrue(texto.contains("535"), texto)
        XCTAssertTrue(texto.contains("72 por ciento"), texto)
        XCTAssertTrue(texto.contains("203"), texto)
    }

    func testLaLeyendaDeLaCurvaDiceCuantosDiasLaRespaldan() {
        XCTAssertEqual(V4PromotorTexto.leyendaDeLaCurva(dias: 1), "1 día con ventas")
        XCTAssertEqual(V4PromotorTexto.leyendaDeLaCurva(dias: 12), "12 días con ventas")
    }

    func testUnEventoCanceladoDiceSuEstadoEnElSelector() {
        let cancelado: PromotorEvento = PromotorEvento(id: "e1", titulo: "Gala", estado: "CANCELLED")
        let texto: String = V4PromotorTexto.cuandoDelEvento(cancelado, ahora: Date())
        XCTAssertTrue(texto.contains(cancelado.etiquetaEstado), texto)
    }

    func testUnEventoEnVentaNoRepiteSuEstado() {
        let activo: PromotorEvento = PromotorEvento(id: "e2", titulo: "Gala", estado: "SCHEDULED")
        let ahora: Date = Date()
        XCTAssertEqual(
            V4PromotorTexto.cuandoDelEvento(activo, ahora: ahora),
            PromotorTextoLinea.pegarSeparadores(V4Hora.a24(PromotorSelectorTexto.cuando(activo, ahora: ahora))))
    }
}

// MARK: Curva

final class V4PromotorCurvaTests: XCTestCase {

    private var calendario: Calendar {
        var c: Calendar = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(secondsFromGMT: 0) ?? TimeZone.current
        return c
    }

    func testLaCurvaSumaDiaTrasDia() {
        let puntos: [V4PromotorPunto] = V4PromotorCurva.acumulado(
            dias: [diaV4("2026-12-17", boletos: 10), diaV4("2026-12-18", boletos: 5), diaV4("2026-12-19", boletos: 0)],
            calendario: calendario)
        XCTAssertEqual(puntos.map { (p: V4PromotorPunto) -> Double in p.acumulado }, [10, 15, 15])
        XCTAssertTrue(V4PromotorCurva.sePuedeDibujar(puntos))
        XCTAssertEqual(V4PromotorCurva.diasConVentas(puntos), 3)
    }

    func testLosDiasDesordenadosSeAcomodanPorFecha() {
        let puntos: [V4PromotorPunto] = V4PromotorCurva.acumulado(
            dias: [diaV4("2026-12-19", boletos: 7), diaV4("2026-12-17", boletos: 3)], calendario: calendario)
        XCTAssertEqual(puntos.map { (p: V4PromotorPunto) -> Double in p.acumulado }, [3, 10])
    }

    func testUnSoloDiaSeDibujaDesdeCero() {
        let puntos: [V4PromotorPunto] = V4PromotorCurva.acumulado(dias: [diaV4("2026-12-19", boletos: 12)], calendario: calendario)
        XCTAssertEqual(puntos.count, 2)
        XCTAssertEqual(puntos.first?.acumulado, 0)
        XCTAssertEqual(puntos.last?.acumulado, 12)
        XCTAssertTrue(V4PromotorCurva.sePuedeDibujar(puntos))
        // El cero que se agrega no cuenta como un día con ventas.
        XCTAssertEqual(V4PromotorCurva.diasConVentas(puntos), 1)
    }

    func testSinDiasNoHayCurva() {
        let puntos: [V4PromotorPunto] = V4PromotorCurva.acumulado(dias: [], calendario: calendario)
        XCTAssertTrue(puntos.isEmpty)
        XCTAssertFalse(V4PromotorCurva.sePuedeDibujar(puntos))
    }

    func testUnDiaConFechaRotaSeSalta() {
        let puntos: [V4PromotorPunto] = V4PromotorCurva.acumulado(
            dias: [diaV4("no-es-fecha", boletos: 99), diaV4("2026-12-18", boletos: 4), diaV4("2026-12-19", boletos: 6)],
            calendario: calendario)
        XCTAssertEqual(puntos.map { (p: V4PromotorPunto) -> Double in p.acumulado }, [4, 10])
    }
}

// MARK: Zonas

final class V4PromotorZonasTests: XCTestCase {

    func testLaZonaMasCaraEsLaPrimera() {
        let rangos: [String: Int] = V4PromotorZonas.rangos([
            zonaV4("baja", precio: 500), zonaV4("luneta", precio: 1000), zonaV4("balcon", precio: 300),
        ])
        XCTAssertEqual(rangos["luneta"], 0)
        XCTAssertEqual(rangos["baja"], 1)
        XCTAssertEqual(rangos["balcon"], 2)
    }

    func testUnEmpateDePrecioSeDesempataPorNombre() {
        let rangos: [String: Int] = V4PromotorZonas.rangos([zonaV4("b", precio: 500), zonaV4("a", precio: 500)])
        XCTAssertEqual(rangos["a"], 0)
        XCTAssertEqual(rangos["b"], 1)
    }

    func testLosNombresLargosPasanLasFilasADosRenglones() {
        XCTAssertTrue(V4PromotorZonas.nombresCaben([zonaV4("a", precio: 1, nombre: "Luneta"), zonaV4("b", precio: 1, nombre: "Balcón alto")]))
        XCTAssertFalse(V4PromotorZonas.nombresCaben([zonaV4("a", precio: 1, nombre: "Preferente lateral derecha")]))
        XCTAssertTrue(V4PromotorZonas.nombresCaben([]))
    }

    func testLaRampaVaDeLunetaABalconEnClaro() {
        let primera = V4PromotorZonas.tonoDeZona(rango: 0, total: 4, oscuro: false)
        let ultima = V4PromotorZonas.tonoDeZona(rango: 3, total: 4, oscuro: false)
        XCTAssertEqual(primera.saturacion, 0.64, accuracy: 0.0001)
        XCTAssertEqual(primera.luminosidad, 0.22, accuracy: 0.0001)
        XCTAssertEqual(ultima.saturacion, 0.46, accuracy: 0.0001)
        XCTAssertEqual(ultima.luminosidad, 0.80, accuracy: 0.0001)
    }

    func testLaRampaDeNocheEmpiezaClaraYTerminaOscura() {
        let primera = V4PromotorZonas.tonoDeZona(rango: 0, total: 3, oscuro: true)
        let ultima = V4PromotorZonas.tonoDeZona(rango: 2, total: 3, oscuro: true)
        XCTAssertEqual(primera.luminosidad, 0.74, accuracy: 0.0001)
        XCTAssertEqual(ultima.luminosidad, 0.28, accuracy: 0.0001)
        XCTAssertGreaterThan(primera.luminosidad, ultima.luminosidad)
    }

    func testUnaSolaZonaUsaElTonoDeLuneta() {
        let unica = V4PromotorZonas.tonoDeZona(rango: 0, total: 1, oscuro: false)
        XCTAssertEqual(unica.saturacion, 0.64, accuracy: 0.0001)
        XCTAssertEqual(unica.luminosidad, 0.22, accuracy: 0.0001)
    }

    func testUnRangoFueraDeLaListaNoSaleDeLaRampa() {
        let alto = V4PromotorZonas.tonoDeZona(rango: 99, total: 3, oscuro: false)
        let bajo = V4PromotorZonas.tonoDeZona(rango: -4, total: 3, oscuro: false)
        XCTAssertEqual(alto.luminosidad, 0.80, accuracy: 0.0001)
        XCTAssertEqual(bajo.luminosidad, 0.22, accuracy: 0.0001)
    }

    func testLaDescripcionDeUnaZonaDiceVendidosYPrecio() {
        let zona: PromotorZona = PromotorZona(id: "z", nombre: "Luneta", precio: 1000, capacidad: 100, vendidos: 40, ingreso: 40000)
        let texto: String = V4PromotorZonas.descripcion(zona)
        XCTAssertTrue(texto.hasPrefix("Luneta."), texto)
        XCTAssertTrue(texto.contains("40 de 100"), texto)
        XCTAssertTrue(texto.contains("40 por ciento"), texto)
    }
}

// MARK: Estados

final class V4PromotorEstadoVistaTests: XCTestCase {

    func testCadaEstadoTieneSuGlifo() {
        XCTAssertEqual(V4PromotorEstadoVista.glifo(.sinSenal), "wifi-slash")
        XCTAssertEqual(V4PromotorEstadoVista.glifo(.errorServidor), "warning")
        XCTAssertEqual(V4PromotorEstadoVista.glifo(.sinPermiso), "shield-check")
        XCTAssertEqual(V4PromotorEstadoVista.glifo(.sinEventos), "calendar-star")
    }

    func testElErrorYElPermisoSePidenEnRelleno() {
        XCTAssertEqual(V4PromotorEstadoVista.pesoDelGlifo(.errorServidor), .relleno)
        XCTAssertEqual(V4PromotorEstadoVista.pesoDelGlifo(.sinPermiso), .relleno)
        XCTAssertEqual(V4PromotorEstadoVista.pesoDelGlifo(.sinSenal), .regular)
        XCTAssertEqual(V4PromotorEstadoVista.pesoDelGlifo(.sinEventos), .regular)
    }
}

// MARK: Ritmo por hora (`hourly`)

final class V4PromotorRitmoHoraTests: XCTestCase {

    private func fila(_ dia: String, _ hora: Int, boletos: Int) -> PromotorVentaHora {
        PromotorVentaHora(dia: dia, hora: hora, ordenes: 1, boletos: boletos, ingreso: Double(boletos) * 100)
    }

    func testElResumenLeeHourlyYUnApiAnteriorNoLoTrae() throws {
        let con: String = #"{"totals":{"vendidos":1},"hourly":{"timezone":"America/Mexico_City","today":"2026-12-21","hour":14,"rows":[{"day":"2026-12-21","hour":9,"orders":2,"tickets":5,"revenue":4000.0},{"day":"2026-12-20","hour":10,"orders":1,"tickets":3,"revenue":900},{"day":"2026-12-20","hour":99,"orders":1,"tickets":3,"revenue":900}]}}"#
        let resumen: PromotorResumen = try JSONDecoder().decode(PromotorResumen.self, from: Data(con.utf8))
        XCTAssertEqual(resumen.porHora?.hoy, "2026-12-21")
        XCTAssertEqual(resumen.porHora?.hora, 14)
        // La fila con hora 99 está dañada: se omite, las demás se conservan.
        XCTAssertEqual(resumen.porHora?.filas.count, 2)
        XCTAssertEqual(resumen.porHora?.filas.first?.boletos, 5)
        let sin: String = #"{"totals":{"vendidos":1}}"#
        XCTAssertNil(try JSONDecoder().decode(PromotorResumen.self, from: Data(sin.utf8)).porHora)
        let roto: String = #"{"totals":{"vendidos":1},"hourly":{"rows":[]}}"#
        XCTAssertNil(try JSONDecoder().decode(PromotorResumen.self, from: Data(roto.utf8)).porHora)
    }

    func testRealEsLoDeHoyAcumuladoYEsperadoElPromedioDeLosDiasAnterioresConVenta() throws {
        let hoy: String = "2026-12-21"
        let porHora: PromotorVentasPorHora = PromotorVentasPorHora(hoy: hoy, hora: 12, filas: [
            fila(hoy, 9, boletos: 4), fila(hoy, 11, boletos: 6),
            fila("2026-12-20", 9, boletos: 2), fila("2026-12-20", 11, boletos: 2),
            fila("2026-12-19", 10, boletos: 4), fila("2026-12-19", 13, boletos: 50),  // después de la hora de ahora: no cuenta
        ])
        let ritmo: V4PromotorRitmoHora = try XCTUnwrap(V4PromotorRitmoHora.de(porHora))
        XCTAssertEqual(ritmo.hora, 12)
        XCTAssertEqual(ritmo.real.count, 13)
        XCTAssertEqual(ritmo.real[8], 0)
        XCTAssertEqual(ritmo.real[9], 4)
        XCTAssertEqual(ritmo.realAhora, 10)
        // 20-dic acumula 2 a las 9 y 4 a las 11; 19-dic acumula 4 a las 10: a las 12 el promedio es (4 + 4) / 2.
        XCTAssertEqual(ritmo.diasPrevios, 2)
        XCTAssertEqual(ritmo.esperado[9], 1)
        XCTAssertEqual(ritmo.esperadoAhora, 4)
        XCTAssertEqual(ritmo.estado, .adelantado)
    }

    func testElVeredictoDependeDeCuantoSeAleja() {
        func ritmo(real: Double, esperado: Double) -> V4PromotorRitmoHora {
            V4PromotorRitmoHora(real: [0, real], esperado: [0, esperado], diasPrevios: 3)
        }
        XCTAssertEqual(ritmo(real: 110, esperado: 100).estado, .adelantado)
        XCTAssertEqual(ritmo(real: 100, esperado: 100).estado, .enRitmo)
        XCTAssertEqual(ritmo(real: 97, esperado: 100).estado, .enRitmo)
        XCTAssertEqual(ritmo(real: 90, esperado: 100).estado, .atrasado)
        // Con cifras chicas, un boleto de diferencia no cambia el veredicto.
        XCTAssertEqual(ritmo(real: 3, esperado: 3.8).estado, .enRitmo)
        XCTAssertNil(ritmo(real: 5, esperado: 0).estado)
    }

    func testSinDiasAnterioresConVentaOSinHoraSuficienteNoHayCurva() {
        let hoy: String = "2026-12-21"
        XCTAssertNil(V4PromotorRitmoHora.de(nil))
        XCTAssertNil(V4PromotorRitmoHora.de(PromotorVentasPorHora(hoy: hoy, hora: 14, filas: [fila(hoy, 9, boletos: 4)])))
        XCTAssertNil(V4PromotorRitmoHora.de(PromotorVentasPorHora(hoy: hoy, hora: 0, filas: [fila("2026-12-20", 0, boletos: 4)])))
    }

    func testLaLeyendaDiceHastaQueHoraYCuantosDias() {
        XCTAssertEqual(V4PromotorRitmoHora(real: [0, 1], esperado: [0, 1], diasPrevios: 1).leyenda, "Hasta las 01:00 · promedio de 1 día")
        XCTAssertEqual(
            V4PromotorRitmoHora(real: Array(repeating: 0, count: 15), esperado: Array(repeating: 0, count: 15), diasPrevios: 5).leyenda,
            "Hasta las 14:00 · promedio de 5 días")
    }
}
