import Foundation

// Lógica pura de la PUERTA: veredictos, traducción de errores del API a palabras claras,
// anti-rebote del lector, cuerpos de las peticiones y preferencias del equipo.
// Nada aquí toca la interfaz ni el reloj del sistema (todo recibe «ahora»), para poder probarlo.

// MARK: Veredicto

enum TipoAvisoPuerta: Equatable {
    case sinSenal
    case sesionVencida
    case sinPermiso
    case otro
}

/// El boleto NO pasa y se explica por qué.
struct RechazoPuerta: Equatable {
    var titulo: String
    var detalle: String
    var consejo: String? = nil
    var codigoBoleto: String? = nil
    var yaEntro = false
    /// Falla que se corrige en la misma pantalla (el nombre escrito no coincide): la hoja no se cierra.
    var reintentable = false
    /// Se decidió en el teléfono con la lista descargada (no hubo señal), no en el servidor.
    var sinRed = false
    /// «YA ENTRÓ»: cuándo se escaneó por primera vez (ms desde 1970) y por qué puerta (`firstScanZoneId`). Sin dato, `nil`.
    var primeraMs: Int64? = nil
    var primeraPuertaId: String? = nil
    /// De quién es el boleto y dónde se sienta (`ticket` del cuerpo del rechazo: «YA ENTRÓ» y «PUERTA INCORRECTA»). Opcional: si el
    /// servidor no lo manda, el rechazo se ve como siempre.
    var boleto: PuertaBoleto? = nil
    /// «Dejar pasar a mano» se ofrece cuando no es `nil`.
    var decidir: DecisionPersonal? = nil
}

/// Un «revisa» que resuelve una persona: la puerta no deja pasar sola, pero quien está ahí puede hacerlo.
enum DecisionPersonal: Equatable {
    /// Sin señal: se anota en el teléfono como «dejado pasar a mano» y sube al volver la señal.
    case sinRed(ticketId: String, firma: String?)
    /// En línea: se vuelve a mandar el mismo código, ya confirmado.
    case enLinea
}

/// La falla no es del boleto (sin señal, sin permiso, servidor ocupado): no se marcó nada.
struct AvisoPuerta: Equatable {
    var titulo: String
    var detalle: String
    var tipo: TipoAvisoPuerta
}

enum ResultadoPuerta: Equatable {
    /// El servidor dijo que pasa (entrada, salida o reingreso).
    case pase(AccionPuerta, PuertaBoleto)
    case rechazo(RechazoPuerta)
    case aviso(AvisoPuerta)

    /// Cuánto se queda la hoja si nadie la toca: un pase limpio 1.5 s (4 s si trae algo que revisar). Un RECHAZO y un
    /// AVISO no se cierran solos (`nil`): se quedan hasta que la persona de la puerta los toca, para que nunca se
    /// pase de largo (capataz, ronda 1, hallazgo 14; ronda 2, PU-16).
    var segundosVisible: Double? {
        switch self {
        case .pase(_, let boleto):
            let hayNota = !(boleto.nota ?? "").isEmpty
            return hayNota ? ReglasPuerta.segundosPaseConAviso : ReglasPuerta.segundosPaseLimpio
        case .aviso:
            return nil
        case .rechazo:
            return nil
        }
    }

    /// Lo que lee VoiceOver al aparecer el veredicto.
    var textoParaVoz: String {
        switch self {
        case .pase(let accion, let boleto):
            return "\(accion.titulo). \(boleto.titular ?? "Sin nombre en el boleto"). \(boleto.lugar)"
        case .rechazo(let r):
            return "Rechazado. \(r.titulo). \(r.detalle)"
        case .aviso(let a):
            return "\(a.titulo). \(a.detalle)"
        }
    }
}

/// El veredicto que se está enseñando; el `id` distingue un escaneo de otro.
struct VeredictoPuerta: Identifiable, Equatable {
    let id: Int
    let resultado: ResultadoPuerta
    /// Se validó en el teléfono con la lista descargada (no hubo señal).
    var validadoEnTelefono = false
    /// Sin señal, ¿se comprobó la firma del QR? Sí cuando la lista trae la clave del boleto (solo el día del evento).
    var firmaVerificada = false
    /// Cuándo se bajó la lista con la que se validó sin señal (ms desde 1970); `nil` si no se sabe o hubo señal.
    var listaMs: Int64? = nil
    /// El modo (Entrada/Salida) con el que se escaneó; `nil` si no se sabe. Un pase manda su propia acción.
    var modo: ModoPuerta? = nil
    /// El personal lo dejó pasar a mano.
    var aMano = false

    /// El modo que se enseña en el veredicto (PU-01): el de la acción del servidor si pasó; si no, el que había al escanear.
    var modoMostrado: ModoPuerta? {
        if case .pase(let accion, _) = resultado { return accion == .salida ? .salida : .entrada }
        return modo
    }

    /// Validado sin señal: un pase hecho en el teléfono o un rechazo que salió de la lista del teléfono.
    var sinRed: Bool {
        if validadoEnTelefono { return true }
        if case .rechazo(let rechazo) = resultado { return rechazo.sinRed }
        return false
    }

    /// Cómo se enseña un PASE (palabra, «SIN SEÑAL», tono y explicación); `nil` si el veredicto no es un pase.
    var presentacionDePase: PresentacionPase? {
        guard case .pase(let accion, _) = resultado else { return nil }
        return ReglasPuerta.presentacionDePase(
            accion: accion, sinRed: sinRed, firmaVerificada: firmaVerificada, listaMs: listaMs, aMano: aMano
        )
    }

    /// El tono del veredicto completo: un pase sin poder comprobar el código nunca es verde completo.
    var tono: TonoVeredicto {
        ReglasPuerta.tono(de: resultado, sinRed: sinRed, firmaVerificada: firmaVerificada, listaMs: listaMs)
    }

    /// Cuánto se queda en pantalla si nadie lo toca (ver `ReglasPuerta.segundosVisible`); un rechazo no se cierra solo.
    var segundosVisible: Double? {
        ReglasPuerta.segundosVisible(de: resultado, sinRed: sinRed, firmaVerificada: firmaVerificada)
    }

    /// Lo que enseña el renglón del historial de este veredicto.
    var renglon: RenglonHistorial {
        ReglasPuerta.renglonDeHistorial(resultado, sinRed: sinRed, firmaVerificada: firmaVerificada, listaMs: listaMs)
    }

    /// Lo que lee VoiceOver: el resultado y, si fue sin señal, que se validó en el teléfono (y si se comprobó la firma).
    var textoParaVoz: String {
        guard sinRed else { return resultado.textoParaVoz }
        let firma = firmaVerificada ? " Firma del QR comprobada." : ""
        return resultado.textoParaVoz + " Validado en el teléfono, sin señal." + firma
    }
}

// MARK: Cuerpo de un error del API

/// Lee el JSON de un error de Nest con tolerancia: `{ statusCode, code, message, ticketCode, … }`.
/// Ojo: el campo `error` («Bad Request») NO es el código; el código del API es `code`.
struct CuerpoErrorPuerta {
    private let objeto: [String: Any]

    init(_ datos: Data?) {
        if let datos = datos, !datos.isEmpty,
           let leido = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] {
            self.objeto = leido
        } else {
            self.objeto = [:]
        }
    }

    var codigo: String? { texto("code") }

    /// `message` puede ser texto o una lista de textos (validaciones).
    var mensaje: String? {
        if let m = objeto["message"] as? String, !m.isEmpty { return m }
        if let lista = objeto["message"] as? [String], let primero = lista.first { return primero }
        return nil
    }

    func texto(_ llave: String) -> String? {
        guard let valor = objeto[llave] as? String else { return nil }
        let limpio = valor.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.isEmpty ? nil : limpio
    }

    /// El `ticket` del rechazo (titular, sección, fila, asiento, tipo y nota de puerta), si el servidor lo manda.
    func boleto() -> PuertaBoleto? {
        guard let anidado = objeto["ticket"] as? [String: Any],
              JSONSerialization.isValidJSONObject(anidado),
              let datos = try? JSONSerialization.data(withJSONObject: anidado) else { return nil }
        return try? JSONDecoder().decode(PuertaBoleto.self, from: datos)
    }
}

// MARK: Del API a palabras de la puerta

enum InterpretePuerta {

    /// Respuesta 2xx de `scan` o `manual-admit`. Solo un `success: true` del servidor es un PASE.
    static func resultado(deRespuesta datos: Data) -> ResultadoPuerta {
        guard let respuesta = try? JSONDecoder().decode(RespuestaEscaneoPuerta.self, from: datos),
              respuesta.exito else {
            return .aviso(AvisoPuerta(
                titulo: "NO SE ENTENDIÓ",
                detalle: "No se pudo confirmar la respuesta del servidor. Vuelve a escanear el boleto: si ya se marcó, la app te lo dirá.",
                tipo: .otro
            ))
        }
        return .pase(respuesta.accion, respuesta.boleto)
    }

    /// Cualquier error de una llamada de escaneo.
    static func resultado(deError error: Error, ahora: Date = Date(), usuarioId: String? = nil) -> ResultadoPuerta {
        guard let api = error as? ApiError else {
            return .aviso(AvisoPuerta(
                titulo: "NO SE PUDO VALIDAR",
                detalle: "Algo falló al validar. El boleto no se marcó. Vuelve a escanear.",
                tipo: .otro
            ))
        }
        return resultado(deApi: api, ahora: ahora, usuarioId: usuarioId)
    }

    static func resultado(deApi api: ApiError, ahora: Date, usuarioId: String?) -> ResultadoPuerta {
        if let aviso = avisoDeRed(api) { return aviso }
        let cuerpo = CuerpoErrorPuerta(api.cuerpo)
        if let rechazo = rechazoPorCodigo(api, cuerpo, ahora: ahora, usuarioId: usuarioId) { return rechazo }
        let mensaje = cuerpo.mensaje ?? api.mensajeServidor ?? ""
        return rechazoPorMensaje(api, mensaje)
    }

    // MARK: Fallas que no son del boleto

    private static func avisoDeRed(_ api: ApiError) -> ResultadoPuerta? {
        switch api.codigo {
        case 401:
            return .aviso(AvisoPuerta(
                titulo: "SESIÓN VENCIDA",
                detalle: "Tu sesión venció. Vuelve a entrar. El boleto no se marcó.",
                tipo: .sesionVencida
            ))
        case 403:
            return .aviso(AvisoPuerta(
                titulo: "SIN PERMISO",
                detalle: "Tu cuenta no tiene permiso para escanear en esta función. El boleto no se marcó.",
                tipo: .sinPermiso
            ))
        case 0:
            return .aviso(AvisoPuerta(
                titulo: "SIN SEÑAL",
                detalle: "Sin señal: no se pudo validar. El boleto no se marcó. Vuelve a escanear.",
                tipo: .sinSenal
            ))
        case 429, 500...599:
            return .aviso(AvisoPuerta(
                titulo: "NO SE PUDO VALIDAR",
                detalle: api.mensaje + " El boleto no se marcó.",
                tipo: .otro
            ))
        default:
            return nil
        }
    }

    // MARK: Rechazos con código del API

    private static func rechazoPorCodigo(
        _ api: ApiError, _ cuerpo: CuerpoErrorPuerta, ahora: Date, usuarioId: String?
    ) -> ResultadoPuerta? {
        let codigo = cuerpo.codigo ?? ""
        let boleto = cuerpo.texto("ticketCode")

        if codigo == "TICKET_ENTERED_UNVERIFIED" {
            var rechazo = RechazoPuerta(
                titulo: "REVISA",
                detalle: cuerpo.texto("message") ?? "Ya entró una vez sin comprobar. Revisa al cliente y decide",
                consejo: "No se ha marcado como usado.",
                codigoBoleto: boleto
            )
            rechazo.primeraPuertaId = cuerpo.texto("firstScanZoneId")
            rechazo.boleto = cuerpo.boleto()
            rechazo.decidir = .enLinea
            return .rechazo(rechazo)
        }

        if codigo == "TICKET_ALREADY_SCANNED" || api.codigo == 409 {
            let primera = Formato.fecha(cuerpo.texto("firstScanAt"))
            let detalle = detalleYaEscaneado(
                primera: primera, ahora: ahora, por: cuerpo.texto("firstScanBy"), usuarioId: usuarioId
            )
            var rechazo = RechazoPuerta(
                titulo: "YA ENTRÓ",
                detalle: detalle,
                consejo: "Posible reventa o copia. Habla con la persona o llama a supervisión.",
                codigoBoleto: boleto,
                yaEntro: true
            )
            if let primera = primera { rechazo.primeraMs = Int64((primera.timeIntervalSince1970 * 1000).rounded()) }
            rechazo.primeraPuertaId = cuerpo.texto("firstScanZoneId")
            rechazo.boleto = cuerpo.boleto()
            return .rechazo(rechazo)
        }

        switch codigo {
        case "WRONG_EVENT":
            let otra = cuerpo.texto("ticketEventTitle")
            let detalle = otra.map { "Es de: \($0)" } ?? "Este boleto es de otra función."
            return .rechazo(RechazoPuerta(
                titulo: "OTRA FUNCIÓN",
                detalle: detalle,
                consejo: "No se marcó como usado. Indica al portador su fecha o su puerta.",
                codigoBoleto: boleto
            ))
        case "WRONG_GATE":
            let puerta = cuerpo.texto("correctGateLabel")
            let detalle = puerta.map { "Pasa por \($0)" } ?? "Este boleto entra por otra puerta."
            var rechazo = RechazoPuerta(
                titulo: "PUERTA INCORRECTA",
                detalle: detalle,
                consejo: "No se marcó como usado.",
                codigoBoleto: boleto
            )
            rechazo.boleto = cuerpo.boleto()
            return .rechazo(rechazo)
        case "NOT_INSIDE":
            return .rechazo(RechazoPuerta(
                titulo: "NO ESTÁ ADENTRO",
                detalle: "Este boleto no está dentro del recinto: no se puede registrar su salida.",
                codigoBoleto: boleto
            ))
        case "CONFIRMED_NAME_MISMATCH":
            return .rechazo(RechazoPuerta(
                titulo: "NO COINCIDE",
                detalle: "El nombre que escribiste no coincide con el del titular.",
                consejo: "Pide su identificación y escríbelo como aparece en el boleto.",
                reintentable: true
            ))
        default:
            return nil
        }
    }

    // MARK: Rechazos que el API manda solo como texto (en inglés)

    private static func rechazoPorMensaje(_ api: ApiError, _ mensaje: String) -> ResultadoPuerta {
        let minusculas = mensaje.lowercased()

        if api.codigo == 404 {
            if minusculas.contains("función") || minusculas.contains("funcion") {
                return .aviso(AvisoPuerta(
                    titulo: "FUNCIÓN NO ENCONTRADA",
                    detalle: "Esta función ya no existe o no es de tu organización. Elige otra arriba. El boleto no se marcó.",
                    tipo: .otro
                ))
            }
            return .rechazo(RechazoPuerta(
                titulo: "BOLETO NO ENCONTRADO",
                detalle: "Ese código no existe en el sistema.",
                consejo: "Posible boleto falso o mal escrito."
            ))
        }
        if minusculas.contains("invalid or expired qr") {
            return .rechazo(RechazoPuerta(
                titulo: "QR NO VÁLIDO O VENCIDO",
                detalle: "El código venció o fue alterado.",
                consejo: "Pide que abra su boleto de nuevo en su app, o que lo descargue otra vez."
            ))
        }
        if minusculas.contains("malformed qr") {
            return .rechazo(RechazoPuerta(
                titulo: "NO ES UN BOLETO",
                detalle: "Ese código no es un boleto de Black Ticket."
            ))
        }
        if minusculas.contains("not valid for entry") {
            return .rechazo(RechazoPuerta(
                titulo: "BOLETO NO VÁLIDO",
                detalle: "El boleto está cancelado, reembolsado o ya se transfirió.",
                consejo: "Que el portador revise su boleto actual en su app."
            ))
        }
        if minusculas.contains("unknown access zone") || minusculas.contains("is required") {
            return .aviso(AvisoPuerta(
                titulo: "REVISA LA PUERTA",
                detalle: "La app mandó datos incompletos. El boleto no se marcó. Vuelve a escanear.",
                tipo: .otro
            ))
        }
        return .rechazo(RechazoPuerta(
            titulo: "NO VÁLIDO",
            detalle: parecenEspanol(mensaje) ? mensaje : "No se pudo validar este boleto.",
            consejo: "Puede estar cancelado, reembolsado, transferido o con el QR alterado."
        ))
    }

    // MARK: Textos

    /// «Este boleto ya se escaneó a las 9:41 p. m. (hace 5 min), por otro operador.»
    static func detalleYaEscaneado(primera: Date?, ahora: Date, por: String?, usuarioId: String?) -> String {
        var texto = "Este boleto ya se escaneó"
        if let primera = primera {
            texto += " a las \(ReglasPuerta.sinPartir(Formato.hora(primera))) (\(haceCuanto(desde: primera, hasta: ahora)))"
        }
        if let por = por, !por.isEmpty, let yo = usuarioId, !yo.isEmpty {
            texto += por == yo ? ", por ti" : ", por otro operador"
        }
        return texto + "."
    }

    /// «hace unos segundos», «hace 5 min», «hace 2 h», «hace 3 días».
    static func haceCuanto(desde: Date, hasta: Date) -> String {
        let segundos = max(0, Int(hasta.timeIntervalSince(desde)))
        if segundos < 45 { return "hace unos segundos" }
        if segundos < 90 * 60 { return "hace \(max(1, (segundos + 30) / 60)) min" }
        if segundos < 36 * 3600 { return "hace \((segundos + 1800) / 3600) h" }
        return "hace \((segundos + 43200) / 86400) días"
    }

    /// Un mensaje del servidor solo se enseña tal cual si ya viene en español.
    static func parecenEspanol(_ texto: String?) -> Bool {
        guard let texto = texto, !texto.isEmpty else { return false }
        let minusculas = texto.lowercased()
        let pistas = ["á", "é", "í", "ó", "ú", "ñ", "¿", "¡", " el ", " la ", " no ", " de ", "boleto", "función", "puerta", "escribe"]
        return pistas.contains { (pista: String) -> Bool in minusculas.contains(pista) }
    }
}

// MARK: Anti-rebote

/// La cámara lee el mismo QR muchas veces por segundo. El mismo código no se manda de nuevo durante
/// la ventana (3 s); uno distinto pasa de inmediato. Es una función pura: el reloj entra como parámetro.
///
/// «Mismo código» es el mismo boleto: el QR rotativo cambia de firma cada 15 s pero lleva siempre el
/// mismo `t` (id del boleto), y ese `t` es la clave.
struct AntirrebotePuerta {
    let ventana: TimeInterval
    private var ultimaClave: String?
    private var desde: TimeInterval = 0

    init(ventana: TimeInterval = 3) {
        self.ventana = ventana
    }

    static func clave(de texto: String) -> String {
        let limpio = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.hasPrefix("{"),
           let datos = limpio.data(using: .utf8),
           let objeto = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
           let t = objeto["t"] as? String, !t.isEmpty {
            return "boleto:" + t
        }
        return limpio
    }

    /// `true` si la lectura debe mandarse al API. `ahora` en segundos de un reloj que no retroceda.
    mutating func permite(_ texto: String, ahora: TimeInterval) -> Bool {
        let nueva = AntirrebotePuerta.clave(de: texto)
        if let actual = ultimaClave, actual == nueva, ahora - desde < ventana { return false }
        ultimaClave = nueva
        desde = ahora
        return true
    }

    /// Tras una falla de señal (o al cambiar de modo o de función) se puede volver a leer de inmediato.
    mutating func olvidar() {
        ultimaClave = nil
    }
}

// MARK: Cuerpos y rutas

enum CuerpoPuerta {
    /// El API guarda el canal en la bitácora del escaneo. Solo conoce `MOBILE` para la app: cualquier otro
    /// texto (por ejemplo «APP») cae en `WEB` (`access.service.ts`, `toSalesChannel`). Android manda lo mismo.
    static let canal = "MOBILE"

    static let rutaFunciones = "taquilla/events"
    static let rutaEscaneo = "access/scan"
    /// `POST access/scans/sync`: lo escaneado sin señal (hasta 500 por llamada).
    static let rutaSincronia = "access/scans/sync"

    /// `POST access/scan`. De la cámara siempre se manda `qrPayload`: el servidor valida la firma
    /// (un código escrito, `ticketCode`, no lleva firma y solo se usa en la búsqueda manual).
    /// `zonaId` es la puerta que eligió quien escanea (`GET access/events/:id/gates`): con ella el API avisa «puerta
    /// equivocada» (400 `WRONG_GATE`) y cuenta cada puerta por separado.
    static func escaneo(qr: String, eventId: String, modo: ModoPuerta, zonaId: String? = nil) -> [String: Any] {
        var cuerpo: [String: Any] = [
            "qrPayload": qr.trimmingCharacters(in: .whitespacesAndNewlines),
            "eventId": eventId,
            "mode": modo.api,
            "channel": canal,
        ]
        if let zona = zonaId, !zona.isEmpty { cuerpo["zoneId"] = zona }
        return cuerpo
    }

    /// `POST access/scan` con el código escrito a mano o leído por un lector externo (`ticketCode`, sin firma).
    static func escaneoPorCodigo(
        codigo: String, eventId: String, modo: ModoPuerta, zonaId: String? = nil, confirmarSinComprobar: Bool = false
    ) -> [String: Any] {
        var cuerpo: [String: Any] = [
            "ticketCode": codigo.trimmingCharacters(in: .whitespacesAndNewlines),
            "eventId": eventId,
            "mode": modo.api,
            "channel": canal,
        ]
        if let zona = zonaId, !zona.isEmpty { cuerpo["zoneId"] = zona }
        if confirmarSinComprobar { cuerpo["confirmUnverified"] = true }
        return cuerpo
    }

    /// `POST access/events/:id/undo-entry`.
    static func deshacerEntrada(ticketId: String) -> [String: Any] {
        ["ticketId": ticketId]
    }

    /// `POST access/events/:id/manual-admit`.
    static func admisionManual(ticketId: String, nombreConfirmado: String, modo: ModoPuerta) -> [String: Any] {
        [
            "ticketId": ticketId,
            "confirmedName": nombreConfirmado.trimmingCharacters(in: .whitespacesAndNewlines),
            "mode": modo.api,
            "channel": canal,
        ]
    }

    static func rutaEnVivo(_ eventId: String) -> String { "access/events/\(segmento(eventId))/live" }
    /// `GET access/events/:id/gates`: las puertas de la función.
    static func rutaPuertas(_ eventId: String) -> String { "access/events/\(segmento(eventId))/gates" }
    /// `POST access/events/:id/undo-entry`: deshace la última entrada de un boleto (10 min).
    static func rutaDeshacer(_ eventId: String) -> String { "access/events/\(segmento(eventId))/undo-entry" }
    /// `GET access/events/:id/manifest`: la lista de boletos de la función para validar sin señal.
    static func rutaLista(_ eventId: String) -> String { "access/events/\(segmento(eventId))/manifest" }
    static func rutaBusqueda(_ eventId: String) -> String { "access/events/\(segmento(eventId))/lookup" }
    static func rutaAdmisionManual(_ eventId: String) -> String { "access/events/\(segmento(eventId))/manual-admit" }

    /// Un id dentro de una ruta: se codifica todo lo que no sea letra, número o `-._~`.
    static func segmento(_ texto: String) -> String {
        var permitidos = CharacterSet.alphanumerics
        permitidos.insert(charactersIn: "-._~")
        return texto.addingPercentEncoding(withAllowedCharacters: permitidos) ?? texto
    }
}

// MARK: Preferencias del equipo (no secretas)

/// Función y modo de esta puerta: identificadores y una palabra, no secretos. Van por cuenta.
struct PuertaLocal {
    private let defaults: UserDefaults
    private let usuarioId: String

    init(usuarioId: String, defaults: UserDefaults = .standard) {
        self.usuarioId = usuarioId
        self.defaults = defaults
    }

    private var claveEvento: String { "puerta.evento.\(usuarioId)" }
    private var claveModo: String { "puerta.modo.\(usuarioId)" }

    var eventoElegido: String? {
        let valor = defaults.string(forKey: claveEvento) ?? ""
        return valor.isEmpty ? nil : valor
    }

    func guardarEvento(_ id: String?) {
        if let id = id, !id.isEmpty {
            defaults.set(id, forKey: claveEvento)
        } else {
            defaults.removeObject(forKey: claveEvento)
        }
    }

    var modo: ModoPuerta {
        guard let guardado = defaults.string(forKey: claveModo), let modo = ModoPuerta(rawValue: guardado) else {
            return .entrada
        }
        return modo
    }

    func guardarModo(_ modo: ModoPuerta) {
        defaults.set(modo.rawValue, forKey: claveModo)
    }

    // MARK: Función con nombre y cifras (para trabajar sin señal y sobrevivir a girar o cerrar la app)

    private var claveFuncion: String { "puerta.funcion.\(usuarioId)" }
    private static let prefijoCifras = "puerta.cont."

    /// Las cifras llevan el id de la función en medio y el de la cuenta al final: `puerta.cont.<función>.<cuenta>`. Así
    /// `LimpiezaLocal.esDeLaPersona` las reconoce y se van al eliminar la cuenta.
    private func claveCifras(_ eventId: String) -> String { "\(Self.prefijoCifras)\(eventId).\(usuarioId)" }

    /// La función elegida con su nombre, para decirla aunque no haya señal para volver a pedirla.
    var funcionRecordada: FuncionRecordada? {
        FuncionRecordada.deLinea(defaults.string(forKey: claveFuncion))
    }

    func guardarFuncionRecordada(_ funcion: FuncionRecordada?) {
        if let funcion = funcion {
            defaults.set(funcion.enLinea(), forKey: claveFuncion)
        } else {
            defaults.removeObject(forKey: claveFuncion)
        }
    }

    /// Las cifras de esa función (escaneos, entradas, salidas, rechazos y dentro); en ceros si no hay nada guardado.
    func contadores(evento eventId: String) -> ContadoresPuerta {
        ContadoresPuerta.deLinea(defaults.string(forKey: claveCifras(eventId)))
    }

    func guardarContadores(_ cifras: ContadoresPuerta, evento eventId: String) {
        defaults.set(cifras.enLinea(), forKey: claveCifras(eventId))
    }

    // MARK: Mi puerta

    private static let prefijoPuerta = "puerta.puerta."

    /// `puerta.puerta.<función>.<cuenta>`: termina con la cuenta, así `LimpiezaLocal.esDeLaPersona` también la reconoce.
    private func clavePuerta(_ eventId: String) -> String { "\(Self.prefijoPuerta)\(eventId).\(usuarioId)" }

    /// La puerta que eligió esta persona en esa función (`zoneId`); `nil` si no eligió.
    func puertaElegida(evento eventId: String) -> String? {
        let valor = defaults.string(forKey: clavePuerta(eventId)) ?? ""
        return valor.isEmpty ? nil : valor
    }

    func guardarPuertaElegida(_ zoneId: String?, evento eventId: String) {
        if let zona = zoneId, !zona.isEmpty {
            defaults.set(zona, forKey: clavePuerta(eventId))
        } else {
            defaults.removeObject(forKey: clavePuerta(eventId))
        }
    }

    /// Eliminar la cuenta: la función, el modo, su nombre y las cifras de cada función que tenía esta persona.
    func olvidar() {
        defaults.removeObject(forKey: claveEvento)
        defaults.removeObject(forKey: claveModo)
        defaults.removeObject(forKey: claveFuncion)
        let sufijo = "." + usuarioId
        for llave in defaults.dictionaryRepresentation().keys
        where (llave.hasPrefix(Self.prefijoCifras) || llave.hasPrefix(Self.prefijoPuerta)) && llave.hasSuffix(sufijo) {
            defaults.removeObject(forKey: llave)
        }
    }

    /// Lo mismo, sin tener la estructura a la mano: `PuertaLocal.olvidar(usuarioId: id)`.
    static func olvidar(usuarioId: String, defaults: UserDefaults = .standard) {
        PuertaLocal(usuarioId: usuarioId, defaults: defaults).olvidar()
    }
}
