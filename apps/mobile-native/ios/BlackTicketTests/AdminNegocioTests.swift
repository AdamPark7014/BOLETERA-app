import XCTest
@testable import BlackTicket

// M-ADMIN-2 (iOS): Reportes, Reembolsos, Compradores y Calendario del Admin de negocio. Todo es lógica pura contra JSON escrito a
// mano con la forma que da el API (los mismos casos que las pruebas de Android). Nada de red y ningún reembolso real.

private func datos(_ json: String) -> Data { Data(json.utf8) }

private func ordenes(_ json: String) throws -> [AdminOrdenFila] {
    try JSONDecoder().decode([AdminOrdenFila].self, from: Data(json.utf8))
}

// MARK: Permisos y pestañas por rol

final class AdminNegocioPermisosTests: XCTestCase {

    func testPestanasPorRol() {
        XCTAssertEqual(NegPestana.deRol("ADMIN"), [.hoy, .eventos, .ordenes, .reportes, .perfil])
        XCTAssertEqual(NegPestana.deRol("SUPER_ADMIN"), [.hoy, .eventos, .ordenes, .reportes, .perfil])
        XCTAssertEqual(NegPestana.deRol("VENUE_MANAGER"), [.hoy, .eventos, .reportes, .perfil])
        XCTAssertEqual(NegPestana.deRol("FINANCE"), [.hoy, .ordenes, .reportes, .perfil])
        XCTAssertEqual(NegPestana.deRol("MARKETING"), [.hoy, .reportes, .perfil])
        XCTAssertEqual(NegPestana.deRol("AUDITOR"), [.hoy, .reportes, .perfil])
        // Un rol que el API no deja entrar a nada del admin solo ve su perfil.
        XCTAssertEqual(NegPestana.deRol("CUSTOMER"), [.perfil])
        // Sin rol conocido queda lo de antes y el API decide.
        XCTAssertEqual(NegPestana.deRol(nil), [.hoy, .eventos, .ordenes, .perfil])
        XCTAssertEqual(NegPestana.deRol("  "), [.hoy, .eventos, .ordenes, .perfil])
    }

    func testSeccionesDeOrdenesPorRol() {
        XCTAssertEqual(NegSeccionOrdenes.deRol("ADMIN"), [.ordenes, .reembolsos, .compradores])
        XCTAssertEqual(NegSeccionOrdenes.deRol("SUPER_ADMIN"), [.ordenes, .reembolsos, .compradores])
        XCTAssertEqual(NegSeccionOrdenes.deRol("VENUE_MANAGER"), [])
        XCTAssertEqual(NegSeccionOrdenes.deRol("FINANCE"), [.ordenes, .reembolsos])
        XCTAssertEqual(NegSeccionOrdenes.deRol(nil), [.ordenes])
        XCTAssertEqual(NegSeccionOrdenes.deRol("MARKETING"), [])
    }

    func testSeccionesDeReportesPorRol() {
        XCTAssertEqual(NegSeccionReportes.deRol("ADMIN"), [.ventas, .liquidaciones, .conciliacion])
        XCTAssertEqual(NegSeccionReportes.deRol("FINANCE"), [.ventas, .liquidaciones])
        XCTAssertEqual(NegSeccionReportes.deRol("AUDITOR"), [.ventas, .liquidaciones])
        XCTAssertEqual(NegSeccionReportes.deRol("MARKETING"), [.ventas])
        XCTAssertEqual(NegSeccionReportes.deRol("VENUE_MANAGER"), [.ventas])
    }

    func testQuienReembolsaYQuienVeElCalendario() {
        XCTAssertTrue(NegPermisos.puedeReembolsar("finance"))
        XCTAssertFalse(NegPermisos.puedeReembolsar("VENUE_MANAGER"))
        XCTAssertTrue(NegPermisos.puedeVerCalendario("ADMIN"))
        XCTAssertFalse(NegPermisos.puedeVerCalendario("FINANCE"))
        XCTAssertTrue(NegPermisos.puedeElegirOrganizacion("SUPER_ADMIN"))
        XCTAssertFalse(NegPermisos.puedeElegirOrganizacion("ADMIN"))
        XCTAssertTrue(NegPermisos.puedeReenviarBoletos("VENUE_MANAGER"))
        XCTAssertFalse(NegPermisos.puedeReenviarBoletos("FINANCE"))
    }

    func testSoloSePuedeCompletarUnReembolsoPendienteYConPermiso() {
        XCTAssertTrue(NegEstadoReembolso.puedeCompletar(rol: "FINANCE", estado: "PENDING"))
        XCTAssertFalse(NegEstadoReembolso.puedeCompletar(rol: "FINANCE", estado: "COMPLETED"))
        XCTAssertFalse(NegEstadoReembolso.puedeCompletar(rol: "FINANCE", estado: "DISPUTED"))
        XCTAssertFalse(NegEstadoReembolso.puedeCompletar(rol: "VENUE_MANAGER", estado: "PENDING"))
        XCTAssertTrue(NegEstadoReembolso.abierto("DISPUTED"))
        XCTAssertFalse(NegEstadoReembolso.abierto("COMPLETED"))
    }
}

// MARK: El importe del reembolso

final class AdminNegocioImporteTests: XCTestCase {

    func testLeerImportes() {
        XCTAssertEqual(NegImporte.leer("1,234.50"), 1234.5)
        XCTAssertEqual(NegImporte.leer("$1234"), 1234)
        XCTAssertEqual(NegImporte.leer("$ 1 234"), 1234)
        XCTAssertEqual(NegImporte.leer("1234,5"), 1234.5)
        XCTAssertEqual(NegImporte.leer("1,234"), 1234)
        XCTAssertEqual(NegImporte.leer("250"), 250)
        XCTAssertEqual(NegImporte.leer("0.5"), 0.5)
    }

    func testLoQueNoEsImporteNoSeLee() {
        XCTAssertNil(NegImporte.leer(""))
        XCTAssertNil(NegImporte.leer("   "))
        XCTAssertNil(NegImporte.leer("abc"))
        XCTAssertNil(NegImporte.leer("12.5.3"))
        XCTAssertNil(NegImporte.leer("-5"))
        XCTAssertNil(NegImporte.leer("1e3"))
        XCTAssertNil(NegImporte.leer("."))
        XCTAssertNil(NegImporte.leer("5."))
    }

    func testRestanteNuncaEsNegativoNiTieneMasDeDosDecimales() {
        XCTAssertEqual(NegImporte.restante(cobrado: 1000, devuelto: 250, enCamino: 100), 650)
        XCTAssertEqual(NegImporte.restante(cobrado: 100, devuelto: 150), 0)
        XCTAssertEqual(NegImporte.restante(cobrado: 100.10, devuelto: 0.05), 100.05, accuracy: 0.0001)
    }

    func testVacioEsTodoLoQueFalta() {
        XCTAssertEqual(NegImporte.interpretar("", restante: 800), .total(800))
        XCTAssertEqual(NegImporte.interpretar("   ", restante: 800), .total(800))
    }

    func testImporteParcialYTotalPorIgualar() {
        XCTAssertEqual(NegImporte.interpretar("250", restante: 800), .parcial(250))
        XCTAssertEqual(NegImporte.interpretar("250.50", restante: 800), .parcial(250.5))
        XCTAssertEqual(NegImporte.interpretar("800", restante: 800), .total(800))
        XCTAssertEqual(NegImporte.interpretar("800.00", restante: 800), .total(800))
    }

    func testImportesInvalidosNoSeMandan() {
        XCTAssertFalse(NegImporte.interpretar("0", restante: 800).esValido)
        XCTAssertFalse(NegImporte.interpretar("-10", restante: 800).esValido)
        XCTAssertFalse(NegImporte.interpretar("abc", restante: 800).esValido)
        XCTAssertFalse(NegImporte.interpretar("250.555", restante: 800).esValido)
        XCTAssertFalse(NegImporte.interpretar("800.01", restante: 800).esValido)
        XCTAssertFalse(NegImporte.interpretar("5000", restante: 800).esValido)
        // Sin nada por devolver no hay importe válido, ni siquiera el vacío.
        XCTAssertFalse(NegImporte.interpretar("", restante: 0).esValido)
        XCTAssertFalse(NegImporte.interpretar("10", restante: 0).esValido)
    }

    func testMensajeDeImporteQueNoCabe() {
        guard case .invalido(let mensaje) = NegImporte.interpretar("900", restante: 800) else {
            return XCTFail("900 no cabe en 800")
        }
        XCTAssertTrue(mensaje.contains("800"), mensaje)
    }

    func testConfirmacionFuerteExigeEscribirElImporte() {
        XCTAssertTrue(NegImporte.confirmaElMonto("1,440", monto: 1440))
        XCTAssertTrue(NegImporte.confirmaElMonto("$1440.00", monto: 1440))
        XCTAssertTrue(NegImporte.confirmaElMonto("1440", monto: 1440))
        XCTAssertFalse(NegImporte.confirmaElMonto("1441", monto: 1440))
        XCTAssertFalse(NegImporte.confirmaElMonto("", monto: 1440))
        XCTAssertFalse(NegImporte.confirmaElMonto("mil", monto: 1440))
    }

    func testElCuerpoSiempreManejaElImporteExplicito() throws {
        let c = NegCuerpoReembolso.armar(importe: 250.5, motivo: "FRAUD", nota: "  Lo pidió por teléfono  ")
        XCTAssertEqual(c["reason"] as? String, "FRAUD")
        XCTAssertEqual(c["amount"] as? Double, 250.5)
        let notas = try XCTUnwrap(c["notes"] as? String)
        XCTAssertEqual(notas, "Motivo: Fraude. Lo pidió por teléfono (App del equipo)")
        // Un «todo» también manda el importe: lo que se confirmó en pantalla es lo que se manda.
        let todo = NegCuerpoReembolso.armar(importe: 1440, motivo: "CUSTOMER_REQUEST", nota: "")
        XCTAssertEqual(todo["amount"] as? Double, 1440)
        XCTAssertEqual(todo["notes"] as? String, "Motivo: Solicitud del cliente. (App del equipo)")
    }

    func testLasNotasNoPasanDe500() throws {
        let c = NegCuerpoReembolso.armar(importe: 10, motivo: "DUPLICATE", nota: String(repeating: "x", count: 900))
        XCTAssertEqual(try XCTUnwrap(c["notes"] as? String).count, 500)
    }

    func testMotivoDeLasNotas() {
        XCTAssertEqual(NegMotivos.deNotas("Motivo: Fraude. Nota (App del equipo)"), "Fraude")
        XCTAssertEqual(NegMotivos.deNotas("Motivo: Cobro duplicado. (App del equipo)"), "Cobro duplicado")
        XCTAssertNil(NegMotivos.deNotas("Reservado: procesando con Banorte"))
        XCTAssertNil(NegMotivos.deNotas(nil))
        XCTAssertEqual(NegMotivos.lista.count, 7)
    }
}

// MARK: La respuesta, el desenlace y la llave

@MainActor
final class AdminNegocioReembolsoRespuestaTests: XCTestCase {

    func testRespuestaDeReembolsoCerrado() throws {
        let r = try NegResultadoReembolso.leer(datos(#"{"refund":{"id":"r1","status":"COMPLETED","amount":"250.50"},"banorte":{"success":true}}"#))
        XCTAssertEqual(r.id, "r1")
        XCTAssertTrue(r.cerrado)
        XCTAssertEqual(r.importe, 250.5)
        XCTAssertNil(r.errorDePasarela)
        XCTAssertFalse(r.repetido)
        XCTAssertTrue(r.aviso.contains("cerrado"))
    }

    func testRespuestaDeReembolsoPendienteConErrorDelBanco() throws {
        let r = try NegResultadoReembolso.leer(datos(#"{"refund":{"id":"r2","status":"PENDING","amount":100},"banorte":{"success":false,"error":"sin fondos"}}"#))
        XCTAssertFalse(r.cerrado)
        XCTAssertEqual(r.errorDePasarela, "sin fondos")
        XCTAssertTrue(r.aviso.contains("portal de pagos"))
    }

    func testReplayedCuentaComoExito() throws {
        let r = try NegResultadoReembolso.leer(datos(#"{"refund":{"id":"r1","status":"PENDING","amount":"80.00"},"banorte":null,"replayed":true,"nextStep":"x"}"#))
        XCTAssertTrue(r.repetido)
        XCTAssertEqual(r.id, "r1")
        XCTAssertEqual(r.importe, 80)
    }

    func testUnRechazoClaroNoEsDuda() {
        let e400 = ApiError(
            codigo: 400, mensaje: "x", mensajeServidor: "El reembolso (900) excede lo pendiente de devolver (800)",
            razon: nil, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil)
        guard case .rechazado = NegDesenlaceReembolso.deError(e400) else { return XCTFail("un 400 es un rechazo claro") }
        let e409 = ApiError(codigo: 409, mensaje: "x", mensajeServidor: nil, razon: nil, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil)
        guard case .rechazado = NegDesenlaceReembolso.deError(e409) else { return XCTFail("un 409 es un rechazo claro") }
    }

    func testSinSenalOUnCincoCientosEsDudaNuncaUnNoSeHizo() {
        guard case .dudoso = NegDesenlaceReembolso.deError(ApiError.sinConexion) else { return XCTFail("sin señal es duda") }
        guard case .dudoso = NegDesenlaceReembolso.deError(ApiError.saturado) else { return XCTFail("un 503 es duda") }
        guard case .dudoso = NegDesenlaceReembolso.deError(URLError(.timedOut)) else { return XCTFail("un tiempo agotado es duda") }
        guard case .dudoso = NegDesenlaceReembolso.deError(URLError(.networkConnectionLost)) else { return XCTFail("perder la red es duda") }
    }

    func testLaMismaSolicitudReutilizaLaLlave() {
        NegLlavesReembolso.vaciar()
        let h = NegLlavesReembolso.huella(importe: 250, restante: 800)
        let a = NegLlavesReembolso.para(ordenId: "o1", huella: h)
        let b = NegLlavesReembolso.para(ordenId: "o1", huella: h)
        XCTAssertEqual(a, b, "pedir lo mismo reutiliza la llave: el API devuelve el primer reembolso")
        // Otro importe es otra solicitud.
        let otra = NegLlavesReembolso.para(ordenId: "o1", huella: NegLlavesReembolso.huella(importe: 100, restante: 800))
        XCTAssertNotEqual(a, otra)
        // Otra orden, otra llave.
        XCTAssertNotEqual(a, NegLlavesReembolso.para(ordenId: "o2", huella: h))
        // Con respuesta clara se olvida.
        NegLlavesReembolso.olvidar(ordenId: "o2")
        let nueva = NegLlavesReembolso.para(ordenId: "o1", huella: NegLlavesReembolso.huella(importe: 100, restante: 800))
        XCTAssertEqual(otra, nueva)
        NegLlavesReembolso.vaciar()
    }

    func testSiYaSeDevolvioAlgoLaSolicitudEsOtra() {
        NegLlavesReembolso.vaciar()
        let antes = NegLlavesReembolso.para(ordenId: "o1", huella: NegLlavesReembolso.huella(importe: 250, restante: 800))
        // Mismo importe pero ahora faltaban 550: el primer envío sí quedó y esto ya es otra cosa.
        let despues = NegLlavesReembolso.para(ordenId: "o1", huella: NegLlavesReembolso.huella(importe: 250, restante: 550))
        XCTAssertNotEqual(antes, despues)
        NegLlavesReembolso.vaciar()
    }
}

// MARK: Cuentas de una orden

final class AdminNegocioOrdenTests: XCTestCase {

    private func orden(estado: String, cobrado: String?, reembolsos: String) throws -> AdminOrdenDetalle {
        let pago = cobrado.map { #","payment":{"gateway":"BANORTE","status":"COMPLETED","amount":"\#($0)","currency":"MXN"}"# } ?? ""
        let json = #"{"id":"o1","publicId":"BT-1","status":"\#(estado)","buyerName":"Ana","currency":"MXN"\#(pago),"refunds":\#(reembolsos)}"#
        return try JSONDecoder().decode(AdminOrdenDetalle.self, from: Data(json.utf8))
    }

    func testRestanteDescuentaLoDevueltoYLoQueVaEnCamino() throws {
        let d = try orden(
            estado: "PARTIALLY_REFUNDED", cobrado: "1000.00",
            reembolsos: #"[{"id":"a","amount":"250.00","status":"COMPLETED","reason":"CUSTOMER_REQUEST"},{"id":"b","amount":"100.00","status":"PENDING","reason":"CUSTOMER_REQUEST"},{"id":"c","amount":"500.00","status":"FAILED","reason":"CUSTOMER_REQUEST"}]"#)
        XCTAssertEqual(NegCalculoOrden.cobrado(d), 1000)
        XCTAssertEqual(NegCalculoOrden.devuelto(d), 250)
        XCTAssertEqual(NegCalculoOrden.enCamino(d), 100)
        // Un reembolso fallido no compromete nada.
        XCTAssertEqual(NegCalculoOrden.restante(d), 650)
        XCTAssertNil(NegCalculoOrden.motivoDeBloqueo(d))
    }

    func testUnaOrdenSinCobroOSinNadaPorDevolverNoSeReembolsa() throws {
        let sinCobro = try orden(estado: "COMPLETED", cobrado: nil, reembolsos: "[]")
        XCTAssertEqual(NegCalculoOrden.restante(sinCobro), 0)
        XCTAssertNotNil(NegCalculoOrden.motivoDeBloqueo(sinCobro))
        let todoDevuelto = try orden(
            estado: "PARTIALLY_REFUNDED", cobrado: "300.00",
            reembolsos: #"[{"id":"a","amount":"300.00","status":"PENDING","reason":"CUSTOMER_REQUEST"}]"#)
        XCTAssertEqual(NegCalculoOrden.restante(todoDevuelto), 0)
        XCTAssertNotNil(NegCalculoOrden.motivoDeBloqueo(todoDevuelto))
    }

    func testSoloSeReembolsanOrdenesCompletadasOConReembolsoParcial() throws {
        let pendiente = try orden(estado: "PENDING", cobrado: "100.00", reembolsos: "[]")
        XCTAssertEqual(NegCalculoOrden.restante(pendiente), 0)
        XCTAssertNotNil(NegCalculoOrden.motivoDeBloqueo(pendiente))
        let reembolsada = try orden(estado: "REFUNDED", cobrado: "100.00", reembolsos: "[]")
        XCTAssertNotNil(NegCalculoOrden.motivoDeBloqueo(reembolsada))
        let completada = try orden(estado: "COMPLETED", cobrado: "100.00", reembolsos: "[]")
        XCTAssertNil(NegCalculoOrden.motivoDeBloqueo(completada))
    }
}

// MARK: La cola de reembolsos

final class AdminNegocioColaTests: XCTestCase {

    private let pagina = #"""
    {"data":[
      {"id":"r1","amount":"250.50","currency":"MXN","reason":"CUSTOMER_REQUEST","status":"PENDING","notes":"Motivo: Fraude. nota (App del equipo)","requestedAt":"2026-12-19T15:00:00.000Z","processedAt":null,"pendingForHours":30.4,
       "order":{"id":"o1","publicId":"BT-AAA","status":"PARTIALLY_REFUNDED","buyerName":"Ana López","buyerEmail":"ana@correo.com","expectedAmount":"1000.00","chargedAmount":"1000.00","gateway":"BANORTE","gatewayReference":"REF1","event":{"title":"Concierto"}}},
      {"id":"r2","amount":"80.00","currency":"MXN","reason":"CUSTOMER_REQUEST","status":"COMPLETED","notes":null,"requestedAt":"2026-12-10T10:00:00.000Z","processedAt":"2026-12-10T12:00:00.000Z","pendingForHours":null,
       "order":{"id":"o2","publicId":"BT-BBB","status":"REFUNDED","buyerName":null,"buyerEmail":"taquilla-123@boletera.local","expectedAmount":"80.00","chargedAmount":"80.00","gateway":"BANORTE","event":{"title":"Obra"}}}
    ],"nextCursor":"r2","hasMore":true}
    """#

    func testLeeLaPagina() throws {
        let p = try NegPaginaReembolsos.leer(datos(pagina))
        XCTAssertEqual(p.reembolsos.count, 2)
        XCTAssertEqual(p.siguiente, "r2")
        XCTAssertTrue(p.hayMas)
        let a = p.reembolsos[0]
        XCTAssertEqual(a.importe, 250.5)
        XCTAssertEqual(a.folio, "BT-AAA")
        XCTAssertEqual(a.titulo, "Ana López")
        XCTAssertEqual(a.evento, "Concierto")
        XCTAssertTrue(a.abierto)
        XCTAssertTrue(a.parcial)
        XCTAssertEqual(a.cobrado, 1000)
        // El motivo que de verdad se eligió viene de las notas, no del `reason` fijo del API.
        XCTAssertEqual(a.etiquetaDeMotivo, "Fraude")
    }

    func testUnCorreoDeRellenoNoSeEnseñaComoPersona() throws {
        let p = try NegPaginaReembolsos.leer(datos(pagina))
        let b = p.reembolsos[1]
        XCTAssertEqual(b.titulo, "BT-BBB")
        XCTAssertFalse(b.abierto)
        XCTAssertFalse(b.parcial)
        XCTAssertEqual(b.etiquetaDeMotivo, "Solicitud del cliente")
    }

    func testPaginaSinHasMoreUsaElCursor() throws {
        let p = try NegPaginaReembolsos.leer(datos(#"{"data":[],"nextCursor":null}"#))
        XCTAssertTrue(p.reembolsos.isEmpty)
        XCTAssertFalse(p.hayMas)
        let q = try NegPaginaReembolsos.leer(datos(#"{"data":[],"nextCursor":"abc"}"#))
        XCTAssertTrue(q.hayMas)
    }

    func testCuerpoQueNoEsUnObjetoEsUnError() {
        XCTAssertThrowsError(try NegPaginaReembolsos.leer(datos("[]")))
        XCTAssertThrowsError(try NegPaginaReembolsos.leer(datos("no es json")))
    }

    func testYaEstabaCompletado() {
        XCTAssertTrue(NegPaginaReembolsos.yaEstabaCompletado(datos(#"{"alreadyCompleted":true}"#)))
        XCTAssertFalse(NegPaginaReembolsos.yaEstabaCompletado(datos(#"{"ok":true}"#)))
        XCTAssertFalse(NegPaginaReembolsos.yaEstabaCompletado(datos("basura")))
    }

    func testTextoDeEspera() {
        XCTAssertEqual(NegPaginaReembolsos.textoDeEspera(0.4), "hace menos de 1 hora")
        XCTAssertEqual(NegPaginaReembolsos.textoDeEspera(1), "hace 1 hora")
        XCTAssertEqual(NegPaginaReembolsos.textoDeEspera(30.4), "hace 30 horas")
        XCTAssertEqual(NegPaginaReembolsos.textoDeEspera(72), "hace 3 días")
        XCTAssertNil(NegPaginaReembolsos.textoDeEspera(nil))
        XCTAssertNil(NegPaginaReembolsos.textoDeEspera(-1))
    }
}

// MARK: Reportes

final class AdminNegocioReportesTests: XCTestCase {

    func testAnaliticaDeUnEvento() throws {
        let json = #"""
        {"title":"Concierto","series":{"day":[{"bucket":"2026-12-18T00:00:00.000Z","revenue":"1200.50","tickets":3},{"bucket":"2026-12-19","revenue":"800","tickets":2}]},
         "funnel":{"visits":500,"holds":80,"orders":40,"paid":35},
         "byChannel":[{"key":"WEB","label":"Web","revenue":"1500","orders":20,"tickets":4},{"key":"TAQUILLA","revenue":"501","orders":5,"tickets":1}],
         "byPaymentMethod":[{"key":"CARD","revenue":"2001","orders":25,"tickets":5}],
         "byZone":[{"key":"z1","label":"Platea","revenue":"2001","orders":25,"tickets":5}],
         "goal":{"ticketsTarget":100,"revenueTarget":"50000","ticketsSold":5,"revenue":"2001","ticketsProgress":5,"revenueProgress":4.002}}
        """#
        let a = try NegAnalitica.leer(datos(json))
        XCTAssertEqual(a.titulo, "Concierto")
        XCTAssertEqual(a.porDia.count, 2)
        XCTAssertEqual(a.porDia[0].dia, "2026-12-18")
        XCTAssertEqual(a.porDia[0].valor, 1200.5)
        XCTAssertEqual(a.embudo, NegEmbudo(visitas: 500, apartados: 80, ordenes: 40, pagadas: 35))
        XCTAssertEqual(a.porCanal.count, 2)
        // De mayor a menor ingreso, y los canales con su nombre en español.
        XCTAssertEqual(a.porCanal[0].etiqueta, "Web")
        XCTAssertEqual(a.porCanal[1].etiqueta, "Taquilla")
        XCTAssertEqual(a.porMetodo[0].etiqueta, "Tarjeta")
        XCTAssertEqual(a.porZona[0].etiqueta, "Platea")
        XCTAssertEqual(a.metaBoletos, 100)
        XCTAssertEqual(a.metaIngresos, 50000)
        XCTAssertEqual(a.ingresos, 2001)
        XCTAssertTrue(a.hayVentas)
    }

    func testAnaliticaVaciaNoRevientaYSinMetaNoHayMeta() throws {
        let a = try NegAnalitica.leer(datos("{}"))
        XCTAssertFalse(a.hayVentas)
        XCTAssertNil(a.metaBoletos)
        XCTAssertNil(a.metaIngresos)
        XCTAssertTrue(a.porDia.isEmpty)
        let sinMeta = try NegAnalitica.leer(datos(#"{"goal":{"ticketsTarget":0,"revenueTarget":null}}"#))
        XCTAssertNil(sinMeta.metaBoletos)
        XCTAssertNil(sinMeta.metaIngresos)
    }

    func testOcupacionPorZonaFiltraPorEvento() throws {
        let json = #"{"byZone":[{"eventId":"e1","tierName":"Platea","totalQuantity":100,"soldQuantity":40,"holdQuantity":5,"remainingQuantity":55},{"eventId":"e2","tierName":"Balcón","totalQuantity":50,"soldQuantity":50,"holdQuantity":0,"remainingQuantity":0}]}"#
        let e1 = try NegOcupacionZona.leer(datos(json), eventoId: "e1")
        XCTAssertEqual(e1.count, 1)
        XCTAssertEqual(e1[0].zona, "Platea")
        XCTAssertEqual(e1[0].ocupacion, 40, accuracy: 0.001)
        XCTAssertEqual(e1[0].apartados, 5)
        XCTAssertEqual(try NegOcupacionZona.leer(datos(json), eventoId: nil).count, 2)
        // Un cupo en cero no dice nada: ocupación 0, no división entre cero.
        let cero = try NegOcupacionZona.leer(datos(#"{"byZone":[{"eventId":"e1","tierName":"X","totalQuantity":0,"soldQuantity":0}]}"#), eventoId: "e1")
        XCTAssertEqual(cero[0].ocupacion, 0)
    }

    func testCupones() throws {
        let json = #"{"promotions":[{"code":"AMIGOS","name":"Amigos","usageCount":3,"usageLimit":10,"ordersAttributed":2,"revenueAttributed":"500","discountGiven":"50"},{"code":"GRAN","name":"Gran","usageCount":9,"usageLimit":null,"ordersAttributed":9,"revenueAttributed":"9000","discountGiven":"900"}]}"#
        let c = try NegCupon.leer(datos(json))
        XCTAssertEqual(c.count, 2)
        // El que más dejó va primero.
        XCTAssertEqual(c[0].codigo, "GRAN")
        XCTAssertNil(c[0].limite)
        XCTAssertEqual(c[1].limite, 10)
        XCTAssertEqual(c[1].descuento, 50)
    }

    func testOrganizacionesOrdenadasPorNombre() throws {
        let json = #"{"organizations":[{"id":"o2","name":"Zeta","events":3},{"id":"o1","name":"alfa","events":1},{"name":"sin id"}]}"#
        let o = try NegOrganizacion.leer(datos(json))
        XCTAssertEqual(o.map { $0.id }, ["o1", "o2"])
    }

    func testLiquidaciones() throws {
        let json = #"""
        {"summary":{"grossRevenue":"10000","refunds":"500","commission":"900","netPayable":"8600","pendingPayouts":"2000","completedPayouts":"6600"},
         "byEvent":[{"key":"e1","label":"Chico","value":"100","meta":{"sold":"1000","commissions":"90","refunds":"10","net":"900"}},{"key":"e2","label":"Grande","value":"9000","meta":{"sold":"9000","commissions":"810","refunds":"490","net":"7700"}}],
         "payouts":[{"id":"p1","status":"COMPLETED","periodStart":"2026-12-01","periodEnd":"2026-12-07","grossRevenue":"5000","commission":"450","netAmount":"4550","referenceId":"SPEI-1","processedAt":"2026-12-08T10:00:00.000Z"}]}
        """#
        let l = try NegLiquidaciones.leer(datos(json))
        XCTAssertEqual(l.resumen.netoAPagar, 8600)
        XCTAssertEqual(l.resumen.pagosPendientes, 2000)
        XCTAssertEqual(l.porEvento.map { $0.eventoId }, ["e2", "e1"])
        XCTAssertEqual(l.porEvento[0].neto, 7700)
        XCTAssertEqual(l.pagos[0].referencia, "SPEI-1")
        XCTAssertFalse(l.vacia)
        XCTAssertTrue(try NegLiquidaciones.leer(datos("{}")).vacia)
        XCTAssertEqual(NegLiquidaciones.etiquetaDeEstadoDePago("COMPLETED"), "Pagada")
        XCTAssertEqual(NegLiquidaciones.etiquetaDeEstadoDePago(nil), "Sin estado")
    }

    func testConciliacion() throws {
        let json = #"""
        {"byCurrency":[{"currency":"MXN","orders":12,"expected":"10000","settled":"9900","refunded":"100","pendingRefunds":"50","difference":"-100","net":"9800","ordersWithoutPayment":1,"mismatchedOrders":1,"balanced":false}],
         "mismatches":[{"orderId":"o9","publicId":"BT-9","status":"COMPLETED","reason":"importe liquidado ≠ total de la orden","expected":"500","settled":"400","difference":"-100","expectedCurrency":"MXN"}],
         "ordersScanned":12,"truncated":false,"note":"Solo órdenes del periodo"}
        """#
        let c = try NegConciliacion.leer(datos(json))
        XCTAssertFalse(c.cuadra)
        XCTAssertEqual(c.monedas[0].diferencia, -100)
        XCTAssertEqual(c.descuadres[0].folio, "BT-9")
        XCTAssertEqual(c.ordenesRevisadas, 12)
        XCTAssertFalse(c.incompleta)
        XCTAssertEqual(c.nota, "Solo órdenes del periodo")
        let limpia = try NegConciliacion.leer(datos(#"{"byCurrency":[{"currency":"MXN","balanced":true}],"mismatches":[]}"#))
        XCTAssertTrue(limpia.cuadra)
        XCTAssertTrue(try NegConciliacion.leer(datos(#"{"mismatchesTruncated":true}"#)).incompleta)
    }

    func testRevisionesDeConciliacion() throws {
        let json = #"{"checks":[{"id":"a","label":"Órdenes sin pago","description":"d","status":"warn","count":3},{"id":"b","label":"Boletos sin orden","status":"ok","count":0}]}"#
        let r = try NegConciliacion.leerRevisiones(datos(json))
        XCTAssertEqual(r.count, 2)
        XCTAssertEqual(r[0].cantidad, 3)
        XCTAssertEqual(r[1].estado, "ok")
    }

    func testConsultaDelReporteSoloMandaLoQueTieneValor() {
        let q: [String: String?] = NegConsulta.reporte(
            desde: "2026-12-01T06:00:00.000Z", hasta: "2026-12-07T20:00:00.000Z", organizacionId: nil, eventoId: "")
        XCTAssertEqual(q.count, 2)
        XCTAssertTrue(q.keys.contains("from"))
        XCTAssertTrue(q.keys.contains("to"))
        XCTAssertFalse(q.keys.contains("organizationId"))
        XCTAssertFalse(q.keys.contains("eventId"))
        let con: [String: String?] = NegConsulta.reporte(organizacionId: "org1", eventoId: "e1")
        XCTAssertEqual(con.count, 2)
        XCTAssertEqual(con["organizationId"] ?? nil, "org1")
        XCTAssertEqual(con["eventId"] ?? nil, "e1")
    }

    func testDiasDelPeriodoYRelleno() {
        // 20-dic-2026 a las 12:00 en México (18:00 UTC).
        let ahora = Date(timeIntervalSince1970: 1_797_789_600)
        let dias = NegPeriodoLogica.dias(.sieteDias, ahora: ahora)
        XCTAssertEqual(dias.count, 7)
        XCTAssertEqual(dias.last, Formato.fechaIsoDelDiaMx(ahora))
        XCTAssertEqual(NegPeriodoLogica.dias(.hoy, ahora: ahora).count, 1)
        XCTAssertEqual(NegPeriodoLogica.dias(.treintaDias, ahora: ahora).count, 30)
        let hoy = dias[6]
        let rellenado = NegPeriodoLogica.rellenar([NegPuntoDia(dia: hoy, valor: 500, boletos: 0)], dias: dias)
        XCTAssertEqual(rellenado.count, 7)
        XCTAssertEqual(rellenado.last?.valor, 500)
        XCTAssertEqual(rellenado.first?.valor, 0)
    }

    func testLosMotivosDeUnDescuadreSeDicenEnEspanol() {
        XCTAssertEqual(NegDescuadreTexto.motivo("orden sin Payment asociado"), "La orden no tiene un pago registrado.")
        XCTAssertEqual(NegDescuadreTexto.motivo("importe liquidado distinto"), "El importe cobrado no coincide con el total de la orden.")
        XCTAssertEqual(NegDescuadreTexto.motivo("otro motivo"), "Otro motivo.")
        XCTAssertEqual(NegDescuadreTexto.motivo(""), "")
    }

    func testLasRevisionesNoEnsenanEstadosDelSistema() {
        XCTAssertEqual(
            NegDescuadreTexto.revision("orders_without_payment"), "Se marcaron como completadas, pero no tienen un pago confirmado.")
        XCTAssertNil(NegDescuadreTexto.revision("una_revision_nueva"))
    }

    func testEtiquetaDeDiaYNombreDeArchivo() {
        XCTAssertEqual(NegPeriodoLogica.etiquetaDeDia("2026-12-07"), "7 dic")
        XCTAssertEqual(NegPeriodoLogica.etiquetaDeDia("2026-01-31T10:00:00Z"), "31 ene")
        XCTAssertEqual(NegPeriodoLogica.etiquetaDeDia("hoy"), "hoy")
        let nombre = NegPeriodoLogica.nombreDeArchivo(prefijo: "reportes", periodo: .treintaDias, ahora: Date(timeIntervalSince1970: 1_797_789_600))
        XCTAssertEqual(nombre, "reportes-30-dias-2026-12-20.csv")
    }
}

// MARK: CSV

final class AdminNegocioCsvTests: XCTestCase {

    func testCeldasConComasYComillasSeEncierran() {
        XCTAssertEqual(NegCSV.celda("Ana, Luis"), "\"Ana, Luis\"")
        XCTAssertEqual(NegCSV.celda("Dijo \"hola\""), "\"Dijo \"\"hola\"\"\"")
        XCTAssertEqual(NegCSV.celda("simple"), "simple")
    }

    func testUnaFormulaNoSeEjecutaAlAbrirEnExcel() {
        XCTAssertEqual(NegCSV.celda("=SUMA(A1)"), "'=SUMA(A1)")
        XCTAssertEqual(NegCSV.celda("+52 55"), "'+52 55")
        XCTAssertEqual(NegCSV.celda("@cmd"), "'@cmd")
        XCTAssertEqual(NegCSV.celda("-HYPERLINK(1)"), "'-HYPERLINK(1)")
        // Un número negativo no es una fórmula.
        XCTAssertEqual(NegCSV.celda("-100"), "-100")
    }

    func testFilaConNumerosYVacios() {
        XCTAssertEqual(NegCSV.fila(["a", 3, 2.5, nil, 10.0]), "a,3,2.50,,10")
    }

    func testCsvDeCompradoresUnaFilaPorPersona() throws {
        let o = try ordenes(#"[{"id":"1","publicId":"A","status":"COMPLETED","buyerName":"Ana, la mejor","buyerEmail":"ana@c.com","createdAt":"2026-12-19T10:00:00.000Z","expectedAmount":"100","ticketCount":2}]"#)
        let d = NegCompradoresLogica.agrupar(o)
        let csv = NegCompradoresLogica.csv(d.compradores)
        let lineas = csv.split(separator: "\n").map { String($0) }
        XCTAssertEqual(lineas.count, 2)
        XCTAssertEqual(lineas[0], "nombre,correo,ordenes,boletos,gastado,ultima_compra")
        XCTAssertTrue(lineas[1].hasPrefix("\"Ana, la mejor\",ana@c.com,1,2,100,"))
    }
}

// MARK: Compradores

final class AdminNegocioCompradoresTests: XCTestCase {

    private let json = #"""
    [{"id":"1","publicId":"A","status":"COMPLETED","buyerName":"Ana","buyerEmail":"ANA@c.com","createdAt":"2026-12-10T10:00:00.000Z","expectedAmount":"100","ticketCount":2},
     {"id":"2","publicId":"B","status":"PARTIALLY_REFUNDED","buyerName":"Ana P.","buyerEmail":"ana@c.com","createdAt":"2026-12-18T10:00:00.000Z","expectedAmount":"300","ticketCount":3},
     {"id":"3","publicId":"C","status":"REFUNDED","buyerName":"Ana","buyerEmail":"ana@c.com","createdAt":"2026-12-19T10:00:00.000Z","expectedAmount":"999","ticketCount":9},
     {"id":"4","publicId":"D","status":"COMPLETED","buyerName":"Beto","buyerEmail":"taquilla-77@boletera.local","createdAt":"2026-12-17T10:00:00.000Z","expectedAmount":"50","ticketCount":1},
     {"id":"5","publicId":"E","status":"COMPLETED","buyerName":null,"buyerEmail":"taquilla-88@boletera.local","createdAt":"2026-12-16T10:00:00.000Z","expectedAmount":"70","ticketCount":1},
     {"id":"6","publicId":"F","status":"COMPLETED","buyerName":"Carla","buyerEmail":"carla@c.com","createdAt":"2026-12-12T10:00:00.000Z","expectedAmount":"900","ticketCount":4}]
    """#

    func testAgrupaPorCorreoSinImportarMayusculas() throws {
        let d = NegCompradoresLogica.agrupar(try ordenes(json))
        // Ana (3 órdenes, mismo correo en distinta capitalización), Beto (por nombre: su correo es de relleno) y Carla.
        XCTAssertEqual(d.compradores.count, 3)
        // La orden sin nombre y con correo de relleno no se atribuye a nadie.
        XCTAssertEqual(d.sinIdentificar, 1)
        let ana = try XCTUnwrap(d.compradores.first { $0.clave == "c:ana@c.com" })
        XCTAssertEqual(ana.ordenes.count, 3)
    }

    func testGastadoSoloContaOrdenesQueCobraron() throws {
        let d = NegCompradoresLogica.agrupar(try ordenes(json))
        let ana = try XCTUnwrap(d.compradores.first { $0.clave == "c:ana@c.com" })
        // La reembolsada del todo (999) no cuenta; las completadas y con reembolso parcial sí.
        XCTAssertEqual(ana.gastado, 400)
        XCTAssertEqual(ana.boletos, 5)
    }

    func testOrdenPorGastoYPorRecientes() throws {
        let todas = try ordenes(json)
        XCTAssertEqual(NegCompradoresLogica.agrupar(todas, orden: .gasto).compradores.first?.titulo, "Carla")
        XCTAssertEqual(NegCompradoresLogica.agrupar(todas, orden: .recientes).compradores.first?.clave, "c:ana@c.com")
    }

    func testUnCorreoDeRellenoNoSePuedeEscribir() throws {
        let d = NegCompradoresLogica.agrupar(try ordenes(json))
        let beto = try XCTUnwrap(d.compradores.first { $0.titulo == "Beto" })
        XCTAssertNil(beto.correo)
        XCTAssertFalse(beto.sePuedeEscribir)
        let ana = try XCTUnwrap(d.compradores.first { $0.clave == "c:ana@c.com" })
        XCTAssertTrue(ana.sePuedeEscribir)
    }

    func testBusquedaSinAcentosNiMayusculas() throws {
        let d = NegCompradoresLogica.agrupar(try ordenes(#"[{"id":"1","publicId":"BT-77","status":"COMPLETED","buyerName":"José Álvarez","buyerEmail":"jose@c.com","createdAt":"2026-12-10T10:00:00.000Z","expectedAmount":"100","ticketCount":1}]"#))
        let c = try XCTUnwrap(d.compradores.first)
        XCTAssertTrue(NegCompradoresLogica.coincide(c, "alvarez"))
        XCTAssertTrue(NegCompradoresLogica.coincide(c, "JOSE"))
        XCTAssertTrue(NegCompradoresLogica.coincide(c, "bt-77"))
        XCTAssertTrue(NegCompradoresLogica.coincide(c, "  "))
        XCTAssertFalse(NegCompradoresLogica.coincide(c, "pedro"))
    }
}

// MARK: Calendario

final class AdminNegocioCalendarioTests: XCTestCase {

    func testLeeElMesAgrupadoPorDia() throws {
        let json = #"""
        {"year":2026,"month":12,"calendar":{
          "2026-12-20":[{"id":"e2","title":"Noche","startsAt":"2026-12-21T02:00:00.000Z","startTime":"20:00","venue":"Teatro","capacity":300,"status":"PUBLISHED","kind":"series"},
                        {"id":"e1","title":"Tarde","startsAt":"2026-12-20T22:00:00.000Z","startTime":"16:00","venue":null,"capacity":100,"status":"DRAFT","kind":"single"}],
          "2026-12-05":[{"id":"e3","title":"Otro","startTime":"10:00","capacity":0,"status":"CANCELLED"}],
          "2026-12-09":[]}}
        """#
        let m = try NegCalendarioMes.leer(datos(json), anio: 2026, mes: 12)
        XCTAssertEqual(m.anio, 2026)
        XCTAssertEqual(m.mes, 12)
        XCTAssertEqual(m.total, 3)
        // Un día sin eventos no aparece, y la agenda sale por fecha y por hora.
        XCTAssertEqual(m.agenda.map { $0.dia }, ["2026-12-05", "2026-12-20"])
        XCTAssertEqual(m.agenda[1].eventos.map { $0.id }, ["e1", "e2"])
        XCTAssertTrue(m.agenda[1].eventos[1].esSerie)
        XCTAssertEqual(m.agenda[0].eventos[0].tipo, "single")
    }

    func testMesSinCalendarioNoRevienta() throws {
        let m = try NegCalendarioMes.leer(datos("{}"), anio: 2027, mes: 1)
        XCTAssertEqual(m.anio, 2027)
        XCTAssertEqual(m.total, 0)
    }

    func testMesVecinoCruzaElAnio() {
        XCTAssertEqual(NegCalendarioLogica.vecino(anio: 2026, mes: 12, delta: 1).anio, 2027)
        XCTAssertEqual(NegCalendarioLogica.vecino(anio: 2026, mes: 12, delta: 1).mes, 1)
        XCTAssertEqual(NegCalendarioLogica.vecino(anio: 2026, mes: 1, delta: -1).anio, 2025)
        XCTAssertEqual(NegCalendarioLogica.vecino(anio: 2026, mes: 1, delta: -1).mes, 12)
        XCTAssertEqual(NegCalendarioLogica.vecino(anio: 2026, mes: 6, delta: 1).mes, 7)
    }

    func testCasillasEmpiezanEnLunesYSonMultiploDeSiete() {
        // Diciembre de 2026 empieza en martes: un hueco antes del día 1.
        let dic = NegCalendarioLogica.casillas(anio: 2026, mes: 12)
        XCTAssertEqual(dic.count % 7, 0)
        XCTAssertNil(dic[0])
        XCTAssertEqual(dic[1], "2026-12-01")
        XCTAssertEqual(dic.compactMap { $0 }.count, 31)
        XCTAssertEqual(dic.compactMap { $0 }.last, "2026-12-31")
        // Febrero de 2027 empieza en lunes y tiene 28 días: cuatro filas exactas, sin huecos.
        let feb = NegCalendarioLogica.casillas(anio: 2027, mes: 2)
        XCTAssertEqual(feb.count, 28)
        XCTAssertEqual(feb[0], "2027-02-01")
        // Un domingo es la última columna: marzo de 2026 empieza en domingo y lleva seis huecos.
        let mar = NegCalendarioLogica.casillas(anio: 2026, mes: 3)
        XCTAssertEqual(mar.prefix(6).compactMap { $0 }.count, 0)
        XCTAssertEqual(mar[6], "2026-03-01")
    }

    func testTituloYNombreDeMes() {
        XCTAssertEqual(NegCalendarioLogica.titulo(anio: 2026, mes: 12), "diciembre 2026")
        XCTAssertEqual(NegCalendarioLogica.nombreDeMes(13), "")
        XCTAssertEqual(NegCalendarioLogica.etiquetaDeEstado("PUBLISHED"), "A la venta")
        XCTAssertEqual(NegCalendarioLogica.etiquetaDeEstado(""), "Sin estado")
    }
}
