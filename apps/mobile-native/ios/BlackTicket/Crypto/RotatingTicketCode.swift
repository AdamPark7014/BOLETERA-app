import CryptoKit
import Foundation

/// Código rotativo del boleto, generado EN EL TELÉFONO.
///
/// Port exacto de Android (`crypto/RotatingTicketCode.kt`) y del servidor
/// (`packages/crypto/src/index.ts`). Si una sola letra de aquí cambia, el escáner deja
/// de reconocer los boletos y NINGUNO abre la puerta. La prueba `RotatingTicketCodeTests`
/// usa los mismos vectores que Android y que el servidor.
///
/// Por qué se calcula en el teléfono: la puerta es donde peor hay cobertura. Con la clave
/// derivada de SU boleto (`signingKey`) la app funciona en modo avión. La clave no es el
/// secreto maestro: solo firma ese boleto.
///
/// Contrato:
///
///     ventana = floor(ahoraMs / 15000)
///     firma   = HMAC_SHA256(claveBoleto, "v2:<ticketId>:<eventId>:<ventana>")
///               truncada a los primeros 32 caracteres hexadecimales
///     payload = {"v":2,"t":<ticketId>,"e":<eventId>,"s":"v2.<firma>"}
///
/// El escáner acepta la ventana actual y la anterior (30 s de gracia).
enum RotatingTicketCode {

    /// Duración de cada ventana. El servidor usa el mismo valor.
    static let rotationSeconds = 15

    /// La firma se trunca a 32 hex (128 bits) para que el QR sea chico y se lea rápido.
    private static let signatureHexLength = 32

    private static let v2Prefix = "v2."

    enum Fallo: Error, Equatable {
        /// La clave del boleto no es hexadecimal o tiene un número impar de dígitos.
        case claveInvalida
    }

    /// Ventana temporal vigente.
    static func windowAt(_ nowMillis: Int64) -> Int64 {
        nowMillis / Int64(rotationSeconds * 1000)
    }

    /// Milisegundos que faltan para que el código cambie. Alimenta la cuenta atrás.
    static func millisUntilNextWindow(_ nowMillis: Int64) -> Int64 {
        let periodo = Int64(rotationSeconds * 1000)
        return periodo - (nowMillis % periodo)
    }

    /// Hora actual en milisegundos desde 1970 (la misma escala que usa el servidor).
    static func ahoraMillis(_ fecha: Date = Date()) -> Int64 {
        Int64((fecha.timeIntervalSince1970 * 1000).rounded(.down))
    }

    /// Firma de una ventana concreta.
    /// - Parameter signingKeyHex: clave por boleto que entregó el servidor, en hexadecimal.
    static func sign(signingKeyHex: String, ticketId: String, eventId: String, window: Int64) throws -> String {
        let clave = SymmetricKey(data: try hexToBytes(signingKeyHex))
        // UTF-8, igual que el servidor. Con otra codificación el caso de la eñe se pone rojo.
        let mensaje = Data("v2:\(ticketId):\(eventId):\(window)".utf8)
        let codigo = HMAC<SHA256>.authenticationCode(for: mensaje, using: clave)
        return String(bytesToHex(Array(codigo)).prefix(signatureHexLength))
    }

    /// Payload completo del QR para este instante.
    ///
    /// El JSON se arma a mano y con las claves en el mismo orden que el servidor: un byte
    /// de diferencia salta a la vista al depurar.
    static func payload(signingKeyHex: String, ticketId: String, eventId: String, nowMillis: Int64) throws -> String {
        let firma = v2Prefix + (try sign(
            signingKeyHex: signingKeyHex,
            ticketId: ticketId,
            eventId: eventId,
            window: windowAt(nowMillis)
        ))
        return "{\"v\":2,\"t\":\(quote(ticketId)),\"e\":\(quote(eventId)),\"s\":\(quote(firma))}"
    }

    // MARK: utilidades

    /// Solo escapa comillas y diagonal inversa, como el port de Android.
    static func quote(_ valor: String) -> String {
        var salida = "\""
        for c in valor {
            switch c {
            case "\"": salida += "\\\""
            case "\\": salida += "\\\\"
            default: salida.append(c)
            }
        }
        salida += "\""
        return salida
    }

    static func hexToBytes(_ hex: String) throws -> Data {
        let escalares = Array(hex.unicodeScalars)
        guard escalares.count % 2 == 0 else { throw Fallo.claveInvalida }
        var bytes = [UInt8]()
        bytes.reserveCapacity(escalares.count / 2)
        var i = 0
        while i < escalares.count {
            guard let alto = digitoHex(escalares[i]), let bajo = digitoHex(escalares[i + 1]) else {
                throw Fallo.claveInvalida
            }
            bytes.append(UInt8((alto << 4) | bajo))
            i += 2
        }
        return Data(bytes)
    }

    private static func digitoHex(_ c: Unicode.Scalar) -> Int? {
        switch c.value {
        case 0x30...0x39: return Int(c.value) - 0x30          // 0-9
        case 0x61...0x66: return Int(c.value) - 0x61 + 10     // a-f
        case 0x41...0x46: return Int(c.value) - 0x41 + 10     // A-F
        default: return nil
        }
    }

    private static let digitos = Array("0123456789abcdef")

    static func bytesToHex(_ bytes: [UInt8]) -> String {
        var salida = ""
        salida.reserveCapacity(bytes.count * 2)
        for b in bytes {
            salida.append(digitos[Int(b >> 4)])
            salida.append(digitos[Int(b & 0x0F)])
        }
        return salida
    }
}
