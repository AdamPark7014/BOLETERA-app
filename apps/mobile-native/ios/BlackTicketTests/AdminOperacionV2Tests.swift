import XCTest
@testable import BlackTicket

// Admin y promotor v2 (iOS): «Hoy» con ventas por hora, alertas, operación del evento (venta en vivo, meta, lista de
// espera, avísame), cancelar orden, correos de relleno, exportar, cupones, equipo y estado de cuenta. Todo son funciones
// puras y lecturas de JSON: ninguna prueba toca la red ni la pantalla.

private func leer<T: Decodable>(_ tipo: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(tipo, from: Data(json.utf8))
}

// MARK: Hoy · metrics/today

final class AdminHoyV2Tests: XCTestCase {

    private let jsonHoy = """
    {"at":"2026-12-20T20:00:00.000Z","timezone":"America/Mexico_City","currentHour":14,
     "today":{"amount":"1450.50","tickets":6,"orders":5,"avgOrder":290.1,
              "byHour":{"amount":[0,0,100,"350.5",0],"tickets":[0,0,1,2,0]}},
     "yesterday":{"amountSoFar":1000,"ticketsSoFar":4,"amountFullDay":3000,"byHour":{"amount":[],"tickets":[]}},
     "vsYesterdayPct":45.05,
     "pending":{"refundRequests":2,"paidNotIssued":1,"disputes":0,"stuckPayments":0,"total":3}}
    """

    func testLeeLoDeHoyAunqueLosNumerosLleguenComoTexto() throws {
        let d = try leer(AdminHoyDatos.self, jsonHoy)
        XCTAssertEqual(d.horaActual, 14)
        XCTAssertEqual(d.hoy.monto, 1450.5, accuracy: 0.001)
        XCTAssertEqual(d.hoy.boletos, 6)
        XCTAssertEqual(d.hoy.ordenes, 5)
        XCTAssertEqual(d.hoy.porHora.monto, [0, 0, 100, 350.5, 0])
        XCTAssertEqual(d.hoy.porHora.boletos, [0, 0, 1, 2, 0])
        XCTAssertEqual(d.ayer.montoHastaAhora, 1000, accuracy: 0.001)
        XCTAssertEqual(d.variacionPct ?? 0, 45.05, accuracy: 0.001)
        XCTAssertEqual(d.pendientes.reembolsos, 2)
        XCTAssertEqual(d.pendientes.total, 3)
    }

    func testSinLoDeHoyLaLecturaFalla() {
        XCTAssertThrowsError(try leer(AdminHoyDatos.self, "{\"currentHour\":3}"))
    }

    func testLaHoraActualNuncaSaleDelDia() throws {
        let d = try leer(AdminHoyDatos.self, "{\"currentHour\":99,\"today\":{}}")
        XCTAssertEqual(d.horaActual, 23)
        let n = try leer(AdminHoyDatos.self, "{\"currentHour\":-4,\"today\":{}}")
        XCTAssertEqual(n.horaActual, 0)
    }

    func testLaSumaCorridaLlegaHastaLaHoraPedida() {
        XCTAssertEqual(AdminHoyCalculo.acumulado([10, 20, 0, 5], hasta: 2), [10, 30, 30])
        XCTAssertEqual(AdminHoyCalculo.acumulado([10, 20, 0, 5]), [10, 30, 30, 35])
        XCTAssertEqual(AdminHoyCalculo.acumulado([], hasta: 3), [])
        // Una hora de más no se sale de la serie.
        XCTAssertEqual(AdminHoyCalculo.acumulado([1, 2], hasta: 9), [1, 3])
    }

    func testLaLineaDeHoyCortaEnLaHoraActualYLaDeAyerVaCompleta() throws {
        let d = try leer(AdminHoyDatos.self, jsonHoy)
        let hoy = AdminHoyCalculo.puntosHoy(d)
        XCTAssertEqual(hoy.count, 5)
        XCTAssertEqual(hoy.last?.valor ?? 0, 450.5, accuracy: 0.001)
        XCTAssertEqual(AdminHoyCalculo.valor(en: 3, de: hoy) ?? 0, 450.5, accuracy: 0.001)
        XCTAssertNil(AdminHoyCalculo.valor(en: 10, de: hoy))
    }

    func testLasHorasSeDicenALaMexicana() {
        XCTAssertEqual(AdminHoyCalculo.horaTexto(0), "12 a. m.")
        XCTAssertEqual(AdminHoyCalculo.horaTexto(9), "9 a. m.")
        XCTAssertEqual(AdminHoyCalculo.horaTexto(12), "12 p. m.")
        XCTAssertEqual(AdminHoyCalculo.horaTexto(20), "8 p. m.")
    }

    func testElDineroDeUnAgregadoNoLlevaCentavos() {
        XCTAssertEqual(AdminHoyCalculo.pesos(12400), "$12,400")
        XCTAssertEqual(AdminHoyCalculo.pesos(1450.5), "$1,451")
        XCTAssertEqual(AdminHoyCalculo.pesos(Double.nan), "$0")
    }

    func testConPocasOrdenesLaDiferenciaSeDiceEnPesosYNoEnPorcentaje() {
        let d = AdminHoyCalculo.delta(hoy: 1450, ayerHastaAhora: 1000, ordenesHoy: 5)
        XCTAssertEqual(d?.texto, "+$450")
        XCTAssertEqual(d?.sentido, .sube)
        XCTAssertEqual(d?.absoluta, true)
        let baja = AdminHoyCalculo.delta(hoy: 600, ayerHastaAhora: 1000, ordenesHoy: 9)
        XCTAssertEqual(baja?.texto, "−$400")
        XCTAssertEqual(baja?.sentido, .baja)
    }

    func testConDiezOrdenesOMasLaDiferenciaEsUnPorcentaje() {
        let sube = AdminHoyCalculo.delta(hoy: 1200, ayerHastaAhora: 1000, ordenesHoy: 10)
        XCTAssertEqual(sube?.texto, "+20 %")
        XCTAssertEqual(sube?.absoluta, false)
        let baja = AdminHoyCalculo.delta(hoy: 800, ayerHastaAhora: 1000, ordenesHoy: 40)
        XCTAssertEqual(baja?.texto, "−20 %")
        XCTAssertEqual(baja?.sentido, .baja)
    }

    func testSiAyerNoVendioNoHayConQueCompararYSiEsIgualSeDice() {
        XCTAssertNil(AdminHoyCalculo.delta(hoy: 500, ayerHastaAhora: 0, ordenesHoy: 3))
        let igual = AdminHoyCalculo.delta(hoy: 1000, ayerHastaAhora: 1000, ordenesHoy: 20)
        XCTAssertEqual(igual?.sentido, .igual)
        XCTAssertEqual(igual?.texto, "Igual que ayer")
    }

    func testPorAtenderSoloTraeLoQueTieneAlgoYCadaFilaLlevaASuLista() {
        let filas = AdminHoyCalculo.porAtender(
            AdminPendientes(reembolsos: 2, pagadasSinEmitir: 0, disputas: 1, pagosAtorados: 3, total: 6))
        XCTAssertEqual(filas.map { $0.clave }, [.reembolsos, .atorados, .disputas])
        XCTAssertEqual(filas.first?.destino?.filtro, .porReembolsar)
        XCTAssertEqual(filas[1].destino?.filtro, .pendientes)
        // Los contracargos se responden en el portal de pagos: no hay lista en la app.
        XCTAssertNil(filas[2].destino)
        XCTAssertEqual(filas.map { $0.cantidad }, [2, 3, 1])
    }

    func testSinPendientesNoHayFilas() {
        XCTAssertTrue(AdminHoyCalculo.porAtender(AdminPendientes.ninguno).isEmpty)
    }

    func testLosPendientesSumanSiElServidorNoMandaElTotal() throws {
        let p = try leer(AdminPendientes.self, "{\"refundRequests\":2,\"paidNotIssued\":1}")
        XCTAssertEqual(p.total, 3)
    }
}

// MARK: Alertas · metrics/alerts

final class AdminAlertasTests: XCTestCase {

    private let json = """
    {"alerts":[
      {"id":"a2","domain":"events","severity":"warning","title":"Ventas lentas","explanation":"Va lento","suggestedAction":"Lanza un cupón","entityType":"event","entityId":"ev1","entityLabel":"Rock Fest"},
      {"id":"a1","domain":"inventory","severity":"critical","title":"Zona agotándose","entityType":"offer","entityId":"o1"},
      {"id":"a3","severity":"info","title":"Aviso"},
      {"severity":"critical"}
    ],"countsBySeverity":{"critical":1}}
    """

    func testLasAlertasSalenPrimeroLasCriticasYSeSaltaLaQueNoTieneTitulo() throws {
        let a = try leer(AdminAlertas.self, json)
        XCTAssertEqual(a.alertas.map { $0.id }, ["a1", "a2", "a3"])
        XCTAssertEqual(a.criticas, 1)
        XCTAssertEqual(a.advertencias, 1)
    }

    func testUnaAlertaDeEventoLlevaALasOrdenesDeEseEvento() throws {
        let a = try leer(AdminAlertas.self, json)
        let consulta = AdminHoyCalculo.destino(de: a.alertas[1])
        XCTAssertEqual(consulta?.evento?.id, "ev1")
        XCTAssertEqual(consulta?.evento?.titulo, "Rock Fest")
        // Una de zona o de inventario no tiene lista de órdenes propia.
        XCTAssertNil(AdminHoyCalculo.destino(de: a.alertas[0]))
    }

    func testLaPeorSeveridadEsLaQueTineLaCampana() throws {
        let a = try leer(AdminAlertas.self, json)
        XCTAssertEqual(AdminHoyCalculo.peorSeveridad(a.alertas), .critica)
        XCTAssertNil(AdminHoyCalculo.peorSeveridad([]))
    }
}

// MARK: Venta en vivo · onsale-ops

final class AdminVentaEnVivoTests: XCTestCase {

    private let json = """
    {"eventId":"e1","saleClosed":false,
     "waitingRoom":{"enabled":true,"paused":true,"opensAt":null,"batchSize":200,"batchIntervalSeconds":10,"queueSize":12,"admittedEstimate":40},
     "activeHolds":7,
     "last30Min":{"orders":3,"tickets":5,"revenue":1500,"paidOrders":2,"failedOrders":1,"paymentSuccessRate":0.6667},
     "errorsPerMinute":[{"minute":"2026-12-20T14:00","count4xx":1,"count5xx":2},{"minute":"x","count4xx":0,"count5xx":1}]}
    """

    func testLeeElTableroDeLaVentaEnVivo() throws {
        let v = try leer(AdminVentaEnVivo.self, json)
        XCTAssertEqual(v.eventoId, "e1")
        XCTAssertTrue(v.sala.activa)
        XCTAssertTrue(v.sala.pausada)
        XCTAssertEqual(v.sala.enFila, 12)
        XCTAssertEqual(v.apartados, 7)
        XCTAssertEqual(v.ultimos.ordenes, 3)
        XCTAssertEqual(v.erroresDelServidor, 3)
        XCTAssertEqual(AdminVentaEnVivoCalculo.estado(v), "Fila en pausa")
    }

    func testLaTasaDePagosNoPresumeCienPorCientoSiNoHuboPagos() {
        let sinPagos = AdminUltimosMinutos(ordenes: 0, boletos: 0, ingresos: 0, pagadas: 0, falladas: 0, tasaExito: 1)
        XCTAssertEqual(sinPagos.tasaTexto, "—")
        let con = AdminUltimosMinutos(ordenes: 3, boletos: 5, ingresos: 1500, pagadas: 2, falladas: 1, tasaExito: 0.6667)
        XCTAssertEqual(con.tasaTexto, "67 %")
    }

    func testElEstadoDeLaVentaSeDiceEnPalabrasDeLaOperacion() throws {
        let cerrada = try leer(AdminVentaEnVivo.self, "{\"saleClosed\":true}")
        XCTAssertEqual(AdminVentaEnVivoCalculo.estado(cerrada), "Venta cerrada")
        let abierta = try leer(AdminVentaEnVivo.self, "{}")
        XCTAssertEqual(AdminVentaEnVivoCalculo.estado(abierta), "Venta abierta")
        XCTAssertEqual(AdminVentaEnVivoCalculo.filaTexto(1), "1 persona en la fila")
        XCTAssertEqual(AdminVentaEnVivoCalculo.filaTexto(12), "12 personas en la fila")
    }

    func testElPatchSoloMandaLoQueCambia() {
        let pausa = AdminVentaEnVivoCalculo.cuerpo(pausarAdmision: true, cerrarVenta: nil)
        XCTAssertEqual(pausa["pauseAdmission"] as? Bool, true)
        XCTAssertNil(pausa["closeSale"])
        let cierre = AdminVentaEnVivoCalculo.cuerpo(pausarAdmision: nil, cerrarVenta: true)
        XCTAssertEqual(cierre["closeSale"] as? Bool, true)
        XCTAssertNil(cierre["pauseAdmission"])
    }

    func testLaRutaEscapaElIdDelEvento() {
        XCTAssertEqual(AdminVentaEnVivoCalculo.ruta("e 1/2"), "admin/events/e%201%2F2/onsale-ops")
    }

    func testSoloOperanLosRolesDelApi() {
        // Un promotor solo entra a `promoter/*`: `admin/events/:id/onsale-ops` le da 403, así que no ve los controles.
        XCTAssertFalse(AdminVentaEnVivoCalculo.puedeOperar(rol: "PROMOTER"))
        XCTAssertTrue(AdminVentaEnVivoCalculo.puedeOperar(rol: "admin"))
        XCTAssertTrue(AdminVentaEnVivoCalculo.puedeOperar(rol: "SUPER_ADMIN"))
        XCTAssertFalse(AdminVentaEnVivoCalculo.puedeOperar(rol: "FINANCE"))
        XCTAssertFalse(AdminVentaEnVivoCalculo.puedeOperar(rol: nil))
    }
}

// MARK: Meta de ventas

final class AdminMetaTests: XCTestCase {

    func testLeeLoEscritoConComasYSigno() {
        XCTAssertEqual(AdminMetaCalculo.leer("1,500"), .valor(1500))
        XCTAssertEqual(AdminMetaCalculo.leer(" $2500.50 "), .valor(2500.5))
        XCTAssertEqual(AdminMetaCalculo.leer(""), .vacio)
        XCTAssertEqual(AdminMetaCalculo.leer("   "), .vacio)
        XCTAssertEqual(AdminMetaCalculo.leer("mil"), .invalido)
        XCTAssertEqual(AdminMetaCalculo.leer("-5"), .invalido)
    }

    func testUnCampoVacioQuitaEsaMetaConNull() {
        let cuerpo = AdminMetaCalculo.cuerpo(boletos: .valor(300.9), ingresos: .vacio)
        XCTAssertEqual(cuerpo["tickets"] as? Int, 300)
        XCTAssertNotNil(cuerpo["revenue"] as? NSNull)
        let ambas = AdminMetaCalculo.cuerpo(boletos: .valor(10), ingresos: .valor(5000))
        XCTAssertEqual(ambas["revenue"] as? Double, 5000)
    }

    func testLeeLaMetaDeLaAnaliticaDelEvento() throws {
        struct Envoltorio: Decodable { let goal: Meta; struct Meta: Decodable { let ticketsTarget: Int?; let revenueTarget: Double? } }
        let e = try leer(Envoltorio.self, "{\"goal\":{\"ticketsTarget\":500,\"revenueTarget\":null,\"ticketsSold\":10}}")
        XCTAssertEqual(e.goal.ticketsTarget, 500)
        XCTAssertNil(e.goal.revenueTarget)
    }

    func testLosCamposDeUnaMetaYaGuardada() {
        let meta = AdminMetaVentas(boletos: 500, ingresos: 125000)
        XCTAssertEqual(AdminMetaCalculo.texto(boletos: meta), "500")
        XCTAssertEqual(AdminMetaCalculo.texto(ingresos: meta), "125000")
        XCTAssertEqual(AdminMetaCalculo.texto(boletos: AdminMetaVentas.ninguna), "")
        XCTAssertFalse(AdminMetaVentas.ninguna.definida)
        XCTAssertTrue(meta.definida)
    }

    func testLasRutasDeMeta() {
        XCTAssertEqual(AdminMetaCalculo.rutaGuardar("e1"), "metrics/events/e1/sales-goal")
        XCTAssertEqual(AdminMetaCalculo.rutaLectura("e1"), "metrics/events/e1/analytics")
        XCTAssertTrue(AdminMetaCalculo.puedeCambiar(rol: "MARKETING"))
        XCTAssertFalse(AdminMetaCalculo.puedeCambiar(rol: "VENUE_MANAGER"))
    }
}

// MARK: Lista de espera y «avísame»

final class AdminListaEsperaTests: XCTestCase {

    func testLeeLosConteosAunqueElConteoVengaComoNumeroOComoObjeto() throws {
        let json = """
        {"total":9,"byStatus":[{"status":"PENDING","_count":4},{"status":"NOTIFIED","_count":{"_all":3}},{"status":"EXPIRED","_count":2}]}
        """
        let l = try leer(AdminListaEspera.self, json)
        XCTAssertEqual(l.total, 9)
        XCTAssertEqual(l.pendientes, 4)
        XCTAssertEqual(l.avisados, 3)
        XCTAssertEqual(l.vencidos, 2)
        XCTAssertEqual(l.convertidos, 0)
    }

    func testAvisaALosSiguientesConUnTopeYSinPasarseDeLosQueHay() {
        XCTAssertEqual(AdminListaEsperaCalculo.cuantosDeEntrada(pendientes: 4), 4)
        XCTAssertEqual(AdminListaEsperaCalculo.cuantosDeEntrada(pendientes: 200), 10)
        XCTAssertEqual(AdminListaEsperaCalculo.cuantosDeEntrada(pendientes: 0), 0)
        XCTAssertEqual(AdminListaEsperaCalculo.tope(pendientes: 200), 50)
        XCTAssertEqual(AdminListaEsperaCalculo.tope(pendientes: 7), 7)
    }

    func testLosTextosDeLaConfirmacionYDelResultado() throws {
        XCTAssertTrue(AdminListaEsperaCalculo.mensajeDeConfirmacion(cantidad: 1).contains("a la siguiente persona"))
        XCTAssertTrue(AdminListaEsperaCalculo.mensajeDeConfirmacion(cantidad: 5).contains("a las siguientes 5 personas"))
        let aviso = try leer(AdminAvisoListaEspera.self, "{\"notified\":3,\"total\":8}")
        XCTAssertEqual(AdminListaEsperaCalculo.resultado(aviso), "Avisamos a 3 personas.")
        XCTAssertEqual(AdminListaEsperaCalculo.resultado(AdminAvisoListaEspera(avisados: 1, total: 1)), "Avisamos a 1 persona.")
        XCTAssertEqual(AdminListaEsperaCalculo.resultado(AdminAvisoListaEspera(avisados: 0, total: 0)), "No había a quién avisar.")
    }

    func testAvisameLeeCuantosEsperanYSiElCorreoEstaEncendido() throws {
        let d = try leer(AdminAvisameDatos.self, "{\"waiting\":12,\"sendingEnabled\":false}")
        XCTAssertEqual(d.esperan, 12)
        XCTAssertFalse(d.envioActivo)
        XCTAssertFalse(AdminAvisameCalculo.puedeEnviar(d))
        XCTAssertTrue(AdminAvisameCalculo.puedeEnviar(AdminAvisameDatos(esperan: 3, envioActivo: true)))
        XCTAssertFalse(AdminAvisameCalculo.puedeEnviar(AdminAvisameDatos(esperan: 0, envioActivo: true)))
    }

    func testAvisameDiceCuantosEsperan() {
        XCTAssertEqual(AdminAvisameCalculo.esperanTexto(0), "Nadie ha pedido aviso todavía")
        XCTAssertEqual(AdminAvisameCalculo.esperanTexto(1), "1 persona espera que abra la venta")
        XCTAssertEqual(AdminAvisameCalculo.esperanTexto(12), "12 esperan que abra la venta")
    }

    func testAvisameDistingueVistaPreviaEnvioApagadoVentaCerradaYEnviado() throws {
        let previa = try leer(AdminAvisameResultado.self, "{\"sent\":false,\"reason\":\"PREVIEW\",\"eventTitle\":\"Rock\",\"waiting\":5,\"reachable\":3}")
        XCTAssertEqual(previa.razon, .vistaPrevia)
        XCTAssertEqual(previa.esperan, 5)
        XCTAssertEqual(previa.alcanzables, 3)
        XCTAssertTrue(AdminAvisameCalculo.resumen(previa).contains("3 personas con correo válido"))
        XCTAssertTrue(AdminAvisameCalculo.resumen(previa).contains("No se envió nada"))

        let apagado = try leer(AdminAvisameResultado.self, "{\"sent\":false,\"reason\":\"SENDING_DISABLED\",\"waiting\":5,\"reachable\":3}")
        XCTAssertEqual(apagado.razon, .envioApagado)
        XCTAssertTrue(AdminAvisameCalculo.resumen(apagado).contains("apagado"))

        let cerrada = try leer(AdminAvisameResultado.self, "{\"sent\":false,\"reason\":\"SALE_NOT_OPEN\",\"waiting\":5,\"reachable\":3}")
        XCTAssertEqual(cerrada.razon, .ventaCerrada)

        let enviado = try leer(AdminAvisameResultado.self, "{\"sent\":true,\"delivered\":3,\"waiting\":5,\"reachable\":3}")
        XCTAssertEqual(enviado.razon, .enviado)
        XCTAssertEqual(AdminAvisameCalculo.resumen(enviado), "Avisamos a 3 personas.")
    }

    func testAvisamePideLaVistaPreviaConSendFalso() {
        XCTAssertEqual(AdminAvisameCalculo.rutaAvisar("e1"), "admin/events/e1/sale-alerts/notify")
        XCTAssertEqual(AdminAvisameCalculo.rutaDatos("e1"), "admin/events/e1/sale-alerts")
    }
}

// MARK: Cancelar orden y correos de relleno

final class AdminOrdenOperacionTests: XCTestCase {

    func testSoloSeCancelaUnaOrdenSinPagarYConUnRolPermitido() {
        XCTAssertTrue(AdminCancelacionCalculo.puedeCancelar(rol: "ADMIN", estado: "PENDING"))
        XCTAssertTrue(AdminCancelacionCalculo.puedeCancelar(rol: "ADMIN", estado: "FAILED"))
        XCTAssertTrue(AdminCancelacionCalculo.puedeCancelar(rol: "taquilla_supervisor", estado: "pending"))
        XCTAssertFalse(AdminCancelacionCalculo.puedeCancelar(rol: "promoter", estado: "pending"))
        XCTAssertFalse(AdminCancelacionCalculo.puedeCancelar(rol: "ADMIN", estado: "COMPLETED"))
        XCTAssertFalse(AdminCancelacionCalculo.puedeCancelar(rol: "ADMIN", estado: "PENDING_REFUND"))
        XCTAssertFalse(AdminCancelacionCalculo.puedeCancelar(rol: "FINANCE", estado: "PENDING"))
        XCTAssertFalse(AdminCancelacionCalculo.puedeCancelar(rol: nil, estado: "PENDING"))
    }

    func testElMotivoVacioLlevaUnoPorOmision() {
        XCTAssertEqual(AdminCancelacionCalculo.cuerpo(motivo: "  ")["reason"] as? String, "Cancelada desde la app")
        XCTAssertEqual(AdminCancelacionCalculo.cuerpo(motivo: " Duplicada ")["reason"] as? String, "Duplicada")
        XCTAssertEqual(AdminCancelacionCalculo.ruta("o 1"), "admin/orders/o%201/cancel")
    }

    func testUnCorreoInventadoSeReconoce() {
        XCTAssertTrue(AdminCorreoRelleno.esRelleno(nil))
        XCTAssertTrue(AdminCorreoRelleno.esRelleno(""))
        XCTAssertTrue(AdminCorreoRelleno.esRelleno("venta-123@pos.boletera.local"))
        XCTAssertTrue(AdminCorreoRelleno.esRelleno("alguien@casa.local"))
        XCTAssertTrue(AdminCorreoRelleno.esRelleno("ana@correo"))
        XCTAssertTrue(AdminCorreoRelleno.esRelleno("sin arroba"))
        XCTAssertFalse(AdminCorreoRelleno.esRelleno("ana@correo.com"))
        XCTAssertFalse(AdminCorreoRelleno.esRelleno(" Ana.Ruiz@Correo.MX "))
        XCTAssertNil(AdminCorreoRelleno.real("venta@pos.boletera.local"))
        XCTAssertEqual(AdminCorreoRelleno.real(" ana@correo.com "), "ana@correo.com")
    }

    func testLaListaNoEnsenaUnCorreoInventadoComoSiFueraUnNombre() throws {
        let taquilla = try leer(AdminOrdenFila.self, "{\"id\":\"o1\",\"publicId\":\"BT-1\",\"status\":\"COMPLETED\",\"channel\":\"TAQUILLA\",\"buyerEmail\":\"x@pos.boletera.local\",\"buyerName\":null}")
        XCTAssertTrue(taquilla.correoEsRelleno)
        XCTAssertEqual(taquilla.tituloLegible, "Venta en taquilla")
        let conNombre = try leer(AdminOrdenFila.self, "{\"id\":\"o2\",\"status\":\"COMPLETED\",\"channel\":\"WEB\",\"buyerEmail\":\"ana@correo.com\",\"buyerName\":\"Ana Ruiz\"}")
        XCTAssertEqual(conNombre.tituloLegible, "Ana Ruiz")
        XCTAssertFalse(conNombre.correoEsRelleno)
        let soloCorreo = try leer(AdminOrdenFila.self, "{\"id\":\"o3\",\"status\":\"COMPLETED\",\"channel\":\"WEB\",\"buyerEmail\":\"ana@correo.com\"}")
        XCTAssertEqual(soloCorreo.tituloLegible, "ana@correo.com")
        let nadie = try leer(AdminOrdenFila.self, "{\"id\":\"o4\",\"status\":\"PENDING\",\"channel\":\"WEB\"}")
        XCTAssertEqual(nadie.tituloLegible, "Sin nombre")
    }
}

// MARK: Exportar

final class AdminExportacionTests: XCTestCase {

    private func fecha(_ iso: String) -> Date { Formato.fecha(iso) ?? Date() }

    func testElNombreDelArchivoLlevaElSlugYElDiaDeMexico() {
        let ahora = fecha("2026-12-20T18:00:00Z")
        XCTAssertEqual(
            AdminExportacion.ventas.nombreDeArchivo(slug: "rock-fest", titulo: nil, ahora: ahora),
            "ventas-rock-fest-2026-12-20.csv")
        XCTAssertEqual(
            AdminExportacion.analitica.nombreDeArchivo(slug: nil, titulo: "Rock Fest 2026!", ahora: ahora),
            "analitica-rock-fest-2026-2026-12-20.csv")
        XCTAssertEqual(
            AdminExportacion.estadoDeCuenta.nombreDeArchivo(slug: "", titulo: nil, ahora: ahora),
            "estado-de-cuenta-evento-2026-12-20.csv")
    }

    func testCadaArchivoSePideASuRuta() {
        XCTAssertEqual(AdminExportacion.ventas.ruta(eventoId: "e1"), "promoter/events/e1/sales.csv")
        XCTAssertEqual(AdminExportacion.analitica.ruta(eventoId: "e 1"), "metrics/events/e%201/analytics.csv")
        XCTAssertEqual(AdminExportacion.estadoDeCuenta.ruta(eventoId: "e1"), "promoter/events/e1/statement.csv")
    }
}

// MARK: Cupones

final class AdminCuponesTests: XCTestCase {

    private let json = """
    [{"id":"camp_1","eventId":"e1","name":"Preventa VIP","type":"presale","status":"ACTIVE","startsAt":"2026-12-20T18:00:00.000Z","endsAt":"2026-12-27T18:00:00.000Z","allocation":50,"quantityPerUser":2,"discountType":"percentage","discountValue":20,"redeemed":12,"codes":["A","B","C"]},
     {"id":"camp_2","name":"Anticipado","type":"early_bird","status":"ENDED","allocation":10,"quantityPerUser":1,"discountType":"fixed","discountValue":100,"redeemed":10},
     {"id":"camp_3","name":"Borrador","type":"presale","status":"DRAFT","allocation":5,"quantityPerUser":1,"discountType":"percentage","discountValue":5}]
    """

    func testLeeLaListaYLaPoneEnOrden() throws {
        let lista = try leer(AdminCuponesLista.self, json)
        XCTAssertEqual(lista.cupones.count, 3)
        let primero = lista.cupones[0]
        XCTAssertEqual(primero.nombre, "Preventa VIP")
        XCTAssertEqual(primero.tipo, .preventa)
        XCTAssertEqual(primero.estado, .activo)
        XCTAssertEqual(primero.codigos, 3)
        XCTAssertEqual(primero.canjeados, 12)
        XCTAssertEqual(AdminCuponesCalculo.canjesTexto(primero), "12 canjeados de 50")
        XCTAssertEqual(AdminCuponesCalculo.descuentoTexto(primero), "20 % de descuento")
        XCTAssertEqual(AdminCuponesCalculo.descuentoTexto(lista.cupones[1]), "$100 de descuento")
        let orden = AdminCuponesCalculo.ordenar(lista.cupones).map { $0.id }
        XCTAssertEqual(orden, ["camp_1", "camp_3", "camp_2"])
    }

    func testTambienLeeLaListaDentroDeUnObjeto() throws {
        let envuelta = "{\"campaigns\":" + json + "}"
        let lista = try leer(AdminCuponesLista.self, envuelta)
        XCTAssertEqual(lista.cupones.count, 3)
    }

    func testLosPasosQueCabenEnCadaEstado() {
        XCTAssertEqual(AdminCuponesCalculo.acciones(.borrador), [.publicar])
        XCTAssertEqual(AdminCuponesCalculo.acciones(.activo), [.pausar, .terminar])
        XCTAssertEqual(AdminCuponesCalculo.acciones(.enPausa), [.reanudar, .terminar])
        XCTAssertEqual(AdminCuponesCalculo.acciones(.terminado), [])
        XCTAssertTrue(AdminCuponAccion.terminar.pideConfirmacion)
        XCTAssertFalse(AdminCuponAccion.pausar.pideConfirmacion)
        XCTAssertEqual(AdminCuponesCalculo.rutaAccion("camp_1", .publicar), "campaigns/camp_1/publish")
        XCTAssertEqual(AdminCuponesCalculo.rutaAccion("camp_1", .terminar), "campaigns/camp_1/end")
    }

    func testElBorradorDiceLoPrimeroQueFalla() {
        var b = AdminCuponBorrador()
        XCTAssertEqual(AdminCuponesCalculo.problema(b), "Ponle un nombre al cupón.")
        b.nombre = "Preventa"
        XCTAssertNil(AdminCuponesCalculo.problema(b))
        b.termina = b.empieza
        XCTAssertEqual(AdminCuponesCalculo.problema(b), "La fecha final tiene que ser después de la inicial.")
        b.termina = b.empieza.addingTimeInterval(3600)
        b.cupo = 101
        XCTAssertNotNil(AdminCuponesCalculo.problema(b))
        b.cupo = 50
        b.esPorcentaje = true
        b.valor = 150
        XCTAssertEqual(AdminCuponesCalculo.problema(b), "Un porcentaje no puede pasar de 100.")
        b.esPorcentaje = false
        XCTAssertNil(AdminCuponesCalculo.problema(b))
        b.valor = 0
        XCTAssertEqual(AdminCuponesCalculo.problema(b), "El descuento tiene que ser mayor a cero.")
    }

    func testElCuerpoDeAltaUsaLosNombresDelApi() {
        var b = AdminCuponBorrador()
        b.nombre = "  Preventa  "
        b.tipo = .anticipado
        b.cupo = 40
        b.porPersona = 3
        b.esPorcentaje = false
        b.valor = 150
        let cuerpo = AdminCuponesCalculo.cuerpo(b)
        XCTAssertEqual(cuerpo["name"] as? String, "Preventa")
        XCTAssertEqual(cuerpo["type"] as? String, "early_bird")
        XCTAssertEqual(cuerpo["allocation"] as? Int, 40)
        XCTAssertEqual(cuerpo["quantityPerUser"] as? Int, 3)
        XCTAssertEqual(cuerpo["discountType"] as? String, "fixed")
        XCTAssertEqual(cuerpo["discountValue"] as? Double, 150)
        XCTAssertNotNil(cuerpo["startsAt"] as? String)
    }

    func testLaAnaliticaAceptaLaTasaComoFraccionOComoPorcentaje() throws {
        let a = try leer(AdminCuponAnalitica.self, "{\"stats\":{\"allocation\":50,\"redeemed\":12,\"remaining\":38,\"redemptionRate\":0.24}}")
        XCTAssertEqual(a.porcentajeCanjeado, 24, accuracy: 0.001)
        let b = try leer(AdminCuponAnalitica.self, "{\"stats\":{\"allocation\":50,\"redeemed\":12,\"remaining\":38,\"redemptionRate\":24}}")
        XCTAssertEqual(b.porcentajeCanjeado, 24, accuracy: 0.001)
    }

    func testSoloAdministranLosRolesDelApi() {
        XCTAssertTrue(AdminCuponesCalculo.puedeAdministrar(rol: "ADMIN"))
        XCTAssertFalse(AdminCuponesCalculo.puedeAdministrar(rol: "PROMOTER"))
        XCTAssertFalse(AdminCuponesCalculo.puedeAdministrar(rol: "VENUE_MANAGER"))
        XCTAssertEqual(AdminCuponesCalculo.rutaCrear(organizacionId: "o1", eventoId: "e 1"), "campaigns/create/o1/e%201")
    }
}

// MARK: Equipo

final class AdminEquipoTests: XCTestCase {

    func testLeeLaListaDelEquipo() throws {
        let json = """
        [{"id":"u1","email":"ana@correo.com","firstName":"Ana","lastName":"Ruiz","role":"taquilla","active":true,"lastLogin":null},
         {"id":"u2","email":"beto@correo.com","firstName":"","lastName":"","role":"SCANNER","active":false}]
        """
        let lista = try leer([AdminMiembro].self, json)
        XCTAssertEqual(lista.count, 2)
        XCTAssertEqual(lista[0].rol, "TAQUILLA")
        XCTAssertEqual(lista[0].nombreCompleto, "Ana Ruiz")
        XCTAssertEqual(lista[1].nombreCompleto, "beto@correo.com")
        let orden = AdminEquipoCalculo.ordenar(lista.reversed())
        XCTAssertEqual(orden.map { $0.id }, ["u1", "u2"])
    }

    func testUnPromotorNoDaDeAltaAdministradores() {
        XCTAssertEqual(
            AdminEquipoCalculo.rolesQueSePuedenDar(actor: "PROMOTER"),
            ["SCANNER", "TAQUILLA", "VENUE_MANAGER", "PROMOTER"])
        XCTAssertEqual(
            AdminEquipoCalculo.rolesQueSePuedenDar(actor: "ADMIN"),
            ["SCANNER", "TAQUILLA", "VENUE_MANAGER", "PROMOTER", "ADMIN"])
        XCTAssertEqual(AdminEquipoCalculo.rolesQueSePuedenDar(actor: "TAQUILLA"), ["SCANNER", "TAQUILLA"])
    }

    func testNoSeDaDeBajaUnoMismoNiAQuienManda() {
        let admin = AdminMiembro(id: "u1", correo: "a@b.com", nombre: "A", apellido: "B", rol: "ADMIN", activo: true, ultimoAcceso: nil)
        let taquilla = AdminMiembro(id: "u2", correo: "c@d.com", nombre: "C", apellido: "D", rol: "TAQUILLA", activo: true, ultimoAcceso: nil)
        XCTAssertFalse(AdminEquipoCalculo.puedeCambiar(actor: "PROMOTER", miembro: admin, esYo: false))
        XCTAssertFalse(AdminEquipoCalculo.puedeCambiar(actor: "ADMIN", miembro: admin, esYo: true))
        XCTAssertTrue(AdminEquipoCalculo.puedeCambiar(actor: "ADMIN", miembro: taquilla, esYo: false))
        XCTAssertTrue(AdminEquipoCalculo.puedeCambiar(actor: "PROMOTER", miembro: taquilla, esYo: false))
    }

    func testLaContrasenaProvisionalNoTrazaLetrasQueSeConfunden() {
        for _ in 0..<20 {
            let c = AdminEquipoCalculo.contrasenaProvisional()
            XCTAssertEqual(c.count, 12)
            XCTAssertNil(c.rangeOfCharacter(from: CharacterSet(charactersIn: "0O1lI")))
        }
        XCTAssertNotEqual(AdminEquipoCalculo.contrasenaProvisional(), AdminEquipoCalculo.contrasenaProvisional())
    }

    func testElAltaPideTodoYValidaElCorreo() {
        var b = AdminMiembroBorrador()
        XCTAssertEqual(AdminEquipoCalculo.problema(b), "Escribe el nombre.")
        b.nombre = "Ana"
        XCTAssertEqual(AdminEquipoCalculo.problema(b), "Escribe el apellido.")
        b.apellido = "Ruiz"
        b.correo = "ana@correo"
        XCTAssertEqual(AdminEquipoCalculo.problema(b), "Revisa el correo: parece incompleto.")
        b.correo = " Ana@Correo.com "
        XCTAssertNil(AdminEquipoCalculo.problema(b))
        let cuerpo = AdminEquipoCalculo.cuerpoAlta(b, contrasena: "Abcdefgh2345")
        XCTAssertEqual(cuerpo["email"] as? String, "ana@correo.com")
        XCTAssertEqual(cuerpo["role"] as? String, "TAQUILLA")
        XCTAssertEqual(cuerpo["password"] as? String, "Abcdefgh2345")
    }

    func testLasRutasDelEquipoEscapanLosIds() {
        XCTAssertEqual(AdminEquipoCalculo.rutaEquipo("o1"), "organization/o1/team")
        XCTAssertEqual(AdminEquipoCalculo.rutaMiembro("o1", "u 2"), "organization/o1/team/u%202")
        XCTAssertTrue(AdminEquipoCalculo.puedeAdministrar(rol: "ADMIN"))
        XCTAssertTrue(AdminEquipoCalculo.puedeAdministrar(rol: "SUPER_ADMIN"))
        XCTAssertFalse(AdminEquipoCalculo.puedeAdministrar(rol: "PROMOTER"))
        XCTAssertFalse(AdminEquipoCalculo.puedeAdministrar(rol: "FINANCE"))
    }
}

// MARK: Estado de cuenta

final class PromotorEstadoCuentaTests: XCTestCase {

    private let json = """
    {"eventId":"e1","eventTitle":"Rock Fest","startsAt":"2026-12-31T02:00:00.000Z","currency":"MXN",
     "zones":[{"zone":"General","channel":"WEB","tickets":10,"amount":"5000.00"},{"zone":"General","channel":"TAQUILLA","tickets":2,"amount":1000},{"zone":"VIP","channel":"WEB","tickets":3,"amount":4500}],
     "rows":[{"key":"TICKETS","label":"Venta de boletos","amount":10500},{"key":"COMMISSION","label":"Comisión","amount":-525.5},{"key":"MUNICIPAL_TAX","label":"Impuesto municipal","amount":-105,"info":true}],
     "fees":[],"courtesies":2,"ticketsSold":15,"gross":10500,"net":9974.5,
     "reserve":{"amount":498.73,"releaseAt":"2027-03-31T00:00:00.000Z"},"generatedAt":"2026-12-20T18:00:00.000Z"}
    """

    func testLeeElEstadoDeCuenta() throws {
        let e = try leer(PromotorEstadoCuenta.self, json)
        XCTAssertEqual(e.titulo, "Rock Fest")
        XCTAssertEqual(e.boletosVendidos, 15)
        XCTAssertEqual(e.neto, 9974.5, accuracy: 0.001)
        XCTAssertEqual(e.zonas.count, 3)
        XCTAssertEqual(e.zonas[0].importe, 5000, accuracy: 0.001)
        XCTAssertEqual(e.reserva?.importe ?? 0, 498.73, accuracy: 0.001)
        XCTAssertEqual(PromotorEstadoCuentaCalculo.queSuman(e).count, 2)
        XCTAssertEqual(PromotorEstadoCuentaCalculo.informativos(e).count, 1)
    }

    func testLasZonasSeJuntanPorNombreYSeOrdenanPorLoQueDejaron() throws {
        let e = try leer(PromotorEstadoCuenta.self, json)
        let top = PromotorEstadoCuentaCalculo.zonasTop(e, maximo: 3)
        XCTAssertEqual(top.map { $0.zona }, ["General", "VIP"])
        XCTAssertEqual(top[0].boletos, 12)
        XCTAssertEqual(top[0].importe, 6000, accuracy: 0.001)
        XCTAssertEqual(PromotorEstadoCuentaCalculo.zonasTop(e, maximo: 1).count, 1)
    }

    func testElDineroDelEstadoSiempreLlevaCentavosYLosNegativosSuMenos() {
        XCTAssertEqual(PromotorEstadoCuentaCalculo.importe(10500), "$10,500.00")
        XCTAssertEqual(PromotorEstadoCuentaCalculo.importe(-525.5), "−$525.50")
        XCTAssertEqual(PromotorEstadoCuentaCalculo.importe(0), "$0.00")
        XCTAssertEqual(PromotorEstadoCuentaCalculo.importe(Double.nan), "$0.00")
    }

    func testElTextoParaCompartirLlevaLoQueSeVe() throws {
        let e = try leer(PromotorEstadoCuenta.self, json)
        let texto = PromotorEstadoCuentaCalculo.texto(e)
        XCTAssertTrue(texto.hasPrefix("Estado de cuenta · Rock Fest"))
        XCTAssertTrue(texto.contains("Boletos vendidos: 15"))
        XCTAssertTrue(texto.contains("Cortesías: 2"))
        XCTAssertTrue(texto.contains("Venta bruta: $10,500.00"))
        XCTAssertTrue(texto.contains("Comisión: −$525.50"))
        XCTAssertTrue(texto.contains("Neto: $9,974.50"))
        XCTAssertTrue(texto.contains("Reserva retenida: $498.73"))
        XCTAssertTrue(texto.contains("Solo informativo:"))
        XCTAssertTrue(texto.contains("Impuesto municipal: −$105.00"))
        XCTAssertEqual(PromotorEstadoCuentaCalculo.asunto(e), "Estado de cuenta · Rock Fest")
    }

    func testLasRutasDelEstadoEscapanElId() {
        XCTAssertEqual(PromotorEstadoCuentaCalculo.ruta("e 1"), "promoter/events/e%201/statement")
        XCTAssertEqual(PromotorEstadoCuentaCalculo.rutaCsv("e1"), "promoter/events/e1/statement.csv")
    }
}

// MARK: Hoy v2 · lo que dice la pantalla

final class AdminHoyV2VistaTests: XCTestCase {

    private let jsonHoy = """
    {"currentHour":14,
     "today":{"amount":1450.5,"tickets":6,"orders":5,"avgOrder":290.1,"byHour":{"amount":[0,0,100,350.5],"tickets":[0,0,1,2]}},
     "yesterday":{"amountSoFar":1000,"ticketsSoFar":4,"amountFullDay":3000,"byHour":{"amount":[0,0,200,300,0,0],"tickets":[]}}}
    """

    func testLosPlurales() {
        XCTAssertEqual(AdminHoyV2Vista.boletos(1), "1 boleto")
        XCTAssertEqual(AdminHoyV2Vista.boletos(12), "12 boletos")
        XCTAssertEqual(AdminHoyV2Vista.ordenes(1), "1 orden")
        XCTAssertEqual(AdminHoyV2Vista.ordenes(8), "8 órdenes")
    }

    func testLasCuatroCifrasDeHoyLlevanALaMismaListaDeCompletadas() throws {
        let datos = try leer(AdminHoyDatos.self, jsonHoy)
        let kpis = AdminHoyV2Vista.kpis(periodo: .hoy, datos: datos, resumen: nil)
        XCTAssertEqual(kpis.map { $0.titulo }, ["Boletos", "Órdenes", "Ticket promedio", "Neto"])
        XCTAssertEqual(kpis[0].valor, "6")
        XCTAssertEqual(kpis[1].valor, "5")
        XCTAssertEqual(kpis[2].valor, "$290")
        // Sin el resumen todavía no hay neto: se dice «—», no «$0».
        XCTAssertEqual(kpis[3].valor, "—")
        for kpi in kpis {
            XCTAssertEqual(kpi.consulta.filtro, .completadas)
            XCTAssertEqual(kpi.consulta.rango, .hoy)
        }
    }

    func testSinOrdenesElTicketPromedioNoSePresumeEnCero() throws {
        let datos = try leer(AdminHoyDatos.self, "{\"currentHour\":3,\"today\":{\"amount\":0,\"tickets\":0,\"orders\":0,\"avgOrder\":0}}")
        let kpis = AdminHoyV2Vista.kpis(periodo: .hoy, datos: datos, resumen: nil)
        XCTAssertEqual(kpis[2].valor, "—")
    }

    func testLaConsultaDelPeriodoSigueAlPeriodo() {
        XCTAssertEqual(AdminHoyV2Vista.consultaVendidas(periodo: .sieteDias).rango, .sieteDias)
        XCTAssertEqual(AdminHoyV2Vista.consultaVendidas(periodo: .treintaDias).rango, .treintaDias)
        XCTAssertEqual(AdminHoyV2Vista.consultaVendidas(periodo: .hoy).filtro, .completadas)
    }

    func testLaDiferenciaDelPeriodoUsaLasMismasPalabras() throws {
        let sube = try leer(AdminKpi.self, "{\"key\":\"grossRevenue\",\"label\":\"Ventas\",\"value\":1200,\"previousValue\":1000,\"deltaPercent\":20,\"unit\":\"mxn\"}")
        let delta = AdminHoyV2Vista.deltaDelPeriodo(sube)
        XCTAssertEqual(delta?.sentido, .sube)
        XCTAssertEqual(delta?.texto, "+20 %")
        let baja = try leer(AdminKpi.self, "{\"key\":\"grossRevenue\",\"label\":\"Ventas\",\"value\":800,\"previousValue\":1000,\"deltaPercent\":-20,\"unit\":\"mxn\"}")
        XCTAssertEqual(AdminHoyV2Vista.deltaDelPeriodo(baja)?.sentido, .baja)
        XCTAssertTrue(AdminHoyV2Vista.deltaDelPeriodo(baja)?.texto.hasPrefix("−") ?? false)
        let sinReferencia = try leer(AdminKpi.self, "{\"key\":\"grossRevenue\",\"label\":\"Ventas\",\"value\":800,\"previousValue\":0,\"unit\":\"mxn\"}")
        XCTAssertNil(AdminHoyV2Vista.deltaDelPeriodo(sinReferencia))
    }

    func testLaLecturaAlArrastrarElDedoDiceLaHoraYLasDosCifras() throws {
        let datos = try leer(AdminHoyDatos.self, jsonHoy)
        let hoy = AdminHoyCalculo.puntosHoy(datos)
        let ayer = AdminHoyCalculo.puntosAyer(datos)
        // Hoy: 0, 0, 100, 450.5 acumulado; ayer: 0, 0, 200, 500 acumulado.
        XCTAssertEqual(AdminHoyV2Vista.lecturaDeLaHora(3, hoy: hoy, ayer: ayer), "3 a. m. · hoy $451 · ayer $500")
        // Pasada la hora actual, hoy todavía no existe.
        XCTAssertEqual(AdminHoyV2Vista.lecturaDeLaHora(5, hoy: hoy, ayer: ayer), "5 a. m. · hoy — · ayer $500")
    }

    func testElTituloDeUnaOrdenDeTaquillaNoEsUnCorreoInventado() throws {
        let taquilla = try leer(AdminOrdenFila.self, "{\"id\":\"o1\",\"publicId\":\"BT-1\",\"status\":\"COMPLETED\",\"channel\":\"TAQUILLA\",\"buyerEmail\":\"x@pos.boletera.local\"}")
        XCTAssertEqual(taquilla.titulo, "Venta en taquilla")
        let web = try leer(AdminOrdenFila.self, "{\"id\":\"o2\",\"publicId\":\"BT-2\",\"status\":\"COMPLETED\",\"channel\":\"WEB\",\"buyerEmail\":\"ana@correo.com\"}")
        XCTAssertEqual(web.titulo, "ana@correo.com")
        let nadie = try leer(AdminOrdenFila.self, "{\"id\":\"o3\",\"publicId\":\"BT-3\",\"status\":\"PENDING\",\"channel\":\"WEB\"}")
        XCTAssertEqual(nadie.titulo, "BT-3")
        // Una venta de taquilla que nunca tuvo correo ni nombre se queda con su folio (no hay correo inventado que esconder).
        let sinCorreo = try leer(AdminOrdenFila.self, "{\"id\":\"o4\",\"publicId\":\"BT-4\",\"status\":\"COMPLETED\",\"channel\":\"TAQUILLA\",\"buyerEmail\":null}")
        XCTAssertEqual(sinCorreo.titulo, "BT-4")
    }

    func testCancelarEsUnaAccionMasDeLaOrden() {
        XCTAssertNotEqual(AdminAccionOrden.cancelar, AdminAccionOrden.reembolsar)
        XCTAssertNotEqual(AdminAccionOrden.cancelar, AdminAccionOrden.reenviar)
    }
}

// MARK: Cartel del evento

final class AdminCartelTests: XCTestCase {

    func testElEventoLeeSuCartelDeImage() throws {
        let conCartel = try leer(AdminEvento.self, "{\"id\":\"e1\",\"title\":\"Noche\",\"image\":\"https://cdn.ejemplo.com/a.jpg\"}")
        XCTAssertEqual(conCartel.imagen, "https://cdn.ejemplo.com/a.jpg")
        let sinCartel = try leer(AdminEvento.self, "{\"id\":\"e2\",\"title\":\"Sin arte\"}")
        XCTAssertNil(sinCartel.imagen)
    }

    func testLaFichaTraeElCartelDeLaLista() throws {
        let evento = try leer(AdminEvento.self, "{\"id\":\"e1\",\"title\":\"Noche\",\"image\":\"https://cdn.ejemplo.com/a.jpg\"}")
        XCTAssertEqual(AdminEventoFicha.combinar(evento: evento, ritmo: nil)?.imagen, "https://cdn.ejemplo.com/a.jpg")
    }

    func testElCartelMideTresPorCuatro() {
        XCTAssertEqual(AdminCartelLogica.alto(paraAncho: 60), 80)
        XCTAssertEqual(AdminCartelLogica.alto(paraAncho: 96), 128)
        XCTAssertEqual(AdminCartelLogica.alto(paraAncho: 64), 85)
    }

    func testLaMiniaturaSeDecodificaConLaDensidadDeLaPantallaSinPasarseDeTres() {
        XCTAssertEqual(AdminCartelLogica.ladoEnPixeles(paraAncho: 60, densidad: 2), 160)
        XCTAssertEqual(AdminCartelLogica.ladoEnPixeles(paraAncho: 60, densidad: 5), 240)
        XCTAssertEqual(AdminCartelLogica.ladoEnPixeles(paraAncho: 60, densidad: 0), 80)
    }

    func testLaEtiquetaDeFechaLlevaDiaYMes() {
        let etiqueta = AdminCartelLogica.etiquetaDeFecha("2026-12-20T20:00:00.000Z")
        XCTAssertNotNil(etiqueta)
        XCTAssertTrue(etiqueta?.contains("20") ?? false)
        XCTAssertEqual(etiqueta, etiqueta?.uppercased())
        XCTAssertNil(AdminCartelLogica.etiquetaDeFecha(nil))
        XCTAssertNil(AdminCartelLogica.etiquetaDeFecha("no es fecha"))
    }

    func testUnaImagenAbsolutaSeUsaTalCualYUnaVaciaNoHaceNada() {
        XCTAssertEqual(Configuracion.urlImagen("https://cdn.ejemplo.com/a.jpg")?.absoluteString, "https://cdn.ejemplo.com/a.jpg")
        XCTAssertNil(Configuracion.urlImagen(nil))
        XCTAssertNil(Configuracion.urlImagen("   "))
    }

    func testLaPielV2SigueAlEsquemaElegido() {
        XCTAssertTrue(AdminPielV2.piel(oscuro: true).oscura)
        XCTAssertFalse(AdminPielV2.piel(oscuro: false).oscura)
    }
}

// MARK: Hoy · neto y canales (API e58fd68a)

final class AdminHoyNetoYCanalesTests: XCTestCase {

    private let json = """
    {"currentHour":15,
     "today":{"amount":1000,"tickets":8,"orders":5,"avgOrder":200,
              "commission":80.5,"refunds":20,"net":899.5,
              "byChannel":{"web":{"amount":600,"tickets":5,"orders":3},
                           "app":{"amount":0,"tickets":0,"orders":0},
                           "taquilla":{"amount":300,"tickets":2,"orders":1},
                           "other":{"amount":100,"tickets":1,"orders":1}},
              "byHour":{"amount":[0,1000],"tickets":[0,8]}},
     "yesterday":{"amountSoFar":500,"ticketsSoFar":2,"amountFullDay":900}}
    """

    func testLeeNetoComisionYReembolsosDeHoy() throws {
        let d = try leer(AdminHoyDatos.self, json)
        XCTAssertEqual(d.hoy.neto ?? 0, 899.5, accuracy: 0.001)
        XCTAssertEqual(d.hoy.comision, 80.5, accuracy: 0.001)
        XCTAssertEqual(d.hoy.reembolsos, 20, accuracy: 0.001)
    }

    func testLeeLosCuatroCanalesEnOrden() throws {
        let d = try leer(AdminHoyDatos.self, json)
        XCTAssertEqual(d.hoy.porCanal.map { $0.clave }, ["web", "app", "taquilla", "other"])
        XCTAssertEqual(d.hoy.porCanal[0].monto, 600, accuracy: 0.001)
        XCTAssertEqual(d.hoy.porCanal[0].boletos, 5)
        XCTAssertEqual(d.hoy.porCanal[2].ordenes, 1)
    }

    func testSiElApiNoManda_NetoNiCanales_SeQuedaSinElloYNoEnCero() throws {
        let d = try leer(AdminHoyDatos.self, "{\"currentHour\":3,\"today\":{\"amount\":0,\"tickets\":0,\"orders\":0}}")
        XCTAssertNil(d.hoy.neto)
        XCTAssertTrue(d.hoy.porCanal.isEmpty)
    }

    func testElNetoDeHoyEntraALasCuatroCifras() throws {
        let d = try leer(AdminHoyDatos.self, json)
        let kpis = AdminHoyV2Vista.kpis(periodo: .hoy, datos: d, resumen: nil)
        XCTAssertEqual(kpis[3].titulo, "Neto")
        XCTAssertEqual(kpis[3].valor, AdminHoyCalculo.pesos(899.5))
    }

    func testLaBarraDeHoySoloLlevaLosCanalesQueVendieronYElMayorPrimero() throws {
        let d = try leer(AdminHoyDatos.self, json)
        let canales = AdminHoyV2Vista.canalesDeHoy(d.hoy.porCanal)
        XCTAssertEqual(canales.map { $0.clave }, ["WEB", "TAQUILLA", "OTHER"])
        XCTAssertEqual(canales[0].porcentaje, 60, accuracy: 0.001)
        XCTAssertEqual(canales[1].porcentaje, 30, accuracy: 0.001)
        XCTAssertEqual(canales.map { $0.porcentaje }.reduce(0, +), 100, accuracy: 0.001)
        XCTAssertEqual(canales[0].etiqueta, "Web")
        XCTAssertEqual(canales[2].etiqueta, "Otros")
    }

    func testSinVentasNoHayBarra() {
        let vacio = [AdminCanalHoy(clave: "web", monto: 0, boletos: 0, ordenes: 0)]
        XCTAssertTrue(AdminHoyV2Vista.canalesDeHoy(vacio).isEmpty)
    }

    func testCadaCanalLlevaALaListaDeOrdenesDeSuCanal() {
        XCTAssertEqual(AdminCanalHoy(clave: "web", monto: 1, boletos: 1, ordenes: 1).canalDeOrdenes, "WEB")
        XCTAssertEqual(AdminCanalHoy(clave: "app", monto: 1, boletos: 1, ordenes: 1).canalDeOrdenes, "MOBILE")
        XCTAssertEqual(AdminCanalHoy(clave: "taquilla", monto: 1, boletos: 1, ordenes: 1).canalDeOrdenes, "TAQUILLA")
        XCTAssertEqual(AdminCanalHoy(clave: "other", monto: 1, boletos: 1, ordenes: 1).canalDeOrdenes, "OTHER")
    }

    func testEnSieteDiasLaBarraSigueSiendoLaDelResumen() throws {
        let d = try leer(AdminHoyDatos.self, json)
        XCTAssertTrue(AdminHoyV2Vista.canales(periodo: .sieteDias, datos: d, resumen: nil).isEmpty)
        XCTAssertEqual(AdminHoyV2Vista.canales(periodo: .hoy, datos: d, resumen: nil).count, 3)
    }
}

// MARK: Cancelar orden (API e58fd68a) e invitar por correo

final class AdminCancelarEInvitarTests: XCTestCase {

    func testSeCancelaTambienUnCobroFallido() {
        XCTAssertTrue(AdminCancelacionCalculo.puedeCancelar(rol: "SUPER_ADMIN", estado: "FAILED"))
        XCTAssertFalse(AdminCancelacionCalculo.puedeCancelar(rol: "ADMIN", estado: "COMPLETED"))
        XCTAssertFalse(AdminCancelacionCalculo.puedeCancelar(rol: "ADMIN", estado: "CANCELLED"))
    }

    func testLeeCuantosApartadosSeLiberaron() throws {
        let r = try leer(AdminCancelacionCalculo.Resultado.self, "{\"id\":\"o1\",\"publicId\":\"BT-1\",\"status\":\"CANCELLED\",\"holdsReleased\":3}")
        XCTAssertEqual(r.liberados, 3)
        let sin = try leer(AdminCancelacionCalculo.Resultado.self, "{\"id\":\"o1\",\"status\":\"CANCELLED\"}")
        XCTAssertEqual(sin.liberados, 0)
    }

    func testElMensajeDeExitoDiceCuantosLugaresVuelvenALaVenta() {
        XCTAssertTrue(AdminCancelacionCalculo.mensajeDeExito(liberados: 0).contains("No tenía lugares apartados"))
        XCTAssertTrue(AdminCancelacionCalculo.mensajeDeExito(liberados: 1).contains("1 apartado"))
        XCTAssertTrue(AdminCancelacionCalculo.mensajeDeExito(liberados: 4).contains("4 apartados"))
    }

    func testUnaOrdenCobradaPideReembolsoYNoSeCancela() {
        let cobrada = ApiError(
            codigo: 400, mensaje: "x", mensajeServidor: "Use refund for completed orders", razon: nil,
            codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil)
        XCTAssertTrue(AdminCancelacionCalculo.esOrdenYaCobrada(cobrada))
        XCTAssertTrue(AdminCancelacionCalculo.mensajeDeError(cobrada).contains("reembolsa"))
        let cambio = ApiError(
            codigo: 400, mensaje: "x", mensajeServidor: "La orden cambió de estado; vuelve a cargarla.", razon: nil,
            codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil)
        XCTAssertFalse(AdminCancelacionCalculo.esOrdenYaCobrada(cambio))
        XCTAssertTrue(AdminCancelacionCalculo.mensajeDeError(cambio).contains("cambió de estado"))
    }

    func testElCuerpoDeLaInvitacionVaLimpio() {
        let cuerpo = AdminInvitacionCalculo.cuerpo(organizacionId: "o1", correo: "  Ana@Correo.COM ", rol: "TAQUILLA")
        XCTAssertEqual(cuerpo["organizationId"] as? String, "o1")
        XCTAssertEqual(cuerpo["email"] as? String, "ana@correo.com")
        XCTAssertEqual(cuerpo["role"] as? String, "TAQUILLA")
        XCTAssertEqual(AdminInvitacionCalculo.ruta, "auth/invitations")
    }

    func testLaInvitacionPideCorreoValidoYRol() {
        XCTAssertNotNil(AdminInvitacionCalculo.problema(correo: "sin-arroba", rol: "TAQUILLA"))
        XCTAssertNotNil(AdminInvitacionCalculo.problema(correo: "ana@correo.com", rol: ""))
        XCTAssertNil(AdminInvitacionCalculo.problema(correo: "ana@correo.com", rol: "TAQUILLA"))
    }

    func testElAvisoDiceLaVerdadSobreElCorreo() throws {
        let enviado = try leer(AdminInvitacionResultado.self, "{\"id\":\"i1\",\"email\":\"a@b.com\",\"emailed\":true}")
        XCTAssertTrue(enviado.enviado)
        let apagado = try leer(AdminInvitacionResultado.self, "{\"id\":\"i1\",\"email\":\"a@b.com\",\"emailed\":false}")
        XCTAssertFalse(apagado.enviado)
        let viejo = try leer(AdminInvitacionResultado.self, "{\"id\":\"i1\",\"email\":\"a@b.com\"}")
        XCTAssertFalse(viejo.enviado)
        XCTAssertTrue(AdminInvitacionCalculo.texto(correo: "a@b.com", enviado: true).contains("Le mandamos la invitación"))
        XCTAssertTrue(AdminInvitacionCalculo.texto(correo: "a@b.com", enviado: false).contains("está apagado"))
    }
}

// MARK: El promotor solo usa `promoter/*`

final class AdminPermisosDelPromotorTests: XCTestCase {

    func testUnPromotorNoVeNingunaCosaQueDeUn403() {
        // El API deja a `PROMOTER` en `@Roles`, pero RolesGuard solo lo deja entrar a `promoter/*` y `client-hub`.
        XCTAssertFalse(AdminVentaEnVivoCalculo.puedeOperar(rol: "PROMOTER"))
        XCTAssertFalse(AdminMetaCalculo.puedeCambiar(rol: "PROMOTER"))
        XCTAssertFalse(AdminListaEsperaCalculo.puedeAvisar(rol: "PROMOTER"))
        XCTAssertFalse(AdminCuponesCalculo.puedeAdministrar(rol: "PROMOTER"))
        XCTAssertFalse(AdminEquipoCalculo.puedeAdministrar(rol: "PROMOTER"))
        XCTAssertFalse(AdminCancelacionCalculo.puedeCancelar(rol: "PROMOTER", estado: "PENDING"))
    }

    func testAdministracionSiLoVe() {
        for rol in ["ADMIN", "SUPER_ADMIN"] {
            XCTAssertTrue(AdminVentaEnVivoCalculo.puedeOperar(rol: rol))
            XCTAssertTrue(AdminMetaCalculo.puedeCambiar(rol: rol))
            XCTAssertTrue(AdminListaEsperaCalculo.puedeAvisar(rol: rol))
            XCTAssertTrue(AdminCuponesCalculo.puedeAdministrar(rol: rol))
            XCTAssertTrue(AdminEquipoCalculo.puedeAdministrar(rol: rol))
        }
    }

    func testElEstadoDeCuentaUsaUnaRutaDelPortalDelPromotor() {
        XCTAssertTrue(PromotorEstadoCuentaCalculo.ruta("e1").hasPrefix("promoter/"))
        XCTAssertTrue(PromotorEstadoCuentaCalculo.rutaCsv("e1").hasPrefix("promoter/"))
    }
}
