import XCTest
@testable import BlackTicket

// Pruebas de la interfaz Admin: decodificación de `metrics/executive`, `metrics/events/sales-pace`,
// `admin/events`, `admin/orders` y `admin/orders/:id` con la forma que arman `metrics.service.ts` y
// `admin.service.ts` (cada muestra trae al menos un campo `null` y uno ausente), variación de los
// indicadores, clasificación de riesgo, etiquetas, consultas al API y lógica de lista.
// Solo se prueban tipos puros (nada de SwiftUI ni de red).

private func decodificarAdmin<T: Decodable>(_ tipo: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(tipo, from: Data(json.utf8))
}

private func instanteAdmin(_ iso: String) -> Date {
    ISO8601DateFormatter().date(from: iso) ?? Date(timeIntervalSince1970: 0)
}

/// Lo que responde `GET metrics/executive`: sin `averageTicketPrice` (ausente) y con `deltaPercent: null`
/// en los ingresos netos (el periodo anterior valió 0).
private let resumenEjecutivo = #"""
{
  "dateRange": {"from":"2026-12-12T06:00:00.000Z","to":"2026-12-13T02:30:00.000Z"},
  "kpis": {
    "grossRevenue": {"key":"grossRevenue","label":"Ingresos brutos","value":15200.5,"previousValue":20000,
                     "delta":-4799.5,"deltaPercent":-24,"unit":"mxn","currency":"MXN"},
    "netRevenue": {"key":"netRevenue","label":"Ingresos netos","value":14000,"previousValue":0,
                   "delta":14000,"deltaPercent":null,"unit":"mxn"},
    "ticketsSold": {"key":"ticketsSold","label":"Boletos vendidos","value":42,"previousValue":30,
                    "delta":12,"deltaPercent":40,"unit":"count"},
    "conversionRate": {"key":"conversionRate","label":"Pagos aprobados","value":92.5,"previousValue":90,
                       "delta":2.5,"deltaPercent":2.78,"unit":"percent"},
    "ordersCompleted": {"key":"ordersCompleted","label":"Órdenes completadas","value":18,"previousValue":18,
                        "delta":0,"deltaPercent":0,"unit":"count"}
  },
  "revenueByChannel": {"dimension":"channel","label":"Ingresos por canal","total":15200.5,"rows":[
    {"key":"TAQUILLA","label":"Taquilla","value":6200.5,"percentOfTotal":40.79},
    {"key":"WEB","label":"Web","value":9000,"percentOfTotal":59.21}
  ]},
  "projection": {"projectedGrossRevenue":15200.5,"projectedTicketsSold":42,"daysElapsed":1,"daysInPeriod":1},
  "series": [{"key":"revenue","label":"Ingresos","granularity":"hour","unit":"mxn","points":[
    {"bucket":"2026-12-12T10:00:00.000Z","value":3000},
    {"bucket":"2026-12-12T14:00:00.000Z","value":12200.5}
  ]}],
  "generatedAt": "2026-12-13T02:30:00.000Z"
}
"""#

/// Lo que responde `GET metrics/events/sales-pace`.
private let ritmoDeVentas = #"""
{
  "generatedAt": "2026-12-12T18:00:00.000Z",
  "events": [
    {"eventId":"evt_1","title":"Concierto A","status":"SCHEDULED","startsAt":"2026-12-20T03:00:00.000Z",
     "daysUntilEvent":8,"totalCapacity":500,"ticketsSold":50,"occupancyPercent":10,"remainingCapacity":450,
     "grossRevenue":12500,"actualPace":0.1,"expectedPace":0.45,"paceDelta":-0.35,"riskLevel":"critical"},
    {"eventId":"evt_2","title":"Obra B","status":"SCHEDULED","startsAt":"2026-12-25T03:00:00.000Z",
     "daysUntilEvent":13,"totalCapacity":300,"ticketsSold":150,"occupancyPercent":50,"remainingCapacity":150,
     "grossRevenue":30000,"actualPace":0.5,"expectedPace":0.4,"paceDelta":0.1,"riskLevel":"on_track"},
    {"eventId":"evt_3","title":"Sin boletos","status":"SCHEDULED","startsAt":null,
     "daysUntilEvent":0,"totalCapacity":0,"ticketsSold":0,"occupancyPercent":0,"remainingCapacity":0,
     "grossRevenue":0,"actualPace":0,"expectedPace":0.3,"paceDelta":-0.3,"riskLevel":"critical"},
    {"eventId":"evt_4","title":"Ya terminó","status":"COMPLETED","startsAt":"2026-12-01T03:00:00.000Z",
     "daysUntilEvent":0,"totalCapacity":200,"ticketsSold":20,"occupancyPercent":10,"remainingCapacity":180,
     "grossRevenue":4000,"actualPace":0.1,"expectedPace":1,"paceDelta":-0.9,"riskLevel":"critical"},
    {"title":"Sin id","status":"SCHEDULED"},
    {"eventId":"evt_5","title":"En riesgo","status":"LIVE","startsAt":"2026-12-12T03:00:00.000Z",
     "daysUntilEvent":0,"totalCapacity":200,"ticketsSold":60,"occupancyPercent":30,"remainingCapacity":140,
     "grossRevenue":9000,"actualPace":0.3,"expectedPace":0.5,"paceDelta":-0.2}
  ]
}
"""#

/// Lo que responde `GET admin/events`: un arreglo suelto con `venue` y `_count`.
private let eventosAdmin = #"""
[
  {"id":"evt_1","title":"Concierto A","status":"SCHEDULED","startsAt":"2026-12-20T03:00:00.000Z",
   "endsAt":"2026-12-20T07:00:00.000Z","totalCapacity":500,
   "venue":{"id":"v1","name":"Auditorio","city":"Puebla","capacity":2000},"_count":{"orders":12}},
  {"id":"evt_2","title":"Sin sede","status":"DRAFT","startsAt":null,"endsAt":null,"totalCapacity":null,
   "venue":null,"_count":{"orders":0}},
  {"id":"evt_3","title":"Sin conteo","status":"COMPLETED","startsAt":"2026-11-01T03:00:00.000Z",
   "venue":{"name":"Foro"}},
  {"title":"Sin id","status":"LIVE"},
  "esto no es un evento"
]
"""#

/// Lo que responde `GET admin/orders`: sobre con `data`, cursor, eco de filtros y avisos.
private let ordenesAdmin = #"""
{
  "data": [
    {"id":"ord_1","publicId":"BT-AB12CD","status":"COMPLETED","channel":"WEB","buyerEmail":"ana@example.com",
     "buyerName":"Ana López","createdAt":"2026-12-12T15:30:00.000Z","completedAt":"2026-12-12T15:31:00.000Z",
     "refundedAt":null,"event":{"id":"evt_1","title":"Concierto A","slug":"concierto-a"},
     "ticketCount":2,"refundCount":0,"expectedAmount":"720.00","expectedCurrency":"MXN",
     "chargedAmount":"720.00","chargedCurrency":"MXN","settlementDelta":"0.00","settlementMismatch":false,
     "payment":{"status":"COMPLETED","gateway":"BANORTE","processedAt":"2026-12-12T15:31:00.000Z"}},
    {"id":"ord_2","publicId":"BT-ZZ99YY","status":"PENDING_REFUND","channel":"TAQUILLA","buyerEmail":null,
     "buyerName":null,"createdAt":"2026-12-11T10:00:00.000Z","completedAt":null,"refundedAt":null,
     "event":null,"ticketCount":1,"refundCount":1,"expectedAmount":"300","expectedCurrency":"MXN",
     "chargedAmount":null,"chargedCurrency":null,"settlementDelta":null,"settlementMismatch":true,
     "payment":null},
    {"publicId":"BT-SINID","status":"FAILED"},
    {"id":"ord_3","status":"FAILED","expectedAmount":150.5}
  ],
  "nextCursor": "ord_3",
  "hasMore": true,
  "limit": 50,
  "filters": {"search":null,"status":null,"eventId":null,"from":null,"to":null},
  "warnings": ["La búsqueda por nombre no tiene índice: se limitó a los últimos 90 días."]
}
"""#

/// Lo que responde `GET admin/orders/:id`.
private let ordenDetalleAdmin = #"""
{
  "id":"ord_1","publicId":"BT-AB12CD","status":"PARTIALLY_REFUNDED","channel":"WEB",
  "subtotal":"600.00","fees":"90.00","discountAmount":"0.00","taxAmount":"30.00","totalAmount":"720.00",
  "commissionAmount":"36.00","currency":"MXN","paymentMethod":"CARD",
  "buyerName":"Ana López","buyerEmail":"ana@example.com","buyerPhone":null,
  "createdAt":"2026-12-12T15:30:00.000Z","completedAt":"2026-12-12T15:31:00.000Z","refundedAt":null,
  "event":{"id":"evt_1","title":"Concierto A","slug":"concierto-a"},
  "payment":{"id":"pay_1","gateway":"BANORTE","status":"COMPLETED","amount":"720.00","currency":"MXN",
             "method":"CARD","lastFourDigits":"4242","brand":"VISA","errorMessage":null,
             "processedAt":"2026-12-12T15:31:00.000Z"},
  "refunds":[
    {"id":"ref_1","amount":"100.00","status":"COMPLETED","reason":"CUSTOMER_REQUEST","notes":null,
     "requestedAt":"2026-12-13T10:00:00.000Z","processedAt":"2026-12-13T11:00:00.000Z"},
    {"id":"ref_2","amount":"50.00","status":"PENDING","reason":"DUPLICATE"}
  ],
  "items":[
    {"id":"it_1","quantity":2,"unitPrice":"300.00","unitFees":"45.00","subtotal":"600.00","buyerTypeName":null,
     "tickets":[
       {"id":"t1","code":"BT-T-0001","status":"SOLD","section":"Platea","row":"B","seatNumber":"12"},
       {"id":"t2","code":"BT-T-0002","status":"REFUNDED","section":null,"row":null,"seatNumber":null}
     ]}
  ]
}
"""#

private func evento(
    _ id: String, estado: String, inicia: String?, titulo: String = "Evento",
    recinto: String? = nil, ciudad: String? = nil
) -> AdminEvento {
    AdminEvento(
        id: id, titulo: titulo, estado: estado, inicia: inicia, termina: nil,
        recinto: recinto, ciudad: ciudad, aforo: nil, ordenesRegistradas: nil)
}

final class AdminTests: XCTestCase {

    private let ahora = instanteAdmin("2026-12-12T18:00:00Z")

    // MARK: GET metrics/executive

    func testResumenDecodificaKpisCanalesYSerie() throws {
        let r = try decodificarAdmin(AdminResumen.self, resumenEjecutivo)
        XCTAssertEqual(r.ingresosBrutos.valor, 15200.5, accuracy: 0.001)
        XCTAssertEqual(r.ingresosBrutos.anterior ?? -1, 20000, accuracy: 0.001)
        XCTAssertEqual(r.ingresosBrutos.deltaPorcentaje ?? 0, -24, accuracy: 0.001)
        XCTAssertEqual(r.boletos.enteroValor, 42)
        XCTAssertEqual(r.ordenes.enteroValor, 18)
        XCTAssertEqual(r.pagosAprobados?.unidad, AdminUnidad.porcentaje)
        XCTAssertFalse(r.sinVentas)
        // De mayor a menor, aunque el API los mande al revés.
        XCTAssertEqual(r.canales.map { $0.clave }, ["WEB", "TAQUILLA"])
        XCTAssertEqual(r.canales.first?.etiqueta, "Web")
        XCTAssertEqual(r.canales.first?.porcentaje ?? 0, 59.21, accuracy: 0.001)
        XCTAssertEqual(r.serie?.granularidad, "hour")
        XCTAssertEqual(r.serie?.puntos.count, 2)
        XCTAssertEqual(r.rango?.desde, "2026-12-12T06:00:00.000Z")
    }

    func testResumenConCampoAusenteYNulo() throws {
        let r = try decodificarAdmin(AdminResumen.self, resumenEjecutivo)
        // `averageTicketPrice` no vino: no se inventa.
        XCTAssertNil(r.ticketPromedio)
        // `deltaPercent: null` con periodo anterior en 0: sin referencia, no «infinito».
        XCTAssertNil(r.ingresosNetos?.deltaPorcentaje)
        XCTAssertEqual(r.ingresosNetos?.tendencia, AdminTendencia.sinReferencia)
        XCTAssertEqual(r.ingresosNetos?.tono, AdminTono.neutro)
        XCTAssertNil(r.ingresosNetos?.variacionTexto)
    }

    func testResumenSinIndicadoresDeVentasFalla() {
        let json = #"{"kpis":{"netRevenue":{"key":"netRevenue","value":1}},"series":[]}"#
        XCTAssertThrowsError(try decodificarAdmin(AdminResumen.self, json))
    }

    func testResumenSinVentas() throws {
        let json = #"""
        {"kpis":{"grossRevenue":{"value":0,"previousValue":100,"deltaPercent":-100,"unit":"mxn"},
                 "ticketsSold":{"value":0,"previousValue":2,"unit":"count"},
                 "ordersCompleted":{"value":0,"previousValue":1,"unit":"count"}},
         "revenueByChannel":null,"projection":null,"series":[]}
        """#
        let r = try decodificarAdmin(AdminResumen.self, json)
        XCTAssertTrue(r.sinVentas)
        XCTAssertTrue(r.canales.isEmpty)
        XCTAssertNil(r.proyeccion)
        XCTAssertNil(r.serie)
        // Sin `delta` del servidor se calcula: 0 - 2 = -2.
        XCTAssertEqual(r.boletos.delta ?? 0, -2, accuracy: 0.001)
        // Sin `deltaPercent` se calcula contra el anterior: (0 - 2) / 2 = -100 %.
        XCTAssertEqual(r.boletos.deltaPorcentaje ?? 0, -100, accuracy: 0.001)
    }

    func testProyeccionSoloEsExtrapolacionSiFaltanDias() throws {
        let r = try decodificarAdmin(AdminResumen.self, resumenEjecutivo)
        XCTAssertEqual(r.proyeccion?.esExtrapolacion, false)
        let json = #"{"projectedGrossRevenue":900,"projectedTicketsSold":9,"daysElapsed":3,"daysInPeriod":10}"#
        let p = try decodificarAdmin(AdminProyeccion.self, json)
        XCTAssertTrue(p.esExtrapolacion)
        XCTAssertEqual(p.boletos, 9)
    }

    // MARK: Variación de los indicadores

    func testVariacionSubeBajaIgualYSinReferencia() throws {
        let sube = try decodificarAdmin(AdminKpi.self, #"{"key":"a","value":150,"previousValue":100,"deltaPercent":50,"unit":"mxn"}"#)
        XCTAssertEqual(sube.tendencia, AdminTendencia.sube)
        XCTAssertEqual(sube.tono, AdminTono.exito)
        XCTAssertEqual(sube.variacionTexto, "50 %")

        let baja = try decodificarAdmin(AdminKpi.self, #"{"key":"a","value":76,"previousValue":100,"deltaPercent":-24,"unit":"mxn"}"#)
        XCTAssertEqual(baja.tendencia, AdminTendencia.baja)
        XCTAssertEqual(baja.tono, AdminTono.peligro)
        XCTAssertEqual(baja.variacionTexto, "24 %")

        let igual = try decodificarAdmin(AdminKpi.self, #"{"key":"a","value":10,"previousValue":10,"deltaPercent":0,"unit":"count"}"#)
        XCTAssertEqual(igual.tendencia, AdminTendencia.igual)
        XCTAssertEqual(igual.tono, AdminTono.neutro)
        XCTAssertEqual(igual.variacionTexto, "Igual")

        let nuevo = try decodificarAdmin(AdminKpi.self, #"{"key":"a","value":10,"previousValue":0,"deltaPercent":null,"unit":"count"}"#)
        XCTAssertEqual(nuevo.tendencia, AdminTendencia.sinReferencia)
    }

    func testVariacionCalculaElPorcentajeSiElServidorNoLoManda() throws {
        let k = try decodificarAdmin(AdminKpi.self, #"{"key":"a","value":15,"previousValue":10,"unit":"count"}"#)
        XCTAssertEqual(k.deltaPorcentaje ?? 0, 50, accuracy: 0.001)
        XCTAssertEqual(k.tendencia, AdminTendencia.sube)
    }

    func testVariacionDecimalesSoloEnCambiosChicos() {
        XCTAssertEqual(AdminFormato.variacion(-24), "24 %")
        XCTAssertEqual(AdminFormato.variacion(150), "150 %")
        let chico = AdminFormato.variacion(4.52)
        XCTAssertTrue(chico.hasPrefix("4.5") || chico.hasPrefix("4,5"), "salió \(chico)")
    }

    func testValorTextoSegunLaUnidad() throws {
        let r = try decodificarAdmin(AdminResumen.self, resumenEjecutivo)
        XCTAssertTrue(r.ingresosBrutos.valorTexto().contains("15,200.50"), r.ingresosBrutos.valorTexto())
        XCTAssertEqual(r.boletos.valorTexto(), "42")
        XCTAssertTrue((r.pagosAprobados?.valorTexto() ?? "").hasPrefix("92"))
        XCTAssertTrue((r.ingresosBrutos.anteriorTexto() ?? "").contains("20,000"))
        XCTAssertNil(try decodificarAdmin(AdminKpi.self, #"{"key":"a","value":1}"#).anteriorTexto())
    }

    // MARK: Periodos y consultas

    func testPeriodoEmpiezaALas0000DeMexico() {
        XCTAssertEqual(Formato.iso(AdminPeriodo.hoy.desde(ahora: ahora)), "2026-12-12T06:00:00.000Z")
        XCTAssertEqual(Formato.iso(AdminPeriodo.sieteDias.desde(ahora: ahora)), "2026-12-06T06:00:00.000Z")
        XCTAssertEqual(Formato.iso(AdminPeriodo.treintaDias.desde(ahora: ahora)), "2026-11-13T06:00:00.000Z")
    }

    func testConsultaDeResumenLlevaDesdeYHasta() {
        let q = AdminConsultas.resumen(periodo: .hoy, ahora: ahora)
        let desde: String? = q["from"] ?? nil
        let hasta: String? = q["to"] ?? nil
        XCTAssertEqual(desde, "2026-12-12T06:00:00.000Z")
        XCTAssertEqual(hasta, "2026-12-12T18:00:00.000Z")
    }

    func testConsultasDeRitmo() {
        let proximos: String? = AdminConsultas.ritmoProximos(ahora: ahora)["from"] ?? nil
        XCTAssertEqual(proximos, "2026-12-12T06:00:00.000Z")
        let reciente: String? = AdminConsultas.ritmoReciente(ahora: ahora)["from"] ?? nil
        XCTAssertEqual(reciente, "2026-11-12T18:00:00.000Z")
    }

    func testConsultaDeOrdenes() {
        let simple = AdminConsultas.ordenes(consulta: AdminOrdenesConsulta(), cursor: nil)
        XCTAssertEqual(simple.count, 1)
        let limite: String? = simple["limit"] ?? nil
        XCTAssertEqual(limite, "50")

        let completa = AdminConsultas.ordenes(
            consulta: AdminOrdenesConsulta(texto: "ana", filtro: .completadas), cursor: "ord_9", limite: 20)
        let busqueda: String? = completa["search"] ?? nil
        let estado: String? = completa["status"] ?? nil
        let cursor: String? = completa["cursor"] ?? nil
        let limiteCompleta: String? = completa["limit"] ?? nil
        XCTAssertEqual(busqueda, "ana")
        XCTAssertEqual(estado, "COMPLETED")
        XCTAssertEqual(cursor, "ord_9")
        XCTAssertEqual(limiteCompleta, "20")
    }

    func testRutaDeOrdenEscapaElId() {
        XCTAssertEqual(AdminConsultas.rutaOrden(id: "ord_1"), "admin/orders/ord_1")
        XCTAssertEqual(AdminConsultas.rutaOrden(id: "a b/c"), "admin/orders/a%20b%2Fc")
    }

    func testFiltrosDeEstadoSeTraducenAlApi() {
        XCTAssertNil(AdminFiltroEstado.todas.estadoApi)
        XCTAssertEqual(AdminFiltroEstado.completadas.estadoApi, "COMPLETED")
        XCTAssertEqual(AdminFiltroEstado.pendientes.estadoApi, "PENDING")
        XCTAssertEqual(AdminFiltroEstado.fallidas.estadoApi, "FAILED")
        XCTAssertEqual(AdminFiltroEstado.canceladas.estadoApi, "CANCELLED")
        XCTAssertEqual(AdminFiltroEstado.reembolsadas.estadoApi, "REFUNDED")
        XCTAssertEqual(AdminFiltroEstado.reembolsoParcial.estadoApi, "PARTIALLY_REFUNDED")
        XCTAssertEqual(AdminFiltroEstado.porReembolsar.estadoApi, "PENDING_REFUND")
        XCTAssertEqual(AdminFiltroEstado.allCases.count, 8)
    }

    // MARK: GET metrics/events/sales-pace

    func testRitmoDecodificaYSaltaElQueNoTraeId() throws {
        let ritmo = try decodificarAdmin(AdminRitmo.self, ritmoDeVentas)
        XCTAssertEqual(ritmo.eventos.map { $0.id }, ["evt_1", "evt_2", "evt_3", "evt_4", "evt_5"])
        let a = ritmo.eventos[0]
        XCTAssertEqual(a.titulo, "Concierto A")
        XCTAssertEqual(a.capacidad, 500)
        XCTAssertEqual(a.vendidos, 50)
        XCTAssertEqual(a.disponibles, 450)
        XCTAssertEqual(a.ocupacion, 10, accuracy: 0.001)
        XCTAssertEqual(a.ritmoEsperado, 0.45, accuracy: 0.001)
        XCTAssertEqual(a.riesgo, AdminNivelRiesgo.enRiesgo)
        XCTAssertEqual(a.avance, 0.1, accuracy: 0.001)
        // `startsAt: null`: el evento sigue, sin fecha.
        XCTAssertNil(ritmo.eventos[2].inicia)
    }

    func testRiesgoSeCalculaSiElServidorNoLoManda() throws {
        let ritmo = try decodificarAdmin(AdminRitmo.self, ritmoDeVentas)
        let sinRiesgo = ritmo.eventos[4]
        XCTAssertEqual(sinRiesgo.id, "evt_5")
        // `paceDelta` = -0.2 y sin `riskLevel`: 20 puntos abajo, hay que vigilarlo.
        XCTAssertEqual(sinRiesgo.riesgo, AdminNivelRiesgo.vigilar)
    }

    func testUmbralesDeRiesgo() {
        XCTAssertEqual(AdminNivelRiesgo.desde(diferencia: -0.30), AdminNivelRiesgo.enRiesgo)
        XCTAssertEqual(AdminNivelRiesgo.desde(diferencia: -0.29), AdminNivelRiesgo.vigilar)
        XCTAssertEqual(AdminNivelRiesgo.desde(diferencia: -0.10), AdminNivelRiesgo.vigilar)
        XCTAssertEqual(AdminNivelRiesgo.desde(diferencia: -0.09), AdminNivelRiesgo.alCorriente)
        XCTAssertEqual(AdminNivelRiesgo.desde(diferencia: 0.30), AdminNivelRiesgo.alCorriente)
    }

    func testLaDiferenciaMandaSobreLaPalabraDelServidor() {
        XCTAssertEqual(AdminNivelRiesgo(servidor: "critical", diferencia: 0.5), AdminNivelRiesgo.alCorriente)
        XCTAssertEqual(AdminNivelRiesgo(servidor: "on_track", diferencia: -0.3), AdminNivelRiesgo.enRiesgo)
        // Sin la diferencia queda la palabra: «critical» son 30 puntos abajo y «at_risk», 10.
        XCTAssertEqual(AdminNivelRiesgo(servidor: "critical", diferencia: nil), AdminNivelRiesgo.enRiesgo)
        XCTAssertEqual(AdminNivelRiesgo(servidor: "at_risk", diferencia: nil), AdminNivelRiesgo.vigilar)
        XCTAssertEqual(AdminNivelRiesgo(servidor: nil, diferencia: nil), AdminNivelRiesgo.alCorriente)
    }

    func testRiesgoTonosAlertasYForma() {
        XCTAssertTrue(AdminNivelRiesgo.critico.esAlerta)
        XCTAssertTrue(AdminNivelRiesgo.enRiesgo.esAlerta)
        XCTAssertFalse(AdminNivelRiesgo.vigilar.esAlerta)
        XCTAssertFalse(AdminNivelRiesgo.alCorriente.esAlerta)
        XCTAssertEqual(AdminNivelRiesgo.alCorriente.tono, AdminTono.exito)
        XCTAssertEqual(AdminNivelRiesgo.vigilar.tono, AdminTono.aviso)
        XCTAssertEqual(AdminNivelRiesgo.critico.tono, AdminTono.peligro)
        // Cada nivel tiene su propio ícono: el color solo no basta.
        let iconos: Set<String> = [
            AdminNivelRiesgo.alCorriente.icono, AdminNivelRiesgo.vigilar.icono,
            AdminNivelRiesgo.enRiesgo.icono, AdminNivelRiesgo.critico.icono,
        ]
        XCTAssertEqual(iconos.count, 4)
    }

    func testEventosEnAlertaVanDelMasAtrasadoAlMenosYSinBoletosNoCuentan() throws {
        let ritmo = try decodificarAdmin(AdminRitmo.self, ritmoDeVentas)
        // evt_1 va 35 puntos abajo. evt_5 va 20 abajo: se vigila, no es alerta. evt_2 va bien, evt_3 no tiene boletos y evt_4 ya terminó.
        XCTAssertEqual(AdminRitmoLogica.eventosEnAlerta(ritmo.eventos).map { $0.id }, ["evt_1"])
        // Con evt_5 a 50 puntos abajo hay dos alertas y va primero la que está más lejos.
        let peor = try decodificarAdmin(
            AdminRitmo.self, ritmoDeVentas.replacingOccurrences(of: "\"paceDelta\":-0.2}", with: "\"paceDelta\":-0.5}"))
        XCTAssertEqual(AdminRitmoLogica.eventosEnAlerta(peor.eventos).map { $0.id }, ["evt_5", "evt_1"])
        let sinBoletos = ritmo.eventos[2]
        XCTAssertFalse(sinBoletos.enAlerta)
        XCTAssertTrue(ritmo.eventos[3].terminado)
    }

    func testProximosQuitaLosTerminados() throws {
        let ritmo = try decodificarAdmin(AdminRitmo.self, ritmoDeVentas)
        let proximos = AdminRitmoLogica.proximos(ritmo.eventos)
        XCTAssertEqual(proximos.map { $0.id }, ["evt_1", "evt_2", "evt_3", "evt_5"])
    }

    // MARK: Serie de la gráfica

    func testHoraDelBucket() {
        XCTAssertEqual(AdminSerieLogica.hora(deBucket: "2026-12-12T14:00:00.000Z"), 14)
        XCTAssertEqual(AdminSerieLogica.hora(deBucket: "2026-12-12T00:00:00.000Z"), 0)
        XCTAssertNil(AdminSerieLogica.hora(deBucket: "2026-12-12"))
        XCTAssertNil(AdminSerieLogica.hora(deBucket: ""))
        XCTAssertNil(AdminSerieLogica.hora(deBucket: "2026-12-12T25:00:00.000Z"))
    }

    func testEtiquetaDeHora() {
        XCTAssertEqual(AdminSerieLogica.etiquetaHora(0), "12 a. m.")
        XCTAssertEqual(AdminSerieLogica.etiquetaHora(9), "9 a. m.")
        XCTAssertEqual(AdminSerieLogica.etiquetaHora(12), "12 p. m.")
        XCTAssertEqual(AdminSerieLogica.etiquetaHora(13), "1 p. m.")
        XCTAssertEqual(AdminSerieLogica.etiquetaHora(23), "11 p. m.")
    }

    func testSerieHorariaSeRellenaHastaLaHoraActual() throws {
        let r = try decodificarAdmin(AdminResumen.self, resumenEjecutivo)
        // generatedAt 02:30Z = 20:30 en México: de las 0 a las 20 h son 21 barras.
        let puntos = AdminSerieLogica.puntos(de: r.serie, rango: r.rango, generadoEn: r.generadoEn)
        XCTAssertEqual(puntos.count, 21)
        XCTAssertEqual(puntos[10].valor, 3000, accuracy: 0.001)
        XCTAssertEqual(puntos[14].valor, 12200.5, accuracy: 0.001)
        XCTAssertEqual(puntos[11].valor, 0, accuracy: 0.001)
        XCTAssertEqual(puntos.first?.etiqueta, "12 a. m.")
        XCTAssertEqual(puntos.last?.esUltimo, true)
        XCTAssertEqual(puntos.filter { $0.esUltimo }.count, 1)
    }

    func testSerieDiariaSeRellenaDiaPorDia() {
        let serie = AdminSerie(
            clave: "revenue", granularidad: "day",
            puntos: [
                AdminPuntoSerie(bucket: "2026-12-10", valor: 100),
                AdminPuntoSerie(bucket: "2026-12-12", valor: 300),
            ])
        let rango = AdminRango(desde: "2026-12-10T06:00:00.000Z", hasta: "2026-12-12T18:00:00.000Z")
        let puntos = AdminSerieLogica.puntos(de: serie, rango: rango, generadoEn: nil)
        XCTAssertEqual(puntos.map { $0.valor }, [100, 0, 300])
        XCTAssertEqual(puntos.map { $0.id }, [0, 1, 2])
    }

    func testSerieSinDatosNoDibujaNada() {
        XCTAssertTrue(AdminSerieLogica.puntos(de: nil, rango: nil, generadoEn: nil).isEmpty)
    }

    // MARK: GET admin/events

    func testEventosDecodificaYSaltaLosDanados() throws {
        let lista = try decodificarAdmin(AdminListaEventos.self, eventosAdmin).eventos
        XCTAssertEqual(lista.map { $0.id }, ["evt_1", "evt_2", "evt_3"])
        let a = lista[0]
        XCTAssertEqual(a.titulo, "Concierto A")
        XCTAssertEqual(a.recinto, "Auditorio")
        XCTAssertEqual(a.ciudad, "Puebla")
        XCTAssertEqual(a.aforo, 500)
        XCTAssertEqual(a.ordenesRegistradas, 12)
        // `venue: null`, `totalCapacity: null` y fechas nulas.
        let b = lista[1]
        XCTAssertNil(b.recinto)
        XCTAssertNil(b.aforo)
        XCTAssertNil(b.inicia)
        XCTAssertEqual(b.ordenesRegistradas, 0)
        // Sin `_count` ni `endsAt`: ausentes.
        let c = lista[2]
        XCTAssertNil(c.ordenesRegistradas)
        XCTAssertNil(c.termina)
        XCTAssertEqual(c.recinto, "Foro")
        XCTAssertNil(c.ciudad)
    }

    func testEventosAceptaElSobreConData() throws {
        let json = #"{"data":[{"id":"evt_1","title":"A","status":"LIVE"}]}"#
        let lista = try decodificarAdmin(AdminListaEventos.self, json).eventos
        XCTAssertEqual(lista.map { $0.id }, ["evt_1"])
    }

    func testEventosVacio() throws {
        XCTAssertTrue(try decodificarAdmin(AdminListaEventos.self, "[]").eventos.isEmpty)
    }

    func testEventoEsProximo() {
        XCTAssertTrue(AdminEventosLogica.esProximo(evento("1", estado: "LIVE", inicia: "2026-12-01T03:00:00Z"), ahora: ahora))
        XCTAssertFalse(AdminEventosLogica.esProximo(evento("2", estado: "COMPLETED", inicia: "2026-12-30T03:00:00Z"), ahora: ahora))
        XCTAssertFalse(AdminEventosLogica.esProximo(evento("3", estado: "CANCELLED", inicia: "2026-12-30T03:00:00Z"), ahora: ahora))
        // Anoche a las 9 p. m. en México: ya pasó.
        XCTAssertFalse(AdminEventosLogica.esProximo(evento("4", estado: "SCHEDULED", inicia: "2026-12-12T03:00:00Z"), ahora: ahora))
        XCTAssertTrue(AdminEventosLogica.esProximo(evento("5", estado: "SCHEDULED", inicia: "2026-12-13T03:00:00Z"), ahora: ahora))
        // Sin fecha todavía: se espera.
        XCTAssertTrue(AdminEventosLogica.esProximo(evento("6", estado: "DRAFT", inicia: nil), ahora: ahora))
    }

    func testEventosVisiblesOrdenanYFiltran() {
        let todos: [AdminEvento] = [
            evento("a", estado: "SCHEDULED", inicia: "2026-12-20T03:00:00Z", titulo: "Gala", recinto: "Auditorio", ciudad: "Puebla"),
            evento("b", estado: "SCHEDULED", inicia: "2026-12-13T03:00:00Z", titulo: "Obra", recinto: "Teatro"),
            evento("c", estado: "LIVE", inicia: "2026-12-01T03:00:00Z", titulo: "Festival"),
            evento("d", estado: "COMPLETED", inicia: "2026-11-01T03:00:00Z"),
            evento("e", estado: "CANCELLED", inicia: "2026-11-20T03:00:00Z"),
            evento("f", estado: "SCHEDULED", inicia: "2026-12-11T03:00:00Z"),
        ]
        let proximos = AdminEventosLogica.visibles(todos, proximos: true, texto: "", ahora: ahora)
        XCTAssertEqual(proximos.map { $0.id }, ["c", "b", "a"])
        let anteriores = AdminEventosLogica.visibles(todos, proximos: false, texto: "", ahora: ahora)
        XCTAssertEqual(anteriores.map { $0.id }, ["f", "e", "d"])
        // Sin importar mayúsculas ni acentos, y también por recinto o ciudad.
        XCTAssertEqual(AdminEventosLogica.visibles(todos, proximos: true, texto: "PUEBLÁ", ahora: ahora).map { $0.id }, ["a"])
        XCTAssertEqual(AdminEventosLogica.visibles(todos, proximos: true, texto: "teatro", ahora: ahora).map { $0.id }, ["b"])
        XCTAssertTrue(AdminEventosLogica.visibles(todos, proximos: true, texto: "zzz", ahora: ahora).isEmpty)
    }

    func testFichaUneListaYRitmo() throws {
        let lista = try decodificarAdmin(AdminListaEventos.self, eventosAdmin).eventos
        let ritmo = try decodificarAdmin(AdminRitmo.self, ritmoDeVentas).eventos

        let completa = AdminEventoFicha.combinar(evento: lista[0], ritmo: ritmo[0])
        XCTAssertEqual(completa?.id, "evt_1")
        XCTAssertEqual(completa?.recinto, "Auditorio")
        XCTAssertEqual(completa?.vendidos, 50)
        XCTAssertEqual(completa?.capacidad, 500)
        XCTAssertEqual(completa?.capacidadEsDeVenta, true)
        XCTAssertEqual(completa?.riesgo, AdminNivelRiesgo.enRiesgo)
        XCTAssertEqual(completa?.tieneVentas, true)
        XCTAssertEqual(completa?.ordenesRegistradas, 12)

        // Sin ritmo: solo lo de la lista y sin cifras de venta.
        let soloLista = AdminEventoFicha.combinar(evento: lista[0], ritmo: nil)
        XCTAssertEqual(soloLista?.tieneVentas, false)
        XCTAssertEqual(soloLista?.capacidad, 500)
        XCTAssertEqual(soloLista?.capacidadEsDeVenta, false)
        XCTAssertNil(soloLista?.riesgo)

        // Sin lista (viene de «Hoy»): título y fecha salen del ritmo.
        let soloRitmo = AdminEventoFicha.combinar(evento: nil, ritmo: ritmo[1])
        XCTAssertEqual(soloRitmo?.titulo, "Obra B")
        XCTAssertNil(soloRitmo?.recinto)
        XCTAssertEqual(soloRitmo?.riesgo, AdminNivelRiesgo.alCorriente)

        // Sin boletos a la venta no hay ritmo que medir: no se enseña riesgo.
        let sinBoletos = AdminEventoFicha.combinar(evento: nil, ritmo: ritmo[2])
        XCTAssertNil(sinBoletos?.riesgo)

        XCTAssertNil(AdminEventoFicha.combinar(evento: nil, ritmo: nil))
    }

    // MARK: GET admin/orders

    func testOrdenesDecodificaSobreConNulosYFaltantes() throws {
        let pagina = try decodificarAdmin(AdminOrdenesPagina.self, ordenesAdmin)
        // La que no trae `id` se salta.
        XCTAssertEqual(pagina.filas.map { $0.id }, ["ord_1", "ord_2", "ord_3"])
        XCTAssertEqual(pagina.siguienteCursor, "ord_3")
        XCTAssertTrue(pagina.hayMas)
        XCTAssertEqual(pagina.limite, 50)
        XCTAssertEqual(pagina.avisos.count, 1)
        XCTAssertNil(pagina.eco?.busqueda)
        XCTAssertNil(pagina.eco?.estado)

        let a = pagina.filas[0]
        XCTAssertEqual(a.folio, "BT-AB12CD")
        XCTAssertEqual(a.titulo, "Ana López")
        XCTAssertEqual(a.evento, "Concierto A")
        XCTAssertEqual(a.eventoId, "evt_1")
        XCTAssertEqual(a.boletos, 2)
        // Los importes llegan como texto («720.00») y son pesos.
        XCTAssertEqual(a.esperado, 720, accuracy: 0.001)
        XCTAssertEqual(a.cobrado ?? -1, 720, accuracy: 0.001)
        XCTAssertFalse(a.descuadre)
        XCTAssertEqual(a.pasarela, "BANORTE")
        XCTAssertEqual(a.estadoPago, "COMPLETED")
        XCTAssertNotNil(a.completada)
        XCTAssertFalse(a.requiereAccion)
    }

    func testOrdenConCamposNulosSeLeeSinInventar() throws {
        let pagina = try decodificarAdmin(AdminOrdenesPagina.self, ordenesAdmin)
        let b = pagina.filas[1]
        XCTAssertNil(b.correo)
        XCTAssertNil(b.comprador)
        XCTAssertNil(b.evento)
        XCTAssertNil(b.cobrado)
        XCTAssertNil(b.pasarela)
        XCTAssertTrue(b.descuadre)
        XCTAssertTrue(b.requiereAccion)
        // Sin nombre ni correo, el título es el folio.
        XCTAssertEqual(b.titulo, "BT-ZZ99YY")
        XCTAssertEqual(b.esperado, 300, accuracy: 0.001)

        let c = pagina.filas[2]
        // Sin `publicId` el folio es el id; el importe puede venir como número; moneda por omisión.
        XCTAssertEqual(c.folio, "ord_3")
        XCTAssertEqual(c.esperado, 150.5, accuracy: 0.001)
        XCTAssertEqual(c.moneda, "MXN")
        XCTAssertEqual(c.boletos, 0)
        XCTAssertTrue(c.requiereAccion)
    }

    func testOrdenesAceptaArregloSuelto() throws {
        let json = #"[{"id":"ord_1","publicId":"BT-1","status":"COMPLETED","expectedAmount":"10.00"}]"#
        let pagina = try decodificarAdmin(AdminOrdenesPagina.self, json)
        XCTAssertEqual(pagina.filas.count, 1)
        XCTAssertFalse(pagina.hayMas)
        XCTAssertNil(pagina.siguienteCursor)
        XCTAssertTrue(pagina.avisos.isEmpty)
    }

    func testPaginaDiceSiElServidorAtendioLaBusqueda() throws {
        let sinFiltros = try decodificarAdmin(AdminOrdenesPagina.self, ordenesAdmin)
        XCTAssertTrue(sinFiltros.atiende(AdminOrdenesConsulta()))
        // El servidor no repitió la búsqueda: la ignoró.
        XCTAssertFalse(sinFiltros.atiende(AdminOrdenesConsulta(texto: "ana", filtro: .todas)))
        XCTAssertFalse(sinFiltros.atiende(AdminOrdenesConsulta(texto: "", filtro: .completadas)))

        let json = #"""
        {"data":[],"nextCursor":null,"hasMore":false,"limit":50,
         "filters":{"search":"ana","status":"COMPLETED"},"warnings":[]}
        """#
        let atendida = try decodificarAdmin(AdminOrdenesPagina.self, json)
        XCTAssertTrue(atendida.atiende(AdminOrdenesConsulta(texto: "ana", filtro: .completadas)))
        XCTAssertFalse(atendida.atiende(AdminOrdenesConsulta(texto: "luis", filtro: .completadas)))
        XCTAssertFalse(atendida.hayMas)
    }

    func testFusionarNoRepiteOrdenes() throws {
        let filas = try decodificarAdmin(AdminOrdenesPagina.self, ordenesAdmin).filas
        let primera = Array(filas.prefix(2))
        let segunda = Array(filas.suffix(2))
        let union = AdminOrdenesLogica.fusionar(existentes: primera, nuevas: segunda)
        XCTAssertEqual(union.filas.map { $0.id }, ["ord_1", "ord_2", "ord_3"])
        XCTAssertEqual(union.agregadas, 1)
        // Una página que repite lo mismo no agrega nada: el servidor ignoró el cursor.
        let repetida = AdminOrdenesLogica.fusionar(existentes: union.filas, nuevas: primera)
        XCTAssertEqual(repetida.agregadas, 0)
        XCTAssertEqual(repetida.filas.count, 3)
    }

    func testFiltrarOrdenesEnLocal() throws {
        let filas = try decodificarAdmin(AdminOrdenesPagina.self, ordenesAdmin).filas
        func ids(_ consulta: AdminOrdenesConsulta) -> [String] {
            AdminOrdenesLogica.filtrar(filas, consulta: consulta).map { $0.id }
        }
        XCTAssertEqual(ids(AdminOrdenesConsulta()), ["ord_1", "ord_2", "ord_3"])
        XCTAssertEqual(ids(AdminOrdenesConsulta(texto: "lopez", filtro: .todas)), ["ord_1"])
        XCTAssertEqual(ids(AdminOrdenesConsulta(texto: "ab12", filtro: .todas)), ["ord_1"])
        XCTAssertEqual(ids(AdminOrdenesConsulta(texto: "ANA@EXAMPLE", filtro: .todas)), ["ord_1"])
        XCTAssertEqual(ids(AdminOrdenesConsulta(texto: "concierto", filtro: .todas)), ["ord_1"])
        XCTAssertEqual(ids(AdminOrdenesConsulta(texto: "ord_2", filtro: .todas)), ["ord_2"])
        XCTAssertEqual(ids(AdminOrdenesConsulta(texto: "", filtro: .porReembolsar)), ["ord_2"])
        XCTAssertEqual(ids(AdminOrdenesConsulta(texto: "", filtro: .fallidas)), ["ord_3"])
        XCTAssertEqual(ids(AdminOrdenesConsulta(texto: "ana", filtro: .fallidas)), [])
        XCTAssertTrue(AdminOrdenesConsulta().esVacia)
        XCTAssertFalse(AdminOrdenesConsulta(texto: "", filtro: .fallidas).esVacia)
    }

    // MARK: GET admin/orders/:id

    func testDetalleDeOrdenDecodifica() throws {
        let d = try decodificarAdmin(AdminOrdenDetalle.self, ordenDetalleAdmin)
        XCTAssertEqual(d.id, "ord_1")
        XCTAssertEqual(d.folio, "BT-AB12CD")
        XCTAssertEqual(d.estado, "PARTIALLY_REFUNDED")
        XCTAssertEqual(d.subtotal ?? -1, 600, accuracy: 0.001)
        XCTAssertEqual(d.cargos ?? -1, 90, accuracy: 0.001)
        XCTAssertEqual(d.descuento ?? -1, 0, accuracy: 0.001)
        XCTAssertEqual(d.impuestos ?? -1, 30, accuracy: 0.001)
        XCTAssertEqual(d.total ?? -1, 720, accuracy: 0.001)
        XCTAssertEqual(d.moneda, "MXN")
        XCTAssertEqual(d.evento, "Concierto A")
        // `buyerPhone: null` y `refundedAt: null`.
        XCTAssertNil(d.telefono)
        XCTAssertNil(d.reembolsada)
        XCTAssertNotNil(d.completada)
    }

    func testDetalleDePagoYTarjeta() throws {
        let d = try decodificarAdmin(AdminOrdenDetalle.self, ordenDetalleAdmin)
        XCTAssertEqual(d.pago?.pasarela, "BANORTE")
        XCTAssertEqual(d.pago?.monto ?? -1, 720, accuracy: 0.001)
        XCTAssertEqual(d.pago?.tarjeta, "VISA ···· 4242")
        XCTAssertNil(d.pago?.error)
    }

    func testDetalleDeBoletosYReembolsos() throws {
        let d = try decodificarAdmin(AdminOrdenDetalle.self, ordenDetalleAdmin)
        XCTAssertEqual(d.partidas.count, 1)
        XCTAssertEqual(d.cantidadBoletos, 2)
        XCTAssertEqual(d.boletos.count, 2)
        XCTAssertEqual(d.boletos[0].lugar, "Platea · Fila B · Asiento 12")
        XCTAssertEqual(d.boletos[1].lugar, "Entrada general")
        XCTAssertEqual(d.reembolsos.count, 2)
        // Solo cuentan los reembolsos ya hechos (100 de 150).
        XCTAssertEqual(d.reembolsado, 100, accuracy: 0.001)
        XCTAssertNil(d.reembolsos[0].notas)
        XCTAssertEqual(d.reembolsos[1].motivo, "DUPLICATE")
    }

    func testDetalleSinIdFalla() {
        XCTAssertThrowsError(try decodificarAdmin(AdminOrdenDetalle.self, #"{"publicId":"BT-1"}"#))
    }

    func testDetalleMinimoNoInventaNada() throws {
        let d = try decodificarAdmin(AdminOrdenDetalle.self, #"{"id":"ord_9","status":"PENDING","payment":null,"items":null}"#)
        XCTAssertEqual(d.folio, "ord_9")
        XCTAssertNil(d.pago)
        XCTAssertNil(d.total)
        XCTAssertTrue(d.partidas.isEmpty)
        XCTAssertTrue(d.reembolsos.isEmpty)
        XCTAssertEqual(d.reembolsado, 0, accuracy: 0.001)
        XCTAssertEqual(d.moneda, "MXN")
    }

    // MARK: Etiquetas

    func testEtiquetasDeOrden() {
        XCTAssertEqual(AdminEtiquetas.estadoOrden("COMPLETED"), "Completada")
        XCTAssertEqual(AdminEtiquetas.estadoOrden("PENDING"), "Pendiente de pago")
        XCTAssertEqual(AdminEtiquetas.estadoOrden("FAILED"), "Pago fallido")
        // El mismo texto y color que la web; la forma corta es solo la del filtro.
        XCTAssertEqual(AdminEtiquetas.estadoOrden("PENDING_REFUND"), "Cobrado sin boleto, por reembolsar")
        XCTAssertEqual(AdminFiltroEstado.porReembolsar.titulo, "Sin boleto")
        XCTAssertEqual(AdminEtiquetas.tonoOrden("PENDING_REFUND"), .peligro)
        XCTAssertEqual(AdminEtiquetas.estadoOrden("PARTIALLY_REFUNDED"), "Reembolso parcial")
        XCTAssertEqual(AdminEtiquetas.estadoOrden("completed"), "Completada")
        XCTAssertEqual(AdminEtiquetas.estadoOrden(nil), "Sin estado")
        // Un estado nuevo del API no se enseña en mayúsculas con guiones bajos.
        XCTAssertEqual(AdminEtiquetas.estadoOrden("UNDER_REVIEW"), "Under review")
    }

    func testTonosDeOrden() {
        XCTAssertEqual(AdminEtiquetas.tonoOrden("COMPLETED"), AdminTono.exito)
        XCTAssertEqual(AdminEtiquetas.tonoOrden("PENDING"), AdminTono.aviso)
        XCTAssertEqual(AdminEtiquetas.tonoOrden("FAILED"), AdminTono.peligro)
        XCTAssertEqual(AdminEtiquetas.tonoOrden("CANCELLED"), AdminTono.neutro)
        XCTAssertTrue(AdminEtiquetas.ordenRequiereAccion("PENDING_REFUND"))
        XCTAssertTrue(AdminEtiquetas.ordenRequiereAccion("FAILED"))
        XCTAssertFalse(AdminEtiquetas.ordenRequiereAccion("COMPLETED"))
        XCTAssertFalse(AdminEtiquetas.ordenRequiereAccion(nil))
    }

    func testEtiquetasDeCanalEventoBoletoYPago() {
        XCTAssertEqual(AdminEtiquetas.canal("TAQUILLA"), "Taquilla")
        XCTAssertEqual(AdminEtiquetas.canal("MOBILE"), "App")
        XCTAssertEqual(AdminEtiquetas.canal(nil), "Sin canal")
        XCTAssertEqual(AdminEtiquetas.estadoEvento("LIVE"), "En curso")
        XCTAssertEqual(AdminEtiquetas.estadoEvento("COMPLETED"), "Terminado")
        XCTAssertEqual(AdminEtiquetas.tonoEvento("CANCELLED"), AdminTono.peligro)
        XCTAssertEqual(AdminEtiquetas.estadoBoleto("USED"), "Ya entró")
        XCTAssertEqual(AdminEtiquetas.estadoBoleto("SOLD"), "Válido")
        XCTAssertEqual(AdminEtiquetas.estadoPago("FAILED"), "Rechazado")
        XCTAssertEqual(AdminEtiquetas.tonoPago("COMPLETED"), AdminTono.exito)
        XCTAssertEqual(AdminEtiquetas.pasarela("BANORTE"), "Banorte")
        XCTAssertEqual(AdminEtiquetas.metodoPago("APPLE_PAY"), "Apple Pay")
        XCTAssertEqual(AdminEtiquetas.motivoReembolso("CUSTOMER_REQUEST"), "Lo pidió el cliente")
        XCTAssertEqual(AdminEtiquetas.estadoReembolso("COMPLETED"), "Hecho")
        XCTAssertEqual(AdminEtiquetas.humanizar("PENDING_REVIEW"), "Pending review")
        XCTAssertEqual(AdminEtiquetas.humanizar("  "), "Sin dato")
    }

    // MARK: Formatos

    func testImporteEnPesosYOtraMoneda() {
        XCTAssertTrue(AdminFormato.importe(1234.5, moneda: "MXN").contains("1,234.50"))
        XCTAssertFalse(AdminFormato.importe(1234.5, moneda: "MXN").contains("MXN"))
        XCTAssertFalse(AdminFormato.importe(1234.5, moneda: nil).contains("USD"))
        XCTAssertTrue(AdminFormato.importe(120, moneda: "usd").hasSuffix(" USD"))
    }

    func testTextosCortos() {
        XCTAssertEqual(AdminFormato.boletos(1), "1 boleto")
        XCTAssertEqual(AdminFormato.boletos(0), "0 boletos")
        XCTAssertEqual(AdminFormato.boletos(1234), "1,234 boletos")
        XCTAssertEqual(AdminFormato.cuandoEmpieza(dias: 0), "hoy")
        XCTAssertEqual(AdminFormato.cuandoEmpieza(dias: 1), "mañana")
        XCTAssertEqual(AdminFormato.cuandoEmpieza(dias: 5), "en 5 días")
        XCTAssertEqual(AdminFormato.fraccion(0.4), "40 %")
    }

    func testFechasNoValidasDevuelvenNil() {
        XCTAssertNil(AdminFormato.fechaHora(nil))
        XCTAssertNil(AdminFormato.fechaHora("esto no es una fecha"))
        XCTAssertNotNil(AdminFormato.fechaHora("2026-12-12T18:00:00.000Z"))
        XCTAssertNil(AdminFormato.diaYMes(nil))
        XCTAssertEqual(AdminFormato.diaYMes("2026-12-12T18:00:00.000Z")?.dia, "12")
    }

    // MARK: Búsqueda y errores

    func testBusquedaIgnoraMayusculasYAcentos() {
        XCTAssertTrue(AdminTexto.coincide("Árbol Gráfico", "arbol"))
        XCTAssertTrue(AdminTexto.coincide("Ana López", "  LOPEZ "))
        XCTAssertFalse(AdminTexto.coincide("Ana", "luis"))
        XCTAssertFalse(AdminTexto.coincide(nil, "x"))
        XCTAssertTrue(AdminTexto.coincide("cualquier cosa", ""))
    }

    func testErroresSeExplicanEnEspanol() {
        let sinOrganizacion = ApiError.desde(
            codigo: 400, cuerpo: Data(#"{"message":"organizationId is required"}"#.utf8))
        XCTAssertEqual(AdminErrores.mensaje(sinOrganizacion), "Tu cuenta no tiene una organización asignada.")
        let noExiste = ApiError.desde(codigo: 404, cuerpo: Data(#"{"message":"Order not found"}"#.utf8))
        XCTAssertEqual(AdminErrores.mensaje(noExiste), "No encontramos esa orden. Puede que ya no exista.")
        let prohibido = ApiError.desde(codigo: 403, cuerpo: Data(#"{"message":"Forbidden resource"}"#.utf8))
        XCTAssertTrue(AdminErrores.esSinPermiso(prohibido))
        XCTAssertFalse(AdminErrores.esSinPermiso(ApiError.sinConexion))
        // Un 403 nunca enseña el texto técnico del servidor.
        XCTAssertFalse(AdminErrores.mensaje(prohibido).contains("Forbidden"))
    }

    // MARK: Estado de pantalla

    func testPantallaConservaLosDatosSiFallaElRefresco() {
        var p = AdminPantallaEstado<Int>()
        XCTAssertNil(p.valor)
        p.empezar()
        XCTAssertTrue(p.estado.estaCargando)
        p.exito(5)
        XCTAssertEqual(p.valor, 5)
        // Con datos a la vista no vuelve el girador de pantalla completa.
        p.empezar()
        XCTAssertFalse(p.estado.estaCargando)
        p.fallo(ApiError.sinConexion)
        XCTAssertEqual(p.valor, 5)
        XCTAssertNotNil(p.aviso)
        XCTAssertFalse(p.sinPermiso)
        p.exito(6)
        XCTAssertEqual(p.valor, 6)
        XCTAssertNil(p.aviso)
    }

    func testPantallaSinDatosEnsenaElFalloYLaFaltaDeSenal() {
        var p = AdminPantallaEstado<Int>()
        p.empezar()
        p.fallo(ApiError.sinConexion)
        XCTAssertNil(p.valor)
        if case .fallo(_, let sinSenal) = p.estado {
            XCTAssertTrue(sinSenal)
        } else {
            XCTFail("Debía quedar en fallo")
        }
        var q = AdminPantallaEstado<Int>()
        q.fallo(ApiError.desde(codigo: 500, cuerpo: nil))
        if case .fallo(_, let sinSenal) = q.estado {
            XCTAssertFalse(sinSenal)
        } else {
            XCTFail("Debía quedar en fallo")
        }
    }

    func testPantallaSinPermiso() {
        var p = AdminPantallaEstado<Int>()
        p.empezar()
        p.fallo(ApiError.desde(codigo: 403, cuerpo: nil))
        XCTAssertTrue(p.sinPermiso)
        XCTAssertNil(p.aviso)
        // Si después responde bien (cambió de rol), el candado se quita.
        p.exito(1)
        XCTAssertFalse(p.sinPermiso)
        XCTAssertEqual(p.valor, 1)
    }
}
