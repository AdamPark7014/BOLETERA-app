import Foundation

// Varias fechas de un mismo evento. Gemelo de `FechasDeEvento.kt` de Android (`events/schedule/series/…`):
//  - POST   series/from-event {eventId}              junta un evento suelto con sus futuras fechas; devuelve `seriesId`
//  - GET    series/:id                               el evento con todas sus fechas
//  - POST   series/:id/dates {sourceEventId, dates}  fechas nuevas en borrador, copia de una que ya existe
//  - PATCH  series/:id/dates/:eventId                una sola fecha: hora, puertas, visible u oculta
//  - POST   series/:id/dates/:eventId/detach · DELETE series/:id/dates/:eventId (solo un borrador sin compras)
//  - POST   payments/events/:eventId/reschedule      con compras, mover la fecha es reprogramar: avisa por correo a cada comprador
// Las horas viajan como hora de pared del recinto («2027-02-27T20:30»), salvo reprogramar, que pide el instante.

/// El color del estado de una fecha; la pantalla lo pasa a su paleta.
enum TonoDeFecha: Equatable {
    case bien
    case aviso
    case mal
    case neutro
}

struct EstadoDeFecha: Equatable {
    let texto: String
    let tono: TonoDeFecha
}

struct FechaDeSerie: Equatable, Identifiable {
    /// El id del evento de esta fecha.
    let id: String
    let titulo: String
    /// DRAFT, SCHEDULED, LIVE, COMPLETED o CANCELLED.
    let estado: String
    let inicioIso: String
    let puertasIso: String
    let zonaHoraria: String
    let aforo: Int
    let vendidos: Int
    let ordenes: Int
    /// DRAFT, ANNOUNCED, PRESALE, ON_SALE, PAUSED, CLOSED, CANCELLED o PAST.
    let venta: String
    let seCompra: Bool
    let reprogramada: Bool
    let oculta: Bool
    let agotada: Bool
    let recintoNombre: String

    var inicioLocal: String { AdminEvFecha.deIsoUtc(inicioIso, zonaId: zonaHoraria) ?? "" }
    var puertasLocal: String { AdminEvFecha.deIsoUtc(puertasIso, zonaId: zonaHoraria) ?? "" }
    var cancelada: Bool { estado == "CANCELLED" }

    /// La misma vara del panel: con una orden, mover la fecha es reprogramar.
    var tieneCompras: Bool { ordenes > 0 || vendidos > 0 }

    /// Solo se borra un borrador que nadie compró; lo demás se cancela.
    var seQuita: Bool { estado == "DRAFT" && !tieneCompras }

    func yaPaso(_ ahora: Date) -> Bool {
        guard let inicio = AdminEvFecha.instante(inicioIso) else { return false }
        return inicio < ahora
    }

    func seEdita(_ ahora: Date) -> Bool { !cancelada && !yaPaso(ahora) }

    /// El estado en una palabra, con las mismas reglas que el panel (`series/_lib/dates.ts`).
    func estadoVisible(_ ahora: Date) -> EstadoDeFecha {
        if cancelada { return EstadoDeFecha(texto: "Cancelada", tono: .mal) }
        if yaPaso(ahora) { return EstadoDeFecha(texto: "Ya pasó", tono: .neutro) }
        if estado == "DRAFT" { return EstadoDeFecha(texto: "Borrador", tono: .neutro) }
        if oculta { return EstadoDeFecha(texto: "Oculta", tono: .aviso) }
        if agotada { return EstadoDeFecha(texto: "Agotada", tono: .mal) }
        let texto: String
        switch venta {
        case "ANNOUNCED": texto = "Anunciada"
        case "PRESALE": texto = "Preventa"
        case "ON_SALE": texto = "En venta"
        case "PAUSED": texto = "Pausada"
        case "CLOSED": texto = "Venta cerrada"
        default: texto = "Programada"
        }
        return EstadoDeFecha(texto: texto, tono: seCompra ? .bien : .neutro)
    }
}

struct SerieDeFechas: Equatable {
    let id: String
    let nombre: String
    let fechas: [FechaDeSerie]

    func porVenir(_ ahora: Date) -> [FechaDeSerie] { fechas.filter { (f: FechaDeSerie) -> Bool in !f.yaPaso(ahora) } }

    /// Lo más reciente primero.
    func anteriores(_ ahora: Date) -> [FechaDeSerie] {
        Array(fechas.filter { (f: FechaDeSerie) -> Bool in f.yaPaso(ahora) }.reversed())
    }

    /// Las que cuentan para el total: una cancelada ya devolvió sus boletos.
    private var vivas: [FechaDeSerie] { fechas.filter { (f: FechaDeSerie) -> Bool in !f.cancelada } }
    var vendidos: Int { vivas.reduce(0) { (n: Int, f: FechaDeSerie) -> Int in n + f.vendidos } }
    var aforo: Int { vivas.reduce(0) { (n: Int, f: FechaDeSerie) -> Int in n + f.aforo } }
    var cuantas: Int { vivas.count }

    /// La fecha de la que se copia al agregar: la última que no se canceló (la misma que usaría el servidor).
    var paraCopiar: FechaDeSerie? { vivas.last ?? fechas.last }

    static func desde(_ datos: Data) -> SerieDeFechas { de(AdminEvJSON.objeto(datos)) }

    /// La respuesta de agregar fechas: la serie viene dentro de `series`.
    static func deAgregadas(_ datos: Data) -> SerieDeFechas {
        let o: [String: Any]? = AdminEvJSON.objeto(datos)
        return de(AdminEvJSON.objeto(o, "series") ?? o)
    }

    private static func de(_ o: [String: Any]?) -> SerieDeFechas {
        let fechas: [FechaDeSerie] = AdminEvJSON.lista(o, "events").map { (e: [String: Any]) -> FechaDeSerie in fecha(e) }
        let enOrden: [FechaDeSerie] = fechas.sorted { (a: FechaDeSerie, b: FechaDeSerie) -> Bool in
            let ia: Date = AdminEvFecha.instante(a.inicioIso) ?? .distantFuture
            let ib: Date = AdminEvFecha.instante(b.inicioIso) ?? .distantFuture
            return ia < ib
        }
        return SerieDeFechas(id: AdminEvJSON.texto(o, "id"), nombre: AdminEvJSON.texto(o, "name"), fechas: enOrden)
    }

    private static func fecha(_ e: [String: Any]) -> FechaDeSerie {
        let conteo: [String: Any]? = AdminEvJSON.objeto(e, "counts")
        let venta: [String: Any]? = AdminEvJSON.objeto(e, "sale")
        let recinto: [String: Any]? = AdminEvJSON.objeto(e, "venue")
        let libres: [Int] = AdminEvJSON.lista(e, "zones").map { (z: [String: Any]) -> Int in AdminEvJSON.entero(z, "remaining") ?? 0 }
        let sinLugares: Bool = !libres.isEmpty && libres.allSatisfy { (n: Int) -> Bool in n <= 0 }
        let zona: String = AdminEvFecha.idDeLaZonaDelEvento(
            recinto: AdminEvJSON.texto(recinto, "timezone"), evento: AdminEvJSON.texto(e, "timezone"))
        return FechaDeSerie(
            id: AdminEvJSON.texto(e, "id"),
            titulo: AdminEvJSON.texto(e, "title"),
            estado: AdminEvJSON.texto(e, "status"),
            inicioIso: AdminEvJSON.texto(e, "startsAt"),
            puertasIso: AdminEvJSON.texto(e, "doorsAt"),
            zonaHoraria: zona,
            aforo: AdminEvJSON.entero(e, "totalCapacity") ?? 0,
            vendidos: AdminEvJSON.entero(conteo, "sold") ?? 0,
            ordenes: AdminEvJSON.entero(conteo, "orders") ?? 0,
            venta: AdminEvJSON.texto(venta, "state"),
            seCompra: AdminEvJSON.booleano(venta, "canPurchase", siFalta: false),
            reprogramada: !AdminEvJSON.texto(e, "rescheduledFrom").isEmpty,
            oculta: AdminEvJSON.booleano(e, "hidden", siFalta: false),
            agotada: AdminEvJSON.booleano(e, "hasSeatMap", siFalta: false) && sinLugares,
            recintoNombre: AdminEvJSON.texto(recinto, "name"))
    }
}

// MARK: Cambiar una fecha

struct FechaParaGuardar: Equatable {
    var inicio: String
    var puertas: String
    var oculta: Bool
    var motivo: String = ""

    init(inicio: String, puertas: String, oculta: Bool, motivo: String = "") {
        self.inicio = inicio
        self.puertas = puertas
        self.oculta = oculta
        self.motivo = motivo
    }

    init(_ f: FechaDeSerie) {
        self.init(inicio: f.inicioLocal, puertas: f.puertasLocal, oculta: f.oculta)
    }

    /// Al mover el inicio, las puertas se recorren lo mismo: quien edita ve la hora que va a quedar.
    func conInicio(_ nuevo: String) -> FechaParaGuardar {
        var g: FechaParaGuardar = self
        g.inicio = nuevo
        if let minutos = FechasDeEvento.minutosEntre(inicio, nuevo), !puertas.isEmpty {
            g.puertas = AdminEvFecha.sumarMinutos(puertas, minutos) ?? puertas
        }
        return g
    }
}

enum FechasDeEvento {
    static let letrasDelMotivo = 10

    /// Minutos de reloj entre dos horas locales; `nil` si alguna no es una fecha.
    static func minutosEntre(_ desde: String, _ hasta: String) -> Int? {
        guard AdminEvFecha.esValida(desde), AdminEvFecha.esValida(hasta),
              let a = AdminEvFecha.instante(desde + ":00Z"), let b = AdminEvFecha.instante(hasta + ":00Z") else { return nil }
        return Int((b.timeIntervalSince(a) / 60).rounded())
    }

    static func idDeSerie(_ datos: Data) -> String { AdminEvJSON.texto(AdminEvJSON.objeto(datos), "seriesId") }

    /// A cuántos compradores se avisó al reprogramar.
    static func avisados(_ datos: Data) -> Int { AdminEvJSON.entero(AdminEvJSON.objeto(datos), "ordersNotified") ?? 0 }

    /// Mover una fecha que ya tiene compras: avisa a los compradores y pide motivo.
    static func esReprogramar(_ f: FechaDeSerie, _ g: FechaParaGuardar) -> Bool { f.tieneCompras && g.inicio != f.inicioLocal }

    static func faltas(_ f: FechaDeSerie, _ g: FechaParaGuardar, ahora: Date) -> [String: String] {
        if !AdminEvFecha.esValida(g.inicio) { return ["inicio": "Indica el día y la hora."] }
        var faltas: [String: String] = [:]
        if g.inicio != f.inicioLocal && g.inicio <= AdminEvFecha.ahoraEn(ahora, zonaId: f.zonaHoraria) {
            faltas["inicio"] = "Esa fecha ya pasó."
        }
        if !g.puertas.isEmpty && g.puertas > g.inicio { faltas["puertas"] = "Las puertas abren antes de que empiece." }
        let motivo: String = g.motivo.trimmingCharacters(in: .whitespacesAndNewlines)
        if esReprogramar(f, g) && motivo.count < letrasDelMotivo {
            faltas["motivo"] = "Escribe el motivo: lo lee quien compró. Mínimo 10 letras."
        }
        return faltas
    }

    /// El PATCH de una fecha: solo lo que cambió. Al reprogramar, la hora no va aquí (se manda aparte, con su aviso) y el servidor
    /// recorre las puertas lo mismo que el inicio: por eso se mandan descontadas, para que al final queden en la hora elegida.
    static func cuerpo(_ f: FechaDeSerie, _ g: FechaParaGuardar) -> [String: Any] {
        var o: [String: Any] = [:]
        let reprogramar: Bool = esReprogramar(f, g)
        if !reprogramar && g.inicio != f.inicioLocal { o["startLocal"] = g.inicio }
        var puertas: String = g.puertas
        if reprogramar, !puertas.isEmpty, let minutos = minutosEntre(g.inicio, f.inicioLocal) {
            puertas = AdminEvFecha.sumarMinutos(puertas, minutos) ?? puertas
        }
        let recorridas: String = FechaParaGuardar(f).conInicio(g.inicio).puertas
        let seRecorrenSolas: Bool = !reprogramar && !g.puertas.isEmpty && g.puertas == recorridas
        if puertas != f.puertasLocal && !seRecorrenSolas {
            if puertas.isEmpty { o["doorsLocal"] = NSNull() } else { o["doorsLocal"] = puertas }
        }
        if g.oculta != f.oculta { o["hidden"] = g.oculta }
        return o
    }

    static func cuerpoDeReprogramar(_ f: FechaDeSerie, _ g: FechaParaGuardar) -> [String: Any] {
        [
            "newStartsAt": AdminEvFecha.aIsoUtc(g.inicio, zonaId: f.zonaHoraria) ?? "",
            "reason": g.motivo.trimmingCharacters(in: .whitespacesAndNewlines),
        ]
    }

    // MARK: Agregar fechas

    /// La primera fecha que se propone: una semana después de la que se copia; vacía si eso ya pasó.
    static func sugerida(desde inicio: String, zonaId: String, ahora: Date) -> String {
        let siguiente: String = AdminEvFecha.sumarDias(inicio, 7) ?? ""
        return siguiente > AdminEvFecha.ahoraEn(ahora, zonaId: zonaId) ? siguiente : ""
    }

    /// Qué le falta a cada renglón (por posición); vacío = se pueden agregar.
    static func faltasDeNuevas(_ fechas: [String], zonaId: String, ahora: Date) -> [Int: String] {
        let hoy: String = AdminEvFecha.ahoraEn(ahora, zonaId: zonaId)
        var faltas: [Int: String] = [:]
        for (i, f) in fechas.enumerated() {
            if !AdminEvFecha.esValida(f) {
                faltas[i] = "Indica el día y la hora."
            } else if f <= hoy {
                faltas[i] = "Esa fecha ya pasó."
            } else if let primera = fechas.firstIndex(of: f), primera < i {
                faltas[i] = "Esta fecha está repetida."
            }
        }
        return faltas
    }

    static func cuerpoDeNuevas(copiaDe: String?, _ fechas: [String], deTodosModos: Bool) -> [String: Any] {
        let filas: [[String: Any]] = fechas.map { (f: String) -> [String: Any] in ["startLocal": f] }
        var o: [String: Any] = ["dates": filas]
        if let copiaDe, !copiaDe.isEmpty { o["sourceEventId"] = copiaDe }
        if deTodosModos { o["force"] = true }
        return o
    }

    /// El servidor avisa que el recinto ya tiene algo a esa hora: se puede guardar de todos modos.
    static func esChoqueDeRecinto(_ mensaje: String?) -> Bool { mensaje?.lowercased().contains("ocupado") ?? false }

    /// «47 %»; con ventas y menos de 1 %, «<1 %».
    static func porcentaje(_ parte: Int, de total: Int) -> String {
        let pct: Int = total > 0 ? Formato.pct(Double(parte) * 100 / Double(total)) : 0
        return parte > 0 && pct == 0 ? "<1 %" : Formato.pctTexto(pct)
    }
}
