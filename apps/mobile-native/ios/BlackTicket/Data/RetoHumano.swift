import CryptoKit
import Foundation

/// Reto antibots (prueba de trabajo). El servidor lo pide con un 428 `HUMAN_CHALLENGE_REQUIRED` cuando
/// hay demasiada demanda; el teléfono lo resuelve solo, sin que la persona vea nada raro.
/// Port de Android: `data/HumanChallenge.kt`.
struct RetoEmitido: Hashable {
    let challengeId: String
    let salt: String
    let bits: Int
}

enum RetoHumano {

    /// Tope de intentos: el mismo que Android. Con 5 millones se resuelven retos de hasta ~22 bits.
    static let intentosMaximos = 5_000_000

    /// Misma regla que `HumanChallengeService.leadingZeroBits` del API: bits en cero al inicio del hash.
    static func ceroBitsIniciales(_ digest: [UInt8]) -> Int {
        var bits = 0
        for byte in digest {
            if byte == 0 {
                bits += 8
                continue
            }
            var mascara: UInt8 = 0x80
            while mascara != 0 {
                if byte & mascara != 0 { return bits }
                bits += 1
                mascara >>= 1
            }
        }
        return bits
    }

    /// Busca el contador cuyo SHA-256 de `salt:challengeId:contador` empieza con `bits` ceros.
    /// Devuelve `nil` si se cancela o no hay solución dentro del tope.
    static func resolverPrueba(salt: String, challengeId: String, bits: Int, tope: Int = intentosMaximos) -> String? {
        var contador = 0
        while contador < tope {
            if contador % 4096 == 0 && Task.isCancelled { return nil }
            let entrada = Data("\(salt):\(challengeId):\(contador)".utf8)
            let digest = SHA256.hash(data: entrada)
            if ceroBitsIniciales(Array(digest)) >= bits { return String(contador) }
            contador += 1
        }
        return nil
    }

    /// Resuelve en segundo plano y canjea el contador por el pase de despeje (`clearanceToken`).
    static func resolver(api: ApiClient, sessionId: String?, reto: RetoEmitido) async throws -> String {
        let contador: String? = await Task.detached(priority: .userInitiated) {
            resolverPrueba(salt: reto.salt, challengeId: reto.challengeId, bits: reto.bits)
        }.value
        guard let contador else {
            throw ApiError(
                codigo: 0, mensaje: "No se pudo completar la verificación. Inténtalo de nuevo.",
                mensajeServidor: nil, razon: "RETO_NO_RESUELTO", codigoError: nil,
                reintentarEnSegundos: nil, cuerpo: nil
            )
        }
        var cuerpo: [String: Any] = ["challengeId": reto.challengeId, "counter": contador]
        if let sessionId, !sessionId.isEmpty { cuerpo["sessionId"] = sessionId }
        let datos = try await api.post("inventory/challenge/solve", json: cuerpo, auth: false)
        let respuesta = try api.decodificar(RespuestaReto.self, de: datos)
        guard let pase = respuesta.clearanceToken, !pase.isEmpty else {
            throw ApiError(
                codigo: 0, mensaje: "No se pudo confirmar la verificación. Inténtalo de nuevo.",
                mensajeServidor: nil, razon: "RETO_SIN_PASE", codigoError: nil,
                reintentarEnSegundos: nil, cuerpo: nil
            )
        }
        return pase
    }

    /// `true` si el error del servidor pide resolver el reto.
    static func esRetoRequerido(_ error: Error) -> Bool {
        guard let api = error as? ApiError else { return false }
        if api.codigo == 428 { return true }
        let pista = [api.razon, api.codigoError, api.mensajeServidor].compactMap { $0 }.joined(separator: " ")
        return pista.range(of: "CHALLENGE_REQUIRED", options: .caseInsensitive) != nil
    }

    /// Lee el reto del cuerpo del error: `{"challenge": {"challengeId", "salt", "bits"}}` en cualquier nivel.
    static func retoDelCuerpo(_ cuerpo: Data?) -> RetoEmitido? {
        guard let cuerpo, let raiz = try? JSONSerialization.jsonObject(with: cuerpo) else { return nil }
        return buscarReto(en: raiz, profundidad: 0)
    }

    private static func buscarReto(en valor: Any, profundidad: Int) -> RetoEmitido? {
        guard profundidad < 4, let dic = valor as? [String: Any] else { return nil }
        if let reto = dic["challenge"] as? [String: Any],
           let id = reto["challengeId"] as? String, !id.isEmpty,
           let sal = reto["salt"] as? String, !sal.isEmpty,
           let bits = (reto["bits"] as? Int) ?? (reto["bits"] as? Double).map({ Int($0) }),
           bits >= 0 {
            return RetoEmitido(challengeId: id, salt: sal, bits: bits)
        }
        for (_, hijo) in dic {
            if let hallado = buscarReto(en: hijo, profundidad: profundidad + 1) { return hallado }
        }
        return nil
    }
}

/// `POST inventory/challenge/solve`.
struct RespuestaReto: Decodable {
    let clearanceToken: String?

    enum CodingKeys: String, CodingKey { case clearanceToken }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        clearanceToken = c.texto(.clearanceToken)
    }
}
