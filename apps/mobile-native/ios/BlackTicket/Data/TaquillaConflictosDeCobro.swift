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

    /// Cuánto cambia el cobro con el total nuevo (siempre mayor a 0 en un `totalCambio`): falta si subió, sobra si bajó.
    var diferencia: Double {
        guard let esperado, let total else { return 0 }
        return TaquillaDinero.redondear2(abs(total - esperado))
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

/// Una devolución que el cajero todavía debe hacer. Se guarda en el teléfono: cerrar la app no la pierde. Ya devuelta (o en
/// manos del gerente) se conserva y sale en el Corte.
struct TaquillaDevolucion: Codable, Equatable, Identifiable {
    enum Origen: String, Codable {
        /// El servidor dijo «por devolver» (409 `SETTLEMENT_REFUND_REQUIRED`).
        case servidor
        /// El cajero canceló la venta porque el total cambió con la terminal ya cobrada.
        case totalCancelado
        /// La terminal cobró y el servidor contestó 409: no hay orden ni boletos.
        case cobradoSinBoleto
    }

    /// El folio de la venta (`publicId`) o un id local si no hay orden.
    var id: String
    let folio: String?
    var monto: Double
    var efectivo: Double
    var tarjeta: Double
    let moneda: String
    let origen: Origen
    /// Cuándo se detectó (ISO).
    var creada: String
    /// Solo en «cobrado sin boleto»: la referencia que tecleó el cajero y la venta a la que pertenece el cobro. Con esto se
    /// podrá registrar después en el servidor.
    var referencia: String? = nil
    var clientSaleId: String? = nil
    var terminalId: String? = nil
    var sessionId: String? = nil
    /// Cuándo se marcó devuelto y con qué referencia.
    var devuelto: String? = nil
    var referenciaDevolucion: String? = nil
    /// «Lo resuelve el gerente»: la caja sigue vendiendo y el caso queda en el Corte.
    var paraGerente: Bool? = nil
    /// Lo que dijo el servidor al no registrar la venta, o por qué no hay referencia.
    var motivo: String? = nil
    /// La función y los lugares de la venta que no se registró: para saber de qué cobro se habla.
    var funcion: String? = nil
    var lugares: String? = nil
    /// Ya viajó anotado en un corte: no vuelve a pedir el PIN al cerrar.
    var reportada: Bool? = nil
    /// Falta avisarle al servidor que ya se devolvió (sin señal al marcarla).
    var porAvisar: Bool? = nil
    /// Venta mixta que este teléfono no guarda: no se sabe cuánto fue con tarjeta.
    var mixtoSinReparto: Bool? = nil
    /// Quién cobró: solo esa persona avisa sin PIN.
    var cajeroId: String? = nil
    /// El servidor no sabe cuánto se cobró: `monto` es 0 y no se enseña como cifra.
    var montoPorConfirmar: Bool? = nil
    /// Llave de esta devolución en el servidor: la misma en cada reintento.
    var devolucionId: String? = nil
    /// La de la parte en efectivo de una mixta, que se devuelve aparte.
    var devolucionIdEfectivo: String? = nil
    /// Lo de tarjeta, ¿sale en efectivo del cajón? Lo contesta el cajero.
    var delCajon: Bool? = nil
    /// Cuánto salió del cajón, según el servidor.
    var montoDelCajon: Double? = nil
    /// Lo que tecleó el cajero cuando el monto estaba por confirmar.
    var montoTecleado: Double? = nil
    /// La cifra de la venta que manda el servidor, solo como referencia.
    var montoDeLaVenta: Double? = nil
    /// Ya se mandó: la cifra no se cambia (con la misma llave el servidor la rechaza).
    var enviada: Bool? = nil
    /// De qué organización es: en un teléfono con dos, cada una ve solo lo suyo.
    var organizacionId: String? = nil
    /// Mixta sin reparto conocido: cuánto se cobró en efectivo y cuánto con tarjeta, escrito por el gerente.
    var cobroEfectivo: Double? = nil
    var cobroTarjeta: Double? = nil
    /// Turno en que se entregó el dinero, si se anotó sin conexión.
    var devueltaEnTurno: String? = nil
    /// El API ya la tiene, sin registrar: falta que un gerente la registre.
    var porRegistrar: Double? = nil
    /// El API no aceptó registrarla tal como se anotó: no se reintenta sola.
    var rechazada: Bool? = nil

    var repartidaAMano: Bool { return cobroEfectivo != nil && cobroTarjeta != nil }

    /// ¿Hay que escribir cuánto se cobró en efectivo y cuánto con tarjeta?
    var seReparteAMano: Bool { return mixtoSinReparto == true || repartidaAMano }

    /// La misma devolución con otra cifra: es otra devolución para el API, así que las llaves no se reusan. Con dos formas de
    /// pago ya no se sabe cuánto queda de cada una.
    func conCifra(_ cifra: Double) -> TaquillaDevolucion {
        if montoPorConfirmar != true && abs(cifra - monto) < 0.005 { return self }
        let mixta: Bool = mixtoSinReparto == true || repartidaAMano || (efectivo > 0.004 && tarjeta > 0.004)
        let enEfectivo: Bool = !mixta && tarjeta <= 0.004 && (efectivo > 0.004 || origen == .servidor)
        var salida = self
        salida.monto = cifra
        salida.efectivo = enEfectivo ? cifra : 0
        salida.tarjeta = enEfectivo ? 0 : cifra
        salida.mixtoSinReparto = mixta ? true : nil
        salida.montoPorConfirmar = nil
        salida.cobroEfectivo = nil
        salida.cobroTarjeta = nil
        salida.devolucionId = nil
        salida.devolucionIdEfectivo = nil
        salida.enviada = nil
        salida.rechazada = nil
        return salida
    }

    /// Las dos partes que el API dice que faltan: se proponen tal cual.
    func conReparto(_ falta: Double, enEfectivo: Double, conTarjeta: Double) -> TaquillaDevolucion {
        let igual: Bool = montoPorConfirmar != true && mixtoSinReparto != true && !repartidaAMano
            && abs(monto - falta) < 0.005 && abs(efectivo - enEfectivo) < 0.005 && abs(tarjeta - conTarjeta) < 0.005
        if igual { return self }
        var salida = self
        salida.monto = falta
        salida.efectivo = enEfectivo
        salida.tarjeta = conTarjeta
        salida.mixtoSinReparto = nil
        salida.montoPorConfirmar = nil
        salida.cobroEfectivo = nil
        salida.cobroTarjeta = nil
        salida.devolucionId = nil
        salida.devolucionIdEfectivo = nil
        salida.delCajon = nil
        salida.montoTecleado = nil
        salida.enviada = nil
        salida.rechazada = nil
        return salida
    }

    /// Lo que el servidor dice que todavía falta: una devolución nueva, que llevará su propia llave.
    func resto(_ falta: Double, ahora: String) -> TaquillaDevolucion {
        var salida = conCifra(falta)
        salida.id = "resto-" + (devolucionId ?? id)
        salida.creada = ahora
        salida.devuelto = nil
        salida.referenciaDevolucion = nil
        salida.devolucionId = nil
        salida.devolucionIdEfectivo = nil
        salida.delCajon = nil
        salida.montoDelCajon = nil
        salida.montoTecleado = nil
        salida.enviada = nil
        salida.porAvisar = nil
        salida.reportada = nil
        salida.paraGerente = nil
        salida.motivo = CobroConTerminal.faltaLaDiferencia
        salida.mixtoSinReparto = (mixtoSinReparto == true || repartidaAMano) ? true : nil
        salida.cobroEfectivo = nil
        salida.cobroTarjeta = nil
        salida.devueltaEnTurno = nil
        salida.porRegistrar = nil
        salida.rechazada = nil
        return salida
    }

    /// Lo tecleado es más que la cifra de la venta: se avisa antes de mandar; el servidor decide.
    func esMasQueLaVenta(_ tecleado: Double?) -> Bool {
        guard montoPorConfirmar == true, let tecleado, let montoDeLaVenta else { return false }
        return tecleado > montoDeLaVenta + 0.004
    }

    /// ¿Falta que el cajero haga algo?
    var porHacer: Bool { return devuelto == nil && paraGerente != true }

    /// ¿Hubo cobro en la terminal? Entonces la devolución se anota con su referencia.
    var enTerminal: Bool { return origen == .cobradoSinBoleto || tarjeta > 0.004 }

    /// ¿Lo que se devuelve vuelve a la tarjeta? A lo que queda solo en efectivo no le toca la terminal.
    func devueltaALaTarjeta(delCajon: Bool?) -> Bool {
        let soloEfectivo: Bool = !seReparteAMano && montoPorConfirmar != true && efectivo > 0.004 && tarjeta <= 0.004
        return enTerminal && delCajon != true && !soloEfectivo
    }

    /// «Marcar devuelto». Con PIN: motivo y PIN de gerente. Sin PIN (sin conexión, o sin nada que avisar): a la tarjeta, la
    /// referencia de la devolución (y la del cobro, si no la traía) o el motivo de que no la haya; del cajón, el motivo.
    func puedeMarcarDevuelta(
        referencia: String, referenciaTerminal: String = "", motivo: String, pin: String, pidePin: Bool, delCajon: Bool? = nil
    ) -> Bool {
        func lleno(_ t: String) -> Bool { return !t.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        if pidePin { return lleno(motivo) && lleno(pin) }
        if !enTerminal { return origen != .servidor || lleno(motivo) }
        if !devueltaALaTarjeta(delCajon: delCajon ?? self.delCajon) { return lleno(motivo) }
        return lleno(motivo) || (lleno(referencia) && (lleno(self.referencia ?? "") || lleno(referenciaTerminal)))
    }

    /// Con terminal, qué pasó y qué hacer: «… Devuelve en la terminal (ref. 482913) y anota la devolución.»
    func explicacion(porOmision: String) -> String {
        if !enTerminal { return porOmision }
        var que: String = porOmision
        if let m = motivo?.trimmingCharacters(in: .whitespacesAndNewlines), !m.isEmpty {
            que = m.hasSuffix(".") ? m : m + "."
        }
        let ref: String = (referencia?.isEmpty == false) ? " (ref. \(referencia ?? ""))" : ""
        return "\(que) Devuelve en la terminal\(ref) y anota la devolución."
    }

    /// «Devuelto · ref. 991», «Lo resuelve el gerente» o «Por devolver».
    var estadoEnElCorte: String {
        if devuelto != nil {
            let ref: String = referenciaDevolucion.map { " · ref. \($0)" } ?? ""
            var cajon: String = ""
            if let salio = montoDelCajon, salio > 0.004 { cajon = " · del cajón \(Formato.moneda(salio))" }
            let falta: Bool = porAvisar == true || porRegistrar != nil
            return "Devuelto" + ref + cajon + (falta ? " · falta registrar la devolución" : "")
        }
        if paraGerente == true { return "Lo resuelve el gerente" }
        return "Por devolver"
    }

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

    /// El cobro que la terminal aprobó y no tiene boletos. La clave es la de la venta: el mismo cobro no se anota dos veces.
    /// `tarjeta`: lo que cobró la terminal (con tarjeta, todo; en el mixto, su parte).
    static func sinBoleto(
        monto: Double, metodo: TaquillaMetodoPago, tarjeta: Double, moneda: String, referencia: String?,
        clientSaleId: String, terminalId: String, sessionId: String, ahora: String, origen: Origen = .cobradoSinBoleto
    ) -> TaquillaDevolucion {
        let partes = TaquillaTextosConflicto.repartirDevolucion(monto: monto, metodo: metodo, tarjeta: tarjeta)
        let tecleada: String = (referencia ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return TaquillaDevolucion(
            id: clientSaleId, folio: nil, monto: TaquillaDinero.redondear2(monto), efectivo: partes.efectivo,
            tarjeta: partes.tarjeta, moneda: moneda, origen: origen, creada: ahora,
            referencia: tecleada.isEmpty ? nil : tecleada, clientSaleId: clientSaleId, terminalId: terminalId,
            sessionId: sessionId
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
    /// La que ya está anotada no se pisa: podría estar devuelta o en manos del gerente.
    static func agregar(_ nueva: TaquillaDevolucion, a lista: [TaquillaDevolucion]) -> [TaquillaDevolucion] {
        let yaEsta: Bool = lista.contains(where: { (d: TaquillaDevolucion) -> Bool in
            // Una venta no tiene dos devoluciones abiertas: no se debe dos veces.
            return d.id == nueva.id
                || (nueva.clientSaleId != nil && d.clientSaleId == nueva.clientSaleId && d.devuelto == nil)
        })
        return yaEsta ? lista : lista + [nueva]
    }

    /// El servidor la rechazó sin anotar nada: la cifra puede volver a cambiar.
    static func soltar(id: String, en lista: [TaquillaDevolucion]) -> [TaquillaDevolucion] {
        return cambiar(id: id, en: lista) { $0.enviada = nil }
    }

    static func cambiar(
        id: String, en lista: [TaquillaDevolucion], como: (inout TaquillaDevolucion) -> Void
    ) -> [TaquillaDevolucion] {
        return lista.map { (d: TaquillaDevolucion) -> TaquillaDevolucion in
            var salida = d
            if d.id == id { como(&salida) }
            return salida
        }
    }

    /// Antes de mandar: las llaves y lo que contestó el cajero quedan en el teléfono.
    static func prepararEnvio(
        id: String, en lista: [TaquillaDevolucion], delCajon: Bool?, montoTecleado: Double?,
        reparto: (efectivo: Double, tarjeta: Double)? = nil
    ) -> [TaquillaDevolucion] {
        return cambiar(id: id, en: lista) { (d: inout TaquillaDevolucion) in
            d.devolucionId = d.devolucionId ?? UUID().uuidString.lowercased()
            d.devolucionIdEfectivo = d.devolucionIdEfectivo ?? UUID().uuidString.lowercased()
            d.delCajon = delCajon
            d.montoTecleado = montoTecleado
            d.enviada = true
            if let r = reparto {
                d.cobroEfectivo = r.efectivo
                d.cobroTarjeta = r.tarjeta
                if d.montoPorConfirmar == true {
                    d.montoTecleado = TaquillaDinero.redondear2(r.efectivo + r.tarjeta)
                }
            }
        }
    }

    /// El API no sabe cuánto fue de cada forma: lo escribe el gerente.
    static func sinReparto(id: String, en lista: [TaquillaDevolucion]) -> [TaquillaDevolucion] {
        return cambiar(id: id, en: lista) { (d: inout TaquillaDevolucion) in
            d.mixtoSinReparto = true
            d.cobroEfectivo = nil
            d.cobroTarjeta = nil
        }
    }

    /// Las que enseña el Corte: las abiertas (de cualquier turno) y las devueltas en este turno.
    static func delCorte(_ lista: [TaquillaDevolucion], sessionId: String?) -> [TaquillaDevolucion] {
        return lista.filter { (d: TaquillaDevolucion) -> Bool in
            // Lo devuelto que falta registrar sigue a la vista aunque el turno haya cambiado.
            return d.devuelto == nil || d.porAvisar == true || d.porRegistrar != nil
                || (sessionId != nil && d.sessionId == sessionId)
        }
    }
}

/// Las devoluciones de ESTE teléfono (no de un cajero: es dinero que se le debe a un cliente en la caja). Como los cobros, en
/// un archivo forzado a disco; con otros `defaults` (pruebas) viven con ellos. Sin secretos: folio, cantidades y hora.
struct TaquillaDevolucionesAlmacen {
    private let defaults: UserDefaults
    private let archivo: AlmacenDeCobros

    init(defaults: UserDefaults = .standard, archivo: AlmacenDeCobros? = nil) {
        self.defaults = defaults
        if let otro = archivo {
            self.archivo = otro
        } else if defaults === UserDefaults.standard {
            self.archivo = AlmacenDeCobrosEnArchivo(nombre: "boletera_taquilla_devoluciones.json")
        } else {
            self.archivo = AlmacenDeCobrosEnDefaults(defaults, clave: "taquilla.devolucionesDeLaCaja")
        }
    }

    /// Un elemento dañado se salta: un dato malo nunca rompe la caja ni se lleva a los demás.
    private struct Seguro: Decodable {
        let valor: TaquillaDevolucion?
        init(from decoder: Decoder) throws {
            self.valor = try? TaquillaDevolucion(from: decoder)
        }
    }

    /// Lo que no se entiende se aparta antes de que una escritura lo pise.
    private func leidas(_ datos: Data) -> [TaquillaDevolucion] {
        guard let lista = try? JSONDecoder().decode([Seguro].self, from: datos) else {
            archivo.apartar(datos)
            return []
        }
        let buenas: [TaquillaDevolucion] = lista.compactMap { $0.valor }
        if buenas.count < lista.count { archivo.apartar(datos) }
        return buenas
    }

    private func todas() -> [TaquillaDevolucion] {
        guard let datos = archivo.leer() else { return [] }
        return leidas(datos)
    }

    private func escribir(_ lista: [TaquillaDevolucion]) -> Bool {
        guard let datos = try? JSONEncoder().encode(lista) else { return false }
        return archivo.escribir(datos)
    }

    /// Lo que antes se guardaba por cajero pasa al del teléfono; lo viejo se borra solo si quedó escrito.
    private func traerLoDelCajero(_ usuarioId: String, _ organizacionId: String?) {
        let vieja: String = "taquilla.devoluciones." + usuarioId
        guard let datos = defaults.data(forKey: vieja) else { return }
        var actual: [TaquillaDevolucion] = todas()
        for anterior in leidas(datos) where !actual.contains(where: { $0.id == anterior.id }) {
            var d = anterior
            if d.cajeroId == nil { d.cajeroId = usuarioId }
            if d.organizacionId == nil, let org = organizacionId, !org.isEmpty { d.organizacionId = org }
            actual.append(d)
        }
        if escribir(actual) { defaults.removeObject(forKey: vieja) }
    }

    /// De esta organización, o guardada antes de anotarla.
    private func esPropia(_ d: TaquillaDevolucion, _ organizacionId: String?) -> Bool {
        guard let org = organizacionId, !org.isEmpty, let suya = d.organizacionId else { return true }
        return suya == org
    }

    func lista(usuarioId: String, organizacionId: String? = nil) -> [TaquillaDevolucion] {
        traerLoDelCajero(usuarioId, organizacionId)
        return todas().filter { esPropia($0, organizacionId) }
    }

    /// `false` = no quedó en disco.
    @discardableResult
    func guardar(_ lista: [TaquillaDevolucion], usuarioId: String, organizacionId: String? = nil) -> Bool {
        traerLoDelCajero(usuarioId, organizacionId)
        let ajenas: [TaquillaDevolucion] = todas().filter { !esPropia($0, organizacionId) }
        let selladas: [TaquillaDevolucion] = lista.map { (d: TaquillaDevolucion) -> TaquillaDevolucion in
            var salida = d
            if salida.organizacionId == nil, let org = organizacionId, !org.isEmpty { salida.organizacionId = org }
            return salida
        }
        return escribir(ajenas + selladas)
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
        if b < a - 0.004 { return avisoTotalQueBajo(forma: forma, antes: a, ahora: b, tarjeta: tarjeta) }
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

    /// El total bajó: nada se cobra de más. Lo que la terminal cobró de sobra se devuelve ahí mismo (mismos textos que la web).
    private static func avisoTotalQueBajo(
        forma: TaquillaFormaDelAviso, antes a: Double, ahora b: Double, tarjeta: Double
    ) -> TaquillaAvisoTotalCambiado {
        let d: Double = TaquillaDinero.redondear2(a - b)
        let lineas: [String]
        let confirmar: String
        var devolver: Double? = a
        switch forma {
        case .tarjeta:
            lineas = ["La terminal ya cobró \(Formato.moneda(a)). El total bajó a \(Formato.moneda(b)): devuelve \(Formato.moneda(d)) en la terminal."]
            confirmar = "Ya devolví \(Formato.moneda(d))"
        case .mixto:
            let c: Double = TaquillaDinero.redondear2(tarjeta)
            if c > b + 0.004 {
                let sobra: Double = TaquillaDinero.redondear2(c - b)
                lineas = ["La tarjeta ya cobró \(Formato.moneda(c)). El total bajó a \(Formato.moneda(b)): devuelve \(Formato.moneda(sobra)) en la terminal y no cobres efectivo."]
                confirmar = "Ya devolví \(Formato.moneda(sobra))"
            } else {
                let efectivo: Double = TaquillaDinero.redondear2(b - c)
                lineas = ["La tarjeta ya cobró \(Formato.moneda(c)). El total bajó a \(Formato.moneda(b)): en efectivo son \(Formato.moneda(efectivo))."]
                confirmar = "Cobrar \(Formato.moneda(efectivo)) en efectivo"
            }
        case .efectivo:
            lineas = ["Antes \(Formato.moneda(a))", "Ahora \(Formato.moneda(b))", "El total bajó: cobra el nuevo y devuelve lo que sobre."]
            confirmar = "Cobrar \(Formato.moneda(b))"
            devolver = nil
        }
        return TaquillaAvisoTotalCambiado(
            titulo: "El total cambió",
            lineas: lineas,
            confirmar: confirmar,
            cancelar: devolver.map { (m: Double) -> String in "Cancelar y devolver \(Formato.moneda(m))" } ?? "Cancelar",
            devolverAlCancelar: devolver, diferencia: d
        )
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

    static let tituloCobradoSinBoleto = "Cobrado sin boleto: devuelve en la terminal"

    /// La pantalla «Devuelve $X al cliente».
    static func pantallaDevolver(_ d: TaquillaDevolucion) -> TaquillaPantallaDevolver {
        var lineas: [String] = []
        let cifra: String = d.montoPorConfirmar == true ? "lo cobrado" : Formato.moneda(d.monto)
        if d.montoPorConfirmar == true {
            lineas.append("Monto por confirmar: revisa en el voucher de la terminal cuánto se cobró.")
        } else if d.mixtoSinReparto == true {
            lineas.append(
                "Pago mixto de \(Formato.moneda(d.monto)): anula en la terminal solo lo cobrado con tarjeta (mira el voucher) "
                    + "y devuelve el resto en efectivo."
            )
        } else {
            if d.efectivo > 0.004 { lineas.append("Efectivo \(Formato.moneda(d.efectivo))") }
            if d.tarjeta > 0.004 { lineas.append("Tarjeta \(Formato.moneda(d.tarjeta)): anula el cobro en la terminal") }
        }
        let titulo: String
        let introduccion: String
        switch d.origen {
        case .cobradoSinBoleto:
            titulo = tituloCobradoSinBoleto
            introduccion = "La terminal ya cobró y la venta no quedó registrada: no se emitieron boletos."
        case .totalCancelado:
            titulo = "Devuelve \(cifra) al cliente"
            introduccion = "Cancelaste la venta porque el total cambió."
        case .servidor:
            titulo = "Devuelve \(cifra) al cliente"
            introduccion = "La venta no se completó: no se emitieron boletos."
        }
        let deLaVenta: String? = d.folio.map { (f: String) -> String in "Venta " + f }
        let deLaTerminal: String? = d.referencia.map { (r: String) -> String in "Referencia de la terminal: " + r }
        return TaquillaPantallaDevolver(
            titulo: titulo,
            introduccion: introduccion,
            folio: deLaVenta ?? deLaTerminal,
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
            let diferencia: String = Formato.moneda(conflicto.diferencia)
            if ahora < antes - 0.004 {
                return "El total bajó de \(Formato.moneda(antes)) a \(Formato.moneda(ahora)). Devuelve \(diferencia) al cliente y avisa a tu supervisor."
            }
            return "El total cambió de \(Formato.moneda(antes)) a \(Formato.moneda(ahora)). Cobra \(diferencia) más al cliente y avisa a tu supervisor."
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
        "La venta sigue en proceso. No devuelvas el dinero ni cobres otra vez: espera un momento y vuelve a intentarlo; no se cobra doble."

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
