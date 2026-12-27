import Foundation

// «Lo que espera tu decisión» de Hoy. Son las MISMAS reglas, el mismo orden y las mismas palabras que el panel web
// (`apps/admin/lib/sistema-hoy.ts`): si cambian allá, cambian aquí y en `AdminDecisiones.kt`.

/// Qué clase de pendiente es: decide el botón y el ícono.
enum AdminTipoDeDecision: Equatable {
    case sinBoletos, reembolso, sinRed, pagos, contracargos, aviso
}

/// A dónde lleva una fila. `ninguno` solo informa: no se ofrece un toque que no abre nada.
enum AdminDestinoDeDecision: Equatable {
    case orden(id: String, folio: String)
    case ordenes(AdminFiltroEstado)
    case reembolsos
    case evento(id: String)
    case eventos
    case cajas
    case ninguno
}

/// Una fila de la lista.
struct AdminDecision: Identifiable, Equatable {
    let clave: String
    let tipo: AdminTipoDeDecision
    /// El ícono 3D (`V4IconoModulo`).
    let icono: String
    let titulo: String
    let detalle: String
    var monto: Double? = nil
    /// Desde cuándo espera (ISO).
    var desde: String? = nil
    /// Cuántas cosas representa la fila (suma del «N cosas esperan tu decisión»).
    let cuenta: Int
    let destino: AdminDestinoDeDecision

    var id: String { clave }
}

struct AdminListaDeDecisiones: Equatable {
    let filas: [AdminDecision]
    let total: Int
}

/// Dinero de una moneda: pesos y dólares nunca se suman.
struct AdminMontoPorMoneda: Equatable {
    let moneda: String
    let monto: Double

    /// «$3,348.00», «US$50.00».
    var cifra: String {
        let numero: String = Formato.pesos(monto, decimales: 2)
        switch moneda {
        case "MXN": return numero
        case "USD": return "US" + numero
        default: return numero + " " + moneda
        }
    }
}

/// `GET admin/orders/por-devolver`: cuántos cobros, cuánto por moneda y desde cuándo espera el más viejo.
struct AdminPorDevolver: Equatable {
    let cuantos: Int
    let montos: [AdminMontoPorMoneda]
    let desde: String?

    /// «3 cobros · el más viejo hace 2 días».
    func detalle(ahora: Date) -> String {
        let hace: String = AdminDecisiones.haceCuanto(desde, ahora: ahora)
        let cobros: String = cuantos == 1 ? "1 cobro" : "\(Formato.entero(cuantos)) cobros"
        if hace.isEmpty { return cobros }
        return cuantos == 1 ? "\(cobros) · \(hace)" : "\(cobros) · el más viejo \(hace)"
    }

    /// `nil` con la cuenta en cero: no hay nada que enseñar.
    static func leer(_ datos: Data) throws -> AdminPorDevolver? {
        let o: [String: Any] = try NegJSON.objeto(datos)
        let cuantos: Int = NegJSON.entero(o["count"])
        guard cuantos > 0 else { return nil }
        var montos: [AdminMontoPorMoneda] = []
        for m in NegJSON.lista(o["amounts"]) {
            let monto: Double = NegJSON.dinero(m["amount"])
            guard monto > 0, let moneda = NegJSON.texto(m["currency"]) else { continue }
            montos.append(AdminMontoPorMoneda(moneda: moneda.uppercased(), monto: monto))
        }
        return AdminPorDevolver(cuantos: cuantos, montos: montos, desde: NegJSON.texto(o["since"]))
    }
}

/// Lo leído del servidor para armar la lista.
struct AdminPendientesDeDecidir: Equatable {
    var porReembolsar: [AdminOrdenFila] = []
    var totalPorReembolsar: Int = 0
    var reembolsos: [NegReembolso] = []
    var hayMasReembolsos: Bool = false
    var sinRed: Int = 0
    var sinConfirmar: [AdminOrdenFila] = []
    var totalSinConfirmar: Int = 0
    /// Lo cobrado sin boleto que falta devolver; `nil` si no hay nada o el servidor todavía no lo contesta.
    var porDevolver: AdminPorDevolver? = nil
    /// Alguna de las lecturas falló: la lista puede estar corta y hay que decirlo.
    var incompleto: Bool = false
}

enum AdminDecisiones {
    private static let sinNombre = "Comprador sin nombre"

    private static func nombre(_ texto: String?) -> String {
        let limpio: String = (texto ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.isEmpty ? sinNombre : limpio
    }

    private static func canalDeCompra(_ canal: String) -> String? {
        switch canal.uppercased() {
        case "WEB": return "comprados en la web"
        case "MOBILE", "APP": return "comprados en la app"
        case "TAQUILLA": return "comprados en taquilla"
        case "PHONE": return "comprados por teléfono"
        default: return nil
        }
    }

    /// «Diego y Karla», «Diego, Karla y 3 más».
    static func nombresJuntos(_ lista: [String], total: Int) -> String {
        let dos: [String] = Array(lista.prefix(2))
        let resto: Int = total - dos.count
        return resto > 0 ? "\(dos.joined(separator: ", ")) y \(resto) más" : dos.joined(separator: " y ")
    }

    private static func sinRepetir(_ lista: [String]) -> [String] {
        var vistos = Set<String>()
        return lista.filter { (n: String) -> Bool in vistos.insert(n).inserted }
    }

    /// «General — Gala en el Foro» → «General (Gala en el Foro)»: junto a otro nombre no se confunde.
    static func zonaConEvento(_ nombre: String) -> String {
        let partes: [String] = nombre.components(separatedBy: " — ")
        guard partes.count == 2, !partes[0].isEmpty, !partes[1].isEmpty else { return nombre }
        return "\(partes[0]) (\(partes[1]))"
    }

    /// «Inventario bajo — VIP» son el aviso y a quién le toca.
    private static func tituloYNombre(_ a: AdminAlerta) -> (titulo: String, nombre: String) {
        let partes: [String] = a.titulo.components(separatedBy: " — ")
        let resto: String = partes.count > 1 ? partes.dropFirst().joined(separator: " — ") : a.titulo
        let etiqueta: String = (a.etiquetaEntidad ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let nombre: String = etiqueta.isEmpty ? resto.trimmingCharacters(in: .whitespaces) : etiqueta
        return (partes[0].trimmingCharacters(in: .whitespaces), zonaConEvento(nombre))
    }

    /// La lista en orden: el dinero cobrado sin boleto, los reembolsos pedidos (el más viejo arriba), las ventas sin red, los
    /// pagos sin confirmar, los contracargos y los avisos de inventario. El ritmo de venta no entra: se ve en cada evento.
    static func armar(_ p: AdminPendientesDeDecidir, contracargos: Int, alertas: [AdminAlerta]) -> AdminListaDeDecisiones {
        var filas: [AdminDecision] = []
        filas.append(contentsOf: deSinBoletos(p))
        filas.append(contentsOf: deReembolsos(p))
        if p.sinRed > 0 {
            filas.append(AdminDecision(
                clave: "sin-red", tipo: .sinRed, icono: "a_atorados",
                titulo: "\(p.sinRed) \(p.sinRed == 1 ? "venta sin red" : "ventas sin red") por revisar",
                detalle: "Se cobraron sin internet", cuenta: p.sinRed, destino: .cajas))
        }
        if let pagos = dePagos(p) { filas.append(pagos) }
        if contracargos > 0 {
            filas.append(AdminDecision(
                clave: "contracargos", tipo: .contracargos, icono: "a_contracargos",
                titulo: contracargos == 1 ? "1 contracargo abierto" : "\(contracargos) contracargos abiertos",
                detalle: "Se responden en el portal de pagos", cuenta: contracargos, destino: .ninguno))
        }
        filas.append(contentsOf: deAvisos(alertas))
        let total: Int = filas.reduce(0) { (suma: Int, f: AdminDecision) -> Int in suma + f.cuenta }
        return AdminListaDeDecisiones(filas: filas, total: total)
    }

    private static func deSinBoletos(_ p: AdminPendientesDeDecidir) -> [AdminDecision] {
        var filas: [AdminDecision] = p.porReembolsar.map { (o: AdminOrdenFila) -> AdminDecision in
            let evento: String = o.evento ?? ""
            let compra: String = o.boletos > 0 && !evento.isEmpty
                ? "\(AdminFormato.boletos(o.boletos)) de \(evento)"
                : (o.boletos > 0 ? AdminFormato.boletos(o.boletos) : evento)
            let detalle: String = [compra, canalDeCompra(o.canal) ?? ""]
                .filter { (s: String) -> Bool in !s.isEmpty }
                .joined(separator: " · ")
            return AdminDecision(
                clave: "sb-\(o.id)", tipo: .sinBoletos, icono: "a_sinboletos",
                titulo: "\(nombre(o.comprador)) pagó y no recibió boletos", detalle: detalle,
                monto: o.cobrado ?? o.esperado, desde: o.creada, cuenta: 1,
                destino: .orden(id: o.id, folio: o.folio))
        }
        let demas: Int = p.totalPorReembolsar - p.porReembolsar.count
        if demas > 0 {
            filas.append(AdminDecision(
                clave: "sb-mas", tipo: .sinBoletos, icono: "a_sinboletos",
                titulo: "\(demas) más cobradas sin boleto", detalle: "Ver la lista completa",
                cuenta: demas, destino: .ordenes(.porReembolsar)))
        }
        return filas
    }

    private static func deReembolsos(_ p: AdminPendientesDeDecidir) -> [AdminDecision] {
        let porFecha: [NegReembolso] = p.reembolsos.sorted { (a: NegReembolso, b: NegReembolso) -> Bool in
            (a.solicitado ?? "") < (b.solicitado ?? "")
        }
        var filas: [AdminDecision] = porFecha.map { (r: NegReembolso) -> AdminDecision in
            AdminDecision(
                clave: "re-\(r.id)", tipo: .reembolso, icono: "reembolsos",
                titulo: "Reembolso · \(nombre(r.comprador))", detalle: r.evento,
                monto: r.importe, desde: r.solicitado, cuenta: 1, destino: .reembolsos)
        }
        if p.hayMasReembolsos {
            filas.append(AdminDecision(
                clave: "re-mas", tipo: .reembolso, icono: "reembolsos",
                titulo: "Hay más reembolsos pedidos", detalle: "Ver la cola completa", cuenta: 0, destino: .reembolsos))
        }
        return filas
    }

    private static func dePagos(_ p: AdminPendientesDeDecidir) -> AdminDecision? {
        let total: Int = p.totalSinConfirmar
        guard total > 0 else { return nil }
        let primera: AdminOrdenFila? = p.sinConfirmar.first
        let quienes: [String] = sinRepetir(p.sinConfirmar.map { (o: AdminOrdenFila) -> String in nombre(o.comprador) })
        let suma: Double = p.sinConfirmar.reduce(0) { (s: Double, o: AdminOrdenFila) -> Double in s + (o.cobrado ?? o.esperado) }
        let desde: String? = p.sinConfirmar.compactMap { (o: AdminOrdenFila) -> String? in o.creada }.min()
        let titulo: String = total == 1
            ? "Pago de \(primera.map { (o: AdminOrdenFila) -> String in nombre(o.comprador) } ?? "un comprador") sin confirmar"
            : "\(total) pagos sin confirmar"
        return AdminDecision(
            clave: "pagos", tipo: .pagos, icono: "a_atorados", titulo: titulo,
            detalle: total == 1 ? (primera?.evento ?? "") : nombresJuntos(quienes, total: total),
            // Si no llegaron todas, la suma sería de unas cuantas: no se enseña.
            monto: p.sinConfirmar.count >= total ? suma : nil,
            desde: desde, cuenta: total, destino: .ordenes(.pendientes))
    }

    private static func deAvisos(_ alertas: [AdminAlerta]) -> [AdminDecision] {
        let prefijo: String = AdminAlertaTextos.prefijoCobroRepetido
        var filas: [AdminDecision] = []
        for a in alertas where a.id.hasPrefix(prefijo) {
            let folio: String = a.etiquetaEntidad ?? ""
            let orden: String = a.entidadId ?? ""
            filas.append(AdminDecision(
                clave: a.id, tipo: .aviso, icono: "reembolsos", titulo: AdminAlertaTextos.tituloCobroRepetido,
                detalle: a.explicacion.isEmpty ? folio : a.explicacion, cuenta: 1,
                destino: orden.isEmpty ? .ninguno : .orden(id: orden, folio: folio)))
        }
        // Los avisos se juntan por tipo: «3 zonas agotadas» en vez de tres filas casi iguales.
        var titulos: [String] = []
        var grupos: [String: [AdminAlerta]] = [:]
        for a in alertas where a.dominio != "events" && a.severidad != .info && !a.id.hasPrefix(prefijo) {
            let titulo: String = tituloYNombre(a).titulo
            if grupos[titulo] == nil { titulos.append(titulo) }
            grupos[titulo, default: []].append(a)
        }
        for titulo in titulos {
            guard let lista = grupos[titulo], let primera = lista.first else { continue }
            let nombres: [String] = lista.map { (a: AdminAlerta) -> String in tituloYNombre(a).nombre }
            let una: Bool = lista.count == 1
            var destino: AdminDestinoDeDecision = .eventos
            if una, (primera.tipoEntidad ?? "").lowercased() == "event", let id = primera.entidadId, !id.isEmpty {
                destino = .evento(id: id)
            }
            filas.append(AdminDecision(
                clave: "aviso-\(titulo)", tipo: .aviso, icono: primera.dominio == "fraud" ? "a_contracargos" : "recintos",
                titulo: una ? "\(titulo): \(nombres[0])" : "\(titulo) · \(lista.count)",
                detalle: una ? "Revisar el evento" : nombresJuntos(nombres, total: nombres.count),
                cuenta: 1, destino: destino))
        }
        return filas
    }

    /// «Nada espera tu decisión», «1 cosa espera tu decisión», «6 cosas esperan tu decisión».
    static func titulo(_ total: Int) -> String {
        switch total {
        case 0: return "Nada espera tu decisión"
        case 1: return "1 cosa espera tu decisión"
        default: return "\(Formato.entero(total)) cosas esperan tu decisión"
        }
    }

    /// «ahora», «hace 45 min», «hace 2 h», «hace 3 días»; vacío sin fecha.
    static func haceCuanto(_ iso: String?, ahora: Date) -> String {
        guard let fecha = Formato.fecha(iso) else { return "" }
        let minutos: Int = max(0, Int(ahora.timeIntervalSince(fecha) / 60))
        if minutos < 1 { return "ahora" }
        if minutos < 60 { return "hace \(minutos) min" }
        if minutos < 1440 { return "hace \(minutos / 60) h" }
        let dias: Int = minutos / 1440
        return "hace \(dias) \(dias == 1 ? "día" : "días")"
    }

    /// Dos días o más esperando: se marca en ámbar.
    static func yaEsViejo(_ iso: String?, ahora: Date) -> Bool {
        guard let fecha = Formato.fecha(iso) else { return false }
        return ahora.timeIntervalSince(fecha) >= 48 * 3600
    }

    /// Quién puede ver las ventas sin red que dejó un corte (`GET taquilla/pendientes`).
    static func veVentasSinRed(_ rol: String?) -> Bool {
        let r: String = (rol ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        return ["VENUE_MANAGER", "ADMIN", "SUPER_ADMIN"].contains(r)
    }

    /// ¿Este rol decide algo en Hoy? Mercadotecnia y auditoría solo miran.
    static func tiene(_ rol: String?) -> Bool {
        NegPermisos.puedeVerOrdenes(rol) || NegPermisos.puedeVerReembolsos(rol) || veVentasSinRed(rol)
    }

    // MARK: Lectura

    /// Lee lo que espera decisión, solo lo que el rol puede ver. Si falla una lectura se enseña lo demás y se avisa
    /// (`incompleto`); si fallan todas, falla la carga. Una sesión vencida siempre se propaga.
    static func leer(api: ApiClient, rol: String?, ahora: Date = Date()) async throws -> AdminPendientesDeDecidir {
        let veOrdenes: Bool = NegPermisos.puedeVerOrdenes(rol)
        let veReembolsos: Bool = NegPermisos.puedeVerReembolsos(rol)
        let veSinRed: Bool = veVentasSinRed(rol)

        async let devolver: Result<AdminOrdenesPagina, Error>? = veOrdenes
            ? intentar { try await pagina(api, estado: .porReembolsar, limite: 20) } : nil
        async let dinero: Result<AdminPorDevolver?, Error>? = veOrdenes ? intentar { try await porDevolver(api) } : nil
        async let reembolsos: Result<NegPaginaReembolsos, Error>? = veReembolsos
            ? intentar {
                try NegPaginaReembolsos.leer(try await api.get(
                    "payments/refunds", consulta: ["status": "PENDING", "limit": "20", "sort": "oldest"]))
            } : nil
        // Pagos de las últimas 48 h que llevan 15 min o más: antes de eso la persona todavía está pagando.
        async let pagos: Result<AdminOrdenesPagina, Error>? = veOrdenes
            ? intentar {
                try await pagina(
                    api, estado: .pendientes, limite: 100,
                    desde: ahora.addingTimeInterval(-48 * 3600), hasta: ahora.addingTimeInterval(-15 * 60))
            } : nil
        async let sinRed: Result<Int, Error>? = veSinRed
            ? intentar { try contar(try await api.get("taquilla/pendientes")) } : nil

        let d = await devolver
        let r = await reembolsos
        let p = await pagos
        let s = await sinRed
        let m = await dinero

        let fallos: [Error] = [fallo(d), fallo(r), fallo(p), fallo(s), fallo(m)].compactMap { (e: Error?) -> Error? in e }
        for e in fallos {
            if esCancelacion(e) { throw e }
            if let api = e as? ApiError, api.esNoAutorizado { throw e }
        }
        let paginaDevolver: AdminOrdenesPagina? = valor(d)
        let paginaReembolsos: NegPaginaReembolsos? = valor(r)
        let paginaPagos: AdminOrdenesPagina? = valor(p)
        let cuentaSinRed: Int? = valor(s)
        if let primero = fallos.first,
            paginaDevolver == nil, paginaReembolsos == nil, paginaPagos == nil, cuentaSinRed == nil {
            throw primero
        }
        return AdminPendientesDeDecidir(
            porReembolsar: paginaDevolver?.filas ?? [],
            totalPorReembolsar: paginaDevolver.map { (x: AdminOrdenesPagina) -> Int in x.total ?? x.filas.count } ?? 0,
            reembolsos: paginaReembolsos?.reembolsos ?? [],
            hayMasReembolsos: paginaReembolsos?.hayMas ?? false,
            sinRed: cuentaSinRed ?? 0,
            sinConfirmar: paginaPagos?.filas ?? [],
            totalSinConfirmar: paginaPagos.map { (x: AdminOrdenesPagina) -> Int in x.total ?? x.filas.count } ?? 0,
            porDevolver: valor(m) ?? nil,
            incompleto: !fallos.isEmpty)
    }

    /// Es un dato de más: si el servidor todavía no lo contesta (404) no se enseña y no se avisa de una falla.
    private static func porDevolver(_ api: ApiClient) async throws -> AdminPorDevolver? {
        do {
            return try AdminPorDevolver.leer(try await api.get(AdminConsultas.rutaOrdenes + "/por-devolver"))
        } catch let e as ApiError where e.codigo == 404 || e.codigo == 403 {
            return nil
        }
    }

    private static func intentar<T>(_ leer: () async throws -> T) async -> Result<T, Error> {
        do { return .success(try await leer()) } catch { return .failure(error) }
    }

    private static func fallo<T>(_ r: Result<T, Error>?) -> Error? {
        if case .failure(let e)? = r { return e }
        return nil
    }

    private static func valor<T>(_ r: Result<T, Error>?) -> T? {
        if case .success(let v)? = r { return v }
        return nil
    }

    private static func pagina(
        _ api: ApiClient, estado: AdminFiltroEstado, limite: Int, desde: Date? = nil, hasta: Date? = nil
    ) async throws -> AdminOrdenesPagina {
        var consulta = AdminOrdenesConsulta()
        consulta.filtro = estado
        var q: [String: String?] = AdminConsultas.ordenes(consulta: consulta, cursor: nil, limite: limite)
        if let desde { q["from"] = Formato.iso(desde) }
        if let hasta { q["to"] = Formato.iso(hasta) }
        return try await api.get(AdminConsultas.rutaOrdenes, consulta: q, como: AdminOrdenesPagina.self)
    }

    /// `GET taquilla/pendientes` contesta un arreglo; otra cosa no es «cero», es una respuesta que no se entiende.
    static func contar(_ datos: Data) throws -> Int {
        guard let lista = try JSONSerialization.jsonObject(with: datos) as? [Any] else {
            throw URLError(.cannotParseResponse)
        }
        return lista.count
    }

    // MARK: Dar los boletos de una venta ya cobrada

    /// ¿Una venta cobrada sin boletos todavía puede recibirlos? Si la ruta no existe, el rol no pasa o no hay red, la
    /// respuesta es no: el botón no se ofrece y queda «Ver venta».
    static func puedeEntregar(api: ApiClient, orden: String) async -> Bool {
        guard let datos = try? await api.get(AdminConsultas.rutaOrden(id: orden) + "/entrega"),
            let o = try? NegJSON.objeto(datos) else { return false }
        return MapaJSON.booleano(o["puedeEntregar"])
    }

    /// Da los boletos (no cobra). El API contesta `CONFIRMAR` si hay algo que la persona debe aceptar antes.
    static func entregar(api: ApiClient, orden: String, confirmado: Bool) async throws {
        let _: Data = try await api.post(AdminConsultas.rutaOrden(id: orden) + "/entrega", json: ["confirmado": confirmado])
    }
}
