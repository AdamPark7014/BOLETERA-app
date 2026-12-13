import Foundation
import Security

/// Llavero de iOS (Keychain). Aquí viven el token de sesión y las claves de firma de
/// los boletos: son la credencial de entrada, nunca van en UserDefaults ni en logs.
///
/// `AfterFirstUnlockThisDeviceOnly`: sirve con el teléfono bloqueado después del primer
/// desbloqueo (la puerta no espera), y no se copia a otro teléfono por respaldo.
enum Llavero {
    private static let servicio = "mx.boletera.mobile"

    static func leer(_ clave: String) -> Data? {
        var consulta = base(clave)
        consulta[kSecReturnData as String] = true
        consulta[kSecMatchLimit as String] = kSecMatchLimitOne
        var resultado: AnyObject?
        let estado = SecItemCopyMatching(consulta as CFDictionary, &resultado)
        guard estado == errSecSuccess else { return nil }
        return resultado as? Data
    }

    static func leerTexto(_ clave: String) -> String? {
        guard let datos = leer(clave) else { return nil }
        return String(data: datos, encoding: .utf8)
    }

    @discardableResult
    static func guardar(_ datos: Data, clave: String) -> Bool {
        let consulta = base(clave)
        let cambios: [String: Any] = [kSecValueData as String: datos]
        let estado = SecItemUpdate(consulta as CFDictionary, cambios as CFDictionary)
        if estado == errSecSuccess { return true }
        if estado == errSecItemNotFound {
            var nuevo = consulta
            nuevo[kSecValueData as String] = datos
            nuevo[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            return SecItemAdd(nuevo as CFDictionary, nil) == errSecSuccess
        }
        return false
    }

    @discardableResult
    static func guardarTexto(_ texto: String, clave: String) -> Bool {
        guardar(Data(texto.utf8), clave: clave)
    }

    static func borrar(_ clave: String) {
        SecItemDelete(base(clave) as CFDictionary)
    }

    private static func base(_ clave: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: servicio,
            kSecAttrAccount as String: clave,
        ]
    }
}

/// Dónde se guardan los secretos. En la app es el Llavero; en las pruebas, la memoria.
protocol AlmacenSeguro: AnyObject {
    func leer(_ clave: String) -> Data?
    func guardar(_ datos: Data, clave: String)
    func borrar(_ clave: String)
}

extension AlmacenSeguro {
    func leerTexto(_ clave: String) -> String? {
        leer(clave).flatMap { String(data: $0, encoding: .utf8) }
    }
    func guardarTexto(_ texto: String, clave: String) {
        guardar(Data(texto.utf8), clave: clave)
    }
}

final class AlmacenLlavero: AlmacenSeguro {
    func leer(_ clave: String) -> Data? { Llavero.leer(clave) }
    func guardar(_ datos: Data, clave: String) { Llavero.guardar(datos, clave: clave) }
    func borrar(_ clave: String) { Llavero.borrar(clave) }
}

/// Para pruebas: no toca el Llavero del sistema.
final class AlmacenMemoria: AlmacenSeguro {
    private var datos: [String: Data] = [:]
    func leer(_ clave: String) -> Data? { datos[clave] }
    func guardar(_ valor: Data, clave: String) { datos[clave] = valor }
    func borrar(_ clave: String) { datos[clave] = nil }
    var claves: [String] { Array(datos.keys) }
}
