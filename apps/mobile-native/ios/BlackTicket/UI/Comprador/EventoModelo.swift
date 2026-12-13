import Observation
import SwiftUI

/// En qué punto está la persona frente a la fila virtual del evento.
enum EventoFase: Equatable {
    /// Sin fila, o ya admitida: puede apartar.
    case libre
    /// Entrando a la fila.
    case entrando
    /// Esperando su turno.
    case enFila(EstadoFila)
    /// No se pudo entrar a la fila ni consultarla.
    case fallo(mensaje: String, sinSenal: Bool)
}

/// Ficha del evento: carga, zonas, fila virtual y apartado de lugares.
/// Port de Android: `cargarEvento`, `apartar` y `sondearFila` de `MainActivity.kt`.
@MainActor
@Observable
final class EventoModelo {

    let slug: String
    let ofertaSugerida: String?

    private(set) var estado: EstadoCarga<EventoCatalogo> = .inicial
    /// Aviso cuando falló un refresco pero la ficha ya estaba en pantalla.
    private(set) var avisoRefresco: String?

    // Lo que elige la persona
    var ofertaId: String?
    var cantidad = 1
    var codigo = ""
    var mejorLugar = true

    // Fila virtual
    private(set) var fila: EventoFase = .libre
    /// El evento tiene fila virtual (aunque ya se haya admitido).
    private(set) var conFila = false
    private(set) var avisoFila: String?

    // Apartado
    private(set) var apartando = false
    private(set) var errorApartar: String?
    private(set) var apartado: CompraApartado?
    /// Al ponerlo, la ficha empuja la pantalla de pago.
    var irAPago: CompraApartado?
    private(set) var avisoVencido: String?

    @ObservationIgnored private var cargandoEvento = false

    init(slug: String, ofertaSugerida: String? = nil) {
        self.slug = slug
        self.ofertaSugerida = ofertaSugerida
    }

    // MARK: Lo que se ve

    var evento: EventoCatalogo? { estado.valor }

    var ofertaElegida: Oferta? {
        guard let evento = estado.valor, let id = ofertaId else { return nil }
        return evento.offers.first(where: { (o: Oferta) -> Bool in o.id == id })
    }

    /// El sondeo de la fila corre solo mientras se espera turno.
    var sondeoActivo: Bool {
        if case .enFila = fila { return true }
        return false
    }

    var puedeApartar: Bool {
        guard case .libre = fila else { return false }
        guard ofertaElegida != nil, !apartando, apartado == nil else { return false }
        if let evento = estado.valor, CompraZonas.ventaAunNoAbre(evento) { return false }
        return true
    }

    // MARK: Cargar

    func cargarSiHaceFalta(api: ApiComprador) async {
        if estado.valor == nil { await cargar(api: api) }
    }

    func cargar(api: ApiComprador) async {
        if cargandoEvento { return }
        cargandoEvento = true
        defer { cargandoEvento = false }
        if estado.valor == nil { estado = .cargando }
        do {
            let ficha = try await api.evento(slug: slug)
            estado = .listo(ficha)
            avisoRefresco = nil
            acomodarSeleccion(ficha)
            await prepararFila(evento: ficha, api: api)
        } catch {
            if esCancelacion(error) { return }
            if estado.valor == nil {
                estado = .desde(error)
            } else {
                avisoRefresco = mensajeDe(error)
            }
        }
    }

    private func acomodarSeleccion(_ ficha: EventoCatalogo) {
        let sigueVigente: Bool = ficha.offers.contains { (o: Oferta) -> Bool in
            o.id == ofertaId && !o.agotada
        }
        if !sigueVigente {
            ofertaId = CompraZonas.porOmision(ficha, sugerida: ofertaSugerida)?.id
        }
        cantidad = CompraZonas.ajustarCantidad(cantidad, oferta: ofertaElegida)
    }

    // MARK: Zonas y cantidad

    func elegirOferta(_ id: String) {
        ofertaId = id
        cantidad = CompraZonas.ajustarCantidad(cantidad, oferta: ofertaElegida)
        errorApartar = nil
    }

    func cambiarCantidad(_ delta: Int) {
        cantidad = CompraZonas.ajustarCantidad(cantidad + delta, oferta: ofertaElegida)
        errorApartar = nil
    }

    // MARK: Fila virtual

    private func prepararFila(evento: EventoCatalogo, api: ApiComprador) async {
        let config: SalaEsperaConfig? = try? await api.salaEspera(eventId: evento.id)
        guard config?.enabled == true else {
            conFila = false
            fila = .libre
            return
        }
        conFila = true
        let previa = fila
        fila = .entrando
        do {
            let invitado = try await api.asegurarSesionInvitado()
            if api.tienePaseDeFila(eventId: evento.id) {
                let guardada: EstadoFila? = try? await api.estadoDeFila(eventId: evento.id, sessionId: invitado)
                if let guardada, CompraFila.puedeApartar(guardada) {
                    fila = .libre
                    return
                }
            }
            let situacion = try await api.unirseAFila(eventId: evento.id, sessionId: invitado)
            fila = CompraFila.puedeApartar(situacion) ? .libre : .enFila(situacion)
        } catch {
            if esCancelacion(error) {
                fila = previa
                return
            }
            fila = .fallo(mensaje: mensajeDe(error), sinSenal: (error as? ApiError)?.esSinSenal ?? false)
        }
    }

    /// Pregunta por el lugar en la fila cada 2.5 s hasta que la admitan. Se cancela al salir de la pantalla.
    func sondear(api: ApiComprador) async {
        guard let ficha = estado.valor else { return }
        var fallosSeguidos = 0
        while !Task.isCancelled {
            guard case .enFila = fila else { return }
            do {
                try await Task.sleep(nanoseconds: 2_500_000_000)
            } catch {
                return
            }
            do {
                let invitado = try await api.asegurarSesionInvitado()
                let situacion = try await api.estadoDeFila(eventId: ficha.id, sessionId: invitado)
                if Task.isCancelled { return }
                fallosSeguidos = 0
                avisoFila = nil
                if CompraFila.puedeApartar(situacion) {
                    fila = .libre
                    Haptica.exito()
                    return
                }
                fila = .enFila(situacion)
            } catch {
                if esCancelacion(error) || Task.isCancelled { return }
                fallosSeguidos += 1
                let sinSenal = (error as? ApiError)?.esSinSenal ?? false
                avisoFila = sinSenal ? "Sin señal. Seguimos intentando…" : mensajeDe(error)
                if fallosSeguidos >= 6 {
                    fila = .fallo(mensaje: mensajeDe(error), sinSenal: sinSenal)
                    return
                }
            }
        }
    }

    // MARK: Apartar

    func apartar(api: ApiComprador) async {
        guard puedeApartar, let ficha = estado.valor, let zona = ofertaElegida else { return }
        apartando = true
        errorApartar = nil
        avisoVencido = nil
        defer { apartando = false }
        do {
            let codigoLimpio = codigo.trimmingCharacters(in: .whitespacesAndNewlines)
            let resultado = try await api.apartarConReto(
                eventId: ficha.id,
                offerId: zona.id,
                cantidad: cantidad,
                codigoAcceso: codigoLimpio.isEmpty ? nil : codigoLimpio,
                mejorLugar: mejorLugar
            )
            if resultado.holdIds.isEmpty {
                errorApartar = "No pudimos apartar tus lugares. Inténtalo de nuevo."
                Haptica.error()
                return
            }
            let config = await api.configPago(eventId: ficha.id)
            let nuevo = CompraApartado(
                evento: ficha,
                oferta: zona,
                cantidad: resultado.holdIds.count,
                holdIds: resultado.holdIds,
                expiresAt: resultado.expiresAt,
                etiquetasLugares: resultado.seatLabels,
                config: config
            )
            apartado = nuevo
            irAPago = nuevo
            Haptica.toque(.medium)
        } catch {
            if esCancelacion(error) { return }
            errorApartar = CompraTextos.errorAlApartar(error)
            Haptica.error()
        }
    }

    func continuarAlPago() {
        guard let actual = apartado else { return }
        if CompraReloj.haVencido(CompraReloj.segundosRestantes(expiraEn: actual.expiresAt)) {
            apartadoVencido()
            return
        }
        irAPago = actual
    }

    /// Suelta el apartado de la pantalla; los lugares se liberan solos cuando vence el tiempo.
    func olvidarApartado() {
        apartado = nil
        irAPago = nil
    }

    func apartadoVencido() {
        apartado = nil
        irAPago = nil
        avisoVencido = "El apartado venció. Elige tus lugares otra vez."
    }

    /// Ya existe la orden: los lugares apartados pasaron a ella y la ficha no los vuelve a ofrecer.
    /// La pantalla de pago se queda abierta hasta que la persona la cierre.
    func apartadoConsumido() {
        apartado = nil
    }

    /// Se terminó el pago: la ficha se queda limpia y la pantalla de pago se cierra.
    func pagoTerminado() {
        apartado = nil
        irAPago = nil
        errorApartar = nil
    }

    /// Revisa cada segundo si venció el apartado cuando la persona está en la ficha.
    func vigilarApartado() async {
        while !Task.isCancelled {
            guard let actual = apartado else { return }
            if irAPago == nil, CompraReloj.haVencido(CompraReloj.segundosRestantes(expiraEn: actual.expiresAt)) {
                apartadoVencido()
                return
            }
            do {
                try await Task.sleep(nanoseconds: 1_000_000_000)
            } catch {
                return
            }
        }
    }
}
