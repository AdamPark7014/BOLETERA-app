import Foundation

// Asistente del comprador: preguntas cortas sobre UN evento. Lógica pura (sin red ni pantallas).
//
// Contrato del API (`apps/api/src/modules/smart-search/smart-search.controller.ts`, `assistant`):
//  - `GET smart-search/status` → `{ assistant: Bool }`. Falso si el servidor no tiene la IA configurada.
//  - `POST smart-search/assistant` con `{ eventId, question, sessionId? }` responde `text/event-stream`: líneas
//    `data: {json}` separadas por una línea en blanco. Cada una trae `{ text }` (un trozo de la respuesta),
//    `{ done: true }` (a veces con `usage`, o junto a un `text` de aviso) o `{ error, status }` cuando falla
//    DESPUÉS de abrir el flujo. Los fallos de antes llegan como HTTP 400, 404 o 429 con JSON.
//  - Topes: 5 preguntas por hora por sesión y 10 por minuto por IP.
//  - El asistente solo conoce la ficha del evento (título, fecha, puertas, recinto, accesibilidad, reembolso,
//    transferencia, reventa y zonas con precio base): no recuerda la pregunta anterior ni habla de otros eventos.
// Android no lo tiene todavía.

/// Lo que dice una línea del flujo.
enum EventoAsistente: Equatable {
    case texto(String)
    case fin
    case error(mensaje: String, estado: Int?)
}

/// Un globo de la conversación.
struct MensajeAsistente: Identifiable, Equatable {
    enum Rol: Equatable { case persona, asistente }
    enum Estado: Equatable {
        case listo
        /// Esperando el primer trozo o recibiéndolo.
        case escribiendo
        case fallo(sinSenal: Bool)
    }

    let id: UUID
    let rol: Rol
    var texto: String
    var estado: Estado
    /// La pregunta que originó esta respuesta: sirve para «Reintentar».
    var pregunta: String?

    init(id: UUID = UUID(), rol: Rol, texto: String, estado: Estado = .listo, pregunta: String? = nil) {
        self.id = id
        self.rol = rol
        self.texto = texto
        self.estado = estado
        self.pregunta = pregunta
    }
}

enum AsistenteLogica {

    /// El API corta la pregunta a 500 letras.
    static let maximoPregunta = 500
    /// Conversación corta: se guardan las últimas 6 preguntas con sus respuestas.
    static let maximoMensajes = 12

    /// Preguntas que se ofrecen antes de escribir: cosas que la ficha sí contesta.
    static let sugerencias: [String] = [
        "¿A qué hora abren puertas?",
        "¿Qué zonas hay y cuánto cuestan?",
        "¿Hay lugares accesibles?",
        "¿Puedo pedir reembolso?",
        "¿Se puede transferir o revender mi boleto?",
    ]

    static let respuestaVacia = "No encontré eso en la ficha del evento. Revisa Ayuda."
    static let falloGeneral = "No pude responder ahora. Inténtalo de nuevo."

    /// La pregunta lista para mandar; `nil` si está vacía.
    static func preguntaLimpia(_ texto: String) -> String? {
        let limpia: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpia.isEmpty { return nil }
        return String(limpia.prefix(maximoPregunta))
    }

    /// Cuerpo de `POST smart-search/assistant`.
    static func cuerpo(eventoId: String, pregunta: String, sesionId: String?) -> [String: Any] {
        var cuerpo: [String: Any] = ["eventId": eventoId, "question": pregunta]
        if let sesionId, !sesionId.isEmpty { cuerpo["sessionId"] = sesionId }
        return cuerpo
    }

    /// Lee una línea del flujo. Las que no son `data:` (comentarios, líneas en blanco) y las que no son JSON se
    /// ignoran. Una línea puede traer texto y fin a la vez.
    static func interpretar(linea: String) -> [EventoAsistente] {
        let limpia: String = linea.trimmingCharacters(in: .whitespacesAndNewlines)
        guard limpia.hasPrefix("data:") else { return [] }
        let cuerpo: String = String(limpia.dropFirst(5)).trimmingCharacters(in: .whitespaces)
        guard !cuerpo.isEmpty, let datos = cuerpo.data(using: .utf8),
              let objeto = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else { return [] }
        if let error = objeto["error"] as? String, !error.isEmpty {
            var estado: Int?
            if let n = objeto["status"] as? Int {
                estado = n
            } else if let d = objeto["status"] as? Double {
                estado = Int(d)
            }
            return [.error(mensaje: error, estado: estado)]
        }
        var salida: [EventoAsistente] = []
        if let texto = objeto["text"] as? String, !texto.isEmpty { salida.append(.texto(texto)) }
        if let fin = objeto["done"] as? Bool, fin { salida.append(.fin) }
        return salida
    }

    /// Junta un trozo a lo que ya hay. El primero pierde los saltos de línea del inicio.
    static func acumular(_ actual: String, _ trozo: String) -> String {
        if actual.isEmpty {
            return String(trozo.drop(while: { (c: Character) -> Bool in c.isWhitespace || c.isNewline }))
        }
        return actual + trozo
    }

    /// Lo que se enseña cuando termina el flujo: si no llegó nada, un aviso en vez de un globo vacío.
    static func textoFinal(_ texto: String) -> String {
        let limpio: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.isEmpty ? respuestaVacia : limpio
    }

    /// Las últimas `maximoMensajes`, siempre empezando por una pregunta (nunca por una respuesta suelta).
    static func recortar(_ mensajes: [MensajeAsistente], maximo: Int = maximoMensajes) -> [MensajeAsistente] {
        guard mensajes.count > maximo else { return mensajes }
        var resto: [MensajeAsistente] = Array(mensajes.suffix(maximo))
        while let primero = resto.first, primero.rol != .persona { resto.removeFirst() }
        return resto
    }

    // MARK: Errores

    /// Mensaje en español para un código de estado. Nunca el texto del servidor: puede venir en inglés
    /// («ThrottlerException») o hablar de «búsquedas».
    static func mensajeDeEstado(_ estado: Int?) -> String {
        switch estado {
        case 429?: return "Ya hiciste varias preguntas seguidas. Espera un rato y vuelve a intentarlo."
        case 503?: return "El asistente no está disponible ahora. Inténtalo más tarde."
        case 404?: return "No encontramos este evento."
        case 400?: return "Escribe una pregunta sobre el evento."
        default: return falloGeneral
        }
    }

    /// Mensaje y si es falta de señal, para un error que llegó antes o durante el flujo.
    static func mensajeParaError(_ error: Error) -> (mensaje: String, sinSenal: Bool) {
        if let api = error as? ApiError {
            if api.esSinSenal { return (api.mensaje, true) }
            return (mensajeDeEstado(api.codigo), false)
        }
        return (falloGeneral, false)
    }
}
