import XCTest
@testable import BlackTicket

// Ronda 4 del capataz para el Admin (13-12-2026): lo que se puede probar sin dibujar la pantalla.
//
//  - ADM-01  el periodo de las órdenes en palabras de persona, y «todo el historial» como rango real.
//  - ADM-03  boletos de admisión general, línea de tiempo y acciones rápidas de la orden.
//  - ADM-06  contraste del estado seleccionado (chips y segmentados) en las dos pieles del admin.
//  - ADM-08  el estado del ritmo solo cuando dice algo, con «Agotado» propio.
//  - ADM-09  columnas de tarjetas con más ancho.
//  - ADM-11  dinero del evento sin cifras repetidas.

private func instanteRonda4(_ iso: String) -> Date {
    ISO8601DateFormatter().date(from: iso) ?? Date(timeIntervalSince1970: 0)
}

private func boletoRonda4(
    _ id: String, codigo: String = "BT-0001", estado: String = "VALID",
    seccion: String? = nil, fila: String? = nil, asiento: String? = nil
) -> AdminBoleto {
    AdminBoleto(id: id, codigo: codigo, estado: estado, seccion: seccion, fila: fila, asiento: asiento)
}

private func reembolsoRonda4(_ id: String, pedido: String?, hecho: String?) -> AdminReembolso {
    AdminReembolso(
        id: id, monto: 100, estado: "COMPLETED", motivo: "Prueba", notas: nil, solicitadoEn: pedido, procesadoEn: hecho)
}

private func internoRonda4(
    cobrado: Double, boletos: Double, cargos: Double = 0, comision: Double = 0, impuestos: Double = 0,
    descuentos: Double = 0, margen: Double = 0, neto: Double = 0
) -> AdminInterno {
    AdminInterno(
        cobrado: cobrado, cargosPorServicio: cargos, comision: comision, impuestos: impuestos, descuentos: descuentos,
        ingresoBoletos: boletos, margenNuestro: margen, netoPromotor: neto)
}

// MARK: ADM-01 · Periodo de las órdenes

final class AdminPeriodoOrdenesTests: XCTestCase {

    /// El aviso real del servidor: habla de parámetros y de índices.
    private let avisoReal =
        "La búsqueda por nombre se limitó a los últimos 90 días para usar el índice. Usa ?from= para ampliar el periodo."

    func testElAvisoCrudoDelServidorSeReconoceYSeConsideraTecnico() {
        XCTAssertTrue(AdminPeriodoOrdenes.esAvisoDeNoventaDias(avisoReal))
        XCTAssertTrue(AdminPeriodoOrdenes.esTextoTecnico(avisoReal))
    }

    func testLasPalabrasDeLaFranjaNoSonTecnicas() {
        XCTAssertFalse(AdminPeriodoOrdenes.esTextoTecnico(AdminPeriodoOrdenes.texto))
        XCTAssertFalse(AdminPeriodoOrdenes.esTextoTecnico(AdminPeriodoOrdenes.botonAmpliar))
        XCTAssertFalse(AdminPeriodoOrdenes.esTextoTecnico(AdminPeriodoOrdenes.ayuda))
        XCTAssertEqual(AdminPeriodoOrdenes.texto, "Mostrando los últimos 90 días")
        XCTAssertEqual(AdminPeriodoOrdenes.botonAmpliar, "Buscar en todo el historial")
    }

    func testLaFranjaSoloSaleConElAvisoDe90DiasYSinPeriodoElegido() {
        var consulta = AdminOrdenesConsulta()
        XCTAssertTrue(AdminPeriodoOrdenes.mostrarFranja(avisos: [avisoReal], consulta: consulta))
        XCTAssertFalse(AdminPeriodoOrdenes.mostrarFranja(avisos: [], consulta: consulta))
        // Un aviso que no habla de 90 días no se enseña nunca.
        XCTAssertFalse(AdminPeriodoOrdenes.mostrarFranja(avisos: ["Otra cosa del servidor"], consulta: consulta))
        // Con un periodo ya elegido (o con todo el historial) la franja se va.
        consulta.rango = .todoElHistorial
        XCTAssertFalse(AdminPeriodoOrdenes.mostrarFranja(avisos: [avisoReal], consulta: consulta))
        consulta.rango = .sieteDias
        XCTAssertFalse(AdminPeriodoOrdenes.mostrarFranja(avisos: [avisoReal], consulta: consulta))
    }

    func testTodoElHistorialEmpiezaEnElAnio2000YLoManda() {
        let ahora = instanteRonda4("2026-12-13T18:00:00Z")
        XCTAssertEqual(AdminRangoFecha.todoElHistorial.desde(ahora: ahora), AdminRangoFecha.inicioDelHistorial)
        XCTAssertEqual(Formato.iso(AdminRangoFecha.inicioDelHistorial), "2000-01-01T00:00:00.000Z")
        XCTAssertEqual(AdminRangoFecha.todoElHistorial.titulo, "Todo el historial")

        var consulta = AdminOrdenesConsulta()
        consulta.texto = "Ana"
        consulta.rango = .todoElHistorial
        let q = AdminConsultas.ordenes(consulta: consulta, cursor: nil, ahora: ahora)
        XCTAssertEqual((q["from"] ?? nil) ?? "", "2000-01-01T00:00:00.000Z")
        XCTAssertEqual((q["search"] ?? nil) ?? "", "Ana")
    }

    func testLosRangosDeSiempreNoCambian() {
        let ahora = instanteRonda4("2026-12-13T18:00:00Z")
        XCTAssertNil(AdminRangoFecha.cualquiera.desde(ahora: ahora))
        XCTAssertEqual(Formato.iso(AdminRangoFecha.hoy.desde(ahora: ahora) ?? ahora), "2026-12-13T06:00:00.000Z")
    }
}

// MARK: ADM-06 · Estado seleccionado

final class AdminSeleccionContrasteTests: XCTestCase {

    func testLaSeleccionContrastaAlMenos3a1ContraElFondoEnClaroYEnOscuro() {
        for piel in [Pieles.admin, Pieles.adminOscuro] {
            XCTAssertGreaterThanOrEqual(piel.hex.contrasteSeleccionConFondo, 3.0, "oscura = \(piel.hex.oscura)")
            XCTAssertGreaterThanOrEqual(piel.hex.contrasteSeleccionConSuperficie, 3.0, "oscura = \(piel.hex.oscura)")
        }
    }

    func testLaLetraSeleccionadaSeLeeConAlMenos4_5a1SobreSuRelleno() {
        for piel in [Pieles.admin, Pieles.adminOscuro] {
            XCTAssertGreaterThanOrEqual(piel.hex.contrasteSeleccionTexto, 4.5, "oscura = \(piel.hex.oscura)")
        }
    }

    /// Lo que se corrige: el «destacado» de la piel oscura apenas se distinguía del fondo.
    func testElDestacadoViejoDeLaPielOscuraNoLlegabaA3a1() {
        let oscura = Pieles.adminOscuro.hex
        XCTAssertLessThan(contrasteWcag(oscura.destacado, oscura.fondo), 3.0)
        XCTAssertGreaterThan(oscura.contrasteSeleccionConFondo, contrasteWcag(oscura.destacado, oscura.fondo))
    }

    func testLaPielClaraSigueConsuDestacadoNegro() {
        let clara = Pieles.admin.hex
        XCTAssertEqual(clara.seleccionRelleno, clara.destacado)
        XCTAssertEqual(clara.seleccionTexto, clara.sobreDestacado)
    }
}

// MARK: ADM-08 · Estado del ritmo

final class AdminEstadoRitmoTests: XCTestCase {

    private func estado(
        vendidos: Int, capacidad: Int, riesgo: AdminNivelRiesgo, real: Double, esperado: Double,
        terminado: Bool = false, incluirAgotado: Bool = true
    ) -> AdminEstadoRitmo? {
        AdminEstadoRitmoLogica.para(
            vendidos: vendidos, capacidad: capacidad, riesgo: riesgo, real: real, esperado: esperado,
            terminado: terminado, incluirAgotado: incluirAgotado)
    }

    func testSiVaComoSeEsperabaNoSeDiceNada() {
        XCTAssertNil(estado(vendidos: 40, capacidad: 100, riesgo: .alCorriente, real: 0.40, esperado: 0.38))
    }

    func testLoQueVaAtrasadoSeDiceConPalabras() {
        let vigilar = estado(vendidos: 30, capacidad: 100, riesgo: .vigilar, real: 0.30, esperado: 0.45)
        XCTAssertEqual(vigilar?.texto, "Vigilar")
        XCTAssertEqual(vigilar?.tono, .aviso)
        let atrasado = estado(vendidos: 20, capacidad: 100, riesgo: .enRiesgo, real: 0.20, esperado: 0.50)
        XCTAssertEqual(atrasado?.texto, "Atrasado")
        XCTAssertEqual(atrasado?.tono, .peligro)
        XCTAssertEqual(atrasado?.explicacion, "Va 30 puntos abajo del ritmo esperado por la fecha.")
        let muy = estado(vendidos: 5, capacidad: 100, riesgo: .critico, real: 0.05, esperado: 0.60)
        XCTAssertEqual(muy?.texto, "Muy atrasado")
    }

    func testAdelantadoSoloConUnAdelantoClaro() {
        let adelantado = estado(vendidos: 70, capacidad: 100, riesgo: .alCorriente, real: 0.70, esperado: 0.40)
        XCTAssertEqual(adelantado?.texto, "Adelantado")
        XCTAssertEqual(adelantado?.tono, .exito)
        // «Adelantado» se explica con las dos cifras (lo que lleva y lo normal a esta fecha), no con «puntos arriba del ritmo».
        XCTAssertEqual(adelantado?.explicacion, "Ya vendió el 70 %; a esta fecha lo normal es 40 %.")
        XCTAssertNil(estado(vendidos: 45, capacidad: 100, riesgo: .alCorriente, real: 0.45, esperado: 0.40))
    }

    func testAgotadoTieneSuPropioTextoYNoSeRepiteDondeYaSeDice() {
        let agotado = estado(vendidos: 100, capacidad: 100, riesgo: .alCorriente, real: 1, esperado: 0.5)
        XCTAssertEqual(agotado?.texto, "Agotado")
        XCTAssertEqual(agotado?.tono, .exito)
        XCTAssertNil(estado(vendidos: 100, capacidad: 100, riesgo: .alCorriente, real: 1, esperado: 0.5, incluirAgotado: false))
    }

    func testSinBoletosALaVentaNoSeInventaUnRitmo() {
        let sin = estado(vendidos: 0, capacidad: 0, riesgo: .critico, real: 0, esperado: 0.5)
        XCTAssertEqual(sin?.texto, AdminEstadoRitmoLogica.sinBoletos)
        XCTAssertEqual(sin?.tono, .neutro)
        XCTAssertNil(sin?.explicacion)
    }

    func testUnEventoTerminadoNoSeMideContraLaFecha() {
        XCTAssertNil(estado(vendidos: 10, capacidad: 100, riesgo: .critico, real: 0.1, esperado: 0.9, terminado: true))
    }
}

// MARK: ADM-09 · Columnas

final class AdminColumnasRonda4Tests: XCTestCase {

    func testHastaTresColumnasConTopeDeCadaPantalla() {
        XCTAssertEqual(AdminDisposicion.columnas(anchoUtil: 358, maximo: 3), 1)
        XCTAssertEqual(AdminDisposicion.columnas(anchoUtil: 599, maximo: 3), 1)
        XCTAssertEqual(AdminDisposicion.columnas(anchoUtil: 600, maximo: 3), 2)
        XCTAssertEqual(AdminDisposicion.columnas(anchoUtil: 899, maximo: 3), 2)
        XCTAssertEqual(AdminDisposicion.columnas(anchoUtil: 900, maximo: 3), 3)
        XCTAssertEqual(AdminDisposicion.columnas(anchoUtil: 984, maximo: 3), 3)
    }

    func testHoyYEventosSeQuedanEnDosColumnasComoMaximo() {
        XCTAssertEqual(AdminDisposicion.columnas(anchoUtil: 984, maximo: 2), 2)
        XCTAssertEqual(AdminDisposicion.columnas(anchoUtil: 400, maximo: 2), 1)
        XCTAssertEqual(AdminDisposicion.columnas(anchoUtil: 984, maximo: 1), 1)
        // Un tope absurdo nunca deja en cero columnas.
        XCTAssertEqual(AdminDisposicion.columnas(anchoUtil: 984, maximo: 0), 1)
    }

    func testLaFuncionDeSiempreNoCambia() {
        XCTAssertEqual(AdminDisposicion.columnasDeTarjetas(anchoUtil: 358), 1)
        XCTAssertEqual(AdminDisposicion.columnasDeTarjetas(anchoUtil: 599), 1)
        XCTAssertEqual(AdminDisposicion.columnasDeTarjetas(anchoUtil: 600), 2)
        XCTAssertEqual(AdminDisposicion.columnasDeTarjetas(anchoUtil: 688), 2)
    }
}

// MARK: ADM-03 · Boletos de la orden

final class AdminBoletoTextoTests: XCTestCase {

    func testLaAdmisionGeneralNoDiceFilaGeneralNiAsiento() {
        let general = boletoRonda4("b1", seccion: "General", fila: "GENERAL", asiento: "1")
        XCTAssertTrue(AdminBoletoTexto.esAdmisionGeneral(general))
        XCTAssertEqual(AdminBoletoTexto.lugar(general), "Admisión general")
        XCTAssertNil(AdminBoletoTexto.codigoVisible(general))
        // Un boleto sin zona, fila ni asiento también es de admisión general.
        XCTAssertTrue(AdminBoletoTexto.esAdmisionGeneral(boletoRonda4("b2")))
    }

    func testUnaZonaConNombreSeConservaEnLaAdmisionGeneral() {
        let boleto = boletoRonda4("b1", seccion: "Pista", fila: "GENERAL", asiento: "7")
        XCTAssertEqual(AdminBoletoTexto.lugar(boleto), "Pista · Admisión general")
        XCTAssertNil(AdminBoletoTexto.zonaConNombre("General"))
        XCTAssertNil(AdminBoletoTexto.zonaConNombre("  "))
        XCTAssertEqual(AdminBoletoTexto.zonaConNombre(" Pista "), "Pista")
    }

    func testUnBoletoConAsientoConservaSuLugarYSuCodigo() {
        let platea = boletoRonda4("b1", codigo: "BT-ABC", seccion: "Platea", fila: "B", asiento: "12")
        XCTAssertFalse(AdminBoletoTexto.esAdmisionGeneral(platea))
        XCTAssertEqual(AdminBoletoTexto.lugar(platea), "Platea · Fila B · Asiento 12")
        XCTAssertEqual(AdminBoletoTexto.codigoVisible(platea), "BT-ABC")
        // El lugar del modelo no se tocó: lo prueban las pruebas de siempre.
        XCTAssertEqual(platea.lugar, "Platea · Fila B · Asiento 12")
    }

    func testLaAdmisionGeneralSeAgrupaPorZonaYEstado() {
        let boletos: [AdminBoleto] = [
            boletoRonda4("b1", seccion: "General", fila: "GENERAL", asiento: "1"),
            boletoRonda4("b2", seccion: "General", fila: "GENERAL", asiento: "2"),
            boletoRonda4("b3", seccion: "General", fila: "GENERAL", asiento: "3"),
            boletoRonda4("b4", estado: "USED", seccion: "General", fila: "GENERAL", asiento: "4"),
            boletoRonda4("b5", codigo: "BT-VIP", seccion: "Platea", fila: "A", asiento: "1"),
        ]
        let filas = AdminBoletoTexto.filas(boletos)
        XCTAssertEqual(filas.count, 3)
        XCTAssertEqual(filas[0].texto, "Admisión general × 3")
        XCTAssertNil(filas[0].codigo)
        XCTAssertEqual(filas[1].texto, "Admisión general")
        XCTAssertEqual(filas[1].estado, "USED")
        XCTAssertEqual(filas[2].texto, "Platea · Fila A · Asiento 1")
        XCTAssertEqual(filas[2].codigo, "BT-VIP")
    }

    func testSinBoletosNoHayFilas() {
        XCTAssertTrue(AdminBoletoTexto.filas([]).isEmpty)
    }
}

// MARK: ADM-03 · Línea de tiempo

final class AdminLineaTiempoOrdenTests: XCTestCase {

    func testVaDelMasViejoAlMasNuevo() {
        let pasos = AdminLineaTiempoOrden.pasos(
            creada: "2026-12-10T15:00:00.000Z", completada: "2026-12-10T15:02:00.000Z",
            reembolsada: nil,
            reembolsos: [reembolsoRonda4("r1", pedido: "2026-12-11T10:00:00.000Z", hecho: "2026-12-12T10:00:00.000Z")])
        XCTAssertEqual(
            pasos.map { $0.titulo },
            ["Orden creada", "Pago confirmado", "Reembolso solicitado", "Reembolso procesado"])
    }

    func testLosPasosSeOrdenanPorFechaAunqueVenganRevueltos() {
        let pasos = AdminLineaTiempoOrden.pasos(
            creada: "2026-12-12T09:00:00.000Z", completada: "2026-12-10T09:00:00.000Z", reembolsada: nil, reembolsos: [])
        XCTAssertEqual(pasos.map { $0.id }, ["pagada", "creada"])
    }

    func testUnPasoSinFechaLegibleSeOmite() {
        let pasos = AdminLineaTiempoOrden.pasos(
            creada: "2026-12-10T15:00:00.000Z", completada: "no es una fecha", reembolsada: nil, reembolsos: [])
        XCTAssertEqual(pasos.map { $0.id }, ["creada"])
        XCTAssertTrue(
            AdminLineaTiempoOrden.pasos(creada: nil, completada: nil, reembolsada: nil, reembolsos: []).isEmpty)
    }

    func testLaFechaDeOrdenReembolsadaNoSeRepiteSiYaHayReembolsoProcesado() {
        let sinProcesar = AdminLineaTiempoOrden.pasos(
            creada: "2026-12-10T15:00:00.000Z", completada: nil, reembolsada: "2026-12-12T10:00:00.000Z", reembolsos: [])
        XCTAssertEqual(sinProcesar.map { $0.titulo }, ["Orden creada", "Orden reembolsada"])
        let procesado = AdminLineaTiempoOrden.pasos(
            creada: "2026-12-10T15:00:00.000Z", completada: nil, reembolsada: "2026-12-12T10:00:00.000Z",
            reembolsos: [reembolsoRonda4("r1", pedido: nil, hecho: "2026-12-12T10:00:00.000Z")])
        XCTAssertEqual(procesado.map { $0.titulo }, ["Orden creada", "Reembolso procesado"])
    }
}

// MARK: ADM-03 · Acciones rápidas

final class AdminAccionesOrdenTests: XCTestCase {

    func testSoloHayLoQueSePuedeHacer() {
        XCTAssertEqual(
            AdminAccionesOrden.rapidas(correo: "a@b.mx", telefono: "2221234567", puedeReenviar: true),
            [.escribir, .llamar, .reenviar, .copiarFolio])
        XCTAssertEqual(
            AdminAccionesOrden.rapidas(correo: nil, telefono: "", puedeReenviar: false), [.copiarFolio])
        XCTAssertEqual(
            AdminAccionesOrden.rapidas(correo: "a@b.mx", telefono: nil, puedeReenviar: false),
            [.escribir, .copiarFolio])
    }

    func testElReembolsoNoEsUnaAccionRapida() {
        let todas = AdminAccionesOrden.rapidas(correo: "a@b.mx", telefono: "1", puedeReenviar: true)
        XCTAssertFalse(todas.map { $0.rawValue }.contains("reembolsar"))
    }

    func testTodasEnUnaFilaYConLetraGrandeDeDosEnDos() {
        XCTAssertEqual(AdminAccionesOrden.columnasDeLaFila(cantidad: 4, letraGrande: false), 4)
        XCTAssertEqual(AdminAccionesOrden.columnasDeLaFila(cantidad: 2, letraGrande: false), 2)
        XCTAssertEqual(AdminAccionesOrden.columnasDeLaFila(cantidad: 1, letraGrande: false), 1)
        XCTAssertEqual(AdminAccionesOrden.columnasDeLaFila(cantidad: 4, letraGrande: true), 2)
        XCTAssertEqual(AdminAccionesOrden.columnasDeLaFila(cantidad: 1, letraGrande: true), 1)
        XCTAssertEqual(AdminAccionesOrden.columnasDeLaFila(cantidad: 0, letraGrande: false), 1)
    }

    func testLosTitulosSonPalabrasCortas() {
        XCTAssertEqual(AdminAccionesOrden.titulo(.escribir, folioCopiado: false), "Escribir")
        XCTAssertEqual(AdminAccionesOrden.titulo(.llamar, folioCopiado: false), "Llamar")
        XCTAssertEqual(AdminAccionesOrden.titulo(.reenviar, folioCopiado: false), "Reenviar")
        XCTAssertEqual(AdminAccionesOrden.titulo(.copiarFolio, folioCopiado: false), "Copiar folio")
        XCTAssertEqual(AdminAccionesOrden.titulo(.copiarFolio, folioCopiado: true), "Copiado")
    }
}

// MARK: ADM-11 · Dinero

final class AdminDineroLogicaTests: XCTestCase {

    private func titulos(_ filas: [AdminFilaDinero]) -> [String] { filas.map { $0.titulo } }

    func testLaMismaCifraNoSeDiceDosVeces() {
        // Cobrado = Boletos y Comisión = Margen: era la misma cifra con dos nombres.
        let interno = internoRonda4(cobrado: 5_000, boletos: 5_000, comision: 500, margen: 500, neto: 4_500)
        let filas = AdminDineroLogica.filas(interno)
        XCTAssertEqual(titulos(filas), ["Cobrado", "Margen de la boletera", "Neto del promotor"])
        XCTAssertTrue(filas[0].destacado)
        XCTAssertEqual(filas[0].monto, 5_000)
    }

    func testLosCerosNoOcupanRenglon() {
        let interno = internoRonda4(cobrado: 1_000, boletos: 1_000, neto: 1_000)
        XCTAssertEqual(titulos(AdminDineroLogica.filas(interno)), ["Cobrado", "Neto del promotor"])
    }

    func testLosConceptosDistintosSiSeConservan() {
        let interno = internoRonda4(
            cobrado: 1_160, boletos: 1_000, cargos: 100, comision: 120, impuestos: 60, descuentos: 40, margen: 130,
            neto: 1_040)
        XCTAssertEqual(
            titulos(AdminDineroLogica.filas(interno)),
            ["Cobrado", "Boletos", "Cargos por servicio", "Impuestos", "Descuentos", "Comisión", "Margen de la boletera",
             "Neto del promotor"])
    }

    func testElCalculoSoloSeEscribeSiCuadra() {
        let cuadra = internoRonda4(cobrado: 5_000, boletos: 5_000, comision: 500, margen: 500, neto: 4_500)
        XCTAssertEqual(
            AdminDineroLogica.calculo(cuadra), "Cobrado menos la comisión es lo que le toca al promotor.")
        let noCuadra = internoRonda4(cobrado: 5_000, boletos: 5_000, comision: 500, margen: 500, neto: 4_000)
        XCTAssertNil(AdminDineroLogica.calculo(noCuadra))
        XCTAssertNil(AdminDineroLogica.calculo(internoRonda4(cobrado: 100, boletos: 100, neto: 100)))
    }

    func testDosCifrasSonIgualesSiNoSeDistinguenEnCentavos() {
        XCTAssertTrue(AdminDineroLogica.iguales(10.001, 10.0))
        XCTAssertFalse(AdminDineroLogica.iguales(10.02, 10.0))
    }
}
