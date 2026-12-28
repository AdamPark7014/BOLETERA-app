import Foundation

// Interfaz de admin: etiquetas en español, formatos, errores y las consultas al API.
// Todo lo de este archivo es lógica pura (sin SwiftUI) para poder probarla.

/// Un `Decodable` que no lee nada: sirve para saltar un elemento dañado de una lista suelta.
struct AdminElementoDescartado: Decodable {
    init(from decoder: Decoder) throws {}
}

/// Lee una lista de un contenedor sin llaves (la respuesta es un arreglo suelto).
/// Los elementos que no se entienden se saltan; nunca se queda en un ciclo.
func adminLeerLista<T: Decodable>(_ contenedor: inout UnkeyedDecodingContainer, de tipo: T.Type) -> [T] {
    var salida: [T] = []
    while !contenedor.isAtEnd {
        let antes = contenedor.currentIndex
        if let elemento = try? contenedor.decode(T.self) {
            salida.append(elemento)
            continue
        }
        _ = try? contenedor.decode(AdminElementoDescartado.self)
        if contenedor.currentIndex == antes { break }
    }
    return salida
}

/// Cómo se pinta un estado: la pantalla lo convierte en un color de su piel.
enum AdminTono: Equatable {
    case exito
    case aviso
    case peligro
    case neutro
}

// MARK: Etiquetas

enum AdminEtiquetas {

    /// Estado de la orden (`OrderStatus` del esquema) en palabras de la operación.
    static func estadoOrden(_ estado: String?) -> String {
        switch (estado ?? "").uppercased() {
        case "COMPLETED": return "Completada"
        case "PENDING": return "Pendiente de pago"
        case "FAILED": return "Pago fallido"
        case "REFUNDED": return "Reembolsada"
        case "PARTIALLY_REFUNDED": return "Reembolso parcial"
        case "CANCELLED": return "Cancelada"
        // Como la web (`orderModel.ts`): el cobro entró y no salieron boletos; hay que devolver el dinero.
        case "PENDING_REFUND": return "Cobrado sin boleto, por reembolsar"
        case "": return "Sin estado"
        default: return humanizar(estado)
        }
    }

    /// La devolución manda sobre el estado: «Cancelada · dinero devuelto», en neutro como la web.
    static func etiquetaOrden(_ estado: String?, devolucion: Devolucion?) -> String {
        devolucion != nil ? Devolucion.etiqueta : estadoOrden(estado)
    }

    static func tonoOrden(_ estado: String?, devolucion: Devolucion?) -> AdminTono {
        devolucion != nil ? .neutro : tonoOrden(estado)
    }

    /// «Devueltos $500.00 el … por …», con los formatos del panel.
    static func fraseDevolucion(_ d: Devolucion) -> String {
        Devolucion.fraseDelPersonal(
            monto: AdminFormato.importe(d.monto, moneda: d.moneda),
            fecha: AdminFormato.fechaHora(d.fecha) ?? d.fecha,
            por: d.por)
    }

    static func tonoOrden(_ estado: String?) -> AdminTono {
        switch (estado ?? "").uppercased() {
        case "COMPLETED": return .exito
        case "PENDING", "REFUNDED", "PARTIALLY_REFUNDED": return .aviso
        case "FAILED", "PENDING_REFUND": return .peligro
        default: return .neutro
        }
    }

    /// Órdenes que piden que alguien haga algo (no solo lectura).
    static func ordenRequiereAccion(_ estado: String?) -> Bool {
        let e = (estado ?? "").uppercased()
        return e == "PENDING_REFUND" || e == "FAILED"
    }

    /// Canal de venta (`SalesChannel`).
    static func canal(_ canal: String?) -> String {
        switch (canal ?? "").uppercased() {
        case "WEB": return "Web"
        case "TAQUILLA": return "Taquilla"
        case "MOBILE": return "App"
        case "PROMOTER": return "Promotor"
        case "COURTESY": return "Cortesía"
        case "ADMIN": return "Administración"
        case "PHONE": return "Teléfono"
        case "CORPORATE": return "Corporativo"
        case "INVITATION": return "Invitación"
        case "AFFILIATE": return "Afiliado"
        case "VIP": return "VIP"
        case "RESALE": return "Reventa"
        case "API": return "Integración"
        // El grupo «otros» del tablero de Hoy (`byChannel.other`): todo lo que no es web, app ni taquilla.
        case "OTHER": return "Otros"
        case "": return "Sin canal"
        default: return humanizar(canal)
        }
    }

    /// Estado del evento (`EventStatus`).
    static func estadoEvento(_ estado: String?) -> String {
        switch (estado ?? "").uppercased() {
        case "DRAFT": return "Borrador"
        case "SCHEDULED": return "En venta"
        case "LIVE": return "En curso"
        case "COMPLETED": return "Terminado"
        case "CANCELLED": return "Cancelado"
        case "RESCHEDULED": return "Reprogramado"
        case "": return "Sin estado"
        default: return humanizar(estado)
        }
    }

    static func tonoEvento(_ estado: String?) -> AdminTono {
        switch (estado ?? "").uppercased() {
        case "SCHEDULED", "LIVE": return .exito
        case "RESCHEDULED", "DRAFT": return .aviso
        case "CANCELLED": return .peligro
        default: return .neutro
        }
    }

    /// Estado del boleto (`TicketStatus`).
    static func estadoBoleto(_ estado: String?) -> String {
        switch (estado ?? "").uppercased() {
        case "SOLD": return "Válido"
        case "USED": return "Ya entró"
        case "TRANSFERRED": return "Transferido"
        case "RESOLD": return "Revendido"
        case "REFUNDED": return "Reembolsado"
        case "EXPIRED": return "Vencido"
        case "HELD": return "Apartado"
        case "BLOCKED": return "Bloqueado"
        case "AVAILABLE": return "Disponible"
        case "": return "Sin estado"
        default: return humanizar(estado)
        }
    }

    /// Estado del cobro (`PaymentStatus`).
    static func estadoPago(_ estado: String?) -> String {
        switch (estado ?? "").uppercased() {
        case "COMPLETED": return "Cobrado"
        case "PENDING": return "Pendiente"
        case "FAILED": return "Rechazado"
        case "REFUNDED": return "Reembolsado"
        case "CANCELLED": return "Cancelado"
        case "DISPUTE": return "En disputa"
        case "": return "Sin estado"
        default: return humanizar(estado)
        }
    }

    static func tonoPago(_ estado: String?) -> AdminTono {
        switch (estado ?? "").uppercased() {
        case "COMPLETED": return .exito
        case "PENDING", "REFUNDED": return .aviso
        case "FAILED", "DISPUTE": return .peligro
        default: return .neutro
        }
    }

    /// Pasarela o banco que cobró (`PaymentGateway`).
    static func pasarela(_ pasarela: String?) -> String {
        switch (pasarela ?? "").uppercased() {
        case "BANORTE": return "Banorte"
        case "CLIP": return "Clip"
        case "OXXO": return "OXXO"
        case "SPEI": return "SPEI"
        case "CASH": return "Efectivo"
        case "STRIPE": return "Stripe"
        case "PAYPAL": return "PayPal"
        case "ADYEN": return "Adyen"
        case "SQUARE": return "Square"
        case "RAZORPAY": return "Razorpay"
        case "WORLDPAY": return "Worldpay"
        case "": return "Sin pasarela"
        default: return humanizar(pasarela)
        }
    }

    /// Forma de pago (`PaymentMethod`).
    static func metodoPago(_ metodo: String?) -> String {
        switch (metodo ?? "").uppercased() {
        case "CARD": return "Tarjeta"
        case "BANK_TRANSFER": return "Transferencia"
        case "PAYPAL": return "PayPal"
        case "APPLE_PAY": return "Apple Pay"
        case "GOOGLE_PAY": return "Google Pay"
        case "CRYPTO": return "Criptomoneda"
        case "LOCAL_PAYMENT": return "Pago local"
        case "CASH": return "Efectivo"
        case "OXXO": return "OXXO"
        case "SPEI": return "SPEI"
        case "CLIP": return "Clip"
        case "": return "Sin dato"
        default: return humanizar(metodo)
        }
    }

    /// Motivo de reembolso (`RefundReason`).
    static func motivoReembolso(_ motivo: String?) -> String {
        switch (motivo ?? "").uppercased() {
        case "CUSTOMER_REQUEST": return "Lo pidió el cliente"
        case "PAYMENT_ERROR": return "Error de cobro"
        case "DUPLICATE": return "Cobro duplicado"
        case "FRAUD": return "Fraude"
        case "EVENT_CANCELLED": return "Evento cancelado"
        case "TICKET_NOT_RECEIVED": return "No recibió los boletos"
        case "CUSTOMER_CHANGED_MIND": return "Cambió de opinión"
        case "": return "Sin motivo"
        default: return humanizar(motivo)
        }
    }

    /// Estado del reembolso (`RefundStatus`).
    static func estadoReembolso(_ estado: String?) -> String {
        switch (estado ?? "").uppercased() {
        case "PENDING": return "Pendiente"
        case "COMPLETED": return "Hecho"
        case "FAILED": return "Falló"
        case "DISPUTED": return "En disputa"
        case "": return "Sin estado"
        default: return humanizar(estado)
        }
    }

    /// Para valores que la app no conoce todavía: «PENDING_REVIEW» -> «Pending review».
    static func humanizar(_ valor: String?) -> String {
        let limpio = (valor ?? "").replacingOccurrences(of: "_", with: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard let primera = limpio.first else { return "Sin dato" }
        return String(primera).uppercased() + limpio.dropFirst().lowercased()
    }
}

// MARK: Formatos

enum AdminFormato {

    /// Importe en pesos con UNA sola regla (`Formato.pesos`): «$1,600» si son pesos exactos y «$1,234.50» si lleva
    /// centavos, igual en la lista y en el detalle. Si la orden viene en otra moneda se avisa con su código.
    /// OJO: el API manda PESOS (columnas `Decimal(12,2)`), nunca centavos.
    static func importe(_ valor: Double, moneda: String?, centavos: Bool = true) -> String {
        let texto = Formato.pesos(valor)
        guard let m = moneda?.trimmingCharacters(in: .whitespaces).uppercased(), !m.isEmpty, m != "MXN" else {
            return texto
        }
        return texto + " " + m
    }

    /// Desde aquí un cambio ya no se escribe con su cifra: contra un periodo anterior casi vacío salían «836 %» o «1317 %»,
    /// que no informan y parecen un error. Se dice «500 % o más».
    static let variacionTope: Double = 500

    /// «12 %» o «4.5 %» (sin signo: la flecha dice si subió o bajó). Más de 500 %: «500 % o más».
    static func variacion(_ porcentaje: Double) -> String {
        let a = abs(porcentaje)
        if a > variacionTope { return "\(Int(variacionTope)) % o más" }
        return Formato.porcentaje(a, decimales: a >= 10 ? 0 : 1)
    }

    /// «▲ 12 %» o «▼ 8 %» (con el mismo tope que `variacion`); `nil` cuando no hay con qué comparar.
    static func variacionConFlecha(_ porcentaje: Double?) -> String? {
        guard let porcentaje, !porcentaje.isNaN else { return nil }
        if abs(porcentaje) <= variacionTope { return Formato.variacion(porcentaje) }
        return (porcentaje >= 0 ? "▲ " : "▼ ") + variacion(porcentaje)
    }

    /// Contra una base mínima el porcentaje no informa: se dice lo que había antes («Antes: $6,150» o «Antes: 6»). `nil` si el cambio sí
    /// se puede decir con su cifra o no hubo nada antes. Igual que Android (`textoDeCambio`).
    static func antesSiElCambioEsAbsurdo(_ kpi: AdminKpi) -> String? {
        guard let p = kpi.deltaPorcentaje, p.isFinite, abs(p) > variacionTope,
              let antes = kpi.anterior, antes.isFinite, antes > 0 else { return nil }
        return "Antes: " + (kpi.unidad == .mxn ? Formato.pesos(antes) : Formato.entero(Int(antes.rounded())))
    }

    /// «hoy», «mañana», «en 5 días».
    static func cuandoEmpieza(dias: Int) -> String {
        if dias <= 0 { return "hoy" }
        if dias == 1 { return "mañana" }
        return "en \(dias) días"
    }

    /// «1 boleto» o «1,234 boletos».
    static func boletos(_ cantidad: Int) -> String {
        cantidad == 1 ? "1 boleto" : "\(Formato.entero(cantidad)) boletos"
    }

    /// Fracción 0 a 1 como porcentaje entero: 0.4 -> «40 %». Pasa por `Formato.pct`, la única función de
    /// porcentaje de la app, para que una misma cifra no salga 43 % aquí y 44 % en otra pestaña.
    static func fraccion(_ valor: Double) -> String {
        Formato.pctTexto(Formato.pct(valor * 100))
    }

    /// Porcentaje 0 a 100 (ya calculado) como «43 %»; la misma regla de redondeo.
    static func porcentaje(_ valor: Double) -> String {
        Formato.pctTexto(Formato.pct(valor))
    }

    /// «sáb 12 dic · 9:41 p. m.» en hora de México; `nil` si la fecha falta o no se entiende
    /// (así la pantalla no escribe «Fecha por confirmar» en una orden ya cobrada).
    static func fechaHora(_ iso: String?) -> String? {
        guard Formato.fecha(iso) != nil else { return nil }
        return Formato.fechaHora(iso)
    }

    /// Día y mes por separado para el cuadrito de fecha: («12», «DIC»).
    static func diaYMes(_ iso: String?) -> (dia: String, mes: String)? {
        let texto = Formato.diaMes(iso)
        let partes = texto.split(separator: " ")
        guard partes.count >= 2 else { return nil }
        return (String(partes[0]), String(partes[1]).uppercased())
    }
}

/// Búsqueda de texto sin importar mayúsculas ni acentos.
enum AdminTexto {
    static func coincide(_ texto: String?, _ buscado: String) -> Bool {
        guard let texto else { return false }
        let b = buscado.trimmingCharacters(in: .whitespacesAndNewlines)
        if b.isEmpty { return true }
        return texto.range(of: b, options: [.caseInsensitive, .diacriticInsensitive]) != nil
    }
}

// MARK: Errores

enum AdminErrores {
    /// Mensaje para la persona. Un 403 se trata aparte (pantalla de «sin permiso»).
    static func mensaje(_ error: Error) -> String {
        if let api = error as? ApiError {
            if api.mensajeServidor == "organizationId is required" {
                return "Tu cuenta no tiene una organización asignada."
            }
            if api.codigo == 404 && api.mensajeServidor == "Order not found" {
                return "No encontramos esa orden. Puede que ya no exista."
            }
        }
        return mensajeDe(error)
    }

    static func esSinPermiso(_ error: Error) -> Bool {
        (error as? ApiError)?.esSinPermiso ?? false
    }
}

// MARK: Consultas al API

enum AdminConsultas {
    /// `GET metrics/executive` (`metrics.controller.ts:59`).
    static let rutaResumen = "metrics/executive"
    /// `GET metrics/events/sales-pace` (`metrics.controller.ts:70`).
    static let rutaRitmo = "metrics/events/sales-pace"
    /// `GET admin/events` (`admin.controller.ts:135`).
    static let rutaEventos = "admin/events"
    /// `GET admin/orders` (`admin.controller.ts:51`).
    static let rutaOrdenes = "admin/orders"

    /// `GET admin/orders/:id` (`admin.controller.ts:57`). Acepta el `id` o el folio (`publicId`).
    static func rutaOrden(id: String) -> String {
        var permitidos = CharacterSet.alphanumerics
        permitidos.insert(charactersIn: "-_")
        let seguro = id.addingPercentEncoding(withAllowedCharacters: permitidos) ?? id
        return "admin/orders/" + seguro
    }

    /// Ventas del periodo: desde las 00:00 de México (del primer día) hasta ahora.
    static func resumen(periodo: AdminPeriodo, ahora: Date = Date()) -> [String: String?] {
        [
            "from": Formato.iso(periodo.desde(ahora: ahora)),
            "to": Formato.iso(ahora),
        ]
    }

    /// Ritmo de ventas de los eventos que aún no empiezan: desde las 00:00 de hoy.
    static func ritmoProximos(ahora: Date = Date()) -> [String: String?] {
        ["from": Formato.iso(Formato.inicioDeHoy(ahora: ahora))]
    }

    /// Ritmo de ventas con los últimos 30 días de eventos, para ver también los recién terminados.
    static func ritmoReciente(ahora: Date = Date()) -> [String: String?] {
        ["from": Formato.iso(ahora.addingTimeInterval(-30 * 24 * 3600))]
    }

    /// Página de órdenes (`admin.controller.ts:51`): `search`, `status`, `channel`, `eventId`, `offerId`, `from`
    /// (las 00:00 de México del primer día, en UTC), `cursor` y `limit`.
    static func ordenes(
        consulta: AdminOrdenesConsulta, cursor: String?, limite: Int = 50, ahora: Date = Date()
    ) -> [String: String?] {
        var q: [String: String?] = ["limit": String(limite)]
        if !consulta.texto.isEmpty { q["search"] = consulta.texto }
        if let estado = consulta.filtro.estadoApi { q["status"] = estado }
        if let canal = consulta.canal, !canal.isEmpty { q["channel"] = canal }
        if let evento = consulta.evento { q["eventId"] = evento.id }
        if let zona = consulta.zona { q["offerId"] = zona.id }
        if let desde = consulta.rango.desde(ahora: ahora) { q["from"] = Formato.iso(desde) }
        if let cursor, !cursor.isEmpty { q["cursor"] = cursor }
        return q
    }
}
