import Foundation
import Observation

// Operación del evento desde el teléfono (admin y promotor). Cada bloque habla con una ruta del API:
//  M1  GET/PATCH admin/events/:id/onsale-ops          -> fila de espera, pausa de admisión y cierre de venta.
//  M6  GET metrics/events/:id/analytics (goal)        -> la meta; PATCH metrics/events/:id/sales-goal la cambia.
//  M11 GET waitlist/event/:id/stats, POST .../notify  -> lista de espera y a quién se avisa.
//  —   GET admin/events/:id/sale-alerts, POST .../notify { send } -> «avísame cuando abra la venta» (correo apagado = solo vista previa).
//  M7  POST admin/orders/:id/cancel                   -> solo órdenes sin pagar.
// Lo que se calcula o se arma (cuerpos, textos, reglas de quién ve qué) está en enums sin pantalla para probarse.

// MARK: M1 · Venta en vivo

/// `waitingRoom` de `onsale-ops`.
struct AdminSalaEspera: Equatable {
    let activa: Bool
    let pausada: Bool
    let abreEn: String?
    let lote: Int
    let intervaloSegundos: Int
    let enFila: Int
    let admitidosEstimados: Int
}

extension AdminSalaEspera: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.activa = c.booleano("enabled") ?? false
        self.pausada = c.booleano("paused") ?? false
        self.abreEn = c.texto("opensAt")
        self.lote = max(0, c.entero("batchSize") ?? 0)
        self.intervaloSegundos = max(0, c.entero("batchIntervalSeconds") ?? 0)
        self.enFila = max(0, c.entero("queueSize") ?? 0)
        self.admitidosEstimados = max(0, c.entero("admittedEstimate") ?? 0)
    }
}

/// `last30Min` de `onsale-ops`.
struct AdminUltimosMinutos: Equatable {
    let ordenes: Int
    let boletos: Int
    let ingresos: Double
    let pagadas: Int
    let falladas: Int
    /// 0 a 1. El API manda 1 cuando no hubo ni un pago decidido: por eso `tasaTexto` revisa antes.
    let tasaExito: Double

    /// «92 %»; «—» si todavía no hubo pagos que decidir (no se presume 100 %).
    var tasaTexto: String {
        if pagadas + falladas == 0 { return "—" }
        let pct: Double = min(max(tasaExito, 0), 1) * 100
        return Formato.pctTexto(Formato.pct(pct))
    }
}

extension AdminUltimosMinutos: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.ordenes = c.entero("orders") ?? 0
        self.boletos = c.entero("tickets") ?? 0
        self.ingresos = c.numero("revenue") ?? 0
        self.pagadas = c.entero("paidOrders") ?? 0
        self.falladas = c.entero("failedOrders") ?? 0
        self.tasaExito = c.numero("paymentSuccessRate") ?? 1
    }
}

/// Un minuto de errores: `{ minute, count4xx, count5xx }`.
struct AdminErrorMinuto: Equatable {
    let cliente: Int
    let servidor: Int
}

extension AdminErrorMinuto: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.cliente = c.entero("count4xx") ?? 0
        self.servidor = c.entero("count5xx") ?? 0
    }
}

/// Respuesta de `GET admin/events/:id/onsale-ops` (y de su `PATCH`).
struct AdminVentaEnVivo: Equatable {
    let eventoId: String
    let ventaCerrada: Bool
    let sala: AdminSalaEspera
    let apartados: Int
    let ultimos: AdminUltimosMinutos
    let errores: [AdminErrorMinuto]

    /// Errores del servidor (5xx) en lo que va del tablero: lo que de verdad indica que algo se rompió.
    var erroresDelServidor: Int {
        errores.reduce(0) { (suma: Int, e: AdminErrorMinuto) -> Int in suma + e.servidor }
    }
}

extension AdminVentaEnVivo: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.eventoId = c.texto("eventId") ?? ""
        self.ventaCerrada = c.booleano("saleClosed") ?? false
        self.sala = c.objeto("waitingRoom", de: AdminSalaEspera.self)
            ?? AdminSalaEspera(activa: false, pausada: false, abreEn: nil, lote: 0, intervaloSegundos: 0, enFila: 0, admitidosEstimados: 0)
        self.apartados = max(0, c.entero("activeHolds") ?? 0)
        self.ultimos = c.objeto("last30Min", de: AdminUltimosMinutos.self)
            ?? AdminUltimosMinutos(ordenes: 0, boletos: 0, ingresos: 0, pagadas: 0, falladas: 0, tasaExito: 1)
        self.errores = c.lista("errorsPerMinute", de: AdminErrorMinuto.self)
    }
}

enum AdminVentaEnVivoCalculo {
    static func ruta(_ eventoId: String) -> String { "admin/events/\(PromotorRutas.segmento(eventoId))/onsale-ops" }

    /// El cuerpo del `PATCH`: solo lo que cambia. Pausar la admisión y cerrar la venta son dos controles distintos.
    static func cuerpo(pausarAdmision: Bool?, cerrarVenta: Bool?) -> [String: Any] {
        var cuerpo: [String: Any] = [:]
        if let pausarAdmision { cuerpo["pauseAdmission"] = pausarAdmision }
        if let cerrarVenta { cuerpo["closeSale"] = cerrarVenta }
        return cuerpo
    }

    /// Frase corta del estado de la venta, en palabras de la operación.
    static func estado(_ v: AdminVentaEnVivo) -> String {
        if v.ventaCerrada { return "Venta cerrada" }
        if v.sala.activa && v.sala.pausada { return "Fila en pausa" }
        if v.sala.activa { return "Fila abierta" }
        return "Venta abierta"
    }

    /// «1 persona en la fila» / «12 personas en la fila».
    static func filaTexto(_ enFila: Int) -> String {
        enFila == 1 ? "1 persona en la fila" : "\(Formato.entero(enFila)) personas en la fila"
    }

    /// Quién ve el tablero y los controles. El API lista también `PROMOTER`, pero un promotor solo entra a `promoter/*`
    /// (`@PromoterPortal`): `admin/events/:id/onsale-ops` le da 403. Por eso aquí no cuenta.
    static func puedeOperar(rol: String?) -> Bool {
        let r: String = (rol ?? "").uppercased()
        return r == "ADMIN" || r == "SUPER_ADMIN"
    }
}

@MainActor
@Observable
final class AdminVentaEnVivoModelo {
    var pantalla = AdminPantallaEstado<AdminVentaEnVivo>()
    private(set) var enCurso = false
    var mensaje: MensajeHoja?

    func cargar(api: ApiClient, eventoId: String) async {
        pantalla.empezar()
        do {
            let datos = try await api.get(AdminVentaEnVivoCalculo.ruta(eventoId), como: AdminVentaEnVivo.self)
            pantalla.exito(datos)
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
        }
    }

    /// Pausa o reanuda la admisión, o cierra o reabre la venta. El servidor responde con el tablero ya cambiado.
    func cambiar(api: ApiClient, eventoId: String, pausarAdmision: Bool? = nil, cerrarVenta: Bool? = nil) async {
        guard !enCurso else { return }
        enCurso = true
        defer { enCurso = false }
        do {
            let cuerpo: [String: Any] = AdminVentaEnVivoCalculo.cuerpo(pausarAdmision: pausarAdmision, cerrarVenta: cerrarVenta)
            let datos = try await api.patch(AdminVentaEnVivoCalculo.ruta(eventoId), json: cuerpo)
            let nuevo = try api.decodificar(AdminVentaEnVivo.self, de: datos)
            pantalla.exito(nuevo)
            Haptica.exito()
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            mensaje = MensajeHoja.error(AdminErrores.mensaje(error), titulo: "No se pudo cambiar")
        }
    }
}

// MARK: M6 · Meta de ventas

/// La meta de un evento: boletos, ingresos o las dos. `nil` = sin meta.
struct AdminMetaVentas: Equatable {
    let boletos: Int?
    let ingresos: Double?

    static let ninguna = AdminMetaVentas(boletos: nil, ingresos: nil)
    var definida: Bool { boletos != nil || ingresos != nil }
}

/// Lo que se escribió en un campo numérico.
enum AdminCampoNumero: Equatable {
    case vacio
    case valor(Double)
    case invalido
}

enum AdminMetaCalculo {
    static func rutaLectura(_ eventoId: String) -> String { "metrics/events/\(PromotorRutas.segmento(eventoId))/analytics" }
    static func rutaGuardar(_ eventoId: String) -> String { "metrics/events/\(PromotorRutas.segmento(eventoId))/sales-goal" }

    /// Lee lo escrito: acepta «1,500» y «$1500»; vacío es «sin meta»; negativo o con letras es inválido.
    static func leer(_ texto: String) -> AdminCampoNumero {
        let limpio: String = texto
            .replacingOccurrences(of: ",", with: "")
            .replacingOccurrences(of: "$", with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty { return .vacio }
        guard let n = Double(limpio), n.isFinite, n >= 0 else { return .invalido }
        return .valor(n)
    }

    /// El cuerpo del `PATCH`: un campo vacío manda `null` (quita esa meta) y uno con valor la fija.
    static func cuerpo(boletos: AdminCampoNumero, ingresos: AdminCampoNumero) -> [String: Any] {
        var cuerpo: [String: Any] = [:]
        switch boletos {
        case .valor(let n): cuerpo["tickets"] = Int(n.rounded(.down))
        default: cuerpo["tickets"] = NSNull()
        }
        switch ingresos {
        case .valor(let n): cuerpo["revenue"] = n
        default: cuerpo["revenue"] = NSNull()
        }
        return cuerpo
    }

    /// Los textos de los campos para una meta ya guardada.
    static func texto(boletos meta: AdminMetaVentas) -> String {
        guard let b = meta.boletos else { return "" }
        return String(b)
    }

    static func texto(ingresos meta: AdminMetaVentas) -> String {
        guard let i = meta.ingresos else { return "" }
        return i.rounded() == i ? String(Int(i)) : String(i)
    }

    /// Quién puede cambiar la meta: administración y mercadotecnia. El promotor queda fuera: `metrics/*` no es de su portal.
    static func puedeCambiar(rol: String?) -> Bool {
        let r: String = (rol ?? "").uppercased()
        return r == "ADMIN" || r == "SUPER_ADMIN" || r == "MARKETING"
    }
}

private struct AdminMetaLectura: Decodable {
    let meta: AdminMetaVentas

    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        let meta: AdminMetaVentas
        if let g = try? c.nestedContainer(keyedBy: ClaveDinamica.self, forKey: ClaveDinamica("goal")) {
            meta = AdminMetaVentas(boletos: g.entero("ticketsTarget"), ingresos: g.numero("revenueTarget"))
        } else {
            meta = AdminMetaVentas.ninguna
        }
        self.meta = meta
    }
}

@MainActor
@Observable
final class AdminMetaModelo {
    var pantalla = AdminPantallaEstado<AdminMetaVentas>()
    private(set) var guardando = false
    private(set) var guardada = 0
    var mensaje: MensajeHoja?

    func cargar(api: ApiClient, eventoId: String) async {
        pantalla.empezar()
        do {
            let datos = try await api.get(AdminMetaCalculo.rutaLectura(eventoId), como: AdminMetaLectura.self)
            pantalla.exito(datos.meta)
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
        }
    }

    func guardar(api: ApiClient, eventoId: String, boletos: AdminCampoNumero, ingresos: AdminCampoNumero) async {
        guard !guardando else { return }
        guardando = true
        defer { guardando = false }
        do {
            let cuerpo: [String: Any] = AdminMetaCalculo.cuerpo(boletos: boletos, ingresos: ingresos)
            _ = try await api.patch(AdminMetaCalculo.rutaGuardar(eventoId), json: cuerpo)
            var nuevoBoletos: Int? = nil
            var nuevoIngresos: Double? = nil
            if case .valor(let n) = boletos { nuevoBoletos = Int(n.rounded(.down)) }
            if case .valor(let n) = ingresos { nuevoIngresos = n }
            pantalla.exito(AdminMetaVentas(boletos: nuevoBoletos, ingresos: nuevoIngresos))
            guardada += 1
            Haptica.exito()
            mensaje = MensajeHoja.exito("Meta guardada")
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            mensaje = MensajeHoja.error(AdminErrores.mensaje(error), titulo: "No se pudo guardar la meta")
        }
    }
}

// MARK: M11 · Lista de espera

/// `GET waitlist/event/:id/stats`: `{ total, byStatus: [{ status, _count }] }`.
struct AdminListaEspera: Equatable {
    let total: Int
    let pendientes: Int
    let avisados: Int
    let convertidos: Int
    let vencidos: Int
    let cancelados: Int
}

private struct AdminConteoEstado: Decodable {
    let estado: String
    let cantidad: Int

    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.estado = (c.texto("status") ?? "").uppercased()
        if let n = c.entero("_count") {
            self.cantidad = n
        } else if let anidado = try? c.nestedContainer(keyedBy: ClaveDinamica.self, forKey: ClaveDinamica("_count")) {
            self.cantidad = anidado.entero("_all") ?? anidado.entero("id") ?? 0
        } else {
            self.cantidad = 0
        }
    }
}

extension AdminListaEspera: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        let filas: [AdminConteoEstado] = c.lista("byStatus", de: AdminConteoEstado.self)
        func de(_ estado: String) -> Int {
            filas.filter { (f: AdminConteoEstado) -> Bool in f.estado == estado }
                .reduce(0) { (suma: Int, f: AdminConteoEstado) -> Int in suma + f.cantidad }
        }
        let pendientes: Int = de("PENDING")
        let avisados: Int = de("NOTIFIED")
        let convertidos: Int = de("CONVERTED")
        let vencidos: Int = de("EXPIRED")
        let cancelados: Int = de("CANCELLED")
        self.pendientes = pendientes
        self.avisados = avisados
        self.convertidos = convertidos
        self.vencidos = vencidos
        self.cancelados = cancelados
        self.total = c.entero("total") ?? (pendientes + avisados + convertidos + vencidos + cancelados)
    }
}

/// Respuesta de `POST waitlist/event/:id/notify`: `{ notified, total }`.
struct AdminAvisoListaEspera: Equatable {
    let avisados: Int
    let total: Int
}

extension AdminAvisoListaEspera: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.avisados = c.entero("notified") ?? 0
        self.total = c.entero("total") ?? 0
    }
}

enum AdminListaEsperaCalculo {
    /// Hasta cuántos se avisan de una vez desde el teléfono.
    static let maximoPorAviso = 50

    static func rutaStats(_ eventoId: String) -> String { "waitlist/event/\(PromotorRutas.segmento(eventoId))/stats" }
    static func rutaAvisar(_ eventoId: String) -> String { "waitlist/event/\(PromotorRutas.segmento(eventoId))/notify" }

    /// A cuántos se ofrece de entrada: lo que hay, sin pasar del tope ni de 10 (un lote prudente).
    static func cuantosDeEntrada(pendientes: Int) -> Int {
        max(0, min(pendientes, min(10, maximoPorAviso)))
    }

    static func tope(pendientes: Int) -> Int {
        max(0, min(pendientes, maximoPorAviso))
    }

    /// Lo que dice la hoja de confirmación.
    static func mensajeDeConfirmacion(cantidad: Int) -> String {
        let personas: String = cantidad == 1 ? "a la siguiente persona" : "a las siguientes \(cantidad) personas"
        return "Les mandamos la oferta para comprar su boleto \(personas) de la lista, en orden de llegada. Esto no se puede deshacer."
    }

    static func resultado(_ aviso: AdminAvisoListaEspera) -> String {
        if aviso.avisados == 0 { return "No había a quién avisar." }
        return aviso.avisados == 1 ? "Avisamos a 1 persona." : "Avisamos a \(aviso.avisados) personas."
    }

    /// Quién puede avisar: administración. El promotor no entra a `waitlist/*` (solo a `promoter/*`).
    static func puedeAvisar(rol: String?) -> Bool {
        let r: String = (rol ?? "").uppercased()
        return r == "ADMIN" || r == "SUPER_ADMIN"
    }
}

@MainActor
@Observable
final class AdminListaEsperaModelo {
    var pantalla = AdminPantallaEstado<AdminListaEspera>()
    private(set) var avisando = false
    var mensaje: MensajeHoja?

    func cargar(api: ApiClient, eventoId: String) async {
        pantalla.empezar()
        do {
            let datos = try await api.get(AdminListaEsperaCalculo.rutaStats(eventoId), como: AdminListaEspera.self)
            pantalla.exito(datos)
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
        }
    }

    func avisar(api: ApiClient, eventoId: String, cantidad: Int) async {
        guard !avisando, cantidad > 0 else { return }
        avisando = true
        defer { avisando = false }
        do {
            let datos = try await api.post(
                AdminListaEsperaCalculo.rutaAvisar(eventoId), consulta: ["limit": String(cantidad)])
            let aviso = try api.decodificar(AdminAvisoListaEspera.self, de: datos)
            Haptica.exito()
            mensaje = MensajeHoja.exito(AdminListaEsperaCalculo.resultado(aviso))
            await cargar(api: api, eventoId: eventoId)
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            mensaje = MensajeHoja.error(AdminErrores.mensaje(error), titulo: "No se pudo avisar")
        }
    }
}

// MARK: «Avísame cuando abra la venta»

/// `GET admin/events/:id/sale-alerts`: cuántos esperan y si el correo está encendido.
struct AdminAvisameDatos: Equatable {
    let esperan: Int
    let envioActivo: Bool
}

extension AdminAvisameDatos: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.esperan = max(0, c.entero("waiting") ?? 0)
        self.envioActivo = c.booleano("sendingEnabled") ?? false
    }
}

/// Respuesta de `POST admin/events/:id/sale-alerts/notify`: la vista previa o el envío.
struct AdminAvisameResultado: Equatable {
    enum Razon: Equatable {
        /// La venta todavía no abre: no se avisa.
        case ventaCerrada
        /// Solo se pidió ver a cuántos llegaría.
        case vistaPrevia
        /// Se pidió enviar pero el correo está apagado: nada salió.
        case envioApagado
        case enviado
        case otra(String)
    }

    let razon: Razon
    let titulo: String?
    let esperan: Int
    let alcanzables: Int
    let entregados: Int
}

extension AdminAvisameResultado: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        let enviado: Bool = c.booleano("sent") ?? false
        let razon: Razon
        switch (c.texto("reason") ?? "").uppercased() {
        case "SALE_NOT_OPEN": razon = .ventaCerrada
        case "PREVIEW": razon = .vistaPrevia
        case "SENDING_DISABLED": razon = .envioApagado
        case "": razon = enviado ? .enviado : .vistaPrevia
        case let otra: razon = .otra(otra)
        }
        self.razon = razon
        self.titulo = c.texto("eventTitle")
        self.esperan = max(0, c.entero("waiting") ?? 0)
        self.alcanzables = max(0, c.entero("reachable") ?? 0)
        self.entregados = max(0, c.entero("delivered") ?? 0)
    }
}

enum AdminAvisameCalculo {
    static func rutaDatos(_ eventoId: String) -> String { "admin/events/\(PromotorRutas.segmento(eventoId))/sale-alerts" }
    static func rutaAvisar(_ eventoId: String) -> String { "admin/events/\(PromotorRutas.segmento(eventoId))/sale-alerts/notify" }

    /// «Nadie espera todavía», «1 persona espera…», «12 esperan…».
    static func esperanTexto(_ esperan: Int) -> String {
        switch esperan {
        case 0: return "Nadie ha pedido aviso todavía"
        case 1: return "1 persona espera que abra la venta"
        default: return "\(Formato.entero(esperan)) esperan que abra la venta"
        }
    }

    /// Lo que se le dice a la persona de una vista previa o de un envío.
    static func resumen(_ r: AdminAvisameResultado) -> String {
        switch r.razon {
        case .ventaCerrada:
            return "La venta todavía no abre. Cuando abra podrás avisarles desde aquí."
        case .envioApagado:
            return "El envío de correos está apagado, así que no salió nada. Hoy llegaría a \(alcanzables(r))."
        case .vistaPrevia:
            return "El aviso llegaría a \(alcanzables(r)). No se envió nada."
        case .enviado:
            return r.entregados == 1 ? "Avisamos a 1 persona." : "Avisamos a \(r.entregados) personas."
        case .otra:
            return "No se pudo avisar ahora. Inténtalo más tarde."
        }
    }

    private static func alcanzables(_ r: AdminAvisameResultado) -> String {
        let de: String = r.esperan == 1 ? "1 que espera" : "\(r.esperan) que esperan"
        let con: String = r.alcanzables == 1 ? "1 persona con correo válido" : "\(r.alcanzables) personas con correo válido"
        return "\(con), de \(de)"
    }

    /// Se puede mandar el aviso de verdad: el correo está encendido y hay a quién.
    static func puedeEnviar(_ d: AdminAvisameDatos) -> Bool { d.envioActivo && d.esperan > 0 }
}

@MainActor
@Observable
final class AdminAvisameModelo {
    var pantalla = AdminPantallaEstado<AdminAvisameDatos>()
    private(set) var ocupado = false
    var resultado: AdminAvisameResultado?
    var mensaje: MensajeHoja?

    func cargar(api: ApiClient, eventoId: String) async {
        pantalla.empezar()
        do {
            let datos = try await api.get(AdminAvisameCalculo.rutaDatos(eventoId), como: AdminAvisameDatos.self)
            pantalla.exito(datos)
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
        }
    }

    /// `enviar: false` solo cuenta a quién llegaría (no manda nada, aunque el correo esté encendido).
    func avisar(api: ApiClient, eventoId: String, enviar: Bool) async {
        guard !ocupado else { return }
        ocupado = true
        defer { ocupado = false }
        do {
            let datos = try await api.post(AdminAvisameCalculo.rutaAvisar(eventoId), json: ["send": enviar])
            let nuevo = try api.decodificar(AdminAvisameResultado.self, de: datos)
            resultado = nuevo
            if enviar { Haptica.exito() }
            await cargar(api: api, eventoId: eventoId)
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            mensaje = MensajeHoja.error(AdminErrores.mensaje(error), titulo: "No se pudo avisar")
        }
    }
}

// MARK: M7 · Cancelar una orden

enum AdminCancelacionCalculo {
    static func ruta(_ ordenId: String) -> String { "admin/orders/\(PromotorRutas.segmento(ordenId))/cancel" }

    static func cuerpo(motivo: String) -> [String: Any] {
        let limpio: String = motivo.trimmingCharacters(in: .whitespacesAndNewlines)
        return ["reason": limpio.isEmpty ? "Cancelada desde la app" : limpio]
    }

    /// Solo una orden SIN COBRAR se cancela: pendiente o con el cobro fallido. Una pagada se reembolsa (el API responde 400).
    /// El promotor no cancela: `admin/orders/*` no es de su portal.
    static func puedeCancelar(rol: String?, estado: String?) -> Bool {
        let r: String = (rol ?? "").uppercased()
        let roles: Set<String> = ["ADMIN", "SUPER_ADMIN", "TAQUILLA_SUPERVISOR"]
        guard roles.contains(r) else { return false }
        let e: String = (estado ?? "").uppercased()
        return e == "PENDING" || e == "FAILED"
    }

    /// Lo que dice el API al cancelar: `{ id, publicId, status, holdsReleased }`. `holdsReleased` = apartados que volvieron a
    /// la venta.
    struct Resultado: Equatable {
        let liberados: Int
    }

    /// «Se liberaron 2 apartados…»: lo que la persona necesita saber de lo que pasó con los lugares.
    static func mensajeDeExito(liberados: Int) -> String {
        switch liberados {
        case ..<1: return "La orden quedó cancelada. No tenía lugares apartados que liberar."
        case 1: return "Se liberó 1 apartado: esos lugares vuelven a la venta."
        default: return "Se liberaron \(liberados) apartados: esos lugares vuelven a la venta."
        }
    }

    /// Un 400 al cancelar casi siempre es «ya se cobró» (se reembolsa, no se cancela) o «cambió de estado»: en los dos casos la
    /// orden se vuelve a leer y la pantalla ofrece lo que sí se puede hacer.
    static func esOrdenYaCobrada(_ error: Error) -> Bool {
        guard let api = error as? ApiError, api.codigo == 400 else { return false }
        let servidor: String = (api.mensajeServidor ?? "").lowercased()
        return servidor.contains("refund") || servidor.contains("reembols")
    }

    static func mensajeDeError(_ error: Error) -> String {
        if esOrdenYaCobrada(error) {
            return "Esa orden ya se cobró, así que no se cancela: se reembolsa. La actualizamos para que puedas pedir el reembolso."
        }
        if let api = error as? ApiError, api.codigo == 400 {
            return "La orden cambió de estado. La actualizamos: revisa cómo quedó."
        }
        return AdminErrores.mensaje(error)
    }

    static func mensajeDeConfirmacion(folio: String) -> String {
        "La orden \(folio) queda cancelada y no se cobra nada. Si la persona ya pagó, no la canceles: pide el reembolso."
    }
}

extension AdminCancelacionCalculo.Resultado: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.liberados = c.entero("holdsReleased") ?? 0
    }
}

// MARK: Correos de relleno

/// Las ventas de taquilla y las órdenes sin correo llevan uno inventado (`…@pos.boletera.local`). No es de una persona:
/// no se le escribe ni se le reenvía nada, y no se enseña como si lo fuera.
enum AdminCorreoRelleno {
    static func esRelleno(_ correo: String?) -> Bool {
        let limpio: String = (correo ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if limpio.isEmpty { return true }
        if limpio.hasSuffix(".local") { return true }
        return limpio.range(of: "^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$", options: .regularExpression) == nil
    }

    /// El correo si es de verdad; `nil` si es de relleno.
    static func real(_ correo: String?) -> String? {
        esRelleno(correo) ? nil : correo?.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

extension AdminOrdenFila {
    /// El correo de la orden es inventado (taquilla o sin correo).
    var correoEsRelleno: Bool { AdminCorreoRelleno.esRelleno(correo) }

    /// Nombre de la persona, o su correo SI es real, o «Venta en taquilla»/«Sin nombre» y no un correo inventado.
    var tituloLegible: String {
        if let c = comprador, !c.isEmpty { return c }
        if let real = AdminCorreoRelleno.real(correo) { return real }
        return canal.uppercased() == "TAQUILLA" ? "Venta en taquilla" : "Sin nombre"
    }
}

extension AdminOrdenDetalle {
    var correoEsRelleno: Bool { AdminCorreoRelleno.esRelleno(correo) }
}

// MARK: M8 · Exportar

/// Los archivos que se pueden sacar de un evento: CSV en la carpeta temporal, para compartir con `ShareLink`.
enum AdminExportacion: String, CaseIterable, Identifiable, Equatable {
    case ventas
    case analitica
    case estadoDeCuenta

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .ventas: return "Ventas"
        case .analitica: return "Analítica"
        case .estadoDeCuenta: return "Estado de cuenta"
        }
    }

    var detalle: String {
        switch self {
        case .ventas: return "Una fila por orden: fecha, zona, boletos e importe"
        case .analitica: return "Ventas por hora y día, canales y avance de la meta"
        case .estadoDeCuenta: return "Cobrado, descuentos, reserva y lo que queda neto"
        }
    }

    var icono: String {
        switch self {
        case .ventas: return "ph_receipt"
        case .analitica: return "ph_chart_bar"
        case .estadoDeCuenta: return "ph_bank"
        }
    }

    func ruta(eventoId: String) -> String {
        switch self {
        case .ventas: return PromotorRutas.ventasCsv(eventoId)
        case .analitica: return "metrics/events/\(PromotorRutas.segmento(eventoId))/analytics.csv"
        case .estadoDeCuenta: return PromotorEstadoCuentaCalculo.rutaCsv(eventoId)
        }
    }

    /// «analitica-<slug>-<yyyy-MM-dd>.csv»; el slug sale del título si no hay.
    func nombreDeArchivo(slug: String?, titulo: String?, ahora: Date = Date()) -> String {
        let origen: String? = (slug ?? "").isEmpty ? titulo : slug
        let base: String
        switch self {
        case .ventas: base = "ventas"
        case .analitica: base = "analitica"
        case .estadoDeCuenta: base = "estado-de-cuenta"
        }
        return "\(base)-\(PromotorArchivos.limpiarSlug(origen))-\(PromotorArchivos.diaMexico(ahora)).csv"
    }
}

enum AdminExportador {
    /// Baja el CSV y lo deja en la carpeta temporal; devuelve la dirección del archivo.
    static func preparar(
        api: ApiClient,
        tipo: AdminExportacion,
        eventoId: String,
        slug: String?,
        titulo: String?,
        ahora: Date = Date()
    ) async throws -> URL {
        let datos = try await api.get(tipo.ruta(eventoId: eventoId))
        let nombre: String = tipo.nombreDeArchivo(slug: slug, titulo: titulo, ahora: ahora)
        return try PromotorArchivos.escribirTemporal(datos, nombre: nombre)
    }
}
