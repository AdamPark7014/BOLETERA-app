import Foundation

// Puerta SIN SEÑAL (gemela de `data/PuertaSinRed.kt` de Android): la lista de boletos de la función se descarga al
// teléfono mientras hay red y, si la señal cae, la puerta sigue validando ahí mismo. Lo escaneado sin red se guarda
// en una cola que se manda al servidor en cuanto vuelve la señal.
//
// QUÉ GARANTIZA LA VALIDACIÓN LOCAL (lo mismo que la taquilla web, `apps/taquilla/lib/manifest.ts`):
//  - Pertenencia: el boleto estaba en la lista de la función al descargarla.
//  - Estado al descargar (S sin usar, U ya usado) y duplicados en ESTE teléfono (entró, salió, volvió a entrar).
//
// QUÉ NO GARANTIZA (y la pantalla lo dice, no lo esconde):
//  - La firma rotativa del QR. La lista del servidor trae id, estado y una huella, pero NO la clave por boleto con la
//    que se firma el QR (el secreto maestro no sale del servidor). Si algún día la lista trae esa clave (campo `k` de
//    cada entrada), `ValidadorLocal` ya la usa con `RotatingTicketCode.sign` (ventana actual y anterior) y entonces SÍ
//    se verifica la firma sin red. Es una decisión de seguridad de Adam.
//  - Cancelaciones o reembolsos posteriores a la descarga.
//  - Duplicados de OTRA puerta que también esté sin señal: aparecen como «conflictos» al sincronizar.
//  - El código escrito a mano: la lista lleva ids de boleto, no los códigos impresos.

// MARK: Lista de la función

struct EntradaManifiesto: Equatable {
    let id: String
    /// `true` = ya estaba usado («U») al descargar la lista.
    let usado: Bool
    /// Huella del servidor: se conserva para conciliar, no se verifica aquí.
    let huella: String
    /// Clave de firma del boleto, si el servidor algún día la entrega (hoy no).
    let claveFirma: String?

    init(id: String, usado: Bool, huella: String, claveFirma: String? = nil) {
        self.id = id
        self.usado = usado
        self.huella = huella
        self.claveFirma = claveFirma
    }
}

struct PaginaManifiesto: Equatable {
    let eventId: String
    let emitido: String?
    let entradas: [EntradaManifiesto]
    let siguiente: String?
    let firma: String
}

/// Lo que se sabe de la lista guardada en el teléfono.
struct MetaManifiesto: Equatable {
    let eventId: String
    let emitido: String?
    let descargadoMs: Int64
    let total: Int
    let completo: Bool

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
        return (try? JSONSerialization.data(withJSONObject: objeto, options: [.sortedKeys])) ?? Data()
    }

    /// Lee con tolerancia: sin `eventId` no hay lista que valga.
    static func deJson(_ datos: Data) -> MetaManifiesto? {
        guard let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let evento = o["eventId"] as? String, !evento.isEmpty else { return nil }
        let ms = (o["descargadoMs"] as? NSNumber)?.int64Value ?? 0
        let total = (o["total"] as? NSNumber)?.intValue ?? 0
        let completo = (o["completo"] as? NSNumber)?.boolValue ?? false
        return MetaManifiesto(
            eventId: evento,
            emitido: textoJsonPuerta(o, "emitido"),
            descargadoMs: ms,
            total: total,
            completo: completo
        )
    }
}

// MARK: Escaneos hechos sin señal

/// Un escaneo validado en el teléfono. `ms` es la hora real del escaneo (el servidor la respeta al sincronizar).
struct EscaneoLocal: Equatable {
    let ms: Int64
    let ticketId: String
    let modo: ModoPuerta
    let zoneId: String?

    init(ms: Int64, ticketId: String, modo: ModoPuerta, zoneId: String? = nil) {
        self.ms = ms
        self.ticketId = ticketId
        self.modo = modo
        self.zoneId = zoneId
    }

    /// Una línea de texto: `ms|ticketId|E|zona`. Los ids de boleto no llevan `|`.
    func enLinea() -> String {
        let letra = modo == .entrada ? "E" : "S"
        return "\(ms)|\(ticketId)|\(letra)|\(zoneId ?? "")"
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
        return EscaneoLocal(ms: ms, ticketId: p[1], modo: modo, zoneId: zona)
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

// MARK: Contratos con el API (lectura y cuerpos)

enum PuertaSinRed {
    /// El servidor exige lotes de máximo 500 escaneos por llamada.
    static let loteMaximo = 500
    /// Una lista de menos de 20 minutos no se vuelve a bajar al cambiar de pestaña o de señal.
    static let vigenciaListaMs: Int64 = 20 * 60_000

    enum Fallo: Error {
        case respuestaInvalida
    }

    /// Hora actual en milisegundos desde 1970.
    static func ahoraMs() -> Int64 {
        Int64((Date().timeIntervalSince1970 * 1000).rounded(.down))
    }

    /// `GET access/events/:id/manifest` → `{ v, eventId, issuedAt, entries:[{id,st,h,k?}], nextCursor, signature }`.
    /// Las entradas sin id se saltan.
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
                claveFirma: textoJsonPuerta(e, "k")
            ))
        }
        return PaginaManifiesto(
            eventId: (raiz["eventId"] as? String) ?? "",
            emitido: textoJsonPuerta(raiz, "issuedAt"),
            entradas: entradas,
            siguiente: textoJsonPuerta(raiz, "nextCursor"),
            firma: (raiz["signature"] as? String) ?? ""
        )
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
    /// ¿Se comprobó la firma del QR sin señal? Hoy no: la lista no trae la clave del boleto.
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

    func validar(_ texto: String, modo: ModoPuerta, ahoraMs: Int64) -> ValidacionLocal {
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

        // Si la lista trae la clave de firma del boleto, la firma del QR sí se comprueba aquí.
        var firmaVerificada = false
        if let clave = entrada.claveFirma {
            if !firmaCorrecta(clave: clave, qr: qr, ahoraMs: ahoraMs) {
                return rechazo(
                    titulo: "QR VENCIDO O FALSO",
                    detalle: "El código venció o fue alterado.",
                    consejo: "Pide que abra su boleto de nuevo en su app.",
                    codigo: qr.ticketId
                )
            }
            firmaVerificada = true
        }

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
            let escaneo = EscaneoLocal(ms: ahoraMs, ticketId: qr.ticketId, modo: .entrada, zoneId: zoneId)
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
            let escaneo = EscaneoLocal(ms: ahoraMs, ticketId: qr.ticketId, modo: .salida, zoneId: zoneId)
            ultimo[qr.ticketId] = escaneo
            return ValidacionLocal(
                resultado: .pase(.salida, boletoSinDatos(qr.ticketId)),
                escaneo: escaneo,
                firmaVerificada: firmaVerificada
            )
        }
    }

    private func rechazo(
        titulo: String, detalle: String, consejo: String?, codigo: String, yaEntro: Bool = false
    ) -> ValidacionLocal {
        ValidacionLocal(
            resultado: .rechazo(RechazoPuerta(
                titulo: titulo,
                detalle: detalle,
                consejo: consejo,
                codigoBoleto: codigo,
                yaEntro: yaEntro,
                reintentable: false,
                sinRed: true
            )),
            escaneo: nil,
            firmaVerificada: false
        )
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

    /// Sin señal no hay nombre ni asiento: solo se sabe el id del boleto.
    private func boletoSinDatos(_ ticketId: String) -> PuertaBoleto {
        PuertaBoleto(codigo: String(ticketId.suffix(8)))
    }
}

// MARK: Archivos en el teléfono

/// Lista y cola de una función, en archivos del almacenamiento privado de la app (Application Support).
/// La lista se escribe de forma atómica (a un archivo temporal que luego se renombra): un corte de luz no deja una
/// lista a medias. La cola y el registro se escriben línea por línea al final del archivo.
final class AlmacenSinRed: @unchecked Sendable {
    let carpeta: URL
    private let candado = NSLock()

    init(carpeta: URL) {
        self.carpeta = carpeta
    }

    /// `Application Support/puerta-sinred/<cuenta>/<función>`.
    static func carpetaDe(usuarioId: String, eventId: String) -> URL {
        let base = (try? FileManager.default.url(
            for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true
        )) ?? FileManager.default.temporaryDirectory
        return base
            .appendingPathComponent("puerta-sinred", isDirectory: true)
            .appendingPathComponent(nombreSeguro(usuarioId), isDirectory: true)
            .appendingPathComponent(nombreSeguro(eventId), isDirectory: true)
    }

    /// Solo letras, números, guion y guion bajo: un id nunca sale de su carpeta.
    static func nombreSeguro(_ texto: String) -> String {
        let limpio = String(texto.filter { (c: Character) -> Bool in c.isLetter || c.isNumber || c == "-" || c == "_" })
        return limpio.isEmpty ? "sin-id" : limpio
    }

    private func archivo(_ nombre: String) -> URL {
        try? FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
        return carpeta.appendingPathComponent(nombre)
    }

    // MARK: Lista

    func guardarLista(_ entradas: [EntradaManifiesto], meta: MetaManifiesto) throws {
        var texto = ""
        texto.reserveCapacity(entradas.count * 64)
        for e in entradas {
            texto += e.id
            texto += "|"
            texto += e.usado ? "U" : "S"
            texto += "|"
            texto += e.huella
            if let clave = e.claveFirma {
                texto += "|"
                texto += clave
            }
            texto += "\n"
        }
        candado.lock()
        defer { candado.unlock() }
        try Data(texto.utf8).write(to: archivo("lista.txt"), options: .atomic)
        try meta.aJson().write(to: archivo("meta.json"), options: .atomic)
    }

    func meta() -> MetaManifiesto? {
        candado.lock()
        defer { candado.unlock() }
        guard let datos = try? Data(contentsOf: archivo("meta.json")) else { return nil }
        return MetaManifiesto.deJson(datos)
    }

    func cargarLista() -> [String: EntradaManifiesto] {
        candado.lock()
        defer { candado.unlock() }
        guard let datos = try? Data(contentsOf: archivo("lista.txt")),
              let texto = String(data: datos, encoding: .utf8) else { return [:] }
        var mapa: [String: EntradaManifiesto] = [:]
        texto.enumerateLines { (linea: String, _: inout Bool) in
            let p = linea.components(separatedBy: "|")
            if p.count >= 2 && !p[0].isEmpty {
                let huella = p.count > 2 ? p[2] : ""
                var clave: String?
                if p.count > 3 && !p[3].trimmingCharacters(in: .whitespaces).isEmpty { clave = p[3] }
                mapa[p[0]] = EntradaManifiesto(id: p[0], usado: p[1] == "U", huella: huella, claveFirma: clave)
            }
        }
        return mapa
    }

    // MARK: Cola y registro

    /// Guarda un escaneo en el registro (para recordar quién está dentro) y en la cola (para mandarlo al servidor).
    func anotar(_ e: EscaneoLocal) {
        let linea = e.enLinea() + "\n"
        candado.lock()
        defer { candado.unlock() }
        agregar(linea, a: "registro.log")
        agregar(linea, a: "cola.log")
    }

    func registro() -> [EscaneoLocal] {
        candado.lock()
        defer { candado.unlock() }
        return leerEscaneos("registro.log")
    }

    func cola() -> [EscaneoLocal] {
        candado.lock()
        defer { candado.unlock() }
        return leerEscaneos("cola.log")
    }

    /// Quita de la cola los primeros `n` escaneos (los que el servidor ya recibió).
    func quitarDeCola(_ n: Int) {
        candado.lock()
        defer { candado.unlock() }
        let resto = Array(leerEscaneos("cola.log").dropFirst(max(0, n)))
        let url = archivo("cola.log")
        if resto.isEmpty {
            try? FileManager.default.removeItem(at: url)
        } else {
            let texto = resto.map { (e: EscaneoLocal) -> String in e.enLinea() + "\n" }.joined()
            try? Data(texto.utf8).write(to: url, options: .atomic)
        }
    }

    /// Tras una lista nueva y una cola vacía, lo escaneado antes ya está en la lista.
    func reiniciarRegistro() {
        candado.lock()
        defer { candado.unlock() }
        try? FileManager.default.removeItem(at: archivo("registro.log"))
    }

    // MARK: Conflictos

    func anotarConflictos(_ conflictos: [ConflictoSync]) {
        if conflictos.isEmpty { return }
        let texto = conflictos.map { (c: ConflictoSync) -> String in
            "\(c.ticketId)|\(c.primerEscaneo ?? "")|\(c.primerEscaneoPor ?? "")\n"
        }.joined()
        candado.lock()
        defer { candado.unlock() }
        agregar(texto, a: "conflictos.log")
    }

    func conflictos() -> [ConflictoSync] {
        candado.lock()
        defer { candado.unlock() }
        guard let datos = try? Data(contentsOf: archivo("conflictos.log")),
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
        candado.lock()
        defer { candado.unlock() }
        try? FileManager.default.removeItem(at: archivo("conflictos.log"))
    }

    // MARK: Interno (siempre con el candado puesto)

    private func agregar(_ texto: String, a nombre: String) {
        guard let datos = texto.data(using: .utf8) else { return }
        let url = archivo(nombre)
        if let manejador = try? FileHandle(forWritingTo: url) {
            _ = try? manejador.seekToEnd()
            try? manejador.write(contentsOf: datos)
            try? manejador.close()
        } else {
            try? datos.write(to: url, options: .atomic)
        }
    }

    private func leerEscaneos(_ nombre: String) -> [EscaneoLocal] {
        guard let datos = try? Data(contentsOf: archivo(nombre)),
              let texto = String(data: datos, encoding: .utf8) else { return [] }
        var salida: [EscaneoLocal] = []
        texto.enumerateLines { (linea: String, _: inout Bool) in
            if let e = EscaneoLocal.deLinea(linea) { salida.append(e) }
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
        var conflictos: [ConflictoSync]
    }

    private struct Lectura: Sendable {
        var meta: MetaManifiesto?
        var lista: [String: EntradaManifiesto]
        var registro: [EscaneoLocal]
        var pendientes: Int
        var conflictos: [ConflictoSync]
    }

    /// Carga lo guardado (la lista puede ser grande: se lee fuera de la pantalla).
    func cargarDeDisco() async -> EstadoDeDisco {
        let almacen = self.almacen
        let evento = self.eventId
        let lectura = await Task.detached(priority: .userInitiated) { () -> Lectura in
            let guardada = almacen.meta()
            if let m = guardada, m.eventId == evento {
                return Lectura(
                    meta: m,
                    lista: almacen.cargarLista(),
                    registro: almacen.registro(),
                    pendientes: almacen.cola().count,
                    conflictos: almacen.conflictos()
                )
            }
            return Lectura(
                meta: nil, lista: [:], registro: [],
                pendientes: almacen.cola().count, conflictos: almacen.conflictos()
            )
        }.value
        if let m = lectura.meta {
            let v = ValidadorLocal(eventId: eventId, lista: lectura.lista, zoneId: zoneId)
            v.aplicar(lectura.registro)
            validador = v
            meta = m
        }
        return EstadoDeDisco(meta: lectura.meta, pendientes: lectura.pendientes, conflictos: lectura.conflictos)
    }

    /// Guarda una lista recién descargada y empieza a validar con ella. Solo se llama con la cola vacía: lo escaneado
    /// antes ya está en la lista nueva, así que el registro se reinicia.
    func instalarLista(_ entradas: [EntradaManifiesto], meta nueva: MetaManifiesto) async throws {
        let almacen = self.almacen
        try await Task.detached(priority: .utility) { () throws -> Void in
            try almacen.guardarLista(entradas, meta: nueva)
            almacen.reiniciarRegistro()
        }.value
        var mapa: [String: EntradaManifiesto] = [:]
        mapa.reserveCapacity(entradas.count)
        for e in entradas { mapa[e.id] = e }
        validador = ValidadorLocal(eventId: eventId, lista: mapa, zoneId: zoneId)
        meta = nueva
    }

    /// Valida con la lista del teléfono y, si el boleto pasó, lo deja en la cola. `nil` si todavía no hay lista.
    func validar(_ texto: String, modo: ModoPuerta, ahoraMs: Int64) -> ValidacionLocal? {
        guard let v = validador else { return nil }
        let resultado = v.validar(texto, modo: modo, ahoraMs: ahoraMs)
        if let escaneo = resultado.escaneo { almacen.anotar(escaneo) }
        return resultado
    }

    func pendientes() -> Int { almacen.cola().count }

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
