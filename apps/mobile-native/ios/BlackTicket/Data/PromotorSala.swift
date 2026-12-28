import Foundation
import Observation

// Promotor · «Sala» y «Accesos» en el iPhone (paridad con Android, 1adee606: `data/PromotorSala.kt`).
//
//  · Sala: los hilos de soporte con Black Ticket de UN evento. Se leen, se responde, se abre uno nuevo y quien puede marca
//    «Resuelto» o «Reabrir». El servidor decide qué hilos ve cada quien (círculo); aquí solo se pinta.
//  · Accesos: las cuentas de la organización por sucursal. Se deshabilitan o habilitan y se les pide contraseña nueva.
//
// NO se porta (sigue en la web, igual que en Android): gestionar un hilo (estado, a quién se lo ven, responsable, prioridad), resumen
// con IA, protocolos con pasos, notas internas, «Ver contraseña» de la bóveda (pide la contraseña de quien administra), crear
// sucursales y accesos en lote con IA y el correo de recuperación. La regla de negocio vive en el API (`client-hub`, abierto al
// promotor con `@PromoterPortal`: lo que no le toca responde 404).
//
// Esta capa no dibuja nada: modelos, lectura del JSON, reglas y llamadas. `UI/Promotor/PromotorSalaView.swift` solo pinta.

struct SalaHilo: Equatable, Identifiable {
    let id: String
    let titulo: String
    let tema: String
    let prioridad: String
    let estado: String
    let ultimoMensaje: String
    let teToca: Bool
    let responsable: String?
    let puedeEscribir: Bool

    var resuelto: Bool { estado == "RESUELTO" }
}

struct SalaResumen: Equatable {
    let abiertos: Int
    let urgentes: Int
    let teToca: Int
    let resueltos: Int
}

struct SalaDelEvento: Equatable {
    let eventoId: String
    let evento: String
    let puedeAbrirHilos: Bool
    /// Con quién se puede compartir un hilo nuevo; vacío para quien es del cliente (el promotor): ahí no se elige.
    let comparticiones: [String]
    let resumen: SalaResumen
    let hilos: [SalaHilo]
}

/// Una conversación de cualquier evento que espera al equipo (`client-hub/inbox`).
struct SalaPendiente: Equatable, Identifiable {
    let hilo: SalaHilo
    let evento: String
    var id: String { hilo.id }
}

struct SalaMensaje: Equatable, Identifiable {
    let id: String
    /// `USER`, `SYSTEM` o `AI`.
    let tipo: String
    let texto: String
    let interno: Bool
    let autor: String?
    let circulo: String?
    let mio: Bool
    let creado: String
}

struct SalaHiloAbierto: Equatable {
    let hilo: SalaHilo
    let mensajes: [SalaMensaje]
    let puedeResponder: Bool
    let puedeCambiarEstado: Bool
}

struct SalaCuenta: Equatable, Identifiable {
    let id: String
    let nombre: String
    let tipo: String
    /// `PUNTO` (una taquilla, una puerta) o `PERSONA`.
    let clase: String
    let sucursal: String?
    let usuario: String
    let correo: String?
    let activa: Bool
    let ultimoAcceso: String?
    let enBoveda: Bool
}

/// Lo que contestó «contraseña nueva»: se mandó un enlace al correo, o quedó en la bóveda de quien administra.
struct SalaContrasenaNueva: Equatable {
    let enviada: Bool
}

// MARK: Lectura del JSON

/// Lee las respuestas de `client-hub` sin exigir todos los campos: lo que falta queda vacío, no tira la pantalla.
enum SalaJson {

    static func sala(_ datos: Data) throws -> SalaDelEvento {
        let o: [String: Any] = try objeto(datos)
        let evento: [String: Any]? = o["event"] as? [String: Any]
        let yo: [String: Any]? = o["me"] as? [String: Any]
        let brief: [String: Any]? = o["brief"] as? [String: Any]
        let hilos: [[String: Any]] = (o["threads"] as? [[String: Any]]) ?? []
        let opciones: [Any] = (yo?["shareChoices"] as? [Any]) ?? []
        var comparticiones: [String] = []
        for opcion in opciones {
            if let t = opcion as? String, !t.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { comparticiones.append(t) }
        }
        var lista: [SalaHilo] = []
        for h in hilos {
            let hilo: SalaHilo = self.hilo(h)
            if !hilo.id.isEmpty { lista.append(hilo) }
        }
        return SalaDelEvento(
            eventoId: texto(evento, "id"),
            evento: texto(evento, "title"),
            puedeAbrirHilos: booleano(yo, "canStartThreads", false),
            comparticiones: comparticiones,
            resumen: SalaResumen(
                abiertos: entero(brief, "open"),
                urgentes: entero(brief, "urgent"),
                teToca: entero(brief, "waitingOnYou"),
                resueltos: entero(brief, "resolved")),
            hilos: lista)
    }

    static func pendientes(_ datos: Data) throws -> [SalaPendiente] {
        let o: [String: Any] = try objeto(datos)
        let items: [[String: Any]] = (o["items"] as? [[String: Any]]) ?? []
        return items
            .map { (i: [String: Any]) -> SalaPendiente in SalaPendiente(hilo: hilo(i), evento: texto(i, "eventTitle")) }
            .filter { (p: SalaPendiente) -> Bool in !p.id.isEmpty }
    }

    static func hiloAbierto(_ datos: Data) throws -> SalaHiloAbierto {
        let o: [String: Any] = try objeto(datos)
        let yo: [String: Any]? = o["me"] as? [String: Any]
        let mensajes: [[String: Any]] = (o["messages"] as? [[String: Any]]) ?? []
        var salida: [SalaMensaje] = []
        for m in mensajes {
            salida.append(SalaMensaje(
                id: texto(m, "id"),
                tipo: textoONulo(m, "kind") ?? "USER",
                texto: texto(m, "body"),
                interno: booleano(m, "internal", false),
                autor: textoONulo(m, "author"),
                circulo: textoONulo(m, "authorCircle"),
                mio: booleano(m, "mine", false),
                creado: texto(m, "createdAt")))
        }
        return SalaHiloAbierto(
            hilo: hilo(o),
            mensajes: salida,
            puedeResponder: booleano(yo, "canPost", false),
            puedeCambiarEstado: booleano(yo, "canSetStatus", false))
    }

    static func cuentas(_ datos: Data) throws -> [SalaCuenta] {
        guard let lista = try JSONSerialization.jsonObject(with: datos) as? [[String: Any]] else { throw formaInesperada(datos) }
        var salida: [SalaCuenta] = []
        for o in lista {
            let id: String = texto(o, "id")
            if id.isEmpty { continue }
            salida.append(SalaCuenta(
                id: id,
                nombre: textoONulo(o, "label") ?? texto(o, "username"),
                tipo: texto(o, "type"),
                clase: textoONulo(o, "kind") ?? "PERSONA",
                sucursal: textoONulo(o, "branch"),
                usuario: texto(o, "username"),
                correo: textoONulo(o, "email"),
                activa: booleano(o, "active", true),
                ultimoAcceso: textoONulo(o, "lastLogin"),
                enBoveda: booleano(o, "inVault", false)))
        }
        return salida
    }

    static func contrasenaNueva(_ datos: Data) -> SalaContrasenaNueva {
        let o: [String: Any]? = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any]
        return SalaContrasenaNueva(enviada: booleano(o, "sent", false))
    }

    // MARK: Piezas

    private static func hilo(_ o: [String: Any]) -> SalaHilo {
        SalaHilo(
            id: texto(o, "id"),
            titulo: texto(o, "title"),
            tema: texto(o, "topic"),
            prioridad: textoONulo(o, "priority") ?? "NORMAL",
            estado: textoONulo(o, "status") ?? "ABIERTO",
            ultimoMensaje: textoONulo(o, "lastMessageAt") ?? texto(o, "createdAt"),
            teToca: booleano(o, "waitingOnYou", false),
            responsable: textoONulo(o, "assignee"),
            puedeEscribir: booleano(o, "canPost", false))
    }

    private static func objeto(_ datos: Data) throws -> [String: Any] {
        guard let o = try JSONSerialization.jsonObject(with: datos) as? [String: Any] else { throw formaInesperada(datos) }
        return o
    }

    private static func formaInesperada(_ datos: Data) -> ApiError {
        ApiError(
            codigo: 502,
            mensaje: "El servidor respondió algo que la app no entiende. Actualiza la app e inténtalo de nuevo.",
            mensajeServidor: nil, razon: "RESPUESTA_INVALIDA", codigoError: nil, reintentarEnSegundos: nil, cuerpo: datos)
    }

    /// El texto de un campo, sin espacios sobrantes; `nil` si falta, es `null` o queda vacío.
    private static func textoONulo(_ o: [String: Any]?, _ clave: String) -> String? {
        guard let valor = o?[clave], !(valor is NSNull) else { return nil }
        let t: String
        if let s = valor as? String {
            t = s
        } else if let n = valor as? NSNumber {
            t = n.stringValue
        } else {
            return nil
        }
        let limpio: String = t.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.isEmpty || limpio == "null" ? nil : limpio
    }

    private static func texto(_ o: [String: Any]?, _ clave: String) -> String { textoONulo(o, clave) ?? "" }

    private static func booleano(_ o: [String: Any]?, _ clave: String, _ porOmision: Bool) -> Bool {
        if let b = o?[clave] as? Bool { return b }
        return porOmision
    }

    private static func entero(_ o: [String: Any]?, _ clave: String) -> Int {
        if let n = o?[clave] as? NSNumber { return n.intValue }
        return 0
    }
}

// MARK: Reglas (probadas sin pantalla)

enum SalaLogica {
    static let textoMinimo = 2
    static let textoMaximo = 4000
    static let sinSucursal = "Sin sucursal"

    static let sinHilos = "Todavía no hay conversaciones"
    static let sinHilosTexto = "Cuando necesites algo de Black Ticket, abre una conversación y el equipo te contesta aquí."
    static let sinResueltos = "Todavía no hay conversaciones resueltas"
    static let sinResueltosTexto = "Las que se cierren aparecen aquí."
    static let sinCuentas = "Sin accesos todavía"
    static let sinCuentasTexto = "Black Ticket crea las sucursales y los accesos de tu organización. Si falta alguno, escríbele desde Sala."
    static let sinRespuestas = "Esta conversación ya no admite respuestas."

    static func etiquetaDeTema(_ t: String) -> String {
        switch t.uppercased() {
        case "AVANCE": return "Avance"
        case "INCIDENCIA": return "Incidencia"
        case "PREGUNTA": return "Pregunta"
        case "PAGOS": return "Pagos"
        case "ACCESO": return "Acceso"
        case "AVISO": return "Aviso"
        default: return ""
        }
    }

    static func etiquetaDePrioridad(_ p: String) -> String {
        switch p.uppercased() {
        case "URGENTE": return "Urgente"
        case "ALTA": return "Alta"
        case "BAJA": return "Baja"
        default: return ""
        }
    }

    static func etiquetaDeCirculo(_ c: String?) -> String {
        switch (c ?? "").uppercased() {
        case "DIRECCION": return "Dirección"
        case "CUENTA": return "Black Ticket"
        case "CLIENTE": return "Cliente"
        case "CAMPO": return "Campo"
        default: return ""
        }
    }

    static func etiquetaDeTipoDeCuenta(_ t: String) -> String {
        switch t.uppercased() {
        case "SUCURSAL": return "Sucursal"
        case "PUNTO_DE_VENTA": return "Punto de venta"
        case "TAQUILLA": return "Taquilla"
        case "PUERTA": return "Puerta"
        case "STAFF": return "Staff"
        case "ADMIN_CLIENTE": return "Administrador"
        default: return t
        }
    }

    /// «Abierto», «En atención» o «Resuelto».
    static func etiquetaDeEstado(_ h: SalaHilo) -> String {
        if h.resuelto { return "Resuelto" }
        return h.estado == "EN_ATENCION" ? "En atención" : "Abierto"
    }

    /// Las que le tocan primero (esperan su respuesta), luego las urgentes y luego las más recientes.
    static func hilosVisibles(_ hilos: [SalaHilo], resueltos: Bool) -> [SalaHilo] {
        hilos.filter { (h: SalaHilo) -> Bool in h.resuelto == resueltos }
            .sorted { (a: SalaHilo, b: SalaHilo) -> Bool in
                if a.teToca != b.teToca { return a.teToca }
                let aUrgente: Bool = a.prioridad == "URGENTE"
                let bUrgente: Bool = b.prioridad == "URGENTE"
                if aUrgente != bUrgente { return aUrgente }
                return a.ultimoMensaje > b.ultimoMensaje
            }
    }

    /// «3 abiertas · 1 te toca · 2 urgentes».
    static func resumenDeSala(_ r: SalaResumen) -> String {
        var partes: [String] = []
        partes.append(r.abiertos == 1 ? "1 abierta" : "\(r.abiertos) abiertas")
        if r.teToca > 0 { partes.append("\(r.teToca) te \(r.teToca == 1 ? "toca" : "tocan")") }
        if r.urgentes > 0 { partes.append(r.urgentes == 1 ? "1 urgente" : "\(r.urgentes) urgentes") }
        return partes.joined(separator: " · ")
    }

    static func puedeEnviar(_ texto: String) -> Bool {
        texto.trimmingCharacters(in: .whitespacesAndNewlines).count >= textoMinimo && texto.count <= textoMaximo
    }

    /// ¿Hay algo escrito que se perdería al cerrar? Un texto en blanco no cuenta.
    static func hayTextoSinEnviar(_ texto: String) -> Bool {
        !texto.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// Mensaje nuevo en un hilo.
    static func cuerpoDeMensaje(_ texto: String) -> [String: Any] {
        ["body": texto.trimmingCharacters(in: .whitespacesAndNewlines)]
    }

    /// Hilo nuevo. Quien es del cliente no elige con quién se comparte (el servidor lo decide); quien sí puede, lo abre «Solo equipo» y
    /// con respuestas, igual que la web.
    static func cuerpoDeHiloNuevo(_ texto: String, comparticiones: [String]) -> [String: Any] {
        var o: [String: Any] = ["body": texto.trimmingCharacters(in: .whitespacesAndNewlines)]
        if !comparticiones.isEmpty {
            o["share"] = "EQUIPO"
            o["allowReplies"] = true
        }
        return o
    }

    static func cuerpoDeEstado(resuelto: Bool) -> [String: Any] {
        ["status": resuelto ? "RESUELTO" : "ABIERTO"]
    }

    /// «Incidencia · Urgente · En atención · sáb 12 dic · 9:00 p. m.»: solo lo que el servidor dijo (sin tema ni prioridad
    /// inventados). `fecha` ya viene en palabras, o `nil` para no ponerla.
    static func subtituloDeHilo(_ h: SalaHilo, fecha: String?) -> String {
        [etiquetaDeTema(h.tema), etiquetaDePrioridad(h.prioridad), etiquetaDeEstado(h), fecha ?? ""]
            .filter { (t: String) -> Bool in !t.isEmpty }
            .joined(separator: " · ")
    }

    /// Quién escribió y de qué círculo («Black Ticket»); «Tú» para lo propio.
    static func autorDe(_ m: SalaMensaje) -> String {
        if m.mio { return "Tú" }
        let nombre: String = m.autor ?? "Alguien"
        let circulo: String = etiquetaDeCirculo(m.circulo)
        return circulo.isEmpty ? nombre : "\(nombre) · \(circulo)"
    }

    /// Los avisos del sistema y de la IA no son un globo de conversación.
    static func esMensajeDePersona(_ m: SalaMensaje) -> Bool { m.tipo.uppercased() == "USER" }

    /// Los mensajes internos del equipo de Black Ticket no se enseñan al cliente.
    static func mensajesVisibles(_ mensajes: [SalaMensaje]) -> [SalaMensaje] {
        mensajes.filter { (m: SalaMensaje) -> Bool in !m.interno }
    }

    /// Cuentas por sucursal, en el orden en que llegan; la búsqueda mira nombre, usuario y sucursal.
    static func cuentasPorSucursal(_ cuentas: [SalaCuenta], consulta: String) -> [(sucursal: String, cuentas: [SalaCuenta])] {
        let q: String = consulta.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        var orden: [String] = []
        var grupos: [String: [SalaCuenta]] = [:]
        for c in cuentas {
            if !q.isEmpty,
               !(c.nombre.lowercased().contains(q) || c.usuario.lowercased().contains(q) || (c.sucursal ?? "").lowercased().contains(q)) {
                continue
            }
            let clave: String = c.sucursal ?? sinSucursal
            if grupos[clave] == nil {
                grupos[clave] = []
                orden.append(clave)
            }
            grupos[clave]?.append(c)
        }
        return orden.map { (s: String) -> (sucursal: String, cuentas: [SalaCuenta]) in (sucursal: s, cuentas: grupos[s] ?? []) }
    }

    /// «Taquilla · Punto · Activa».
    static func etiquetaDeCuenta(_ c: SalaCuenta) -> String {
        [etiquetaDeTipoDeCuenta(c.tipo), c.clase == "PUNTO" ? "Punto" : "Persona", c.activa ? "Activa" : "Deshabilitada"]
            .filter { (t: String) -> Bool in !t.isEmpty }
            .joined(separator: " · ")
    }

    /// El botón de contraseña: un punto (taquilla, puerta) recibe una nueva; una persona, un enlace a su correo.
    static func textoDeContrasena(_ c: SalaCuenta) -> String { c.clase == "PUNTO" ? "Contraseña nueva" : "Enviar enlace" }

    static func avisoDeContrasena(_ c: SalaCuenta, _ r: SalaContrasenaNueva) -> String {
        r.enviada
            ? "Enviamos el enlace a \(c.correo ?? "su correo")."
            : "\(c.nombre): la contraseña nueva quedó en la bóveda de Black Ticket."
    }

    static func avisoDeActiva(_ c: SalaCuenta, ahoraActiva: Bool) -> String {
        "\(c.nombre): \(ahoraActiva ? "habilitada" : "deshabilitada")."
    }

    static func preguntaDeContrasena(_ c: SalaCuenta) -> String {
        c.clase == "PUNTO" ? "¿Cambiar la contraseña de \(c.nombre)?" : "¿Enviar el enlace de contraseña a \(c.nombre)?"
    }

    static func detalleDeContrasena(_ c: SalaCuenta) -> String {
        c.clase == "PUNTO"
            ? "La contraseña de ahora deja de servir en cuanto se cambie. Quien la usa necesitará la nueva."
            : "Le llega un enlace a \(c.correo ?? "su correo") para elegir una contraseña nueva."
    }

    /// «3 cuentas · 1 deshabilitada».
    static func resumenDeCuentas(_ cuentas: [SalaCuenta]) -> String {
        let apagadas: Int = cuentas.filter { (c: SalaCuenta) -> Bool in !c.activa }.count
        var t: String = cuentas.count == 1 ? "1 cuenta" : "\(cuentas.count) cuentas"
        if apagadas > 0 { t += " · \(apagadas) deshabilitada\(apagadas == 1 ? "" : "s")" }
        return t
    }
}

// MARK: Llamadas

/// `client-hub` del portal del promotor. El servidor filtra por círculo y por cliente: lo que no le toca responde 404.
struct PromotorSalaServicio {
    let api: ApiClient

    init(api: ApiClient) {
        self.api = api
    }

    func sala(eventoId: String) async throws -> SalaDelEvento {
        try SalaJson.sala(await api.get("client-hub/events/\(PromotorRutas.segmento(eventoId))/room"))
    }

    func pendientes() async throws -> [SalaPendiente] {
        try SalaJson.pendientes(await api.get("client-hub/inbox"))
    }

    func hilo(id: String) async throws -> SalaHiloAbierto {
        try SalaJson.hiloAbierto(await api.get("client-hub/threads/\(PromotorRutas.segmento(id))"))
    }

    func abrirHilo(eventoId: String, texto: String, comparticiones: [String]) async throws -> SalaHiloAbierto {
        let datos: Data = try await api.post(
            "client-hub/events/\(PromotorRutas.segmento(eventoId))/room/threads",
            json: SalaLogica.cuerpoDeHiloNuevo(texto, comparticiones: comparticiones),
            reintentar503: false)
        return try SalaJson.hiloAbierto(datos)
    }

    func responder(hiloId: String, texto: String) async throws -> SalaHiloAbierto {
        let datos: Data = try await api.post(
            "client-hub/threads/\(PromotorRutas.segmento(hiloId))/messages",
            json: SalaLogica.cuerpoDeMensaje(texto),
            reintentar503: false)
        return try SalaJson.hiloAbierto(datos)
    }

    func marcarResuelto(hiloId: String, resuelto: Bool) async throws -> SalaHiloAbierto {
        let datos: Data = try await api.patch(
            "client-hub/threads/\(PromotorRutas.segmento(hiloId))",
            json: SalaLogica.cuerpoDeEstado(resuelto: resuelto))
        return try SalaJson.hiloAbierto(datos)
    }

    func cuentas() async throws -> [SalaCuenta] {
        try SalaJson.cuentas(await api.get("client-hub/accounts/mine"))
    }

    func cambiarActiva(cuentaId: String, activa: Bool) async throws {
        _ = try await api.patch("client-hub/accounts/\(PromotorRutas.segmento(cuentaId))", json: ["active": activa])
    }

    func contrasenaNueva(cuentaId: String) async throws -> SalaContrasenaNueva {
        let datos: Data = try await api.post(
            "client-hub/accounts/\(PromotorRutas.segmento(cuentaId))/password", json: [:], reintentar503: false)
        return SalaJson.contrasenaNueva(datos)
    }
}

// MARK: Estado de las hojas

/// Sala de un evento: la lista de conversaciones, la que está abierta y lo que se está enviando. Sin pantalla: la hoja solo
/// pinta lo que dice y llama a estas funciones.
@MainActor
@Observable
final class PromotorSalaModelo {
    var sala: EstadoCarga<SalaDelEvento> = .inicial
    private(set) var hilo: SalaHiloAbierto?
    private(set) var abriendoHilo = false
    private(set) var enviando = false
    var mensaje: MensajeHoja?

    /// Cuántas veces se leyó la sala; una respuesta que llega tarde de otro evento no pisa la de ahora.
    @ObservationIgnored private var generacion = 0

    func cargar(api: ApiClient, eventoId: String, silencioso: Bool = false) async {
        generacion += 1
        let mia: Int = generacion
        if !silencioso || sala.valor == nil { sala = .cargando }
        do {
            let datos: SalaDelEvento = try await PromotorSalaServicio(api: api).sala(eventoId: eventoId)
            guard mia == generacion else { return }
            sala = .listo(datos)
        } catch {
            if esCancelacion(error) { return }
            guard mia == generacion else { return }
            // Una lectura de fondo que falla no tira lo que ya se ve.
            if silencioso, sala.valor != nil { return }
            sala = EstadoCarga<SalaDelEvento>.desde(error)
        }
    }

    func abrir(api: ApiClient, hiloId: String) async {
        abriendoHilo = true
        defer { abriendoHilo = false }
        do {
            hilo = try await PromotorSalaServicio(api: api).hilo(id: hiloId)
        } catch {
            if esCancelacion(error) { return }
            mensaje = MensajeHoja.error(mensajeDe(error), titulo: "No se pudo abrir la conversación")
        }
    }

    /// Lee otra vez la conversación abierta, sin avisar si falla (la lectura de cada pocos segundos).
    func refrescarHilo(api: ApiClient) async {
        guard let id = hilo?.hilo.id, !enviando else { return }
        if let nuevo = try? await PromotorSalaServicio(api: api).hilo(id: id), nuevo.hilo.id == hilo?.hilo.id {
            hilo = nuevo
        }
    }

    func cerrarHilo() { hilo = nil }

    /// Responde en la conversación abierta. `true` si el servidor la recibió.
    func responder(api: ApiClient, texto: String) async -> Bool {
        guard let id = hilo?.hilo.id, !enviando, SalaLogica.puedeEnviar(texto) else { return false }
        enviando = true
        defer { enviando = false }
        do {
            hilo = try await PromotorSalaServicio(api: api).responder(hiloId: id, texto: texto)
            Haptica.exito()
            return true
        } catch {
            if esCancelacion(error) { return false }
            Haptica.error()
            mensaje = MensajeHoja.error(mensajeDe(error), titulo: "No se envió el mensaje")
            return false
        }
    }

    /// Abre una conversación nueva en el evento. `true` si quedó creada (y queda abierta).
    func abrirNueva(api: ApiClient, eventoId: String, texto: String) async -> Bool {
        guard !enviando, SalaLogica.puedeEnviar(texto) else { return false }
        let comparticiones: [String] = sala.valor?.comparticiones ?? []
        enviando = true
        defer { enviando = false }
        do {
            hilo = try await PromotorSalaServicio(api: api).abrirHilo(
                eventoId: eventoId, texto: texto, comparticiones: comparticiones)
            Haptica.exito()
            return true
        } catch {
            if esCancelacion(error) { return false }
            Haptica.error()
            mensaje = MensajeHoja.error(mensajeDe(error), titulo: "No se abrió la conversación")
            return false
        }
    }

    func marcar(api: ApiClient, resuelto: Bool) async {
        guard let id = hilo?.hilo.id, !enviando else { return }
        enviando = true
        defer { enviando = false }
        do {
            hilo = try await PromotorSalaServicio(api: api).marcarResuelto(hiloId: id, resuelto: resuelto)
            Haptica.exito()
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            mensaje = MensajeHoja.error(
                mensajeDe(error), titulo: resuelto ? "No se pudo marcar como resuelta" : "No se pudo reabrir")
        }
    }
}

/// Accesos de la organización: leer, deshabilitar o habilitar y pedir contraseña nueva.
@MainActor
@Observable
final class PromotorAccesosModelo {
    var cuentas: EstadoCarga<[SalaCuenta]> = .inicial
    private(set) var enCurso: String?
    var mensaje: MensajeHoja?

    func cargar(api: ApiClient) async {
        if cuentas.valor == nil { cuentas = .cargando }
        do {
            cuentas = .listo(try await PromotorSalaServicio(api: api).cuentas())
        } catch {
            if esCancelacion(error) { return }
            if cuentas.valor != nil {
                mensaje = MensajeHoja.error(mensajeDe(error), titulo: "No se pudo actualizar la lista")
            } else {
                cuentas = EstadoCarga<[SalaCuenta]>.desde(error)
            }
        }
    }

    func cambiarActiva(api: ApiClient, cuenta: SalaCuenta, activa: Bool) async {
        guard enCurso == nil else { return }
        enCurso = cuenta.id
        defer { enCurso = nil }
        do {
            try await PromotorSalaServicio(api: api).cambiarActiva(cuentaId: cuenta.id, activa: activa)
            Haptica.exito()
            mensaje = MensajeHoja.exito(SalaLogica.avisoDeActiva(cuenta, ahoraActiva: activa))
            await cargar(api: api)
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            mensaje = MensajeHoja.error(
                mensajeDe(error), titulo: activa ? "No se pudo habilitar" : "No se pudo deshabilitar")
        }
    }

    func contrasenaNueva(api: ApiClient, cuenta: SalaCuenta) async {
        guard enCurso == nil else { return }
        enCurso = cuenta.id
        defer { enCurso = nil }
        do {
            let r: SalaContrasenaNueva = try await PromotorSalaServicio(api: api).contrasenaNueva(cuentaId: cuenta.id)
            Haptica.exito()
            mensaje = MensajeHoja.exito(SalaLogica.textoDeContrasena(cuenta), detalle: SalaLogica.avisoDeContrasena(cuenta, r))
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            mensaje = MensajeHoja.error(mensajeDe(error), titulo: "No se pudo pedir la contraseña")
        }
    }
}
