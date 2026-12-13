import Foundation

/// Ayudas para leer respuestas del API que no siempre traen el mismo tipo.
///
/// El servidor manda los importes (Prisma `Decimal`) a veces como número y a veces como texto,
/// y un `null` de JSON es un valor, no una llave ausente. Estas funciones leen sin lanzar error:
/// devuelven `nil` si la llave falta, es `null` o no se puede convertir.
extension KeyedDecodingContainer {

    /// Texto no vacío. Acepta también números (`12` → "12").
    func texto(_ llave: Key) -> String? {
        if let s = (try? decodeIfPresent(String.self, forKey: llave)) ?? nil {
            let limpio = s.trimmingCharacters(in: .whitespacesAndNewlines)
            return limpio.isEmpty ? nil : limpio
        }
        if let n = (try? decodeIfPresent(Int.self, forKey: llave)) ?? nil { return String(n) }
        if let d = (try? decodeIfPresent(Double.self, forKey: llave)) ?? nil { return String(d) }
        return nil
    }

    /// Número decimal. Acepta texto numérico («720.00»).
    func numero(_ llave: Key) -> Double? {
        if let d = (try? decodeIfPresent(Double.self, forKey: llave)) ?? nil { return d }
        if let s = (try? decodeIfPresent(String.self, forKey: llave)) ?? nil {
            return Double(s.trimmingCharacters(in: .whitespaces))
        }
        return nil
    }

    /// Entero. Acepta decimales sin parte fraccionaria y texto numérico.
    func entero(_ llave: Key) -> Int? {
        if let n = (try? decodeIfPresent(Int.self, forKey: llave)) ?? nil { return n }
        if let d = (try? decodeIfPresent(Double.self, forKey: llave)) ?? nil, d.isFinite, abs(d) < 9e18 { return Int(d) }
        if let s = (try? decodeIfPresent(String.self, forKey: llave)) ?? nil {
            return Int(s.trimmingCharacters(in: .whitespaces))
        }
        return nil
    }

    func booleano(_ llave: Key) -> Bool? {
        (try? decodeIfPresent(Bool.self, forKey: llave)) ?? nil
    }

    /// Lista que no falla si falta, es `null` o algún elemento viene mal: los malos se saltan.
    func lista<T: Decodable>(_ llave: Key, de tipo: T.Type = T.self) -> [T] {
        guard var anidado = try? nestedUnkeyedContainer(forKey: llave) else { return [] }
        var salida: [T] = []
        while !anidado.isAtEnd {
            if let elemento = try? anidado.decode(T.self) {
                salida.append(elemento)
            } else {
                // Avanza el cursor sin interpretar el elemento dañado.
                _ = try? anidado.decode(ElementoIgnorado.self)
            }
        }
        return salida
    }

    /// Objeto anidado opcional (`venue`, `policies`…). `nil` si falta o es `null`.
    func objeto<T: Decodable>(_ llave: Key, de tipo: T.Type = T.self) -> T? {
        (try? decodeIfPresent(T.self, forKey: llave)) ?? nil
    }
}

/// Sirve para saltar un elemento de una lista sin leerlo.
private struct ElementoIgnorado: Decodable {
    init(from decoder: Decoder) throws {}
}

/// Llave de diccionario para leer objetos con nombres que no se conocen de antemano.
struct ClaveDinamica: CodingKey {
    var stringValue: String
    var intValue: Int?
    init?(stringValue: String) { self.stringValue = stringValue; self.intValue = nil }
    init?(intValue: Int) { self.stringValue = String(intValue); self.intValue = intValue }
    init(_ texto: String) { self.stringValue = texto; self.intValue = nil }
}

extension Decoder {
    /// Contenedor con llaves dinámicas, útil cuando una misma cosa llega con nombres alternativos.
    func contenedorDinamico() throws -> KeyedDecodingContainer<ClaveDinamica> {
        try container(keyedBy: ClaveDinamica.self)
    }
}

extension KeyedDecodingContainer where Key == ClaveDinamica {
    func texto(_ nombre: String) -> String? { texto(ClaveDinamica(nombre)) }
    func numero(_ nombre: String) -> Double? { numero(ClaveDinamica(nombre)) }
    func entero(_ nombre: String) -> Int? { entero(ClaveDinamica(nombre)) }
    func booleano(_ nombre: String) -> Bool? { booleano(ClaveDinamica(nombre)) }
    func lista<T: Decodable>(_ nombre: String, de tipo: T.Type = T.self) -> [T] { lista(ClaveDinamica(nombre), de: tipo) }
    func objeto<T: Decodable>(_ nombre: String, de tipo: T.Type = T.self) -> T? { objeto(ClaveDinamica(nombre), de: tipo) }
}
