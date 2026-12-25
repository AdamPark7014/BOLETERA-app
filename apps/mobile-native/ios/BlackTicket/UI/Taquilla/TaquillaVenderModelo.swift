import SwiftUI
import Observation

/// Cortesía ya autorizada por el gerente: el motivo y su PIN. El PIN vive solo en memoria y viaja con el cobro;
/// nunca se guarda en el teléfono.
struct TaquillaCortesia: Equatable {
    let motivo: String
    let pin: String
}

/// Qué se está autorizando con el PIN del gerente.
enum TaquillaAutorizacion: String, Identifiable {
    case cortesia
    case codigo

    var id: String { return rawValue }
}

/// Todo lo de la pantalla Vender: funciones, venta armada, total del servidor y cobro.
///
/// El total NO se calcula aquí: sale de `POST pricing/calculate-cart` (cargos, IVA y descuentos). Sin
/// total no se cobra. Cada intento de cobro lleva un `clientSaleId` que no cambia mientras la venta
/// sea la misma (ver `TaquillaIntento`): un doble toque o un reintento por mala señal no cobra dos veces.
///
/// La forma de pago (efectivo, tarjeta o mixto) se elige en la barra de cobro. La cortesía y el código de
/// descuento piden el PIN del gerente ANTES de aplicarse (`taquilla/manager-pin/verify`).
@MainActor
@Observable
final class TaquillaVenderModelo {

    // Datos
    private(set) var funciones: EstadoCarga<[TaquillaFuncion]> = .inicial
    /// Aviso cuando falló un refresco pero ya había funciones en pantalla.
    private(set) var avisoRefresco: String?

    // Venta armada
    private(set) var funcionId: String?
    private(set) var ofertaId: String?
    private(set) var cantidad = 1
    /// T7: los asientos exactos que se eligieron en el plano. Vacío: se vende por zona y cantidad. Con asientos, la cantidad es
    /// la de asientos y no se cambia con el contador.
    private(set) var asientos: [AsientoElegido] = []
    private(set) var tipos: [String: Int] = [:]
    /// Efectivo, tarjeta o mixto. La cortesía no se elige aquí: se autoriza aparte (`cortesia`).
    private(set) var metodo: TaquillaMetodoPago = .efectivo
    var comprador = TaquillaComprador()
    /// Mixto: lo que se paga en efectivo, tal como se teclea. El resto va con tarjeta.
    var efectivoMixtoTexto = ""
    /// Referencia de la terminal bancaria (últimos 4 o autorización). Solo se guarda en este teléfono.
    var referenciaTarjeta = ""
    private(set) var cortesia: TaquillaCortesia?
    /// Código de descuento ya autorizado y comprobado por el servidor.
    private(set) var codigoPromo = ""

    // Autorizar con PIN
    private(set) var verificandoPin = false
    private(set) var errorAutorizar: String?

    // Total del servidor
    private(set) var cotizacion: TaquillaCotizacion?
    private(set) var cotizando = false
    private(set) var errorCotizacion: String?
    /// T5: el total que se ve lo calculó este teléfono (sin señal: precio de lista o el último «por boleto» de la zona), no el
    /// servidor. Solo para efectivo sin descuentos: el servidor fija el total final cuando llega la venta.
    private(set) var cotizacionEstimada = false
    /// T5: las funciones que se ven son las guardadas la última vez que hubo señal.
    private(set) var funcionesDeCopia = false
    /// T5: la venta que acaba de cobrarse quedó guardada en este teléfono y todavía no llega al servidor.
    private(set) var guardadaSinSenal = false
    /// Por zona: la última cotización de ESA zona sumó cargos o IVA por encima del precio de lista (en taquilla,
    /// normalmente no). Solo entonces su tarjeta dice «+ cargos e IVA» (TQ5-01: no prometer un cargo que no se cobra); de una
    /// zona que no se ha cotizado no se sabe y no se dice nada.
    private(set) var cargosPorOferta: [String: Bool] = [:]

    // Total confirmado para la terminal del banco (TQ5-01)
    private(set) var verificandoTotal = false
    private(set) var errorVerificacion: String?
    @ObservationIgnored private var claveVerificada: String?
    @ObservationIgnored private var momentoVerificado: Date?
    /// Cuánto vale una confirmación del servidor. La hoja abierta la renueva sola (`mantenerTotalVerificado`) y el precio de
    /// una zona puede cambiar con la ocupación: pasado este tiempo la cifra deja de ser «confirmada».
    static let vigenciaDelTotal: TimeInterval = 120
    /// Cada cuánto se vuelve a confirmar con la hoja abierta (menos que la vigencia).
    static let cadaCuantoSeConfirma: TimeInterval = 45

    // Cobro
    private(set) var cobrando = false
    private(set) var avisoCobro: String?
    private(set) var pinFallo: TaquillaFalloPin = .ninguno
    private(set) var cobrado: TaquillaCobro?
    private(set) var cambioEntregado: Double?
    private(set) var totalCobrado: Double = 0
    private(set) var avisoTotal: String?
    private(set) var intento = TaquillaIntento()
    /// Lo que se cobró, para la pantalla de éxito (la venta ya se reinició cuando se cierra).
    private(set) var metodoCobrado: TaquillaMetodoPago = .efectivo
    private(set) var efectivoMixtoCobrado: Double?
    private(set) var referenciaCobrada: String?

    // Asientos apartados (TQ6-02) y cobro sin venta (TQ6-01)
    /// En qué va el apartado de la venta que se está cobrando.
    private(set) var apartadoEstado: TaquillaEstadoApartado = .ninguno
    /// El cobro de tarjeta (o la parte de tarjeta de un mixto) que ya pasó en la terminal y el servidor no registró.
    private(set) var incidente: TaquillaIncidenteCobro?
    /// El servidor no reconoce un turno activo de este cajero en esta caja: la hoja de cobro ofrece «Abrir turno».
    private(set) var pideAbrirTurno = false
    /// 409 `ORDER_TOTAL_CHANGED`: el total real superó el que el cajero tenía en pantalla. NADA se cobró en el servidor; la hoja
    /// «El total cambió» espera su respuesta (`aceptarTotalCambiado` / `cancelarTotalCambiado`).
    private(set) var totalCambiado: TaquillaTotalCambiado?
    /// Quedó una devolución por hacer (409 `SETTLEMENT_REFUND_REQUIRED`, o venta cancelada con la terminal ya cobrada): la hoja de
    /// cobro se cierra y la pantalla «Devuelve $X al cliente» (`TaquillaCaja.devolucionActual`) toma su lugar.
    private(set) var devolverAlCerrar = false
    /// Los cobros de terminal de intentos que el servidor dijo «no se completó» (`ORDER_FAILED`): si la venta se registra con la
    /// clave nueva, esos avisos del Corte se resuelven solos.
    @ObservationIgnored private var incidentesDeIntentosFallidos: [String] = []
    /// Peticiones de apartado en la fila (esperando o en el aire): mientras haya, no se cobra.
    @ObservationIgnored private var apartadosEnFila = 0
    @ObservationIgnored private let filaDeApartado = FilaDeApartado()
    @ObservationIgnored private var cobroAbierto = false
    @ObservationIgnored private var claveApartada: String?
    /// La venta cambió con lugares apartados y todavía no están apartados los suyos: no se cobra.
    @ObservationIgnored private var ventaCambio = false
    /// El servidor no pudo devolver unos lugares: se dice y se queda en pantalla hasta que la persona lo toca o vende otra.
    private(set) var avisoSinSoltar: String?
    /// Lo que se intentó soltar y el servidor no confirmó: se vuelve a soltar antes de pedir lugares. Nunca se reutiliza.
    @ObservationIgnored private var porSoltar: [TaquillaApartado] = []
    /// Falso cuando el servidor ya no va a alargar el apartado (tope o API anterior).
    @ObservationIgnored private var renovable = true
    /// Último toque o campo cambiado en el cobro: sin uso no se renueva el apartado.
    @ObservationIgnored private var ultimaActividad: Date?

    /// T7: el plano de asientos de esta venta (el estado que dibuja el mapa del comprador).
    let plano = TaquillaAsientosModelo()

    @ObservationIgnored private var caja: TaquillaCaja?
    @ObservationIgnored private var tareaCotizar: Task<Void, Never>?
    @ObservationIgnored private var serieCotizacion = 0
    @ObservationIgnored private var claveCotizada: String?
    @ObservationIgnored private var usuarioCargado: String?
    /// T5: lo que costó un boleto la última vez que el servidor cotizó cada zona (cargos e IVA incluidos).
    @ObservationIgnored private var porBoletoConocido: [String: Double] = [:]

    // MARK: Lo que se ve

    /// La caja de esta venta (para dar los boletos y anular desde la pantalla de éxito).
    var cajaDeLaVenta: TaquillaCaja? { return caja }

    var funcion: TaquillaFuncion? {
        guard let id = funcionId, let lista = funciones.valor else { return nil }
        return lista.first(where: { $0.id == id })
    }

    var oferta: TaquillaOferta? {
        guard let id = ofertaId, let f = funcion else { return nil }
        return f.ofertas.first(where: { $0.id == id })
    }

    /// Tipos de comprador que aplican a la zona elegida.
    var tiposDisponibles: [TaquillaTipoComprador] {
        guard let f = funcion, let o = oferta else { return [] }
        return f.tipos.filter { $0.aplicaA(o.id) }
    }

    /// Cuántos boletos se pueden vender en esta compra: lo que quede libre, hasta 99.
    var maxCantidad: Int {
        guard let o = oferta else { return 0 }
        return TaquillaCantidad.maximo(libres: o.libres, agotada: o.agotada)
    }

    /// La forma de pago que viaja al servidor: cortesía si ya se autorizó una.
    var metodoEfectivo: TaquillaMetodoPago {
        return cortesia != nil ? .cortesia : metodo
    }

    var esCortesia: Bool { return cortesia != nil }

    /// Pago mixto: lo que va en efectivo, entre 0 y el total. `nil` si la venta no es mixta.
    var efectivoMixto: Double? {
        guard metodoEfectivo == .mixto else { return nil }
        guard let total = cotizacion?.total else { return nil }
        return TaquillaDinero.efectivoDeMixto(total: total, tecleado: efectivoMixtoTexto)
    }

    var venta: TaquillaVenta? {
        guard let f = funcion, let o = oferta, cantidad >= 1 else { return nil }
        var armada = TaquillaVenta(eventId: f.id, offerId: o.id, cantidad: cantidad, metodo: metodoEfectivo, tipos: tipos)
        armada.efectivoMixto = efectivoMixto
        armada.codigoPromo = cortesia == nil ? codigoPromo : ""
        armada.asientos = TaquillaAsientos.ids(asientos)
        return armada
    }

    /// La venta como se cotiza: sin forma de pago, con el código aplicado.
    private var ventaParaCotizar: TaquillaVenta? {
        guard let f = funcion, let o = oferta, cantidad >= 1 else { return nil }
        var armada = TaquillaVenta(eventId: f.id, offerId: o.id, cantidad: cantidad, metodo: metodo, tipos: tipos)
        armada.codigoPromo = codigoPromo
        return armada
    }

    /// Aviso de la elección de tipos (de más, sin boleto general…); `nil` si vale.
    var avisoTipos: String? {
        return TaquillaTipos.validar(cantidad: cantidad, tipos: tiposDisponibles, seleccion: tipos)
    }

    /// Total que cobra el servidor. En cortesía no se cobra nada.
    var totalACobrar: Double? {
        if cortesia != nil { return 0 }
        return cotizacion?.total
    }

    var hayCobroSinConfirmar: Bool { return intento.incierto }

    var puedeCobrar: Bool {
        guard let c = caja, c.abierta, c.terminal != nil else { return false }
        guard venta != nil, avisoTipos == nil else { return false }
        return cotizacion != nil && !cotizando && !cobrando && cobrado == nil
    }

    /// Qué falta para cobrar una venta mixta (reparto sin escribir o todo en efectivo); `nil` si ya vale.
    var faltaParaCobrar: String? {
        guard metodoEfectivo == .mixto, let total = cotizacion?.total else { return nil }
        return TaquillaMixto.falta(total: total, efectivoTexto: efectivoMixtoTexto)
    }

    /// «2 boletos · General».
    var resumenVenta: String {
        guard let o = oferta else { return "" }
        if !asientos.isEmpty { return "\(TaquillaAsientos.titulo(cantidad: asientos.count)) · \(o.nombre)" }
        let palabra = cantidad == 1 ? "boleto" : "boletos"
        return "\(cantidad) \(palabra) · \(o.nombre)"
    }

    // MARK: Configuración

    func configurar(caja: TaquillaCaja) {
        self.caja = caja
        if usuarioCargado != caja.usuarioId {
            usuarioCargado = caja.usuarioId
            funciones = .inicial
            funcionId = nil
            ofertaId = nil
            cantidad = 1
            asientos = []
            plano.olvidar()
            tipos = [:]
            limpiarAutorizaciones()
            cotizacion = nil
            cotizacionEstimada = false
            funcionesDeCopia = false
            guardadaSinSenal = false
            claveCotizada = nil
            cobrado = nil
            if let uid = caja.usuarioId {
                intento = caja.almacen.intento(usuarioId: uid) ?? TaquillaIntento()
                porBoletoConocido = caja.almacen.porBoleto(usuarioId: uid)
            } else {
                intento = TaquillaIntento()
                porBoletoConocido = [:]
            }
        }
    }

    /// Cortesía, código, reparto mixto y referencia: son de UNA venta y no pasan a la siguiente.
    private func limpiarAutorizaciones() {
        cortesia = nil
        codigoPromo = ""
        efectivoMixtoTexto = ""
        referenciaTarjeta = ""
        errorAutorizar = nil
        verificandoPin = false
    }

    // MARK: Cargar funciones

    func cargar() async {
        guard let servicio = caja?.servicio else { return }
        if funciones.valor == nil { funciones = .cargando }
        do {
            let respuesta = try await servicio.funcionesConDatos()
            let lista: [TaquillaFuncion] = respuesta.lista
            // T5: lo último que contestó el servidor se guarda para poder vender si luego se va la señal.
            if let uid = caja?.usuarioId {
                caja?.almacen.guardarFuncionesEnCache(respuesta.datos, usuarioId: uid)
            }
            funciones = .listo(lista)
            funcionesDeCopia = false
            avisoRefresco = nil
            caja?.notarSenal(sinSenal: false)
            reconciliar(lista)
            revisarApartado()
        } catch {
            if esCancelacion(error) { return }
            let mensaje = TaquillaErrores.aviso(error, porOmision: "No pudimos cargar las funciones.")
            let sinSenal = TaquillaErrores.esSinSenal(error)
            caja?.notarSenal(sinSenal: sinSenal)
            if funciones.valor != nil {
                avisoRefresco = mensaje
            } else if sinSenal, let copia = funcionesGuardadas(servicio: servicio) {
                // T5: sin señal y sin nada en pantalla: se usan las funciones guardadas la última vez que hubo señal.
                funciones = .listo(copia)
                funcionesDeCopia = true
                avisoRefresco = nil
                reconciliar(copia)
                revisarApartado()
            } else {
                funciones = .fallo(mensaje: mensaje, sinSenal: sinSenal)
            }
        }
    }

    /// Las funciones que el teléfono guardó la última vez que hubo señal (hasta 36 horas). `nil` si no hay o ya no sirven.
    private func funcionesGuardadas(servicio: TaquillaServicio) -> [TaquillaFuncion]? {
        guard let caja = self.caja, let uid = caja.usuarioId else { return nil }
        guard let momento: Double = caja.almacen.momentoDeLasFunciones(usuarioId: uid),
              Date().timeIntervalSince1970 - momento < TaquillaSinSenal.vigenciaDeLasFunciones,
              let datos: Data = caja.almacen.funcionesEnCache(usuarioId: uid),
              let lista: [TaquillaFuncion] = try? TaquillaServicio.leerFunciones(datos, api: servicio.api),
              !lista.isEmpty
        else { return nil }
        return lista
    }

    /// Después de cargar: conserva lo que el cajero ya eligió si sigue vigente; si no, vuelve a la
    /// última función que vendió o a la que se vende hoy.
    private func reconciliar(_ lista: [TaquillaFuncion]) {
        if let id = funcionId, lista.contains(where: { $0.id == id }) {
            // Con el cobro abierto, «libres» ya descuenta los lugares propios: lo apartado no se quita ni se recorta.
            if ApartadoDeVenta.eleccionAsegurada(
                cobroAbierto: cobroAbierto, hayApartado: apartadoEstado.apartado != nil,
                claveApartada: claveApartada, claveVenta: claveDeApartado
            ) {
                recotizar()
                return
            }
            if let zona = ofertaId {
                let sigueLibre = funcion?.ofertas.contains(where: { $0.id == zona && !$0.agotada }) ?? false
                if !sigueLibre { ofertaId = nil }
            }
            autoElegirZona()
            // T7: los asientos elegidos solo valen mientras sigan en la zona elegida.
            asientos = TaquillaAsientos.deLaZona(asientos, ofertaId: ofertaId)
            cantidad = asientos.isEmpty ? TaquillaCantidad.acotar(cantidad, maximo: maxCantidad) : asientos.count
            ajustarTipos()
            recotizar()
            return
        }
        funcionId = nil
        ofertaId = nil
        tipos = [:]
        asientos = []
        cantidad = 1
        limpiarAutorizaciones()
        var elegida: String? = nil
        if let uid = caja?.usuarioId, let ultima = caja?.almacen.ultimaFuncion(usuarioId: uid) {
            if lista.contains(where: { $0.id == ultima }) { elegida = ultima }
        }
        if elegida == nil { elegida = TaquillaFunciones.ordenarParaElegir(lista).first?.id }
        if let id = elegida {
            elegirFuncion(id)
        } else {
            recotizar()
        }
    }

    // MARK: Armar la venta

    func elegirFuncion(_ id: String) {
        if funcionId == id { return }
        funcionId = id
        ofertaId = nil
        cantidad = 1
        asientos = []
        tipos = [:]
        limpiarAutorizaciones()
        if let uid = caja?.usuarioId {
            caja?.almacen.guardarUltimaFuncion(id, usuarioId: uid)
        }
        autoElegirZona()
        recotizar()
    }

    /// Si solo hay una zona a la venta, se elige sola (un toque menos).
    private func autoElegirZona() {
        guard ofertaId == nil, let f = funcion else { return }
        let vendibles = f.ofertas.filter { !$0.agotada }
        if vendibles.count == 1 { ofertaId = vendibles[0].id }
    }

    func elegirOferta(_ id: String) {
        guard let f = funcion, let o = f.ofertas.first(where: { $0.id == id }), !o.agotada else { return }
        if ofertaId == id { return }
        ofertaId = id
        // Un código de descuento vale para la zona en que se aplicó: al cambiar de zona hay que volver a pedirlo.
        codigoPromo = ""
        // T7: los asientos son de una zona; al cambiar de zona se sueltan.
        asientos = TaquillaAsientos.deLaZona(asientos, ofertaId: id)
        cantidad = asientos.isEmpty ? TaquillaCantidad.acotar(cantidad, maximo: maxCantidad) : asientos.count
        ajustarTipos()
        recotizar()
    }

    func cambiarCantidad(_ nueva: Int) {
        // T7: con asientos elegidos la cantidad es la de asientos; para cambiarla se cambian los asientos.
        if !asientos.isEmpty { return }
        let valor = TaquillaCantidad.acotar(nueva, maximo: maxCantidad)
        if valor == cantidad { return }
        cantidad = valor
        ajustarTipos()
        recotizar()
    }

    func cambiarTipo(_ tipoId: String, a nueva: Int) {
        guard let tipo = tiposDisponibles.first(where: { $0.id == tipoId }) else { return }
        let tope = TaquillaTipos.maximoParaTipo(cantidad: cantidad, tipo: tipo, seleccion: tipos)
        let valor = max(0, min(nueva, tope))
        if valor == 0 {
            tipos.removeValue(forKey: tipoId)
        } else {
            tipos[tipoId] = valor
        }
        recotizar()
    }

    /// Efectivo, tarjeta o mixto. Lo demás (cortesía) se autoriza con el PIN.
    func elegirMetodo(_ nuevo: TaquillaMetodoPago) {
        guard TaquillaMetodoPago.deCobro.contains(nuevo) else { return }
        if metodo == nuevo { return }
        metodo = nuevo
        avisoCobro = nil
        errorVerificacion = nil
        // La forma de pago es parte de la cotización (TQ5-01): efectivo y mixto comparten total; con tarjeta se pide otra.
        recotizar()
    }

    /// Recorta los tipos de comprador para que sigan valiendo con la zona y la cantidad actuales.
    private func ajustarTipos() {
        var nuevos: [String: Int] = [:]
        for tipo in tiposDisponibles {
            guard let pedido = tipos[tipo.id], pedido > 0 else { continue }
            let tope = TaquillaTipos.maximoParaTipo(cantidad: cantidad, tipo: tipo, seleccion: nuevos)
            let valor = min(pedido, tope)
            if valor > 0 { nuevos[tipo.id] = valor }
        }
        tipos = nuevos
    }

    // MARK: Asiento exacto (T7)

    /// Se eligieron asientos exactos en el plano.
    var conAsientos: Bool { return !asientos.isEmpty }

    /// «Elegir asiento» se ofrece con la caja abierta, con señal (el plano y el estado de los lugares vienen del servidor), sin un
    /// cobro en curso y mientras no se sepa que el evento no tiene plano.
    var puedeElegirAsiento: Bool {
        guard let c = caja, c.abierta, let f = funcion, let o = oferta, !o.agotada else { return false }
        if c.sinSenal || funcionesDeCopia || cotizacionEstimada { return false }
        if cobrando || hayCobroSinConfirmar || cobrado != nil { return false }
        // Solo se ofrece cuando ya se leyó el plano de ESTA función y trae asientos numerados: una zona general, un evento sin
        // plano o un plano que aún no llega no enseñan un botón que abre una pantalla vacía.
        guard plano.eventId == f.id else { return false }
        // Si el plano no se pudo leer (señal débil) el botón sigue: la hoja trae «Reintentar» y no se pierde la venta por asiento.
        if plano.fallo != nil { return true }
        guard plano.hayPlano else { return false }
        return plano.mapaUi.mapa?.tieneAsientos ?? false
    }

    /// Lee el plano de la función elegida en segundo plano, para saber si se puede elegir asiento ANTES de ofrecerlo.
    /// Sin caja abierta, sin señal o con las funciones de copia no se pide nada (el plano viene del servidor).
    func precargarPlano() {
        guard let c = caja, c.abierta, let f = funcion, let servicio = c.servicio else { return }
        if c.sinSenal || funcionesDeCopia { return }
        if plano.eventId == f.id && (plano.hayPlano || plano.sinPlano) { return }
        plano.abrir(eventId: f.id, ofertas: f.ofertas, ofertaId: ofertaId, elegidos: asientos, servicio: servicio)
    }

    /// Prepara el plano de la función con la zona elegida y los asientos que ya hay, antes de enseñar la hoja.
    func abrirPlano() {
        guard let f = funcion, let servicio = caja?.servicio else { return }
        plano.abrir(eventId: f.id, ofertas: f.ofertas, ofertaId: ofertaId, elegidos: asientos, servicio: servicio)
    }

    /// «Usar N asientos» del plano: la zona de los asientos pasa a ser la de la venta y la cantidad es la de asientos.
    func aplicarAsientos(_ lista: [AsientoElegido], ofertaId nueva: String?) {
        guard !lista.isEmpty else { return }
        if let nueva, nueva != ofertaId { elegirOferta(nueva) }
        asientos = TaquillaAsientos.deLaZona(lista, ofertaId: ofertaId)
        guard !asientos.isEmpty else { return }
        cantidad = asientos.count
        avisoCobro = nil
        ajustarTipos()
        recotizar()
    }

    /// «Quitar»: la venta vuelve a ser por zona y cantidad (con la misma cantidad que traía).
    func quitarAsientos() {
        if asientos.isEmpty { return }
        asientos = []
        cantidad = TaquillaCantidad.acotar(cantidad, maximo: maxCantidad)
        avisoCobro = nil
        ajustarTipos()
        recotizar()
    }

    // MARK: Cortesía y código de descuento

    func quitarCortesia() {
        cortesia = nil
        avisoCobro = nil
    }

    func quitarCodigo() {
        if codigoPromo.isEmpty { return }
        codigoPromo = ""
        recotizar(forzar: true)
    }

    func limpiarErrorAutorizar() {
        errorAutorizar = nil
    }

    /// Comprueba el PIN del gerente y aplica la cortesía o el código. Devuelve `true` si quedó aplicada.
    /// - Cortesía: queda con el motivo y el PIN (en memoria) para mandarlos con el cobro.
    /// - Código: tras el PIN se cotiza con el código; si no da descuento, no se aplica.
    func autorizar(_ tipo: TaquillaAutorizacion, pin: String, motivo: String, codigo: String) async -> Bool {
        if verificandoPin { return false }
        let pinLimpio = pin.trimmingCharacters(in: .whitespacesAndNewlines)
        let codigoLimpio = codigo.trimmingCharacters(in: .whitespacesAndNewlines)
        let falta: String?
        switch tipo {
        case .cortesia: falta = TaquillaAutorizar.faltaParaCortesia(pin: pinLimpio)
        case .codigo: falta = TaquillaAutorizar.faltaParaCodigo(codigo: codigoLimpio, pin: pinLimpio)
        }
        if let falta {
            errorAutorizar = falta
            Retroalimentacion.fallo()
            return false
        }
        guard let caja = self.caja, let servicio = caja.servicio, let org = caja.organizacionId else {
            errorAutorizar = "Todavía no está lista la caja. Inténtalo de nuevo."
            return false
        }
        verificandoPin = true
        errorAutorizar = nil
        defer { verificandoPin = false }
        do {
            try await servicio.verificarPin(organizacionId: org, pin: pinLimpio)
        } catch {
            if esCancelacion(error) { return false }
            errorAutorizar = TaquillaAutorizar.mensajeDeFallo(TaquillaErrores.falloDePin(error))
                ?? TaquillaErrores.aviso(error, porOmision: "No pudimos comprobar el PIN. Inténtalo de nuevo.")
            Retroalimentacion.fallo()
            return false
        }
        switch tipo {
        case .cortesia:
            cortesia = TaquillaCortesia(motivo: motivo.trimmingCharacters(in: .whitespacesAndNewlines), pin: pinLimpio)
            avisoCobro = nil
            return true
        case .codigo:
            return await aplicarCodigo(codigoLimpio, servicio: servicio)
        }
    }

    private func aplicarCodigo(_ codigo: String, servicio: TaquillaServicio) async -> Bool {
        guard let f = funcion, let o = oferta else {
            errorAutorizar = "Elige primero la zona."
            return false
        }
        do {
            let c = try await servicio.cotizar(
                eventId: f.id, offerId: o.id, cantidad: cantidad, tipos: tipos, codigoPromo: codigo, metodo: metodo
            )
            if !TaquillaAutorizar.codigoDaDescuento(c) {
                errorAutorizar = TaquillaAutorizar.codigoSinDescuento
                Retroalimentacion.fallo()
                return false
            }
            tareaCotizar?.cancel()
            serieCotizacion += 1
            codigoPromo = codigo
            cotizacion = c
            cotizacionEstimada = false
            cargosPorOferta[o.id] = c.sumaAparte
            cotizando = false
            errorCotizacion = nil
            claveCotizada = ventaParaCotizar?.firmaCotizacion
            caja?.notarSenal(sinSenal: false)
            return true
        } catch {
            if esCancelacion(error) { return false }
            caja?.notarSenal(sinSenal: TaquillaErrores.esSinSenal(error))
            errorAutorizar = TaquillaErrores.aviso(error, porOmision: "No pudimos aplicar el código.")
            Retroalimentacion.fallo()
            return false
        }
    }

    // MARK: Total del servidor

    func reintentarCotizacion() {
        recotizar(forzar: true)
    }

    /// Pide el total al servidor con una espera corta (180 ms): si el cajero toca «+» varias veces, solo sale la última.
    private func recotizar(forzar: Bool = false) {
        guard let v = ventaParaCotizar, avisoTipos == nil else {
            tareaCotizar?.cancel()
            serieCotizacion += 1
            cotizacion = nil
            cotizacionEstimada = false
            cotizando = false
            errorCotizacion = nil
            claveCotizada = nil
            return
        }
        if !forzar && cotizacion != nil && claveCotizada == v.firmaCotizacion { return }
        tareaCotizar?.cancel()
        serieCotizacion += 1
        let serie = serieCotizacion
        cotizacion = nil
        cotizacionEstimada = false
        errorCotizacion = nil
        // T5: con la señal ya perdida y una venta que se puede guardar, el total estimado sale al instante (sin esperar los 15 s
        // de la red); en segundo plano se sigue intentando con el servidor por si ya volvió.
        if caja?.sinSenal == true, let estimada = cotizacionSinSenal(para: v) {
            cotizacion = estimada
            cotizacionEstimada = true
            claveCotizada = v.firmaCotizacion
            cotizando = false
            tareaCotizar = Task { [weak self] in
                try? await Task.sleep(nanoseconds: 180_000_000)
                if Task.isCancelled { return }
                await self?.cotizar(venta: v, serie: serie)
            }
            return
        }
        cotizando = true
        tareaCotizar = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 180_000_000)
            if Task.isCancelled { return }
            await self?.cotizar(venta: v, serie: serie)
        }
    }

    private func cotizar(venta v: TaquillaVenta, serie: Int) async {
        guard let servicio = caja?.servicio else {
            if serie == serieCotizacion { cotizando = false }
            return
        }
        do {
            let c = try await servicio.cotizar(
                eventId: v.eventId, offerId: v.offerId, cantidad: v.cantidad, tipos: v.tipos, codigoPromo: v.codigoPromo,
                metodo: v.metodo
            )
            if serie != serieCotizacion { return }
            cotizacion = c
            cotizacionEstimada = false
            cargosPorOferta[v.offerId] = c.sumaAparte
            claveCotizada = v.firmaCotizacion
            cotizando = false
            errorCotizacion = nil
            caja?.notarSenal(sinSenal: false)
            recordarPorBoleto(c, venta: v)
        } catch {
            if serie != serieCotizacion { return }
            cotizando = false
            if esCancelacion(error) { return }
            let sinSenal: Bool = TaquillaErrores.esSinSenal(error)
            caja?.notarSenal(sinSenal: sinSenal)
            if sinSenal {
                // T5: ya hay un total estimado a la vista: se queda. Si no, se arma uno si la venta se puede guardar sin señal.
                if cotizacionEstimada { return }
                if let estimada = cotizacionSinSenal(para: v) {
                    cotizacion = estimada
                    cotizacionEstimada = true
                    claveCotizada = v.firmaCotizacion
                    errorCotizacion = nil
                    return
                }
                if v.metodo != .efectivo {
                    errorCotizacion = TaquillaSinSenal.soloEfectivo
                    return
                }
            }
            errorCotizacion = TaquillaErrores.aviso(error, porOmision: "No pudimos calcular el total.")
        }
    }

    // MARK: Vender sin señal (T5)

    /// El total que se le dice al cliente cuando no hay señal: el último «por boleto» de la zona o, a falta de él, el precio de
    /// lista. `nil` si esta venta no se puede guardar sin señal (tarjeta, mixto, código, tipos de comprador) o no hay turno.
    private func cotizacionSinSenal(para v: TaquillaVenta) -> TaquillaCotizacion? {
        if v.metodo != .efectivo || TaquillaSinSenal.razonQueNoPuede(v) != nil { return nil }
        guard let caja = self.caja, caja.abierta, caja.terminal != nil else { return nil }
        guard let f = funciones.valor?.first(where: { (x: TaquillaFuncion) in x.id == v.eventId }),
              let o = f.ofertas.first(where: { (x: TaquillaOferta) in x.id == v.offerId })
        else { return nil }
        let calculo = TaquillaSinSenal.estimar(
            totalCotizado: nil, porBoletoUltimo: porBoletoConocido[o.id], precioLista: o.precio, cantidad: v.cantidad
        )
        if calculo.total <= 0 { return nil }
        return TaquillaCotizacion(
            subtotal: calculo.total, cargos: 0, impuestos: 0, total: calculo.total, descuento: 0
        )
    }

    /// Guarda el «por boleto» de una cotización normal (efectivo, sin descuento ni tipos) para estimar sin señal.
    private func recordarPorBoleto(_ c: TaquillaCotizacion, venta v: TaquillaVenta) {
        guard v.metodo == .efectivo, v.tipos.isEmpty, c.descuento <= 0,
              let porBoleto = TaquillaSinSenal.porBoleto(total: c.total, cantidad: v.cantidad),
              let uid = caja?.usuarioId
        else { return }
        let nuevo: Double = TaquillaDinero.redondear2(porBoleto)
        if porBoletoConocido[v.offerId] == nuevo { return }
        porBoletoConocido[v.offerId] = nuevo
        caja?.almacen.guardarPorBoleto(porBoletoConocido, usuarioId: uid)
    }

    // MARK: Total confirmado para la terminal (TQ5-01)

    /// Con tarjeta o con pago mixto el cajero teclea una cifra en la terminal del banco y eso no se deshace desde esta
    /// app. La orden se crea al registrar el cobro (el API no tiene «crear primero»), así que antes de enseñar la cifra
    /// se confirma el total con el servidor, con el mismo canal y la misma forma de pago que usará la orden.
    var exigeTotalVerificado: Bool {
        return cortesia == nil && (metodo == .tarjeta || metodo == .mixto)
    }

    /// `true` si la cifra de la hoja la confirmó el servidor para ESTA venta y hace menos de `vigenciaDelTotal` (siempre `true`
    /// en efectivo y cortesía).
    var totalVerificado: Bool {
        guard exigeTotalVerificado else { return true }
        guard let v = ventaParaCotizar, cotizacion != nil, !cotizando else { return false }
        guard claveVerificada == v.firmaCotizacion, let momento = momentoVerificado else { return false }
        return Date().timeIntervalSince(momento) < Self.vigenciaDelTotal
    }

    private func olvidarVerificacion() {
        claveVerificada = nil
        momentoVerificado = nil
    }

    /// Mientras la hoja de tarjeta o mixto está abierta, la cifra se confirma al abrir y se vuelve a confirmar cada
    /// `cadaCuantoSeConfirma` segundos (y enseguida si no se pudo). Se cancela sola al cerrarse la hoja.
    ///
    /// Revisa cada segundo, así que un cambio de forma de pago con la hoja abierta se confirma enseguida; si una confirmación
    /// falla, espera 4 s antes de volver a intentar.
    func mantenerTotalVerificado() async {
        var proximo = Date.distantPast
        while !Task.isCancelled && cobrado == nil {
            if exigeTotalVerificado && Date() >= proximo {
                let edad = momentoVerificado.map { Date().timeIntervalSince($0) } ?? .infinity
                if !totalVerificado || edad >= Self.cadaCuantoSeConfirma {
                    let bien = await verificarTotalParaTerminal()
                    if !bien { proximo = Date().addingTimeInterval(4) }
                }
            }
            do {
                try await Task.sleep(nanoseconds: 1_000_000_000)
            } catch {
                return
            }
        }
    }

    /// Pide una cotización fresca al abrir la hoja de tarjeta o mixto. Si el total cambió respecto del que se mostraba,
    /// la hoja se actualiza y el aviso dice la cifra que hay que cobrar. Si no se puede confirmar queda `errorVerificacion`,
    /// la confirmación anterior se descarta y el cobro no se puede registrar hasta confirmar. Devuelve si quedó confirmado.
    @discardableResult
    func verificarTotalParaTerminal() async -> Bool {
        guard exigeTotalVerificado, !cobrando, cobrado == nil, totalCambiado == nil else { return true }
        // Un cobro que se envió y no se sabe si llegó se repite con SU cifra: no se vuelve a cotizar debajo de él.
        if hayCobroSinConfirmar { return true }
        if verificandoTotal { return false }
        guard let v = ventaParaCotizar, avisoTipos == nil else {
            olvidarVerificacion()
            errorVerificacion = TaquillaTotalVerificado.sinVenta
            return false
        }
        guard let servicio = caja?.servicio else {
            olvidarVerificacion()
            errorVerificacion = TaquillaTotalVerificado.sinSesion
            return false
        }
        // Recién confirmada (menos de la mitad del ciclo): no se repite.
        if claveVerificada == v.firmaCotizacion, cotizacion != nil, !cotizando, let momento = momentoVerificado,
           Date().timeIntervalSince(momento) < Self.cadaCuantoSeConfirma / 2 {
            return true
        }
        verificandoTotal = true
        errorVerificacion = nil
        defer { verificandoTotal = false }
        let anterior: Double? = cotizacion?.total
        do {
            let c = try await servicio.cotizar(
                eventId: v.eventId, offerId: v.offerId, cantidad: v.cantidad, tipos: v.tipos, codigoPromo: v.codigoPromo,
                metodo: v.metodo
            )
            // Con «El total cambió» abierta la cifra es la del servidor: una reconfirmación no la pisa.
            if totalCambiado != nil { return true }
            // La venta cambió mientras se confirmaba: esa cifra ya no es la de esta venta.
            guard let ahora = ventaParaCotizar, ahora.firmaCotizacion == v.firmaCotizacion else {
                olvidarVerificacion()
                return false
            }
            tareaCotizar?.cancel()
            serieCotizacion += 1
            cotizando = false
            errorCotizacion = nil
            cotizacion = c
            cotizacionEstimada = false
            cargosPorOferta[v.offerId] = c.sumaAparte
            claveCotizada = v.firmaCotizacion
            claveVerificada = v.firmaCotizacion
            momentoVerificado = Date()
            caja?.notarSenal(sinSenal: false)
            if let anterior, abs(anterior - c.total) > 0.009 {
                let enTerminal: Double = v.metodo == .mixto
                    ? TaquillaMixto.tarjeta(total: c.total, efectivoTexto: efectivoMixtoTexto)
                    : c.total
                avisoCobro = TaquillaTotalVerificado.avisoDeCambio(
                    antes: anterior, ahora: c.total, enTerminal: enTerminal, esParteDeTarjeta: v.metodo == .mixto
                )
            }
            return true
        } catch {
            olvidarVerificacion()
            if esCancelacion(error) { return false }
            caja?.notarSenal(sinSenal: TaquillaErrores.esSinSenal(error))
            errorVerificacion = TaquillaErrores.aviso(error, porOmision: TaquillaTotalVerificado.noSePudo)
            return false
        }
    }

    // MARK: Cobrar

    /// Envía el cobro. El PIN y el motivo de una cortesía salen de la cortesía ya autorizada.
    /// `totalEsperado`: la cifra que la persona confirmó en pantalla (la que va a teclear en la terminal). Si entre la
    /// confirmación y el envío el servidor dio otra, no se cobra: se avisa y se vuelve a confirmar.
    func cobrar(recibidoTexto: String, totalEsperado: Double? = nil) async {
        // Un solo cobro a la vez: ni con otro en vuelo, ni con «El total cambió» sin responder, ni con una devolución por hacer.
        if cobrando || cobrado != nil || totalCambiado != nil || devolverAlCerrar { return }
        guard let caja = self.caja, let servicio = caja.servicio, let uid = caja.usuarioId,
              let terminal = caja.terminal, let turno = caja.turno,
              let venta = self.venta, let cotizada = self.cotizacion else {
            avisoCobro = "Falta abrir la caja o armar la venta. Revisa e inténtalo de nuevo."
            return
        }
        if let aviso = avisoTipos {
            avisoCobro = aviso
            return
        }
        if let aviso = faltaParaCobrar {
            avisoCobro = aviso
            return
        }
        // Con tarjeta o mixto no se registra una cifra que el servidor no haya confirmado para ESTA venta (TQ5-01). El reintento
        // de un cobro que ya se envió usa su propia cifra y no se cotiza de nuevo.
        if !hayCobroSinConfirmar {
            if !totalVerificado {
                avisoCobro = TaquillaTotalVerificado.faltaConfirmar
                Task { await verificarTotalParaTerminal() }
                return
            }
            if let esperado = totalEsperado, abs(esperado - cotizada.total) > 0.009 {
                avisoCobro = TaquillaTotalVerificado.cambioMientrasConfirmaba(esperado: esperado, ahora: cotizada.total)
                return
            }
        }
        var recibido: Double? = nil
        var cambio: Double? = nil
        switch venta.metodo {
        case .efectivo:
            let c = TaquillaDinero.calcularCambio(total: cotizada.total, recibidoTexto: recibidoTexto)
            if !c.suficiente {
                avisoCobro = "El efectivo no alcanza: faltan \(Formato.moneda(c.falta))."
                return
            }
            recibido = c.recibido
            cambio = c.cambio
        case .mixto:
            // En un cobro mixto el efectivo es exacto: no hay cambio que dar.
            let efectivo = venta.efectivoMixto ?? 0
            recibido = efectivo
            cambio = 0
        case .tarjeta, .cortesia:
            break
        }
        let cortesiaActual = self.cortesia
        if venta.metodo == .cortesia && cortesiaActual == nil {
            avisoCobro = TaquillaAutorizar.sinPin
            return
        }

        // Lo apartado tiene que ser ESTA venta; si cambió, se apartan sus lugares antes y, si no se puede, no se cobra.
        // (Un cobro sin confirmar ya mandó sus apartados y la venta guardada sin señal no los usa.)
        if !hayCobroSinConfirmar && !(cotizacionEstimada && caja.sinSenal) {
            if apartadosEnFila > 0 {
                avisoCobro = TaquillaApartados.apartando
                return
            }
            switch ApartadoDeVenta.alCobrar(
                hayApartado: apartadoEstado.apartado != nil, claveApartada: claveApartada,
                claveVenta: claveDeApartado, cambioPendiente: ventaCambio
            ) {
            case .reapartar:
                avisoCobro = ApartadoDeVenta.cambio
                reapartar()
                return
            case .bloquear:
                if case .apartando = apartadoEstado {
                    avisoCobro = TaquillaApartados.apartando
                } else {
                    avisoCobro = ApartadoDeVenta.sinApartarTrasCambio
                    Task { await apartar() }
                }
                return
            case .cobrar:
                break
            }
        }

        cobrando = true
        avisoCobro = nil
        pideAbrirTurno = false
        pinFallo = .ninguno
        defer { cobrando = false }

        let clientSaleId = intento.id(para: venta.firma)
        guardarIntento()
        // El total que el cajero tenía en pantalla al tocar Cobrar: viaja como `expectedTotal`. Si el servidor lo ve mayor, no
        // cobra y contesta 409 `ORDER_TOTAL_CHANGED` (la cortesía no cobra nada y no lo manda).
        let totalVisto: Double = totalEsperado ?? cotizada.total
        // TQ6-02: con asientos apartados y vigentes, la orden los consume (`holdIds`); si no hay, se vende como siempre.
        // Nunca `holdIds` de otra venta.
        let apartadosVigentes: [String]? = apartadoEstado.apartado.flatMap { (a: TaquillaApartado) -> [String]? in
            return a.vigente() ? ApartadoDeVenta.holdIds(a, claveApartada: claveApartada, claveVenta: claveDeApartado) : nil
        }
        let cuerpo = TaquillaCuerpos.cobro(
            terminalId: terminal.id,
            sessionId: turno.sessionId,
            cajeroId: uid,
            venta: venta,
            clientSaleId: clientSaleId,
            recibido: recibido,
            cambio: cambio,
            comprador: comprador,
            pin: cortesiaActual?.pin,
            motivo: cortesiaActual?.motivo,
            total: cotizada.total,
            holdIds: apartadosVigentes,
            totalEsperado: venta.metodo == .cortesia ? nil : totalVisto
        )
        // T5: con la señal ya perdida y un total estimado, no se espera a la red: la venta se guarda y se envía sola.
        if cotizacionEstimada && caja.sinSenal {
            let guardada: Bool = guardarSinSenal(
                venta: venta, cotizada: cotizada, recibido: recibido, cambio: cambio, recibidoTexto: recibidoTexto,
                clientSaleId: clientSaleId, cuerpo: cuerpo, caja: caja, terminalId: terminal.id, sessionId: turno.sessionId
            )
            if guardada { return }
        }
        do {
            let resultado = try await servicio.cobrar(cuerpo)
            intento.terminar()
            guardarIntento()
            // Los asientos apartados ya son de la orden: no se liberan (si no iban con ella, se devuelven). Y un cobro sin
            // confirmar de esta venta quedó resuelto.
            if apartadosVigentes == nil && apartadoEstado.apartado != nil {
                descartarApartado()
            } else {
                apartadoEstado = .ninguno
                claveApartada = nil
            }
            incidente = nil
            caja.resolverIncidente(id: clientSaleId)
            // Una venta que el servidor dio por no completada y se volvió a registrar CON LA TERMINAL: ese cobro ya tiene venta. En
            // efectivo o cortesía no se resuelve nada: el aviso era de otro cobro de tarjeta y sigue en el Corte.
            if venta.metodo == .tarjeta || venta.metodo == .mixto {
                for id in incidentesDeIntentosFallidos { caja.resolverIncidente(id: id) }
            }
            incidentesDeIntentosFallidos = []
            cobrado = resultado
            caja.notarSenal(sinSenal: false)
            guardarReferencia(de: resultado, venta: venta)
            prepararCierreDeVenta(resultado: resultado, cotizada: cotizada, venta: venta, recibidoTexto: recibidoTexto)
            Retroalimentacion.cobroListo()
        } catch {
            // Los tres 409 del cobro no son un fallo cualquiera: total cambiado, por devolver y venta fallida.
            // En cortesía no se cobró nada: el valor de los boletos no es dinero que devolver (sin respaldo de monto).
            if let conflicto = TaquillaConflictoDeCobro.desde(
                error, totalPorOmision: venta.metodo == .cortesia ? nil : cotizada.total
            ) {
                manejarConflicto(
                    conflicto, venta: venta, cotizada: cotizada, enviado: totalVisto, clientSaleId: clientSaleId, caja: caja
                )
                return
            }
            // T5: se fue la señal al cobrar en efectivo: la venta se guarda con el MISMO `clientSaleId` (si el servidor sí la
            // registró, al enviarla devuelve esa misma orden y no cobra doble).
            if TaquillaErrores.esSinSenal(error), venta.metodo == .efectivo, TaquillaSinSenal.razonQueNoPuede(venta) == nil {
                caja.notarSenal(sinSenal: true)
                let guardada: Bool = guardarSinSenal(
                    venta: venta, cotizada: cotizada, recibido: recibido, cambio: cambio, recibidoTexto: recibidoTexto,
                    clientSaleId: clientSaleId, cuerpo: cuerpo, caja: caja, terminalId: terminal.id, sessionId: turno.sessionId
                )
                if guardada { return }
            }
            registrarIncidente(error: error, venta: venta, total: cotizada.total, clientSaleId: clientSaleId, caja: caja)
            manejarFalloDeCobro(error, caja: caja)
        }
    }

    // MARK: Los tres 409 del cobro

    /// Un 409 del cobro. Ninguno cobra, vende ni da boletos por su cuenta:
    ///  - `totalCambio`: nada se cobró. Se enseña «El total cambió» (antes y ahora) y se espera al cajero. Si la terminal ya había
    ///    aprobado el monto viejo, queda un aviso en el Corte y la hoja pide solo la diferencia o cancelar para devolver.
    ///  - `porDevolver`: el cliente ya pagó y no hay boletos. Queda guardada la devolución (pantalla completa, sin «vendido»).
    ///  - `ventaFallida`: no hubo cobro en el servidor. La venta queda armada y el siguiente intento lleva un `clientSaleId` nuevo.
    private func manejarConflicto(
        _ conflicto: TaquillaConflictoDeCobro,
        venta: TaquillaVenta,
        cotizada: TaquillaCotizacion,
        enviado: Double,
        clientSaleId: String,
        caja: TaquillaCaja
    ) {
        caja.notarSenal(sinSenal: false)
        let enTerminal: Double = TaquillaCobroPerdido.montoEnTerminal(
            metodo: venta.metodo, total: enviado, efectivoMixto: venta.efectivoMixto
        )
        switch conflicto.tipo {
        case .totalCambio:
            let ahora: Double = conflicto.total ?? cotizada.total
            let antes: Double = conflicto.esperado ?? enviado
            totalCambiado = TaquillaTotalCambiado(
                metodo: venta.metodo, antes: antes, ahora: ahora, enTerminal: enTerminal, moneda: conflicto.moneda
            )
            avisoCobro = nil
            // El servidor contestó de forma definitiva (no creó nada): ya no es un cobro «sin confirmar».
            intento.resolverIncierto()
            guardarIntento()
            // Con la terminal ya cobrada el aviso queda en el Corte: cerrar la app a medias no pierde ese dinero.
            if let nuevo = TaquillaCobroPerdido.incidente(
                conflicto: conflicto, metodo: venta.metodo, total: antes, efectivoMixto: venta.efectivoMixto,
                referencia: referenciaTarjeta, clientSaleId: clientSaleId
            ) {
                incidente = nuevo
                caja.registrarIncidente(nuevo)
            }
        case .porDevolver:
            let tarjeta: Double = min(enTerminal, conflicto.monto ?? 0)
            guard let devolucion = TaquillaDevolucion.desde(
                conflicto, metodo: venta.metodo, tarjeta: tarjeta, ahora: Formato.iso(Date())
            ) else { return }
            caja.registrarDevolucion(devolucion)
            caja.resolverIncidente(id: clientSaleId)
            terminarVentaPorDevolver(caja: caja)
        case .enProceso:
            // `ORDER_PENDING`: el servidor todavía puede completar esta venta. NO es un rechazo: el intento sigue «incierto» (el
            // siguiente «Cobrar» lleva la MISMA `clientSaleId`, así que no cobra doble) y no se devuelve ni se cobra otra vez.
            intento.marcarIncierto()
            guardarIntento()
            avisoCobro = TaquillaTextosConflicto.enProcesoEnLinea
            if let nuevo = TaquillaCobroPerdido.incidente(
                conflicto: conflicto, metodo: venta.metodo, total: enviado, efectivoMixto: venta.efectivoMixto,
                referencia: referenciaTarjeta, clientSaleId: clientSaleId
            ) {
                incidente = nuevo
                caja.registrarIncidente(nuevo)
            }
        case .ventaFallida:
            // Esa orden ya no sirve: el siguiente intento es otra venta (`clientSaleId` nuevo) y la misma venta armada.
            intento.terminar()
            guardarIntento()
            avisoCobro = nil
            olvidarApartado()
            olvidarVerificacion()
            let terminalCobro: Bool = enTerminal > 0.004 && (venta.metodo == .tarjeta || venta.metodo == .mixto)
            if let nuevo = TaquillaCobroPerdido.incidente(
                conflicto: conflicto, metodo: venta.metodo, total: enviado, efectivoMixto: venta.efectivoMixto,
                referencia: referenciaTarjeta, clientSaleId: clientSaleId
            ) {
                // Un solo cobro de terminal, un solo aviso: el de un intento anterior de esta venta se reemplaza.
                for id in incidentesDeIntentosFallidos where id != nuevo.id { caja.resolverIncidente(id: id) }
                incidente = nuevo
                caja.registrarIncidente(nuevo)
                incidentesDeIntentosFallidos = [nuevo.id]
            } else {
                avisoCobro = TaquillaTextosConflicto.ventaFallida(metodo: venta.metodo, terminalCobro: terminalCobro)
            }
            if conAsientos { Task { await apartar() } }
            if exigeTotalVerificado { Task { await verificarTotalParaTerminal() } }
        }
        Retroalimentacion.fallo()
    }

    /// La venta ya no se cobra: hay una devolución por hacer. Ni apartados, ni clave, ni aviso de la hoja siguen vivos.
    private func terminarVentaPorDevolver(caja: TaquillaCaja) {
        // El cobro de terminal de un intento fallido anterior ya queda dicho en la pantalla de devolver: no se cuenta dos veces.
        for id in incidentesDeIntentosFallidos { caja.resolverIncidente(id: id) }
        intento.terminar()
        guardarIntento()
        apartadoEstado = .ninguno
        claveApartada = nil
        incidente = nil
        totalCambiado = nil
        avisoCobro = nil
        incidentesDeIntentosFallidos = []
        devolverAlCerrar = true
    }

    /// «Cobrar $B» / «Ya cobré los $D» / «Ya recibí los $D»: el cajero confirmó el total nuevo. Devuelve el total que se manda
    /// como `expectedTotal`; el cobro se reenvía con la MISMA `clientSaleId`. El efectivo del mixto sube lo que faltaba; la parte
    /// de la tarjeta, ya cobrada, no se mueve.
    func aceptarTotalCambiado() -> Double? {
        guard let cambio = totalCambiado else { return nil }
        totalCambiado = nil
        avisoCobro = nil
        guard let actual = cotizacion, venta != nil else { return nil }
        if metodoEfectivo == .mixto {
            // La parte de tarjeta ya está cobrada y no se mueve: todo lo que sube va a efectivo. Se calcula con lo que cobró la
            // terminal, no con la cotización de ahora (una reconfirmación pudo cambiarla mientras la hoja estaba abierta).
            let efectivo: Double = TaquillaDinero.redondear2(max(0, cambio.ahora - cambio.enTerminal))
            efectivoMixtoTexto = TaquillaDinero.textoDeMonto(efectivo)
        }
        cotizacion = TaquillaCotizacion(
            subtotal: TaquillaDinero.redondear2(actual.subtotal + (cambio.ahora - actual.total)),
            cargos: actual.cargos, impuestos: actual.impuestos, total: cambio.ahora, descuento: actual.descuento
        )
        cotizacionEstimada = false
        // Es la misma venta: la misma clave. La cifra es la que dio el servidor: queda confirmada para esta venta.
        if let armada = venta { intento.conservarId(para: armada.firma) }
        guardarIntento()
        claveVerificada = ventaParaCotizar?.firmaCotizacion
        momentoVerificado = Date()
        return cambio.ahora
    }

    /// «Cancelar» / «Cancelar y devolver $A». Con la terminal ya cobrada la venta se cancela y queda la devolución del cobro (con
    /// el mixto, la parte de efectivo también). Devuelve `true` si la hoja de cobro debe cerrarse.
    @discardableResult
    func cancelarTotalCambiado() -> Bool {
        guard let cambio = totalCambiado else { return false }
        totalCambiado = nil
        guard let caja = self.caja else { return true }
        if cambio.terminalYaCobro {
            let clave: String = intento.clientSaleId ?? UUID().uuidString
            let devolucion = TaquillaDevolucion.porCancelar(
                monto: cambio.antes, metodo: cambio.metodo, tarjeta: cambio.enTerminal, moneda: cambio.moneda,
                idLocal: "local-" + clave, ahora: Formato.iso(Date())
            )
            caja.registrarDevolucion(devolucion)
            caja.resolverIncidente(id: clave)
            // No hubo orden: los asientos apartados para esta venta se sueltan.
            descartarApartado()
            terminarVentaPorDevolver(caja: caja)
            return true
        }
        // En efectivo no se cobró nada: la venta sigue armada y se vuelve a ella.
        cancelarCobro()
        return true
    }

    // MARK: Guardar la venta sin señal (T5)

    /// Guarda la venta en efectivo en el teléfono y la da por cobrada: el cajero entrega el cambio y sigue. La cola la manda sola
    /// cuando vuelve la señal (`TaquillaCaja.sincronizarCola`). Devuelve `false` si no se pudo armar (entonces el cobro sigue su
    /// camino normal y falla con su mensaje).
    private func guardarSinSenal(
        venta: TaquillaVenta,
        cotizada: TaquillaCotizacion,
        recibido: Double?,
        cambio: Double?,
        recibidoTexto: String,
        clientSaleId: String,
        cuerpo: [String: Any],
        caja: TaquillaCaja,
        terminalId: String,
        sessionId: String
    ) -> Bool {
        if venta.metodo != .efectivo || TaquillaSinSenal.razonQueNoPuede(venta) != nil { return false }
        guard var datos: [String: Any] = cuerpo["checkoutData"] as? [String: Any] else { return false }
        // Sin asientos apartados: al llegar la venta el servidor aparta los suyos (los de ahora ya habrían vencido).
        datos.removeValue(forKey: "holdIds")
        guard JSONSerialization.isValidJSONObject(datos),
              let crudo: Data = try? JSONSerialization.data(withJSONObject: datos),
              let texto: String = String(data: crudo, encoding: .utf8)
        else { return false }
        let zona: String = oferta?.nombre ?? "boletos"
        let guardada = TaquillaVentaEnCola(
            clientSaleId: clientSaleId,
            terminalId: terminalId,
            sessionId: sessionId,
            checkoutJson: texto,
            total: cotizada.total,
            estimado: cotizacionEstimada,
            boletos: venta.cantidad,
            resumen: "\(venta.cantidad) × \(zona)",
            creada: Date().timeIntervalSince1970,
            intentos: 0,
            error: nil,
            recibido: recibido,
            cambio: cambio
        )
        caja.encolar(guardada)
        intento.terminar()
        guardarIntento()
        olvidarApartado()
        incidente = nil
        let enCola = TaquillaCobro(
            orderId: "", folio: "", total: cotizada.total, boletos: venta.cantidad, metodo: "CASH",
            recibido: recibido, cambio: cambio, cortesia: false
        )
        cobrado = enCola
        guardadaSinSenal = true
        prepararCierreDeVenta(resultado: enCola, cotizada: cotizada, venta: venta, recibidoTexto: recibidoTexto)
        Retroalimentacion.cobroListo()
        return true
    }

    // MARK: Cobro sin venta (TQ6-01)

    /// Si el cobro de tarjeta (o la parte de tarjeta del mixto) ya pasó en la terminal y el servidor falló o rechazó la orden,
    /// queda un incidente: se enseña en la hoja de cobro y en el Corte hasta que la persona lo resuelva. Con efectivo o
    /// cortesía no hay terminal y no se guarda nada.
    private func registrarIncidente(error: Error, venta: TaquillaVenta, total: Double, clientSaleId: String, caja: TaquillaCaja) {
        guard let nuevo = TaquillaCobroPerdido.incidente(
            metodo: venta.metodo,
            total: total,
            efectivoMixto: venta.efectivoMixto,
            referencia: referenciaTarjeta,
            clientSaleId: clientSaleId,
            error: error
        ) else { return }
        incidente = nuevo
        caja.registrarIncidente(nuevo)
        if nuevo.tipo == .sinVenta {
            // Rechazo definitivo: esa orden quedó anulada en el servidor. Reintentar la venta es OTRA orden (otro
            // `clientSaleId`) y con el total que confirme el servidor, no con el que se enseñaba.
            intento.terminar()
            guardarIntento()
            olvidarVerificacion()
            Task { await verificarTotalParaTerminal() }
        }
    }

    // MARK: Asientos apartados (TQ6-02)

    func descartarAvisoSinSoltar() {
        avisoSinSoltar = nil
    }

    private func devolver(_ ids: [String], con servicio: TaquillaServicio) async -> String? {
        await TaquillaApartados.devolver(ids) { try await servicio.liberar(holdIds: $0) }
    }

    private var claveDeApartado: String? {
        guard let v = venta else { return nil }
        let turno: String = caja?.turno?.sessionId ?? ""
        return ApartadoDeVenta.clave(sessionId: turno, venta: v)
    }

    /// Lo apartado es de otra venta: `apartar()` lo suelta (avisando si no se puede) y pide los lugares de la venta como está.
    private func reapartar() {
        ventaCambio = true
        claveApartada = nil
        Task { await apartar() }
    }

    /// Tras reconciliar con el servidor con el cobro abierto: si la venta ya no es la apartada, se vuelve a apartar.
    private func revisarApartado() {
        guard cobroAbierto, !cobrando, !hayCobroSinConfirmar, cobrado == nil, let viejo = apartadoEstado.apartado else { return }
        let clave: String? = claveDeApartado
        if clave != nil && clave == claveApartada { return }
        if clave != nil {
            reapartar()
            return
        }
        // Sin zona no hay venta que apartar: se sueltan los lugares y no se cobra.
        ventaCambio = true
        apartadoEstado = .ninguno
        claveApartada = nil
        guard let servicio = caja?.servicio else { return }
        filaDeApartado.agregar { [weak self] in
            if await self?.devolver(viejo.holdIds, con: servicio) != nil {
                self?.porSoltar.append(viejo)
                self?.avisoSinSoltar = TaquillaApartados.seLiberaSolo
            }
        }
    }

    /// Aparta los asientos al abrir la hoja de cobro y, antes de que venzan, le pide al servidor alargar ESE apartado (nunca lo
    /// suelta para volver a pedirlo). Termina cuando la hoja se cierra (la tarea se cancela) o se cobra.
    func mantenerApartado() async {
        cobroAbierto = true
        ventaCambio = false
        notarActividad()
        await apartar()
        while !Task.isCancelled && cobrado == nil && cobroAbierto {
            try? await Task.sleep(nanoseconds: 10_000_000_000)
            if Task.isCancelled || cobrado != nil || !cobroAbierto { break }
            await renovarApartadoSiHaceFalta()
        }
    }

    func notarActividad() {
        ultimaActividad = Date()
    }

    func apartar() async {
        apartadosEnFila += 1
        defer { apartadosEnFila -= 1 }
        await filaDeApartado.agregar { [weak self] in await self?.apartarEnSuTurno() }.value
    }

    private func apartarEnSuTurno() async {
        if !cobroAbierto || cobrado != nil { return }
        // T5: sin señal (total estimado) no hay a quién pedirle los asientos: la venta se guarda y el servidor los aparta al recibirla.
        if cotizacionEstimada { return }
        guard let caja = self.caja, let servicio = caja.servicio, let terminal = caja.terminal,
              let turno = caja.turno, let venta = self.venta, let clave = claveDeApartado else { return }
        // Un cobro de esta venta sin respuesta pudo haber usado ya sus lugares: ni se sueltan ni se piden otros.
        if intento.incierto && intento.firma == venta.firma { return }
        if !ApartadoDeVenta.hayQuePedir(
            vigente: apartadoEstado.apartado?.vigente() ?? false, mismaVenta: claveApartada == clave
        ) { return }
        // Nada se da por apartado sin que lo diga el servidor: de lo que quedó sin confirmar, si es de esta venta y sigue vivo
        // se sigue con él; lo demás se vuelve a soltar.
        var sigue: TaquillaApartado?
        if !porSoltar.isEmpty {
            let pendientes: [TaquillaApartado] = porSoltar
            let retomado = await ApartadoDeVenta.retomar(pendientes, venta: clave) {
                try await servicio.estadoApartado(sessionId: turno.sessionId, holdIds: $0)
            }
            sigue = retomado.sigue
            var quedan: [TaquillaApartado] = await ApartadoDeVenta.soltarPendientes(retomado.porSoltar) {
                try await servicio.liberar(holdIds: $0)
            }
            quedan += retomado.enDuda
            porSoltar = porSoltar.filter { !pendientes.contains($0) } + quedan
            if !quedan.isEmpty { avisoSinSoltar = TaquillaApartados.seLiberaSolo }
        }
        if let viejo = apartadoEstado.apartado {
            if await devolver(viejo.holdIds, con: servicio) != nil && viejo.vigente() {
                porSoltar.append(viejo)
                avisoSinSoltar = TaquillaApartados.seLiberaSolo
            }
        }
        apartadoEstado = .apartando
        do {
            let nuevo: TaquillaApartado
            if let sigue {
                nuevo = sigue
            } else {
                let respuesta = try await servicio.apartar(
                    terminalId: terminal.id,
                    sessionId: turno.sessionId,
                    eventId: venta.eventId,
                    offerId: venta.offerId,
                    cantidad: venta.cantidad,
                    asientos: venta.asientos
                )
                guard var pedido = TaquillaApartados.apartado(de: respuesta) else {
                    apartadoEstado = .sinApartar(TaquillaApartados.textoSinApartar)
                    return
                }
                pedido.venta = clave
                nuevo = pedido
            }
            if !cobroAbierto {
                // La hoja se cerró mientras se apartaba: no se deja nada colgado.
                apartadoEstado = .ninguno
                if let aviso = await devolver(nuevo.holdIds, con: servicio) {
                    porSoltar.append(nuevo)
                    avisoSinSoltar = aviso
                }
                return
            }
            apartadoEstado = .listo(nuevo)
            claveApartada = clave
            ventaCambio = false
            renovable = true
        } catch {
            claveApartada = nil
            if esCancelacion(error) {
                apartadoEstado = .ninguno
            } else if TaquillaApartados.esOcupado(error) {
                // Puede estar chocando con los lugares propios que el servidor no confirmó haber soltado.
                apartadoEstado = .ocupado(
                    porSoltar.isEmpty
                        ? TaquillaApartados.textoOcupado(cantidad: venta.cantidad, conAsientos: !venta.asientos.isEmpty)
                        : ApartadoDeVenta.sinConfirmar
                )
            } else {
                apartadoEstado = .sinApartar(TaquillaApartados.textoSinApartar)
            }
        }
    }

    private func renovarApartadoSiHaceFalta() async {
        guard renovable, let actual = apartadoEstado.apartado,
              TaquillaApartados.tocaRenovar(actual, ultimaActividad: ultimaActividad) else { return }
        // Un cobro en vuelo (o sin confirmar) usa los apartados que ya mandó: no se tocan.
        if cobrando || hayCobroSinConfirmar { return }
        await filaDeApartado.agregar { [weak self] in await self?.renovarEnSuTurno(actual) }.value
    }

    private func renovarEnSuTurno(_ actual: TaquillaApartado) async {
        guard cobroAbierto, cobrado == nil, apartadoEstado.apartado == actual,
              let servicio = caja?.servicio, let turno = caja?.turno?.sessionId else { return }
        let respuesta: EnServidor = await ApartadoDeVenta.preguntar {
            try await servicio.renovarApartado(sessionId: turno, holdIds: actual.holdIds)
        }
        // La venta cambió o la hoja se cerró mientras contestaba: lo nuevo ya lleva lo suyo.
        guard apartadoEstado.apartado == actual else { return }
        switch respuesta {
        case .vivo(var nuevo):
            nuevo.venta = actual.venta
            apartadoEstado = .listo(nuevo)
        case .muerto:
            // Se perdió de verdad (venció o se soltó): se pide de nuevo; no hay nada que devolver.
            apartadoEstado = .ninguno
            claveApartada = nil
            await apartarEnSuTurno()
        case .conservar(let volverAProbar):
            // API anterior o tope: corre el reloj; si vence, «Cobrar» vuelve a apartar.
            renovable = volverAProbar
        }
    }

    /// Lo apartado ya no vale para cobrar (lo rechazó el servidor o era de otra venta): no se consulta ni se reutiliza; solo
    /// queda pendiente de soltar.
    private func olvidarApartado() {
        if var viejo = apartadoEstado.apartado {
            viejo.venta = ""
            porSoltar.append(viejo)
        }
        apartadoEstado = .ninguno
        claveApartada = nil
    }

    /// Libera los asientos de la venta que sigue armada (al cancelar o volver a ella). Si no se puede, se dice y se quedan.
    private func liberarApartado() {
        let viejo: TaquillaApartado? = apartadoEstado.apartado
        apartadoEstado = .ninguno
        claveApartada = nil
        cobroAbierto = false
        ventaCambio = false
        guard let viejo, let servicio = caja?.servicio else { return }
        // Con un cobro sin confirmar la orden pudo haber consumido ya esos apartados: no se sueltan; si no, vencen solos.
        if intento.incierto { return }
        filaDeApartado.agregar { [weak self] in
            guard let aviso = await self?.devolver(viejo.holdIds, con: servicio) else { return }
            self?.porSoltar.append(viejo)
            self?.avisoSinSoltar = aviso
        }
    }

    /// La venta ya no sigue (se canceló con la terminal ya cobrada): se devuelve o se dice que vencen solos.
    private func descartarApartado() {
        let lotes: [TaquillaApartado] = (apartadoEstado.apartado.map { [$0] } ?? []) + porSoltar
        apartadoEstado = .ninguno
        claveApartada = nil
        cobroAbierto = false
        ventaCambio = false
        porSoltar = []
        guard !lotes.isEmpty, let servicio = caja?.servicio else { return }
        filaDeApartado.agregar { [weak self] in
            let quedan: [TaquillaApartado] = await ApartadoDeVenta.soltarPendientes(lotes) {
                try await servicio.liberar(holdIds: $0)
            }
            if !quedan.isEmpty { self?.avisoSinSoltar = TaquillaApartados.seLiberaSolo }
        }
    }

    /// La referencia de tarjeta solo se guarda en este teléfono, por orden (el API no la recibe).
    private func guardarReferencia(de resultado: TaquillaCobro, venta: TaquillaVenta) {
        // Una venta mixta se anota como tal: el Corte dice «Mixto», no «Efectivo» (el API la marca CASH).
        if venta.metodo == .mixto { caja?.almacen.guardarMixto(orderId: resultado.orderId) }
        let usaTarjeta = venta.metodo == .tarjeta || venta.metodo == .mixto
        let texto = referenciaTarjeta.trimmingCharacters(in: .whitespacesAndNewlines)
        if usaTarjeta && !texto.isEmpty && !resultado.orderId.isEmpty {
            caja?.almacen.guardarReferencia(texto, orderId: resultado.orderId)
            referenciaCobrada = String(texto.prefix(24))
        } else {
            referenciaCobrada = nil
        }
    }

    /// Cambio que se entrega y aviso si el total final no es el que se cotizó (TQ4-01): el cambio sale de lo que
    /// entregó la persona menos el total FINAL del servidor, y el aviso dice cuánto devolver o cobrar.
    private func prepararCierreDeVenta(resultado: TaquillaCobro, cotizada: TaquillaCotizacion, venta: TaquillaVenta, recibidoTexto: String) {
        let totalFinal: Double = resultado.total > 0 ? resultado.total : cotizada.total
        let cierre = TaquillaCierreVenta.calcular(
            metodo: venta.metodo,
            totalCotizado: cotizada.total,
            totalFinal: totalFinal,
            recibidoTexto: recibidoTexto
        )
        var cambio: Double? = cierre.cambio
        var aviso: String? = cierre.aviso
        var efectivoMixto: Double? = venta.metodo == .mixto ? venta.efectivoMixto : nil
        if venta.metodo == .mixto {
            // El servidor es la fuente: si ajustó el efectivo (`cashDue`) porque el total real cambió, se enseña ese número, el
            // cambio es el que él calculó y el aviso dice cuánto se recibe en efectivo (junto al aviso del total final).
            if let debido = resultado.cashDue { efectivoMixto = TaquillaDinero.redondear2(max(0, debido)) }
            cambio = TaquillaMixtoAjustado.cambio(metodo: venta.metodo, servidor: resultado.cambio)
            if let ajustado = TaquillaMixtoAjustado.efectivoAjustado(
                metodo: venta.metodo, tecleado: venta.efectivoMixto, cashDue: resultado.cashDue
            ) {
                let texto: String = TaquillaMixtoAjustado.texto(
                    efectivoAjustado: ajustado, tecleado: venta.efectivoMixto, cambio: cambio
                )
                aviso = TaquillaMixtoAjustado.unir(aviso, texto)
            }
        }
        totalCobrado = cierre.totalFinal
        metodoCobrado = venta.metodo
        efectivoMixtoCobrado = efectivoMixto
        cambioEntregado = cambio
        avisoTotal = aviso
    }

    private func manejarFalloDeCobro(_ error: Error, caja: TaquillaCaja) {
        if esCancelacion(error) {
            intento.marcarIncierto()
            guardarIntento()
            avisoCobro = "Se interrumpió el envío. Toca «Cobrar» otra vez: no se cobra doble."
            return
        }
        let falloPin = TaquillaErrores.falloDePin(error)
        if falloPin != .ninguno {
            pinFallo = falloPin
            if falloPin == .invalido {
                // El PIN que se guardó con la cortesía ya no sirve: se pide de nuevo.
                cortesia = nil
                avisoCobro = "PIN de gerente incorrecto. Pídelo al gerente y autoriza la cortesía otra vez."
            } else {
                avisoCobro = TaquillaErrores.aviso(error, porOmision: "La organización no tiene PIN de gerente configurado.")
            }
            Retroalimentacion.fallo()
            return
        }
        if TaquillaErrores.turnoPerdido(error) {
            // «Session not found», «Abre tu turno…», «El turno está cerrado…», «Ese turno es de otro cajero»: el turno guardado ya
            // no sirve. Un solo mensaje y un botón que lleva a abrir turno (el incidente de un cobro de tarjeta ya se guardó).
            caja.olvidarTurno()
            intento.cancelar()
            guardarIntento()
            avisoCobro = TaquillaTurnoPerdido.texto
            pideAbrirTurno = true
            Retroalimentacion.fallo()
            return
        }
        if TaquillaErrores.esIncierto(error) {
            intento.marcarIncierto()
            guardarIntento()
            let sinSenal = TaquillaErrores.esSinSenal(error)
            caja.notarSenal(sinSenal: sinSenal)
            avisoCobro = TaquillaAsientos.avisoDeCobroIncierto(sinSenal: sinSenal, conAsientos: conAsientos)
        } else {
            // Rechazo definitivo del servidor: esa orden no existe (o quedó anulada). El siguiente intento es otra orden, con
            // otro `clientSaleId`: con el mismo, el servidor devolvería la orden anulada como si fuera la venta (TQ6-01).
            intento.terminar()
            guardarIntento()
            if ApartadoDeVenta.noSonLosLugares(error) {
                // Los apartados mandados no son los lugares de la venta: no hubo orden; se apartan los suyos.
                avisoCobro = ApartadoDeVenta.cambio
                olvidarApartado()
                reapartar()
            } else if TaquillaApartados.esApartadoVencido(error) {
                // Los asientos apartados vencieron o se perdieron: se vuelven a apartar y se pide cobrar otra vez. Los que sigan
                // vivos quedan pendientes de soltar (si no, chocarían con los nuevos).
                olvidarApartado()
                avisoCobro = TaquillaApartados.textoVencido
                Task { await apartar() }
            } else {
                avisoCobro = TaquillaErrores.aviso(error, porOmision: "No se pudo cobrar. Revisa e inténtalo de nuevo.")
            }
        }
        Retroalimentacion.fallo()
    }

    private func guardarIntento() {
        guard let caja = self.caja, let uid = caja.usuarioId else { return }
        caja.almacen.guardarIntento(intento, usuarioId: uid)
    }

    // MARK: Cerrar la hoja de cobro

    /// La persona canceló antes de cobrar. Si el último envío quedó sin confirmar, el identificador
    /// se conserva: repetir la misma venta no cobra doble.
    func cancelarCobro() {
        totalCambiado = nil
        // El aviso del Corte de un cobro de terminal sigue ahí hasta que lo resuelva la persona; no se resuelve con otra venta.
        incidentesDeIntentosFallidos = []
        // La confirmación del total era de esta hoja: al reabrirla se pide otra (el precio de la zona pudo cambiar).
        olvidarVerificacion()
        errorVerificacion = nil
        intento.cancelar()
        guardarIntento()
        avisoCobro = nil
        pinFallo = .ninguno
        incidente = nil
        pideAbrirTurno = false
        // TQ6-02: al volver a la venta se liberan los asientos apartados.
        liberarApartado()
    }

    /// «Abrir turno» desde la hoja de cobro: la hoja ya se cerró y se pide la hoja de abrir caja.
    func pedirAbrirTurno() {
        caja?.pedirApertura = true
    }

    /// Se cerró la hoja de cobro: si ya se cobró, empieza otra venta; si no, se cancela el intento.
    func alCerrarCobro() {
        if cobrado != nil || devolverAlCerrar {
            nuevaVenta()
        } else {
            cancelarCobro()
        }
    }

    func nuevaVenta() {
        olvidarVerificacion()
        errorVerificacion = nil
        incidente = nil
        totalCambiado = nil
        devolverAlCerrar = false
        incidentesDeIntentosFallidos = []
        pideAbrirTurno = false
        apartadoEstado = .ninguno
        claveApartada = nil
        cobroAbierto = false
        ventaCambio = false
        avisoSinSoltar = nil
        cobrado = nil
        guardadaSinSenal = false
        cambioEntregado = nil
        totalCobrado = 0
        avisoTotal = nil
        avisoCobro = nil
        pinFallo = .ninguno
        efectivoMixtoCobrado = nil
        referenciaCobrada = nil
        cantidad = 1
        asientos = []
        tipos = [:]
        comprador = TaquillaComprador()
        metodo = .efectivo
        limpiarAutorizaciones()
        recotizar(forzar: true)
        Task { await cargar() }
    }
}
