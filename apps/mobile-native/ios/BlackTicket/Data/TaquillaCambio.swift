import Foundation

// Cambio de boletos en la taquilla (`POST taquilla/exchange`, controlador L267, servicio `exchange` L1383).
//
// El servidor VENDE lo nuevo (la zona y la cantidad elegidas, cobradas completas con efectivo o tarjeta) y DESPUÉS anula la venta
// vieja con el PIN del gerente: si lo nuevo ya no estaba libre, el cliente se queda con sus boletos de antes. Devuelve la orden
// nueva más `exchangedFrom`, `previousTotal` y `delta` (total nuevo menos total anterior).
//
// La diferencia manda lo que se hace en el mostrador:
//  - positiva: el cliente paga esa diferencia (lo nuevo cuesta más);
//  - negativa: se le devuelve esa diferencia (lo nuevo cuesta menos);
//  - cero: sin dinero de por medio.
// Lo que se calcula (cuerpos, textos, avisos) está en enums sin pantalla para probarse.

/// Cómo se paga lo nuevo en un cambio. El servidor solo acepta efectivo o tarjeta.
enum TaquillaPagoCambio: String, CaseIterable, Identifiable {
    case efectivo = "CASH"
    case tarjeta = "CARD"

    var id: String { return rawValue }

    var titulo: String {
        switch self {
        case .efectivo: return "Efectivo"
        case .tarjeta: return "Tarjeta"
        }
    }

    /// Con lo que pagó la venta de antes: una venta con tarjeta se cambia con tarjeta; lo demás, en efectivo.
    static func inicial(paraMetodo metodo: String?) -> TaquillaPagoCambio {
        return metodo == "Tarjeta" ? .tarjeta : .efectivo
    }
}

/// El cambio ya hecho: la orden nueva y las cifras de la diferencia.
struct TaquillaCambioHecho: Equatable {
    let nueva: TaquillaCobro
    let folioAnterior: String
    let totalAnterior: Double
    /// Total nuevo menos total anterior, tal como lo calculó el servidor.
    let diferencia: Double
}

extension TaquillaCambioHecho: Decodable {
    private enum Llaves: String, CodingKey { case exchangedFrom, previousTotal, delta }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        let cobro: TaquillaCobro = try TaquillaCobro(from: decoder)
        let anterior: Double = c.numero(.previousTotal) ?? 0
        self.nueva = cobro
        self.folioAnterior = c.texto(.exchangedFrom) ?? ""
        self.totalAnterior = anterior
        self.diferencia = c.numero(.delta) ?? (cobro.total - anterior)
    }
}

extension TaquillaCuerpos {
    /// `POST taquilla/exchange`. El PIN de gerente viaja en la petición y nunca se guarda; el cajero lo pone el servidor.
    static func cambio(
        orderId: String, sessionId: String, terminalId: String, ofertaId: String, cantidad: Int,
        pago: TaquillaPagoCambio, pin: String
    ) -> [String: Any] {
        return [
            "orderId": orderId,
            "sessionId": sessionId,
            "terminalId": terminalId,
            "newOfferId": ofertaId,
            "quantity": cantidad,
            "paymentMethod": pago.rawValue,
            "managerPin": pin,
        ]
    }
}

extension TaquillaServicio {
    /// `POST taquilla/exchange`: vende la zona y la cantidad nuevas y anula la venta de antes.
    func cambiar(
        orderId: String, sessionId: String, terminalId: String, ofertaId: String, cantidad: Int,
        pago: TaquillaPagoCambio, pin: String
    ) async throws -> TaquillaCambioHecho {
        let cuerpo: [String: Any] = TaquillaCuerpos.cambio(
            orderId: orderId, sessionId: sessionId, terminalId: terminalId, ofertaId: ofertaId, cantidad: cantidad,
            pago: pago, pin: pin
        )
        return try await api.post("taquilla/exchange", json: cuerpo, como: TaquillaCambioHecho.self)
    }
}

enum TaquillaCambioReglas {

    /// Menos de un centavo es cero: dos cotizaciones iguales no deben dar «$0.00 a favor».
    static func diferencia(nuevo: Double, anterior: Double) -> Double {
        let d: Double = ((nuevo - anterior) * 100).rounded() / 100
        return abs(d) < 0.005 ? 0 : d
    }

    /// Lo que se hace con el dinero, en una frase: «Cobra $120.00 más», «Devuelve $80.00 al cliente» o «Sin diferencia».
    static func textoDeDiferencia(_ diferencia: Double, pago: TaquillaPagoCambio) -> String {
        if diferencia > 0 {
            let importe: String = Formato.moneda(diferencia, centavos: true)
            return pago == .tarjeta ? "Cobra \(importe) más en la terminal" : "Cobra \(importe) más en efectivo"
        }
        if diferencia < 0 {
            let importe: String = Formato.moneda(abs(diferencia), centavos: true)
            return pago == .tarjeta
                ? "Devuelve \(importe) a la tarjeta desde la terminal del banco"
                : "Devuelve \(importe) en efectivo al cliente"
        }
        return "Sin diferencia: no se mueve dinero"
    }

    /// El título corto de la cifra: «A cobrar», «A devolver» o «Diferencia».
    static func rotuloDeDiferencia(_ diferencia: Double) -> String {
        if diferencia > 0 { return "A cobrar" }
        if diferencia < 0 { return "A devolver" }
        return "Diferencia"
    }

    /// ¿Se puede mandar? Zona elegida distinta o cantidad distinta, PIN completo y una cifra ya cotizada.
    static func puedeConfirmar(
        ofertaId: String?, ofertaActualId: String?, cantidad: Int, cantidadActual: Int, pin: String, cotizado: Bool
    ) -> Bool {
        guard let ofertaId, !ofertaId.isEmpty, cotizado else { return false }
        if !TaquillaAnular.pinCompleto(pin) { return false }
        return ofertaId != ofertaActualId || cantidad != cantidadActual
    }

    /// Aviso para la persona cuando el servidor no hace el cambio. Los mensajes del API vienen en inglés casi siempre.
    static func aviso(_ error: Error) -> String {
        guard let api = error as? ApiError else { return "No pudimos hacer el cambio. Inténtalo de nuevo." }
        let servidor: String = api.mensajeServidor ?? ""
        if api.codigo == 0 {
            return "Sin señal. Revisa el Corte antes de intentarlo otra vez: puede que el cambio sí se haya hecho."
        }
        if servidor.contains("current shift") { return "Solo se cambian ventas del turno que está abierto." }
        if servidor.contains("Active session") { return "Abre la caja otra vez para poder hacer cambios." }
        if servidor.contains("another cashier") { return "Esa venta la hizo otro cajero. Pídele a un supervisor que la cambie." }
        if servidor.contains("Completed order") || servidor.contains("Cannot void order") {
            return "Esa venta ya no se puede cambiar: ya estaba anulada o reembolsada."
        }
        if servidor.contains("Only taquilla orders") { return "Solo se cambian ventas hechas en taquilla." }
        if servidor.contains("ya se anuló") { return "Esa venta ya se anuló o se cambió." }
        return TaquillaErrores.aviso(error, porOmision: "No pudimos hacer el cambio. Inténtalo de nuevo.")
    }
}
