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
    /// Cuántos boletos se ofrecieron en el aviso de la lista de espera: se eligen junto con la zona ofrecida.
    let cantidadSugerida: Int?

    private(set) var estado: EstadoCarga<EventoCatalogo> = .inicial
    /// Aviso cuando falló un refresco pero la ficha ya estaba en pantalla.
    private(set) var avisoRefresco: String?

    // Lo que elige la persona
    var ofertaId: String?
    var cantidad = 1
    var codigo = ""
    var mejorLugar = true
    /// La persona acaba de apuntarse a la lista de espera desde esta ficha (la hoja de «Avisarme» terminó bien). Solo vive mientras la
    /// ficha está abierta: el API no dice si una persona ya estaba en la lista.
    var apuntadoEnLaLista = false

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
    /// «Mejor lugar» sin lugares juntos: los lugares están apartados pero todavía no se manda a pagar; la hoja del aviso espera la
    /// decisión («Continuar» o «Buscar otra zona»). Cambiar zona o cantidad, o salir de la ficha, los suelta.
    var sinJuntos: SinJuntos?
    /// Sube cada vez que «Buscar otra zona» termina de cerrar su hoja: la ficha lleva a la persona a la lista de zonas (o al mapa).
    private(set) var pulsoOtraZona = 0
    /// Lo que se eligió en la hoja del aviso; la ficha lo atiende cuando la hoja termina de cerrarse (`atenderDecisionDelAviso`), para
    /// no empujar el pago ni abrir otra pantalla mientras la hoja todavía se está yendo.
    @ObservationIgnored private var decisionDelAviso: (decision: DecisionSinJuntos, apartado: CompraApartado)?

    // Mapa del recinto (capataz §2o). El dibujo y los gestos viven en `UI/Comprador/Mapa`; aquí solo el estado.
    /// El mapa leído de la ficha y los estados de sus asientos (estos se piden al acercar el mapa).
    private(set) var mapaUi = MapaUi()
    /// Las zonas del mapa unidas a las ofertas del evento (`section.slug == offer.zone`).
    private(set) var zonasMapa: MapaZonas?
    /// El pincel del mapa: rutas y letreros ya armados, para que cada cuadro solo pinte.
    private(set) var pintura: PinturaMapa?
    /// Asientos que la persona tocó en el mapa (todos de la misma zona).
    private(set) var asientosElegidos: [AsientoElegido] = []
    /// «Centra esta zona»: cambia cada vez que la zona se elige desde la lista.
    private(set) var enfoque: EnfoqueMapa?
    /// Nombre de la última zona agotada que se tocó; solo cuenta mientras no hay zona elegida (`zonaAgotadaTocada`).
    private var ultimaAgotadaTocada: String?
    /// Sube cuando la zona elegida cambió por un toque en el mapa (no en la lista): en dos paneles, la lista se desplaza.
    private(set) var eleccionDelMapa = 0
    /// Sube cada vez que un toque en el mapa abre la hoja de la zona (o del asiento): la ficha la trae a la vista.
    private(set) var aperturasDeHoja = 0
    /// La tarjeta de la zona tocada y si el mapa está acercado: lo comparten el plano y la ficha (la tarjeta puede ir fuera del
    /// plano, MAPA-R6-01). Una clase aparte: la cámara y la tarjeta no vuelven a armar toda la ficha.
    let mapaPanel = EstadoDelMapa()
    /// El visor 3D de la ficha (Plano · 3D): se arma solo cuando la persona lo abre. Ver `Mapa3DFicha.swift`.
    let vista3D = Vista3DDeFicha()

    @ObservationIgnored private var cargandoEvento = false
    /// Una llave de idempotencia por intento de apartar (ver `LlaveDeApartado`).
    @ObservationIgnored private var llaveDeApartado = LlaveDeApartado()
    @ObservationIgnored private var pedidosDeEnfoque = 0
    @ObservationIgnored private var tareaMapa: Task<Void, Never>?
    @ObservationIgnored private var tareaAsientos: Task<Void, Never>?
    /// Las ofertas con las que se armaron las zonas del mapa: si cambian (pago, refresco), se vuelven a unir.
    @ObservationIgnored private var ofertasDelMapa: [Oferta] = []
    /// El API de la última carga: sirve para volver a leer los asientos sin que la pantalla lo pida.
    @ObservationIgnored private var apiVigente: ApiComprador?
    /// Los «ese apartado no es tuyo» de esta ficha: al segundo se vuelve aquí con los lugares ya sueltos.
    let rechazos = RechazosDeApartado()

    init(slug: String, ofertaSugerida: String? = nil, cantidadSugerida: Int? = nil) {
        self.slug = slug
        self.ofertaSugerida = ofertaSugerida
        self.cantidadSugerida = cantidadSugerida
    }

    // MARK: Lo que se ve

    var evento: EventoCatalogo? { estado.valor }

    /// La zona AGOTADA que la persona acaba de tocar en el mapa (nombre), mientras no haya otra elegida: la barra de compra la nombra.
    var zonaAgotadaTocada: String? { ofertaId == nil ? ultimaAgotadaTocada : nil }

    var ofertaElegida: Oferta? {
        guard let evento = estado.valor, let id = ofertaId else { return nil }
        return evento.offers.first(where: { (o: Oferta) -> Bool in o.id == id })
    }

    /// El sondeo de la fila corre solo mientras se espera turno.
    var sondeoActivo: Bool {
        if case .enFila = fila { return true }
        return false
    }

    /// Con asientos elegidos en el mapa, la cantidad es la de asientos; si no, la del contador.
    var cantidadEfectiva: Int {
        asientosElegidos.isEmpty ? cantidad : asientosElegidos.count
    }

    /// Tope de asientos (y de boletos) de la zona elegida.
    var maximoAsientos: Int {
        CompraZonas.maximoCantidad(ofertaElegida)
    }

    /// La zona elegida tiene asientos numerados que se pueden tocar en el mapa.
    var zonaElegidaTieneAsientos: Bool {
        guard let id = ofertaId, let zonas = zonasMapa, let i = zonas.indiceDeOferta(id), i < zonas.zonas.count else { return false }
        let z: ZonaMapa = zonas.zonas[i]
        return z.elegible && z.seccion.tieneAsientos
    }

    /// Hay zonas con asientos numerados que se pueden elegir: la ficha lo avisa.
    var hayAsientosEnMapa: Bool {
        guard let zonas = zonasMapa else { return false }
        return zonas.zonas.contains { (z: ZonaMapa) -> Bool in z.elegible && z.seccion.tieneAsientos }
    }

    var puedeApartar: Bool {
        guard case .libre = fila else { return false }
        guard ofertaElegida != nil, !apartando, apartado == nil else { return false }
        if let evento = estado.valor, CompraZonas.ventaAunNoAbre(evento) || evento.cancelado { return false }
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
        apiVigente = api
        do {
            let (ficha, datosDelMapa) = try await api.eventoConMapa(slug: slug)
            // El mapa se prepara antes de enseñar la ficha: así nunca se ve un esqueleto de un evento sin mapa.
            prepararMapa(evento: ficha, datos: datosDelMapa)
            vista3D.recordar(evento: datosDelMapa, eventId: ficha.id)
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
            // La primera vez (o si la zona elegida se agotó): la zona ofrecida por la lista de espera con sus boletos; si no
            // hay aviso, NINGUNA zona (capataz r3, MAPA-R3-03): antes arrancaba en la primera disponible y «Comprar» ya
            // estaba activo, o sea que se podía pagar sin haber visto dónde sentarse. La barra dice «Elige una zona».
            let inicial = EsperaComprador.seleccionAlEntrar(
                evento: ficha, ofertaSugerida: ofertaSugerida, cantidadSugerida: cantidadSugerida
            )
            ofertaId = inicial.oferta?.id
            if ofertaSugerida != nil, inicial.oferta?.id == ofertaSugerida, cantidadSugerida != nil {
                cantidad = inicial.cantidad
            }
        }
        cantidad = CompraZonas.ajustarCantidad(cantidad, oferta: ofertaElegida)
    }

    // MARK: Zonas y cantidad

    /// La zona se eligió en la lista: se centra en el mapa y los asientos de otra zona se sueltan.
    func elegirOferta(_ id: String) {
        liberarSinJuntosSiHay()
        ofertaId = id
        cantidad = CompraZonas.ajustarCantidad(cantidad, oferta: ofertaElegida)
        asientosElegidos = SeleccionAsientos.deZona(asientosElegidos, ofertaId: id)
        pedidosDeEnfoque += 1
        enfoque = EnfoqueMapa(ofertaId: id, n: pedidosDeEnfoque)
        errorApartar = nil
    }

    /// «Elegir asientos» desde la lista (MAPA-R5-02): el mapa se acerca a los asientos de la zona elegida y la ficha lo trae a
    /// la vista. Es el mismo camino que el botón «Elegir asientos» de la tarjeta de la zona en el mapa.
    func pedirAsientosEnElMapa() {
        guard let id = ofertaId else { return }
        pedidosDeEnfoque += 1
        enfoque = EnfoqueMapa(ofertaId: id, n: pedidosDeEnfoque, asientos: true)
        aperturasDeHoja += 1
    }

    /// La zona se tocó en el mapa: ya está centrada, solo se elige (la lista abre su nivel).
    func elegirDelMapa(_ zona: ZonaMapa) {
        guard let oferta = zona.oferta else { return }
        liberarSinJuntosSiHay()
        let cambio: Bool = oferta.id != ofertaId
        ofertaId = oferta.id
        cantidad = CompraZonas.ajustarCantidad(cantidad, oferta: ofertaElegida)
        asientosElegidos = SeleccionAsientos.deZona(asientosElegidos, ofertaId: oferta.id)
        errorApartar = nil
        if cambio { eleccionDelMapa += 1 }
    }

    /// Se tocó una zona AGOTADA en el mapa (MAPA-R4-02): la zona elegida antes y sus asientos se sueltan. La tarjeta dice
    /// «Agotada», la lista no queda marcada en otra zona y la barra de compra vuelve a «Elige una zona»: nunca queda
    /// «Comprar» activo para una zona distinta de la que se tocó. Una zona con lugares no pasa por aquí (`elegirDelMapa`).
    func soltarPorAgotada(_ zona: ZonaMapa) {
        guard zona.oferta != nil, zona.agotada else { return }
        ultimaAgotadaTocada = zona.nombre
        ofertaId = nil
        asientosElegidos = []
        errorApartar = nil
    }

    /// Un toque en el mapa abrió la hoja de una zona: la ficha se desplaza hasta ella.
    func hojaAbierta() { aperturasDeHoja += 1 }

    /// Los asientos tocados en el mapa; si son de otra zona, esa zona pasa a ser la elegida.
    func elegirAsientos(_ lista: [AsientoElegido], zona: ZonaMapa) {
        liberarSinJuntosSiHay()
        asientosElegidos = lista
        if let oferta = zona.oferta, oferta.id != ofertaId {
            ofertaId = oferta.id
            cantidad = CompraZonas.ajustarCantidad(cantidad, oferta: ofertaElegida)
            eleccionDelMapa += 1
        }
        errorApartar = nil
    }

    /// Marca o desmarca un asiento escogido en «Elegir por lista». Devuelve el aviso si ya no caben más (el tope de la zona).
    @discardableResult
    func alternarAsientoDeLista(_ nuevo: AsientoElegido) -> String? {
        guard let zonas = zonasMapa, let i = zonas.indiceDeOferta(nuevo.ofertaId), i < zonas.zonas.count else { return nil }
        let oferta: Oferta? = evento?.offers.first(where: { (o: Oferta) -> Bool in o.id == nuevo.ofertaId })
        let maximo: Int = CompraZonas.maximoCantidad(oferta)
        switch SeleccionAsientos.alternar(asientosElegidos, nuevo: nuevo, maximo: maximo) {
        case .cambio(let lista, _):
            elegirAsientos(lista, zona: zonas.zonas[i])
            Haptica.toque(.light)
            return nil
        case .lleno(let tope):
            return "Máximo \(tope) asientos por compra."
        }
    }

    func quitarAsiento(_ asiento: AsientoElegido) {
        asientosElegidos = asientosElegidos.filter { (a: AsientoElegido) -> Bool in a.id != asiento.id }
        errorApartar = nil
    }

    func quitarTodosLosAsientos() {
        asientosElegidos = []
        errorApartar = nil
    }

    func cambiarCantidad(_ delta: Int) {
        liberarSinJuntosSiHay()
        cantidad = CompraZonas.ajustarCantidad(cantidad + delta, oferta: ofertaElegida)
        errorApartar = nil
    }

    // MARK: Mapa del recinto

    /// Lo que sale de leer el mapa fuera del hilo principal.
    private struct MapaListo: @unchecked Sendable {
        let mapa: MapaRecinto
        let zonas: MapaZonas
        let pintura: PinturaMapa
    }

    /// Lee el mapa que viene en la ficha y lo deja listo para dibujar. Un recinto grande trae 17,600 asientos y hasta
    /// 6 MB: se lee en otro hilo y la ficha ya se ve mientras tanto. Si es el mismo evento y el mapa ya estaba leído
    /// (la ficha se recarga al volver del pago), se conserva y solo se vuelven a pedir los estados de asiento.
    private func prepararMapa(evento: EventoCatalogo, datos: Data?) {
        let eventId: String = evento.id
        tareaAsientos?.cancel()
        if mapaUi.eventId == eventId, mapaUi.fase == .listo {
            let veiaAsientos: Bool = mapaUi.faseAsientos == .lista || mapaUi.faseAsientos == .sinSenal
            mapaUi.faseAsientos = .ninguna
            mapaUi.estados = nil
            if ofertasDelMapa != evento.offers, let mapa = mapaUi.mapa {
                armarVistaDelMapa(mapa, ofertas: evento.offers, eventId: eventId)
            }
            // Los cupos pudieron cambiar mientras la ficha estaba abierta: si ya se veían asientos, se leen otra vez.
            if veiaAsientos, let api = apiVigente { cargarAsientos(api: api, forzar: true) }
            return
        }
        tareaMapa?.cancel()
        guard let datos else {
            // El evento no trae mapa: se dice de una vez, sin esqueleto, y la lista sigue sirviendo.
            mapaUi = MapaUi(eventId: eventId, fase: .sinMapa)
            zonasMapa = nil
            pintura = nil
            ofertasDelMapa = []
            return
        }
        mapaUi = MapaUi(eventId: eventId, fase: .cargando)
        zonasMapa = nil
        pintura = nil
        let ofertas: [Oferta] = evento.offers
        let paleta: [UInt32] = V4Tinte.rampaDelPlano(matiz: evento.artwork?.matiz ?? V4Tinte.matizDeCategoria(evento.category))
        tareaMapa = Task { [weak self] in
            let leido: MapaListo? = await Task.detached(priority: .userInitiated) { () -> MapaListo? in
                guard let mapa = parseMapaDeFicha(datos: datos) else { return nil }
                let zonas = ZonasMapa.construir(mapa, ofertas: ofertas, paleta: paleta)
                return MapaListo(mapa: mapa, zonas: zonas, pintura: PinturaMapa(mapa: mapa, zonas: zonas))
            }.value
            guard let self, !Task.isCancelled, self.mapaUi.eventId == eventId else { return }
            if let leido {
                self.mapaUi = MapaUi(eventId: eventId, fase: .listo, mapa: leido.mapa)
                self.zonasMapa = leido.zonas
                self.pintura = leido.pintura
                self.ofertasDelMapa = ofertas
            } else {
                self.mapaUi = MapaUi(eventId: eventId, fase: .sinMapa)
            }
        }
    }

    /// Las ofertas cambiaron (cupo, agotada, precio): las zonas del mapa se vuelven a unir a ellas.
    private func armarVistaDelMapa(_ mapa: MapaRecinto, ofertas: [Oferta], eventId: String) {
        tareaMapa?.cancel()
        // Las zonas del plano llevan el matiz del evento (el mismo del arte); sin él, el de su categoría (el mismo de la leyenda).
        let paleta: [UInt32] = V4Tinte.rampaDelPlano(matiz: evento?.artwork?.matiz ?? V4Tinte.matizDeCategoria(evento?.category))
        tareaMapa = Task { [weak self] in
            let vista: MapaListo = await Task.detached(priority: .userInitiated) { () -> MapaListo in
                let zonas = ZonasMapa.construir(mapa, ofertas: ofertas, paleta: paleta)
                return MapaListo(mapa: mapa, zonas: zonas, pintura: PinturaMapa(mapa: mapa, zonas: zonas))
            }.value
            guard let self, !Task.isCancelled, self.mapaUi.eventId == eventId else { return }
            self.zonasMapa = vista.zonas
            self.pintura = vista.pintura
            self.ofertasDelMapa = ofertas
        }
    }

    /// Pide el estado de cada asiento (libre, apartado, ocupado) en páginas de 5,000, solo cuando la persona acerca el
    /// mapa. Sin señal queda `.sinSenal` y el mapa de zonas sigue sirviendo.
    func cargarAsientos(api: ApiComprador, forzar: Bool = false) {
        guard mapaUi.fase == .listo, let mapa = mapaUi.mapa, mapa.tieneAsientos else { return }
        if !forzar && (mapaUi.faseAsientos == .cargando || mapaUi.faseAsientos == .lista) { return }
        let eventId: String = mapaUi.eventId
        tareaAsientos?.cancel()
        mapaUi.faseAsientos = .cargando
        tareaAsientos = Task { [weak self] in
            do {
                var todos: [String: EstadoAsiento] = [:]
                var todosAccesibles: Set<String> = []
                var cursor: String?
                var paginas = 0
                repeat {
                    let pagina = try await api.paginaDeAsientos(eventId: eventId, cursor: cursor)
                    for (id, estado) in pagina.estados { todos[id] = estado }
                    todosAccesibles.formUnion(pagina.accesibles)
                    cursor = pagina.siguiente
                    paginas += 1
                    if cursor != nil { try await Task.sleep(nanoseconds: 125_000_000) }
                } while cursor != nil && paginas < 30
                let porId: [String: EstadoAsiento] = todos
                let accesibles: Set<String> = todosAccesibles
                let estados: EstadosAsientos = await Task.detached(priority: .userInitiated) { () -> EstadosAsientos in
                    EstadosAsientos(mapa: mapa, porId: porId, accesibles: accesibles)
                }.value
                guard let self, !Task.isCancelled, self.mapaUi.eventId == eventId else { return }
                self.mapaUi.estados = estados
                self.mapaUi.faseAsientos = .lista
                self.soltarAsientosNoLibres(estados)
            } catch {
                if esCancelacion(error) || Task.isCancelled { return }
                guard let self, self.mapaUi.eventId == eventId else { return }
                self.mapaUi.faseAsientos = .sinSenal
            }
        }
    }

    /// Un asiento que otra persona ya apartó o compró sale de la selección en cuanto se sabe.
    private func soltarAsientosNoLibres(_ estados: EstadosAsientos) {
        if asientosElegidos.isEmpty { return }
        let libres: [AsientoElegido] = asientosElegidos.filter { (a: AsientoElegido) -> Bool in
            estados.porId[a.id] == .some(.disponible)
        }
        if libres.count != asientosElegidos.count { asientosElegidos = libres }
    }

    /// Vuelve a leer los asientos si ya se habían pedido (después de apartar, soltar o pagar cambian).
    private func releerAsientosSiYaSeVeian() {
        guard let api = apiVigente else { return }
        let fase: FaseAsientos = mapaUi.faseAsientos
        if fase == .lista || fase == .sinSenal || fase == .cargando {
            cargarAsientos(api: api, forzar: true)
        }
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
        apiVigente = api
        let codigoLimpio = codigo.trimmingCharacters(in: .whitespacesAndNewlines)
        let idsDeAsientos: [String] = asientosElegidos.map { (a: AsientoElegido) -> String in a.id }
        let conAsientos: Bool = !idsDeAsientos.isEmpty
        let cantidadAlApartar: Int = cantidadEfectiva
        // Una llave por intento: si la respuesta se pierde y se vuelve a tocar «Comprar» con lo mismo, el servidor no aparta dos veces.
        let llave: String = llaveDeApartado.llavePara(
            huella: LlaveDeApartado.calcularHuella(
                eventId: ficha.id, offerId: zona.id, cantidad: cantidadAlApartar, mejorLugar: mejorLugar,
                asientos: idsDeAsientos, codigo: codigoLimpio
            )
        )
        do {
            let resultado = try await api.apartarConReto(
                eventId: ficha.id,
                offerId: zona.id,
                cantidad: cantidadAlApartar,
                codigoAcceso: codigoLimpio.isEmpty ? nil : codigoLimpio,
                mejorLugar: mejorLugar,
                asientos: idsDeAsientos,
                llaveIdempotencia: llave
            )
            // El intento terminó: el siguiente (otros lugares, otra compra idéntica después) lleva llave nueva.
            llaveDeApartado.terminar()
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
                config: config,
                sesionInvitado: resultado.sesionInvitado
            )
            apartado = nuevo
            if CompraJuntos.pedirAviso(together: resultado.together, cantidad: nuevo.cantidad, mejorLugar: mejorLugar && !conAsientos) {
                // No hay lugares juntos: se dice ANTES de pagar. Los lugares quedan apartados (con su cuenta atrás) mientras decide.
                sinJuntos = SinJuntos(apartado: nuevo, lineas: CompraJuntos.lineasDeLugares(resultado.seatLabels))
                Haptica.aviso()
                return
            }
            irAPago = nuevo
            Haptica.toque(.medium)
        } catch {
            if esCancelacion(error) { return }
            // Un 4xx cierra el intento (no se apartó nada); sin señal o un 5xx no se sabe: el reintento lleva la misma llave.
            if let e = error as? ApiError, LlaveDeApartado.cierraElIntento(codigoHttp: e.codigo) { llaveDeApartado.terminar() }
            errorApartar = CompraTextos.errorAlApartar(error, conAsientos: conAsientos)
            if conAsientos, (error as? ApiError)?.codigo == 409 {
                // Alguien se adelantó con uno de los asientos: se vuelven a leer los estados y el mapa lo muestra.
                cargarAsientos(api: api, forzar: true)
            }
            Haptica.error()
        }
    }

    func continuarAlPago() {
        guard let actual = apartado, sinJuntos == nil else { return }
        if CompraReloj.haVencido(CompraReloj.segundosRestantes(expiraEn: actual.expiresAt)) {
            apartadoVencido()
            return
        }
        irAPago = actual
    }

    /// «Continuar» del aviso de lugares no juntos: revisa que el apartado siga vigente y, si sí, lo manda a pagar. Si ya venció no se
    /// manda a pagar un lugar que ya no es suyo.
    func continuarSinJuntos() {
        guard let pendiente = sinJuntos else { return }
        sinJuntos = nil
        if CompraReloj.haVencido(CompraReloj.segundosRestantes(expiraEn: pendiente.apartado.expiresAt)) {
            apartadoVencido()
            return
        }
        decisionDelAviso = (.pagar, pendiente.apartado)
    }

    /// «Buscar otra zona»: suelta los lugares apartados y deja la zona sin elegir; la ficha abre la lista de zonas.
    func buscarOtraZona() {
        guard let pendiente = sinJuntos else { return }
        liberarSinJuntosSiHay()
        ofertaId = nil
        asientosElegidos = []
        errorApartar = nil
        decisionDelAviso = (.otraZona, pendiente.apartado)
    }

    /// La hoja del aviso ya se cerró: «Continuar» manda a pagar y «Buscar otra zona» lo deja a la ficha (que abre la lista de zonas).
    /// Devuelve lo que se eligió, una sola vez.
    @discardableResult
    func atenderDecisionDelAviso() -> DecisionSinJuntos? {
        guard let elegida = decisionDelAviso else { return nil }
        decisionDelAviso = nil
        switch elegida.decision {
        case .pagar: irAPago = elegida.apartado
        case .otraZona: pulsoOtraZona += 1
        }
        return elegida.decision
    }

    /// Quita el aviso y devuelve los lugares apartados a la venta (cambió la zona, la cantidad o se salió de la ficha).
    func liberarSinJuntosSiHay() {
        guard let pendiente = sinJuntos else { return }
        sinJuntos = nil
        if apartado?.id == pendiente.apartado.id { apartado = nil }
        irAPago = nil
        if let api = apiVigente {
            let ids: [String] = pendiente.apartado.holdIds
            let sesion: String? = pendiente.apartado.sesionInvitado
            Task { await api.soltarApartados(ids, sesion: sesion) }
        }
        releerAsientosSiYaSeVeian()
    }

    /// «Elegir otra vez»: los lugares apartados vuelven a la venta (si no, se acumulan hasta el tope de 10 por sesión).
    func olvidarApartado() {
        if let actual = apartado, let api = apiVigente {
            Task {
                await api.soltarApartados(actual.holdIds, sesion: actual.sesionInvitado)
                releerAsientosSiYaSeVeian()
            }
        }
        sinJuntos = nil
        apartado = nil
        irAPago = nil
        asientosElegidos = []
        releerAsientosSiYaSeVeian()
    }

    func apartadoVencido() {
        sinJuntos = nil
        apartado = nil
        irAPago = nil
        asientosElegidos = []
        avisoVencido = "El apartado venció. Elige tus lugares otra vez."
        releerAsientosSiYaSeVeian()
    }

    /// Ya existe la orden: los lugares apartados pasaron a ella y la ficha no los vuelve a ofrecer.
    /// La pantalla de pago se queda abierta hasta que la persona la cierre.
    func apartadoConsumido() {
        apartado = nil
    }

    /// Se terminó el pago: la ficha se queda limpia y la pantalla de pago se cierra.
    func pagoTerminado() {
        sinJuntos = nil
        apartado = nil
        irAPago = nil
        errorApartar = nil
        asientosElegidos = []
        releerAsientosSiYaSeVeian()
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
