import Foundation

/// Error del servidor (o de la red) con mensaje en español para la persona.
///
/// Reglas del contrato (`APP-PERFILES.md`): un 403 se muestra como «Tu cuenta no tiene permiso
/// para esto», nunca como error técnico; un 401 cierra la sesión (lo hace `ApiClient`).
struct ApiError: Error, LocalizedError, Equatable {
    /// Código HTTP. 0 = no hubo respuesta (sin señal).
    let codigo: Int
    /// Mensaje listo para enseñar.
    let mensaje: String
    /// Mensaje tal cual lo mandó el servidor (puede venir en inglés).
    let mensajeServidor: String?
    /// `reason` o, si falta, el código de error del cuerpo (`CODE_REQUIRED`, `TICKET_ALREADY_SCANNED`…).
    let razon: String?
    /// Campo `code` / `errorCode` / `error` del cuerpo.
    let codigoError: String?
    /// Segundos que pidió esperar el servidor (`Retry-After`).
    let reintentarEnSegundos: Int?
    /// Cuerpo crudo, por si la pantalla necesita más campos (reto antibots, `firstScanAt`…).
    let cuerpo: Data?

    var errorDescription: String? { mensaje }

    var esSinSenal: Bool { codigo == 0 }
    var esNoAutorizado: Bool { codigo == 401 }
    var esSinPermiso: Bool { codigo == 403 }
    /// La respuesta no vino de la API de Black Ticket sino de algo que está delante (el candado del entorno de pruebas, un
    /// proxy, una página de error). No es un fallo de la cuenta: ni «contraseña incorrecta» ni «tu sesión venció».
    var esDeOtroServidor: Bool { razon == Self.razonOtroServidor }

    static let sinConexion = ApiError(
        codigo: 0,
        mensaje: "Sin conexión. Revisa tu señal e inténtalo de nuevo.",
        mensajeServidor: nil, razon: nil, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil
    )

    /// Lo que se le dice a la persona cuando contesta algo que no es la API (candado de pruebas, proxy, página de error).
    static let mensajeSinServidor = "No pudimos conectar con Black Ticket. Intenta en un momento."
    /// Marca en `razon` de un error que no vino de la API.
    static let razonOtroServidor = "OTRO_SERVIDOR"

    /// Marca en `razon` de una falla de red que pudo llegar DESPUÉS de mandar la petición (tiempo de respuesta agotado, conexión
    /// cortada a medio envío): sigue siendo «sin respuesta» (código 0) para las pantallas, pero no prueba que no llegó.
    static let razonSinConfirmar = "SIN_CONFIRMAR"
    /// Marca en `razon` de un portal de red (wifi de hotel o de estadio que redirige a su página): la petición nunca llegó.
    static let razonPortalDeRed = "PORTAL_DE_RED"

    static let sinRespuestaTrasEnviar = ApiError(
        codigo: 0,
        mensaje: "Se cortó la conexión esperando la respuesta. Revisa tu señal.",
        mensajeServidor: nil, razon: razonSinConfirmar, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil
    )

    static let portalDeRed = ApiError(
        codigo: 0,
        mensaje: "La red pide iniciar sesión (portal de wifi). Conéctate a otra red.",
        mensajeServidor: nil, razon: razonPortalDeRed, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil
    )

    static let saturado = ApiError(
        codigo: 503,
        mensaje: "El servidor está saturado. Intenta de nuevo en unos segundos.",
        mensajeServidor: nil, razon: nil, codigoError: nil, reintentarEnSegundos: 2, cuerpo: nil
    )

    /// Frases con las que el candado del entorno de pruebas contesta 401 a todo («Entorno de prueba: inicia sesión en
    /// /_acceso»). Esa respuesta no es de la API: no dice nada de la cuenta.
    private static let marcasDeCandado = ["entorno de prueba", "/_acceso"]

    /// ¿Esta respuesta 401 la dio otro servidor y no la API? La API contesta siempre un JSON de Nest (`message`, a veces
    /// `statusCode`, `error` o `code`) y NUNCA mezcla esas frases; un proxy o un candado contesta HTML, texto suelto o su propio
    /// JSON. Un cuerpo vacío o ausente se queda como 401 de la API (no hay con qué contradecirlo).
    static func esRespuestaAjena(codigo: Int, cuerpo: Data?) -> Bool {
        guard codigo == 401, let cuerpo, !cuerpo.isEmpty else { return false }
        guard let objeto = (try? JSONSerialization.jsonObject(with: cuerpo)) as? [String: Any] else { return true }
        let texto: String = ((objeto["message"] as? String) ?? "").lowercased()
        return marcasDeCandado.contains { (marca: String) -> Bool in texto.contains(marca) }
    }

    /// `code` del API cuando falta confirmar el correo para ver lo que llegó a él.
    static let correoSinConfirmar = "EMAIL_NOT_VERIFIED"

    /// Arma el error a partir de la respuesta HTTP.
    static func desde(codigo: Int, cuerpo: Data?, reintentarEn: Int? = nil) -> ApiError {
        if esRespuestaAjena(codigo: codigo, cuerpo: cuerpo) {
            // Se cuenta como un fallo del servidor (502) y no como 401: así nada lo toma por «sesión vencida» ni por
            // «credenciales malas», y las colas sin señal (puerta, taquilla) lo reintentan como cualquier otro 5xx.
            return ApiError(
                codigo: 502, mensaje: mensajeSinServidor, mensajeServidor: nil, razon: razonOtroServidor,
                codigoError: nil, reintentarEnSegundos: reintentarEn, cuerpo: cuerpo
            )
        }
        var servidor: String?
        var codigoError: String?
        var razon: String?
        if let cuerpo, !cuerpo.isEmpty,
           let objeto = (try? JSONSerialization.jsonObject(with: cuerpo)) as? [String: Any] {
            if let m = objeto["message"] as? String, !m.isEmpty {
                servidor = m
            } else if let lista = objeto["message"] as? [String], let primero = lista.first {
                servidor = primero
            }
            codigoError = (objeto["code"] as? String).flatMap(noVacio)
                ?? (objeto["errorCode"] as? String).flatMap(noVacio)
                ?? (objeto["error"] as? String).flatMap(noVacio)
            razon = (objeto["reason"] as? String).flatMap(noVacio) ?? codigoError
        }
        return ApiError(
            codigo: codigo,
            // Un 403 nunca enseña el texto del servidor; este sí dice qué hacer.
            mensaje: codigoError == correoSinConfirmar
                ? "Confirma tu correo con un código para ver tus compras y boletos recibidos. Se hace en Boletos."
                : mensajePara(codigo: codigo, servidor: servidor),
            mensajeServidor: servidor,
            razon: razon,
            codigoError: codigoError,
            reintentarEnSegundos: reintentarEn,
            cuerpo: cuerpo
        )
    }

    private static func noVacio(_ s: String) -> String? { s.isEmpty ? nil : s }

    /// Mensajes en español. El 403 nunca enseña el texto técnico del servidor.
    static func mensajePara(codigo: Int, servidor: String?) -> String {
        switch codigo {
        case 0: return "Sin conexión. Revisa tu señal e inténtalo de nuevo."
        case 401: return "Tu sesión venció. Vuelve a entrar."
        case 403: return "Tu cuenta no tiene permiso para esto."
        default: break
        }
        if codigo == 404, esRutaQueFalta(servidor) { return funcionQueFalta }
        // Un mensaje genérico de Nest («Internal server error», «Bad Gateway»…) no le dice nada a la persona: se
        // cae a la frase en español del código (COMP-R6: nunca «Internal server error» en pantalla).
        if let servidor, !servidor.isEmpty, !esMensajeGenerico(servidor) {
            return traducir(servidor)
        }
        switch codigo {
        case 404: return "No encontramos eso."
        case 409: return "Eso ya no está disponible."
        case 428: return "Confirma que eres una persona para continuar."
        case 429: return "Demasiados intentos. Espera un momento."
        case 503: return "Hay mucha demanda. Espera un momento e inténtalo de nuevo."
        case 500...599: return "El servidor no responde. Inténtalo en un momento."
        default: return "No se pudo completar (error \(codigo))."
        }
    }

    static let funcionQueFalta = "Esta función todavía no está disponible. Llega con la próxima actualización."

    /// «Cannot POST /api/v1/…»: la app trae algo que el servidor instalado todavía no tiene.
    static func esRutaQueFalta(_ mensaje: String?) -> Bool {
        mensaje?.range(of: "^Cannot (GET|POST|PUT|PATCH|DELETE) /", options: .regularExpression) != nil
    }

    /// Los textos genéricos en inglés que pone el servidor cuando no hay un mensaje propio (el nombre del código HTTP).
    private static let mensajesGenericos: Set<String> = [
        "internal server error", "bad gateway", "service unavailable", "gateway timeout", "not found",
        "bad request", "too many requests", "conflict", "request timeout", "unprocessable entity",
    ]

    /// `true` si el mensaje es solo el nombre del código HTTP en inglés («Internal server error»).
    static func esMensajeGenerico(_ mensaje: String) -> Bool {
        mensajesGenericos.contains(mensaje.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())
    }

    /// Algunos mensajes del API salen en inglés. Los que la app puede provocar se traducen.
    static func traducir(_ mensaje: String) -> String {
        let limpio = mensaje.trimmingCharacters(in: .whitespacesAndNewlines)
        if let traducido = traducciones[limpio] { return traducido }
        if limpio.hasPrefix("Ticket already scanned") { return "Este boleto ya se escaneó." }
        return limpio
    }

    private static let traducciones: [String: String] = [
        "Invalid credentials": "Correo o contraseña incorrectos.",
        "Invalid or expired QR": "Código no válido o vencido.",
        "Ticket not found": "No encontramos ese boleto.",
        "Session not found": "No encontramos el turno.",
        "Terminal not found": "No encontramos la terminal.",
        "Completed order required": "La orden no está pagada o no es de tu organización.",
        "Query required": "Escribe algo para buscar.",
        "Some holds expired or missing": "El apartado venció. Vuelve a elegir tus lugares.",
    ]
}
