import Foundation

// La hora de 24 horas de las apps de operación (Puerta, Taquilla y Promotor), como en las maquetas v4 («sáb 27 feb · 21:00»).
//
// La app ya escribe todo en 24 horas (`Formato.hora`). Los textos que llegan del API pueden traer la hora de 12 horas
// («9:41 p. m.»): `V4Hora.a24` solo reescribe esas y deja todo lo demás igual. Es solo presentación: no cambia ningún dato.

enum V4Hora {

    /// «9:41 p. m.», «9:41 p.m.», «9:41 PM» o «9:41pm» (con cualquier espacio: `\s` de ICU incluye el que no se parte).
    private static let patron: String = "(\\d{1,2}):(\\d{2})\\s*([AaPp])\\.?\\s*[Mm]\\.?(?![A-Za-zÁÉÍÓÚáéíóúÑñ])"

    /// La misma hora en 24 horas con dos cifras: «9:41 p. m.» → «21:41»; «12:05 a. m.» → «00:05»; «12:30 p. m.» → «12:30».
    static func hora24(hora: Int, minuto: Int, esTarde: Bool) -> String {
        var h: Int = hora % 12
        if esTarde { h += 12 }
        return String(format: "%02d:%02d", h, minuto)
    }

    /// Un espacio y una mayúscula: ahí empieza otra frase.
    private static func empiezaFrase(_ resto: String) -> Bool {
        guard let espacio = resto.first, espacio.isWhitespace, let letra = resto.dropFirst().first else { return false }
        return letra.isUppercase
    }

    /// Reescribe toda hora de 12 horas del texto como de 24 horas. El texto sin horas de 12 horas queda idéntico.
    static func a24(_ texto: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: patron, options: []) else { return texto }
        let origen: NSString = texto as NSString
        let coincidencias: [NSTextCheckingResult] = regex.matches(
            in: texto, options: [], range: NSRange(location: 0, length: origen.length)
        )
        if coincidencias.isEmpty { return texto }
        var resultado: String = ""
        var cursor: Int = 0
        for coincidencia in coincidencias {
            resultado += origen.substring(with: NSRange(location: cursor, length: coincidencia.range.location - cursor))
            let hora: Int? = Int(origen.substring(with: coincidencia.range(at: 1)))
            let minuto: Int? = Int(origen.substring(with: coincidencia.range(at: 2)))
            let letra: String = origen.substring(with: coincidencia.range(at: 3)).lowercased()
            if let hora, let minuto, hora >= 1, hora <= 12, minuto <= 59 {
                resultado += hora24(hora: hora, minuto: minuto, esTarde: letra == "p")
                // «…de las 4:45 p. m. No se pudo…»: el punto de la abreviatura era también el de la frase.
                let resto: String = origen.substring(from: coincidencia.range.location + coincidencia.range.length)
                if origen.substring(with: coincidencia.range).hasSuffix("."), empiezaFrase(resto) { resultado += "." }
            } else {
                resultado += origen.substring(with: coincidencia.range)
            }
            cursor = coincidencia.range.location + coincidencia.range.length
        }
        resultado += origen.substring(from: cursor)
        return resultado
    }
}
