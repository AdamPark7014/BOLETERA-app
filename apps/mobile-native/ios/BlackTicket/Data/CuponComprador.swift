import Foundation

/// Lo que dice el servidor de un cupón: `POST campaigns/validate-code` → `{ valid, reason }`. Gemela de `ResultadoDeCodigo` de
/// Android (`data/PagoDecisiones.kt`).
enum ResultadoCodigo: Equatable {
    case aplicado(String)
    case noAplica(String)
}

/// Decisiones puras del cupón en el pago. El total que se cobra es SIEMPRE el del servidor (`pricing/calculate-cart` y
/// `orders`): aquí solo se decide qué se manda y qué se le dice a la persona.
enum CuponLogica {
    static let motivoPorOmision = "Ese código no existe o no aplica a esta función."
    static let avisoSinDescuento = "Ese código no descuenta nada en esta compra, así que lo quitamos. El total es el normal."

    /// El código recortado, o nil si no hay nada que mandar.
    static func limpio(_ codigo: String?) -> String? {
        let t = (codigo ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }

    /// El motivo del servidor con punto («Código vencido.», «Código aún no vigente.», «Código agotado.»), salvo el genérico
    /// «Código inválido», que no da pistas.
    static func motivo(_ razon: String?) -> String {
        let r = (razon ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if r.isEmpty || r.caseInsensitiveCompare("Código inválido") == .orderedSame { return motivoPorOmision }
        guard let ultimo = r.last else { return motivoPorOmision }
        return ".!?…".contains(ultimo) ? r : r + "."
    }

    /// `respuestaOk` es el 2xx del servidor. Un 200 con `valid:false` (código falso o vencido) NO es «aplicado».
    static func leerValidacion(codigo: String, respuestaOk: Bool, cuerpo: Data?) -> ResultadoCodigo {
        let objeto: [String: Any]? = cuerpo.flatMap { (d: Data) -> [String: Any]? in
            (try? JSONSerialization.jsonObject(with: d)) as? [String: Any]
        }
        let valido: Bool
        if let objeto, let v = objeto["valid"] {
            valido = respuestaOk && ((v as? Bool) ?? true)
        } else {
            valido = respuestaOk
        }
        if valido {
            return .aplicado((limpio(codigo) ?? codigo).uppercased())
        }
        return .noAplica(motivo(objeto?["reason"] as? String))
    }

    /// El servidor ignora en silencio un código que no descuenta (de otra organización, bajo su monto mínimo, vencido a media
    /// compra): la cotización llega sin descuento. Con un cupón aplicado y descuento cero no se presume «aplicado».
    static func sinEfecto(codigo: String?, descuento: Double) -> Bool {
        limpio(codigo) != nil && descuento <= 0
    }

    /// ¿Un error de cotización frena el pago? Con tipos de comprador elegidos sí; con un cupón aplicado también (el total que
    /// se ve llevaría un descuento que el servidor no confirmó). Sin tipos ni cupón basta el total estimado.
    static func cotizacionImpideElPago(error: String?, seleccion: [String: Int], codigo: String?) -> Bool {
        error != nil && (!seleccion.isEmpty || limpio(codigo) != nil)
    }
}
