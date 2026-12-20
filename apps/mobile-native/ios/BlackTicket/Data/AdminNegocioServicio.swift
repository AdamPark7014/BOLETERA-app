import Foundation

// M-ADMIN-2 (iOS) · Las llamadas de Reportes, Reembolsos, Compradores y Calendario por el `ApiClient` compartido.
//
// Solo lecturas, salvo dos escrituras con dinero: pedir un reembolso (`admin/orders/:id/refund`) y cerrar uno pendiente
// (`payments/refunds/:id/complete`). Las dos van sin reintento automático (`reintentar503: false`) y la primera con
// `Idempotency-Key`: si la respuesta no llega, el reembolso pudo haberse registrado y repetir a ciegas devolvería el dinero dos veces.

struct NegServicio {
    let api: ApiClient

    init(api: ApiClient) {
        self.api = api
    }

    private func ruta(_ base: String, _ id: String) -> String {
        var permitidos = CharacterSet.alphanumerics
        permitidos.insert(charactersIn: "-_")
        return base + (id.addingPercentEncoding(withAllowedCharacters: permitidos) ?? id)
    }

    // MARK: Reportes

    func ventas(periodo: AdminPeriodo, ahora: Date, organizacionId: String?) async throws -> AdminResumen {
        let r = NegPeriodoLogica.rango(periodo, ahora: ahora)
        return try await api.get(
            AdminConsultas.rutaResumen,
            consulta: NegConsulta.reporte(desde: r.desde, hasta: r.hasta, organizacionId: organizacionId),
            como: AdminResumen.self)
    }

    /// El ritmo y la ocupación de cada evento: no depende del periodo.
    func ritmo(organizacionId: String?) async throws -> [AdminRitmoEvento] {
        let r = try await api.get(
            AdminConsultas.rutaRitmo,
            consulta: NegConsulta.reporte(organizacionId: organizacionId),
            como: AdminRitmo.self)
        return r.eventos
    }

    func cupones(periodo: AdminPeriodo, ahora: Date, organizacionId: String?) async throws -> [NegCupon] {
        let r = NegPeriodoLogica.rango(periodo, ahora: ahora)
        let datos = try await api.get(
            "metrics/campaigns", consulta: NegConsulta.reporte(desde: r.desde, hasta: r.hasta, organizacionId: organizacionId))
        return try NegCupon.leer(datos)
    }

    func analitica(eventoId: String, periodo: AdminPeriodo, ahora: Date, organizacionId: String?) async throws -> NegAnalitica {
        let r = NegPeriodoLogica.rango(periodo, ahora: ahora)
        let datos = try await api.get(
            ruta("metrics/events/", eventoId) + "/analytics",
            consulta: NegConsulta.reporte(desde: r.desde, hasta: r.hasta, organizacionId: organizacionId))
        return try NegAnalitica.leer(datos)
    }

    /// El CSV que arma el servidor (`analytics.csv`): las mismas cifras de la pantalla, listas para Excel.
    func analiticaCsv(eventoId: String, periodo: AdminPeriodo, ahora: Date, organizacionId: String?) async throws -> Data {
        let r = NegPeriodoLogica.rango(periodo, ahora: ahora)
        return try await api.get(
            ruta("metrics/events/", eventoId) + "/analytics.csv",
            consulta: NegConsulta.reporte(desde: r.desde, hasta: r.hasta, organizacionId: organizacionId))
    }

    func ocupacionDeZonas(eventoId: String, organizacionId: String?) async throws -> [NegOcupacionZona] {
        let datos = try await api.get(
            "metrics/inventory", consulta: NegConsulta.reporte(organizacionId: organizacionId, eventoId: eventoId))
        return try NegOcupacionZona.leer(datos, eventoId: eventoId)
    }

    /// Solo la plataforma: las organizaciones que puede mirar. Una lista vacía no es un error (se queda en la propia).
    func organizaciones() async throws -> [NegOrganizacion] {
        try NegOrganizacion.leer(try await api.get("platform/super/overview"))
    }

    // MARK: Liquidaciones y conciliación (solo lectura)

    func liquidaciones(periodo: AdminPeriodo, ahora: Date, organizacionId: String?) async throws -> NegLiquidaciones {
        let r = NegPeriodoLogica.rango(periodo, ahora: ahora)
        let datos = try await api.get(
            "metrics/settlements", consulta: NegConsulta.reporte(desde: r.desde, hasta: r.hasta, organizacionId: organizacionId))
        return try NegLiquidaciones.leer(datos)
    }

    /// El cuadre del periodo. Las comprobaciones automáticas (`admin/reconciliation`) son de la organización de quien entra: con
    /// otra organización elegida no se piden, para no enseñar las de una y las cifras de otra.
    func conciliacion(periodo: AdminPeriodo, ahora: Date, organizacionId: String?) async throws -> NegConciliacion {
        let r = NegPeriodoLogica.rango(periodo, ahora: ahora)
        let datos = try await api.get(
            "payments/reconciliation", consulta: NegConsulta.reporte(desde: r.desde, hasta: r.hasta, organizacionId: organizacionId))
        var cuadre: NegConciliacion = try NegConciliacion.leer(datos)
        if organizacionId != nil { return cuadre }
        do {
            let revisiones = try await api.get("admin/reconciliation")
            cuadre.revisiones = try NegConciliacion.leerRevisiones(revisiones)
        } catch {
            if esCancelacion(error) { throw error }
            // Las comprobaciones son un extra: sin ellas el cuadre sigue valiendo.
        }
        return cuadre
    }

    // MARK: Reembolsos

    /// `estado`: PENDING, COMPLETED, FAILED, DISPUTED o `nil` para todos.
    func reembolsos(estado: String?, cursor: String?, limite: Int = 50, organizacionId: String? = nil) async throws -> NegPaginaReembolsos {
        var q: [String: String?] = ["limit": String(limite), "sort": "newest"]
        if let e = estado, !e.isEmpty { q["status"] = e }
        if let c = cursor, !c.isEmpty { q["cursor"] = c }
        if let o = organizacionId, !o.isEmpty { q["organizationId"] = o }
        return try NegPaginaReembolsos.leer(try await api.get("payments/refunds", consulta: q))
    }

    /// La orden tal cual está AHORA: de aquí sale lo cobrado, lo ya devuelto y lo que va en camino. Se lee al abrir la hoja y
    /// otra vez justo antes de mandar el reembolso.
    func orden(id: String) async throws -> AdminOrdenDetalle {
        try await api.get(AdminConsultas.rutaOrden(id: id), como: AdminOrdenDetalle.self)
    }

    /// Pide el reembolso de una orden (total o parcial). El importe va siempre explícito. Sin reintento automático y con llave
    /// de idempotencia: `llave` es la misma mientras el diálogo siga abierto, así un reintento de la persona no devuelve el
    /// dinero dos veces (el API contesta `replayed: true` con el reembolso que ya existía).
    func reembolsar(
        ordenId: String, importe: Double, motivo: String, nota: String, llave: String
    ) async throws -> NegResultadoReembolso {
        let cuerpo: [String: Any] = NegCuerpoReembolso.armar(importe: importe, motivo: motivo, nota: nota)
        let datos = try await api.post(
            ruta("admin/orders/", ordenId) + "/refund", json: cuerpo, idempotencia: llave, reintentar503: false)
        return try NegResultadoReembolso.leer(datos)
    }

    /// Cierra un reembolso pendiente: el dinero ya salió del portal de pagos. Libera el inventario de la orden. Devuelve `true`
    /// si otra persona ya lo había cerrado.
    func completarReembolso(id: String, referencia: String?) async throws -> Bool {
        var cuerpo: [String: Any] = [:]
        if let r = referencia?.trimmingCharacters(in: .whitespacesAndNewlines), !r.isEmpty { cuerpo["banorteReference"] = r }
        let datos = try await api.post(
            ruta("payments/refunds/", id) + "/complete", json: cuerpo, reintentar503: false)
        return NegPaginaReembolsos.yaEstabaCompletado(datos)
    }

    // MARK: Compradores

    /// Las órdenes más recientes (hasta 200, lo máximo que da el API) para armar la lista de compradores. Con `texto` el API busca
    /// por nombre, correo o folio y devuelve las coincidencias más recientes.
    func ordenes(texto: String, organizacionId: String?) async throws -> AdminOrdenesPagina {
        var q: [String: String?] = ["limit": "200"]
        let limpio: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if !limpio.isEmpty { q["search"] = limpio }
        if let o = organizacionId, !o.isEmpty { q["organizationId"] = o }
        return try await api.get(AdminConsultas.rutaOrdenes, consulta: q, como: AdminOrdenesPagina.self)
    }

    /// Reenvía los boletos de una orden al correo del comprador.
    func reenviarBoletos(ordenId: String) async throws {
        _ = try await api.post(ruta("admin/orders/", ordenId) + "/resend-email", reintentar503: false)
    }

    // MARK: Calendario

    func calendario(anio: Int, mes: Int, organizacionId: String?) async throws -> NegCalendarioMes {
        var q: [String: String?] = [:]
        if let o = organizacionId, !o.isEmpty { q["organizationId"] = o }
        let datos = try await api.get("events/manage/calendar/\(mes)/\(anio)", consulta: q)
        return try NegCalendarioMes.leer(datos, anio: anio, mes: mes)
    }
}
