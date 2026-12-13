import Foundation

/// Lo que se captura en «Crear cuenta».
struct DatosRegistro: Equatable {
    var nombre = ""
    var apellido = ""
    var celular = ""
    var correo = ""
    var contrasena = ""
    /// Obligatoria: términos y aviso de privacidad.
    var aceptaTerminos = false
    /// Opcional: avisos de preventas.
    var aceptaPreventas = false
}

/// Un aviso por campo; `nil` = el campo está bien.
struct ErroresRegistro: Equatable {
    var nombre: String?
    var apellido: String?
    var celular: String?
    var correo: String?
    var contrasena: String?
    var terminos: String?

    var esValido: Bool {
        nombre == nil && apellido == nil && celular == nil && correo == nil && contrasena == nil && terminos == nil
    }
}

/// Las mismas reglas que el servidor (`validateRegistration` en `auth.service.ts`), para avisar antes
/// de enviar. El servidor sigue mandando: si rechaza algo, su mensaje se muestra tal cual.
enum ValidadorRegistro {

    static let contrasenaMinima = 8
    static let contrasenaMaxima = 128

    static func validar(_ d: DatosRegistro) -> ErroresRegistro {
        var e = ErroresRegistro()
        let nombre = d.nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        let apellido = d.apellido.trimmingCharacters(in: .whitespacesAndNewlines)
        if nombre.isEmpty || nombre.count > 80 { e.nombre = "Escribe tu nombre." }
        if apellido.isEmpty || apellido.count > 80 { e.apellido = "Escribe tu apellido." }
        if !correoValido(d.correo) { e.correo = "Escribe un correo válido." }
        if celularDiezDigitos(d.celular) == nil { e.celular = "El celular lleva 10 dígitos." }
        if d.contrasena.count < contrasenaMinima {
            e.contrasena = "La contraseña necesita 8 caracteres o más."
        } else if d.contrasena.count > contrasenaMaxima {
            e.contrasena = "La contraseña es demasiado larga."
        }
        if !d.aceptaTerminos { e.terminos = "Para crear tu cuenta acepta los términos y el aviso de privacidad." }
        return e
    }

    // MARK: Mensajes por campo (Entrar y Crear cuenta, igual que `ReglasRegistro` de Android)

    /// Qué falta en el correo, o `nil` si está bien.
    static func errorCorreo(_ c: String) -> String? {
        if c.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Escribe tu correo." }
        if !correoValido(c) { return "Revisa el correo: falta el @ o el dominio." }
        return nil
    }

    static func errorCelular(_ c: String) -> String? {
        if c.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Escribe tu celular." }
        if celularDiezDigitos(c) == nil { return "El celular lleva 10 dígitos." }
        return nil
    }

    /// `falta` es el mensaje si el campo está vacío («Escribe tu nombre.»).
    static func errorTexto(_ c: String, falta: String) -> String? {
        c.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? falta : nil
    }

    static func errorClaveNueva(_ c: String) -> String? {
        if c.isEmpty { return "Escribe una contraseña." }
        if c.count < contrasenaMinima || c.count > contrasenaMaxima { return "Necesita 8 caracteres o más." }
        return nil
    }

    static func correoValido(_ texto: String) -> Bool {
        let limpio = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        guard limpio.count <= 255 else { return false }
        return limpio.range(of: #"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$"#, options: .regularExpression) != nil
    }

    /// 10 dígitos nacionales. Acepta «+52 222 123 4567», «52…» y espacios o guiones.
    static func celularDiezDigitos(_ texto: String) -> String? {
        let digitos = texto.filter { $0.isASCII && $0.isNumber }
        let nacional = (digitos.count == 12 && digitos.hasPrefix("52")) ? String(digitos.dropFirst(2)) : digitos
        return nacional.count == 10 ? nacional : nil
    }

    /// Para mostrar mientras se escribe: «222 123 4567».
    static func celularConFormato(_ texto: String) -> String {
        var digitos = texto.filter { $0.isASCII && $0.isNumber }
        if digitos.count > 10, digitos.hasPrefix("52") { digitos = String(digitos.dropFirst(2)) }
        digitos = String(digitos.prefix(10))
        var salida = ""
        for (i, c) in digitos.enumerated() {
            if i == 3 || i == 6 { salida.append(" ") }
            salida.append(c)
        }
        return salida
    }

    /// Cuerpo de `POST auth/register`. El API normaliza el celular a `+52XXXXXXXXXX`.
    static func cuerpo(_ d: DatosRegistro) -> [String: Any] {
        [
            "firstName": d.nombre.trimmingCharacters(in: .whitespacesAndNewlines),
            "lastName": d.apellido.trimmingCharacters(in: .whitespacesAndNewlines),
            "email": d.correo.trimmingCharacters(in: .whitespacesAndNewlines),
            "phone": celularDiezDigitos(d.celular) ?? "",
            "password": d.contrasena,
            "acceptTerms": true,
            "marketingOptIn": d.aceptaPreventas,
        ]
    }
}
