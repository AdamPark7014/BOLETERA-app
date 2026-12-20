import Foundation

// Entrar sin contraseña: código de 6 dígitos al correo (Adam, 20-12-2026; API en `email-code-login.service.ts`, commit
// 9c8b4e65). Android lo hizo en `CodigoDeAcceso.kt`; aquí van las mismas reglas como funciones puras para probarlas sin
// dibujar nada (`CodigoDeAccesoTests`).
//
// Rutas (sin sesión):
//  - POST auth/code/request {email}           → { ok, message, expiresInSeconds }   (igual exista o no la cuenta)
//  - POST auth/code/verify  {email, code}     → { accessToken, user }               (la misma sesión que auth/login)
//  - POST auth/register     {email, fullName} → { ok, message, expiresInSeconds, next: "verify-code" }
//
// Lo que el servidor impone y esta pantalla respeta para no prometer lo que no pasa:
//  - El código vence a los 10 min y se usa una sola vez; 5 intentos por código.
//  - Un código nuevo cada 45 s como mucho y 5 por hora y correo. Antes de eso el servidor contesta bien pero NO manda nada:
//    por eso «Reenviar» espera los 45 s y la app deja de ofrecerlo al quinto envío de la hora.
//  - Sin Redis responde 503 «No podemos mandar códigos…»: se dice y se ofrece la contraseña.

enum ReglasCodigo {
    static let longitud = 6
    static let vigenciaSegundos = 10 * 60
    static let esperaReenvioSegundos = 45
    static let maximoEnviosPorHora = 5
    static let maximoIntentos = 5
    private static let horaSegundos: TimeInterval = 3600

    /// Lo que se escribe o se pega: solo dígitos (0-9) y a lo más 6. «123 456» y «123-456» también valen.
    static func soloDigitos(_ texto: String) -> String {
        String(texto.filter { $0.isASCII && $0.isNumber }.prefix(longitud))
    }

    static func completo(_ texto: String) -> Bool { soloDigitos(texto).count == longitud }

    /// Segundos que faltan para poder pedir otro código (0 = ya se puede).
    static func segundosParaReenviar(enviadoEn: Date, ahora: Date) -> Int {
        let faltan: Double = Double(esperaReenvioSegundos) - ahora.timeIntervalSince(enviadoEn)
        if faltan <= 0 { return 0 }
        return min(esperaReenvioSegundos, Int(faltan.rounded(.up)))
    }

    /// «0:45», «0:07»: la cuenta regresiva del botón de reenviar.
    static func cuenta(_ segundos: Int) -> String {
        let s: Int = max(segundos, 0)
        return "\(s / 60):" + (s % 60 < 10 ? "0" : "") + "\(s % 60)"
    }

    /// Envíos hechos en la última hora (el servidor cuenta 5 por hora y por correo).
    static func enviosDeLaUltimaHora(_ envios: [Date], ahora: Date) -> Int {
        envios.filter { (e: Date) -> Bool in
            let paso: TimeInterval = ahora.timeIntervalSince(e)
            return paso >= 0 && paso < horaSegundos
        }.count
    }

    /// ¿Cabe otro envío sin chocar con el tope de la hora?
    static func quedanEnvios(_ envios: [Date], ahora: Date) -> Bool {
        enviosDeLaUltimaHora(envios, ahora: ahora) < maximoEnviosPorHora
    }

    /// Minutos que faltan para que el envío más viejo de la hora salga de la cuenta («Espera N min»). Al menos 1.
    static func minutosParaOtroEnvio(_ envios: [Date], ahora: Date) -> Int {
        let vigentes: [Date] = envios.filter { (e: Date) -> Bool in
            let paso: TimeInterval = ahora.timeIntervalSince(e)
            return paso >= 0 && paso < horaSegundos
        }
        guard let masViejo = vigentes.min() else { return 0 }
        let faltan: Double = horaSegundos - ahora.timeIntervalSince(masViejo)
        return max(1, Int((faltan / 60).rounded(.up)))
    }

    /// La vigencia que contestó el servidor (`expiresInSeconds`); si falta o es absurda, los 10 minutos de siempre.
    static func vigencia(de datos: Data?) -> Int {
        guard let datos, let objeto = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else {
            return vigenciaSegundos
        }
        let segundos: Int? = (objeto["expiresInSeconds"] as? Int) ?? (objeto["expiresInSeconds"] as? Double).map { Int($0) }
        guard let segundos, (30...3600).contains(segundos) else { return vigenciaSegundos }
        return segundos
    }

    /// «Ya te mandamos 5 códigos en esta hora. Espera 12 min o entra con tu contraseña.»
    static func textoDeTopeDeEnvios(minutos: Int) -> String {
        "Ya te mandamos \(maximoEnviosPorHora) códigos en esta hora. Espera \(minutos) min o entra con tu contraseña."
    }
}

/// Por qué no entró el código o no salió el correo, con la frase que se le dice a la persona.
enum ErrorCodigo: Equatable {
    /// Faltan dígitos: no se manda al servidor.
    case incompleto
    /// No coincide. `quedan` = intentos que le sobran a ESTE código (nil si el servidor no lo dijo).
    case incorrecto(quedan: Int?)
    /// Pasaron los 10 minutos o ya se usó: hay que pedir otro.
    case vencido
    /// Agotó los 5 intentos: ese código ya no sirve.
    case sinIntentos
    /// El límite por IP o por hora del servidor (429).
    case limite
    /// El servidor no puede mandar códigos ahora (503 sin Redis o sin correo).
    case sinServicio(String)
    case sinSenal
    /// Contestó algo que no es la API (candado del entorno de pruebas, proxy).
    case otroServidor
    case otro(String)

    var mensaje: String {
        switch self {
        case .incompleto: return "Escribe los 6 dígitos del código."
        case .incorrecto(let quedan):
            guard let quedan else { return "El código no coincide." }
            return quedan == 1 ? "El código no coincide. Te queda 1 intento." : "El código no coincide. Te quedan \(quedan) intentos."
        case .vencido: return "El código venció o ya se usó. Pide uno nuevo."
        case .sinIntentos: return "Demasiados intentos. Pide un código nuevo."
        case .limite: return "Demasiados intentos desde este teléfono. Espera un minuto e inténtalo otra vez."
        case .sinServicio(let texto): return texto
        case .sinSenal: return "Sin señal. Revisa tu conexión e inténtalo de nuevo."
        case .otroServidor: return ApiError.mensajeSinServidor
        case .otro(let texto): return texto
        }
    }

    /// Este código ya no se puede reintentar: hay que pedir uno nuevo.
    var pideCodigoNuevo: Bool {
        switch self {
        case .vencido, .sinIntentos: return true
        default: return false
        }
    }

    /// Traduce lo que contestó el servidor (o la falta de red) a un `ErrorCodigo`. Función pura.
    static func desde(_ error: Error) -> ErrorCodigo {
        guard let api = error as? ApiError else { return .otro("No pudimos completar esto. Inténtalo de nuevo.") }
        if api.esDeOtroServidor { return .otroServidor }
        if api.esSinSenal { return .sinSenal }
        let texto: String = api.mensajeServidor ?? api.mensaje
        let bajo: String = texto.lowercased()
        switch api.codigo {
        case 429:
            return .limite
        case 503:
            let propio: Bool = bajo.contains("código") || bajo.contains("codigo")
            return .sinServicio(
                propio ? texto : "No podemos mandar códigos en este momento. Intenta en un minuto o entra con tu contraseña."
            )
        case 500...599:
            return .otro("El servidor no responde. Inténtalo en un momento.")
        case 400:
            if bajo.contains("demasiados intentos") { return .sinIntentos }
            if bajo.contains("venció") || bajo.contains("vencio") || bajo.contains("ya se usó") { return .vencido }
            if bajo.contains("no coincide") { return .incorrecto(quedan: quedan(en: texto)) }
            if bajo.contains("6 dígitos") { return .incompleto }
            return .otro(api.mensaje)
        default:
            return .otro(api.mensaje)
        }
    }

    /// «Te quedan 3 intentos.» → 3; «Te queda 1 intento.» → 1; otra cosa → nil.
    static func quedan(en texto: String) -> Int? {
        let t: String = texto.lowercased()
        if t.contains("queda 1 intento") { return 1 }
        guard let r = t.range(of: #"quedan (\d+) intentos"#, options: .regularExpression) else { return nil }
        return Int(t[r].filter { $0.isNumber })
    }
}

/// Reglas del alta con dos campos: nombre completo y correo (más la casilla de términos). El celular se pide al primer
/// pago, no aquí.
enum ReglasAlta {
    static let errorTerminos = "Acepta los términos para crear tu cuenta."

    static func errorNombre(_ nombre: String) -> String? {
        let limpio: String = nombreLimpio(nombre)
        if limpio.isEmpty { return "Escribe tu nombre completo." }
        if limpio.count > 160 { return "Ese nombre es muy largo." }
        if limpio.split(separator: " ").count < 2 { return "Escribe tu nombre y tu apellido." }
        return nil
    }

    /// Nombre en un solo renglón, sin espacios de más: lo que se manda como `fullName`.
    static func nombreLimpio(_ nombre: String) -> String {
        nombre.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    }

    static func errorCorreo(_ correo: String) -> String? { ValidadorRegistro.errorCorreo(correo) }

    /// Cuerpo de `POST auth/register` SIN contraseña: el API crea la cuenta (si falta) y manda el código al correo.
    static func cuerpo(nombre: String, correo: String) -> [String: Any] {
        [
            "fullName": nombreLimpio(nombre),
            "email": correo.trimmingCharacters(in: .whitespacesAndNewlines),
            "acceptTerms": true,
        ]
    }
}
