import Foundation

// Puerta SIN SEÑAL (gemela de `data/PuertaSinRed.kt` de Android): la lista de boletos de la función se descarga al
// teléfono mientras hay red y, si la señal cae, la puerta sigue validando ahí mismo. Lo escaneado sin red se guarda
// en una cola que se manda al servidor en cuanto vuelve la señal.
//
// QUÉ GARANTIZA LA VALIDACIÓN LOCAL (lo mismo que la taquilla web, `apps/taquilla/lib/manifest.ts`):
//  - Pertenencia: el boleto estaba en la lista de la función al descargarla.
//  - Boleto regalado o vendido ANTES de la descarga: la lista trae sus claves que ya no abren (`rk`) y el QR del dueño
//    anterior se rechaza. Si cambió de dueño después de bajarla, el teléfono no lo sabe hasta volver a bajarla.
//  - Estado al descargar (S sin usar, U ya usado) y duplicados en ESTE teléfono (entró, salió, volvió a entrar).
//
// QUÉ NO GARANTIZA (y la pantalla lo dice, no lo esconde):
//  - La firma rotativa del QR, salvo el día del evento. El API entrega la clave por boleto (campo `k` de cada
//    entrada, `?keys=1`) SOLO a la puerta de la organización dueña, el día de la función y mientras no esté
//    cancelada (decisión de Adam, 13-12-2026). Con la clave, `ValidadorLocal` comprueba la firma del QR con
//    `RotatingTicketCode.sign` (ventana actual y anterior). Sin ella, solo la lista.
//    LA CLAVE ES LA CREDENCIAL DE ENTRADA DE ESE BOLETO: vive solo en `Application Support/puerta-sinred` (fuera de
//    las copias de seguridad y con protección de archivo), nunca se escribe en un registro ni en un texto de error, y
//    se borra al cerrar la función, al vencer (`expiresAt`), al cerrar sesión o al eliminar la cuenta (`MotivoBorrado`).
//  - Cancelaciones o reembolsos posteriores a la descarga.
//  - Duplicados de OTRA puerta que también esté sin señal: aparecen como «conflictos» al sincronizar.
//  - El código escrito a mano: la lista lleva ids de boleto, no los códigos impresos.

// MARK: Lista de la función

struct EntradaManifiesto: Equatable, CustomStringConvertible, CustomDebugStringConvertible, CustomReflectable {
    let id: String
    /// `true` = ya estaba usado («U») al descargar la lista.
    let usado: Bool
    /// Huella del servidor: se conserva para conciliar, no se verifica aquí.
    let huella: String
    /// Clave de firma del boleto (`k`), solo el día del evento y a la puerta de la organización. ES UN SECRETO: nunca
    /// sale en `description`, `debugDescription` ni en un volcado (`dump`).
    let claveFirma: String?
    /// Claves anteriores (`rk`) de un boleto que cambió de dueño: ya no abren, solo sirven para rechazar. Tampoco salen
    /// en ningún texto.
    let revocadas: [String]

    init(id: String, usado: Bool, huella: String, claveFirma: String? = nil, revocadas: [String] = []) {
        self.id = id
        self.usado = usado
        self.huella = huella
        self.claveFirma = claveFirma
        self.revocadas = revocadas
    }

    /// La misma entrada sin la clave (cuando la descarga no trae derecho a guardarlas).
    func sinClave() -> EntradaManifiesto {
        EntradaManifiesto(id: id, usado: usado, huella: huella, revocadas: revocadas)
    }

    private var marcaDeClave: String { claveFirma == nil ? "no" : "•••" }

    var description: String {
        let marca = marcaDeClave
        return "EntradaManifiesto(id: \(id), usado: \(usado), clave: \(marca))"
    }

    var debugDescription: String { description }

    var customMirror: Mirror {
        Mirror(self, children: [
            "id": id, "usado": usado, "huella": huella, "clave": marcaDeClave, "revocadas": revocadas.count,
        ])
    }
}

/// `keys` de la respuesta del manifiesto (solo viene con `?keys=1`).
struct ClavesManifiesto: Equatable {
    /// Las entradas de esta página traen `k`.
    let incluidas: Bool
    /// Cuándo vencen (`expiresAt`), en ms. Sin esto una clave no se guarda.
    let vencenMs: Int64?
    /// `NOT_EVENT_DAY`, `EVENT_CANCELLED` u `OTHER_ORGANIZATION` cuando `incluidas` es falso.
    let motivo: String?
}

struct PaginaManifiesto: Equatable, CustomStringConvertible {
    let eventId: String
    let emitido: String?
    let entradas: [EntradaManifiesto]
    let siguiente: String?
    let firma: String
    /// `nil` = la respuesta no trae `keys` (API viejo o no se pidieron).
    let claves: ClavesManifiesto?

    init(
        eventId: String, emitido: String?, entradas: [EntradaManifiesto],
        siguiente: String?, firma: String, claves: ClavesManifiesto? = nil
    ) {
        self.eventId = eventId
        self.emitido = emitido
        self.entradas = entradas
        self.siguiente = siguiente
        self.firma = firma
        self.claves = claves
    }

    /// Solo cuenta: ni una entrada ni una clave sale en un texto de depuración.
    var description: String {
        "PaginaManifiesto(eventId: \(eventId), entradas: \(entradas.count), hayMas: \(siguiente != nil))"
    }
}

/// Lo que se decide al terminar de bajar la lista: ¿se guardan las claves y hasta cuándo?
struct DecisionClaves: Equatable {
    let guardar: Bool
    let vencenMs: Int64?
    /// Por qué no hay claves (para el aviso de la puerta); `nil` si las hay o el API no dijo.
    let motivo: String?
}

/// Lo que se sabe de la lista guardada en el teléfono.
struct MetaManifiesto: Equatable {
    let eventId: String
    let emitido: String?
    let descargadoMs: Int64
    let total: Int
    let completo: Bool
    /// Cuándo hay que borrar la lista y sus claves (`expiresAt`). `nil` = esta lista no trae claves.
    let clavesVencenMs: Int64?
    /// Por qué la lista bajó sin claves (`reason` del API), para el aviso.
    let sinClavesMotivo: String?

    init(
        eventId: String, emitido: String?, descargadoMs: Int64, total: Int, completo: Bool,
        clavesVencenMs: Int64? = nil, sinClavesMotivo: String? = nil
    ) {
        self.eventId = eventId
        self.emitido = emitido
        self.descargadoMs = descargadoMs
        self.total = total
        self.completo = completo
        self.clavesVencenMs = clavesVencenMs
        self.sinClavesMotivo = sinClavesMotivo
    }

    /// ¿Esta lista trae claves (y por lo tanto una hora de borrado)?
    var conClaves: Bool { clavesVencenMs != nil }

    /// ¿Ya pasó la hora de borrar las claves?
    func clavesVencidas(ahoraMs: Int64) -> Bool {
        guard let vence = clavesVencenMs else { return false }
        return ahoraMs >= vence
    }

    func aJson() -> Data {
        var objeto: [String: Any] = [
            "eventId": eventId,
            "descargadoMs": NSNumber(value: descargadoMs),
            "total": total,
            "completo": completo,
        ]
        if let e = emitido {
            objeto["emitido"] = e
        } else {
            objeto["emitido"] = NSNull()
        }
        if let vence = clavesVencenMs {
            objeto["clavesVencenMs"] = NSNumber(value: vence)
        } else {
            objeto["clavesVencenMs"] = NSNull()
        }
        if let motivo = sinClavesMotivo {
            objeto["sinClavesMotivo"] = motivo
        } else {
            objeto["sinClavesMotivo"] = NSNull()
        }
        return (try? JSONSerialization.data(withJSONObject: objeto, options: [.sortedKeys])) ?? Data()
    }

    /// Lee con tolerancia: sin `eventId` no hay lista que valga. Una meta vieja (sin los campos de las claves) es una
    /// lista sin claves.
    static func deJson(_ datos: Data) -> MetaManifiesto? {
        guard let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let evento = o["eventId"] as? String, !evento.isEmpty else { return nil }
        let ms = (o["descargadoMs"] as? NSNumber)?.int64Value ?? 0
        let total = (o["total"] as? NSNumber)?.intValue ?? 0
        let completo = (o["completo"] as? NSNumber)?.boolValue ?? false
        let vence = (o["clavesVencenMs"] as? NSNumber)?.int64Value
        return MetaManifiesto(
            eventId: evento,
            emitido: textoJsonPuerta(o, "emitido"),
            descargadoMs: ms,
            total: total,
            completo: completo,
            clavesVencenMs: vence,
            sinClavesMotivo: textoJsonPuerta(o, "sinClavesMotivo")
        )
    }
}

// MARK: Escaneos hechos sin señal

/// Un escaneo validado en el teléfono. `ms` es la hora real del escaneo (el servidor la respeta al sincronizar).
struct EscaneoLocal: Hashable {
    let ms: Int64
    let ticketId: String
    let modo: ModoPuerta
    let zoneId: String?
    /// Firma del QR leído: con ella el servidor reconoce, al sincronizar, el QR de quien ya no es el dueño.
    let firma: String?
    /// El personal de la puerta lo dejó pasar a mano.
    let manual: Bool
    /// La firma se comprobó (con la clave) o lo comprobó el servidor: su repetido es «YA ENTRÓ».
    let comprobado: Bool

    init(
        ms: Int64, ticketId: String, modo: ModoPuerta, zoneId: String? = nil, firma: String? = nil,
        manual: Bool = false, comprobado: Bool = false
    ) {
        self.ms = ms
        self.ticketId = ticketId
        self.modo = modo
        self.zoneId = zoneId
        self.firma = firma
        self.manual = manual
        self.comprobado = comprobado
    }

    /// Lo que el servidor admitió con señal: va al registro (no a la cola) para que sin red se sepa que ya pasó.
    static func conSenal(ticketId: String, accion: AccionPuerta, ms: Int64, zoneId: String? = nil) -> EscaneoLocal {
        EscaneoLocal(
            ms: ms, ticketId: ticketId, modo: accion == .salida ? .salida : .entrada, zoneId: zoneId, comprobado: true
        )
    }

    /// Una línea: `ms|ticketId|E|zona|firma|marca` (M = dejado pasar a mano, V = comprobado). Los ids no llevan `|`.
    func enLinea() -> String {
        let letra = modo == .entrada ? "E" : "S"
        let base = "\(ms)|\(ticketId)|\(letra)|\(zoneId ?? "")"
        if manual { return "\(base)|\(firma ?? "")|M" }
        if comprobado { return "\(base)|\(firma ?? "")|V" }
        guard let f = firma else { return base }
        return "\(base)|\(f)"
    }

    static func deLinea(_ linea: String) -> EscaneoLocal? {
        let limpia = linea.trimmingCharacters(in: .whitespacesAndNewlines)
        let p = limpia.components(separatedBy: "|")
        if p.count < 3 { return nil }
        guard let ms = Int64(p[0]) else { return nil }
        if p[1].trimmingCharacters(in: .whitespaces).isEmpty { return nil }
        let modo: ModoPuerta
        switch p[2] {
        case "E": modo = .entrada
        case "S": modo = .salida
        default: return nil
        }
        var zona: String?
        if p.count > 3 {
            let z = p[3].trimmingCharacters(in: .whitespaces)
            zona = z.isEmpty ? nil : z
        }
        var firma: String?
        if p.count > 4 {
            let f = p[4].trimmingCharacters(in: .whitespaces)
            firma = f.isEmpty ? nil : f
        }
        let marca = p.count > 5 ? p[5].trimmingCharacters(in: .whitespaces) : ""
        return EscaneoLocal(
            ms: ms, ticketId: p[1], modo: modo, zoneId: zona, firma: firma, manual: marca == "M", comprobado: marca == "V"
        )
    }
}

/// Un boleto escaneado también en otra puerta mientras había corte: se enseña para que supervisión lo revise.
struct ConflictoSync: Equatable {
    let ticketId: String
    let primerEscaneo: String?
    let primerEscaneoPor: String?
}

struct ResultadoSync: Equatable {
    let aceptados: Int
    let conflictos: [ConflictoSync]
    let rechazados: Int
}

/// Lo que dice el QR leído: `{"v":2,"t":<boleto>,"e":<función>,"s":"v2.<firma>"}`.
struct QrLeido: Equatable {
    let ticketId: String
    let eventId: String
    let firma: String
}

/// Texto de una llave del JSON, sin espacios; ausente, vacío o de otro tipo = `nil`.
private func textoJsonPuerta(_ objeto: [String: Any], _ llave: String) -> String? {
    guard let valor = objeto[llave] as? String else { return nil }
    let limpio = valor.trimmingCharacters(in: .whitespacesAndNewlines)
    return limpio.isEmpty ? nil : limpio
}

// MARK: Por qué se borra una lista

/// Por qué se borra la lista (y con ella las claves) de una función.
enum MotivoBorrado: Equatable, Sendable {
    /// La persona cerró la función. Antes se manda la cola al servidor.
    case cerrarFuncion
    /// Llegó la hora `expiresAt` de las claves.
    case vencimiento
    case cerrarSesion
    /// Se eliminó la cuenta: se va TODO, también lo que no se alcanzó a sincronizar (ya no hay a quién mandarlo).
    case eliminarCuenta
    /// Se eligió o se descargó OTRA función.
    case otraFuncion
    /// Llegó una descarga nueva sin claves: la lista anterior (que pudo traerlas) no se queda.
    case descargaSinClaves
}

// MARK: Contratos con el API (lectura y cuerpos)

enum PuertaSinRed {
    /// Lo del registro que una lista nueva todavía no refleja y por eso no se olvida: las salidas (la lista solo dice
    /// usado o no), lo que entró sin comprobar o a mano (no queda usado en el servidor) y lo admitido mientras bajaba.
    static func registroQueSigueValiendo(
        _ registro: [EscaneoLocal], lista: [String: EntradaManifiesto], inicioDescargaMs: Int64
    ) -> [EscaneoLocal] {
        var ultimo: [String: EscaneoLocal] = [:]
        for e in registro { ultimo[e.ticketId] = e }
        let siguen = Set(ultimo.values.filter { (e: EscaneoLocal) -> Bool in
            guard let boleto = lista[e.ticketId] else { return false }
            return e.modo == .salida || (!boleto.usado && (!e.comprobado || e.ms >= inicioDescargaMs))
        }.map { (e: EscaneoLocal) -> String in e.ticketId })
        return registro.filter { siguen.contains($0.ticketId) }
    }

    /// El servidor exige lotes de máximo 500 escaneos por llamada.
    static let loteMaximo = 500
    /// Una lista de menos de 20 minutos no se vuelve a bajar al cambiar de pestaña o de señal.
    static let vigenciaListaMs: Int64 = 20 * 60_000
    /// Una función que empieza dentro de este plazo (o ya empezó) vuelve a pedir las claves si la lista bajó sin ellas.
    static let plazoParaPedirClavesMs: Int64 = 36 * 3_600_000
    /// Tope de espera antes de volver a mirar el reloj para borrar las claves vencidas.
    static let tramoMaximoDeVigilanciaMs: Int64 = 60_000

    enum Fallo: Error {
        case respuestaInvalida
    }

    /// Hora actual en milisegundos desde 1970.
    static func ahoraMs() -> Int64 {
        Int64((Date().timeIntervalSince1970 * 1000).rounded(.down))
    }

    /// Una fecha ISO 8601 del API en milisegundos; `nil` si no se entiende.
    static func milisDeIso(_ iso: String?) -> Int64? {
        guard let fecha = Formato.fecha(iso) else { return nil }
        return Int64((fecha.timeIntervalSince1970 * 1000).rounded())
    }

    /// `GET access/events/:id/manifest?keys=1` →
    /// `{ v, eventId, issuedAt, entries:[{id,st,h,k?,rk?}], nextCursor, signature, keys:{included,expiresAt,reason?} }`.
    /// Las entradas sin id se saltan. Si el JSON no sirve lanza `Fallo.respuestaInvalida` SIN el texto de la respuesta
    /// (podría traer claves).
    static func pagina(deJson datos: Data) throws -> PaginaManifiesto {
        guard let raiz = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else {
            throw Fallo.respuestaInvalida
        }
        let crudas = (raiz["entries"] as? [Any]) ?? []
        var entradas: [EntradaManifiesto] = []
        entradas.reserveCapacity(crudas.count)
        for cruda in crudas {
            guard let e = cruda as? [String: Any], let id = textoJsonPuerta(e, "id") else { continue }
            let estado = ((e["st"] as? String) ?? "").uppercased()
            entradas.append(EntradaManifiesto(
                id: id,
                usado: estado == "U",
                huella: (e["h"] as? String) ?? "",
                claveFirma: textoJsonPuerta(e, "k"),
                revocadas: ((e["rk"] as? [Any]) ?? []).compactMap { $0 as? String }.filter { !$0.isEmpty }
            ))
        }
        var claves: ClavesManifiesto?
        if let k = raiz["keys"] as? [String: Any] {
            claves = ClavesManifiesto(
                incluidas: (k["included"] as? NSNumber)?.boolValue ?? false,
                vencenMs: milisDeIso(textoJsonPuerta(k, "expiresAt")),
                motivo: textoJsonPuerta(k, "reason")
            )
        }
        return PaginaManifiesto(
            eventId: (raiz["eventId"] as? String) ?? "",
            emitido: textoJsonPuerta(raiz, "issuedAt"),
            entradas: entradas,
            siguiente: textoJsonPuerta(raiz, "nextCursor"),
            firma: (raiz["signature"] as? String) ?? "",
            claves: claves
        )
    }

    /// Las claves solo se guardan si la PRIMERA página dijo `included` con un `expiresAt` que entendemos y que todavía
    /// no pasa, y NINGUNA otra página lo contradijo. Si no, la lista se guarda sin ninguna `k` (aunque algunas
    /// entradas la trajeran): una clave sin hora de borrado no se queda en el teléfono.
    static func decidirClaves(_ paginas: [ClavesManifiesto?], ahoraMs: Int64) -> DecisionClaves {
        guard let primeraOpcional = paginas.first, let primera = primeraOpcional else {
            return DecisionClaves(guardar: false, vencenMs: nil, motivo: nil)
        }
        if !primera.incluidas {
            return DecisionClaves(guardar: false, vencenMs: nil, motivo: primera.motivo)
        }
        for opcional in paginas {
            if let pagina = opcional, pagina.incluidas { continue }
            // Una página posterior las niega (el evento se canceló o cambió el día a media descarga): se descarta todo.
            var motivo: String?
            for otra in paginas {
                if let pagina = otra, !pagina.incluidas {
                    motivo = pagina.motivo
                    break
                }
            }
            return DecisionClaves(guardar: false, vencenMs: nil, motivo: motivo)
        }
        guard let vence = primera.vencenMs, vence > ahoraMs else {
            return DecisionClaves(guardar: false, vencenMs: nil, motivo: nil)
        }
        return DecisionClaves(guardar: true, vencenMs: vence, motivo: nil)
    }

    /// El aviso discreto de la puerta cuando la lista bajó sin claves. `nil` = no hay nada que decir.
    static func avisoDeClaves(_ motivo: String?) -> String? {
        guard let m = motivo?.uppercased() else { return nil }
        switch m {
        case "NOT_EVENT_DAY": return "Las claves se descargan el día del evento."
        case "EVENT_CANCELLED": return "Esta función está cancelada: no se descargaron claves."
        case "OTHER_ORGANIZATION": return "Esta función es de otra organización: no se descargaron claves."
        default: return nil
        }
    }

    /// Cuánto esperar antes de volver a mirar el reloj para borrar las claves. Nunca más de un minuto: `Task.sleep` no
    /// cuenta el tiempo con el teléfono dormido, así que se compara contra la hora real en tramos cortos. 0 = ya venció.
    static func esperaHastaVencer(
        ahoraMs: Int64, vencenMs: Int64, tramoMaxMs: Int64 = PuertaSinRed.tramoMaximoDeVigilanciaMs
    ) -> Int64 {
        min(max(vencenMs - ahoraMs, 0), tramoMaxMs)
    }

    /// Al volver a la puerta: si la lista bajó sin claves porque aún no era el día del evento y la función es hoy o
    /// empieza en menos de 36 h, conviene pedirla otra vez para que traiga las claves.
    static func debeVolverAPedirClaves(meta: MetaManifiesto?, inicioMs: Int64?, hayRed: Bool, ahoraMs: Int64) -> Bool {
        guard hayRed, let m = meta, m.sinClavesMotivo == "NOT_EVENT_DAY", let inicio = inicioMs else { return false }
        return inicio - ahoraMs <= plazoParaPedirClavesMs
    }

    /// Qué archivos se borran. La lista y las claves SIEMPRE. `cola.log` y `registro.log` (los escaneos hechos sin
    /// señal y quién está dentro) solo si la cola ya se sincronizó: si no, siguen ahí hasta que lleguen al servidor.
    /// Con la cuenta eliminada se va todo.
    static func archivosPorBorrar(motivo: MotivoBorrado, colaSincronizada: Bool) -> Set<String> {
        let lista: Set<String> = ["lista.txt", "lista.tmp", "meta.json"]
        if motivo == .eliminarCuenta {
            return lista.union(["cola.log", "registro.log", "conflictos.log"])
        }
        if colaSincronizada {
            return lista.union(["cola.log", "registro.log"])
        }
        return lista
    }

    /// `POST access/scans/sync` → `{ received, accepted:[...], conflicts:[...], rejected:[...] }`.
    static func resultadoSync(deJson datos: Data) throws -> ResultadoSync {
        guard let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else {
            throw Fallo.respuestaInvalida
        }
        var conflictos: [ConflictoSync] = []
        for cruda in (o["conflicts"] as? [Any]) ?? [] {
            guard let c = cruda as? [String: Any] else { continue }
            conflictos.append(ConflictoSync(
                ticketId: (c["ticketId"] as? String) ?? "",
                primerEscaneo: textoJsonPuerta(c, "firstScanAt"),
                primerEscaneoPor: textoJsonPuerta(c, "firstScanBy")
            ))
        }
        return ResultadoSync(
            aceptados: ((o["accepted"] as? [Any]) ?? []).count,
            conflictos: conflictos,
            rechazados: ((o["rejected"] as? [Any]) ?? []).count
        )
    }

    /// Cuerpo de `POST access/scans/sync` para un lote (máximo 500 por llamada).
    static func cuerpoDeSincronizacion(_ lote: [EscaneoLocal]) -> [String: Any] {
        var escaneos: [[String: Any]] = []
        for e in lote {
            var o: [String: Any] = [
                "ticketId": e.ticketId,
                "scannedAt": isoDeMs(e.ms),
                "mode": e.modo.api,
            ]
            if let zona = e.zoneId { o["zoneId"] = zona }
            if let firma = e.firma { o["signature"] = firma }
            if e.manual { o["manual"] = true }
            escaneos.append(o)
        }
        return ["channel": CuerpoPuerta.canal, "scans": escaneos]
    }

    static func partirEnLotes(_ cola: [EscaneoLocal], tamano: Int = PuertaSinRed.loteMaximo) -> [[EscaneoLocal]] {
        let t = max(1, tamano)
        var lotes: [[EscaneoLocal]] = []
        var i = 0
        while i < cola.count {
            lotes.append(Array(cola[i..<min(i + t, cola.count)]))
            i += t
        }
        return lotes
    }

    private static let formatoIso: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.calendar = Calendar(identifier: .gregorian)
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'"
        return f
    }()

    /// «2027-01-15T08:00:00.000Z»: la hora real del escaneo, en UTC.
    static func isoDeMs(_ ms: Int64) -> String {
        formatoIso.string(from: Date(timeIntervalSince1970: Double(ms) / 1000))
    }

    /// El texto leído solo cuenta como QR si empieza con `{` y trae el boleto (`t`) y la función (`e`).
    static func leerQr(_ texto: String) -> QrLeido? {
        let limpio = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        guard limpio.hasPrefix("{"), let datos = limpio.data(using: .utf8),
              let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let boleto = textoJsonPuerta(o, "t"),
              let funcion = textoJsonPuerta(o, "e") else { return nil }
        return QrLeido(ticketId: boleto, eventId: funcion, firma: (o["s"] as? String) ?? "")
    }
}

// MARK: Validación en el teléfono

/// Resultado de validar en el teléfono; `escaneo` es lo que hay que guardar en la cola (`nil` si no pasó).
struct ValidacionLocal {
    let resultado: ResultadoPuerta
    let escaneo: EscaneoLocal?
    /// ¿Se comprobó la firma del QR sin señal? Sí cuando la lista trae la clave del boleto (día del evento).
    let firmaVerificada: Bool
}

/// Valida un QR contra la lista descargada y contra lo que ya se escaneó en este teléfono.
/// No toca archivos ni red: quien lo usa guarda `escaneo` en la cola.
final class ValidadorLocal {
    private let eventId: String
    private let lista: [String: EntradaManifiesto]
    private let zoneId: String?
    /// Último escaneo local de cada boleto (el que manda sobre el estado de la lista).
    private var ultimo: [String: EscaneoLocal] = [:]

    init(eventId: String, lista: [String: EntradaManifiesto], zoneId: String? = nil) {
        self.eventId = eventId
        self.lista = lista
        self.zoneId = zoneId
    }

    var tamano: Int { lista.count }

    func aplicar(_ previos: [EscaneoLocal]) {
        for e in previos.sorted(by: { (a: EscaneoLocal, b: EscaneoLocal) -> Bool in a.ms < b.ms }) {
            ultimo[e.ticketId] = e
        }
    }

    /// `puertaId` es la puerta elegida: queda anotada en el escaneo y viaja al servidor al sincronizar.
    func validar(_ texto: String, modo: ModoPuerta, ahoraMs: Int64, puertaId: String? = nil) -> ValidacionLocal {
        let puerta = puertaId ?? zoneId
        guard let qr = PuertaSinRed.leerQr(texto) else {
            return ValidacionLocal(
                resultado: .aviso(AvisoPuerta(
                    titulo: "SIN SEÑAL",
                    detalle: "Sin señal solo se pueden validar boletos con QR. El código escrito se valida cuando regrese la señal.",
                    tipo: .sinSenal
                )),
                escaneo: nil,
                firmaVerificada: false
            )
        }
        if qr.eventId != eventId {
            return rechazo(
                titulo: "OTRA FUNCIÓN",
                detalle: "Este boleto es de otra función.",
                consejo: "No se marcó como usado. Indica al portador su fecha o su puerta.",
                codigo: qr.ticketId
            )
        }
        guard let entrada = lista[qr.ticketId] else {
            return rechazo(
                titulo: "NO ESTÁ EN LA LISTA",
                detalle: "Este boleto no está en la lista del teléfono.",
                consejo: "Puede ser una compra posterior a la descarga o un QR falso. Revisa con supervisión.",
                codigo: qr.ticketId
            )
        }

        // ¿Lo firmó la clave vigente? `nil` = la lista no la trae y aquí no se puede saber.
        let vigente: Bool? = entrada.claveFirma.map { (clave: String) -> Bool in
            firmaCorrecta(clave: clave, qr: qr, ahoraMs: ahoraMs)
        }

        // El QR de quien regaló o vendió el boleto: se reconoce aunque la lista no traiga la clave vigente. De un boleto
        // que cambió de dueño tampoco pasa un QR sin firma. Con la firma vigente correcta no hace falta buscar.
        if !entrada.revocadas.isEmpty && vigente != true
            && (!esFirmaV2(qr.firma) || firmaRevocada(claves: entrada.revocadas, qr: qr, ahoraMs: ahoraMs)) {
            return rechazo(
                titulo: "BOLETO TRANSFERIDO",
                detalle: "Este código es de antes de que el boleto cambiara de dueño.",
                consejo: "No se marcó como usado. Entra quien lo recibió, con el boleto abierto en su app.",
                codigo: qr.ticketId
            )
        }
        // La firma que viaja al servidor con el escaneo (solo si tiene la forma de una firma).
        let firmaDelQr: String? =
            !qr.firma.isEmpty && qr.firma.count <= 64 && !qr.firma.contains("|") && !qr.firma.contains("\n")
            ? qr.firma : nil

        // Si la lista trae la clave de firma del boleto, la firma del QR sí se comprueba aquí.
        if vigente == false {
            return rechazo(
                titulo: "QR VENCIDO O FALSO",
                detalle: "El código venció o fue alterado.",
                consejo: "Pide que abra su boleto de nuevo en su app.",
                codigo: qr.ticketId
            )
        }
        let firmaVerificada = vigente == true

        let previo = ultimo[qr.ticketId]
        // ¿Está dentro? Lo escaneado aquí manda; si no hay nada, lo que decía la lista.
        let estaDentro: Bool
        if let previo = previo {
            estaDentro = previo.modo == .entrada
        } else {
            estaDentro = entrada.usado
        }
        let yaSalioAqui = previo?.modo == .salida

        switch modo {
        case .entrada:
            // Si la primera pasada fue sin comprobar (pudo ser un QR falso), el repetido no se rechaza solo; y sin la clave,
            // un boleto que cambió de dueño no pasa solo. Decide una persona.
            // Una lista que ya lo trae usado manda sobre lo anotado aquí sin comprobar (igual que en la web).
            if let anterior = previo, anterior.modo == .entrada, !anterior.comprobado, !entrada.usado {
                return repetidoSinComprobar(qr.ticketId, previo: anterior, firma: firmaDelQr, ahoraMs: ahoraMs)
            }
            if vigente == nil && previo == nil && !entrada.usado && !entrada.revocadas.isEmpty {
                return rechazo(
                    titulo: "SIN COMPROBAR",
                    detalle: "Este boleto cambió de dueño. Revisa su app o espera la red.",
                    consejo: "No ha entrado. Solo si lo ves en su app, déjalo pasar a mano.",
                    codigo: qr.ticketId,
                    decidir: .sinRed(ticketId: qr.ticketId, firma: firmaDelQr)
                )
            }
            if estaDentro {
                let detalle: String
                if let previo = previo {
                    let cuando = InterpretePuerta.haceCuanto(
                        desde: Date(timeIntervalSince1970: Double(previo.ms) / 1000),
                        hasta: Date(timeIntervalSince1970: Double(ahoraMs) / 1000)
                    )
                    detalle = "Este boleto ya entró \(cuando), en este teléfono."
                } else {
                    detalle = "Este boleto ya estaba usado al descargar la lista."
                }
                return rechazo(
                    titulo: "YA ENTRÓ",
                    detalle: detalle,
                    consejo: "Posible reventa o copia. Habla con la persona o llama a supervisión.",
                    codigo: qr.ticketId,
                    yaEntro: true
                )
            }
            let escaneo = EscaneoLocal(
                ms: ahoraMs, ticketId: qr.ticketId, modo: .entrada, zoneId: puerta, firma: firmaDelQr,
                comprobado: firmaVerificada
            )
            ultimo[qr.ticketId] = escaneo
            return ValidacionLocal(
                resultado: .pase(yaSalioAqui ? .reingreso : .entrada, boletoSinDatos(qr.ticketId)),
                escaneo: escaneo,
                firmaVerificada: firmaVerificada
            )
        case .salida:
            if !estaDentro {
                return rechazo(
                    titulo: "NO ESTÁ DENTRO",
                    detalle: "Este boleto no está dentro del recinto, no se puede registrar su salida.",
                    consejo: nil,
                    codigo: qr.ticketId
                )
            }
            let escaneo = EscaneoLocal(
                ms: ahoraMs, ticketId: qr.ticketId, modo: .salida, zoneId: puerta, firma: firmaDelQr,
                comprobado: firmaVerificada
            )
            ultimo[qr.ticketId] = escaneo
            return ValidacionLocal(
                resultado: .pase(.salida, boletoSinDatos(qr.ticketId)),
                escaneo: escaneo,
                firmaVerificada: firmaVerificada
            )
        }
    }

    private func repetidoSinComprobar(
        _ ticketId: String, previo: EscaneoLocal, firma: String?, ahoraMs: Int64
    ) -> ValidacionLocal {
        let cuando = InterpretePuerta.haceCuanto(
            desde: Date(timeIntervalSince1970: Double(previo.ms) / 1000),
            hasta: Date(timeIntervalSince1970: Double(ahoraMs) / 1000)
        )
        if previo.manual {
            return rechazo(
                titulo: "YA SE DEJÓ PASAR A MANO",
                detalle: "Se dejó pasar a mano \(cuando), en este teléfono.",
                consejo: "Llama a supervisión.",
                codigo: ticketId,
                yaEntro: true
            )
        }
        return rechazo(
            titulo: "REVISA",
            detalle: "Este boleto ya entró \(cuando), en este teléfono.",
            consejo: "Ya entró una vez sin comprobar. Revisa al cliente y decide.",
            codigo: ticketId,
            yaEntro: true,
            decidir: .sinRed(ticketId: ticketId, firma: firma)
        )
    }

    /// Se deshizo una entrada: ese boleto vuelve a lo que decía antes.
    func olvidar(_ ticketId: String, restante: EscaneoLocal?) {
        ultimo[ticketId] = restante
    }

    /// «Dejar pasar a mano», ya confirmado: queda anotado con hora y puerta; el nombre lo pone la sesión al sincronizar.
    func dejarPasar(ticketId: String, firma: String?, ahoraMs: Int64, puertaId: String? = nil) -> ValidacionLocal {
        let escaneo = EscaneoLocal(
            ms: ahoraMs, ticketId: ticketId, modo: .entrada, zoneId: puertaId ?? zoneId, firma: firma, manual: true
        )
        ultimo[ticketId] = escaneo
        return ValidacionLocal(
            resultado: .pase(.entrada, boletoSinDatos(ticketId)),
            escaneo: escaneo,
            firmaVerificada: false
        )
    }

    private func rechazo(
        titulo: String, detalle: String, consejo: String?, codigo: String, yaEntro: Bool = false,
        decidir: DecisionPersonal? = nil
    ) -> ValidacionLocal {
        ValidacionLocal(
            resultado: .rechazo(RechazoPuerta(
                titulo: titulo,
                detalle: detalle,
                consejo: consejo,
                codigoBoleto: codigo,
                yaEntro: yaEntro,
                reintentable: false,
                sinRed: true,
                decidir: decidir
            )),
            escaneo: nil,
            firmaVerificada: false
        )
    }

    /// La forma de la firma que pone la app del comprador: `v2.` y 32 hexadecimales.
    private func esFirmaV2(_ firma: String) -> Bool {
        firma.range(of: "^v2\\.[0-9a-f]{32}$", options: .regularExpression) != nil
    }

    /// Un día hacia atrás (capturas) y dos minutos adelante, como el servidor.
    private func firmaRevocada(claves: [String], qr: QrLeido, ahoraMs: Int64) -> Bool {
        let dada = qr.firma.hasPrefix("v2.") ? String(qr.firma.dropFirst(3)) : qr.firma
        if claves.isEmpty || dada.count != 32 { return false }
        let ventana = RotatingTicketCode.windowAt(ahoraMs)
        for clave in claves {
            for w in stride(from: ventana + 8, through: ventana - 5760, by: -1) {
                if let firma = try? RotatingTicketCode.sign(
                    signingKeyHex: clave, ticketId: qr.ticketId, eventId: qr.eventId, window: w
                ), firma == dada {
                    return true
                }
            }
        }
        return false
    }

    /// La firma del QR vale en la ventana de 15 s actual y en la anterior (igual que el servidor).
    private func firmaCorrecta(clave: String, qr: QrLeido, ahoraMs: Int64) -> Bool {
        let dada = qr.firma.hasPrefix("v2.") ? String(qr.firma.dropFirst(3)) : qr.firma
        let ventana = RotatingTicketCode.windowAt(ahoraMs)
        let candidatas: [Int64] = [ventana, ventana - 1]
        for w in candidatas {
            if let firma = try? RotatingTicketCode.sign(
                signingKeyHex: clave, ticketId: qr.ticketId, eventId: qr.eventId, window: w
            ), firma == dada {
                return true
            }
        }
        return false
    }

    /// Sin señal no hay nombre ni asiento: solo se sabe el id del boleto, que se enseña con el mismo formato de siempre
    /// (`BT-` y las últimas 6 letras o números), no con otro distinto.
    private func boletoSinDatos(_ ticketId: String) -> PuertaBoleto {
        PuertaBoleto(codigo: ReglasPuerta.codigoLegible(ticketId))
    }
}

// MARK: Archivos en el teléfono

/// Lista y cola de una función, en archivos del almacenamiento privado de la app (Application Support).
///
/// - La carpeta `puerta-sinred` (y cada carpeta que se crea dentro) queda FUERA de las copias de seguridad
///   (`isExcludedFromBackup`) y cada archivo lleva protección `completeUntilFirstUserAuthentication`: las claves de
///   firma no salen del teléfono ni en un respaldo ni con el teléfono apagado.
/// - La lista se escribe de forma atómica (a un archivo temporal que luego se renombra): un corte de luz no deja una
///   lista a medias. El VENCIMIENTO (`meta.json`) se escribe ANTES que la lista: un corte a medias nunca deja claves
///   sin hora de borrado. La cola y el registro se escriben línea por línea al final del archivo.
/// - Leer nunca crea carpetas; borrar deja la carpeta limpia si se queda vacía.
/// - Un solo candado para todas las funciones: dos almacenes de la misma carpeta (la pantalla y el barrido) no se pisan.
final class AlmacenSinRed: @unchecked Sendable {
    let carpeta: URL
    private static let candado = NSLock()

    /// Cómo se escribe todo archivo de la puerta: atómico y protegido hasta el primer desbloqueo.
    private static let opcionesDeEscritura: Data.WritingOptions = [
        .atomic, .completeFileProtectionUntilFirstUserAuthentication,
    ]

    init(carpeta: URL) {
        self.carpeta = carpeta
    }

    /// `Application Support/puerta-sinred/<cuenta>/<función>`.
    static func carpetaDe(usuarioId: String, eventId: String) -> URL {
        BorradoPuerta.raiz()
            .appendingPathComponent(nombreSeguro(usuarioId), isDirectory: true)
            .appendingPathComponent(nombreSeguro(eventId), isDirectory: true)
    }

    /// Solo letras, números, guion y guion bajo: un id nunca sale de su carpeta.
    static func nombreSeguro(_ texto: String) -> String {
        let limpio = String(texto.filter { (c: Character) -> Bool in c.isLetter || c.isNumber || c == "-" || c == "_" })
        return limpio.isEmpty ? "sin-id" : limpio
    }

    /// Crea la carpeta (con las que le faltan por arriba) y deja CADA carpeta nueva fuera de las copias de seguridad.
    static func asegurarCarpeta(_ destino: URL) {
        let fm = FileManager.default
        if fm.fileExists(atPath: destino.path) { return }
        var nuevas: [URL] = []
        var actual = destino
        var vueltas = 0
        while !fm.fileExists(atPath: actual.path) && vueltas < 16 {
            nuevas.append(actual)
            actual = actual.deletingLastPathComponent()
            vueltas += 1
        }
        try? fm.createDirectory(at: destino, withIntermediateDirectories: true)
        for nueva in nuevas {
            excluirDeRespaldo(nueva)
        }
    }

    /// Marca un archivo o carpeta para que no entre en iCloud ni en copias de seguridad del teléfono.
    @discardableResult
    static func excluirDeRespaldo(_ destino: URL) -> Bool {
        var url = destino
        var valores = URLResourceValues()
        valores.isExcludedFromBackup = true
        do {
            try url.setResourceValues(valores)
            return true
        } catch {
            return false
        }
    }

    /// Una clave solo se escribe si cabe en una línea de la lista.
    private static func claveEscribible(_ clave: String) -> Bool {
        !clave.isEmpty && !clave.contains("|") && !clave.contains("\n") && !clave.contains("\r")
    }

    // MARK: Rutas

    /// Para leer o borrar: NUNCA crea la carpeta.
    private func url(_ nombre: String) -> URL {
        carpeta.appendingPathComponent(nombre)
    }

    /// Para escribir: la carpeta se crea (y se deja fuera de las copias de seguridad) si hace falta.
    private func urlParaEscribir(_ nombre: String) -> URL {
        AlmacenSinRed.asegurarCarpeta(carpeta)
        return url(nombre)
    }

    private func existe(_ nombre: String) -> Bool {
        FileManager.default.fileExists(atPath: url(nombre).path)
    }

    // MARK: Lista

    /// Guarda la lista. Las claves (`k`) solo se escriben si `meta` trae su hora de vencimiento: una clave sin hora de
    /// borrado no se guarda. Primero la meta (con el vencimiento) y después la lista.
    func guardarLista(_ entradas: [EntradaManifiesto], meta: MetaManifiesto) throws {
        var texto = ""
        texto.reserveCapacity(entradas.count * (meta.conClaves ? 140 : 64))
        for e in entradas {
            texto += e.id
            texto += "|"
            texto += e.usado ? "U" : "S"
            texto += "|"
            texto += e.huella
            var clave = ""
            if meta.conClaves, let k = e.claveFirma, AlmacenSinRed.claveEscribible(k) { clave = k }
            // Las revocadas no abren: se guardan también cuando no hay clave vigente (cuarto campo vacío).
            let revocadas = e.revocadas.filter { AlmacenSinRed.claveEscribible($0) && !$0.contains(",") }
            if !clave.isEmpty || !revocadas.isEmpty {
                texto += "|"
                texto += clave
            }
            if !revocadas.isEmpty {
                texto += "|"
                texto += revocadas.joined(separator: ",")
            }
            texto += "\n"
        }
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        // Salga bien o mal, no queda ningún temporal suelto (los de una versión anterior de la app tampoco).
        defer {
            quitarSiExiste("lista.tmp")
            quitarSiExiste("meta.tmp")
        }
        try meta.aJson().write(to: urlParaEscribir("meta.json"), options: AlmacenSinRed.opcionesDeEscritura)
        try Data(texto.utf8).write(to: urlParaEscribir("lista.txt"), options: AlmacenSinRed.opcionesDeEscritura)
    }

    func meta() -> MetaManifiesto? {
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        return leerMeta()
    }

    /// La lista guardada. Las claves solo se devuelven si la meta trae su hora de vencimiento: sin ella no se usan.
    func cargarLista() -> [String: EntradaManifiesto] {
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        guard let datos = try? Data(contentsOf: url("lista.txt")),
              let texto = String(data: datos, encoding: .utf8) else { return [:] }
        let conservarClaves = leerMeta()?.conClaves ?? false
        var mapa: [String: EntradaManifiesto] = [:]
        texto.enumerateLines { (linea: String, _: inout Bool) in
            let p = linea.components(separatedBy: "|")
            if p.count >= 2 && !p[0].isEmpty {
                let huella = p.count > 2 ? p[2] : ""
                var clave: String?
                if conservarClaves && p.count > 3 && !p[3].trimmingCharacters(in: .whitespaces).isEmpty { clave = p[3] }
                var revocadas: [String] = []
                if p.count > 4 { revocadas = p[4].components(separatedBy: ",").filter { !$0.isEmpty } }
                mapa[p[0]] = EntradaManifiesto(
                    id: p[0], usado: p[1] == "U", huella: huella, claveFirma: clave, revocadas: revocadas
                )
            }
        }
        return mapa
    }

    /// ¿Hay una lista guardada?
    func hayLista() -> Bool {
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        return existe("lista.txt")
    }

    /// Borra la lista y las claves por `motivo` y devuelve qué archivos quitó. `cola.log` y `registro.log` se quitan solo
    /// si la cola ya está vacía (ver `PuertaSinRed.archivosPorBorrar`). Una carpeta que queda vacía no se deja.
    @discardableResult
    func borrar(_ motivo: MotivoBorrado) -> Set<String> {
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        return borrarSinCandado(motivo)
    }

    /// Revisa lo guardado y borra lo que no debe quedarse: claves vencidas, o una lista sin su `meta.json` (no se
    /// sabría cuándo borrarla). Devuelve `true` si borró.
    func sanear(ahoraMs: Int64) -> Bool {
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        if !existe("lista.txt") && !existe("lista.tmp") { return false }
        let guardada = leerMeta()
        let sobra: Bool
        if let m = guardada {
            sobra = m.clavesVencidas(ahoraMs: ahoraMs)
        } else {
            sobra = true
        }
        if !sobra { return false }
        _ = borrarSinCandado(guardada == nil ? .cerrarSesion : .vencimiento)
        return true
    }

    // MARK: Cola y registro

    /// Guarda un escaneo en el registro (para recordar quién está dentro) y en la cola (para mandarlo al servidor).
    func anotar(_ e: EscaneoLocal) {
        let linea = e.enLinea() + "\n"
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        agregar(linea, a: "registro.log")
        agregar(linea, a: "cola.log")
    }

    /// Lo admitido con señal: solo se recuerda, el servidor ya lo tiene.
    func anotarSoloRegistro(_ e: EscaneoLocal) {
        let linea = e.enLinea() + "\n"
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        agregar(linea, a: "registro.log")
    }

    /// Se deshizo en el servidor: ese boleto ya no cuenta como «dentro» en este teléfono.
    func olvidarEntrada(_ ticketId: String) {
        var todas = registro()
        guard let i = todas.lastIndex(where: { (e: EscaneoLocal) -> Bool in e.ticketId == ticketId && e.modo == .entrada })
        else { return }
        todas.remove(at: i)
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        quitarSiExiste("registro.log")
        for e in todas { agregar(e.enLinea() + "\n", a: "registro.log") }
    }

    func registro() -> [EscaneoLocal] {
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        return leerEscaneos("registro.log")
    }

    func cola() -> [EscaneoLocal] {
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        return leerEscaneos("cola.log")
    }

    /// Quita de la cola los primeros `n` escaneos (los que el servidor ya recibió).
    func quitarDeCola(_ n: Int) {
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        let resto = Array(leerEscaneos("cola.log").dropFirst(max(0, n)))
        if resto.isEmpty {
            quitarSiExiste("cola.log")
        } else {
            let texto = resto.map { (e: EscaneoLocal) -> String in e.enLinea() + "\n" }.joined()
            try? Data(texto.utf8).write(to: urlParaEscribir("cola.log"), options: AlmacenSinRed.opcionesDeEscritura)
        }
    }

    /// Lee, transforma y reescribe el registro sin soltar el candado: lo que se anote a la vez espera y no se pisa.
    func reescribirRegistro(_ transformar: ([EscaneoLocal]) -> [EscaneoLocal]) {
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        let lineas = transformar(leerEscaneos("registro.log"))
        quitarSiExiste("registro.log")
        if !lineas.isEmpty {
            agregar(lineas.map { (e: EscaneoLocal) -> String in e.enLinea() + "\n" }.joined(), a: "registro.log")
        }
    }

    func reiniciarRegistro() {
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        quitarSiExiste("registro.log")
    }

    // MARK: Conflictos

    func anotarConflictos(_ conflictos: [ConflictoSync]) {
        if conflictos.isEmpty { return }
        let texto = conflictos.map { (c: ConflictoSync) -> String in
            "\(c.ticketId)|\(c.primerEscaneo ?? "")|\(c.primerEscaneoPor ?? "")\n"
        }.joined()
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        agregar(texto, a: "conflictos.log")
    }

    func conflictos() -> [ConflictoSync] {
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        guard let datos = try? Data(contentsOf: url("conflictos.log")),
              let texto = String(data: datos, encoding: .utf8) else { return [] }
        var salida: [ConflictoSync] = []
        texto.enumerateLines { (linea: String, _: inout Bool) in
            let p = linea.components(separatedBy: "|")
            if p.isEmpty || p[0].isEmpty { return }
            let primero = p.count > 1 && !p[1].isEmpty ? p[1] : nil
            let por = p.count > 2 && !p[2].isEmpty ? p[2] : nil
            salida.append(ConflictoSync(ticketId: p[0], primerEscaneo: primero, primerEscaneoPor: por))
        }
        return salida
    }

    func limpiarConflictos() {
        AlmacenSinRed.candado.lock()
        defer { AlmacenSinRed.candado.unlock() }
        quitarSiExiste("conflictos.log")
    }

    // MARK: Interno (siempre con el candado puesto)

    private func leerMeta() -> MetaManifiesto? {
        guard let datos = try? Data(contentsOf: url("meta.json")) else { return nil }
        return MetaManifiesto.deJson(datos)
    }

    private func borrarSinCandado(_ motivo: MotivoBorrado) -> Set<String> {
        let sincronizada = leerEscaneos("cola.log").isEmpty
        let quitar = PuertaSinRed.archivosPorBorrar(motivo: motivo, colaSincronizada: sincronizada)
        var quitados = Set<String>()
        for nombre in quitar {
            if quitarSiExiste(nombre) { quitados.insert(nombre) }
        }
        // Un temporal suelto tampoco se queda.
        quitarSiExiste("meta.tmp")
        quitarCarpetaSiEstaVacia()
        return quitados
    }

    @discardableResult
    private func quitarSiExiste(_ nombre: String) -> Bool {
        let destino = url(nombre)
        guard FileManager.default.fileExists(atPath: destino.path) else { return false }
        do {
            try FileManager.default.removeItem(at: destino)
            return true
        } catch {
            return false
        }
    }

    private func quitarCarpetaSiEstaVacia() {
        let fm = FileManager.default
        if let contenido = try? fm.contentsOfDirectory(atPath: carpeta.path), contenido.isEmpty {
            try? fm.removeItem(at: carpeta)
        }
    }

    /// Protege un archivo que ya existía (por ejemplo, uno que creó una versión anterior de la app).
    private func proteger(_ destino: URL) {
        try? FileManager.default.setAttributes(
            [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication],
            ofItemAtPath: destino.path
        )
    }

    private func agregar(_ texto: String, a nombre: String) {
        guard let datos = texto.data(using: .utf8) else { return }
        let destino = urlParaEscribir(nombre)
        if let manejador = try? FileHandle(forWritingTo: destino) {
            _ = try? manejador.seekToEnd()
            try? manejador.write(contentsOf: datos)
            try? manejador.close()
            proteger(destino)
        } else {
            try? datos.write(to: destino, options: AlmacenSinRed.opcionesDeEscritura)
        }
    }

    private func leerEscaneos(_ nombre: String) -> [EscaneoLocal] {
        guard let datos = try? Data(contentsOf: url(nombre)),
              let texto = String(data: datos, encoding: .utf8) else { return [] }
        var salida: [EscaneoLocal] = []
        texto.enumerateLines { (linea: String, _: inout Bool) in
            if let e = EscaneoLocal.deLinea(linea) { salida.append(e) }
        }
        return salida
    }
}

// MARK: Borrar fuera de una función concreta

/// Lo que se borra fuera de una función concreta: todas las carpetas `raíz/<cuenta>/<función>`. La raíz es
/// `Application Support/puerta-sinred`. Lo usan `SessionStore` (cerrar sesión, eliminar la cuenta) y la app al abrir y
/// al volver a primer plano. Cada función acepta `raiz` para probarla sobre una carpeta temporal.
enum BorradoPuerta {
    static let carpeta = "puerta-sinred"

    /// `Application Support/puerta-sinred`. No la crea: se crea sola, fuera de las copias de seguridad, con la primera lista.
    static func raiz() -> URL {
        let base = (try? FileManager.default.url(
            for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true
        )) ?? FileManager.default.temporaryDirectory
        return base.appendingPathComponent(carpeta, isDirectory: true)
    }

    /// Cerrar sesión: lista y claves de TODAS las funciones de esa cuenta (la cola sin subir se queda).
    static func cerrarSesion(usuarioId: String?, raiz: URL = BorradoPuerta.raiz()) {
        guard let usuario = usuarioId, !usuario.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        for funcion in funciones(usuarioId: usuario, raiz: raiz) {
            AlmacenSinRed(carpeta: funcion).borrar(.cerrarSesion)
        }
    }

    /// Eliminar la cuenta: la carpeta completa de esa cuenta, con todo (también lo que no se alcanzó a sincronizar).
    static func eliminarCuenta(usuarioId: String?, raiz: URL = BorradoPuerta.raiz()) {
        guard let usuario = usuarioId, !usuario.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        let destino = raiz.appendingPathComponent(AlmacenSinRed.nombreSeguro(usuario), isDirectory: true)
        try? FileManager.default.removeItem(at: destino)
    }

    /// Al abrir la app y al volver a primer plano: borra las claves vencidas de CUALQUIER cuenta y las listas que
    /// quedaron sin `meta.json`. Devuelve cuántas funciones limpió.
    @discardableResult
    static func barrerVencidas(ahoraMs: Int64, raiz: URL = BorradoPuerta.raiz()) -> Int {
        // Una carpeta que creó una versión anterior de la app sin la marca también queda fuera de las copias.
        if FileManager.default.fileExists(atPath: raiz.path) { AlmacenSinRed.excluirDeRespaldo(raiz) }
        var limpias = 0
        for funcion in funciones(usuarioId: nil, raiz: raiz) {
            if AlmacenSinRed(carpeta: funcion).sanear(ahoraMs: ahoraMs) { limpias += 1 }
        }
        return limpias
    }

    /// Las carpetas de función de una cuenta (o de todas si `usuarioId` es `nil`). Una raíz que no existe da `[]`.
    static func funciones(usuarioId: String?, raiz: URL = BorradoPuerta.raiz()) -> [URL] {
        var cuentas: [URL] = []
        if let usuario = usuarioId {
            cuentas = [raiz.appendingPathComponent(AlmacenSinRed.nombreSeguro(usuario), isDirectory: true)]
        } else {
            cuentas = subcarpetas(de: raiz)
        }
        var salida: [URL] = []
        for cuenta in cuentas {
            salida.append(contentsOf: subcarpetas(de: cuenta))
        }
        return salida
    }

    private static func subcarpetas(de padre: URL) -> [URL] {
        let fm = FileManager.default
        guard let nombres = try? fm.contentsOfDirectory(atPath: padre.path) else { return [] }
        var salida: [URL] = []
        for nombre in nombres.sorted() {
            let hijo = padre.appendingPathComponent(nombre, isDirectory: true)
            var esCarpeta: ObjCBool = false
            if fm.fileExists(atPath: hijo.path, isDirectory: &esCarpeta), esCarpeta.boolValue {
                salida.append(hijo)
            }
        }
        return salida
    }
}

// MARK: Motor: lista + validador + cola + sincronía de UNA función

/// Lo que dejó una vuelta de sincronía.
struct ResumenSincronia {
    var aceptados = 0
    var rechazados = 0
    /// Escaneos que el servidor ya recibió (salieron de la cola).
    var enviados = 0
    var conflictos: [ConflictoSync] = []
    /// Lo que sigue en la cola al terminar.
    var pendientes = 0
    /// Si falló, el error; la cola queda como estaba salvo los lotes que sí llegaron.
    var error: Error?
}

/// Junta lo que la puerta necesita sin señal para una función: la lista guardada, el validador y la cola. La pantalla
/// solo lo usa; las pruebas lo ejercitan con una carpeta temporal.
@MainActor
final class MotorSinRedPuerta {
    let eventId: String
    let almacen: AlmacenSinRed
    private let zoneId: String?
    private(set) var validador: ValidadorLocal?
    private(set) var meta: MetaManifiesto?

    init(eventId: String, almacen: AlmacenSinRed, zoneId: String? = nil) {
        self.eventId = eventId
        self.almacen = almacen
        self.zoneId = zoneId
    }

    /// Hay una lista en el teléfono con la que validar.
    var tieneLista: Bool { validador != nil }

    /// Lo que había guardado de esta función al abrir la app.
    struct EstadoDeDisco {
        var meta: MetaManifiesto?
        var pendientes: Int
        /// Lo mismo que `pendientes`, separado en entradas y salidas (el «dentro» del encabezado las necesita aparte).
        var conteo: ConteoDeCola
        var conflictos: [ConflictoSync]
    }

    private struct Lectura: Sendable {
        var meta: MetaManifiesto?
        var lista: [String: EntradaManifiesto]
        var registro: [EscaneoLocal]
        var conteo: ConteoDeCola
        var conflictos: [ConflictoSync]
    }

    /// Carga lo guardado (la lista puede ser grande: se lee fuera de la pantalla). Antes borra lo que no debe usarse:
    /// claves vencidas o una lista sin su `meta.json`.
    func cargarDeDisco() async -> EstadoDeDisco {
        let almacen = self.almacen
        let evento = self.eventId
        let lectura = await Task.detached(priority: .userInitiated) { () -> Lectura in
            _ = almacen.sanear(ahoraMs: PuertaSinRed.ahoraMs())
            let guardada = almacen.meta()
            let enCola = ContadorDentro.contar(almacen.cola())
            if let m = guardada, m.eventId == evento {
                return Lectura(
                    meta: m,
                    lista: almacen.cargarLista(),
                    registro: almacen.registro(),
                    conteo: enCola,
                    conflictos: almacen.conflictos()
                )
            }
            return Lectura(
                meta: nil, lista: [:], registro: [],
                conteo: enCola, conflictos: almacen.conflictos()
            )
        }.value
        if let m = lectura.meta {
            let v = ValidadorLocal(eventId: eventId, lista: lectura.lista, zoneId: zoneId)
            v.aplicar(lectura.registro)
            validador = v
            meta = m
        }
        return EstadoDeDisco(
            meta: lectura.meta, pendientes: lectura.conteo.total, conteo: lectura.conteo, conflictos: lectura.conflictos
        )
    }

    /// Guarda una lista recién descargada y empieza a validar con ella. Solo se llama con la cola vacía; del registro
    /// se conserva lo que la lista todavía no refleja. Si la meta no trae claves, la lista anterior
    /// (que pudo traerlas) se borra y ninguna entrada conserva la suya.
    func instalarLista(
        _ entradas: [EntradaManifiesto], meta nueva: MetaManifiesto, inicioDescargaMs: Int64? = nil
    ) async throws {
        let almacen = self.almacen
        let utiles: [EntradaManifiesto]
        if nueva.conClaves {
            utiles = entradas
        } else {
            utiles = entradas.map { (e: EntradaManifiesto) -> EntradaManifiesto in e.sinClave() }
        }
        let inicio = inicioDescargaMs ?? nueva.descargadoMs
        // Fuera del hilo de la pantalla: con miles de líneas, juntar y filtrar el registro la congelaba.
        let mapa = try await Task.detached(priority: .utility) { () throws -> [String: EntradaManifiesto] in
            // El registro se lee antes de borrar: una descarga sin claves se lo lleva si no hay cola.
            let previo = almacen.registro()
            if !nueva.conClaves { almacen.borrar(.descargaSinClaves) }
            try almacen.guardarLista(utiles, meta: nueva)
            var porId: [String: EntradaManifiesto] = [:]
            porId.reserveCapacity(utiles.count)
            for e in utiles { porId[e.id] = e }
            let vistos = Set(previo)
            almacen.reescribirRegistro { (actual: [EscaneoLocal]) -> [EscaneoLocal] in
                PuertaSinRed.registroQueSigueValiendo(
                    previo + actual.filter { !vistos.contains($0) }, lista: porId, inicioDescargaMs: inicio
                )
            }
            return porId
        }.value
        let v = ValidadorLocal(eventId: eventId, lista: mapa, zoneId: zoneId)
        // Se vuelve a leer aquí: lo escaneado mientras tanto ya está en el registro.
        v.aplicar(almacen.registro())
        validador = v
        meta = nueva
    }

    /// Suelta la lista y las claves de la memoria (llegó la hora de borrarlas o se cierra la sesión). No toca los archivos.
    func olvidarLista() {
        validador = nil
        meta = nil
    }

    /// Valida con la lista del teléfono y, si el boleto pasó, lo deja en la cola. `nil` si todavía no hay lista.
    func validar(_ texto: String, modo: ModoPuerta, ahoraMs: Int64, puertaId: String? = nil) -> ValidacionLocal? {
        guard let v = validador else { return nil }
        let resultado = v.validar(texto, modo: modo, ahoraMs: ahoraMs, puertaId: puertaId)
        if let escaneo = resultado.escaneo { almacen.anotar(escaneo) }
        return resultado
    }

    /// Lo que el servidor comprobó con señal queda anotado: si se cae la red, su repetido es «YA ENTRÓ».
    func anotarEnLinea(ticketId: String, accion: AccionPuerta, ahoraMs: Int64, puertaId: String? = nil) {
        guard let v = validador else { return }
        let escaneo = EscaneoLocal.conSenal(ticketId: ticketId, accion: accion, ms: ahoraMs, zoneId: puertaId ?? zoneId)
        almacen.anotarSoloRegistro(escaneo)
        v.aplicar([escaneo])
    }

    func olvidarEntrada(ticketId: String) {
        almacen.olvidarEntrada(ticketId)
        let restante = almacen.registro().last(where: { (e: EscaneoLocal) -> Bool in e.ticketId == ticketId })
        validador?.olvidar(ticketId, restante: restante)
    }

    /// Lo que el personal dejó pasar a mano queda en la cola como cualquier otro pase. `nil` si ya no hay lista.
    func dejarPasar(ticketId: String, firma: String?, ahoraMs: Int64, puertaId: String? = nil) -> ValidacionLocal? {
        guard let v = validador else { return nil }
        let resultado = v.dejarPasar(ticketId: ticketId, firma: firma, ahoraMs: ahoraMs, puertaId: puertaId)
        if let escaneo = resultado.escaneo { almacen.anotar(escaneo) }
        return resultado
    }

    func pendientes() -> Int { almacen.cola().count }

    /// Lo que sigue en la cola, separado en entradas y salidas.
    func conteoDeCola() -> ConteoDeCola { ContadorDentro.contar(almacen.cola()) }

    func conflictos() -> [ConflictoSync] { almacen.conflictos() }

    func descartarConflictos() { almacen.limpiarConflictos() }

    /// Manda la cola al servidor, un lote (máximo 500) por llamada. Cada lote que llega sale de la cola; si uno falla
    /// se para y lo demás queda como estaba, para el siguiente intento.
    func sincronizar(
        enviar: ([EscaneoLocal]) async throws -> ResultadoSync
    ) async -> ResumenSincronia {
        var resumen = ResumenSincronia()
        let cola = almacen.cola()
        if cola.isEmpty { return resumen }
        do {
            for lote in PuertaSinRed.partirEnLotes(cola) {
                let r = try await enviar(lote)
                almacen.quitarDeCola(lote.count)
                almacen.anotarConflictos(r.conflictos)
                resumen.enviados += lote.count
                resumen.aceptados += r.aceptados
                resumen.rechazados += r.rechazados
                resumen.conflictos.append(contentsOf: r.conflictos)
            }
        } catch {
            resumen.error = error
        }
        resumen.pendientes = almacen.cola().count
        return resumen
    }
}
