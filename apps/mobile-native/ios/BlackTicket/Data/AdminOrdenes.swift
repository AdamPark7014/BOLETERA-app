import Foundation

// Pestaña «Órdenes» del admin (solo lectura).
//  - GET admin/orders      -> admin.controller.ts L51 y admin.service.ts `listOrders()` (L327-466).
//    Sobre: { data, nextCursor, hasMore, limit, filters, warnings }.
//  - GET admin/orders/:id  -> admin.controller.ts L57 y admin.service.ts `getOrder()` (L468-504):
//    la orden de Prisma con `event`, `payment`, `refunds` e `items.tickets`.
// Los importes son PESOS en texto («720» o «720.00»): columnas Decimal(12,2) serializadas como string.
// El controlador acepta `search`, `status`, `channel`, `eventId`, `offerId`, `from`, `to`, `cursor` y `limit`.
// Un servidor viejo puede ignorarlos: por eso la app revisa en `filters` si los atendió y, si no, filtra lo cargado.

// MARK: Filtros

/// Chips de estado de la pestaña de órdenes. `estadoApi` es el valor de `OrderStatus`.
enum AdminFiltroEstado: String, CaseIterable, Identifiable, Equatable {
    case todas
    case completadas
    case pendientes
    case fallidas
    case canceladas
    case reembolsadas
    case reembolsoParcial
    case porReembolsar

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .todas: return "Todas"
        case .completadas: return "Completadas"
        case .pendientes: return "Pendientes"
        case .fallidas: return "Fallidas"
        case .canceladas: return "Canceladas"
        case .reembolsadas: return "Reembolsadas"
        case .reembolsoParcial: return "Reembolso parcial"
        // La forma corta en el filtro (como la web); la fila y el detalle dicen la frase completa.
        case .porReembolsar: return "Sin boleto"
        }
    }

    var estadoApi: String? {
        switch self {
        case .todas: return nil
        case .completadas: return "COMPLETED"
        case .pendientes: return "PENDING"
        case .fallidas: return "FAILED"
        case .canceladas: return "CANCELLED"
        case .reembolsadas: return "REFUNDED"
        case .reembolsoParcial: return "PARTIALLY_REFUNDED"
        case .porReembolsar: return "PENDING_REFUND"
        }
    }
}

/// Lo que la persona pidió ver: texto de búsqueda (ya sin espacios sobrantes), estado, canal, evento, zona y fechas.
struct AdminOrdenesConsulta: Equatable {
    var texto: String = ""
    var filtro: AdminFiltroEstado = .todas
    /// Valor de `SalesChannel` («WEB», «TAQUILLA»…); `nil` = todos los canales.
    var canal: String? = nil
    var evento: AdminEventoFiltro? = nil
    var zona: AdminZonaFiltro? = nil
    var rango: AdminRangoFecha = .cualquiera

    var esVacia: Bool {
        texto.isEmpty && filtro == .todas && canal == nil && evento == nil && zona == nil && rango == .cualquiera
    }
}

// MARK: Fila de la lista

/// Una orden de `admin/orders` (`data[]`).
struct AdminOrdenFila: Identifiable, Equatable {
    let id: String
    /// Folio público (`publicId`).
    let folio: String
    let estado: String
    let canal: String
    let correo: String?
    let comprador: String?
    let creada: String?
    let completada: String?
    let eventoId: String?
    let evento: String?
    let boletos: Int
    let reembolsos: Int
    /// Lo facturado (`expectedAmount`), en pesos.
    let esperado: Double
    let moneda: String
    /// Lo que el banco liquidó (`chargedAmount`); `nil` si no hay pago.
    let cobrado: Double?
    /// El cobro no cuadra con lo facturado (`settlementMismatch`).
    let descuadre: Bool
    let pasarela: String?
    let estadoPago: String?
    /// Cancelada con el dinero ya devuelto; `nil` en todas las demás.
    var devolucion: Devolucion? = nil

    /// Lo que va como título del renglón: nombre, o correo, o folio.
    var titulo: String {
        if let c = comprador, !c.isEmpty { return c }
        // Un correo inventado por la taquilla no se enseña como si fuera de una persona.
        if let e = AdminCorreoRelleno.real(correo) { return e }
        let habiaCorreo: Bool = !(correo ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        if habiaCorreo && canal.uppercased() == "TAQUILLA" { return "Venta en taquilla" }
        // Sin nombre ni correo, el título es el folio.
        return folio
    }

    var requiereAccion: Bool { AdminEtiquetas.ordenRequiereAccion(estado) }
}

private struct AdminPagoFilaRef: Decodable {
    let pasarela: String?
    let estado: String?

    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.pasarela = c.texto("gateway")
        self.estado = c.texto("status")
    }
}

/// `event`: `{ id, title, slug }`.
private struct AdminEventoRef: Decodable {
    let id: String?
    let titulo: String?

    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.id = c.texto("id")
        self.titulo = c.texto("title")
    }
}

extension AdminOrdenFila: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        guard let id = c.texto("id") else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Orden sin id"))
        }
        self.id = id
        self.folio = c.texto("publicId") ?? id
        self.estado = c.texto("status") ?? ""
        self.canal = c.texto("channel") ?? ""
        self.correo = c.texto("buyerEmail")
        self.comprador = c.texto("buyerName")
        self.creada = c.texto("createdAt")
        self.completada = c.texto("completedAt")
        let evento = c.objeto("event", de: AdminEventoRef.self)
        self.eventoId = evento?.id
        self.evento = evento?.titulo
        self.boletos = c.entero("ticketCount") ?? 0
        self.reembolsos = c.entero("refundCount") ?? 0
        self.esperado = c.numero("expectedAmount") ?? 0
        self.moneda = c.texto("expectedCurrency") ?? "MXN"
        self.cobrado = c.numero("chargedAmount")
        self.descuadre = c.booleano("settlementMismatch") ?? false
        let pago = c.objeto("payment", de: AdminPagoFilaRef.self)
        self.pasarela = pago?.pasarela
        self.estadoPago = pago?.estado
        self.devolucion = c.objeto("devolucion", de: Devolucion.self)
    }
}

// MARK: Página

/// Lo que el servidor dice haber filtrado (`filters` del sobre).
struct AdminEcoFiltros: Equatable {
    let busqueda: String?
    let estado: String?
    var canal: String? = nil
    var eventoId: String? = nil
    var zonaId: String? = nil
    /// `from` del eco: solo importa si vino o no (el servidor lo devuelve en su propio formato).
    var desde: String? = nil
}

extension AdminEcoFiltros: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.busqueda = c.texto("search")
        self.estado = c.texto("status")
        self.canal = c.texto("channel")
        self.eventoId = c.texto("eventId")
        self.zonaId = c.texto("offerId")
        self.desde = c.texto("from")
    }
}

/// Respuesta de `GET admin/orders`.
struct AdminOrdenesPagina: Equatable {
    let filas: [AdminOrdenFila]
    /// `id` de la última orden de esta página; se manda como `cursor` para pedir la siguiente.
    let siguienteCursor: String?
    let hayMas: Bool
    let limite: Int
    let eco: AdminEcoFiltros?
    /// Avisos del servidor (p. ej. «la búsqueda por nombre se limitó a 90 días»).
    let avisos: [String]
    /// Cuántas órdenes cumplen la consulta en total (`total`); `nil` si el servidor no lo dice.
    var total: Int? = nil

    /// ¿El servidor atendió lo que se pidió? Si la consulta trae búsqueda o estado y el eco de
    /// `filters` no los repite, el servidor los ignoró y la app tiene que filtrar lo cargado.
    func atiende(_ consulta: AdminOrdenesConsulta) -> Bool {
        let quiereTexto = !consulta.texto.isEmpty
        let quiereEstado = consulta.filtro.estadoApi != nil
        if !quiereTexto && !quiereEstado && consulta.cantidadEnHoja == 0 { return true }
        guard let eco else { return false }
        if quiereTexto && eco.busqueda != consulta.texto { return false }
        if quiereEstado && eco.estado != consulta.filtro.estadoApi { return false }
        if let canal = consulta.canal, eco.canal != canal { return false }
        if let evento = consulta.evento, eco.eventoId != evento.id { return false }
        if let zona = consulta.zona, eco.zonaId != zona.id { return false }
        if consulta.rango != .cualquiera && eco.desde == nil { return false }
        return true
    }
}

extension AdminOrdenesPagina: Decodable {
    init(from decoder: Decoder) throws {
        if var sinLlave = try? decoder.unkeyedContainer() {
            // Respuesta antigua: un arreglo suelto, sin paginación.
            let filas = adminLeerLista(&sinLlave, de: AdminOrdenFila.self)
            self.filas = filas
            self.siguienteCursor = nil
            self.hayMas = false
            self.limite = filas.count
            self.eco = nil
            self.avisos = []
            return
        }
        let c = try decoder.contenedorDinamico()
        let filas = c.lista("data", de: AdminOrdenFila.self)
        let cursor = c.texto("nextCursor")
        self.filas = filas
        self.siguienteCursor = cursor
        self.hayMas = c.booleano("hasMore") ?? (cursor != nil)
        self.limite = c.entero("limit") ?? filas.count
        self.eco = c.objeto("filters", de: AdminEcoFiltros.self)
        self.avisos = c.lista("warnings", de: String.self)
        self.total = c.entero("total")
    }
}

// MARK: Lógica de la lista

enum AdminOrdenesLogica {

    /// Suma una página a lo ya cargado sin repetir órdenes (por `id`). `agregadas` = 0 significa que
    /// la página no trajo nada nuevo: el servidor ignoró el cursor y hay que dejar de pedir más.
    static func fusionar(
        existentes: [AdminOrdenFila], nuevas: [AdminOrdenFila]
    ) -> (filas: [AdminOrdenFila], agregadas: Int) {
        var vistos = Set<String>()
        for fila in existentes { vistos.insert(fila.id) }
        var salida = existentes
        var agregadas = 0
        for fila in nuevas {
            if vistos.contains(fila.id) { continue }
            vistos.insert(fila.id)
            salida.append(fila)
            agregadas += 1
        }
        return (salida, agregadas)
    }

    /// Filtro local sobre lo cargado: estado, canal, evento y fechas exactos, y texto en folio, correo, nombre o
    /// evento (sin importar mayúsculas ni acentos). Es más amplio que el del servidor, así que no quita nada de
    /// lo que el servidor sí encontró. La zona no se puede revisar aquí (la lista no trae sus partidas).
    static func filtrar(
        _ filas: [AdminOrdenFila], consulta: AdminOrdenesConsulta, ahora: Date = Date()
    ) -> [AdminOrdenFila] {
        if consulta.esVacia { return filas }
        let desde: Date? = consulta.rango.desde(ahora: ahora)
        var salida: [AdminOrdenFila] = []
        for fila in filas {
            if let estado = consulta.filtro.estadoApi, fila.estado.uppercased() != estado { continue }
            if let canal = consulta.canal, fila.canal.uppercased() != canal.uppercased() { continue }
            if let evento = consulta.evento, fila.eventoId != evento.id { continue }
            if let desde {
                guard let creada = Formato.fecha(fila.creada), creada >= desde else { continue }
            }
            if !consulta.texto.isEmpty {
                let coincide = AdminTexto.coincide(fila.folio, consulta.texto)
                    || AdminTexto.coincide(fila.id, consulta.texto)
                    || AdminTexto.coincide(fila.correo, consulta.texto)
                    || AdminTexto.coincide(fila.comprador, consulta.texto)
                    || AdminTexto.coincide(fila.evento, consulta.texto)
                if !coincide { continue }
            }
            salida.append(fila)
        }
        return salida
    }
}

// MARK: Detalle de una orden

struct AdminBoleto: Identifiable, Equatable {
    let id: String
    let codigo: String
    let estado: String
    let seccion: String?
    let fila: String?
    let asiento: String?

    /// «Platea · Fila B · Asiento 12»; sin lugar marcado, «Entrada general».
    var lugar: String {
        var partes: [String] = []
        if let s = seccion { partes.append(s) }
        if let f = fila { partes.append("Fila \(f)") }
        if let a = asiento { partes.append("Asiento \(a)") }
        return partes.isEmpty ? "Entrada general" : partes.joined(separator: " · ")
    }
}

extension AdminBoleto: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        guard let id = c.texto("id") else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Boleto sin id"))
        }
        self.id = id
        self.codigo = c.texto("code") ?? ""
        self.estado = c.texto("status") ?? ""
        self.seccion = c.texto("section")
        self.fila = c.texto("row")
        self.asiento = c.texto("seatNumber")
    }
}

/// Un renglón de la orden (`items[]`): una zona o tipo de comprador con su cantidad.
struct AdminPartida: Identifiable, Equatable {
    let id: String
    let cantidad: Int
    let precio: Double?
    let cargo: Double?
    let subtotal: Double?
    /// «Niño», «INAPAM»; `nil` = general.
    let tipoComprador: String?
    let boletos: [AdminBoleto]
}

extension AdminPartida: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        guard let id = c.texto("id") else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Partida sin id"))
        }
        self.id = id
        self.cantidad = c.entero("quantity") ?? 0
        self.precio = c.numero("unitPrice")
        self.cargo = c.numero("unitFees")
        self.subtotal = c.numero("subtotal")
        self.tipoComprador = c.texto("buyerTypeName")
        self.boletos = c.lista("tickets", de: AdminBoleto.self)
    }
}

/// `payment` de la orden: lo que cobró la pasarela.
struct AdminPago: Equatable {
    let pasarela: String?
    let estado: String?
    let monto: Double?
    let moneda: String?
    let metodo: String?
    let ultimos4: String?
    let marca: String?
    let error: String?
    let procesadoEn: String?

    /// «Visa ···· 4242». Solo si el banco devolvió los últimos cuatro dígitos.
    var tarjeta: String? {
        guard let u = ultimos4, !u.isEmpty else { return nil }
        let nombre = marca ?? "Tarjeta"
        return "\(nombre) ···· \(u)"
    }
}

extension AdminPago: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.pasarela = c.texto("gateway")
        self.estado = c.texto("status")
        self.monto = c.numero("amount")
        self.moneda = c.texto("currency")
        self.metodo = c.texto("method")
        self.ultimos4 = c.texto("lastFourDigits")
        self.marca = c.texto("brand")
        self.error = c.texto("errorMessage")
        self.procesadoEn = c.texto("processedAt")
    }
}

struct AdminReembolso: Identifiable, Equatable {
    let id: String
    let monto: Double
    let estado: String
    let motivo: String
    let notas: String?
    let solicitadoEn: String?
    let procesadoEn: String?
}

extension AdminReembolso: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        guard let id = c.texto("id") else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Reembolso sin id"))
        }
        self.id = id
        self.monto = c.numero("amount") ?? 0
        self.estado = c.texto("status") ?? ""
        self.motivo = c.texto("reason") ?? ""
        self.notas = c.texto("notes")
        self.solicitadoEn = c.texto("requestedAt")
        self.procesadoEn = c.texto("processedAt")
    }
}

/// Respuesta de `GET admin/orders/:id`.
struct AdminOrdenDetalle: Identifiable, Equatable {
    let id: String
    let folio: String
    let estado: String
    let canal: String?
    let comprador: String?
    let correo: String?
    let telefono: String?
    let metodoPago: String?
    let moneda: String
    let subtotal: Double?
    let cargos: Double?
    let descuento: Double?
    let impuestos: Double?
    let total: Double?
    let creada: String?
    let completada: String?
    let reembolsada: String?
    let eventoId: String?
    let evento: String?
    let pago: AdminPago?
    let partidas: [AdminPartida]
    let reembolsos: [AdminReembolso]
    /// Cancelada con el dinero ya devuelto; `nil` en todas las demás.
    var devolucion: Devolucion? = nil

    var boletos: [AdminBoleto] {
        var todos: [AdminBoleto] = []
        for partida in partidas { todos.append(contentsOf: partida.boletos) }
        return todos
    }

    var cantidadBoletos: Int {
        var suma = 0
        for partida in partidas { suma += partida.cantidad }
        return suma
    }

    /// Suma de los reembolsos que ya se hicieron.
    var reembolsado: Double {
        var suma: Double = 0
        for r in reembolsos where r.estado.uppercased() == "COMPLETED" { suma += r.monto }
        return suma
    }
}

extension AdminOrdenDetalle: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        guard let id = c.texto("id") else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Orden sin id"))
        }
        self.id = id
        self.folio = c.texto("publicId") ?? id
        self.estado = c.texto("status") ?? ""
        self.canal = c.texto("channel")
        self.comprador = c.texto("buyerName")
        self.correo = c.texto("buyerEmail")
        self.telefono = c.texto("buyerPhone")
        self.metodoPago = c.texto("paymentMethod")
        self.moneda = c.texto("currency") ?? "MXN"
        self.subtotal = c.numero("subtotal")
        self.cargos = c.numero("fees")
        self.descuento = c.numero("discountAmount")
        self.impuestos = c.numero("taxAmount")
        self.total = c.numero("totalAmount")
        self.creada = c.texto("createdAt")
        self.completada = c.texto("completedAt")
        self.reembolsada = c.texto("refundedAt")
        let evento = c.objeto("event", de: AdminEventoRef.self)
        self.eventoId = evento?.id
        self.evento = evento?.titulo
        self.pago = c.objeto("payment", de: AdminPago.self)
        self.partidas = c.lista("items", de: AdminPartida.self)
        self.reembolsos = c.lista("refunds", de: AdminReembolso.self)
        self.devolucion = c.objeto("devolucion", de: Devolucion.self)
    }
}
