import Foundation
import Observation

/// Lista de eventos del promotor (`GET promoter/events`) y cuál está abierto.
///
/// El evento elegido lo comparten Ventas y Entradas. Se recuerda en UserDefaults con la clave
/// `PromotorAjustes.claveEvento` (el id de un evento no es secreto). Si solo hay un evento, se elige solo; si el
/// guardado ya no está en la lista (le quitaron el acceso), se abre el próximo.
@MainActor
@Observable
final class PromotorEventosModelo {

    var estado: EstadoCarga<[PromotorEvento]> = .inicial
    /// Evento abierto ahora. Nunca queda apuntando a uno que no está en la lista.
    private(set) var elegidoId: String?
    /// El servidor dijo 403: la cuenta no puede usar el portal (por ejemplo, un gerente de recinto).
    private(set) var sinPermiso = false
    /// Error al refrescar cuando ya había eventos a la vista (se conservan los que había).
    private(set) var aviso: String?

    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var guardadoId: String?

    init(defaults: UserDefaults = .standard) {
        let guardado = defaults.string(forKey: PromotorAjustes.claveEvento)
        self.defaults = defaults
        self.guardadoId = guardado
        self.elegidoId = guardado
    }

    /// El evento abierto, ya buscado en la lista cargada.
    var actual: PromotorEvento? {
        guard let lista = estado.valor, let id = elegidoId else { return nil }
        return lista.first(where: { $0.id == id })
    }

    func cargar(api: ApiClient) async {
        if estado.valor == nil { estado = .cargando }
        do {
            let respuesta = try await api.get(PromotorRutas.eventos, como: PromotorListaEventos.self)
            aplicar(respuesta.eventos)
        } catch {
            if esCancelacion(error) { return }
            sinPermiso = (error as? ApiError)?.esSinPermiso ?? false
            if estado.valor != nil {
                aviso = mensajeDe(error)
            } else {
                estado = .desde(error)
            }
        }
    }

    /// Carga y repite cada `PromotorAjustes.segundosRefrescoEventos` segundos. Se corta sola cuando la tarea se cancela
    /// (la app pasa a segundo plano o la pantalla sale).
    func vigilar(api: ApiClient) async {
        await cargar(api: api)
        while !Task.isCancelled {
            do {
                try await Task.sleep(nanoseconds: UInt64(PromotorAjustes.segundosRefrescoEventos) * 1_000_000_000)
            } catch {
                return
            }
            await cargar(api: api)
        }
    }

    /// Pone la lista y resuelve qué evento queda abierto.
    func aplicar(_ lista: [PromotorEvento], ahora: Date = Date()) {
        sinPermiso = false
        aviso = nil
        estado = .listo(lista)
        elegidoId = PromotorSeleccion.eventoActual(lista: lista, elegido: elegidoId, ahora: ahora)?.id
    }

    /// La persona eligió un evento: se recuerda para la próxima vez.
    func elegir(_ id: String) {
        elegidoId = id
        guardadoId = id
        defaults.set(id, forKey: PromotorAjustes.claveEvento)
    }
}

/// Resumen del evento abierto (`GET promoter/events/:id/summary`), compartido por Ventas y Entradas.
///
/// Si ya había datos y el refresco falla, se dejan los datos y se enseña un aviso (`aviso`); solo el primer arranque
/// de un evento enseña girador o error a pantalla completa.
@MainActor
@Observable
final class PromotorResumenModelo {

    var estado: EstadoCarga<PromotorResumen> = .inicial
    /// Evento al que pertenece `estado`. Las pantallas lo comparan con el evento abierto para no enseñar datos de otro.
    private(set) var eventoId: String?
    /// Cuándo llegó el último resumen bueno.
    private(set) var actualizado: Date?
    private(set) var aviso: String?
    /// Hay una petición en curso (para el girador pequeño junto a «Actualizado hace…»).
    private(set) var refrescando = false

    @ObservationIgnored private var enCurso = 0

    func cargar(api: ApiClient, eventoId: String) async {
        if self.eventoId != eventoId {
            // Otro evento: no se enseñan los números del anterior ni un momento.
            self.eventoId = eventoId
            estado = .cargando
            actualizado = nil
            aviso = nil
        } else if estado.valor == nil {
            estado = .cargando
        }
        enCurso += 1
        refrescando = true
        defer {
            enCurso -= 1
            refrescando = enCurso > 0
        }
        do {
            let resumen = try await api.get(PromotorRutas.resumen(eventoId), como: PromotorResumen.self)
            // Si la persona cambió de evento mientras llegaba la respuesta, se descarta.
            guard self.eventoId == eventoId else { return }
            estado = .listo(resumen)
            actualizado = Date()
            aviso = nil
        } catch {
            if esCancelacion(error) { return }
            guard self.eventoId == eventoId else { return }
            if estado.valor != nil {
                aviso = mensajeDe(error)
            } else {
                estado = .desde(error)
            }
        }
    }

    /// Carga y repite cada `PromotorAjustes.segundosRefresco` segundos. Se corta sola cuando la tarea se cancela
    /// (la pestaña sale de pantalla o la app pasa a segundo plano).
    func vigilar(api: ApiClient, eventoId: String) async {
        if !esReciente(eventoId: eventoId) {
            await cargar(api: api, eventoId: eventoId)
        }
        while !Task.isCancelled {
            do {
                try await Task.sleep(nanoseconds: UInt64(PromotorAjustes.segundosRefresco) * 1_000_000_000)
            } catch {
                return
            }
            await cargar(api: api, eventoId: eventoId)
        }
    }

    private func esReciente(eventoId: String) -> Bool {
        guard self.eventoId == eventoId, estado.valor != nil, let ultimo = actualizado else { return false }
        return Date().timeIntervalSince(ultimo) < PromotorAjustes.segundosFrescura
    }
}
