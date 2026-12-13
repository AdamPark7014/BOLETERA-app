import SwiftUI
import Observation

/// Todo lo de la pantalla Vender: funciones, venta armada, total del servidor y cobro.
///
/// El total NO se calcula aquí: sale de `POST pricing/calculate-cart` (cargos, IVA y descuentos). Sin
/// total no se cobra. Cada intento de cobro lleva un `clientSaleId` que no cambia mientras la venta
/// sea la misma (ver `TaquillaIntento`): un doble toque o un reintento por mala señal no cobra dos veces.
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
    private(set) var tipos: [String: Int] = [:]
    var metodo: TaquillaMetodoPago = .efectivo
    var comprador = TaquillaComprador()

    // Total del servidor
    private(set) var cotizacion: TaquillaCotizacion?
    private(set) var cotizando = false
    private(set) var errorCotizacion: String?

    // Cobro
    private(set) var cobrando = false
    private(set) var avisoCobro: String?
    private(set) var pinFallo: TaquillaFalloPin = .ninguno
    private(set) var cobrado: TaquillaCobro?
    private(set) var cambioEntregado: Double?
    private(set) var totalCobrado: Double = 0
    private(set) var avisoTotal: String?
    private(set) var intento = TaquillaIntento()

    @ObservationIgnored private var caja: TaquillaCaja?
    @ObservationIgnored private var tareaCotizar: Task<Void, Never>?
    @ObservationIgnored private var serieCotizacion = 0
    @ObservationIgnored private var claveCotizada: String?
    @ObservationIgnored private var usuarioCargado: String?

    // MARK: Lo que se ve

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
        guard let o = oferta, !o.agotada else { return 0 }
        if let libres = o.libres { return max(0, min(libres, 99)) }
        return 99
    }

    var venta: TaquillaVenta? {
        guard let f = funcion, let o = oferta, cantidad >= 1 else { return nil }
        return TaquillaVenta(eventId: f.id, offerId: o.id, cantidad: cantidad, metodo: metodo, tipos: tipos)
    }

    /// Aviso de la elección de tipos (de más, sin boleto general…); `nil` si vale.
    var avisoTipos: String? {
        return TaquillaTipos.validar(cantidad: cantidad, tipos: tiposDisponibles, seleccion: tipos)
    }

    /// Total que cobra el servidor. En cortesía no se cobra nada.
    var totalACobrar: Double? {
        if metodo == .cortesia { return 0 }
        return cotizacion?.total
    }

    var hayCobroSinConfirmar: Bool { return intento.incierto }

    var puedeCobrar: Bool {
        guard let c = caja, c.abierta, c.terminal != nil else { return false }
        guard venta != nil, avisoTipos == nil else { return false }
        return cotizacion != nil && !cotizando && !cobrando && cobrado == nil
    }

    /// «2 boletos · General».
    var resumenVenta: String {
        guard let o = oferta else { return "" }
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
            tipos = [:]
            cotizacion = nil
            claveCotizada = nil
            cobrado = nil
            if let uid = caja.usuarioId {
                intento = caja.almacen.intento(usuarioId: uid) ?? TaquillaIntento()
            } else {
                intento = TaquillaIntento()
            }
        }
    }

    // MARK: Cargar funciones

    func cargar() async {
        guard let servicio = caja?.servicio else { return }
        if funciones.valor == nil { funciones = .cargando }
        do {
            let lista = try await servicio.funciones()
            funciones = .listo(lista)
            avisoRefresco = nil
            caja?.notarSenal(sinSenal: false)
            reconciliar(lista)
        } catch {
            if esCancelacion(error) { return }
            let mensaje = TaquillaErrores.aviso(error, porOmision: "No pudimos cargar las funciones.")
            let sinSenal = TaquillaErrores.esSinSenal(error)
            caja?.notarSenal(sinSenal: sinSenal)
            if funciones.valor != nil {
                avisoRefresco = mensaje
            } else {
                funciones = .fallo(mensaje: mensaje, sinSenal: sinSenal)
            }
        }
    }

    /// Después de cargar: conserva lo que el cajero ya eligió si sigue vigente; si no, vuelve a la
    /// última función que vendió o a la más próxima.
    private func reconciliar(_ lista: [TaquillaFuncion]) {
        if let id = funcionId, lista.contains(where: { $0.id == id }) {
            if let zona = ofertaId {
                let sigueLibre = funcion?.ofertas.contains(where: { $0.id == zona && !$0.agotada }) ?? false
                if !sigueLibre { ofertaId = nil }
            }
            autoElegirZona()
            cantidad = max(1, min(cantidad, max(1, maxCantidad)))
            ajustarTipos()
            recotizar()
            return
        }
        funcionId = nil
        ofertaId = nil
        tipos = [:]
        cantidad = 1
        var elegida: String? = nil
        if let uid = caja?.usuarioId, let ultima = caja?.almacen.ultimaFuncion(usuarioId: uid) {
            if lista.contains(where: { $0.id == ultima }) { elegida = ultima }
        }
        if elegida == nil { elegida = lista.first?.id }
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
        tipos = [:]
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
        cantidad = max(1, min(cantidad, max(1, maxCantidad)))
        ajustarTipos()
        recotizar()
    }

    func cambiarCantidad(_ nueva: Int) {
        let tope = max(1, maxCantidad)
        let valor = max(1, min(nueva, tope))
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

    // MARK: Total del servidor

    func reintentarCotizacion() {
        recotizar(forzar: true)
    }

    /// Pide el total al servidor con una espera corta (180 ms): si el cajero toca «+» varias veces, solo sale la última.
    private func recotizar(forzar: Bool = false) {
        guard let v = venta, avisoTipos == nil else {
            tareaCotizar?.cancel()
            serieCotizacion += 1
            cotizacion = nil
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
        errorCotizacion = nil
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
            let c = try await servicio.cotizar(eventId: v.eventId, offerId: v.offerId, cantidad: v.cantidad, tipos: v.tipos)
            if serie != serieCotizacion { return }
            cotizacion = c
            claveCotizada = v.firmaCotizacion
            cotizando = false
            caja?.notarSenal(sinSenal: false)
        } catch {
            if serie != serieCotizacion { return }
            cotizando = false
            if esCancelacion(error) { return }
            caja?.notarSenal(sinSenal: TaquillaErrores.esSinSenal(error))
            errorCotizacion = TaquillaErrores.aviso(error, porOmision: "No pudimos calcular el total.")
        }
    }

    // MARK: Cobrar

    /// Envía el cobro. `pin` solo se usa en cortesías y nunca se guarda en ningún lado.
    func cobrar(recibidoTexto: String, pin: String, motivo: String) async {
        if cobrando || cobrado != nil { return }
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
        var recibido: Double? = nil
        var cambio: Double? = nil
        if venta.metodo == .efectivo {
            let c = TaquillaDinero.calcularCambio(total: cotizada.total, recibidoTexto: recibidoTexto)
            if !c.suficiente {
                avisoCobro = "El efectivo no alcanza: faltan \(Formato.moneda(c.falta))."
                return
            }
            recibido = c.recibido
            cambio = c.cambio
        }
        let pinLimpio = pin.trimmingCharacters(in: .whitespacesAndNewlines)
        if venta.metodo == .cortesia && pinLimpio.isEmpty {
            avisoCobro = "Escribe el PIN de gerente para dar una cortesía."
            return
        }

        cobrando = true
        avisoCobro = nil
        pinFallo = .ninguno
        defer { cobrando = false }

        let clientSaleId = intento.id(para: venta.firma)
        guardarIntento()
        let cuerpo = TaquillaCuerpos.cobro(
            terminalId: terminal.id,
            sessionId: turno.sessionId,
            cajeroId: uid,
            venta: venta,
            clientSaleId: clientSaleId,
            recibido: recibido,
            cambio: cambio,
            comprador: comprador,
            pin: pinLimpio.isEmpty ? nil : pinLimpio,
            motivo: motivo
        )
        do {
            let resultado = try await servicio.cobrar(cuerpo)
            intento.terminar()
            guardarIntento()
            cobrado = resultado
            caja.notarSenal(sinSenal: false)
            prepararCierreDeVenta(resultado: resultado, cotizada: cotizada, venta: venta, recibidoTexto: recibidoTexto)
            Haptica.exito()
        } catch {
            manejarFalloDeCobro(error, caja: caja)
        }
    }

    /// Cambio que se entrega y aviso si el total final no es el que se cotizó.
    private func prepararCierreDeVenta(resultado: TaquillaCobro, cotizada: TaquillaCotizacion, venta: TaquillaVenta, recibidoTexto: String) {
        let totalFinal: Double = resultado.total > 0 ? resultado.total : cotizada.total
        totalCobrado = totalFinal
        if venta.metodo == .efectivo {
            let c = TaquillaDinero.calcularCambio(total: totalFinal, recibidoTexto: recibidoTexto)
            cambioEntregado = c.cambio
        } else {
            cambioEntregado = nil
        }
        if venta.metodo != .cortesia && abs(totalFinal - cotizada.total) > 0.009 {
            avisoTotal = "El total final fue \(Formato.moneda(totalFinal)) y no \(Formato.moneda(cotizada.total)). Revisa el cambio."
        } else {
            avisoTotal = nil
        }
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
                avisoCobro = "PIN de gerente incorrecto. Pídelo al gerente e inténtalo otra vez."
            } else {
                avisoCobro = TaquillaErrores.aviso(error, porOmision: "La organización no tiene PIN de gerente configurado.")
            }
            Haptica.error()
            return
        }
        if TaquillaErrores.turnoNoExiste(error) {
            caja.olvidarTurno()
            intento.cancelar()
            guardarIntento()
            avisoCobro = "Tu turno ya no existe en el servidor. Abre la caja otra vez y repite la venta."
            Haptica.error()
            return
        }
        if TaquillaErrores.esIncierto(error) {
            intento.marcarIncierto()
            guardarIntento()
            let sinSenal = TaquillaErrores.esSinSenal(error)
            caja.notarSenal(sinSenal: sinSenal)
            let causa = sinSenal ? "Sin señal. " : "El servidor no contestó bien. "
            avisoCobro = causa + "No sabemos si llegó el cobro: toca «Cobrar» otra vez, no se cobra doble."
        } else {
            avisoCobro = TaquillaErrores.aviso(error, porOmision: "No se pudo cobrar. Revisa e inténtalo de nuevo.")
        }
        Haptica.error()
    }

    private func guardarIntento() {
        guard let caja = self.caja, let uid = caja.usuarioId else { return }
        caja.almacen.guardarIntento(intento, usuarioId: uid)
    }

    // MARK: Cerrar la hoja de cobro

    /// La persona canceló antes de cobrar. Si el último envío quedó sin confirmar, el identificador
    /// se conserva: repetir la misma venta no cobra doble.
    func cancelarCobro() {
        intento.cancelar()
        guardarIntento()
        avisoCobro = nil
        pinFallo = .ninguno
    }

    /// Se cerró la hoja de cobro: si ya se cobró, empieza otra venta; si no, se cancela el intento.
    func alCerrarCobro() {
        if cobrado != nil {
            nuevaVenta()
        } else {
            cancelarCobro()
        }
    }

    func nuevaVenta() {
        cobrado = nil
        cambioEntregado = nil
        totalCobrado = 0
        avisoTotal = nil
        avisoCobro = nil
        pinFallo = .ninguno
        cantidad = 1
        tipos = [:]
        comprador = TaquillaComprador()
        metodo = .efectivo
        recotizar(forzar: true)
        Task { await cargar() }
    }
}
