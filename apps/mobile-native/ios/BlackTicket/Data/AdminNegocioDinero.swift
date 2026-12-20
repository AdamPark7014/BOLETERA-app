import Foundation

// M-ADMIN-2 (iOS) · Reembolsos: la cola, el importe y la confirmación.
//
// Gemelo de `data/AdminDinero.kt` de Android. La cola sale de `GET payments/refunds` (la misma del panel web) y se cierra con
// `POST payments/refunds/:id/complete`. Pedir un reembolso es `POST admin/orders/:id/refund`.
//
// Reglas del dinero (Adam, 20-12): el importe SIEMPRE va explícito, nunca «lo que el API decida»; antes de mandar se vuelve
// a leer la orden; una sola llave de idempotencia por diálogo; nada se reintenta solo.

enum NegMotivos {
    /// Los motivos del panel web (`REFUND_REASON_OPTIONS`), en el mismo orden.
    static let lista: [(clave: String, etiqueta: String)] = [
        ("CUSTOMER_REQUEST", "Solicitud del cliente"),
        ("EVENT_CANCELLED", "Evento cancelado"),
        ("PAYMENT_ERROR", "Error de cobro"),
        ("TICKET_NOT_RECEIVED", "No recibió los boletos"),
        ("DUPLICATE", "Cobro duplicado"),
        ("CUSTOMER_CHANGED_MIND", "Cambio de opinión"),
        ("FRAUD", "Fraude")
    ]

    static func etiqueta(_ clave: String?) -> String {
        for m in lista where m.clave == clave { return m.etiqueta }
        let limpio: String = (clave ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.isEmpty ? "Sin motivo" : limpio
    }

    /// «Motivo: Fraude. Nota…» (lo que escribe la app en las notas) a «Fraude»; `nil` si las notas no traen un motivo conocido.
    static func deNotas(_ notas: String?) -> String? {
        let texto: String = (notas ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard texto.hasPrefix("Motivo: ") else { return nil }
        let resto: String = String(texto.dropFirst("Motivo: ".count))
        for m in lista where resto.hasPrefix(m.etiqueta + ".") { return m.etiqueta }
        return nil
    }
}

enum NegEstadoReembolso {
    static func etiqueta(_ estado: String?) -> String {
        switch (estado ?? "").uppercased() {
        case "PENDING": return "Pendiente de cerrar"
        case "COMPLETED": return "Completado"
        case "FAILED": return "Fallido"
        case "DISPUTED": return "En disputa"
        default:
            let limpio: String = (estado ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            return limpio.isEmpty ? "Sin estado" : limpio
        }
    }

    /// Un reembolso sigue abierto cuando nadie ha cerrado el segundo paso en el portal de pagos (o el banco lo disputó).
    static func abierto(_ estado: String?) -> Bool {
        let e: String = (estado ?? "").uppercased()
        return e == "PENDING" || e == "DISPUTED"
    }

    /// Solo uno pendiente se puede marcar como completado (el API libera el inventario al cerrarlo).
    static func puedeCompletar(rol: String?, estado: String?) -> Bool {
        NegPermisos.puedeVerReembolsos(rol) && (estado ?? "").uppercased() == "PENDING"
    }
}

// MARK: La cola

struct NegReembolso: Equatable, Identifiable {
    let id: String
    let importe: Double
    let moneda: String
    let motivo: String?
    let estado: String
    let notas: String?
    let solicitado: String?
    let procesado: String?
    let horasPendiente: Double?
    let ordenId: String
    let folio: String
    let estadoDeOrden: String
    let comprador: String?
    let correo: String?
    let totalDeOrden: Double
    let cobrado: Double?
    let pasarela: String?
    let referenciaDePasarela: String?
    let evento: String

    var abierto: Bool { NegEstadoReembolso.abierto(estado) }

    /// Nombre, o correo real, o folio. Un correo de relleno de la taquilla no se enseña como si fuera de alguien.
    var titulo: String {
        if let c = comprador, !c.trimmingCharacters(in: .whitespaces).isEmpty { return c }
        if let e = AdminCorreoRelleno.real(correo) { return e }
        return folio.isEmpty ? "Orden sin folio" : folio
    }

    /// Este reembolso es solo una parte de lo cobrado.
    var parcial: Bool { importe + 0.004 < (cobrado ?? totalDeOrden) }

    /// El API guarda siempre «solicitud del cliente» en `reason`: el motivo que de verdad se eligió queda en las notas.
    var etiquetaDeMotivo: String { NegMotivos.deNotas(notas) ?? NegMotivos.etiqueta(motivo) }
}

struct NegPaginaReembolsos: Equatable {
    let reembolsos: [NegReembolso]
    let siguiente: String?
    let hayMas: Bool

    /// `GET payments/refunds`.
    static func leer(_ datos: Data) throws -> NegPaginaReembolsos {
        let o: [String: Any] = try NegJSON.objeto(datos)
        var lista: [NegReembolso] = []
        for r in NegJSON.lista(o["data"]) {
            let orden: [String: Any] = (r["order"] as? [String: Any]) ?? [:]
            let evento: [String: Any]? = orden["event"] as? [String: Any]
            let moneda: String = NegJSON.texto(r["currency"]) ?? "MXN"
            lista.append(NegReembolso(
                id: MapaJSON.texto(r["id"]),
                importe: NegJSON.dinero(r["amount"]),
                moneda: moneda,
                motivo: NegJSON.texto(r["reason"]),
                estado: MapaJSON.texto(r["status"]),
                notas: NegJSON.texto(r["notes"]),
                solicitado: NegJSON.texto(r["requestedAt"]),
                procesado: NegJSON.texto(r["processedAt"]),
                horasPendiente: MapaJSON.numero(r["pendingForHours"]),
                ordenId: MapaJSON.texto(orden["id"]),
                folio: MapaJSON.texto(orden["publicId"]),
                estadoDeOrden: MapaJSON.texto(orden["status"]),
                comprador: NegJSON.texto(orden["buyerName"]),
                correo: NegJSON.texto(orden["buyerEmail"]),
                totalDeOrden: NegJSON.dinero(orden["expectedAmount"]),
                cobrado: MapaJSON.numero(orden["chargedAmount"]),
                pasarela: NegJSON.texto(orden["gateway"]),
                referenciaDePasarela: NegJSON.texto(orden["gatewayReference"]),
                evento: MapaJSON.texto(evento?["title"])))
        }
        let siguiente: String? = NegJSON.texto(o["nextCursor"])
        let hayMas: Bool = o["hasMore"] == nil ? siguiente != nil : MapaJSON.booleano(o["hasMore"])
        return NegPaginaReembolsos(reembolsos: lista, siguiente: siguiente, hayMas: hayMas)
    }

    /// `POST payments/refunds/:id/complete` contesta `alreadyCompleted: true` si otra persona ya lo había cerrado.
    static func yaEstabaCompletado(_ datos: Data) -> Bool {
        guard let o = try? NegJSON.objeto(datos) else { return false }
        return MapaJSON.booleano(o["alreadyCompleted"])
    }

    /// «hace 3 horas» / «hace 2 días»; `nil` si no hay dato.
    static func textoDeEspera(_ horas: Double?) -> String? {
        guard let h = horas, h >= 0, !h.isNaN else { return nil }
        if h < 1 { return "hace menos de 1 hora" }
        if h < 48 {
            let n: Int = Int(h)
            return "hace \(n) \(n == 1 ? "hora" : "horas")"
        }
        return "hace \(Int(h / 24)) días"
    }
}

// MARK: El importe de un reembolso

/// Lo que dijo la persona en el campo de importe.
enum NegMonto: Equatable {
    /// Campo vacío o igual a lo que falta: se devuelve todo lo que falta.
    case total(Double)
    case parcial(Double)
    case invalido(String)

    /// El importe a devolver, si es válido.
    var importe: Double? {
        switch self {
        case .total(let m), .parcial(let m): return m
        case .invalido: return nil
        }
    }

    var esValido: Bool { importe != nil }
}

enum NegImporte {
    /// «1,234.50», «$1234», «1234,5» a número; `nil` si no es un importe. Una coma sola con 1 o 2 cifras detrás es decimal
    /// («1234,5»); con 3 es separador de miles («1,234»).
    static func leer(_ texto: String) -> Double? {
        var t: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.hasPrefix("$") { t = String(t.dropFirst()).trimmingCharacters(in: .whitespaces) }
        t = t.replacingOccurrences(of: " ", with: "")
        if t.isEmpty { return nil }
        if t.contains(",") && t.contains(".") {
            t = t.replacingOccurrences(of: ",", with: "")
        } else if t.contains(",") {
            let partes: [String] = t.components(separatedBy: ",")
            if partes.count == 2 && (1...2).contains(partes[1].count) {
                t = partes[0] + "." + partes[1]
            } else {
                t = t.replacingOccurrences(of: ",", with: "")
            }
        }
        // Solo dígitos y a lo más un punto decimal: nada de signos, letras ni notación científica.
        var puntos: Int = 0
        var digitos: Int = 0
        for ch in t {
            if ch == "." { puntos += 1 } else if ch.isASCII && ch.isNumber { digitos += 1 } else { return nil }
        }
        if puntos > 1 || digitos == 0 || t.hasPrefix(".") || t.hasSuffix(".") { return nil }
        return Double(t)
    }

    static func aCentavos(_ v: Double) -> Double { (v * 100).rounded() / 100 }

    /// Lo que falta por devolver: lo cobrado menos lo ya devuelto y lo que está en camino; nunca negativo.
    static func restante(cobrado: Double, devuelto: Double, enCamino: Double = 0) -> Double {
        aCentavos(max(0, cobrado - devuelto - enCamino))
    }

    /// Valida el importe contra lo que falta. Vacío es «todo lo que falta». Más de dos decimales, cero, negativo o más que lo
    /// que falta no se manda: una orden no puede quedar con más dinero devuelto que cobrado.
    static func interpretar(_ texto: String, restante: Double) -> NegMonto {
        if restante <= 0.004 { return .invalido("Esta orden ya no tiene nada por devolver.") }
        if texto.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return .total(aCentavos(restante)) }
        guard let v = leer(texto) else { return .invalido("Escribe un importe, por ejemplo 250 o 250.50.") }
        if abs(v * 100 - (v * 100).rounded()) > 1e-6 { return .invalido("Usa máximo dos decimales.") }
        let monto: Double = aCentavos(v)
        if monto <= 0 { return .invalido("El importe debe ser mayor a cero.") }
        if monto > restante + 0.004 {
            return .invalido("No puede pasar de lo que falta por devolver (\(Formato.pesos(restante, decimales: 2))).")
        }
        if monto >= restante - 0.004 { return .total(aCentavos(restante)) }
        return .parcial(monto)
    }

    /// La confirmación fuerte: hay que escribir el importe que se va a devolver. «1,440», «$1440.00» y «1440» valen lo mismo.
    static func confirmaElMonto(_ texto: String, monto: Double) -> Bool {
        guard let v = leer(texto) else { return false }
        return abs(v - monto) < 0.005
    }
}

// MARK: El cuerpo y la respuesta

enum NegCuerpoReembolso {
    /// El cuerpo de `POST admin/orders/:id/refund`. El importe va SIEMPRE, también cuando es todo lo que falta: así lo que se
    /// confirmó en pantalla es lo que se manda, pase lo que pase con el cálculo del servidor.
    /// El motivo va como `reason` y también en las notas: el API guarda siempre «solicitud del cliente» en `reason`, así que
    /// las notas son lo que de verdad queda escrito para quien revise después.
    static func armar(importe: Double, motivo: String, nota: String) -> [String: Any] {
        var texto: String = "Motivo: \(NegMotivos.etiqueta(motivo))."
        let limpia: String = nota.trimmingCharacters(in: .whitespacesAndNewlines)
        if !limpia.isEmpty { texto += " " + limpia }
        texto += " (App del equipo)"
        return [
            "reason": motivo,
            "amount": NegImporte.aCentavos(importe),
            "notes": String(texto.prefix(500))
        ]
    }
}

/// Lo que contestó el API al pedir el reembolso: si ya quedó cerrado o falta el portal de pagos.
struct NegResultadoReembolso: Equatable {
    let id: String?
    let estado: String
    let importe: Double
    let errorDePasarela: String?
    /// El API ya tenía este reembolso (la misma llave se mandó antes): cuenta como éxito.
    let repetido: Bool

    var cerrado: Bool { estado.uppercased() == "COMPLETED" }

    static func leer(_ datos: Data) throws -> NegResultadoReembolso {
        let o: [String: Any] = try NegJSON.objeto(datos)
        let r = o["refund"] as? [String: Any]
        let b = o["banorte"] as? [String: Any]
        var error: String? = nil
        if let b, b["success"] != nil, !MapaJSON.booleano(b["success"]) { error = NegJSON.texto(b["error"]) }
        return NegResultadoReembolso(
            id: NegJSON.texto(r?["id"]),
            estado: MapaJSON.texto(r?["status"]),
            importe: NegJSON.dinero(r?["amount"]),
            errorDePasarela: error,
            repetido: MapaJSON.booleano(o["replayed"]))
    }

    /// Lo que se le dice a la persona después de pedir el reembolso.
    var aviso: String {
        let monto: String = Formato.pesos(importe, decimales: 2)
        if cerrado { return "Reembolso de \(monto) registrado y cerrado." }
        return "Reembolso de \(monto) registrado. Falta devolver el dinero en el portal de pagos y marcarlo como completado en Reembolsos."
    }
}

/// Qué se sabe del resultado de mandar un reembolso. Ante la duda NUNCA se dice «no se hizo».
enum NegDesenlaceReembolso: Equatable {
    case hecho(NegResultadoReembolso)
    /// El API contestó que no (400, 403, 409…): no se hizo, se puede corregir y volver a intentar.
    case rechazado(String)
    /// La respuesta nunca llegó (sin señal, tiempo agotado, 5xx): el reembolso pudo haberse registrado.
    case dudoso(String)
    /// Entre que se abrió la hoja y se confirmó, la orden cambió: no se mandó nada.
    case ordenCambio(String)

    static let textoDudoso = "No supimos si el reembolso quedó registrado. No lo repitas a ciegas: abre Reembolsos y revisa la cola. Si no aparece, vuelve a intentar."

    /// Clasifica el error de la llamada. 4xx = el API lo rechazó con certeza; cualquier otra cosa es duda.
    static func deError(_ error: Error) -> NegDesenlaceReembolso {
        if let api = error as? ApiError {
            if (400..<500).contains(api.codigo) {
                return .rechazado(NegErrores.mensaje(api))
            }
            return .dudoso(textoDudoso)
        }
        return .dudoso(textoDudoso)
    }
}

enum NegErrores {
    /// El mensaje del servidor traducido si lo hay (un 400 de importe dice qué falta), si no el genérico del cliente.
    static func mensaje(_ error: Error) -> String {
        if let api = error as? ApiError {
            if api.esSinPermiso { return "Tu rol no tiene permiso para esto." }
            if let servidor = api.mensajeServidor, !servidor.isEmpty, (400..<500).contains(api.codigo) {
                return ApiError.traducir(servidor)
            }
            return api.mensaje
        }
        return mensajeDe(error)
    }
}

// MARK: Lo que se puede devolver de una orden

/// Las cuentas de una orden leída con `GET admin/orders/:id`. Igual que el API: lo comprometido es lo ya devuelto más lo que va en
/// camino (reembolsos pendientes); lo que falta es lo cobrado menos eso.
enum NegCalculoOrden {
    /// Lo que el banco liquidó. `nil` si la orden no tiene un cobro registrado.
    static func cobrado(_ d: AdminOrdenDetalle) -> Double? { d.pago?.monto }

    /// Reembolsos ya cerrados.
    static func devuelto(_ d: AdminOrdenDetalle) -> Double {
        var suma: Double = 0
        for r in d.reembolsos where r.estado.uppercased() == "COMPLETED" { suma += r.monto }
        return suma
    }

    /// Reembolsos pedidos que faltan por cerrar en el portal de pagos: el API ya los cuenta como comprometidos.
    static func enCamino(_ d: AdminOrdenDetalle) -> Double {
        var suma: Double = 0
        for r in d.reembolsos where r.estado.uppercased() == "PENDING" { suma += r.monto }
        return suma
    }

    /// Lo que todavía se puede devolver; 0 si no hay cobro o la orden no está en un estado reembolsable.
    static func restante(_ d: AdminOrdenDetalle) -> Double {
        guard puedeRecibirReembolso(estado: d.estado), let cobrado = cobrado(d) else { return 0 }
        return NegImporte.restante(cobrado: cobrado, devuelto: devuelto(d), enCamino: enCamino(d))
    }

    /// El API solo reembolsa órdenes completadas o con un reembolso parcial.
    static func puedeRecibirReembolso(estado: String) -> Bool {
        let e: String = estado.uppercased()
        return e == "COMPLETED" || e == "PARTIALLY_REFUNDED"
    }

    /// Por qué no se puede, en palabras de persona; `nil` si sí se puede.
    static func motivoDeBloqueo(_ d: AdminOrdenDetalle) -> String? {
        if !puedeRecibirReembolso(estado: d.estado) {
            return "Esta orden está \(AdminEtiquetas.estadoOrden(d.estado).lowercased()): solo se reembolsan órdenes completadas."
        }
        if cobrado(d) == nil { return "Esta orden no tiene un cobro registrado: no se puede reembolsar desde aquí." }
        if restante(d) <= 0.004 { return "Esta orden ya no tiene nada por devolver." }
        return nil
    }
}

// MARK: Una llave por solicitud

/// La llave de idempotencia de cada solicitud de reembolso. Se guarda por orden mientras no haya una respuesta clara: si la
/// respuesta se pierde, volver a pedir lo MISMO (aunque se haya cerrado el diálogo) reutiliza la llave y el API devuelve el primer
/// reembolso (`replayed`) en vez de devolver el dinero dos veces. Otro importe es otra solicitud, con otra llave.
@MainActor
enum NegLlavesReembolso {
    private static var guardadas: [String: (huella: String, llave: String)] = [:]

    /// «importe|lo que faltaba» en centavos: lo que identifica una solicitud.
    static func huella(importe: Double, restante: Double) -> String {
        "\(Int((importe * 100).rounded()))|\(Int((restante * 100).rounded()))"
    }

    static func para(ordenId: String, huella: String) -> String {
        if let previa = guardadas[ordenId], previa.huella == huella { return previa.llave }
        let nueva: String = UUID().uuidString
        guardadas[ordenId] = (huella: huella, llave: nueva)
        return nueva
    }

    static func olvidar(ordenId: String) { guardadas[ordenId] = nil }

    /// Solo para pruebas.
    static func vaciar() { guardadas = [:] }
}
