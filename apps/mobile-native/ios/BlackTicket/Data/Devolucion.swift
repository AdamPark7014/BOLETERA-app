import Foundation

/// «Cancelada · dinero devuelto»: una orden cobrada sin boletos y devuelta entera queda CANCELLED para no contar como venta,
/// y en pantalla hay que decir que el dinero ya volvió, cuánto y cuándo. El API manda `devolucion` solo en ese caso; si no
/// viene, se queda la etiqueta de siempre. Mismos textos que la web. Gemelo de `data/Devolucion.kt` (Android).
struct Devolucion: Equatable {
    let monto: Double
    let moneda: String
    let fecha: String
    /// Quién del equipo la cerró: solo llega a las pantallas del personal; al comprador no se le manda.
    var por: String? = nil

    static let etiqueta: String = "Cancelada · dinero devuelto"

    /// `monto` y `fecha` ya vienen escritos como los muestra la pantalla.
    static func fraseDelComprador(monto: String, fecha: String) -> String {
        "Devueltos \(monto) el \(fecha) por el organizador."
    }

    static func fraseDelPersonal(monto: String, fecha: String, por: String?) -> String {
        let quien: String = (por ?? "").isEmpty ? "" : " por \(por ?? "")"
        return "Devueltos \(monto) el \(fecha)\(quien)."
    }
}

extension Devolucion: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        guard let monto = c.numero("monto"), let fecha = c.texto("fecha") else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Devolución incompleta"))
        }
        self.init(monto: monto, moneda: c.texto("moneda") ?? "MXN", fecha: fecha, por: c.texto("por"))
    }
}
