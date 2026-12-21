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
