import Foundation

// Los tres 409 de `POST taquilla/checkout` (21-12-2026) y lo que dice la pantalla de cada uno. Gemela de
// `packages/shared/src/checkout-conflict.ts` (web y Android): los textos son LOS MISMOS letra por letra; si cambia uno, cambia
// en los tres lados. Contrato del API (commits 17d60f1f, 0227ace7 y ee35e63b):
//
//  - `ORDER_TOTAL_CHANGED` { expectedTotal, total, currency }: el total real superó el que el cajero tenía en pantalla
//    (`checkoutData.expectedTotal`). No se creó la orden ni se cobró nada. Se confirma y se reenvía con `expectedTotal` = el
//    total nuevo y la MISMA `clientSaleId`.
//  - `SETTLEMENT_REFUND_REQUIRED` { publicId, refundAmount, currency, paymentMethod, reason, message }: el dinero entró y los
//    boletos no se pudieron emitir; la venta quedó «por devolver». Repetir la misma `clientSaleId` da este mismo 409. NUNCA se
//    enseña «vendido», ni se entregan boletos, ni se imprime nada.
//  - `ORDER_FAILED` { publicId, message }: la venta falló sin cobro; repetir la misma `clientSaleId` ya no la «vende». Con el
//    cajero presente se vuelve a empezar con una `clientSaleId` NUEVA y la venta armada; la cola sin señal no la reintenta.
//  - `ORDER_PENDING` { publicId, message } (solo `offline/sync`): la venta TODAVÍA puede completarse en el servidor. No es un
//    rechazo ni una devolución: se queda en «Por revisar» con «sigue en proceso», se reenvía sola con la MISMA `clientSaleId`
//    (reintentos espaciados) y nunca se descarta ni se da por devuelta.
//
// Lógica pura: sin SwiftUI ni red (`TaquillaConflictosDeCobroTests.swift`).

// MARK: Lectura del 409

/// Un 409 del cobro que no es un fallo cualquiera. Guardable (`Codable`): una venta sin señal que el servidor no aceptó lo
/// lleva en la cola hasta que el cajero la resuelve.
struct TaquillaConflictoDeCobro: Codable, Equatable {
    enum Tipo: String, Codable {
        case totalCambio
        case porDevolver
        case ventaFallida
        /// `ORDER_PENDING`: la venta sigue en proceso en el servidor (puede completarse). Solo en la cola sin señal.
        case enProceso
    }

    let tipo: Tipo
    /// `totalCambio`: lo que el cajero tenía en pantalla (el `expectedTotal` que se mandó).
    var esperado: Double? = nil
    /// `totalCambio`: el total que pide el servidor ahora.
    var total: Double? = nil
    /// `porDevolver`: lo que hay que devolver (`refundAmount`).
    var monto: Double? = nil
    var moneda: String = "MXN"
    /// El folio de la venta (`publicId`).
    var folio: String? = nil
    /// `paymentMethod` de la orden, en mayúsculas.
    var metodo: String? = nil
    var motivo: String? = nil
    var mensaje: String? = nil

    static let codigoTotalCambio = "ORDER_TOTAL_CHANGED"
    static let codigoPorDevolver = "SETTLEMENT_REFUND_REQUIRED"
    static let codigoVentaFallida = "ORDER_FAILED"
    static let codigoEnProceso = "ORDER_PENDING"

    /// Cuánto sube el cobro con el total nuevo (siempre mayor a 0 en un `totalCambio`).
    var diferencia: Double {
        guard let esperado, let total else { return 0 }
        return TaquillaDinero.redondear2(max(0, total - esperado))
    }

    // MARK: Cuerpo del error

    /// El conflicto que trae un cuerpo de error o una entrada de `failures` de `offline/sync`. Sin `code` conocido, o con cifras
    /// que no sirven (no se puede enseñar «$0.00»), `nil`: quien llama cae al mensaje del servidor.
    static func desde(cuerpo: [String: Any]?) -> TaquillaConflictoDeCobro? {
        guard let cuerpo, let codigo = texto(cuerpo["code"]) else { return nil }
        let moneda: String = texto(cuerpo["currency"]) ?? "MXN"
        switch codigo {
        case codigoTotalCambio:
            guard let esperado = numero(cuerpo["expectedTotal"]), let total = numero(cuerpo["total"]), total > 0 else { return nil }
            return TaquillaConflictoDeCobro(
                tipo: .totalCambio,
                esperado: TaquillaDinero.redondear2(esperado),
                total: TaquillaDinero.redondear2(total),
                moneda: moneda,
                mensaje: texto(cuerpo["message"])
            )
        case codigoPorDevolver:
            guard let monto = numero(cuerpo["refundAmount"]), monto > 0 else { return nil }
            return TaquillaConflictoDeCobro(
                tipo: .porDevolver,
                monto: TaquillaDinero.redondear2(monto),
                moneda: moneda,
                folio: texto(cuerpo["publicId"]),
                metodo: (texto(cuerpo["paymentMethod"]) ?? "CASH").uppercased(),
                motivo: texto(cuerpo["reason"]),
                mensaje: texto(cuerpo["message"])
            )
        case codigoVentaFallida:
            return TaquillaConflictoDeCobro(
                tipo: .ventaFallida, moneda: moneda, folio: texto(cuerpo["publicId"]), mensaje: texto(cuerpo["message"])
            )
        case codigoEnProceso:
            return TaquillaConflictoDeCobro(
                tipo: .enProceso, moneda: moneda, folio: texto(cuerpo["publicId"]), mensaje: texto(cuerpo["message"])
            )
        default:
            return nil
        }
    }

    /// El conflicto de un error del cobro: solo un 409 con uno de los tres códigos. `totalPorOmision`: si el servidor dijo
    /// «por devolver» sin cifra legible, se devuelve lo que valía la venta (nunca se pierde el aviso).
    static func desde(_ error: Error, totalPorOmision: Double? = nil) -> TaquillaConflictoDeCobro? {
        guard let api = error as? ApiError, api.codigo == 409 else { return nil }
        var objeto: [String: Any]? = nil
        if let cuerpo = api.cuerpo, !cuerpo.isEmpty {
            objeto = (try? JSONSerialization.jsonObject(with: cuerpo)) as? [String: Any]
        }
        if let conflicto = desde(cuerpo: objeto) { return conflicto }
        switch api.codigoError {
        case codigoPorDevolver:
            // El servidor dijo «por devolver» con importe cero (una cortesía): no hay dinero que devolver, la venta no se
            // completó y se empieza de nuevo con una clave nueva.
            if let n = numero(objeto?["refundAmount"]), n <= 0 {
                return TaquillaConflictoDeCobro(tipo: .ventaFallida, folio: texto(objeto?["publicId"]), mensaje: api.mensajeServidor)
            }
            guard let total = totalPorOmision, total > 0 else { return nil }
            return TaquillaConflictoDeCobro(
                tipo: .porDevolver, monto: TaquillaDinero.redondear2(total), folio: texto(objeto?["publicId"]),
                metodo: nil, mensaje: api.mensajeServidor
            )
        case codigoVentaFallida:
            return TaquillaConflictoDeCobro(tipo: .ventaFallida, folio: texto(objeto?["publicId"]), mensaje: api.mensajeServidor)
        case codigoEnProceso:
            return TaquillaConflictoDeCobro(tipo: .enProceso, folio: texto(objeto?["publicId"]), mensaje: api.mensajeServidor)
        default:
            return nil
        }
    }

    // MARK: Respaldo por texto (offline/sync sin `failures`)

    /// Mientras `offline/sync` no mande el código (`failures`), la cola lo reconoce por el texto que sí manda
    /// (`orders/order-total.ts` y `orders/settlement-conflicts.ts`). Si el texto no coincide devuelve `nil` y la venta queda como
    /// una rechazada cualquiera: sigue en la cola, visible en el Corte.
    static func desde(texto mensaje: String?) -> TaquillaConflictoDeCobro? {
        guard let mensaje, !mensaje.isEmpty else { return nil }
        let t: String = mensaje.lowercased()
        let cifras: [Double] = montos(en: mensaje)
        if t.contains("el total cambió de"), cifras.count >= 2, cifras[1] > 0 {
            return TaquillaConflictoDeCobro(
                tipo: .totalCambio, esperado: cifras[0], total: cifras[1], mensaje: mensaje
            )
        }
        if t.contains("por devolver"), let primera = cifras.first, primera > 0 {
            return TaquillaConflictoDeCobro(tipo: .porDevolver, monto: primera, mensaje: mensaje)
        }
        if t.contains("no se completó"), t.contains("desde el inicio") {
            return TaquillaConflictoDeCobro(tipo: .ventaFallida, mensaje: mensaje)
        }
        if t.contains("sigue en proceso") {
            return TaquillaConflictoDeCobro(tipo: .enProceso, folio: folioEnProceso(en: mensaje), mensaje: mensaje)
        }
        return nil
    }

    /// «La venta BT-7 sigue en proceso…» → «BT-7» (el folio, si el texto lo trae).
    private static func folioEnProceso(en texto: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: "venta\\s+([A-Za-z0-9-]+)\\s+sigue en proceso", options: [.caseInsensitive]) else {
            return nil
        }
        let todo = NSRange(texto.startIndex..., in: texto)
        guard let m = regex.firstMatch(in: texto, options: [], range: todo), m.numberOfRanges == 2,
              let r = Range(m.range(at: 1), in: texto) else { return nil }
        return String(texto[r])
    }

    /// Los importes «$1,250.00» de un texto, en orden.
    static func montos(en texto: String) -> [Double] {
        guard let regex = try? NSRegularExpression(pattern: "\\$([0-9][0-9,]*(?:\\.[0-9]+)?)", options: []) else { return [] }
        let todo = NSRange(texto.startIndex..., in: texto)
        var salida: [Double] = []
        for m in regex.matches(in: texto, options: [], range: todo) where m.numberOfRanges == 2 {
            guard let r = Range(m.range(at: 1), in: texto) else { continue }
            let limpio: String = String(texto[r]).replacingOccurrences(of: ",", with: "")
            if let valor = Double(limpio) { salida.append(valor) }
        }
        return salida
    }

    // MARK: Valores sueltos del JSON

    private static func texto(_ valor: Any?) -> String? {
        guard let s = valor as? String else { return nil }
        let limpio: String = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.isEmpty ? nil : limpio
    }

    private static func numero(_ valor: Any?) -> Double? {
        if let s = valor as? String { return Double(s.trimmingCharacters(in: .whitespaces)) }
        if let n = valor as? NSNumber {
            if CFGetTypeID(n) == CFBooleanGetTypeID() { return nil }
            let d: Double = n.doubleValue
            return d.isFinite ? d : nil
        }
        return nil
    }
}

// MARK: «El total cambió»

/// La forma de pago tal como la cuentan los textos del conflicto (los de web y Android).
enum TaquillaFormaDelAviso {
    case efectivo
    case tarjeta
    case mixto
}

/// Lo que dice la hoja «El total cambió»: antes y ahora, confirmar antes de cobrar.
struct TaquillaAvisoTotalCambiado: Equatable {
    let titulo: String
    let lineas: [String]
    let confirmar: String
    let cancelar: String
    /// Lo que ya cobró la terminal: si se cancela hay que devolverlo. `nil` = no se cobró nada que devolver.
    let devolverAlCancelar: Double?
    /// Lo que sube el cobro con el total nuevo.
    let diferencia: Double
}

/// El total cambió (409 `ORDER_TOTAL_CHANGED`) y el cajero todavía no responde. Nada se cobró en el servidor.
struct TaquillaTotalCambiado: Equatable, Identifiable {
    let metodo: TaquillaMetodoPago
    /// Lo que el cajero tenía en pantalla.
    let antes: Double
    /// Lo que pide el servidor.
    let ahora: Double
    /// Lo que la terminal del banco ya había aprobado (con tarjeta, todo el total; en el mixto, solo la parte de tarjeta).
    let enTerminal: Double
    let moneda: String

    var id: String { return "\(antes)|\(ahora)" }

    /// ¿La terminal ya cobró algo que habría que devolver si se cancela?
    var terminalYaCobro: Bool {
        return (metodo == .tarjeta || metodo == .mixto) && enTerminal > 0.004
    }

    var forma: TaquillaFormaDelAviso {
        if !terminalYaCobro { return .efectivo }
        return metodo == .mixto ? .mixto : .tarjeta
    }

    var aviso: TaquillaAvisoTotalCambiado {
        return TaquillaTextosConflicto.avisoTotalCambiado(forma: forma, antes: antes, ahora: ahora, tarjeta: enTerminal)
    }
}

// MARK: Devolver

/// Una devolución que el cajero todavía debe hacer. Se guarda en el teléfono hasta «Ya lo devolví»: cerrar la app no la pierde.
struct TaquillaDevolucion: Codable, Equatable, Identifiable {
    enum Origen: String, Codable {
        /// El servidor dijo «por devolver» (409 `SETTLEMENT_REFUND_REQUIRED`).
        case servidor
        /// El cajero canceló la venta porque el total cambió con la terminal ya cobrada.
        case totalCancelado
    }

    /// El folio de la venta (`publicId`) o un id local si no hay orden.
    let id: String
    let folio: String?
    let monto: Double
    let efectivo: Double
    let tarjeta: Double
    let moneda: String
    let origen: Origen
    /// Cuándo se detectó (ISO).
    let creada: String

    /// La devolución que sale de un 409 `SETTLEMENT_REFUND_REQUIRED`, repartida con la forma de pago de la venta. `tarjeta`: lo
    /// que la terminal ya había cobrado (con tarjeta, todo; en el mixto, su parte).
    static func desde(
        _ conflicto: TaquillaConflictoDeCobro, metodo: TaquillaMetodoPago, tarjeta: Double, ahora: String
    ) -> TaquillaDevolucion? {
        guard conflicto.tipo == .porDevolver, let monto = conflicto.monto, monto > 0 else { return nil }
        let partes = TaquillaTextosConflicto.repartirDevolucion(monto: monto, metodo: metodo, tarjeta: tarjeta)
        return TaquillaDevolucion(
            id: conflicto.folio ?? ("local-" + ahora), folio: conflicto.folio, monto: monto,
            efectivo: partes.efectivo, tarjeta: partes.tarjeta, moneda: conflicto.moneda, origen: .servidor, creada: ahora
        )
    }

    /// La devolución de cancelar una venta cuyo total cambió con la terminal ya cobrada: se devuelve lo que se había cobrado.
    static func porCancelar(
        monto: Double, metodo: TaquillaMetodoPago, tarjeta: Double, moneda: String, idLocal: String, ahora: String
    ) -> TaquillaDevolucion {
        let partes = TaquillaTextosConflicto.repartirDevolucion(monto: monto, metodo: metodo, tarjeta: tarjeta)
        return TaquillaDevolucion(
            id: idLocal, folio: nil, monto: TaquillaDinero.redondear2(monto), efectivo: partes.efectivo, tarjeta: partes.tarjeta,
            moneda: moneda, origen: .totalCancelado, creada: ahora
        )
    }
}

/// La pantalla completa «Devuelve $X al cliente».
struct TaquillaPantallaDevolver: Equatable {
    let titulo: String
    let introduccion: String
    /// «Venta BT-12»; `nil` si la devolución no tiene folio.
    let folio: String?
    let lineas: [String]
    /// La venta NO se vendió: ni boletos ni impresión.
    let advertencia: String
    let boton: String
}

enum TaquillaDevoluciones {
    static func agregar(_ nueva: TaquillaDevolucion, a lista: [TaquillaDevolucion]) -> [TaquillaDevolucion] {
        var salida: [TaquillaDevolucion] = lista.filter { (d: TaquillaDevolucion) in d.id != nueva.id }
        salida.append(nueva)
        return salida
    }

    static func quitar(id: String, de lista: [TaquillaDevolucion]) -> [TaquillaDevolucion] {
        return lista.filter { (d: TaquillaDevolucion) in d.id != id }
    }
}

/// Las devoluciones pendientes del cajero, en el teléfono (`UserDefaults`; sin secretos: folio, cantidades y hora).
struct TaquillaDevolucionesAlmacen {
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    private func clave(_ usuarioId: String) -> String {
        return "taquilla.devoluciones." + usuarioId
    }

    func lista(usuarioId: String) -> [TaquillaDevolucion] {
        guard let datos = defaults.data(forKey: clave(usuarioId)) else { return [] }
        return (try? JSONDecoder().decode([TaquillaDevolucion].self, from: datos)) ?? []
    }

    func guardar(_ lista: [TaquillaDevolucion], usuarioId: String) {
        if lista.isEmpty {
            defaults.removeObject(forKey: clave(usuarioId))
            return
        }
        if let datos = try? JSONEncoder().encode(lista) {
            defaults.set(datos, forKey: clave(usuarioId))
        }
    }
}

// MARK: Textos (los mismos que web y Android)

enum TaquillaTextosConflicto {

    /// «El total cambió»: efectivo, antes y ahora; con la terminal ya cobrada, solo la diferencia o cancelar para devolver.
    static func avisoTotalCambiado(
        forma: TaquillaFormaDelAviso, antes: Double, ahora: Double, tarjeta: Double
    ) -> TaquillaAvisoTotalCambiado {
        let a: Double = TaquillaDinero.redondear2(antes)
        let b: Double = TaquillaDinero.redondear2(ahora)
        let d: Double = TaquillaDinero.redondear2(max(0, b - a))
        switch forma {
        case .tarjeta:
            return TaquillaAvisoTotalCambiado(
                titulo: "El total cambió",
                lineas: ["La terminal ya cobró \(Formato.moneda(a)). El total ahora es \(Formato.moneda(b)): faltan \(Formato.moneda(d))."],
                confirmar: "Ya cobré los \(Formato.moneda(d))",
                cancelar: "Cancelar y devolver \(Formato.moneda(a))",
                devolverAlCancelar: a, diferencia: d
            )
        case .mixto:
            let c: Double = TaquillaDinero.redondear2(tarjeta)
            return TaquillaAvisoTotalCambiado(
                titulo: "El total cambió",
                lineas: [
                    "La tarjeta ya cobró \(Formato.moneda(c)). El total ahora es \(Formato.moneda(b)): faltan \(Formato.moneda(d)) en efectivo."
                ],
                confirmar: "Ya recibí los \(Formato.moneda(d))",
                cancelar: "Cancelar y devolver \(Formato.moneda(a))",
                devolverAlCancelar: a, diferencia: d
            )
        case .efectivo:
            return TaquillaAvisoTotalCambiado(
                titulo: "El total cambió",
                lineas: ["Antes \(Formato.moneda(a))", "Ahora \(Formato.moneda(b))", "Confírmalo con el cliente antes de cobrar."],
                confirmar: "Cobrar \(Formato.moneda(b))",
                cancelar: "Cancelar",
                devolverAlCancelar: nil, diferencia: d
            )
        }
    }

    /// Cuánto va por efectivo y cuánto por tarjeta. En el mixto la tarjeta es lo que ya había aprobado la terminal (sin pasar de
    /// lo devuelto).
    static func repartirDevolucion(
        monto: Double, metodo: TaquillaMetodoPago, tarjeta: Double
    ) -> (efectivo: Double, tarjeta: Double) {
        let total: Double = TaquillaDinero.redondear2(max(0, monto))
        switch metodo {
        case .tarjeta:
            return (0, total)
        case .mixto:
            let c: Double = TaquillaDinero.redondear2(min(total, max(0, tarjeta)))
            return (TaquillaDinero.redondear2(total - c), c)
        case .efectivo, .cortesia:
            return (total, 0)
        }
    }

    /// La pantalla «Devuelve $X al cliente».
    static func pantallaDevolver(_ d: TaquillaDevolucion) -> TaquillaPantallaDevolver {
        var lineas: [String] = []
        if d.efectivo > 0.004 { lineas.append("Efectivo \(Formato.moneda(d.efectivo))") }
        if d.tarjeta > 0.004 { lineas.append("Tarjeta \(Formato.moneda(d.tarjeta)): anula el cobro en la terminal") }
        return TaquillaPantallaDevolver(
            titulo: "Devuelve \(Formato.moneda(d.monto)) al cliente",
            introduccion: d.origen == .totalCancelado
                ? "Cancelaste la venta porque el total cambió."
                : "La venta no se completó: no se emitieron boletos.",
            folio: d.folio.map { (f: String) -> String in "Venta " + f },
            lineas: lineas,
            advertencia: "No entregues boletos ni imprimas nada.",
            boton: "Ya lo devolví"
        )
    }

    /// `ORDER_FAILED` con el cajero presente: no hubo cobro en el servidor. La venta queda armada y se reenvía con una
    /// `clientSaleId` nueva. Con tarjeta o mixto la terminal sí cobró: no se vuelve a cobrar, solo se registra.
    static func ventaFallida(metodo: TaquillaMetodoPago, terminalCobro: Bool) -> String {
        if terminalCobro && (metodo == .tarjeta || metodo == .mixto) {
            return "Esa venta no se completó. La terminal ya cobró: no la cobres otra vez, solo vuelve a registrarla."
        }
        return "Esa venta no se completó y no hubo cobro. Vuelve a cobrar."
    }

    // MARK: «Por revisar»

    /// Qué hacer con una venta guardada sin señal que el servidor no registró (el cliente ya pagó en efectivo).
    static func consejoPorRevisar(_ conflicto: TaquillaConflictoDeCobro?, monto: Double) -> String {
        guard let conflicto else {
            return "No se registró la venta de \(Formato.moneda(monto)). El cliente ya pagó en efectivo: avisa a tu supervisor antes de devolverle el dinero."
        }
        switch conflicto.tipo {
        case .porDevolver:
            return "Devuelve \(Formato.moneda(conflicto.monto ?? monto)) en efectivo al cliente: no se pudieron emitir los boletos y la venta quedó «por devolver»."
        case .ventaFallida:
            return "La venta de \(Formato.moneda(monto)) no se completó y no se registró. Véndela otra vez con una venta nueva o devuelve el efectivo al cliente."
        case .totalCambio:
            let antes: Double = conflicto.esperado ?? monto
            let ahora: Double = conflicto.total ?? monto
            return "El total cambió de \(Formato.moneda(antes)) a \(Formato.moneda(ahora)). Cobra \(Formato.moneda(conflicto.diferencia)) más al cliente y avisa a tu supervisor."
        case .enProceso:
            return enProcesoConsejo
        }
    }

    /// El botón de cada venta de «Por revisar»: lo que el cajero hizo con el cliente.
    static func accionPorRevisar(_ conflicto: TaquillaConflictoDeCobro?) -> String {
        guard let conflicto else { return "Ya la resolví" }
        switch conflicto.tipo {
        case .porDevolver: return "Ya devolví"
        case .totalCambio: return "Confirmar \(Formato.moneda(conflicto.total ?? 0)) y enviar"
        case .ventaFallida: return "Ya la resolví"
        case .enProceso: return "Reintentar ahora"
        }
    }

    /// Lo que dice una venta que el servidor todavía está terminando (`ORDER_PENDING`): ni se devuelve ni se cobra otra vez.
    static let enProcesoConsejo =
        "La venta sigue en proceso. No devuelvas el dinero ni cobres otra vez: se vuelve a enviar sola."

    /// Lo que se le explica a quien tiene SOLO ventas en proceso (si hay otras por revisar, manda `ayudaPorRevisar`).
    static let ayudaEnProceso =
        "El servidor todavía está terminando estas ventas. Se envían solas; no devuelvas ni cobres otra vez. Mientras estén aquí no se puede cerrar la caja; si pasan 15 minutos, un supervisor puede cerrar con su PIN."

    /// Con el cajero presente, el cobro en línea contestó `ORDER_PENDING`: el siguiente «Cobrar» lleva la misma clave.
    static let enProcesoEnLinea =
        "La venta sigue en proceso en el servidor. No devuelvas el dinero ni cobres otra vez: espera un momento y toca «Cobrar» de nuevo; no se cobra doble."

    /// Con una mezcla (algunas en proceso y otras que piden al cajero) la ayuda lo dice: las primeras se envían solas.
    static let ayudaMezclada =
        "El cliente ya pagó y el servidor no registró estas ventas. No se borran: resuelve cada una (las que siguen en proceso se envían solas; no devuelvas ni cobres otra vez). Mientras estén aquí no se puede cerrar la caja."

    static func ayudaDelCortePorRevisar(enProceso: Int, total: Int) -> String {
        if total > 0 && enProceso >= total { return ayudaEnProceso }
        if enProceso > 0 { return ayudaMezclada }
        return ayudaPorRevisar
    }

    static let tituloPorRevisar = "Por revisar"
    static let ayudaPorRevisar =
        "El cliente ya pagó y el servidor no registró estas ventas. No se borran ni se envían solas: resuélvelas una por una. Mientras estén aquí no se puede cerrar la caja."

    static func tituloDelCortePorRevisar(cantidad: Int) -> String {
        return cantidad == 1 ? "1 venta por revisar" : "\(cantidad) ventas por revisar"
    }

    /// «Ana Pérez · $500.00 · 4:05 p. m. · BT-12»: cliente (si se tomó), monto, hora y folio (si el servidor lo dio) de una venta
    /// por revisar.
    static func lineaPorRevisar(_ venta: TaquillaVentaEnCola) -> String {
        var partes: [String] = []
        if let cliente = venta.cliente { partes.append(cliente) }
        partes.append(Formato.moneda(venta.total))
        if venta.creada > 0 { partes.append(Formato.hora(Date(timeIntervalSince1970: venta.creada))) }
        if let folio = venta.conflicto?.folio, !folio.isEmpty { partes.append(folio) }
        return partes.joined(separator: " · ")
    }

    // MARK: Cerrar la caja con ventas en proceso

    /// El aviso de «Cerrar turno» cuando lo único que lo bloquea son ventas todavía en proceso y ya pasaron los plazos: un
    /// supervisor puede cerrar con su PIN y quedan «Por revisar».
    static func avisoCierreConSupervisor(cantidad: Int) -> String {
        let cuantas: String = cantidad == 1 ? "1 venta todavía en proceso" : "\(cantidad) ventas todavía en proceso"
        return "Hay \(cuantas) en el servidor. Un supervisor puede cerrar con su PIN: quedan «Por revisar»."
    }

    static let botonCerrarConSupervisor = "Cerrar con supervisor"

    static let campoPinSupervisor =
        "Un supervisor autoriza este cierre con su PIN de gerente. Las ventas en proceso quedan «Por revisar»: no se borran ni se dan por vendidas o devueltas."
}

// MARK: Respuesta de offline/sync con el código del conflicto

/// Una entrada de `failures` de `offline/sync`: el código del rechazo y sus cifras. Aditivo a `errors`: si el API no la manda,
/// la cola reconoce el conflicto por el texto (`TaquillaConflictoDeCobro.desde(texto:)`).
struct TaquillaFallaDeSync: Equatable {
    let clientSaleId: String?
    let conflicto: TaquillaConflictoDeCobro?
    let mensaje: String?
}

extension TaquillaFallaDeSync: Decodable {
    private enum Llaves: String, CodingKey {
        case clientSaleId, code, message, publicId, expectedTotal, total, refundAmount, currency, paymentMethod, reason
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        self.clientSaleId = c.texto(.clientSaleId)
        self.mensaje = c.texto(.message)
        var cuerpo: [String: Any] = [:]
        if let v = c.texto(.code) { cuerpo["code"] = v }
        if let v = c.texto(.message) { cuerpo["message"] = v }
        if let v = c.texto(.publicId) { cuerpo["publicId"] = v }
        if let v = c.numero(.expectedTotal) { cuerpo["expectedTotal"] = v }
        if let v = c.numero(.total) { cuerpo["total"] = v }
        if let v = c.numero(.refundAmount) { cuerpo["refundAmount"] = v }
        if let v = c.texto(.currency) { cuerpo["currency"] = v }
        if let v = c.texto(.paymentMethod) { cuerpo["paymentMethod"] = v }
        if let v = c.texto(.reason) { cuerpo["reason"] = v }
        self.conflicto = TaquillaConflictoDeCobro.desde(cuerpo: cuerpo)
    }
}
