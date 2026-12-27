import Observation
import SwiftUI

/// T7 · El plano de asientos de la venta.
///
/// Lee el plano del evento y el estado de cada asiento con la sesión del cajero y deja lo que el plano del comprador
/// (`UI/Comprador/Mapa`) necesita para dibujarse: `MapaUi`, las zonas unidas a las ofertas, el pincel y la selección. El dibujo, los gestos
/// y la tarjeta de la zona son los del comprador; aquí solo vive el estado. Hace lo mismo que `EventoModelo` en la ficha, pero con las
/// zonas de la taquilla (`TaquillaOferta`) y sin fila virtual ni 3D.
///
/// Los asientos NO se apartan al elegirlos: se apartan al abrir el cobro (el apartado de siempre, TQ6-02). Si otro aparato se
/// quedó con uno antes, el cobro lo dice y se vuelve al plano.
@MainActor
@Observable
final class TaquillaAsientosModelo {

    /// El evento cuyo plano está leído (o se está leyendo).
    private(set) var eventId: String = ""
    private(set) var mapaUi = MapaUi()
    private(set) var zonasMapa: MapaZonas?
    private(set) var pintura: PinturaMapa?
    /// El plano tal como llegó del servidor (texto): el visor 3D lo dibuja sin pedirlo otra vez. `nil` si no hay plano.
    private(set) var planoJson: String?
    /// Los asientos tocados en el plano (todos de la misma zona).
    private(set) var asientosElegidos: [AsientoElegido] = []
    /// La zona con la que se trabaja: la de la venta al abrir, y la que se toque después en el plano.
    private(set) var ofertaId: String?
    /// «Centra esta zona y acércate a sus asientos»: cambia cada vez que se pide.
    private(set) var enfoque: EnfoqueMapa?
    /// Lo que se dice cuando el plano no se pudo leer (sin señal o error del servidor); `nil` si todo va bien.
    private(set) var fallo: String?
    /// La tarjeta de la zona tocada y si el plano está acercado: lo comparten el plano y su pie.
    let mapaPanel: EstadoDelMapa = {
        let panel = EstadoDelMapa()
        panel.botonEnLaLista = false
        return panel
    }()

    @ObservationIgnored private var ofertas: [TaquillaOferta] = []
    @ObservationIgnored private var ofertasDelPlano: [Oferta] = []
    @ObservationIgnored private var servicio: TaquillaServicio?
    @ObservationIgnored private var tareaPlano: Task<Void, Never>?
    @ObservationIgnored private var tareaAsientos: Task<Void, Never>?
    @ObservationIgnored private var pedidosDeEnfoque = 0

    /// Lo que sale de leer el plano fuera del hilo principal.
    private struct PlanoListo: @unchecked Sendable {
        let mapa: MapaRecinto
        let zonas: MapaZonas
        let pintura: PinturaMapa
    }

    // MARK: Lo que se ve

    /// El evento no tiene plano (o no se pudo leer): la venta sigue por zona y cantidad.
    var sinPlano: Bool { return mapaUi.fase == .sinMapa }

    var hayPlano: Bool { return mapaUi.fase == .listo && zonasMapa != nil && pintura != nil }

    /// La oferta con la que se trabaja.
    var oferta: TaquillaOferta? {
        guard let id = ofertaId else { return nil }
        return ofertas.first(where: { (o: TaquillaOferta) -> Bool in o.id == id })
    }

    /// Cuántos asientos se pueden elegir: lo que quede libre de la zona, hasta 99.
    var maximoAsientos: Int {
        return TaquillaAsientos.maximo(libres: oferta?.libres)
    }

    // MARK: Abrir

    /// Prepara el plano de `eventId`. Si ya estaba leído (mismo evento), se conserva y solo se vuelven a pedir los estados de los
    /// asientos: pudieron cambiar mientras tanto.
    func abrir(
        eventId nuevo: String,
        ofertas nuevas: [TaquillaOferta],
        ofertaId nueva: String?,
        elegidos: [AsientoElegido],
        servicio: TaquillaServicio
    ) {
        self.servicio = servicio
        self.ofertas = nuevas
        self.ofertaId = nueva
        self.asientosElegidos = SeleccionAsientos.deZona(elegidos, ofertaId: nueva)
        self.fallo = nil
        mapaPanel.pastilla = nil
        let unidas: [Oferta] = nuevas.map { (o: TaquillaOferta) -> Oferta in o.paraElPlano }
        if eventId == nuevo, mapaUi.fase == .listo, let mapa = mapaUi.mapa {
            tareaAsientos?.cancel()
            mapaUi.faseAsientos = .ninguna
            mapaUi.estados = nil
            if unidas != ofertasDelPlano { armarVista(mapa, ofertas: unidas, eventId: nuevo) }
            mostrarLaZonaDeLaVenta()
            return
        }
        leerPlano(eventId: nuevo, ofertas: unidas)
    }

    /// Lo olvida todo (cambió el cajero o terminó la sesión).
    func olvidar() {
        tareaPlano?.cancel()
        tareaAsientos?.cancel()
        eventId = ""
        mapaUi = MapaUi()
        zonasMapa = nil
        pintura = nil
        planoJson = nil
        asientosElegidos = []
        ofertaId = nil
        enfoque = nil
        fallo = nil
        ofertas = []
        ofertasDelPlano = []
        mapaPanel.pastilla = nil
    }

    func reintentar() {
        guard let servicio, !eventId.isEmpty else { return }
        fallo = nil
        leerPlano(eventId: eventId, ofertas: ofertas.map { (o: TaquillaOferta) -> Oferta in o.paraElPlano }, servicio: servicio)
    }

    private func leerPlano(eventId nuevo: String, ofertas unidas: [Oferta], servicio dado: TaquillaServicio? = nil) {
        guard let servicio = dado ?? self.servicio else { return }
        tareaPlano?.cancel()
        tareaAsientos?.cancel()
        eventId = nuevo
        mapaUi = MapaUi(eventId: nuevo, fase: .cargando)
        zonasMapa = nil
        pintura = nil
        planoJson = nil
        tareaPlano = Task { [weak self] in
            do {
                let datos: Data = try await servicio.planoDelEvento(eventId: nuevo)
                let leido: PlanoListo? = await Task.detached(priority: .userInitiated) { () -> PlanoListo? in
                    guard let mapa = parseMapaRecinto(datos: datos) else { return nil }
                    let zonas = ZonasMapa.construir(mapa, ofertas: unidas, paleta: PaletaMapa.oro)
                    return PlanoListo(mapa: mapa, zonas: zonas, pintura: PinturaMapa(mapa: mapa, zonas: zonas))
                }.value
                guard let self, !Task.isCancelled, self.eventId == nuevo else { return }
                if let leido {
                    self.mapaUi = MapaUi(eventId: nuevo, fase: .listo, mapa: leido.mapa)
                    self.zonasMapa = leido.zonas
                    self.pintura = leido.pintura
                    self.planoJson = String(data: datos, encoding: .utf8)
                    self.ofertasDelPlano = unidas
                    self.mostrarLaZonaDeLaVenta()
                } else {
                    self.mapaUi = MapaUi(eventId: nuevo, fase: .sinMapa)
                }
            } catch {
                if esCancelacion(error) || Task.isCancelled { return }
                guard let self, self.eventId == nuevo else { return }
                if let api = error as? ApiError, api.codigo == 404 {
                    // El evento no tiene plano: se vende por zona y cantidad.
                    self.mapaUi = MapaUi(eventId: nuevo, fase: .sinMapa)
                } else {
                    self.fallo = TaquillaErrores.esSinSenal(error) ? TaquillaAsientos.sinSenal : TaquillaAsientos.falloAlLeer
                }
            }
        }
    }

    /// Las ofertas cambiaron (cupo, agotada): las zonas del plano se vuelven a unir a ellas.
    private func armarVista(_ mapa: MapaRecinto, ofertas unidas: [Oferta], eventId nuevo: String) {
        tareaPlano?.cancel()
        tareaPlano = Task { [weak self] in
            let vista: PlanoListo = await Task.detached(priority: .userInitiated) { () -> PlanoListo in
                let zonas = ZonasMapa.construir(mapa, ofertas: unidas, paleta: PaletaMapa.oro)
                return PlanoListo(mapa: mapa, zonas: zonas, pintura: PinturaMapa(mapa: mapa, zonas: zonas))
            }.value
            guard let self, !Task.isCancelled, self.eventId == nuevo else { return }
            self.zonasMapa = vista.zonas
            self.pintura = vista.pintura
            self.ofertasDelPlano = unidas
        }
    }

    // MARK: Asientos

    /// Pide el estado de cada asiento (libre, apartado, ocupado) en páginas de 5,000, solo cuando el plano se acerca lo bastante para
    /// verlos. Sin señal queda `.sinSenal` y el plano de zonas sigue sirviendo.
    func cargarAsientos(forzar: Bool = false) {
        guard mapaUi.fase == .listo, let mapa = mapaUi.mapa, mapa.tieneAsientos, let servicio else { return }
        if !forzar && (mapaUi.faseAsientos == .cargando || mapaUi.faseAsientos == .lista) { return }
        let nuevo: String = mapaUi.eventId
        tareaAsientos?.cancel()
        mapaUi.faseAsientos = .cargando
        tareaAsientos = Task { [weak self] in
            do {
                var todos: [String: EstadoAsiento] = [:]
                var cursor: String?
                var paginas = 0
                repeat {
                    let pagina = try await servicio.paginaDeAsientos(eventId: nuevo, cursor: cursor)
                    for (id, estado) in pagina.estados { todos[id] = estado }
                    cursor = pagina.siguiente
                    paginas += 1
                    if cursor != nil { try await Task.sleep(nanoseconds: 125_000_000) }
                } while cursor != nil && paginas < 30
                let porId: [String: EstadoAsiento] = todos
                let estados: EstadosAsientos = await Task.detached(priority: .userInitiated) { () -> EstadosAsientos in
                    EstadosAsientos(mapa: mapa, porId: porId)
                }.value
                guard let self, !Task.isCancelled, self.mapaUi.eventId == nuevo else { return }
                self.mapaUi.estados = estados
                self.mapaUi.faseAsientos = .lista
                self.soltarAsientosNoLibres(estados)
            } catch {
                if esCancelacion(error) || Task.isCancelled { return }
                guard let self, self.mapaUi.eventId == nuevo else { return }
                self.mapaUi.faseAsientos = .sinSenal
            }
        }
    }

    /// Un asiento que otro aparato ya apartó o vendió sale de la selección en cuanto se sabe.
    private func soltarAsientosNoLibres(_ estados: EstadosAsientos) {
        if asientosElegidos.isEmpty { return }
        let libres: [AsientoElegido] = asientosElegidos.filter { (a: AsientoElegido) -> Bool in
            estados.porId[a.id] == .some(.disponible)
        }
        if libres.count != asientosElegidos.count { asientosElegidos = libres }
    }

    /// Acerca el plano a los asientos de la zona de la venta (el mismo camino que «Elegir asientos» de la tarjeta de la zona).
    func acercarALaZona() {
        guard let id = ofertaId, zonasMapa?.indiceDeOferta(id) != nil else { return }
        pedidosDeEnfoque += 1
        enfoque = EnfoqueMapa(ofertaId: id, n: pedidosDeEnfoque, asientos: true)
    }

    /// El plano abre completo, pero con la tarjeta de la zona de la venta ya puesta: su botón «Elegir asientos» acerca a las filas con
    /// un toque, sin volver a buscar en el plano la zona que ya se eligió.
    private func mostrarLaZonaDeLaVenta() {
        guard let id = ofertaId, let i = zonasMapa?.indiceDeOferta(id) else { return }
        mapaPanel.pastilla = EstadoPastilla(zona: i)
    }

    // MARK: Lo que pasa en el plano

    /// La zona se tocó en el plano: pasa a ser la de la venta y los asientos de otra zona se sueltan.
    func elegirDelMapa(_ zona: ZonaMapa) {
        guard let oferta = zona.oferta else { return }
        ofertaId = oferta.id
        asientosElegidos = SeleccionAsientos.deZona(asientosElegidos, ofertaId: oferta.id)
    }

    /// Una zona AGOTADA se tocó en el plano: la tarjeta dice «Agotada» y no queda nada elegido en otra zona.
    func soltarPorAgotada(_ zona: ZonaMapa) {
        guard zona.oferta != nil, zona.agotada else { return }
        asientosElegidos = []
    }

    /// Los asientos tocados en el plano; si son de otra zona, esa zona pasa a ser la de la venta.
    func elegirAsientos(_ lista: [AsientoElegido], zona: ZonaMapa) {
        asientosElegidos = lista
        if let oferta = zona.oferta { ofertaId = oferta.id }
    }

    func quitarTodos() {
        asientosElegidos = []
    }
}
