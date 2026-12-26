import Foundation

// Cobro con terminal (tarjeta y mixto) en dos pasos (25-12-2026), gemelo de `TaquillaCobroTerminal.kt`.
//
// 1) «Confirmar total»: aparta, ensaya y asegura el apartado. Todavía no se toca la terminal.
// 2) «Cobra en la terminal»: la venta queda congelada y guardada en el teléfono ANTES de enseñarse, así sobrevive a que la
//    app se cierre, se gire o se apague. «Ya cobré» se guarda ANTES de enviar nada.
//
// Tras «Ya cobré» el aparato hace «anotar» y después el checkout, con la misma `clientSaleId`. La verdad de la venta vive en
// el servidor: él decide si queda por devolver (409 VENTA_*); aquí solo se guarda lo necesario para volver a enviarla.
// Sin red, o si el registro falla, se puede «Anotar para el gerente y seguir»: la caja queda libre y se registra sola.
// Lógica pura y su almacén (`TaquillaCobroTerminalTests.swift`).

enum CobroConTerminal {
    /// Sin red, tarjeta y mixto no se cobran en la app (el efectivo sin señal sigue igual). `false` lo revierte.
    static let tarjetaYMixtoBloqueadosSinRed = true
    static let sinConexion = "Sin conexión: cobra en efectivo o espera la señal"
    static let sinConexionDetalle = "Tarjeta y mixto necesitan señal."

    // Paso 1: «Confirmar total».
    static let confirmar = "Confirmar total"
    static let tituloTerminal = "Cobro con terminal bancaria"
    static let antesDeLaTerminal = "Primero confirma el total. Todavía no pases la tarjeta."
    static let sinConfirmarNoSeUsa = "La terminal no se puede usar sin confirmar el total."
    static let noPasoTitulo = "No pasó: no se cobró nada"
    static let noPasoDetalle = "Los lugares siguen apartados. Intenta otra vez o cambia la forma de pago."
    static let cubreElEfectivo = "El efectivo cubre todo"
    static let noCuadra = "Las partes del pago no suman el total. No se tocó la terminal: toca «Confirmar total» otra vez."
    static let sinLugares = "Todavía no están apartados los lugares de esta venta. No se tocó la terminal."
    static let servidorSinEnsayo =
        "Falta una actualización para cobrar así. No se cobró: avisa al gerente."
    static let noSePudoGuardar = "No se pudo guardar en el teléfono. No pases la tarjeta todavía: vuelve a intentarlo."

    // Paso 2: «Cobra en la terminal».
    static let cobra = "Cobra en la terminal"
    static let totalConfirmado = "Total confirmado. Teclea esta cifra en la terminal."
    static let ventaFija = "La venta queda fija hasta que respondas."
    static let yaCobre = "Ya cobré"
    static let noPaso = "No pasó"
    static let pregunta = "¿Se aprobó el cobro?"
    static let preguntaDetalle = "La venta quedó guardada con la terminal abierta. Revisa la terminal antes de responder."
    static let confirmarNoPaso = "¿Seguro que la terminal no cobró?"
    static let confirmarNoPasoDetalle = "Si cobró y respondes que no, la venta se pierde."
    static let siNoCobro = "Sí, no cobró"
    static let volver = "Volver"
    static let anotarReferencia = "Anotar referencia de la terminal (opcional)"
    static let noSeGuardoCobrado = "No se pudo guardar en el teléfono. Toca «Ya cobré» otra vez."

    // El registro después de «Ya cobré».
    static let registrando = "Registrando la venta…"
    static let sinSenal = "Sin señal: la venta todavía no se registra."
    static let sinRegistrar = "Cobrado en la terminal, sin registrar"
    static let noEntregues = "No entregues boletos todavía."
    static let noPudimos = "No pudimos registrar la venta. No vuelvas a cobrar."
    static let reintentar = "Reintentar el registro"
    static let anotar = "Anotar para el gerente y seguir"

    // «Anotar para el gerente».
    static let anotarTitulo = "Anotar para el gerente"
    static let campoReferencia = "Referencia de la terminal"
    static let campoMotivo = "Si no hay referencia, escribe el motivo"
    static let ejemploMotivo = "Ej. la terminal no imprimió"
    static let sinBoletos = "El cliente no recibe boletos hasta que se registre."
    static let seReintenta = "Al volver la señal se intenta con la misma venta; si no se puede, queda por devolver."
    static let anotarYSeguir = "Anotar y seguir"
    static let faltaDato = "Escribe la referencia de la terminal o un motivo."
    static let deOtroCajero =
        "Esta venta la cobró otro cajero: se registra cuando entre con su cuenta. Anótala para el gerente y sigue."
    static let servidorPidePin = "Pide motivo y PIN de gerente para registrar esta devolución."
    static let devueltaPeroRegistrada = "Se marcó devuelta, pero la venta aparece con boletos: avisa al gerente."
    static let sinCobroNoDevuelvas = "El supervisor la marcó sin cobro: no devuelvas dinero."
    static let montoPorConfirmar = "Monto por confirmar"
    static let sinRevisarEnServidor =
        "No se pudieron revisar las ventas del turno. Reintenta, o cierra con PIN de gerente."
    static let noSePudoQuitar = "No se pudo guardar en el teléfono. Toca «No pasó» otra vez."
    static let sigueEnProceso = "La venta sigue en proceso. No devuelvas el dinero ni cobres otra vez: se vuelve a enviar sola."
    static let noSePudoAnotar = "No se pudo guardar en el teléfono. Vuelve a tocar «Anotar y seguir»."

    // Anotada, esperando señal.
    static let pendiente = "Pendiente de registrar"
    static let pendienteSinBoletos = "El cliente todavía no tiene boletos:"
    static let salenAlRegistrar = "salen cuando la venta quede registrada."
    static let seRegistraSola = "Cuando vuelva la señal se registra sola, con la misma venta."
    static let siNoSePuede = "Si ya no se puede, queda por devolver."
    static let quedaAnotado = "Queda anotado en esta caja. Para cerrar el corte, resuélvelo o usa el PIN de gerente."
    static let siguienteVenta = "Siguiente venta"
    static let reintentarAhora = "Reintentar ahora"
    static let anotadaPorDevolver = "Una venta anotada ya no se pudo registrar: quedó por devolver."

    // Lo que dice el servidor de la venta, y la devolución.
    static let yaDevuelta = "Esa venta ya se devolvió: no se registra ni se devuelve otra vez."
    static let registradaNoDevuelvas = "La venta sí quedó registrada: no devuelvas el dinero."
    static let pidePinParaDevolver = "Sin referencia o en pago mixto: escribe el motivo y pide el PIN de gerente."
    static let noSeGuardoLaDevolucion = "No se pudo guardar la devolución. Avisa a tu gerente antes de cerrar el turno."
    static let quedaPorRegistrar =
        "Sin conexión: quedará en «Devoluciones por registrar» hasta que la registre el gerente."
    static let laRegistraElGerente = "Esta venta la registra el gerente."
    static let cierreConPorRegistrar = "Hay devoluciones por registrar. Para cerrar, el gerente autoriza con su PIN."
    static let codigoPinGerente = "PIN_GERENTE_REQUERIDO"
    /// El turno que cobró ya cerró: con PIN de gerente.
    static let codigoTurnoCerrado = "TURNO_CERRADO"
    static let devolucionesSinPin = "Devoluciones sin PIN"
    static let codigoPinRequerido = "PIN_REQUERIDO"
    static let codigoMotivoRequerido = "MOTIVO_REQUERIDO"
    static let codigoCorteCambio = "CORTE_CAMBIO"
    static let corteCambio = "El corte cambió: se anotó una devolución. Revisa las cifras y vuelve a cerrar."
    static let sinParteDeTarjeta = "No se confirmó cuánto va a la tarjeta. Confirma el total otra vez."
    static let faltaElMotivo = "Escribe el motivo de la devolución."
    static let faltaReferenciaOMotivo = "Escribe la referencia de la devolución o, si no hay, el motivo."
    static let noSePudoRegistrarEsta = "No se pudo registrar una devolución. El gerente la registra desde el Corte."
    static let codigoRepartoRequerido = "REPARTO_REQUERIDO"
    static let codigoRepartoNoCuadra = "REPARTO_NO_CUADRA"
    static let devueltoDelCajon = "− Devuelto del cajón"
    static let escribeElReparto = "Escribe cuánto se cobró en efectivo y cuánto con tarjeta."
    static let revisadaDevuelta = "Una venta por revisar ya estaba devuelta. No entregues dinero."
    static let revisadaRegistrada = "Una venta por revisar sí quedó registrada. No devuelvas dinero."
    static let turnoYaCerrado = "Ese turno ya estaba cerrado."
    static let motivoSinLeer = "No se pudieron leer las ventas del turno"

    static let conReembolso =
        "La venta quedó registrada y ya tiene un reembolso: no devuelvas dinero. Revisa los boletos con el gerente."
    static let sinRevisarAnulada =
        "La venta se anuló y todavía no se pudo revisar. No devuelvas dinero: se vuelve a intentar."
    static let resueltaEnCaja = "Resuelta en caja desde «Por revisar»: no devolver otra vez."
    /// Estados de la orden en los que de verdad no hay venta.
    static let ordenSinVenta: Set<String> = ["CANCELLED", "FAILED", "PENDING_REFUND"]

    // Devolver.
    static let comoSeDevuelve = "¿Cómo se devuelve la parte de tarjeta?"
    static let aLaTarjeta = "A la tarjeta"
    static let enEfectivoDelCajon = "En efectivo del cajón"
    static let noAnules = "No anules el cobro en la terminal. Si ya lo anulaste, no entregues efectivo: elige «A la tarjeta»."
    static let diComoSeDevuelve = "Di cómo se devuelve: a la tarjeta o en efectivo del cajón."
    static let cuantoDevuelves = "Cuánto devuelves"
    static let escribeElMonto = "Escribe cuánto devuelves."
    static let masQueLaVenta = "Es más que el monto de la venta: revísalo antes de mandar."
    static let noSePuedeDesdeAqui = "Esta devolución no se puede hacer desde aquí todavía. Pídela a tu gerente."
    static let demasiadosIntentos = "Demasiados intentos seguidos. Espera un minuto y vuelve a tocar."
    static let panelDevolviendo = "El panel ya está devolviendo esa venta. No la devuelvas otra vez."
    static let seEstaSubiendo = "La venta se está subiendo. Vuelve a intentar en un momento."
    static let yaAnotadaDistinta = "Esa devolución ya se había anotado con otros datos. No entregues más dinero: avisa al gerente."
    static let faltaLaDiferencia = "Todavía falta devolver esta parte."

    static let yaEstabaDevuelta = "Ya estaba devuelta. No entregues dinero."
    static let sinAsentar = "No se registró salida de efectivo: ya estaba devuelta. Si entregaste dinero, avisa a tu gerente."
    static let registrarLaDevolucion = "Registrar devolución"
    static let faltaRegistrarDetalle = "Ya se le devolvió al cliente. Falta registrarlo: lo autoriza el gerente."
    static let escribeMotivoYPin = "Escribe el motivo y pide el PIN de gerente."
    static let sinSenalParaRegistrar = "Sin señal: regístrala cuando vuelva."
    static let noSePuedeAnotar = "Todavía no se puede registrar. Dile a tu gerente que ya la devolviste."
    static let sinRegistrarNoSalen = "Hay ventas que todavía no aparecen en el turno. Se suman solas al registrarse."
    static let efectivoSinBoleto = "Efectivo cobrado sin boleto"
    static let cuantoEnEfectivo = "¿Cuánto se cobró en efectivo?"
    static let cuantoALaTarjeta = "¿Cuánto con tarjeta?"

    static func botonYaDevolvi(_ monto: String) -> String {
        return "Ya devolví \(monto)"
    }

    static func porDevolverAsi(_ efectivo: String, _ tarjeta: String) -> String {
        return "Por devolver: \(efectivo) en efectivo del cajón y \(tarjeta) a la tarjeta. Revisa y toca otra vez."
    }

    static func porRegistrarConImporte(_ cuantas: Int, _ importe: String) -> String {
        return "Devoluciones por registrar: \(cuantas) · \(importe)"
    }

    static func devueltoSinRegistrar(_ importe: String) -> String {
        return "\(importe) · devuelto, falta registrar la devolución"
    }

    static func porRegistrar(_ cuantas: Int) -> String {
        return "Devoluciones por registrar: \(cuantas)"
    }

    static func todaviaFalta(_ monto: String) -> String {
        return "Todavía falta devolver \(monto). Lo resuelve el gerente."
    }

    static func tienenQueSumar(_ total: String) -> String {
        return "Las dos cifras tienen que sumar \(total)."
    }

    /// Una de las dos partes del reparto: puede ser cero.
    static func parteTecleada(_ texto: String) -> Double? {
        return montoTecleado(texto)
    }

    /// Lo que se cobró de cada forma suma el total; sin total conocido basta con las dos cifras.
    static func repartoCuadra(_ efectivo: Double?, _ tarjeta: Double?, total: Double?) -> Bool {
        guard let efectivo, let tarjeta else { return false }
        guard let total else { return true }
        return abs(efectivo + tarjeta - total) < 0.005
    }

    static func salioDelCajon(_ monto: String) -> String {
        return "Salió del cajón: \(monto)."
    }

    /// «1,500.50» → 1500.5; `nil` si no es un monto.
    static func montoTecleado(_ texto: String) -> Double? {
        let limpio: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        // Coma con una o dos cifras al final es el decimal («1500,50»); las demás separan miles.
        var normal: String = limpio.replacingOccurrences(of: ",", with: "")
        if limpio.range(of: ",\\d{1,2}$", options: .regularExpression) != nil, let coma = limpio.lastIndex(of: ",") {
            let entero: String = String(limpio[..<coma])
                .replacingOccurrences(of: ".", with: "").replacingOccurrences(of: ",", with: "")
            normal = entero + "." + String(limpio[limpio.index(after: coma)...])
        }
        guard let n = Double(normal), n > 0, n < 10_000_000 else { return nil }
        return TaquillaDinero.redondear2(n)
    }

    // Cerrar el turno con cobros sin registrar.
    static let motivoDelCierre = "Cobro en terminal sin registrar"
    static let faltaElPinParaCerrar = "Cerrar con cobros sin registrar pide el PIN de gerente."

    /// Cuánto vale un total confirmado antes de abrir la terminal (la misma vigencia que la hoja de cobro).
    static let vigenciaDelTotal: TimeInterval = 120

    static func avisoDeCierre(cuantos: Int) -> String {
        let quedan: String = cuantos == 1
            ? "Queda 1 cobro de terminal sin registrar"
            : "Quedan \(cuantos) cobros de terminal sin registrar"
        return quedan + ". Cerrar pide el PIN de gerente y queda anotado en el corte."
    }

    static func conTarjeta(efectivo: String, total: String) -> String {
        return "Con tarjeta. En efectivo recibiste \(efectivo) de un total de \(total)."
    }

    static func cobradosEnLaTerminal(_ monto: String) -> String {
        return "\(monto) cobrados en la terminal"
    }

    static func referenciaDe(_ referencia: String?, motivo: String?) -> String {
        if let r = referencia, !r.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return "Referencia de terminal \(r)."
        }
        let porque: String = sinPuntoFinal(motivo ?? "")
        return porque.isEmpty ? "Sin referencia." : "Sin referencia: \(porque)."
    }

    static func apartadosHasta(_ hora: String) -> String {
        return "Los lugares siguen apartados hasta las \(hora)."
    }

    static func seRegistro(_ folio: String) -> String {
        return "Se registró la venta anotada (\(folio)). Entrega sus boletos."
    }

    static func sinPuntoFinal(_ texto: String) -> String {
        var t: String = texto
        while t.hasSuffix(".") { t.removeLast() }
        return t
    }

    /// ¿Tarjeta o mixto sin red? Entonces no se cobra con la terminal.
    static func sinRed(metodo: TaquillaMetodoPago, cortesia: Bool, sinConexion: Bool) -> Bool {
        return tarjetaYMixtoBloqueadosSinRed && sinConexion && !cortesia && (metodo == .tarjeta || metodo == .mixto)
    }

    /// Lo que va a la terminal. En mixto solo manda lo que el API confirmó en efectivo (`cashDue`); sin eso no hay cifra
    /// (`nil`), salvo que lo tecleado ya cubra el total: ahí no hay nada que cobrar con tarjeta.
    static func parteDeTarjeta(metodo: TaquillaMetodoPago, total: Double, cashDue: Double?, efectivoTecleado: Double?) -> Double? {
        switch metodo {
        case .tarjeta:
            return total
        case .mixto:
            if let debido = cashDue, debido > 0.004 { return TaquillaDinero.redondear2(max(0, total - debido)) }
            if let tecleado = efectivoTecleado, tecleado >= total - 0.004 { return 0 }
            return nil
        case .efectivo, .cortesia:
            return 0
        }
    }

    /// ¿Se puede enseñar «Cobra en la terminal»? Solo con red, con los lugares de ESTA venta apartados (uno por boleto) y un
    /// ensayo vigente de ESOS lugares y ESA forma. Se pregunta al confirmar.
    static func puedeAbrirTerminal(
        sinConexion: Bool, lugares: [String], boletos: Int, claveEnsayada: String?, claveActual: String?,
        confirmado: Date?, ahora: Date = Date(), tarjeta: Double
    ) -> Bool {
        guard let confirmado, let claveEnsayada, claveEnsayada == claveActual else { return false }
        return !sinConexion && boletos > 0 && lugares.count == boletos
            && ahora.timeIntervalSince(confirmado) < vigenciaDelTotal && tarjeta > 0.004
    }

    // MARK: Lo que contesta el servidor sobre la venta

    static let codigoAnulada = "VENTA_ANULADA"
    static let codigoPorDevolver = "VENTA_POR_DEVOLVER"
    static let codigoDevuelta = "VENTA_DEVUELTA"
    static let codigoTransicion = "TRANSICION_INVALIDA"
    static let codigoDistinta = "DEVOLUCION_DISTINTA"
    static let codigoReembolso = "REEMBOLSO_EN_CURSO"
    static let codigoSubiendo = "SALE_SYNCING"
    static let codigoFaltaDelCajon = "FALTA_DEL_CAJON"
    /// Con estos 409 la venta ya no se va a registrar. Todo lo demás se vuelve a intentar con la misma clave: quien decide que
    /// algo queda por devolver es el servidor.
    private static let codigosFinales: Set<String> = [
        codigoAnulada, codigoPorDevolver, codigoDevuelta, "ORDER_TOTAL_CHANGED", "SETTLEMENT_REFUND_REQUIRED", "ORDER_FAILED",
    ]

    static func codigoDe(_ api: ApiError) -> String {
        if let datos = api.cuerpo, !datos.isEmpty,
           let objeto = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
           let codigo = objeto["code"] as? String, !codigo.isEmpty {
            return codigo
        }
        return api.codigoError ?? ""
    }

    /// El `code` del 409 si con él la venta ya no se registra; `nil` = sigue pendiente.
    static func codigoFinal(_ error: Error) -> String? {
        guard let api = error as? ApiError, api.codigo == 409 else { return nil }
        let codigo: String = codigoDe(api)
        return codigosFinales.contains(codigo) ? codigo : nil
    }

    /// Red, sesión o servidor caído: se vuelve a intentar tal cual.
    static func esPasajero(_ error: Error) -> Bool {
        guard let api = error as? ApiError else { return true }
        return api.codigo == 0 || api.codigo == 401 || api.codigo == 408 || api.codigo == 429 || api.codigo >= 500
    }

    /// Un servidor sin las rutas de venta de caja contesta 404 «Cannot …» y sin `code`.
    static func rutaInexistente(_ error: Error) -> Bool {
        return TaquillaEnsayo.rutaInexistente(error)
    }

    static func formaDe(_ metodo: TaquillaMetodoPago) -> String {
        return metodo == .mixto ? "MIXED" : "CARD"
    }

    /// `POST taquilla/ventas/:clientSaleId/anotar`. El monto va en pesos; sin `moneda` manda la del evento.
    static func cuerpoAnotar(_ c: CobroEnTerminal) -> [String: Any] {
        var cuerpo: [String: Any] = [
            "terminalId": c.terminalId, "sessionId": c.sessionId, "monto": c.total, "forma": formaDe(c.metodo),
            // Lo que entró al cajón: la parte en efectivo de una mixta; con tarjeta, 0.
            "efectivo": c.efectivo,
        ]
        if let r = c.referencia, !r.isEmpty {
            cuerpo["referencia"] = r
        } else if let m = c.motivo, !m.isEmpty {
            cuerpo["sinReferenciaMotivo"] = m
        }
        if !c.apartados.isEmpty { cuerpo["holdIds"] = c.apartados }
        return cuerpo
    }

    /// Efectivo, mixto o sin referencia de la devolución piden PIN de gerente y motivo.
    static func pidePinAlDevolver(_ d: TaquillaDevolucion, referencia: String) -> Bool {
        return d.efectivo > 0.004 || d.mixtoSinReparto == true
            || referencia.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// `anotar` de una mixta que el API no conoce: hace falta para devolverla por partes.
    static func cuerpoAnotarDevolucion(_ d: TaquillaDevolucion, terminalId: String, pin: String = "") -> [String: Any]? {
        let efectivo: Double = d.cobroEfectivo ?? d.efectivo
        let tarjeta: Double = d.cobroTarjeta ?? d.tarjeta
        guard let sesion = d.sessionId, efectivo > 0.004, tarjeta > 0.004,
              !(d.mixtoSinReparto == true && d.cobroEfectivo == nil)
        else { return nil }
        let caja: String = (d.terminalId?.isEmpty == false) ? (d.terminalId ?? "") : terminalId
        var cuerpo: [String: Any] = [
            "terminalId": caja, "sessionId": sesion, "monto": TaquillaDinero.redondear2(efectivo + tarjeta),
            "forma": "MIXED", "efectivo": efectivo,
        ]
        if let r = d.referencia, !r.isEmpty { cuerpo["referencia"] = r }
        // Con el turno ya cerrado el API solo la anota con PIN de gerente.
        if !pin.isEmpty { cuerpo["managerPin"] = pin }
        return cuerpo
    }

    static func formaDeDevolucion(_ d: TaquillaDevolucion) -> String {
        if d.mixtoSinReparto == true || d.repartidaAMano { return "MIXED" }
        if d.montoPorConfirmar == true { return d.origen == .servidor ? "CASH" : "CARD" }
        if d.tarjeta <= 0.004 { return "CASH" }
        return d.efectivo > 0.004 ? "MIXED" : "CARD"
    }

    /// `POST taquilla/ventas/:clientSaleId/devolver`. Con monto, forma y turno también anota una venta que el servidor no vio.
    /// `sinConexion`: se sube lo que se anotó sin conexión, sin PIN; el API lo deja por registrar si no es de tarjeta propia.
    static func cuerposDevolver(
        _ d: TaquillaDevolucion, terminalId: String, referencia: String, motivo: String, pin: String,
        sinConexion: Bool = false
    ) -> [[String: Any]] {
        // Cómo se COBRÓ una mixta: lo escrito por el gerente o lo que este teléfono guardó. Si el API ya lo sabe, lo ignora.
        var cobro: (efectivo: Double, tarjeta: Double)? = nil
        if let e = d.cobroEfectivo, let t = d.cobroTarjeta {
            cobro = (e, t)
        } else if d.mixtoSinReparto != true && d.efectivo > 0.004 && d.tarjeta > 0.004 {
            cobro = (d.efectivo, d.tarjeta)
        }
        func cuerpo(_ llave: String?, monto: Double?, delCajon: Bool?, ref: String) -> [String: Any] {
            // `terminalId` es la caja que devuelve, no la que cobró.
            var c: [String: Any] = [
                "terminalId": terminalId.isEmpty ? (d.terminalId ?? "") : terminalId, "forma": formaDeDevolucion(d),
            ]
            if let llave { c["devolucionId"] = llave }
            c["moneda"] = d.moneda
            if let cobrado = cobro {
                c["cobroEfectivo"] = cobrado.efectivo
                c["cobroTarjeta"] = cobrado.tarjeta
            }
            // Sin saber cuánto se cobró no se inventa un monto: se manda lo que tecleó el cajero.
            if let monto { c["monto"] = monto }
            if let delCajon { c["delCajon"] = delCajon }
            if let sesion = d.sessionId { c["sessionId"] = sesion }
            if !ref.isEmpty { c["referencia"] = ref }
            if !motivo.isEmpty { c["motivo"] = motivo }
            if !pin.isEmpty { c["managerPin"] = pin }
            if sinConexion && pin.isEmpty { c["anotadaSinRed"] = true }
            // Solo lo anotado sin conexión lo trae: el turno en que de verdad salió el dinero, también al registrarlo con PIN.
            if let turno = d.devueltaEnTurno { c["devueltaEnTurno"] = turno }
            return c
        }
        // Reparto escrito por el gerente: dos devoluciones, tal como se cobró. Lo que de verdad falta lo dice el API.
        if let e = d.cobroEfectivo, let t = d.cobroTarjeta {
            return [
                cuerpo(d.devolucionIdEfectivo, monto: e, delCajon: true, ref: ""),
                cuerpo(d.devolucionId, monto: t, delCajon: d.delCajon ?? false, ref: referencia),
            ]
        }
        // Una mixta con las dos partes conocidas son dos devoluciones: el efectivo sale del cajón; la tarjeta, como diga el cajero.
        if d.mixtoSinReparto != true && d.montoPorConfirmar != true && d.efectivo > 0.004 && d.tarjeta > 0.004 {
            return [
                cuerpo(d.devolucionIdEfectivo, monto: d.efectivo, delCajon: true, ref: ""),
                cuerpo(d.devolucionId, monto: d.tarjeta, delCajon: d.delCajon ?? false, ref: referencia),
            ]
        }
        // De una mixta a la que solo le queda el efectivo: sale del cajón.
        let soloEfectivo: Bool =
            d.mixtoSinReparto != true && d.montoPorConfirmar != true && d.efectivo > 0.004 && d.tarjeta <= 0.004
        let monto: Double? = d.montoPorConfirmar == true ? d.montoTecleado : d.monto
        let cajon: Bool? = d.delCajon ?? (soloEfectivo ? true : nil)
        return [cuerpo(d.devolucionId, monto: monto, delCajon: cajon, ref: referencia)]
    }

    /// Lo que el corte debe conocer antes de cerrar (`pendientes` de `POST taquilla/session/end`): los cobros sin registrar y
    /// los cobrados sin boleto que todavía no se reportan.
    static func ventasParaElCorte(
        cobros: [CobroEnTerminal], casos: [TaquillaDevolucion], cajeroId: String, delServidor: [VentaDeCaja] = []
    ) -> [[String: Any]] {
        var salida: [[String: Any]] = cobros.map { (c: CobroEnTerminal) -> [String: Any] in
            return [
                "clientSaleId": c.clientSaleId,
                "total": c.total,
                "forma": c.metodo == .mixto ? "MIXED" : "CARD",
                "creada": c.creada,
                "cliente": c.comprador.nombre,
                "detalle": c.resumen.lugares,
                "razon": "Sin registrar. " + referenciaDe(c.referencia, motivo: c.motivo),
                "vendedorId": c.cajeroId.isEmpty ? cajeroId : c.cajeroId,
            ]
        }
        for d in casosPorReportar(casos) {
            var razon: [String] = []
            if d.devuelto == nil {
                razon.append("Cobrado sin boleto, por devolver.")
            } else {
                razon.append("Ya devuelto: falta registrarlo. No devuelvas otra vez.")
                if let r = d.referenciaDevolucion { razon.append("Ref. de devolución \(r).") }
            }
            if let r = d.referencia { razon.append("Referencia de terminal \(r).") }
            if let m = d.motivo { razon.append(m) }
            var fila: [String: Any] = [
                "clientSaleId": d.clientSaleId ?? d.id,
                "forma": formaDeDevolucion(d),
                "creada": d.creada,
                "detalle": d.lugares ?? "",
                "razon": razon.joined(separator: " "),
                "vendedorId": d.cajeroId ?? cajeroId,
            ]
            if d.montoPorConfirmar != true { fila["total"] = d.monto }
            salida.append(fila)
        }
        // Las que el servidor tiene sin registrar y este teléfono no.
        for v in delServidor {
            var fila: [String: Any] = [
                "clientSaleId": v.clientSaleId,
                "forma": v.forma,
                "creada": v.creada,
                "razon": "Sin registrar.",
                "vendedorId": v.cajeroId ?? cajeroId,
            ]
            if let total = v.monto { fila["total"] = total }
            salida.append(fila)
        }
        return salida
    }

    /// Lo que ningún corte ha recibido: dinero sin boletos que sigue sin devolver, o devuelto sin que el servidor lo sepa (para
    /// que nadie lo devuelva dos veces).
    static func casosPorReportar(_ casos: [TaquillaDevolucion]) -> [TaquillaDevolucion] {
        return casos.filter { (d: TaquillaDevolucion) -> Bool in
            return (d.devuelto == nil || d.porAvisar == true) && d.reportada != true
                && !(d.clientSaleId ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
    }
}

// MARK: El cobro guardado

enum PasoDeCobro: String, Codable {
    /// Se enseñó «Cobra en la terminal» y todavía no se sabe si cobró.
    case enTerminal = "EN_TERMINAL"
    /// La cajera dijo «Ya cobré»: falta registrar la venta.
    case cobrada = "COBRADA"
    /// Anotada para el gerente: la caja quedó libre y se registra sola cuando vuelva la señal.
    case anotada = "ANOTADA"
}

extension TaquillaMetodoPago: Codable {}

/// Lo que se enseña de la venta congelada (también después de cerrar la app).
struct ResumenDeCobro: Codable, Equatable {
    /// «sáb 27 feb · 9:00 p. m. · Noche de Boleros».
    var funcion: String
    /// «Platea baja · Fila F · 11 y 12».
    var lugares: String
    var zona: String
    var asientos: [String]
    var boletos: Int
    var subtotal: Double
    var cargos: Double
    var impuestos: Double
    var descuento: Double
    /// Hasta cuándo siguen apartados (ISO), si el servidor lo dijo.
    var venceIso: String? = nil
}

/// La venta con la terminal de por medio, tal como se va a registrar.
struct CobroEnTerminal: Codable, Equatable, Identifiable {
    let clientSaleId: String
    let organizacionId: String
    let terminalId: String
    let sessionId: String
    /// Cuerpo de `POST taquilla/checkout` exactamente como se registrará (JSON).
    let cuerpo: String
    /// Tarjeta o mixto.
    let metodo: TaquillaMetodoPago
    let total: Double
    let tarjeta: Double
    let efectivo: Double
    let moneda: String
    let resumen: ResumenDeCobro
    let creada: String
    var paso: PasoDeCobro = .enTerminal
    var referencia: String? = nil
    var motivo: String? = nil
    /// Quién cobró.
    var cajeroId: String = ""
    /// El servidor ya sabe de esta venta (contestó a «anotar»).
    var enServidor: Bool = false
    /// Ya viajó en un corte: no vuelve a pedir el PIN al cerrar.
    var reportada: Bool? = nil

    var id: String { return clientSaleId }

    private var cuerpoComoObjeto: [String: Any] {
        guard let datos = cuerpo.data(using: .utf8),
              let objeto = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else { return [:] }
        return objeto
    }

    /// `checkoutData` de la venta.
    var venta: [String: Any] { return cuerpoComoObjeto["checkoutData"] as? [String: Any] ?? [:] }

    /// Los apartados con los que salió: si no pasó, se devuelven.
    var apartados: [String] { return venta["holdIds"] as? [String] ?? [] }

    var eventoId: String { return venta["eventId"] as? String ?? "" }
    var ofertaId: String { return venta["offerId"] as? String ?? "" }

    var comprador: TaquillaComprador {
        let datos: [String: Any] = venta
        var c = TaquillaComprador()
        c.nombre = datos["buyerName"] as? String ?? ""
        c.correo = datos["buyerEmail"] as? String ?? ""
        c.celular = datos["buyerPhone"] as? String ?? ""
        return c
    }

    /// El cuerpo con el que se registra: siempre la misma clave de venta, la misma terminal, el mismo turno y los mismos lugares.
    func cuerpoParaRegistrar() -> [String: Any] { return cuerpoComoObjeto }
}

// MARK: La venta de caja que dice el servidor

/// Una fila de `GET taquilla/ventas?sessionId=`.
struct VentaDeCaja: Decodable, Equatable, Identifiable {
    enum Estado: String {
        case registrada = "REGISTRADA"
        case sinRegistrar = "SIN_REGISTRAR"
        case porDevolver = "POR_DEVOLVER"
        case devuelta = "DEVUELTA"
        case anulada = "ANULADA"
    }

    let clientSaleId: String
    let estado: Estado
    /// `nil` = «monto por confirmar»: nadie sabe cuánto se cobró.
    var monto: Double? = nil
    var moneda: String = "MXN"
    var forma: String = "CARD"
    var referencia: String? = nil
    var motivo: String? = nil
    var devolucionReferencia: String? = nil
    var terminalId: String? = nil
    var sessionId: String? = nil
    var cashierId: String? = nil
    var creada: String = ""
    /// Anulada porque no hubo cobro: no hay nada que devolver.
    var sinCobro: Bool = false
    /// Lo que falta por devolver según el servidor.
    var porDevolver: Double? = nil
    /// `porDevolver: null` dicho por el servidor: nadie sabe cuánto falta.
    var porConfirmar: Bool = false
    /// `repartoConocido` del API; `nil` si no viene.
    var repartoConocido: Bool? = nil
    var porDevolverEfectivo: Double? = nil
    var porDevolverTarjeta: Double? = nil
    /// Pesos ya devueltos que un gerente todavía no registra: no se vuelven a pedir.
    var porRegistrar: Double = 0

    var id: String { return clientSaleId }
    var cajeroId: String? { return cashierId }

    private enum Llaves: String, CodingKey {
        case clientSaleId, estado, monto, moneda, forma, referencia, motivo, devolucionReferencia, terminalId, sessionId,
             cashierId, creada, sinCobro, porDevolver, repartoConocido, reparto, porRegistrar
    }

    private enum LlavesDeReparto: String, CodingKey {
        case porDevolverEfectivo, porDevolverTarjeta
    }

    init(clientSaleId: String, estado: Estado, monto: Double? = nil) {
        self.clientSaleId = clientSaleId
        self.estado = estado
        self.monto = monto
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        guard let id = c.texto(.clientSaleId), let estado = Estado(rawValue: c.texto(.estado) ?? "") else {
            throw taquillaFalta(decoder, "clientSaleId/estado")
        }
        self.clientSaleId = id
        self.estado = estado
        self.monto = c.numero(.monto)
        self.moneda = c.texto(.moneda) ?? "MXN"
        self.forma = c.texto(.forma) ?? "CARD"
        self.referencia = c.texto(.referencia)
        self.motivo = c.texto(.motivo)
        self.devolucionReferencia = c.texto(.devolucionReferencia)
        self.terminalId = c.texto(.terminalId)
        self.sessionId = c.texto(.sessionId)
        self.cashierId = c.texto(.cashierId)
        self.creada = c.texto(.creada) ?? ""
        self.sinCobro = c.booleano(.sinCobro) ?? false
        self.porDevolver = c.numero(.porDevolver)
        self.porConfirmar = c.contains(.porDevolver) && (try? c.decodeNil(forKey: .porDevolver)) == true
        self.repartoConocido = c.booleano(.repartoConocido)
        if let r = try? c.nestedContainer(keyedBy: LlavesDeReparto.self, forKey: .reparto) {
            self.porDevolverEfectivo = r.numero(.porDevolverEfectivo)
            self.porDevolverTarjeta = r.numero(.porDevolverTarjeta)
        }
        self.porRegistrar = c.numero(.porRegistrar) ?? 0
    }
}

/// Lo que contesta `devolver`: cuánto salió del cajón y cuánto falta todavía.
struct RespuestaDevolucion: Equatable {
    var montoDelCajon: Double? = nil
    var porDevolver: Double? = nil
    /// El reparto de lo que falta, cuando el API lo sabe.
    var porDevolverEfectivo: Double? = nil
    var porDevolverTarjeta: Double? = nil
    /// Pesos ya devueltos que un gerente todavía no registra.
    var porRegistrar: Double? = nil

    static func leer(_ datos: Data) -> RespuestaDevolucion {
        let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any]
        let reparto = o?["reparto"] as? [String: Any]
        return RespuestaDevolucion(
            montoDelCajon: (o?["montoDelCajon"] as? NSNumber)?.doubleValue,
            porDevolver: (o?["porDevolver"] as? NSNumber)?.doubleValue,
            porDevolverEfectivo: (reparto?["porDevolverEfectivo"] as? NSNumber)?.doubleValue,
            porDevolverTarjeta: (reparto?["porDevolverTarjeta"] as? NSNumber)?.doubleValue,
            porRegistrar: (o?["porRegistrar"] as? NSNumber)?.doubleValue
        )
    }
}

/// `{ ventas: [...] }`; una fila que no se entienda se salta.
struct VentasDeCaja: Decodable {
    let ventas: [VentaDeCaja]

    private struct Segura: Decodable {
        let valor: VentaDeCaja?
        init(from decoder: Decoder) throws {
            self.valor = try? VentaDeCaja(from: decoder)
        }
    }

    private enum Llaves: String, CodingKey { case ventas }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        self.ventas = try c.decode([Segura].self, forKey: .ventas).compactMap { $0.valor }
    }
}

// MARK: Dónde se guardan

/// Los cobros de este teléfono (el dinero está en esta caja). En memoria o en `UserDefaults` en las pruebas.
protocol AlmacenDeCobros: AnyObject {
    func leer() -> Data?
    /// `false` si no quedó escrito.
    func escribir(_ datos: Data) -> Bool
    /// Deja una copia aparte de lo que no se pudo leer, antes de escribir encima.
    func apartar(_ datos: Data)
}

/// Un archivo en Application Support, escrito de una sola vez y forzado a disco: si la app muere (o se apaga el teléfono)
/// justo después, la venta sigue ahí.
final class AlmacenDeCobrosEnArchivo: AlmacenDeCobros {
    private let url: URL

    init(nombre: String = "boletera_taquilla_terminal.json") {
        let fm = FileManager.default
        let carpeta: URL = (fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first ?? fm.temporaryDirectory)
        try? fm.createDirectory(at: carpeta, withIntermediateDirectories: true)
        self.url = carpeta.appendingPathComponent(nombre)
    }

    func leer() -> Data? { return try? Data(contentsOf: url) }

    func apartar(_ datos: Data) {
        let copia: URL = url.appendingPathExtension("danado-\(Int(Date().timeIntervalSince1970))")
        try? datos.write(to: copia, options: [.atomic])
    }

    func escribir(_ datos: Data) -> Bool {
        // Si el archivo está pero no se puede leer, no se pisa: ahí puede haber un cobro.
        if FileManager.default.fileExists(atPath: url.path) && (try? Data(contentsOf: url)) == nil { return false }
        do {
            try datos.write(to: url, options: [.atomic])
            let archivo = try FileHandle(forWritingTo: url)
            defer { try? archivo.close() }
            try archivo.synchronize()
            return true
        } catch {
            return false
        }
    }
}

final class AlmacenDeCobrosEnDefaults: AlmacenDeCobros {
    private let defaults: UserDefaults
    private let clave: String

    init(_ defaults: UserDefaults, clave: String = "taquilla.cobros.terminal") {
        self.defaults = defaults
        self.clave = clave
    }

    func leer() -> Data? { return defaults.data(forKey: clave) }

    func apartar(_ datos: Data) { defaults.set(datos, forKey: clave + ".danado") }

    func escribir(_ datos: Data) -> Bool {
        defaults.set(datos, forKey: clave)
        return true
    }
}

struct CobrosEnTerminal {
    let almacen: AlmacenDeCobros
    let organizacionId: String

    /// Un elemento dañado se salta: un dato malo nunca rompe la caja.
    private struct Seguro: Decodable {
        let valor: CobroEnTerminal?
        init(from decoder: Decoder) throws {
            self.valor = try? CobroEnTerminal(from: decoder)
        }
    }

    private func todos() -> [CobroEnTerminal] {
        guard let datos = almacen.leer(), let lista = try? JSONDecoder().decode([Seguro].self, from: datos) else { return [] }
        let cobros: [CobroEnTerminal] = lista.compactMap { $0.valor }
        return cobros.sorted { (a: CobroEnTerminal, b: CobroEnTerminal) -> Bool in a.creada < b.creada }
    }

    private func propios() -> [CobroEnTerminal] {
        return todos().filter { $0.organizacionId == organizacionId }
    }

    /// El cobro que ocupa la caja: hasta contestarlo no se arma ni se cobra otra venta.
    func abierto() -> CobroEnTerminal? {
        return propios().first { $0.paso != .anotada }
    }

    func anotados() -> [CobroEnTerminal] {
        return propios().filter { $0.paso == .anotada }
    }

    /// Agrega o reemplaza el de la misma clave. `false` = no quedó en disco.
    @discardableResult
    func guardar(_ cobro: CobroEnTerminal) -> Bool {
        var lista: [CobroEnTerminal] = todos().filter { $0.clientSaleId != cobro.clientSaleId }
        lista.append(cobro)
        return escribir(lista)
    }

    @discardableResult
    func quitar(_ clientSaleId: String) -> Bool {
        return escribir(todos().filter { $0.clientSaleId != clientSaleId })
    }

    private func escribir(_ lista: [CobroEnTerminal]) -> Bool {
        // Lo que no se pudo leer puede ser un cobro: no se pisa sin dejar copia.
        if let viejos: Data = almacen.leer() {
            let leidos: [Seguro]? = try? JSONDecoder().decode([Seguro].self, from: viejos)
            if leidos?.contains(where: { $0.valor == nil }) ?? true { almacen.apartar(viejos) }
        }
        guard let datos = try? JSONEncoder().encode(lista) else { return false }
        return almacen.escribir(datos)
    }
}
