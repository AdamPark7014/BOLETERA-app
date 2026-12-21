import Foundation

// Ajustes de la caja desde el teléfono (Perfil de la taquilla, solo para quien gerencia): la diferencia de efectivo que pide el
// PIN de gerente al cerrar la caja, las horas que una función ya empezada se sigue ofreciendo, y el PIN de gerente.
//
//   · `GET taquilla/settings` y `POST taquilla/settings` (`posCashVariancePinThreshold`, `posEventsLookbackHours`).
//   · `POST taquilla/manager-pin` (`organizationId`, `pin`, `currentPin`).
//
// La regla vive en el API (`pos-org-settings.ts`: horas de 1 a 168, umbral desde 0); aquí solo se valida lo mismo antes de enviar
// para decirlo en palabras. Ninguna de las dos escrituras se reintenta sola, y el PIN viaja en la petición y nunca se guarda.

struct TaquillaAjustesCaja: Equatable {
    /// Pesos de diferencia a partir de los cuales el cierre pide el PIN de gerente.
    var umbral: Double
    /// Horas después de empezar que una función se sigue ofreciendo en la taquilla.
    var horas: Int
}

enum TaquillaAjustesReglas {
    static let horasMinimas: Int = 1
    static let horasMaximas: Int = 168
    static let pinMinimo: Int = 4
    static let pinMaximo: Int = 8
    /// Lo que el API usa mientras la organización no haya elegido otra cosa.
    static let umbralPorOmision: Double = 50
    static let horasPorOmision: Int = 12

    private static func es(_ rol: String?, _ roles: Set<String>) -> Bool {
        guard let r = rol?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased(), !r.isEmpty else { return false }
        return roles.contains(r)
    }

    /// `POST taquilla/settings` (controlador: supervisión, administración y gerencia).
    static func puedeCambiarAjustes(rol: String?) -> Bool {
        return es(rol, ["TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN", "VENUE_MANAGER", "PROMOTER", "ADMIN", "SUPER_ADMIN"])
    }

    /// `POST taquilla/manager-pin`: administración, gerencia y promotor (la supervisión de caja no cambia el PIN).
    static func puedeCambiarPin(rol: String?) -> Bool {
        return es(rol, ["VENUE_MANAGER", "PROMOTER", "ADMIN", "SUPER_ADMIN"])
    }

    static func leer(_ datos: Data) throws -> TaquillaAjustesCaja {
        let o: [String: Any] = try NegJSON.objeto(datos)
        let umbral: Double = AdminLecturaJSON.finito(o["cashVariancePinThreshold"]) ?? umbralPorOmision
        let horas: Int = MapaJSON.entero(o["eventsLookbackHours"]) ?? horasPorOmision
        return TaquillaAjustesCaja(umbral: max(0, umbral), horas: min(max(horas, horasMinimas), horasMaximas))
    }

    /// El monto que se escribió («50», «50.5», «$1,000»); `nil` si no es un número de pesos válido (0 o más).
    static func umbral(_ texto: String) -> Double? {
        let limpio: String = texto
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "$", with: "")
            .replacingOccurrences(of: ",", with: "")
        guard !limpio.isEmpty, let d = Double(limpio), d.isFinite, d >= 0, d <= 1_000_000 else { return nil }
        return d
    }

    /// Las horas que se escribieron; `nil` si no son un entero de 1 a 168.
    static func horas(_ texto: String) -> Int? {
        let limpio: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let n = Int(limpio), n >= horasMinimas, n <= horasMaximas else { return nil }
        return n
    }

    /// El PIN: solo dígitos, de 4 a 8.
    static func pinValido(_ texto: String) -> Bool {
        let n: Int = texto.count
        guard n >= pinMinimo, n <= pinMaximo else { return false }
        for c in texto where !c.isASCII || !c.isNumber { return false }
        return true
    }

    /// «50» o «50.5»: lo que se pone en el campo al abrir.
    static func textoDeUmbral(_ valor: Double) -> String {
        if valor == valor.rounded() { return String(Int(valor)) }
        return String(valor)
    }

    static func cuerpo(umbral: Double, horas: Int) -> [String: Any] {
        return ["posCashVariancePinThreshold": umbral, "posEventsLookbackHours": horas]
    }

    static func cuerpoPin(organizacionId: String, pin: String, pinActual: String) -> [String: Any] {
        var cuerpo: [String: Any] = ["organizationId": organizacionId, "pin": pin]
        if !pinActual.isEmpty { cuerpo["currentPin"] = pinActual }
        return cuerpo
    }

    /// Lo que se le dice a la persona cuando falla una de las dos escrituras.
    static func aviso(_ error: Error) -> String {
        if let api = error as? ApiError {
            if api.esSinSenal {
                return "Sin señal. No se guardó nada: revisa la conexión e inténtalo otra vez."
            }
            if api.codigo == 403 {
                let servidor: String = (api.mensajeServidor ?? "").lowercased()
                // Tras 5 fallos seguidos el API bloquea el PIN 15 minutos: se dice tal cual para que no sigan probando.
                if servidor.contains("demasiados intentos") { return api.mensajeServidor ?? api.mensaje }
                if servidor.contains("pin") { return "El PIN actual no es correcto." }
                return "Tu cuenta no puede cambiar esto. Pídeselo a un administrador."
            }
            if api.codigo == 401 { return "Tu sesión venció. Entra otra vez." }
            if api.codigo >= 400 && api.codigo < 500 { return api.mensaje }
        }
        return "No supimos si se guardó. Cierra esta hoja y vuelve a abrirla para ver lo que quedó."
    }
}

extension TaquillaServicio {
    /// `GET taquilla/settings`.
    func ajustesDeCaja() async throws -> TaquillaAjustesCaja {
        let datos: Data = try await api.get("taquilla/settings")
        return try TaquillaAjustesReglas.leer(datos)
    }

    /// `POST taquilla/settings`: devuelve lo que quedó guardado.
    func guardarAjustesDeCaja(umbral: Double, horas: Int) async throws -> TaquillaAjustesCaja {
        let cuerpo: [String: Any] = TaquillaAjustesReglas.cuerpo(umbral: umbral, horas: horas)
        let datos: Data = try await api.post("taquilla/settings", json: cuerpo, reintentar503: false)
        return try TaquillaAjustesReglas.leer(datos)
    }

    /// `POST taquilla/manager-pin`: pone o cambia el PIN de gerente. Con un PIN ya puesto, el actual es obligatorio.
    func cambiarPinDeGerente(organizacionId: String, pin: String, pinActual: String) async throws {
        let cuerpo: [String: Any] = TaquillaAjustesReglas.cuerpoPin(organizacionId: organizacionId, pin: pin, pinActual: pinActual)
        _ = try await api.post("taquilla/manager-pin", json: cuerpo, reintentar503: false)
    }
}
