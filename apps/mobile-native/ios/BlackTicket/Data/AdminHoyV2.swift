import Foundation
import Observation

// «Hoy» v2 del admin: ventas por hora contra ayer, lo que hay por atender y las alertas.
//  - GET metrics/today   -> metrics.controller.ts: `{ at, timezone, currentHour, today, yesterday, vsYesterdayPct, pending }`.
//    El día de México empieza a las 06:00 UTC; `byHour` trae 24 casillas (0 = las 12 de la noche de México).
//  - GET metrics/alerts  -> `{ alerts: [{ id, domain, severity, title, explanation, suggestedAction, entityType, entityId,
//    entityLabel, metricValue, threshold, detectedAt }], countsBySeverity, generatedAt }`.
// Todo lo que se calcula (suma corrida, la cifra de diferencia, las filas de «Por atender») vive en `AdminHoyCalculo` para
// probarse sin pantalla. Las cifras de dinero son PESOS (no centavos).

// MARK: Lectura tolerante

/// Un número que el API a veces manda como texto («720.00»). Nunca falla: lo ilegible vale 0.
struct AdminNumeroFlexible: Decodable, Equatable {
    let valor: Double

    init(_ valor: Double) { self.valor = valor }

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let d = try? c.decode(Double.self) {
            self.valor = d
        } else if let s = try? c.decode(String.self), let d = Double(s.trimmingCharacters(in: .whitespaces)) {
            self.valor = d
        } else {
            self.valor = 0
        }
    }
}

// MARK: metrics/today

/// Lo vendido hora por hora: `{ amount: [24], tickets: [24] }`.
struct AdminPorHora: Equatable {
    let monto: [Double]
    let boletos: [Int]

    static let vacio = AdminPorHora(monto: [], boletos: [])
}

extension AdminPorHora: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        let montos: [AdminNumeroFlexible] = c.lista("amount", de: AdminNumeroFlexible.self)
        let boletos: [AdminNumeroFlexible] = c.lista("tickets", de: AdminNumeroFlexible.self)
        self.monto = montos.map { (n: AdminNumeroFlexible) -> Double in n.valor.isFinite ? n.valor : 0 }
        self.boletos = boletos.map { (n: AdminNumeroFlexible) -> Int in n.valor.isFinite ? Int(n.valor.rounded()) : 0 }
    }
}

/// Lo vendido hoy por un canal: `byChannel.{web,app,taquilla,other}` = `{ amount, tickets, orders }`.
struct AdminCanalHoy: Equatable, Identifiable {
    /// `web`, `app`, `taquilla` u `other`, como los manda el API.
    let clave: String
    let monto: Double
    let boletos: Int
    let ordenes: Int

    var id: String { clave }

    /// El nombre del canal en las órdenes (`admin/orders?channel=`): así la barra de Hoy lleva a su lista filtrada.
    var canalDeOrdenes: String {
        switch clave {
        case "web": return "WEB"
        case "app": return "MOBILE"
        case "taquilla": return "TAQUILLA"
        default: return "OTHER"
        }
    }
}

private struct AdminCanalHoyRef: Decodable {
    let monto: Double
    let boletos: Int
    let ordenes: Int

    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.monto = c.numero("amount") ?? 0
        self.boletos = c.entero("tickets") ?? 0
        self.ordenes = c.entero("orders") ?? 0
    }
}

/// `byChannel`: los cuatro grupos, siempre en el mismo orden.
private struct AdminCanalesHoyRef: Decodable {
    let filas: [AdminCanalHoy]

    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        var lista: [AdminCanalHoy] = []
        for clave in ["web", "app", "taquilla", "other"] {
            if let grupo = c.objeto(clave, de: AdminCanalHoyRef.self) {
                lista.append(AdminCanalHoy(clave: clave, monto: grupo.monto, boletos: grupo.boletos, ordenes: grupo.ordenes))
            }
        }
        self.filas = lista
    }
}

/// `today`: lo de HOY, a la hora de México.
struct AdminVentasHoy: Equatable {
    let monto: Double
    let boletos: Int
    let ordenes: Int
    let ticketPromedio: Double
    let porHora: AdminPorHora
    /// Ventas menos la comisión de la plataforma y menos los reembolsos de hoy (`net`). `nil` si el API todavía no lo manda.
    var neto: Double? = nil
    var comision: Double = 0
    var reembolsos: Double = 0
    /// Lo vendido por canal (`byChannel`). Vacío si el API todavía no lo manda.
    var porCanal: [AdminCanalHoy] = []
}

extension AdminVentasHoy: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.monto = c.numero("amount") ?? 0
        self.boletos = c.entero("tickets") ?? 0
        self.ordenes = c.entero("orders") ?? 0
        self.ticketPromedio = c.numero("avgOrder") ?? 0
        self.porHora = c.objeto("byHour", de: AdminPorHora.self) ?? AdminPorHora.vacio
        self.neto = c.numero("net")
        self.comision = c.numero("commission") ?? 0
        self.reembolsos = c.numero("refunds") ?? 0
        self.porCanal = c.objeto("byChannel", de: AdminCanalesHoyRef.self)?.filas ?? []
    }
}

/// `yesterday`: lo de ayer, hasta esta misma hora y el día completo.
struct AdminVentasAyer: Equatable {
    let montoHastaAhora: Double
    let boletosHastaAhora: Int
    let montoDiaCompleto: Double
    let porHora: AdminPorHora
}

extension AdminVentasAyer: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.montoHastaAhora = c.numero("amountSoFar") ?? 0
        self.boletosHastaAhora = c.entero("ticketsSoFar") ?? 0
        self.montoDiaCompleto = c.numero("amountFullDay") ?? 0
        self.porHora = c.objeto("byHour", de: AdminPorHora.self) ?? AdminPorHora.vacio
    }
}

/// `pending`: lo que alguien tiene que mirar.
struct AdminPendientes: Equatable {
    let reembolsos: Int
    let pagadasSinEmitir: Int
    let disputas: Int
    let pagosAtorados: Int
    let total: Int

    static let ninguno = AdminPendientes(reembolsos: 0, pagadasSinEmitir: 0, disputas: 0, pagosAtorados: 0, total: 0)
}

extension AdminPendientes: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        let reembolsos: Int = max(0, c.entero("refundRequests") ?? 0)
        let sinEmitir: Int = max(0, c.entero("paidNotIssued") ?? 0)
        let disputas: Int = max(0, c.entero("disputes") ?? 0)
        let atorados: Int = max(0, c.entero("stuckPayments") ?? 0)
        self.reembolsos = reembolsos
        self.pagadasSinEmitir = sinEmitir
        self.disputas = disputas
        self.pagosAtorados = atorados
        self.total = max(0, c.entero("total") ?? (reembolsos + sinEmitir + disputas + atorados))
    }
}

/// Respuesta de `GET metrics/today`.
struct AdminHoyDatos: Equatable {
    /// 0 a 23, hora de México.
    let horaActual: Int
    let zonaHoraria: String?
    let hoy: AdminVentasHoy
    let ayer: AdminVentasAyer
    /// Contra ayer a esta hora, en %; `nil` si ayer no vendió nada.
    let variacionPct: Double?
    let pendientes: AdminPendientes
    let generadoEn: String?
}

extension AdminHoyDatos: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        guard let hoy = c.objeto("today", de: AdminVentasHoy.self) else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Falta lo de hoy"))
        }
        let hora: Int = c.entero("currentHour") ?? 0
        self.horaActual = min(max(hora, 0), 23)
        self.zonaHoraria = c.texto("timezone")
        self.hoy = hoy
        self.ayer = c.objeto("yesterday", de: AdminVentasAyer.self)
            ?? AdminVentasAyer(montoHastaAhora: 0, boletosHastaAhora: 0, montoDiaCompleto: 0, porHora: AdminPorHora.vacio)
        self.variacionPct = c.numero("vsYesterdayPct")
        self.pendientes = c.objeto("pending", de: AdminPendientes.self) ?? AdminPendientes.ninguno
        self.generadoEn = c.texto("at")
    }
}

// MARK: metrics/alerts

/// Qué tan grave es una alerta. El orden es el de la lista: primero lo crítico.
enum AdminSeveridad: Int, Comparable, Equatable {
    case critica = 0
    case advertencia = 1
    case info = 2

    init(servidor: String?) {
        switch (servidor ?? "").lowercased() {
        case "critical": self = .critica
        case "warning": self = .advertencia
        default: self = .info
        }
    }

    static func < (a: AdminSeveridad, b: AdminSeveridad) -> Bool { a.rawValue < b.rawValue }

    var etiqueta: String {
        switch self {
        case .critica: return "Crítica"
        case .advertencia: return "Atención"
        case .info: return "Aviso"
        }
    }

    var tono: AdminTono {
        switch self {
        case .critica: return .peligro
        case .advertencia: return .aviso
        case .info: return .neutro
        }
    }
}

/// Una alerta de `metrics/alerts`.
/// La orden con un segundo cobro: su `id` y su folio.
struct AdminCobroRepetido: Equatable {
    let ordenId: String
    let folio: String
}

struct AdminAlerta: Identifiable, Equatable {
    let id: String
    /// `events` o `inventory`.
    let dominio: String
    let severidad: AdminSeveridad
    let titulo: String
    let explicacion: String
    let accionSugerida: String?
    let tipoEntidad: String?
    let entidadId: String?
    let etiquetaEntidad: String?
    let detectada: String?
}

extension AdminAlerta: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        guard let titulo = c.texto("title") else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Alerta sin título"))
        }
        let entidad: String? = c.texto("entityId")
        let idDeAlerta: String = c.texto("id") ?? ((entidad ?? "") + "|" + titulo)
        self.id = idDeAlerta
        let dominio: String = c.texto("domain") ?? "events"
        self.dominio = dominio
        self.severidad = AdminSeveridad(servidor: c.texto("severity"))
        // «Inventario bajo» con 0 restantes es «Agotado»: la API manda el mismo título con 0 y con 3 (`metrics.service.ts`).
        let agotada: Bool = AdminAlertaTextos.estaAgotada(dominio: dominio, titulo: titulo, restante: c.numero("metricValue"))
        let repetido: Bool = idDeAlerta.hasPrefix(AdminAlertaTextos.prefijoCobroRepetido)
        self.titulo = repetido
            ? AdminAlertaTextos.tituloCobroRepetido
            : (agotada ? AdminAlertaTextos.tituloDeAgotada(titulo) : titulo)
        let explicacion: String = c.texto("explanation") ?? ""
        self.explicacion = agotada ? AdminAlertaTextos.explicacionDeAgotada(explicacion) : explicacion
        self.accionSugerida = c.texto("suggestedAction")
        self.tipoEntidad = c.texto("entityType")
        self.entidadId = entidad
        self.etiquetaEntidad = c.texto("entityLabel")
        self.detectada = c.texto("detectedAt")
    }
}

/// Palabras de las alertas de inventario: lo que la API llama «bajo» cuando ya no queda nada se dice «Agotado».
enum AdminAlertaTextos {
    static let prefijoBajo = "Inventario bajo"
    /// El id con el que el servidor marca un segundo cobro de la misma orden (`cobro-duplicado:<orden>:<cobro>`).
    static let prefijoCobroRepetido = "cobro-duplicado:"
    static let tituloCobroRepetido = "Cobro repetido por devolver"

    /// Una zona sin boletos: alerta de inventario con 0 restantes. Sin la cifra (`nil`) no se asume nada.
    static func estaAgotada(dominio: String, titulo: String, restante: Double?) -> Bool {
        guard dominio == "inventory", titulo.hasPrefix(prefijoBajo), let restante else { return false }
        return restante <= 0
    }

    /// «Inventario bajo — General» → «Agotado — General».
    static func tituloDeAgotada(_ titulo: String) -> String {
        guard titulo.hasPrefix(prefijoBajo) else { return titulo }
        return "Agotado" + titulo.dropFirst(prefijoBajo.count)
    }

    /// «Quedan 0 de 40 en Función» → «Se agotó: 0 de 40 en Función».
    static func explicacionDeAgotada(_ texto: String) -> String {
        let inicio = "Quedan 0 de "
        guard texto.hasPrefix(inicio) else { return texto }
        return "Se agotó: 0 de " + texto.dropFirst(inicio.count)
    }
}

/// Respuesta de `GET metrics/alerts`, ya ordenada: lo crítico primero.
struct AdminAlertas: Equatable {
    let alertas: [AdminAlerta]

    var criticas: Int { alertas.filter { (a: AdminAlerta) -> Bool in a.severidad == .critica }.count }
    var advertencias: Int { alertas.filter { (a: AdminAlerta) -> Bool in a.severidad == .advertencia }.count }
}

extension AdminAlertas: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        let lista: [AdminAlerta] = c.lista("alerts", de: AdminAlerta.self)
        // Orden estable: por gravedad y, a igual gravedad, como llegaron.
        let numeradas: [(Int, AdminAlerta)] = Array(lista.enumerated()).map { (par: (offset: Int, element: AdminAlerta)) -> (Int, AdminAlerta) in
            (par.offset, par.element)
        }
        let ordenadas: [(Int, AdminAlerta)] = numeradas.sorted { (a: (Int, AdminAlerta), b: (Int, AdminAlerta)) -> Bool in
            if a.1.severidad != b.1.severidad { return a.1.severidad < b.1.severidad }
            return a.0 < b.0
        }
        self.alertas = ordenadas.map { (par: (Int, AdminAlerta)) -> AdminAlerta in par.1 }
    }
}

// MARK: Lo que se calcula

/// La cifra de diferencia contra ayer a esta hora.
struct AdminDeltaHoy: Equatable {
    enum Sentido: Equatable { case sube, baja, igual }
    let sentido: Sentido
    /// «+$450», «−12 %» o «Igual que ayer».
    let texto: String
    /// `true` cuando es una diferencia en pesos (pocas órdenes) y no un porcentaje.
    let absoluta: Bool
}

/// Una fila de «Por atender».
struct AdminPorAtenderFila: Identifiable, Equatable {
    enum Clave: String, Equatable {
        case reembolsos
        case sinEmitir
        case disputas
        case atorados
    }

    let clave: Clave
    let titulo: String
    let detalle: String
    let cantidad: Int
    let icono: String
    let tono: AdminTono
    /// La lista filtrada a la que lleva; `nil` = solo informa (no hay lista de eso en la app).
    let destino: AdminOrdenesConsulta?

    var id: String { clave.rawValue }
}

/// Un punto de la línea acumulada del día.
struct AdminPuntoAcumulado: Identifiable, Equatable {
    let hora: Int
    let valor: Double
    var id: Int { hora }
}

enum AdminHoyCalculo {

    /// Con menos de estas órdenes un porcentaje engaña (1 orden más = +100 %): se dice la diferencia en pesos.
    static let ordenesParaPorcentaje = 10

    /// Suma corrida por hora. `hasta` es la última hora que cuenta (incluida); sin él, las 24.
    static func acumulado(_ porHora: [Double], hasta: Int? = nil) -> [Double] {
        guard !porHora.isEmpty else { return [] }
        let tope: Int = porHora.count - 1
        let ultimo: Int = min(max(hasta ?? tope, 0), tope)
        var salida: [Double] = []
        var suma: Double = 0
        for indice in 0...ultimo {
            let valor: Double = porHora[indice]
            suma += valor.isFinite ? valor : 0
            salida.append(suma)
        }
        return salida
    }

    /// La línea de HOY: de las 12 de la noche a la hora actual.
    static func puntosHoy(_ datos: AdminHoyDatos) -> [AdminPuntoAcumulado] {
        let serie: [Double] = acumulado(datos.hoy.porHora.monto, hasta: datos.horaActual)
        return serie.enumerated().map { (par: (offset: Int, element: Double)) -> AdminPuntoAcumulado in
            AdminPuntoAcumulado(hora: par.offset, valor: par.element)
        }
    }

    /// La línea de AYER: el día completo (así se ve a dónde llegó).
    static func puntosAyer(_ datos: AdminHoyDatos) -> [AdminPuntoAcumulado] {
        let serie: [Double] = acumulado(datos.ayer.porHora.monto)
        return serie.enumerated().map { (par: (offset: Int, element: Double)) -> AdminPuntoAcumulado in
            AdminPuntoAcumulado(hora: par.offset, valor: par.element)
        }
    }

    /// El punto de una línea en una hora; `nil` si la línea no llega a esa hora.
    static func valor(en hora: Int, de puntos: [AdminPuntoAcumulado]) -> Double? {
        puntos.first { (p: AdminPuntoAcumulado) -> Bool in p.hora == hora }?.valor
    }

    /// Hora de una casilla, a la mexicana: «12 a. m.», «8 p. m.».
    static func horaTexto(_ hora: Int) -> String {
        let h: Int = min(max(hora, 0), 23)
        let doce: Int = h % 12 == 0 ? 12 : h % 12
        return "\(doce) " + (h < 12 ? "a. m." : "p. m.")
    }

    /// Dinero de un agregado: sin centavos («$12,400»). Los centavos van solo en el detalle de una orden.
    static func pesos(_ valor: Double) -> String {
        Formato.pesos(valor.isFinite ? valor.rounded() : 0, decimales: 0)
    }

    /// La cifra de diferencia contra ayer a esta hora. `nil` si ayer no vendió nada (no hay con qué comparar).
    static func delta(hoy: Double, ayerHastaAhora: Double, ordenesHoy: Int) -> AdminDeltaHoy? {
        guard hoy.isFinite, ayerHastaAhora.isFinite, ayerHastaAhora > 0 else { return nil }
        let diferencia: Double = hoy - ayerHastaAhora
        if abs(diferencia) < 0.5 {
            return AdminDeltaHoy(sentido: .igual, texto: "Igual que ayer", absoluta: false)
        }
        let sube: Bool = diferencia > 0
        let signo: String = sube ? "+" : "−"
        let sentido: AdminDeltaHoy.Sentido = sube ? .sube : .baja
        if ordenesHoy < ordenesParaPorcentaje {
            return AdminDeltaHoy(sentido: sentido, texto: signo + pesos(abs(diferencia)), absoluta: true)
        }
        let pct: Double = abs(diferencia) / ayerHastaAhora * 100
        return AdminDeltaHoy(sentido: sentido, texto: signo + AdminFormato.variacion(pct), absoluta: false)
    }

    /// Las filas de «Por atender»: solo las que tienen algo. Cada una abre su lista filtrada.
    static func porAtender(_ p: AdminPendientes) -> [AdminPorAtenderFila] {
        var filas: [AdminPorAtenderFila] = []
        if p.reembolsos > 0 {
            var consulta = AdminOrdenesConsulta()
            consulta.filtro = .porReembolsar
            filas.append(AdminPorAtenderFila(
                clave: .reembolsos, titulo: "Reembolsos por revisar",
                detalle: "Piden que se les devuelva el dinero", cantidad: p.reembolsos,
                icono: "ph_arrow_u_up_left", tono: .aviso, destino: consulta))
        }
        if p.pagadasSinEmitir > 0 {
            var consulta = AdminOrdenesConsulta()
            consulta.filtro = .pendientes
            filas.append(AdminPorAtenderFila(
                clave: .sinEmitir, titulo: "Pagadas sin boletos",
                detalle: "El pago entró y los boletos no salieron", cantidad: p.pagadasSinEmitir,
                icono: "ph_ticket", tono: .peligro, destino: consulta))
        }
        if p.pagosAtorados > 0 {
            var consulta = AdminOrdenesConsulta()
            consulta.filtro = .pendientes
            filas.append(AdminPorAtenderFila(
                clave: .atorados, titulo: "Pagos atorados",
                detalle: "Llevan rato sin confirmarse", cantidad: p.pagosAtorados,
                icono: "ph_hourglass", tono: .aviso, destino: consulta))
        }
        if p.disputas > 0 {
            // Los contracargos se atienden en el portal del banco: la app no tiene una lista de ellos.
            filas.append(AdminPorAtenderFila(
                clave: .disputas, titulo: "Contracargos abiertos",
                detalle: "Se responden en el portal de pagos", cantidad: p.disputas,
                icono: "ph_warning", tono: .peligro, destino: nil))
        }
        return filas
    }

    /// La lista a la que lleva una alerta: la de órdenes del evento, si habla de un evento.
    static func destino(de alerta: AdminAlerta) -> AdminOrdenesConsulta? {
        guard let tipo = alerta.tipoEntidad?.lowercased(), tipo == "event",
              let id = alerta.entidadId, !id.isEmpty
        else { return nil }
        var consulta = AdminOrdenesConsulta()
        consulta.evento = AdminEventoFiltro(id: id, titulo: alerta.etiquetaEntidad ?? "Evento")
        return consulta
    }

    /// La orden que abre una alerta de cobro repetido.
    static func cobroRepetido(de alerta: AdminAlerta) -> AdminCobroRepetido? {
        guard alerta.id.hasPrefix(AdminAlertaTextos.prefijoCobroRepetido),
              let id = alerta.entidadId, !id.isEmpty,
              let folio = alerta.etiquetaEntidad, !folio.isEmpty
        else { return nil }
        return AdminCobroRepetido(ordenId: id, folio: folio)
    }

    /// El nivel más alto entre las alertas (para teñir la campana). `nil` si no hay.
    static func peorSeveridad(_ alertas: [AdminAlerta]) -> AdminSeveridad? {
        alertas.map { (a: AdminAlerta) -> AdminSeveridad in a.severidad }.min()
    }
}

// MARK: Modelo

/// «Hoy» v2: se refresca cada 30 s mientras la pantalla se ve. Si falla un refresco, los datos viejos se quedan.
@MainActor
@Observable
final class AdminHoyV2Modelo {
    var hoy = AdminPantallaEstado<AdminHoyDatos>()
    var alertas = AdminPantallaEstado<AdminAlertas>()
    private(set) var actualizadoEn: Date?

    func mantener(api: ApiClient) async {
        while !Task.isCancelled {
            await cargar(api: api)
            if Task.isCancelled { break }
            try? await Task.sleep(nanoseconds: 30_000_000_000)
        }
    }

    func cargar(api: ApiClient) async {
        hoy.empezar()
        alertas.empezar()
        async let primero: Void = cargarHoy(api: api)
        async let segundo: Void = cargarAlertas(api: api)
        await primero
        await segundo
    }

    private func cargarHoy(api: ApiClient) async {
        do {
            let datos = try await api.get("metrics/today", como: AdminHoyDatos.self)
            hoy.exito(datos)
            actualizadoEn = Date()
        } catch {
            if esCancelacion(error) { return }
            hoy.fallo(error)
        }
    }

    private func cargarAlertas(api: ApiClient) async {
        do {
            let datos = try await api.get("metrics/alerts", como: AdminAlertas.self)
            alertas.exito(datos)
        } catch {
            if esCancelacion(error) { return }
            alertas.fallo(error)
        }
    }
}
