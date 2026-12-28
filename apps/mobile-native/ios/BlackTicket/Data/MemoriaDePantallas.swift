import Foundation

/// Lo último que leyó cada módulo, mientras dura la sesión: al volver a entrar se ve al instante y los datos nuevos lo reemplazan.
/// Vive solo en memoria y se borra con cualquier cierre de sesión. Los formularios no lo usan: siempre arrancan de lo que diga la API.
@MainActor
enum MemoriaDePantallas {
    private static var datos: [String: Any] = [:]

    static func leer<T>(_ clave: String) -> T? { datos[clave] as? T }

    static func guardar(_ clave: String, _ valor: Any) { datos[clave] = valor }

    static func borrar() { datos = [:] }

    /// Con qué abre una pantalla: lo último leído o, la primera vez, cargando.
    static func estado<T>(_ clave: String) -> EstadoCarga<T> {
        guard let valor: T = leer(clave) else { return .cargando }
        return .listo(valor)
    }
}
