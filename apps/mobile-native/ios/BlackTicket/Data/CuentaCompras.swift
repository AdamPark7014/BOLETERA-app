import Foundation

// Mis compras: lo que `GET orders/mine` dice de cada orden, convertido a lo que una persona necesita saber (qué pasó con mi
// dinero, qué falta y qué puedo hacer). Gemelo de `data/MisCompras.kt` (Android). Las reglas son un espejo de
// `apps/web/lib/refund-policy.ts`: NINGUNA pantalla escribe un plazo por su cuenta; sale del par de días que manda el API.

/// Cómo está una compra, en palabras de quien compró.
enum EstadoDeCompra: Equatable {
    case pagada
    case porPagar
    /// Quedó por pagar y se acabó el tiempo del apartado: los lugares ya se liberaron.
    case vencida
    case fallida
    case cancelada
    case reembolsoEnCurso
    case reembolsada

    /// Una línea que dice cómo va la compra.
    var titular: String {
        switch self {
        case .pagada: return "Pagada"
        case .porPagar: return "Por pagar"
        case .vencida: return "Venció sin pagarse"
        case .fallida: return "Pago rechazado"
        case .cancelada: return "Cancelada"
        case .reembolsoEnCurso: return "Reembolso en camino"
        case .reembolsada: return "Reembolsada"
        }
    }
}

struct EventoDeCompra: Equatable {
    let id: String
    let titulo: String
    let slug: String?
    let inicio: String?
    let estado: String?
    let motivoDeCancelacion: String?
    let recinto: String?
    let ciudad: String?
    /// Zona horaria IANA del evento (`event.timezone`, y si falta la de su recinto): la hora se lee en ella. `nil`: la de México.
    var zonaHorariaId: String? = nil

    var cancelado: Bool { estado?.uppercased() == "CANCELLED" }
}

struct ReembolsoDeCompra: Equatable, Identifiable {
    let id: String
    let monto: Double
    /// PENDING, COMPLETED, FAILED o DISPUTED.
    let estado: String
    let motivo: String?
    let solicitadoEn: String?
    let procesadoEn: String?
    /// Siempre enmascarada por el API («••••••••••••1234»).
    let clabe: String?
    let titular: String?

    var yaDioSuCuenta: Bool { !(clabe ?? "").isEmpty }
}

struct Compra: Equatable, Identifiable {
    let folio: String
    let estadoCrudo: String
    let estado: EstadoDeCompra
    let total: Double
    let moneda: String
    let metodo: String?
    let creadaEn: String?
    let venceEn: String?
    let boletos: Int
    let evento: EventoDeCompra?
    let reembolsos: [ReembolsoDeCompra]
    let diasDeLiquidacion: Int
    let diasDeBanco: Int
    /// Cancelada con el dinero ya devuelto; al comprador no se le dice quién.
    var devolucion: Devolucion? = nil

    var id: String { folio }

    /// Se puede pedir factura solo de lo ya pagado (el API rechaza el resto).
    var sePuedeFacturar: Bool { estado == .pagada }

    /// Reintentar el pago existe solo para tarjeta: SPEI y OXXO se pagan con su referencia.
    var sePuedeReintentarElPago: Bool {
        (estadoCrudo == "FAILED" || estadoCrudo == "PENDING") && ReglasDeCompra.pagaConTarjeta(metodo)
    }

    /// El reembolso que sigue esperando que la persona diga a qué cuenta devolverlo.
    var reembolsoQuePideCuenta: ReembolsoDeCompra? {
        guard ReglasDeCompra.necesitaCuentaBancaria(metodo) else { return nil }
        return reembolsos.first { $0.estado.uppercased() == "PENDING" && !$0.yaDioSuCuenta }
    }

    /// Los lugares de una compra sin pagar siguen apartados mientras no llegue `venceEn`; sin fecha se da por sí.
    func sigueApartada(ahora: Date) -> Bool {
        guard let vence = Formato.fecha(venceEn) else { return true }
        return vence > ahora
    }

    /// Lo que dice el detalle cuando se acabó el tiempo de una compra sin pagar. «No te cobramos nada» solo con el pago rechazado por el
    /// servidor (`FAILED`): «Vencida» sale del reloj del teléfono sobre una orden aún por pagar, y eso no prueba que no hubo cobro.
    static func avisoDeTiempoAgotado(estado: EstadoDeCompra) -> String {
        let base: String = "Se acabó el tiempo para pagar y tus lugares se liberaron. Si todavía los quieres, elígelos otra vez en el evento."
        return estado == .fallida ? base + " No te cobramos nada." : base
    }

    /// El estado con el reloj en la mano: una compra por pagar cuyo apartado ya pasó es «Vencida», no «Por pagar».
    func estadoEn(ahora: Date) -> EstadoDeCompra {
        (estado == .porPagar && !sigueApartada(ahora: ahora)) ? .vencida : estado
    }

    /// Reintentar el pago solo sirve mientras los lugares siguen apartados (el API lo rechaza después).
    func puedeReintentarElPago(ahora: Date) -> Bool {
        sePuedeReintentarElPago && sigueApartada(ahora: ahora)
    }

    /// Lo que sigue vivo (por pagar a tiempo, rechazado con lugares apartados o con reembolso abierto) sube; el resto queda
    /// en «Historial». Sin `ahora` no se mira el reloj (solo el estado).
    func esVigente(ahora: Date? = nil) -> Bool {
        let porPagarOFallida: Bool = estado == .porPagar || estado == .fallida
        let sinPagar: Bool = porPagarOFallida && (ahora == nil || sigueApartada(ahora: ahora ?? Date()))
        let reembolsoAbierto: Bool = reembolsos.contains { ["PENDING", "FAILED", "DISPUTED"].contains($0.estado.uppercased()) }
        return sinPagar || estado == .reembolsoEnCurso || reembolsoAbierto
    }

    /// Cuándo sale el dinero de nuestras manos y cuándo lo refleja el banco: a partir de que se procesó el reembolso (o, si
    /// aún no, de cuando se pidió), `diasDeLiquidacion` hábiles para salir y `diasDeBanco` hábiles más para verse. Sin fecha
    /// se cuenta desde `ahora`. Los textos dicen siempre «a más tardar el».
    func fechasDeReembolso(_ r: ReembolsoDeCompra, ahora: Date = Date()) -> (enviadoA: Date, visibleEn: Date) {
        let base: Date = Formato.fecha(r.procesadoEn) ?? Formato.fecha(r.solicitadoEn) ?? ahora
        let enviadoA: Date = ReglasDeCompra.sumarDiasHabiles(desde: base, dias: diasDeLiquidacion)
        let visibleEn: Date = ReglasDeCompra.sumarDiasHabiles(desde: enviadoA, dias: diasDeBanco)
        return (enviadoA, visibleEn)
    }

    /// La fecha del plazo del reembolso: `dias` hábiles después de pedirlo (o, sin fecha, después de ahora).
    func plazoDeReembolso(_ r: ReembolsoDeCompra, dias: Int, ahora: Date = Date()) -> Date {
        let desde: Date = Formato.fecha(r.solicitadoEn) ?? ahora
        return ReglasDeCompra.sumarDiasHabiles(desde: desde, dias: dias)
    }
}

/// Reglas y textos de las compras. Funciones puras: se prueban sin pantalla (`CuentaComprasTests`).
enum ReglasDeCompra {

    static func pagaConTarjeta(_ metodo: String?) -> Bool {
        guard let metodo else { return true }
        return ["CARD", "CLIP", "APPLE_PAY", "GOOGLE_PAY"].contains(metodo.uppercased())
    }

    /// Las compras en efectivo (OXXO…) no tienen tarjeta a la que volver: el reembolso pide una cuenta (CLABE).
    static func necesitaCuentaBancaria(_ metodo: String?) -> Bool {
        guard let metodo else { return false }
        return ["OXXO", "CASH", "LOCAL_PAYMENT"].contains(metodo.uppercased())
    }

    static func estadoDeCompra(crudo: String, reembolsos: [ReembolsoDeCompra]) -> EstadoDeCompra {
        switch crudo {
        case "COMPLETED": return .pagada
        case "PENDING": return .porPagar
        case "FAILED": return .fallida
        case "CANCELLED": return .cancelada
        case "REFUNDED": return .reembolsada
        case "PENDING_REFUND", "PARTIALLY_REFUNDED":
            // Si todo lo devuelto ya salió, es reembolsada; si no, en curso.
            let todoSalio: Bool = !reembolsos.isEmpty && reembolsos.allSatisfy { $0.estado == "COMPLETED" }
            return todoSalio ? .reembolsada : .reembolsoEnCurso
        default: return .porPagar
        }
    }

    /// «Transferencia SPEI», «Tarjeta», «Efectivo en OXXO»…, para el recibo.
    static func nombreDelMetodo(_ metodo: String?) -> String? {
        guard let metodo else { return nil }
        switch metodo.uppercased() {
        case "CARD", "CLIP": return "Tarjeta"
        case "APPLE_PAY": return "Apple Pay"
        case "GOOGLE_PAY": return "Google Pay"
        case "SPEI", "BANK_TRANSFER": return "Transferencia SPEI"
        case "OXXO": return "Efectivo en OXXO"
        case "CASH", "LOCAL_PAYMENT": return "Efectivo"
        case "PAYPAL": return "PayPal"
        default: return nil
        }
    }

    /// Por qué medio vuelve el dinero (copy de la web, sin cambios de sentido).
    static func medioDeReembolso(_ metodo: String?) -> String {
        switch metodo?.uppercased() ?? "" {
        case "CARD", "CLIP": return "la misma tarjeta con la que pagaste"
        case "APPLE_PAY": return "la tarjeta que usaste en Apple Pay"
        case "GOOGLE_PAY": return "la tarjeta que usaste en Google Pay"
        case "PAYPAL": return "tu cuenta de PayPal"
        case "SPEI", "BANK_TRANSFER": return "transferencia SPEI a la cuenta desde la que pagaste"
        case "OXXO", "CASH", "LOCAL_PAYMENT": return "transferencia SPEI a la cuenta bancaria que nos indiques"
        default: return "el mismo medio con el que pagaste"
        }
    }

    /// Qué se le dice en cada estado del reembolso: qué falta, quién lo hace y cuándo (nunca solo «pendiente»).
    struct TextoDeReembolso: Equatable {
        let titular: String
        let detalle: String
        let alerta: Bool
        let listo: Bool
    }

    static func textoDeReembolso(estado: String, medio: String, enviadoA: String, visibleEn: String) -> TextoDeReembolso {
        switch estado.uppercased() {
        case "COMPLETED":
            return TextoDeReembolso(
                titular: "Reembolso enviado a tu banco",
                detalle: "Ya salió de nuestras manos por \(medio). Tu banco lo abona a más tardar el \(visibleEn); si ese día no aparece, escríbenos con el folio y lo reclamamos nosotros.",
                alerta: false, listo: true
            )
        case "FAILED":
            return TextoDeReembolso(
                titular: "El envío del reembolso falló",
                detalle: "El banco rechazó el movimiento. No perdiste el dinero: la devolución sigue a tu nombre y la reintentamos. Te avisamos por correo en cuanto salga.",
                alerta: true, listo: false
            )
        case "DISPUTED":
            return TextoDeReembolso(
                titular: "Reembolso en revisión con el banco",
                detalle: "Hay una aclaración abierta sobre este cargo. Mientras se resuelve no podemos enviar el abono; te avisamos en cuanto haya respuesta.",
                alerta: true, listo: false
            )
        default:
            return TextoDeReembolso(
                titular: "Reembolso aprobado, en camino",
                detalle: "Está autorizado y el importe apartado. Sale por \(medio) a más tardar el \(enviadoA) y tu banco lo refleja a más tardar el \(visibleEn). No tienes que hacer nada.",
                alerta: false, listo: false
            )
        }
    }

    /// Suma días hábiles saltando fin de semana (no descuenta festivos: por eso todo texto dice «a más tardar el»).
    static func sumarDiasHabiles(desde: Date, dias: Int) -> Date {
        var calendario: Calendar = Calendar(identifier: .gregorian)
        calendario.timeZone = Formato.zona
        var fecha: Date = desde
        var faltan: Int = max(0, dias)
        while faltan > 0 {
            fecha = calendario.date(byAdding: .day, value: 1, to: fecha) ?? fecha.addingTimeInterval(86_400)
            let dia: Int = calendario.component(.weekday, from: fecha)
            if dia != 1 && dia != 7 { faltan -= 1 }
        }
        return fecha
    }

    /// RFC de persona física (13) o moral (12), con homoclave. No valida el dígito verificador del SAT.
    static func rfcValido(_ texto: String) -> Bool {
        texto.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
            .range(of: "^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$", options: .regularExpression) != nil
    }

    /// Los usos de factura que más se piden (clave del SAT y nombre en español). Los mismos tres que Android y la web.
    static let usosDeFactura: [(clave: String, nombre: String)] = [
        ("G03", "Gastos en general"),
        ("S01", "Sin efectos fiscales"),
        ("P01", "Por definir"),
    ]

    private static func formateador(_ plantilla: String) -> DateFormatter {
        let f = DateFormatter()
        f.locale = Locale(identifier: "es_MX")
        f.timeZone = Formato.zona
        f.dateFormat = plantilla
        return f
    }

    /// «12 dic 2026»: la fecha de la compra, con año (las compras viejas se distinguen por el año).
    static func fechaConAnio(_ iso: String?) -> String {
        guard let d = Formato.fecha(iso) else { return "" }
        return formateador("d MMM yyyy").string(from: d).replacingOccurrences(of: ".", with: "")
    }

    /// «lun 7 dic»: un plazo de reembolso.
    static func fechaDePlazo(_ fecha: Date) -> String {
        formateador("EEE d MMM").string(from: fecha).replacingOccurrences(of: ".", with: "")
    }

    /// Qué falta o qué sigue en una compra, en una frase; `nil` si no hay nada pendiente de la persona.
    /// `peligro` marca lo que va en rojo (el banco rechazó el pago).
    struct AvisoDeCompra: Equatable {
        let texto: String
        let peligro: Bool
    }

    static func aviso(de c: Compra, ahora: Date) -> AvisoDeCompra? {
        if c.reembolsoQuePideCuenta != nil {
            return AvisoDeCompra(texto: "Falta tu cuenta para devolverte el dinero", peligro: false)
        }
        if c.estado == .fallida && c.sigueApartada(ahora: ahora) {
            return AvisoDeCompra(texto: "El banco rechazó el pago", peligro: true)
        }
        if c.estado == .fallida {
            return AvisoDeCompra(texto: "El banco rechazó el pago y se liberaron tus lugares", peligro: true)
        }
        if c.estadoEn(ahora: ahora) == .vencida {
            return AvisoDeCompra(texto: "Se liberaron tus lugares", peligro: false)
        }
        if c.estado == .porPagar && c.sePuedeReintentarElPago {
            return AvisoDeCompra(texto: "Termina tu pago para conservar tus lugares", peligro: false)
        }
        if c.estado == .porPagar {
            return AvisoDeCompra(texto: "Esperando tu pago", peligro: false)
        }
        if c.estado == .reembolsoEnCurso {
            return AvisoDeCompra(texto: "Tu reembolso va en camino", peligro: false)
        }
        if let r = c.reembolsos.first(where: { $0.estado.uppercased() == "PENDING" }) {
            return AvisoDeCompra(texto: "Reembolso de \(Formato.precio(r.monto)) en camino", peligro: false)
        }
        return nil
    }
}

// MARK: Lectura de `GET orders/mine`

enum ComprasParser {

    static func compras(_ datos: Data) -> [Compra] {
        guard let lista = (try? JSONSerialization.jsonObject(with: datos)) as? [[String: Any]] else { return [] }
        return lista.compactMap { compra($0) }
    }

    static func compra(_ o: [String: Any]) -> Compra? {
        guard let folio = o.texto("publicId") else { return nil }
        let crudo: String = (o.texto("status") ?? "PENDING").uppercased()
        let reembolsos: [ReembolsoDeCompra] = o.lista("refunds").compactMap { reembolso($0) }
        let evento: EventoDeCompra? = o.objeto("event").map { e in
            let sede: [String: Any]? = e.objeto("venue")
            return EventoDeCompra(
                id: e.texto("id") ?? "",
                titulo: e.texto("title") ?? "",
                slug: e.texto("slug"),
                inicio: e.texto("startsAt"),
                estado: e.texto("status"),
                motivoDeCancelacion: e.texto("cancellationReason"),
                recinto: sede?.texto("name"),
                ciudad: sede?.texto("city"),
                zonaHorariaId: e.texto("timezone") ?? sede?.texto("timezone")
            )
        }
        let boletos: Int = o.lista("items").reduce(0) { (suma: Int, item: [String: Any]) -> Int in
            suma + Int(item.numero("quantity") ?? 0)
        }
        let metodo: String? = o.texto("paymentMethod") ?? o.objeto("payment")?.texto("method")
        let devolucion: Devolucion? = o.objeto("devolucion").flatMap { (d: [String: Any]) -> Devolucion? in
            guard let monto = d.numero("monto"), let fecha = d.texto("fecha") else { return nil }
            return Devolucion(monto: monto, moneda: d.texto("moneda") ?? "MXN", fecha: fecha)
        }
        return Compra(
            folio: folio,
            estadoCrudo: crudo,
            estado: ReglasDeCompra.estadoDeCompra(crudo: crudo, reembolsos: reembolsos),
            total: o.numero("totalAmount") ?? 0,
            moneda: o.texto("currency") ?? "MXN",
            metodo: metodo,
            creadaEn: o.texto("createdAt"),
            venceEn: o.texto("expiresAt"),
            boletos: boletos,
            evento: evento,
            reembolsos: reembolsos,
            diasDeLiquidacion: min(90, max(1, Int(o.numero("settlementBusinessDays") ?? 5))),
            diasDeBanco: min(90, max(1, Int(o.numero("bankBusinessDays") ?? 10))),
            devolucion: devolucion
        )
    }

    private static func reembolso(_ o: [String: Any]) -> ReembolsoDeCompra? {
        guard let id = o.texto("id") else { return nil }
        return ReembolsoDeCompra(
            id: id,
            monto: o.numero("amount") ?? 0,
            estado: (o.texto("status") ?? "PENDING").uppercased(),
            motivo: o.texto("reason"),
            solicitadoEn: o.texto("requestedAt"),
            procesadoEn: o.texto("processedAt"),
            clabe: o.texto("payoutClabe"),
            titular: o.texto("payoutAccountHolder")
        )
    }

    /// Respuesta de pedir factura (`POST orders/:id/cfdi`): el folio fiscal y si fue timbrado de prueba.
    struct FacturaPedida: Equatable {
        let uuid: String?
        let pruebas: Bool
    }

    static func facturaPedida(_ datos: Data) -> FacturaPedida {
        guard let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else {
            return FacturaPedida(uuid: nil, pruebas: false)
        }
        return FacturaPedida(uuid: o.texto("uuid"), pruebas: (o["sandbox"] as? Bool) ?? false)
    }

    /// Respuesta de `POST orders/:id/retry-payment`: la dirección del pago nuevo y hasta cuándo siguen apartados los lugares.
    struct ReintentoDePago: Equatable {
        let urlDePago: URL?
        let apartadoHasta: String?
    }

    static func reintentoDePago(_ datos: Data) -> ReintentoDePago {
        guard let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else {
            return ReintentoDePago(urlDePago: nil, apartadoHasta: nil)
        }
        let url: URL? = o.texto("redirectUrl").flatMap { URL(string: $0) }
        return ReintentoDePago(urlDePago: url, apartadoHasta: o.texto("holdsUntil"))
    }
}

private extension Dictionary where Key == String, Value == Any {
    func texto(_ clave: String) -> String? {
        guard let s = self[clave] as? String else { return nil }
        let t: String = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }

    /// Los importes llegan como texto decimal («1250.00») o como número.
    func numero(_ clave: String) -> Double? {
        if let n = self[clave] as? NSNumber { return n.doubleValue }
        if let s = self[clave] as? String { return Double(s.trimmingCharacters(in: .whitespaces)) }
        return nil
    }

    func objeto(_ clave: String) -> [String: Any]? { self[clave] as? [String: Any] }

    func lista(_ clave: String) -> [[String: Any]] { (self[clave] as? [[String: Any]]) ?? [] }
}
