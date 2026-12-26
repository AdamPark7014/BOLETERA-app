import XCTest
@testable import BlackTicket

// Pruebas de la ronda 2 del Admin y del Promotor en iOS (lo que Android ya trae desde el commit dbc8057):
// «vs. ayer a esta hora», días relativos por calendario de México, una sola función de porcentaje, filtros de la lista
// de órdenes, permisos del reembolso por rol, semáforo con palabras, mejores y peores zonas, «1 de N» del selector,
// pestañas, ritmo de venta y cifras del Perfil. Solo tipos puros: nada de SwiftUI ni de red.

private func instanteRonda2(_ iso: String) -> Date {
    ISO8601DateFormatter().date(from: iso) ?? Date(timeIntervalSince1970: 0)
}

private func decodificarRonda2<T: Decodable>(_ tipo: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(tipo, from: Data(json.utf8))
}

private func kpiRonda2(_ clave: String, _ valor: Double, unidad: AdminUnidad) -> AdminKpi {
    AdminKpi(
        clave: clave, etiqueta: clave, valor: valor, anterior: 999, delta: 999, deltaPorcentaje: -99, unidad: unidad)
}

private func resumenRonda2(ventas: Double, boletos: Double, ordenes: Double, generadoEn: String? = nil) -> AdminResumen {
    AdminResumen(
        ingresosBrutos: kpiRonda2("grossRevenue", ventas, unidad: .mxn),
        ingresosNetos: nil,
        boletos: kpiRonda2("ticketsSold", boletos, unidad: .conteo),
        ordenes: kpiRonda2("ordersCompleted", ordenes, unidad: .conteo),
        ticketPromedio: nil,
        pagosAprobados: nil,
        canales: [],
        proyeccion: nil,
        serie: nil,
        rango: nil,
        generadoEn: generadoEn)
}

private func zonaRonda2(
    _ nombre: String, capacidad: Int, vendidos: Int, ingreso: Double = 0
) -> PromotorZona {
    PromotorZona(id: nombre, nombre: nombre, capacidad: capacidad, vendidos: vendidos, ingreso: ingreso)
}

private func ordenRonda2(
    id: String, estado: String = "COMPLETED", canal: String = "WEB", creada: String, eventoId: String = "ev1",
    correo: String = "ana@correo.mx", nombre: String = "Ana Pérez"
) throws -> AdminOrdenFila {
    let json = """
    {"id":"\(id)","publicId":"BT-\(id)","status":"\(estado)","channel":"\(canal)","buyerEmail":"\(correo)",
     "buyerName":"\(nombre)","createdAt":"\(creada)","event":{"id":"\(eventoId)","title":"Concierto"},
     "ticketCount":2,"refundCount":0,"expectedAmount":500,"expectedCurrency":"MXN"}
    """
    return try decodificarRonda2(AdminOrdenFila.self, json)
}

// MARK: «vs. ayer a esta hora»

final class AdminPromotorRonda2ComparacionTests: XCTestCase {

    func testVariacionDeHoyContraOtroDiaALaMismaHora() {
        XCTAssertEqual(AdminComparacion.variacionDeHoy(hoy: 120, antes: 100, hora: 15) ?? -1, 20, accuracy: 0.001)
        XCTAssertEqual(AdminComparacion.variacionDeHoy(hoy: 80, antes: 100, hora: 3) ?? 0, -20, accuracy: 0.001)
    }

    func testSinPuntoDeComparacionNoHayPorcentaje() {
        // El otro día va en $0: no hay contra qué comparar.
        XCTAssertNil(AdminComparacion.variacionDeHoy(hoy: 500, antes: 0, hora: 15))
        // Hoy en $0 de madrugada: -100 % a las 8 a. m. no dice nada. Desde el mediodía sí.
        XCTAssertNil(AdminComparacion.variacionDeHoy(hoy: 0, antes: 100, hora: 8))
        XCTAssertEqual(AdminComparacion.variacionDeHoy(hoy: 0, antes: 100, hora: 12) ?? 0, -100, accuracy: 0.001)
    }

    func testLineasDeHoyDicenALaMismaHora() {
        let ayer = AdminComparativo(
            nombre: "ayer", ventas: 1000, boletos: 10, ordenes: 4, variacionVentas: 12, variacionBoletos: 5)
        let semana = AdminComparativo(
            nombre: "el sábado pasado", ventas: 900, boletos: 9, ordenes: 3, variacionVentas: -8, variacionBoletos: nil)
        let lineas = AdminComparacion.lineas(ayer: ayer, semanaPasada: semana)
        XCTAssertEqual(lineas.count, 3)
        XCTAssertEqual(lineas[0].texto, "▲ 12 % vs. ayer a esta hora")
        XCTAssertEqual(lineas[0].tono, .sube)
        XCTAssertTrue(lineas[1].texto.hasPrefix("Ayer a esta hora: "))
        XCTAssertTrue(lineas[1].texto.contains("1,000"))
        XCTAssertEqual(lineas[2].texto, "▼ 8 % vs. el sábado pasado a esta hora")
        XCTAssertEqual(lineas[2].tono, .baja)
    }

    func testLineasSinPorcentajeCuandoNoHayConQueComparar() {
        let sinVentas = AdminComparativo(
            nombre: "ayer", ventas: 0, boletos: 0, ordenes: 0, variacionVentas: nil, variacionBoletos: nil)
        XCTAssertEqual(
            AdminComparacion.lineas(ayer: sinVentas, semanaPasada: nil).map { $0.texto },
            ["Ayer a esta hora no había ventas"])

        let madrugada = AdminComparativo(
            nombre: "ayer", ventas: 700, boletos: 7, ordenes: 2, variacionVentas: nil, variacionBoletos: nil)
        let lineas = AdminComparacion.lineas(ayer: madrugada, semanaPasada: nil)
        XCTAssertEqual(lineas.count, 1)
        XCTAssertTrue(lineas[0].texto.hasPrefix("Ayer a esta hora llevaba "))
        XCTAssertEqual(lineas[0].tono, .neutro)

        XCTAssertTrue(AdminComparacion.lineas(ayer: nil, semanaPasada: nil).isEmpty)
    }

    func testLaSemanaPasadaLlevaMayusculaCuandoNoHayPorcentaje() {
        let semana = AdminComparativo(
            nombre: "el sábado pasado", ventas: 900, boletos: 9, ordenes: 3, variacionVentas: nil, variacionBoletos: nil)
        let lineas = AdminComparacion.lineas(ayer: nil, semanaPasada: semana)
        XCTAssertEqual(lineas.count, 1)
        XCTAssertTrue(lineas[0].texto.hasPrefix("El sábado pasado a esta hora: "))
        XCTAssertEqual(AdminComparacion.conMayuscula("el sábado pasado"), "El sábado pasado")
    }

    func testNombreDeLaSemanaPasadaUsaElCalendarioDeMexico() {
        // Domingo 13 de diciembre de 2026, 12:00 en México: hace 7 días fue domingo.
        let ahora = instanteRonda2("2026-12-13T18:00:00Z")
        XCTAssertEqual(AdminComparacion.nombreSemanaPasada(ahora: ahora), "el domingo pasado")
    }

    func testArmarComparativoDesdeDosLecturas() {
        let hoy = resumenRonda2(ventas: 1200, boletos: 12, ordenes: 5)
        let ayer = resumenRonda2(ventas: 1000, boletos: 10, ordenes: 4)
        let comparativo = AdminComparacion.armar(nombre: "ayer", otro: ayer, hoy: hoy, hora: 15)
        XCTAssertEqual(comparativo.ventas, 1000, accuracy: 0.001)
        XCTAssertEqual(comparativo.boletos, 10)
        XCTAssertEqual(comparativo.ordenes, 4)
        XCTAssertEqual(comparativo.variacionVentas ?? -1, 20, accuracy: 0.001)
        XCTAssertEqual(comparativo.variacionBoletos ?? -1, 20, accuracy: 0.001)
    }

    func testResumenDeHoyReemplazaLaComparacionDelServidor() {
        let hoy = resumenRonda2(ventas: 1200, boletos: 12, ordenes: 5)
        let ayer = resumenRonda2(ventas: 1000, boletos: 10, ordenes: 4)
        let comparado = hoy.comparandoHoy(con: ayer, hora: 15)
        // El servidor decía -99 % (contra el día completo): se cambia por lo de ayer a esta hora.
        XCTAssertEqual(comparado.ingresosBrutos.deltaPorcentaje ?? -1, 20, accuracy: 0.001)
        XCTAssertEqual(comparado.ingresosBrutos.anterior ?? -1, 1000, accuracy: 0.001)
        XCTAssertEqual(comparado.boletos.deltaPorcentaje ?? -1, 20, accuracy: 0.001)
        XCTAssertEqual(comparado.ordenes.deltaPorcentaje ?? -1, 25, accuracy: 0.001)
        XCTAssertEqual(comparado.ingresosBrutos.valor, 1200, accuracy: 0.001)
    }

    func testSinElOtroDiaNoSeEnseñaComparacionEngañosa() {
        let hoy = resumenRonda2(ventas: 1200, boletos: 12, ordenes: 5)
        let sinComparar = hoy.comparandoHoy(con: nil, hora: 15)
        XCTAssertNil(sinComparar.ingresosBrutos.deltaPorcentaje)
        XCTAssertNil(sinComparar.ingresosBrutos.anterior)
        XCTAssertNil(sinComparar.boletos.deltaPorcentaje)
        XCTAssertNil(sinComparar.ordenes.deltaPorcentaje)
        XCTAssertEqual(sinComparar.ingresosBrutos.valor, 1200, accuracy: 0.001)
    }

    func testLaHoraSaleDelServidorOSeUsaLaDelReloj() {
        let ahora = instanteRonda2("2026-12-13T18:00:00Z")
        let delServidor = resumenRonda2(ventas: 1, boletos: 1, ordenes: 1, generadoEn: "2026-12-13T21:30:00.000Z")
        XCTAssertEqual(delServidor.horaActual(ahora: ahora), 15)
        let sinFecha = resumenRonda2(ventas: 1, boletos: 1, ordenes: 1)
        XCTAssertEqual(sinFecha.horaActual(ahora: ahora), 12)
    }

    func testElCorteSeArmaDeLasCeroHorasALaMismaHora() {
        let ahora = instanteRonda2("2026-12-13T21:30:00Z")
        let corte = AdminConsultas.corte(ahora: ahora, diasAtras: 1)
        XCTAssertEqual((corte["from"] ?? nil) ?? "", "2026-12-12T06:00:00.000Z")
        XCTAssertEqual((corte["to"] ?? nil) ?? "", "2026-12-12T21:30:00.000Z")
    }

    func testElPeriodoHoyDiceALaMismaHora() {
        XCTAssertEqual(AdminPeriodo.hoy.comparacion, "vs. ayer a esta hora")
    }
}

// MARK: Días relativos

final class AdminPromotorRonda2DiasRelativosTests: XCTestCase {

    func testUnEventoDeHoyALasOchoDeLaNocheEsHoy() {
        // 12:00 del 13 de diciembre en México; el evento es a las 20:00 de ese mismo día (02:00Z del 14, otro día en UTC).
        let ahora = instanteRonda2("2026-12-13T18:00:00Z")
        XCTAssertEqual(AdminFormato.cuando("2026-12-14T02:00:00.000Z", ahora: ahora), "hoy")
    }

    func testPasadaLaMedianocheEsMananaAunqueFalten31Minutos() {
        // 23:59 del 12 de diciembre en México; el evento es a las 00:30 del 13.
        let ahora = instanteRonda2("2026-12-13T05:59:00Z")
        XCTAssertEqual(AdminFormato.cuando("2026-12-13T06:30:00.000Z", ahora: ahora), "mañana")
    }

    func testDiasQueFaltanYDiasQuePasaron() {
        let ahora = instanteRonda2("2026-12-13T18:00:00Z")
        XCTAssertEqual(AdminFormato.cuando("2026-12-16T18:00:00.000Z", ahora: ahora), "en 3 días")
        XCTAssertEqual(AdminFormato.cuando("2026-12-12T18:00:00.000Z", ahora: ahora), "ayer")
        XCTAssertEqual(AdminFormato.cuando("2026-12-11T18:00:00.000Z", ahora: ahora), "hace 2 días")
    }

    func testSinFechaNoSeEscribeNada() {
        XCTAssertEqual(AdminFormato.cuando(nil), "")
        XCTAssertEqual(AdminFormato.cuando("no es una fecha"), "")
    }

    func testFechaYCuandoVanJuntas() {
        let ahora = instanteRonda2("2026-12-13T18:00:00Z")
        let texto = AdminFormato.fechaYCuando("2026-12-14T02:00:00.000Z", ahora: ahora)
        XCTAssertTrue(texto.hasSuffix(" · hoy"), texto)
    }

    func testElSelectorDelPromotorUsaElMismoCalendario() {
        let ahora = instanteRonda2("2026-12-13T18:00:00Z")
        let evento = PromotorEvento(id: "e1", titulo: "Concierto", estado: "SCHEDULED", empieza: "2026-12-14T18:00:00.000Z")
        XCTAssertTrue(PromotorSelectorTexto.cuando(evento, ahora: ahora).hasSuffix(" · mañana"))
        let sinFecha = PromotorEvento(id: "e2", titulo: "Sin fecha", estado: "SCHEDULED")
        XCTAssertFalse(PromotorSelectorTexto.cuando(sinFecha, ahora: ahora).contains("·"))
    }
}

// MARK: Una sola función de porcentaje

final class AdminPromotorRonda2PorcentajeTests: XCTestCase {

    func testElMedioPuntoSubeSiempre() {
        // 1 de 8 = 12.5 %: se redondea hacia arriba (13), nunca se trunca ni se va al par.
        XCTAssertEqual(Formato.pct(parte: 1, total: 8), 13)
        XCTAssertEqual(PromotorCalculo.porcentaje(1, de: 8), 13)
        XCTAssertEqual(AdminFormato.fraccion(0.125), "13 %")
        XCTAssertEqual(AdminFormato.porcentaje(12.5), "13 %")
    }

    func testAdminYPromotorDicenLoMismoDeLaMismaZona() {
        let zona = zonaRonda2("General", capacidad: 8, vendidos: 1)
        let evento = PromotorEvento(id: "e", titulo: "Evento", capacidad: 8, vendidos: 1)
        let ritmo = AdminRitmoEvento(
            id: "e", titulo: "Evento", estado: "SCHEDULED", inicia: nil, diasParaEvento: 10, capacidad: 8, vendidos: 1,
            disponibles: 7, ocupacion: 12.5, ingresos: 0, ritmoReal: 0.125, ritmoEsperado: 0.1, diferencia: 0.025,
            riesgo: .alCorriente)
        XCTAssertEqual(zona.porcentajeVendido, 13)
        XCTAssertEqual(evento.porcentajeVendido, 13)
        XCTAssertEqual(ritmo.porcentajeVendido, 13)
    }

    func testSinTotalNoDivideNiPasaDeCien() {
        XCTAssertEqual(Formato.pct(parte: 5, total: 0), 0)
        XCTAssertEqual(Formato.pct(parte: 12, total: 10), 100)
        XCTAssertEqual(Formato.pctTexto(Formato.pct(parte: 2, total: 3)), "67 %")
        XCTAssertEqual(Formato.pctTexto(Formato.pct(parte: 1, total: 3)), "33 %")
    }

    func testUnGrupoDeZonasSumaBoletosAntesDeSacarElPorcentaje() {
        let grupo = AdminGrupoZonas(
            nombre: "Platino",
            zonas: [
                zonaRonda2("Platino 108", capacidad: 100, vendidos: 50),
                zonaRonda2("Platino 109", capacidad: 300, vendidos: 100),
            ])
        XCTAssertEqual(grupo.vendidos, 150)
        XCTAssertEqual(grupo.capacidad, 400)
        // 150 de 400 = 37.5 % -> 38 %, no el promedio de 50 % y 33 %.
        XCTAssertEqual(grupo.porcentaje, 38)
    }

    func testElDineroSigueUnaSolaRegla() {
        XCTAssertEqual(Formato.pesos(1600), "$1,600")
        XCTAssertTrue(Formato.pesos(1234.5).contains("1,234.50"))
        XCTAssertEqual(AdminFormato.importe(1600, moneda: "MXN"), Formato.pesos(1600))
    }
}

// MARK: Filtros de la lista de órdenes

final class AdminPromotorRonda2FiltrosOrdenesTests: XCTestCase {

    private let ahora = instanteRonda2("2026-12-13T18:00:00Z")

    func testConsultaVaciaSoloPideElLimite() {
        let q = AdminConsultas.ordenes(consulta: AdminOrdenesConsulta(), cursor: nil, ahora: ahora)
        XCTAssertEqual(q.count, 1)
        XCTAssertEqual((q["limit"] ?? nil) ?? "", "50")
    }

    func testCadaFiltroSeVaAlParametroDelApi() {
        let consulta = AdminOrdenesConsulta(
            texto: "ana", filtro: .completadas, canal: "TAQUILLA",
            evento: AdminEventoFiltro(id: "ev1", titulo: "Concierto"),
            zona: AdminZonaFiltro(id: "of9", nombre: "VIP"), rango: .hoy)
        let q = AdminConsultas.ordenes(consulta: consulta, cursor: "o55", limite: 20, ahora: ahora)
        XCTAssertEqual((q["search"] ?? nil) ?? "", "ana")
        XCTAssertEqual((q["status"] ?? nil) ?? "", "COMPLETED")
        XCTAssertEqual((q["channel"] ?? nil) ?? "", "TAQUILLA")
        XCTAssertEqual((q["eventId"] ?? nil) ?? "", "ev1")
        XCTAssertEqual((q["offerId"] ?? nil) ?? "", "of9")
        XCTAssertEqual((q["cursor"] ?? nil) ?? "", "o55")
        XCTAssertEqual((q["limit"] ?? nil) ?? "", "20")
        // «Hoy» empieza a las 00:00 de México (06:00 UTC), no a las 00:00 UTC.
        XCTAssertEqual((q["from"] ?? nil) ?? "", "2026-12-13T06:00:00.000Z")
    }

    func testLosRangosEmpiezanALasCeroHorasDeMexico() {
        XCTAssertNil(AdminRangoFecha.cualquiera.desde(ahora: ahora))
        XCTAssertEqual(Formato.iso(AdminRangoFecha.hoy.desde(ahora: ahora) ?? ahora), "2026-12-13T06:00:00.000Z")
        XCTAssertEqual(Formato.iso(AdminRangoFecha.sieteDias.desde(ahora: ahora) ?? ahora), "2026-12-07T06:00:00.000Z")
        XCTAssertEqual(Formato.iso(AdminRangoFecha.treintaDias.desde(ahora: ahora) ?? ahora), "2026-11-14T06:00:00.000Z")
        XCTAssertEqual(AdminPeriodo.sieteDias.rangoOrdenes, .sieteDias)
    }

    func testCuentaLosFiltrosPuestos() {
        var consulta = AdminOrdenesConsulta()
        XCTAssertTrue(consulta.esVacia)
        XCTAssertEqual(consulta.cantidadDeFiltros, 0)
        consulta.filtro = .fallidas
        consulta.canal = "WEB"
        consulta.rango = .sieteDias
        XCTAssertFalse(consulta.esVacia)
        // El estado tiene sus propios chips: la hoja de «Filtros» solo cuenta canal y fecha (y evento y zona).
        XCTAssertEqual(consulta.cantidadDeFiltros, 3)
        XCTAssertEqual(consulta.cantidadEnHoja, 2)
        consulta.evento = AdminEventoFiltro(id: "ev1", titulo: "Concierto")
        consulta.zona = AdminZonaFiltro(id: "of9", nombre: "VIP")
        XCTAssertEqual(consulta.cantidadEnHoja, 4)
    }

    func testElServidorQueNoRepiteElFiltroNoLoAtendio() {
        let consulta = AdminOrdenesConsulta(canal: "WEB", evento: AdminEventoFiltro(id: "ev1", titulo: "Concierto"))
        let eco = AdminEcoFiltros(busqueda: nil, estado: nil, canal: "WEB", eventoId: "ev1")
        let atendida = AdminOrdenesPagina(
            filas: [], siguienteCursor: nil, hayMas: false, limite: 50, eco: eco, avisos: [])
        XCTAssertTrue(atendida.atiende(consulta))

        let ecoDeOtro = AdminEcoFiltros(busqueda: nil, estado: nil, canal: "WEB", eventoId: "otro")
        let ignorada = AdminOrdenesPagina(
            filas: [], siguienteCursor: nil, hayMas: false, limite: 50, eco: ecoDeOtro, avisos: [])
        XCTAssertFalse(ignorada.atiende(consulta))

        let sinEco = AdminOrdenesPagina(
            filas: [], siguienteCursor: nil, hayMas: false, limite: 50, eco: nil, avisos: [])
        XCTAssertFalse(sinEco.atiende(consulta))
        // Sin filtros no hay nada que atender.
        XCTAssertTrue(sinEco.atiende(AdminOrdenesConsulta()))
    }

    func testFiltraLoCargadoPorCanalEventoYFecha() throws {
        let hoyWeb = try ordenRonda2(id: "o1", canal: "WEB", creada: "2026-12-13T12:00:00.000Z")
        let hoyTaquilla = try ordenRonda2(id: "o2", canal: "TAQUILLA", creada: "2026-12-13T15:00:00.000Z")
        let ayerWeb = try ordenRonda2(id: "o3", canal: "WEB", creada: "2026-12-12T20:00:00.000Z")
        let otroEvento = try ordenRonda2(id: "o4", canal: "WEB", creada: "2026-12-13T16:00:00.000Z", eventoId: "ev2")
        let todas = [hoyWeb, hoyTaquilla, ayerWeb, otroEvento]

        let porCanal = AdminOrdenesLogica.filtrar(todas, consulta: AdminOrdenesConsulta(canal: "web"), ahora: ahora)
        XCTAssertEqual(porCanal.map { $0.id }, ["o1", "o3", "o4"])

        let porEvento = AdminOrdenesLogica.filtrar(
            todas, consulta: AdminOrdenesConsulta(evento: AdminEventoFiltro(id: "ev2", titulo: "Otro")), ahora: ahora)
        XCTAssertEqual(porEvento.map { $0.id }, ["o4"])

        // Ayer a las 14:00 en México (20:00Z) ya no es «hoy».
        let deHoy = AdminOrdenesLogica.filtrar(todas, consulta: AdminOrdenesConsulta(rango: .hoy), ahora: ahora)
        XCTAssertEqual(deHoy.map { $0.id }, ["o1", "o2", "o4"])

        let combinado = AdminOrdenesLogica.filtrar(
            todas, consulta: AdminOrdenesConsulta(canal: "WEB", rango: .hoy), ahora: ahora)
        XCTAssertEqual(combinado.map { $0.id }, ["o1", "o4"])
    }

    func testRutasYCuerpoDelReembolsoYDelReenvio() {
        XCTAssertEqual(AdminConsultas.rutaReembolso(id: "abc"), "admin/orders/abc/refund")
        XCTAssertEqual(AdminConsultas.rutaReenviar(id: "abc"), "admin/orders/abc/resend-email")
        let cuerpo = AdminConsultas.cuerpoReembolso()
        XCTAssertEqual(cuerpo["reason"] as? String, "CUSTOMER_REQUEST")
        XCTAssertEqual(cuerpo["notes"] as? String, "Solicitado desde la app del equipo")
    }
}

// MARK: Permisos por rol

final class AdminPromotorRonda2PermisosTests: XCTestCase {

    func testSoloAdminSuperAdminYFinanzasPidenReembolso() {
        for rol in ["ADMIN", "SUPER_ADMIN", "FINANCE"] {
            XCTAssertTrue(AdminPermisos.puedeReembolsar(rol: rol, estado: "COMPLETED"), rol)
        }
        for rol in ["PROMOTER", "VENUE_MANAGER", "TAQUILLA_SUPERVISOR", "MARKETING", "AUDITOR", "BUYER"] {
            XCTAssertFalse(AdminPermisos.puedeReembolsar(rol: rol, estado: "COMPLETED"), rol)
        }
        XCTAssertFalse(AdminPermisos.puedeReembolsar(rol: nil, estado: "COMPLETED"))
    }

    func testElReembolsoSoloSePideSobreUnaOrdenPagada() {
        XCTAssertTrue(AdminPermisos.puedeReembolsar(rol: "admin", estado: "completed"))
        XCTAssertTrue(AdminPermisos.puedeReembolsar(rol: "ADMIN", estado: "PARTIALLY_REFUNDED"))
        for estado in ["PENDING", "FAILED", "CANCELLED", "REFUNDED", ""] {
            XCTAssertFalse(AdminPermisos.puedeReembolsar(rol: "ADMIN", estado: estado), estado)
        }
        XCTAssertFalse(AdminPermisos.puedeReembolsar(rol: "ADMIN", estado: nil))
    }

    func testReenviarPideRolOrdenCompletadaYCorreo() {
        XCTAssertTrue(AdminPermisos.puedeReenviar(rol: "PROMOTER", estado: "COMPLETED", correo: "a@b.mx"))
        XCTAssertTrue(AdminPermisos.puedeReenviar(rol: "VENUE_MANAGER", estado: "COMPLETED", correo: "a@b.mx"))
        XCTAssertFalse(AdminPermisos.puedeReenviar(rol: "FINANCE", estado: "COMPLETED", correo: "a@b.mx"))
        XCTAssertFalse(AdminPermisos.puedeReenviar(rol: "ADMIN", estado: "PENDING", correo: "a@b.mx"))
        XCTAssertFalse(AdminPermisos.puedeReenviar(rol: "ADMIN", estado: "COMPLETED", correo: nil))
        XCTAssertFalse(AdminPermisos.puedeReenviar(rol: "ADMIN", estado: "COMPLETED", correo: "   "))
    }
}

// MARK: Semáforo

final class AdminPromotorRonda2SemaforoTests: XCTestCase {

    func testPuntosDeAtrasoSeRestanYaRedondeados() {
        XCTAssertEqual(AdminSemaforo.puntosDeAtraso(real: 0.42, esperado: 0.55), 13)
        XCTAssertEqual(AdminSemaforo.puntosDeAtraso(real: 0.54, esperado: 0.55), 1)
        // Adelantado o al corriente: nunca negativo.
        XCTAssertEqual(AdminSemaforo.puntosDeAtraso(real: 0.70, esperado: 0.55), 0)
    }

    func testCadaNivelDiceConPalabrasQuePasa() {
        XCTAssertEqual(
            AdminSemaforo.explicacion(riesgo: .alCorriente, real: 0.6, esperado: 0.55, terminado: false),
            "Va al ritmo que pide la fecha.")
        XCTAssertEqual(
            AdminSemaforo.explicacion(riesgo: .vigilar, real: 0.42, esperado: 0.55, terminado: false),
            "Va 13 puntos abajo del ritmo esperado por la fecha. Conviene vigilarlo.")
        XCTAssertEqual(
            AdminSemaforo.explicacion(riesgo: .enRiesgo, real: 0.30, esperado: 0.55, terminado: false),
            "Va 25 puntos abajo del ritmo esperado por la fecha.")
        XCTAssertEqual(
            AdminSemaforo.explicacion(riesgo: .critico, real: 0.54, esperado: 0.55, terminado: false),
            "Va 1 punto abajo del ritmo esperado por la fecha.")
    }

    func testUnEventoTerminadoNoSeExplica() {
        XCTAssertNil(AdminSemaforo.explicacion(riesgo: .critico, real: 0.1, esperado: 0.9, terminado: true))
        XCTAssertNil(AdminSemaforo.explicacion(riesgo: .vigilar, real: 0.55, esperado: 0.55, terminado: false))
    }

    func testLaLeyendaExplicaLaRayaDeLaBarra() {
        XCTAssertTrue(AdminSemaforo.leyenda.contains("raya"))
    }

    func testElRitmoDeUnEventoTraeSuExplicacion() {
        let atrasado = AdminRitmoEvento(
            id: "e", titulo: "Evento", estado: "SCHEDULED", inicia: nil, diasParaEvento: 5, capacidad: 1000,
            vendidos: 420, disponibles: 580, ocupacion: 42, ingresos: 0, ritmoReal: 0.42, ritmoEsperado: 0.55,
            diferencia: -0.13, riesgo: .vigilar)
        XCTAssertEqual(atrasado.puntosDeAtraso, 13)
        XCTAssertEqual(
            atrasado.explicacionDelSemaforo,
            "Va 13 puntos abajo del ritmo esperado por la fecha. Conviene vigilarlo.")
        let sinAforo = AdminRitmoEvento(
            id: "e", titulo: "Evento", estado: "SCHEDULED", inicia: nil, diasParaEvento: 5, capacidad: 0,
            vendidos: 0, disponibles: 0, ocupacion: 0, ingresos: 0, ritmoReal: 0, ritmoEsperado: 0.5,
            diferencia: -0.5, riesgo: .critico)
        XCTAssertNil(sinAforo.explicacionDelSemaforo)
    }
}

// MARK: Mejores y peores zonas

final class AdminPromotorRonda2ZonasTests: XCTestCase {

    private func zonas() -> [PromotorZona] {
        [
            zonaRonda2("Platino 108", capacidad: 100, vendidos: 90, ingreso: 9000),
            zonaRonda2("Platino 109", capacidad: 100, vendidos: 40, ingreso: 4000),
            zonaRonda2("Oro A12", capacidad: 200, vendidos: 150, ingreso: 12000),
            zonaRonda2("Cielo 302", capacidad: 400, vendidos: 40, ingreso: 2000),
            zonaRonda2("Cielo 313", capacidad: 400, vendidos: 80, ingreso: 4000),
            zonaRonda2("Piso", capacidad: 500, vendidos: 500, ingreso: 30000),
            zonaRonda2("Palco", capacidad: 50, vendidos: 5, ingreso: 1500),
            zonaRonda2("Cortesía", capacidad: 0, vendidos: 0),
        ]
    }

    func testSoloHayResumenConMasDeSeisZonasConAforo() {
        // Siete con aforo (la de aforo cero no cuenta).
        XCTAssertTrue(AdminZonas.hayResumen(zonas()))
        XCTAssertFalse(AdminZonas.hayResumen(Array(zonas().prefix(6))))
    }

    func testMejoresYPeoresPorPorcentajeVendido() {
        let mejores = AdminZonas.mejores(zonas()).map { $0.nombre }
        XCTAssertEqual(mejores, ["Piso", "Platino 108", "Oro A12"])
        let peores = AdminZonas.peores(zonas()).map { $0.nombre }
        // Palco y Cielo 302 van en 10 %; Palco vendió 5 boletos y Cielo 302 vendió 40, así que Palco es la peor.
        XCTAssertEqual(peores, ["Palco", "Cielo 302", "Cielo 313"])
    }

    func testLaZonaSinAforoNoEntraEnElResumen() {
        let nombres = AdminZonas.ordenadasPorAvance(zonas()).map { $0.nombre }
        XCTAssertFalse(nombres.contains("Cortesía"))
        XCTAssertEqual(nombres.count, 7)
    }

    func testElNombreDeLaZonaSeAgrupaSinSuSeccion() {
        XCTAssertEqual(AdminZonas.grupo(de: "Platino 108"), "Platino")
        XCTAssertEqual(AdminZonas.grupo(de: "Oro A12"), "Oro")
        XCTAssertEqual(AdminZonas.grupo(de: "Zona 2"), "Zona")
        XCTAssertEqual(AdminZonas.grupo(de: "Palco"), "Palco")
        XCTAssertEqual(AdminZonas.grupo(de: "108"), "108")
    }

    func testLosGruposSeOrdenanPorDineroYSumanSusZonas() {
        let grupos = AdminZonas.agrupar(zonas())
        XCTAssertEqual(grupos.first?.nombre, "Piso")
        let platino = grupos.first { $0.nombre == "Platino" }
        XCTAssertEqual(platino?.zonas.count, 2)
        XCTAssertEqual(platino?.vendidos, 130)
        XCTAssertEqual(platino?.capacidad, 200)
        // La zona que más dejó va primero dentro de su grupo.
        XCTAssertEqual(platino?.zonas.first?.nombre, "Platino 108")
    }

    func testElIngresoDeUnaZonaNuncaDiceSinOrdenes() {
        // Con órdenes: «–» si la zona no vendió y pesos si vendió. Sin órdenes: no se pone cifra en la fila.
        XCTAssertEqual(AdminZonas.textoIngreso(vendidos: 0, ingreso: 0, mostrarIngreso: true), "–")
        XCTAssertEqual(AdminZonas.textoIngreso(vendidos: 5, ingreso: 1500, mostrarIngreso: true), "$1,500")
        XCTAssertNil(AdminZonas.textoIngreso(vendidos: 5, ingreso: 0, mostrarIngreso: false))
        XCTAssertNil(AdminZonas.textoIngreso(vendidos: 0, ingreso: 0, mostrarIngreso: false))
    }

    func testLaNotaDelDineroNoAdivinaElMotivo() {
        let sinOrden = AdminNotaDinero.texto(vendidos: 5, ordenes: 0, valorVendido: 0, ingresoBoletos: 0)
        XCTAssertEqual(
            sinOrden,
            "Los 5 boletos vendidos no tienen una orden ligada, así que aquí no hay cobro que mostrar.")
        // No afirma que sean cortesías ni importados: no lo sabe.
        XCTAssertFalse(sinOrden?.contains("cortesías") ?? true)
        let uno = AdminNotaDinero.texto(vendidos: 1, ordenes: 0, valorVendido: 0, ingresoBoletos: 0)
        XCTAssertEqual(uno, "El boleto vendido no tiene una orden ligada, así que aquí no hay cobro que mostrar.")
        let conDiferencia = AdminNotaDinero.texto(vendidos: 5, ordenes: 3, valorVendido: 1000, ingresoBoletos: 400)
        XCTAssertEqual(conDiferencia, "A precio de lista lo vendido vale $1,000; por órdenes se cobró $400.")
        XCTAssertNil(AdminNotaDinero.texto(vendidos: 5, ordenes: 3, valorVendido: 1000, ingresoBoletos: 1000))
        XCTAssertNil(AdminNotaDinero.texto(vendidos: 0, ordenes: 0, valorVendido: 0, ingresoBoletos: 0))
    }
}

// MARK: Selector «1 de N» y pestañas del promotor

final class AdminPromotorRonda2SelectorTests: XCTestCase {

    private let ahora = instanteRonda2("2026-12-13T18:00:00Z")

    private func lista() -> [PromotorEvento] {
        [
            PromotorEvento(id: "viejo", titulo: "Ya pasó", estado: "COMPLETED", empieza: "2026-11-01T02:00:00.000Z"),
            PromotorEvento(id: "lejano", titulo: "Lejano", estado: "SCHEDULED", empieza: "2026-12-20T02:00:00.000Z"),
            PromotorEvento(id: "cercano", titulo: "Cercano", estado: "SCHEDULED", empieza: "2026-12-14T02:00:00.000Z"),
        ]
    }

    func testLosEventosSeOrdenanComoEnLaHojaDeCambiar() {
        XCTAssertEqual(
            PromotorSelectorTexto.ordenados(lista(), ahora: ahora).map { $0.id },
            ["cercano", "lejano", "viejo"])
    }

    func testDiceElLugarDelEventoEnLaLista() {
        XCTAssertEqual(PromotorSelectorTexto.texto(actualId: "cercano", lista: lista(), ahora: ahora), "1 de 3 eventos")
        XCTAssertEqual(PromotorSelectorTexto.texto(actualId: "lejano", lista: lista(), ahora: ahora), "2 de 3 eventos")
        XCTAssertEqual(PromotorSelectorTexto.texto(actualId: "viejo", lista: lista(), ahora: ahora), "3 de 3 eventos")
        XCTAssertEqual(PromotorSelectorTexto.posicion(actualId: "viejo", lista: lista(), ahora: ahora), 3)
    }

    func testConUnSoloEventoNoHayNadaQueContar() {
        let solo = [PromotorEvento(id: "uno", titulo: "Uno", estado: "SCHEDULED", empieza: "2026-12-20T02:00:00.000Z")]
        XCTAssertNil(PromotorSelectorTexto.texto(actualId: "uno", lista: solo, ahora: ahora))
        XCTAssertNil(PromotorSelectorTexto.texto(actualId: "uno", lista: [], ahora: ahora))
        XCTAssertNil(PromotorSelectorTexto.texto(actualId: "no-esta", lista: lista(), ahora: ahora))
    }

    func testSinEventosLaBarraQuedaConVentasYPerfil() {
        XCTAssertEqual(PromotorPestanas.destinos(hayEventos: true), [.ventas, .entradas, .perfil])
        XCTAssertEqual(PromotorPestanas.destinos(hayEventos: false), [.ventas, .perfil])
        XCTAssertFalse(PromotorPestanas.hayEventos(lista: [], sinPermiso: false))
        XCTAssertFalse(PromotorPestanas.hayEventos(lista: lista(), sinPermiso: true))
        XCTAssertTrue(PromotorPestanas.hayEventos(lista: lista(), sinPermiso: false))
        // Mientras la lista no llega no se esconde nada.
        XCTAssertTrue(PromotorPestanas.hayEventos(lista: nil, sinPermiso: false))
        XCTAssertEqual(PromotorPestanas.valido(.entradas, hayEventos: false), .ventas)
        XCTAssertEqual(PromotorPestanas.valido(.perfil, hayEventos: false), .perfil)
        XCTAssertEqual(PromotorPestanas.valido(.entradas, hayEventos: true), .entradas)
    }
}

// MARK: Zonas, ritmo y compartir del promotor

final class AdminPromotorRonda2VentasTests: XCTestCase {

    private let ahora = instanteRonda2("2026-12-13T18:00:00Z")

    func testLasZonasVanDeLaQueMasDejoALaQueMenos() {
        let orden = PromotorZonasOrden.porIngreso([
            zonaRonda2("B", capacidad: 10, vendidos: 1, ingreso: 100),
            zonaRonda2("A", capacidad: 10, vendidos: 2, ingreso: 100),
            zonaRonda2("C", capacidad: 10, vendidos: 9, ingreso: 900),
        ])
        // Empatan B y A en dinero: gana la que vendió más boletos.
        XCTAssertEqual(orden.map { $0.nombre }, ["C", "A", "B"])
    }

    func testConMasDeCincoZonasSeVenLasPrimerasYUnBotonParaVerTodas() {
        let siete = (1...7).map { (n: Int) -> PromotorZona in
            zonaRonda2("Zona \(n)", capacidad: 10, vendidos: n, ingreso: Double(n) * 100)
        }
        XCTAssertEqual(PromotorZonasOrden.visibles(siete, verTodas: false).count, 5)
        XCTAssertEqual(PromotorZonasOrden.visibles(siete, verTodas: false).first?.nombre, "Zona 7")
        XCTAssertEqual(PromotorZonasOrden.visibles(siete, verTodas: true).count, 7)
        XCTAssertEqual(PromotorZonasOrden.textoDelBoton(total: 7, verTodas: false), "Ver las 7 zonas")
        XCTAssertEqual(PromotorZonasOrden.textoDelBoton(total: 7, verTodas: true), "Ver menos")
        XCTAssertNil(PromotorZonasOrden.textoDelBoton(total: 5, verTodas: false))
        XCTAssertEqual(PromotorZonasOrden.visibles(Array(siete.prefix(5)), verTodas: false).count, 5)
    }

    func testElRitmoSaleDeLosDiasDeMexico() {
        let dias = [
            PromotorDia(dia: "2026-12-13", ordenes: 3, boletos: 10, ingreso: 1000),
            PromotorDia(dia: "2026-12-12", ordenes: 2, boletos: 4, ingreso: 400),
            PromotorDia(dia: "2026-12-10", ordenes: 1, boletos: 3, ingreso: 300),
            PromotorDia(dia: "2026-12-01", ordenes: 9, boletos: 100, ingreso: 9000),
        ]
        let ritmo = PromotorRitmoLogica.ritmo(dias: dias, ahora: ahora)
        XCTAssertEqual(ritmo.hoy, 10)
        XCTAssertEqual(ritmo.ayer, 4)
        // Los 7 días anteriores a hoy: 4 + 3 = 7 boletos entre 7 días. El día 1 queda fuera de la ventana.
        XCTAssertEqual(ritmo.promedio7, 1.0, accuracy: 0.0001)
        XCTAssertTrue(ritmo.hayVentas)
        XCTAssertFalse(PromotorRitmoLogica.ritmo(dias: [], ahora: ahora).hayVentas)
    }

    func testLaFraseDiceEnCuantosDiasSeVendeLoQueFalta() {
        let falta = PromotorRitmoLogica.frase(
            faltan: 10, promedio: 1.0, empieza: "2026-12-20T18:00:00.000Z", ahora: ahora)
        XCTAssertEqual(falta, "Si sigue este ritmo, para el evento (en 7 días) quedarán sin vender unos 3 boletos.")
        let hoy = PromotorRitmoLogica.frase(faltan: 48, promedio: 1.7, empieza: "2026-12-13T23:00:00.000Z", ahora: ahora)
        XCTAssertEqual(hoy, "El evento es hoy y todavía faltan 48 boletos por vender.")
        let unDia = PromotorRitmoLogica.frase(faltan: 1, promedio: 2, empieza: "2026-12-14T18:00:00.000Z", ahora: ahora)
        XCTAssertEqual(unDia, "Si sigue este ritmo, lo que falta se vende en 1 día (el evento es mañana).")
        let sinFecha = PromotorRitmoLogica.frase(faltan: 10, promedio: 1.0, empieza: nil, ahora: ahora)
        XCTAssertEqual(sinFecha, "Si sigue este ritmo, lo que falta se vende en 10 días.")
    }

    func testSinRitmoOSinNadaQueVenderNoHayFrase() {
        XCTAssertNil(PromotorRitmoLogica.frase(faltan: 0, promedio: 3, empieza: nil, ahora: ahora))
        XCTAssertNil(PromotorRitmoLogica.frase(faltan: 10, promedio: 0, empieza: nil, ahora: ahora))
        // El evento ya pasó: no se calcula nada.
        XCTAssertNil(
            PromotorRitmoLogica.frase(faltan: 10, promedio: 1, empieza: "2026-12-10T18:00:00.000Z", ahora: ahora))
        XCTAssertNil(PromotorRitmoLogica.diasParaVender(faltan: 10, promedio: -1))
        XCTAssertEqual(PromotorRitmoLogica.diasParaVender(faltan: 10, promedio: 3), 4)
    }

    func testElPromedioSeEscribeSinDecimalesDeMas() {
        XCTAssertEqual(PromotorRitmoLogica.textoPromedio(1.0), "1")
        XCTAssertEqual(PromotorRitmoLogica.textoPromedio(3.25), "3.3")
        XCTAssertEqual(PromotorRitmoLogica.textoPromedio(12.4), "12")
        XCTAssertEqual(PromotorRitmoLogica.textoPromedio(0), "0")
    }

    func testLaNotaDelDineroDelPromotorUsaLaMismaRegla() {
        let sinOrden = PromotorTotales(capacidad: 100, vendidos: 5, ordenes: 0)
        XCTAssertNotNil(PromotorNotaDinero.texto(totales: sinOrden))
        let cuadra = PromotorTotales(capacidad: 100, vendidos: 5, ordenes: 3, ingresoBoletos: 1000, valorVendido: 1000)
        XCTAssertNil(PromotorNotaDinero.texto(totales: cuadra))
    }

    func testLosArchivosDeVentasLlevanElSlugYElDia() {
        let nombre = PromotorArchivos.nombreVentas(slug: "concierto-de-prueba", titulo: nil, ahora: ahora)
        XCTAssertEqual(nombre, "ventas-concierto-de-prueba-2026-12-13.csv")
    }
}

// MARK: Perfil y correo de soporte

final class AdminPromotorRonda2PerfilTests: XCTestCase {

    func testPerfilDelPromotorSumaSusEventos() {
        let lista = [
            PromotorEvento(id: "a", titulo: "A", capacidad: 100, vendidos: 30),
            PromotorEvento(id: "b", titulo: "B", capacidad: 100, vendidos: 20),
        ]
        let cifras = PromotorCifrasPerfil.cifras(lista)
        XCTAssertEqual(cifras.map { $0.etiqueta }, ["Eventos", "Boletos vendidos", "Del aforo vendido"])
        XCTAssertEqual(cifras.map { $0.valor }, ["2", "50", "25 %"])
    }

    func testPerfilDelPromotorSinListaNiEventos() {
        XCTAssertEqual(PromotorCifrasPerfil.cifras(nil).map { $0.valor }, ["–", "–", "–"])
        XCTAssertEqual(PromotorCifrasPerfil.cifras([]).map { $0.valor }, ["0", "0", "0 %"])
    }

    func testPerfilDelAdminTrae3Cifras() {
        let cifras = AdminCifrasPerfil.cifras(ventasHoy: 1500, ordenesHoy: 12, eventosProximos: 3)
        XCTAssertEqual(cifras.map { $0.etiqueta }, ["Vendido hoy", "Órdenes hoy", "Eventos próximos"])
        XCTAssertEqual(cifras.map { $0.valor }, ["$1,500", "12", "3"])
        XCTAssertEqual(
            AdminCifrasPerfil.cifras(ventasHoy: nil, ordenesHoy: nil, eventosProximos: nil).map { $0.valor },
            ["–", "–", "–"])
    }

    func testPerfilSinEventosNoLlevaSuCifra() {
        let cifras = AdminCifrasPerfil.cifras(ventasHoy: 1500, ordenesHoy: 12, eventosProximos: 3, veEventos: false)
        XCTAssertEqual(cifras.map { $0.etiqueta }, ["Vendido hoy", "Órdenes hoy"])
    }

    func testCuentaLosEventosQueTodaviaNoTerminan() {
        let ahora = instanteRonda2("2026-12-13T18:00:00Z")
        func evento(_ id: String, _ estado: String, _ inicia: String) -> AdminEvento {
            AdminEvento(
                id: id, titulo: id, estado: estado, inicia: inicia, termina: nil, recinto: nil, ciudad: nil,
                aforo: nil, ordenesRegistradas: nil)
        }
        let lista = [
            evento("futuro", "SCHEDULED", "2026-12-20T02:00:00.000Z"),
            evento("hoy", "LIVE", "2026-12-13T02:00:00.000Z"),
            evento("terminado", "COMPLETED", "2026-11-01T02:00:00.000Z"),
            evento("cancelado", "CANCELLED", "2026-12-20T02:00:00.000Z"),
        ]
        XCTAssertEqual(AdminCifrasPerfil.proximos(lista, ahora: ahora), 2)
    }

    func testElCorreoSinEventosLlevaLaCuentaDeQuienEscribe() {
        XCTAssertEqual(PromotorSoporteTexto.asunto, "Acceso de promotor a mis eventos")
        XCTAssertEqual(
            PromotorSoporteTexto.cuerpo(cuenta: "Luis Pérez · luis@correo.mx"),
            "Hola, entré a la app de promotor y todavía no veo ningún evento.\n"
                + "Mi cuenta: Luis Pérez · luis@correo.mx\n"
                + "¿Me pueden dar acceso?")
        XCTAssertEqual(PromotorSoporteTexto.cuenta(nombre: "Luis Pérez", correo: "luis@correo.mx"), "Luis Pérez · luis@correo.mx")
        XCTAssertEqual(PromotorSoporteTexto.cuenta(nombre: nil, correo: "luis@correo.mx"), "luis@correo.mx")
        XCTAssertEqual(PromotorSoporteTexto.cuenta(nombre: " ", correo: nil), "")
        XCTAssertTrue(PromotorSoporteTexto.cuerpo(cuenta: nil).contains("(sin dato)"))
    }
}

// MARK: Colores, gráfica y otros cuidados

final class AdminPromotorRonda2VistaTests: XCTestCase {

    func testLaGraficaDeHoyAcabaEnLasVeinticuatroHoras() {
        let tres = (0..<3).map { (h: Int) -> AdminPuntoGrafica in
            AdminPuntoGrafica(id: h, etiqueta: "\(h)", valor: Double(h), esUltimo: h == 2)
        }
        let completa = AdminSerieLogica.veinticuatroHoras(tres)
        XCTAssertEqual(completa.count, 24)
        XCTAssertEqual(completa[2].valor, 2, accuracy: 0.0001)
        XCTAssertEqual(completa[23].valor, 0, accuracy: 0.0001)
        XCTAssertTrue(AdminSerieLogica.veinticuatroHoras([]).isEmpty)
    }

    func testElPeriodoSinReferenciaDiceQueFalta() {
        XCTAssertEqual(AdminPeriodo.hoy.sinReferencia, "Sin dato de ayer a esta hora")
        XCTAssertEqual(AdminPeriodo.sieteDias.sinReferencia, "Sin periodo anterior con qué comparar")
    }

    func testElDineroInternoSoloSeDecodificaParaElAdmin() throws {
        let json = """
        {"event":{"id":"e1","title":"Concierto","slug":"concierto","status":"SCHEDULED","startsAt":"2026-12-20T02:00:00.000Z"},
         "totals":{"capacity":100,"sold":10,"held":0,"available":90,"orders":4,"ticketRevenue":900,"soldValue":1000,
                   "checkedIn":0,"checkedInLastHour":0},
         "zones":[],"daily":[],
         "internal":{"collected":1100,"serviceFees":150,"commission":50,"tax":20,"discounts":100,"ticketRevenue":900,
                     "ourMargin":200,"promoterNet":850}}
        """
        let admin = try decodificarRonda2(AdminResumenEvento.self, json)
        XCTAssertEqual(admin.base.totales.vendidos, 10)
        XCTAssertEqual(admin.interno?.cobrado ?? 0, 1100, accuracy: 0.001)
        XCTAssertEqual(admin.interno?.margenNuestro ?? 0, 200, accuracy: 0.001)
        XCTAssertEqual(admin.interno?.sinCobros, false)
        // El promotor decodifica lo mismo y no tiene dónde guardar `internal`.
        let promotor = try decodificarRonda2(PromotorResumen.self, json)
        XCTAssertEqual(promotor.totales.vendidos, 10)
    }

    func testSinCobrosSeResumeEnUnaSolaLinea() throws {
        let json = """
        {"event":{"id":"e1","title":"Concierto"},
         "totals":{"capacity":100,"sold":0,"held":0,"available":100,"orders":0,"ticketRevenue":0,"soldValue":0},
         "zones":[],"daily":[],"internal":{"collected":0,"serviceFees":0,"commission":0,"ourMargin":0,"promoterNet":0}}
        """
        let admin = try decodificarRonda2(AdminResumenEvento.self, json)
        XCTAssertEqual(admin.interno?.sinCobros, true)
        let sinInterno = try decodificarRonda2(
            AdminResumenEvento.self,
            #"{"event":{"id":"e1"},"totals":{"capacity":1,"sold":0},"zones":[],"daily":[]}"#)
        XCTAssertNil(sinInterno.interno)
    }
}
