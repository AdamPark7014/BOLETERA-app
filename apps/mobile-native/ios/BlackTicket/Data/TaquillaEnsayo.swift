import Foundation

// Ensayo del cobro (25-12-2026), gemelo de `TaquillaEnsayo.kt`: con los lugares ya apartados, el total de la hoja sale de
// `POST taquilla/checkout/ensayo`, que arma la orden igual que el cobro (precio del apartado y su tope) sin crear nada. Con
// tarjeta o mixto el servidor además confirma y alarga el apartado ANTES de enseñar la cifra de la terminal; si algo de eso
// no se confirma, no se cobra. Lógica pura (`TaquillaEnsayoTests.swift`).

enum TaquillaEnsayo {
    static let ruta = "taquilla/checkout/ensayo"
    static let noSePudo = "No se pudo confirmar el total. No se cobró: vuelve a intentarlo."

    /// El cuerpo del cobro sin efectivo, partes ni clave de venta: el precio no depende de cómo se reparta. El mixto va
    /// marcado (`mixed`): sin eso el servidor lo cotizaba como efectivo y luego cobraba como mixto.
    static func cuerpo(
        terminalId: String, sessionId: String, cajeroId: String?, venta: TaquillaVenta, comprador: TaquillaComprador,
        holdIds: [String], total: Double? = nil, ventasSinRespuesta: [String] = []
    ) -> [String: Any] {
        // Un mixto con sus dos partes (contra el total que se ve): el servidor dice si suman y cuánto queda en efectivo.
        let efectivo: Double = venta.efectivoMixto ?? 0
        let conDosPartes: Bool = venta.metodo == .mixto && efectivo > 0.004 && efectivo < (total ?? 0) - 0.004
        var cuerpo = TaquillaCuerpos.cobro(
            terminalId: terminalId, sessionId: sessionId, cajeroId: cajeroId, venta: venta, clientSaleId: "",
            recibido: nil, cambio: nil, comprador: comprador, pin: nil, motivo: nil, total: conDosPartes ? total : nil,
            holdIds: holdIds, ventasSinRespuesta: ventasSinRespuesta
        )
        if var datos = cuerpo["checkoutData"] as? [String: Any] {
            datos.removeValue(forKey: "clientSaleId")
            if venta.metodo == .mixto { datos["mixed"] = true }
            cuerpo["checkoutData"] = datos
        }
        return cuerpo
    }

    /// La venta que se guarda sin señal nunca lleva `totalEnsayado`: se cobra al subirla, con lo que valga entonces.
    static func sinEnsayo(_ cuerpo: [String: Any]) -> [String: Any] {
        var cuerpo = cuerpo
        if var datos = cuerpo["checkoutData"] as? [String: Any] {
            datos.removeValue(forKey: "totalEnsayado")
            datos.removeValue(forKey: "ventasSinRespuesta")
            cuerpo["checkoutData"] = datos
        }
        return cuerpo
    }

    /// 429, 5xx o la red: la ruta está y no contestó. Otro «no» del servidor se dice con sus palabras.
    static func mensaje(_ error: Error) -> String {
        guard let api = error as? ApiError, api.codigo != 0, api.codigo != 429, api.codigo < 500 else { return noSePudo }
        return TaquillaErrores.aviso(error, porOmision: noSePudo)
    }

    /// 404 de una ruta que no existe (API anterior): no trae `code`. Con `code` es un «no» del servidor de ahora
    /// (terminal, función o apartado que no encontró): se enseña y la terminal no se abre.
    static func rutaInexistente(_ error: Error) -> Bool {
        guard let api = error as? ApiError, api.codigo == 404, api.mensajeServidor?.hasPrefix("Cannot ") == true
        else { return false }
        let cuerpo = api.cuerpo.flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? [String: Any] }
        return (cuerpo?["code"] as? String ?? "").isEmpty
    }

    /// Por qué no se abre la terminal si el apartado no quedó confirmado (los mismos textos que la web y Android).
    /// `nil` = API anterior sin la ruta (`rutaInexistente`): se sigue como antes.
    static func motivoSinApartado(_ error: Error) -> String? {
        if rutaInexistente(error) { return nil }
        let api = error as? ApiError
        if api?.codigo == 404 {
            let dice = TaquillaErrores.aviso(error, porOmision: "No se pudo confirmar el apartado")
            return "\(dice.trimmingCharacters(in: CharacterSet(charactersIn: "."))). No se cobró."
        }
        switch api?.codigoError ?? "" {
        case "HOLD_EXPIRED":
            return "El apartado venció. No se cobró: elige los lugares otra vez."
        case "HOLD_NOT_YOURS":
            return "Ese apartado ya no es de esta caja. No se cobró: elige los lugares otra vez."
        case "HOLD_CONVERTED":
            return "Esos lugares ya aparecen vendidos. No se cobró: revisa las últimas ventas."
        case "SEAT_PAYING":
            return "Esos lugares ya se están cobrando. No se cobró: revisa las últimas ventas."
        case "HOLD_RENEW_LIMIT":
            return "Ya no queda tiempo para cobrar con terminal. No se cobró: vuelve a la venta y abre «Cobrar» otra vez."
        default:
            return "No se pudo confirmar el apartado. No se cobró: revisa la conexión y vuelve a cobrar."
        }
    }

    /// «Efectivo $450.00 · Tarjeta $500.00 · En efectivo ahorra $50.00». Los importes son los del servidor (`methodTotals`
    /// y `methodSavings`); aquí no se calcula nada. `nil` cuando todas las formas cuestan igual.
    static func textoPorForma(porForma: [String: Double], ahorros: [String: Double]) -> String? {
        var partes: [String] = [("CASH", "Efectivo"), ("CARD", "Tarjeta")].compactMap { par -> String? in
            guard let monto = porForma[par.0] else { return nil }
            return "\(par.1) \(Formato.moneda(monto))"
        }
        if partes.isEmpty { return nil }
        if let ahorro = ahorros["CASH"], ahorro >= 0.01 { partes.append("En efectivo ahorra \(Formato.moneda(ahorro))") }
        return partes.joined(separator: " · ")
    }
}
