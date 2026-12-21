import Foundation

/// Pantalla de pago del comprador (maqueta 05): textos y cuentas puras. Todo sale de la cotización del servidor o de la
/// elección en pantalla; nada se inventa.
enum PagoMaquetaLogica {

    /// El método con el nombre que lleva en la lista de «Forma de pago».
    static func etiquetaDeMetodo(_ metodo: String) -> String {
        switch metodo.uppercased() {
        case "CARD": return "Tarjeta de crédito o débito"
        case "SPEI": return "SPEI"
        case "OXXO": return "OXXO"
        default: return metodo
        }
    }

    /// Las opciones de meses que se enseñan: «Un pago» siempre y, después, los planes que el servidor permite (sin repetir, de
    /// menos a más meses).
    static func planes(_ delServidor: [Int]) -> [Int] {
        let mas: [Int] = Array(Set(delServidor.filter { (n: Int) -> Bool in n > 1 })).sorted()
        return [1] + mas
    }

    /// «Un pago» o el número de meses («3», «6»…): el título de la ficha está encima, en «Meses sin intereses».
    static func tituloDePlan(_ meses: Int) -> String {
        meses <= 1 ? "Un pago" : String(meses)
    }

    /// Lo que lee VoiceOver en cada ficha de meses.
    static func etiquetaAccesibleDePlan(_ meses: Int) -> String {
        meses <= 1 ? "Un solo pago" : "\(meses) meses sin intereses"
    }

    /// «6 pagos de $306.90, sin intereses». Si el total no se parte exacto en centavos, «6 pagos de unos $306.91, sin intereses»
    /// (el banco hace el reparto final). `nil` con un solo pago o sin total.
    static func textoDeMensualidad(total: Double?, meses: Int) -> String? {
        guard let total, meses > 1, total > 0 else { return nil }
        let centavos: Int = Int((total * 100).rounded())
        let porPago: Int = centavos / meses
        let exacto: Bool = centavos % meses == 0
        // Si no es exacto, el primer pago lleva el centavo que sobra: se enseña el monto mayor.
        let montoVisible: Double = Double(exacto ? porPago : porPago + 1) / 100
        let monto: String = Formato.precio(montoVisible)
        return exacto
            ? "\(meses) pagos de \(monto), sin intereses"
            : "\(meses) pagos de unos \(monto), sin intereses"
    }

    /// Las líneas de «Ver desglose»: boletos, cargo por servicio, IVA y el total que dio el servidor.
    static func desglose(_ cotizacion: CotizacionCarrito, cantidad: Int) -> [CompradorLineaDesglose] {
        var lineas: [CompradorLineaDesglose] = [
            CompradorLineaDesglose(etiqueta: CompraTextos.boletos(cantidad), valor: Formato.precio(cotizacion.subtotal)),
        ]
        if cotizacion.fees > 0 {
            lineas.append(CompradorLineaDesglose(etiqueta: "Cargo por servicio", valor: Formato.precio(cotizacion.fees)))
        }
        if cotizacion.taxes > 0 {
            lineas.append(CompradorLineaDesglose(etiqueta: "IVA", valor: Formato.precio(cotizacion.taxes)))
        }
        lineas.append(CompradorLineaDesglose(etiqueta: "Total", valor: Formato.precio(cotizacion.total), esTotal: true))
        return lineas
    }

    /// «Los boletos llegan a» + el correo; `nil` si no hay correo escrito todavía.
    static func correoDeEntrega(_ correo: String) -> String? {
        let limpio: String = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.isEmpty ? nil : limpio
    }
}
