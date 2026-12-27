import Foundation

// Modelos de la interfaz PUERTA (control de acceso con escáner).
// Cada forma sale de lo que arma el API en `apps/api/src/modules/access/access.service.ts`
// y `taquilla-pos.service.ts` (ver el reporte). Todo se lee con tolerancia: un campo que falte
// o venga en `null` nunca rompe la pantalla.

// MARK: Modo y acción

/// Entrada o salida: lo que se registra con cada lectura (`mode` del API).
enum ModoPuerta: String, CaseIterable, Identifiable, Equatable {
    case entrada = "ENTRY"
    case salida = "EXIT"

    var id: String { rawValue }

    /// Valor que viaja al API en `mode`.
    var api: String { rawValue }

    var etiqueta: String {
        switch self {
        case .entrada: return "Entrada"
        case .salida: return "Salida"
        }
    }

    /// Texto del botón de la búsqueda manual.
    var textoDeAdmision: String {
        switch self {
        case .entrada: return "Dejar pasar"
        case .salida: return "Registrar salida"
        }
    }
}

/// Lo que hizo el servidor con un boleto que sí pasó (`action` de la respuesta).
enum AccionPuerta: Equatable {
    case entrada
    case salida
    case reingreso

    init(api: String?) {
        let texto = (api ?? "").uppercased()
        switch texto {
        case "EXIT": self = .salida
        case "REENTRY": self = .reingreso
        default: self = .entrada
        }
    }

    /// Palabra grande de la pantalla verde.
    var titulo: String {
        switch self {
        case .entrada: return "PASE"
        case .salida: return "SALIDA"
        case .reingreso: return "REINGRESO"
        }
    }
}

// MARK: Boleto leído

/// «Sección A · Fila 3 · Asiento 12», o «Admisión general» si no hay lugar marcado.
///
/// La admisión general no tiene fila ni asiento de verdad: el servidor manda la fila «GENERAL» y un número de asiento corrido
/// («Sección General · Fila GENERAL · Asiento 6»). Eso se lee «Admisión general» (con el nombre de la zona delante si tiene uno,
/// «Cielo 301 · Admisión general»), igual que en el boleto del comprador.
enum PuertaLugar {
    static func texto(seccion: String?, fila: String?, asiento: String?) -> String {
        if esAdmisionGeneral(seccion: seccion, fila: fila, asiento: asiento) {
            if let zona = CompradorBoletosLogica.zonaConNombre(seccion) { return "\(zona) · Admisión general" }
            return "Admisión general"
        }
        var partes: [String] = []
        if let s = limpio(seccion) { partes.append("Sección \(s)") }
        if let f = limpio(fila) { partes.append("Fila \(f)") }
        if let a = limpio(asiento) { partes.append("Asiento \(a)") }
        return partes.isEmpty ? "Admisión general" : partes.joined(separator: " · ")
    }

    /// La fila «GENERAL» la marca; también la sección «General» sola (sin fila ni asiento).
    static func esAdmisionGeneral(seccion: String?, fila: String?, asiento: String?) -> Bool {
        if CompradorBoletosLogica.esFilaDeAdmisionGeneral(fila) { return true }
        return limpio(seccion) != nil && CompradorBoletosLogica.zonaConNombre(seccion) == nil
            && limpio(fila) == nil && limpio(asiento) == nil
    }

    private static func limpio(_ texto: String?) -> String? {
        let valor = texto?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return valor.isEmpty ? nil : valor
    }
}

/// `ticket` de `POST access/scan` y `manual-admit` (`buildTicketPayload` en `access.flow.ts:84`).
struct PuertaBoleto: Decodable, Equatable {
    let codigo: String
    let seccion: String?
    let fila: String?
    let asiento: String?
    /// Título de la función (`eventTitle`).
    let funcion: String?
    /// Titular (`holderName`).
    let titular: String?
    /// «General · Niño».
    let tipo: String?
    /// Tipo de comprador («Niño»); `nil` = general.
    let tipoComprador: String?
    /// Lo que la puerta debe revisar antes de dejar pasar («Credencial INAPAM vigente»).
    let nota: String?
    /// El id del boleto, si el API lo manda (`id` o `ticketId`); sirve para deshacer una entrada. Hoy el escaneo no lo trae.
    let idBoleto: String?

    enum CodingKeys: String, CodingKey {
        case code, section, row, seatNumber, eventTitle, holderName, ticketType, buyerType, doorNote, id, ticketId
    }

    init(
        codigo: String = "", seccion: String? = nil, fila: String? = nil, asiento: String? = nil,
        funcion: String? = nil, titular: String? = nil, tipo: String? = nil,
        tipoComprador: String? = nil, nota: String? = nil, idBoleto: String? = nil
    ) {
        self.codigo = codigo
        self.seccion = seccion
        self.fila = fila
        self.asiento = asiento
        self.funcion = funcion
        self.titular = titular
        self.tipo = tipo
        self.tipoComprador = tipoComprador
        self.nota = nota
        self.idBoleto = idBoleto
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.idBoleto = c.texto(.ticketId) ?? c.texto(.id)
        self.codigo = c.texto(.code) ?? ""
        self.seccion = c.texto(.section)
        self.fila = c.texto(.row)
        self.asiento = c.texto(.seatNumber)
        self.funcion = c.texto(.eventTitle)
        self.titular = c.texto(.holderName)
        self.tipo = c.texto(.ticketType)
        self.tipoComprador = c.texto(.buyerType)
        self.nota = c.texto(.doorNote)
    }

    var lugar: String { PuertaLugar.texto(seccion: seccion, fila: fila, asiento: asiento) }
}

/// Respuesta 2xx de `POST access/scan`: `{ success, action, ticket }`.
struct RespuestaEscaneoPuerta: Decodable {
    let exito: Bool
    let accion: AccionPuerta
    let boleto: PuertaBoleto

    enum CodingKeys: String, CodingKey { case success, action, ticket }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.exito = c.booleano(.success) ?? false
        self.accion = AccionPuerta(api: c.texto(.action))
        self.boleto = c.objeto(.ticket, de: PuertaBoleto.self) ?? PuertaBoleto()
    }
}

// MARK: Funciones (eventos) que se pueden escanear

/// Una función de `GET taquilla/events` (`TaquillaPosService.listPosEvents`). Solo se leen los
/// campos que la puerta necesita; las ofertas y tipos de comprador se ignoran.
struct PuertaFuncion: Identifiable, Hashable, Decodable {
    let id: String
    let titulo: String
    let inicio: String?
    let recinto: String?
    /// La zona horaria del evento (`timezone` o la de su recinto); `nil` = Ciudad de México.
    let zona: String?
    /// El cartel (`image`): quien está en la puerta reconoce la función por su foto antes que por el nombre.
    let imagen: String?

    enum CodingKeys: String, CodingKey { case id, title, startsAt, venue, timezone, image }

    private struct Recinto: Decodable {
        let name: String?
        let timezone: String?
    }

    init(id: String, titulo: String, inicio: String? = nil, recinto: String? = nil, zona: String? = nil, imagen: String? = nil) {
        self.id = id
        self.titulo = titulo
        self.inicio = inicio
        self.recinto = recinto
        self.zona = zona
        self.imagen = imagen
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Función sin id"))
        }
        self.id = id
        self.titulo = c.texto(.title) ?? "Función"
        self.inicio = c.texto(.startsAt)
        self.imagen = c.texto(.image)
        let sede: Recinto? = c.objeto(.venue, de: Recinto.self)
        self.recinto = sede?.name
        let propia: String? = c.texto(.timezone)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let delRecinto: String? = sede?.timezone?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let propia, !propia.isEmpty {
            self.zona = propia
        } else if let delRecinto, !delRecinto.isEmpty {
            self.zona = delRecinto
        } else {
            self.zona = nil
        }
    }

    var fechaInicio: Date { Formato.fecha(inicio) ?? Date.distantFuture }

    /// «sáb 12 dic · 9:00 p. m. · Arena Norte».
    var detalle: String {
        var partes: [String] = []
        if Formato.fecha(inicio) != nil { partes.append(Formato.fechaHoraDelEvento(inicio, zonaId: zona)) }
        if let r = recinto, !r.isEmpty { partes.append(r) }
        return partes.joined(separator: " · ")
    }

    /// Primero lo de hoy: se descartan las que empezaron hace más de 12 h (misma regla que la
    /// taquilla), salvo que no quede ninguna. Orden por fecha de inicio.
    static func paraHoy(_ todas: [PuertaFuncion], ahora: Date = Date()) -> [PuertaFuncion] {
        let ordenadas = todas.sorted { (a: PuertaFuncion, b: PuertaFuncion) -> Bool in
            a.fechaInicio < b.fechaInicio
        }
        let limite = ahora.addingTimeInterval(-12 * 3600)
        let vigentes = ordenadas.filter { (f: PuertaFuncion) -> Bool in f.fechaInicio >= limite }
        return vigentes.isEmpty ? ordenadas : vigentes
    }
}

/// `GET taquilla/events` responde un arreglo. Las funciones dañadas se saltan.
struct ListaFuncionesPuerta: Decodable {
    let funciones: [PuertaFuncion]

    init(from decoder: Decoder) throws {
        var contenedor = try decoder.unkeyedContainer()
        var salida: [PuertaFuncion] = []
        while !contenedor.isAtEnd {
            if let f = try? contenedor.decode(PuertaFuncion.self) {
                salida.append(f)
            } else if (try? contenedor.decode(ElementoDescartadoPuerta.self)) == nil {
                break
            }
        }
        self.funciones = salida
    }
}

/// Sirve para avanzar el cursor sobre un elemento que no se pudo leer.
private struct ElementoDescartadoPuerta: Decodable {
    init(from decoder: Decoder) throws {}
}

// MARK: En vivo

struct PuertaPorPuerta: Identifiable, Equatable, Decodable {
    let zoneId: String?
    let nombre: String
    let entraron: Int
    let salieron: Int
    let dentro: Int
    /// Cuántos rebotaron en esta puerta por ser la equivocada (`wrongGate`). 0 si el API no lo manda.
    let rebotes: Int

    var id: String { zoneId ?? "sin-puerta-\(nombre)" }

    enum CodingKeys: String, CodingKey { case zoneId, name, admitted, exited, inside, wrongGate }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.zoneId = c.texto(.zoneId)
        self.nombre = c.texto(.name) ?? "Puerta"
        self.entraron = c.entero(.admitted) ?? 0
        self.salieron = c.entero(.exited) ?? 0
        self.dentro = c.entero(.inside) ?? 0
        self.rebotes = c.entero(.wrongGate) ?? 0
    }
}

/// Un punto de la gráfica: entradas de un minuto. `indice` 0 es el más viejo; 9, el minuto actual.
struct PuntoMinutoPuerta: Identifiable, Equatable {
    let indice: Int
    let cantidad: Int

    var id: Int { indice }
    /// Texto único por punto, para el eje de la gráfica.
    var etiqueta: String { "m\(indice)" }
}

/// `GET access/events/:id/live` (`AccessService.getLiveStats`, `access.service.ts:707`).
struct PuertaEnVivo: Equatable, Decodable {
    let entraron: Int
    let esperados: Int
    let faltan: Int
    /// `insideNow` tal como lo manda el servidor. OJO: la pantalla NO lo usa: enseña `dentroCoherente` (entraron − salieron)
    /// para que «Adentro ahora» nunca contradiga «han entrado» y «salieron» (capataz R2, PU-07).
    let dentro: Int
    let salieron: Int
    let ultimosDiezMin: Int
    /// Entradas por minuto en los últimos 10 minutos, del más viejo al más nuevo.
    let porMinuto: [Int]
    let porPuerta: [PuertaPorPuerta]
    let actualizado: String?
    /// Rebotes por puerta equivocada de toda la función (`wrongGateTotal`); 0 si el API no lo manda.
    let rebotesPorPuerta: Int

    enum CodingKeys: String, CodingKey {
        case admitted, expected, remaining, insideNow, exited, lastTenMinutes, perMinute, byGate, at, wrongGateTotal
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let entraron = c.entero(.admitted) ?? 0
        let esperados = c.entero(.expected) ?? 0
        self.entraron = entraron
        self.esperados = esperados
        self.faltan = c.entero(.remaining) ?? max(0, esperados - entraron)
        self.dentro = c.entero(.insideNow) ?? 0
        self.salieron = c.entero(.exited) ?? 0
        self.ultimosDiezMin = c.entero(.lastTenMinutes) ?? 0
        self.porMinuto = c.lista(.perMinute, de: Int.self)
        self.porPuerta = c.lista(.byGate, de: PuertaPorPuerta.self)
        self.actualizado = c.texto(.at)
        self.rebotesPorPuerta = c.entero(.wrongGateTotal) ?? 0
    }

    /// Avance de 0 a 1 para el anillo.
    var avance: Double {
        guard esperados > 0 else { return 0 }
        return min(1, max(0, Double(entraron) / Double(esperados)))
    }

    var puntos: [PuntoMinutoPuerta] {
        porMinuto.enumerated().map { PuntoMinutoPuerta(indice: $0.offset, cantidad: max(0, $0.element)) }
    }
}

// MARK: Búsqueda manual

/// `lastScan` de un boleto del lookup: `{ action: "ENTRY" | "EXIT", at, gate }`. Todo opcional: lo que falta se calla, no se inventa.
struct PuertaMovimientoBoleto: Equatable, Decodable {
    enum Tipo: Equatable {
        case entrada
        case salida
    }

    let tipo: Tipo?
    let cuando: Date?
    let puerta: String?

    enum CodingKeys: String, CodingKey { case action, at, gate }

    init(tipo: Tipo?, cuando: Date?, puerta: String?) {
        self.tipo = tipo
        self.cuando = cuando
        self.puerta = puerta
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        switch (c.texto(.action) ?? "").uppercased() {
        case "EXIT": self.tipo = .salida
        case "ENTRY", "REENTRY": self.tipo = .entrada
        default: self.tipo = nil
        }
        self.cuando = Formato.fecha(c.texto(.at))
        self.puerta = c.texto(.gate)
    }
}

/// Un boleto de `GET access/events/:id/lookup` (`AccessService.searchTickets`, `access.service.ts:293`).
struct PuertaBoletoBuscado: Identifiable, Equatable, Decodable {
    let id: String
    let codigo: String
    let titular: String?
    let correo: String?
    let seccion: String?
    let fila: String?
    let asiento: String?
    let estado: String
    let tipo: String?
    let nota: String?
    /// Cuándo y por cuál puerta pasó por primera vez (`enteredAt` y `enteredGate`). OPCIONALES: un API anterior al 19-12-2026
    /// no los manda, y un boleto que no ha entrado trae `null`.
    let entroEn: Date?
    let entroPorPuerta: String?
    /// Su último movimiento (`lastScan`: `{ action, at, gate }`): una entrada, una salida o un reingreso.
    let ultimoMovimiento: PuertaMovimientoBoleto?

    enum CodingKeys: String, CodingKey {
        case id, code, buyerName, buyerEmail, section, row, seatNumber, status
        case holderName, ticketType, doorNote
        case enteredAt, enteredGate, lastScan
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Boleto sin id"))
        }
        self.id = id
        self.codigo = c.texto(.code) ?? ""
        self.titular = c.texto(.holderName) ?? c.texto(.buyerName)
        self.correo = c.texto(.buyerEmail)
        self.seccion = c.texto(.section)
        self.fila = c.texto(.row)
        self.asiento = c.texto(.seatNumber)
        self.estado = c.texto(.status) ?? ""
        self.tipo = c.texto(.ticketType)
        self.nota = c.texto(.doorNote)
        self.entroEn = Formato.fecha(c.texto(.enteredAt))
        self.entroPorPuerta = c.texto(.enteredGate)
        self.ultimoMovimiento = c.objeto(.lastScan, de: PuertaMovimientoBoleto.self)
    }

    var lugar: String { PuertaLugar.texto(seccion: seccion, fila: fila, asiento: asiento) }

    /// Estado del boleto en palabras de la puerta.
    var estadoLegible: String {
        switch estado.uppercased() {
        case "SOLD": return "Sin usar"
        case "USED": return "Ya entró"
        case "RESOLD": return "Revendido"
        default: return "Revisar"
        }
    }

    /// El API compara el nombre escrito con el del titular: sin titular, nunca coincide
    /// (`access.service.ts:362`), así que no se ofrece «Dejar pasar» a mano.
    var puedeConfirmar: Bool { titular != nil }

    /// El nombre ya puesto para confirmar: se corrige solo si su identificación lo escribe distinto.
    var nombreParaConfirmar: String { titular ?? "" }

    /// ¿Este boleto puede pasar en el modo dado? Entrada: solo si no se ha usado. Salida: solo si ya entró.
    func puedePasar(modo: ModoPuerta) -> Bool {
        switch estado.uppercased() {
        case "SOLD": return modo == .entrada
        case "USED": return modo == .salida
        default: return false
        }
    }

    /// Texto del botón: lo que hace si puede pasar y, si no, dice por qué en una palabra.
    func textoDelBoton(modo: ModoPuerta) -> String {
        if puedePasar(modo: modo) { return modo.textoDeAdmision }
        switch estado.uppercased() {
        case "USED": return "Ya entró"
        case "RESOLD": return "Revendido: no pasa"
        case "SOLD": return "Todavía no entra"
        default: return "No válido"
        }
    }
}

/// `{ tickets: [...] }`. Los boletos dañados (sin id) se saltan.
struct PuertaBusqueda: Decodable {
    let boletos: [PuertaBoletoBuscado]

    enum CodingKeys: String, CodingKey { case tickets }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.boletos = c.lista(.tickets, de: PuertaBoletoBuscado.self)
    }
}
