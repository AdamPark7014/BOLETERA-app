import Foundation

/// Qué hacer al tocar «Cobrar» según lo que hay apartado.
enum AlCobrar: Equatable {
    case cobrar, reapartar, bloquear
}

/// Lo apartado y lo que se cobra tienen que ser LA MISMA venta (función, zona, cantidad y asientos). El API contesta 400
/// `HOLDS_MISMATCH` si no cuadran, así que la app nunca manda `holdIds` de otra venta: se sueltan y se apartan los suyos, y si no se
/// puede, no se cobra. Mismo contrato que Android (`ApartadoDeVenta`).
enum ApartadoDeVenta {
    static let cambio = "La venta cambió: se están apartando sus lugares. Revisa y toca «Cobrar» otra vez."
    static let sinApartarTrasCambio =
        "La venta cambió y no se pudieron apartar sus lugares. No se puede cobrar: cierra el cobro y vuelve a abrirlo."

    static func clave(sessionId: String, venta: TaquillaVenta) -> String {
        let partes: [String] = [
            sessionId, venta.eventId, venta.offerId, String(venta.cantidad), venta.asientos.sorted().joined(separator: ","),
        ]
        return partes.joined(separator: "|")
    }

    /// Los ids que se pueden mandar con esta venta: solo si se apartaron para ella.
    static func holdIds(_ apartado: TaquillaApartado?, claveApartada: String?, claveVenta: String?) -> [String]? {
        guard let apartado, let claveVenta, claveApartada == claveVenta else { return nil }
        return apartado.holdIds
    }

    /// ¿Lo elegido está garantizado por lo que esta caja ya apartó? Entonces «libres» (que ya descuenta esos lugares) no puede quitar
    /// la zona ni bajar la cantidad a media venta.
    static func eleccionAsegurada(cobroAbierto: Bool, hayApartado: Bool, claveApartada: String?, claveVenta: String?) -> Bool {
        return cobroAbierto && hayApartado && claveVenta != nil && claveApartada == claveVenta
    }

    /// `cambioPendiente`: la venta cambió con lugares apartados y todavía no se apartan los suyos.
    static func alCobrar(hayApartado: Bool, claveApartada: String?, claveVenta: String?, cambioPendiente: Bool) -> AlCobrar {
        if hayApartado { return claveApartada == claveVenta ? .cobrar : .reapartar }
        return cambioPendiente ? .bloquear : .cobrar
    }

    /// El servidor dijo que los apartados mandados no son los lugares de la venta.
    static func noSonLosLugares(_ error: Error) -> Bool {
        guard let api = error as? ApiError else { return false }
        return api.codigo == 400 && api.codigoError == "HOLDS_MISMATCH"
    }
}
