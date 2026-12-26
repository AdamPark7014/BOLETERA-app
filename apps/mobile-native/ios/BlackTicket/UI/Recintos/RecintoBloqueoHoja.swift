import SwiftUI

// Bloquear o liberar lugares de UNA zona para UN evento (cortesías, producción, mala vista). El bloqueo es por evento: primero se
// elige el evento, luego las filas. El API lo hace todo o nada: si un lugar ya se vendió, no bloquea ninguno y lo dice.

private struct FilaDeLugares: Identifiable, Hashable {
    let nombre: String
    var ids: [String]
    var id: String { nombre }
}

struct RecintoBloqueoHoja: View {
    enum Modo: String, CaseIterable, Identifiable {
        case bloquear
        case liberar

        var id: String { rawValue }
        var titulo: String { self == .bloquear ? "Bloquear" : "Liberar" }
    }

    /// Los lugares que se pueden bloquear por vez (el API pide una transacción chica).
    private static let maxPorVez = 500
    private static let minMotivo = 8

    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let modelo: RecintoEditorModelo
    let zonaId: String
    let servicio: RecintosServicio

    @State private var eventos: EstadoCarga<[EventoDelRecinto]> = .inicial
    @State private var evento: EventoDelRecinto?
    @State private var bloqueos: [BloqueoLugar] = []
    @State private var cargandoBloqueos = false
    @State private var modo: Modo = .bloquear
    @State private var filas: [FilaDeLugares] = []
    @State private var filasElegidas: Set<String> = []
    @State private var liberables: Set<String> = []
    @State private var categoria: CategoriaBloqueo = .cortesia
    @State private var motivo = ""
    @State private var enviando = false
    @State private var mensaje: MensajeHoja?

    private var zona: SeccionDoc? { modelo.docActual?.seccion(id: zonaId) }
    private var layoutId: String? { modelo.capa?.layoutId }

    var body: some View {
        RecintoHojaMarco(titulo: "Lugares de un evento", subtitulo: zona?.nombre) {
            switch eventos {
            case .inicial, .cargando:
                EstadoCargandoView(texto: "Buscando los eventos del recinto…")
            case .fallo(let m, let sinSenal):
                EstadoErrorView(mensaje: m, sinSenal: sinSenal) { Task { await cargarEventos() } }
            case .listo(let lista):
                if lista.isEmpty {
                    EstadoVacioView(
                        icono: "ph_calendar_blank", titulo: "Este recinto no tiene eventos",
                        detalle: "Los lugares se bloquean por evento. Crea uno y vuelve aquí.", color: piel.bt.text2)
                } else {
                    cuerpo(lista)
                }
            }
        } pie: {
            if evento != nil { botonAccion }
        }
        .task { await cargarEventos() }
        .hojaMensaje($mensaje)
    }

    // MARK: Cuerpo

    @ViewBuilder private func cuerpo(_ lista: [EventoDelRecinto]) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text("Evento").btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
            ForEach(lista) { (e: EventoDelRecinto) in
                Button {
                    evento = e
                    filasElegidas = []
                    liberables = []
                    Task { await cargarBloqueos() }
                } label: {
                    HStack(spacing: Esp.m) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(e.titulo.isEmpty ? "Evento sin título" : e.titulo)
                                .btRol(BtLetra.bodyStrong)
                                .foregroundStyle(piel.bt.text1)
                                .multilineTextAlignment(.leading)
                            Text(Formato.fechaHora(e.fecha)).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
                        }
                        Spacer(minLength: 0)
                        if evento?.id == e.id { IconoBT("ph_check_circle", tam: 22, relleno: true).foregroundStyle(piel.bt.gold) }
                    }
                    .padding(Esp.m)
                    .frame(maxWidth: .infinity, minHeight: BtTamano.fila, alignment: .leading)
                    .background(
                        evento?.id == e.id ? piel.bt.goldWash : piel.bt.surface1,
                        in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
                    .contentShape(Rectangle())
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityAddTraits(evento?.id == e.id ? .isSelected : [])
            }
        }
        if evento != nil {
            Picker("Qué hacer", selection: $modo) {
                ForEach(Modo.allCases) { (m: Modo) in Text(m.titulo).tag(m) }
            }
            .pickerStyle(.segmented)
            .frame(minHeight: BtTamano.tactilMinimo)
            if cargandoBloqueos {
                EstadoCargandoView(texto: "Leyendo los bloqueos…")
            } else if modo == .bloquear {
                seccionBloquear
            } else {
                seccionLiberar
            }
        }
    }

    // MARK: Bloquear

    private var idsDeLaZona: Set<String> {
        Set((zona?.asientos ?? []).map { (a: AsientoDoc) -> String in a.id })
    }

    private var yaBloqueados: Set<String> {
        Set(bloqueos.map { (b: BloqueoLugar) -> String in b.asientoId })
    }

    private var seleccionados: [String] {
        let ya = yaBloqueados
        return filas.filter { (f: FilaDeLugares) -> Bool in filasElegidas.contains(f.nombre) }
            .flatMap { (f: FilaDeLugares) -> [String] in f.ids }
            .filter { (id: String) -> Bool in !ya.contains(id) }
    }

    @ViewBuilder private var seccionBloquear: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            HStack {
                Text("Filas a bloquear").btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
                Spacer(minLength: 0)
                Button(filasElegidas.count == filas.count ? "Ninguna" : "Todas") {
                    filasElegidas = filasElegidas.count == filas.count ? [] : Set(filas.map { (f: FilaDeLugares) -> String in f.nombre })
                }
                .font(BtLetra.bodyStrong.v4Font)
                .foregroundStyle(piel.bt.goldText)
                .frame(minHeight: BtTamano.tactilMinimo)
            }
            if filas.isEmpty {
                Text("Esta zona no tiene butacas guardadas.").btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
            } else {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 64), spacing: Esp.s)], spacing: Esp.s) {
                    ForEach(filas) { (f: FilaDeLugares) in
                        ChipBT(titulo: "\(f.nombre) · \(f.ids.count)", elegido: filasElegidas.contains(f.nombre)) {
                            if filasElegidas.contains(f.nombre) { filasElegidas.remove(f.nombre) } else { filasElegidas.insert(f.nombre) }
                        }
                    }
                }
            }
            resumenSeleccion
            Text("Motivo").btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1).padding(.top, Esp.s)
            categorias
            CampoBT(
                titulo: "Por qué se bloquean", texto: $motivo, marcador: "Cortesías del patrocinador",
                error: motivoError, ayuda: "Mínimo \(Self.minMotivo) letras. Queda en el registro del evento.")
        }
    }

    @ViewBuilder private var resumenSeleccion: some View {
        let n = seleccionados.count
        let ya = yaBloqueados.intersection(idsDeLaZona).count
        VStack(alignment: .leading, spacing: 2) {
            Text(n == 0 ? "Elige las filas" : "\(MotorMapa.numero(n)) \(n == 1 ? "lugar" : "lugares") por bloquear")
                .btRol(BtLetra.callout)
                .foregroundStyle(n > Self.maxPorVez ? piel.bt.danger : piel.bt.text1)
            if ya > 0 {
                Text("\(MotorMapa.numero(ya)) de esta zona ya están bloqueados en este evento.")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.text2)
            }
            if n > Self.maxPorVez {
                Text("Máximo \(Self.maxPorVez) lugares por vez. Quita filas o hazlo en varias veces.")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.danger)
            }
        }
    }

    private var categorias: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: Esp.s) {
                ForEach(CategoriaBloqueo.allCases) { (c: CategoriaBloqueo) in
                    ChipBT(titulo: c.titulo, elegido: c == categoria) { categoria = c }
                }
            }
        }
    }

    private var motivoLimpio: String { motivo.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var motivoError: String? {
        motivo.isEmpty || motivoLimpio.count >= Self.minMotivo ? nil : "Escribe al menos \(Self.minMotivo) letras."
    }

    // MARK: Liberar

    private var bloqueosDeLaZona: [BloqueoLugar] {
        let ids = idsDeLaZona
        return bloqueos.filter { (b: BloqueoLugar) -> Bool in b.seccionId == zonaId || ids.contains(b.asientoId) }
    }

    @ViewBuilder private var seccionLiberar: some View {
        let lista = bloqueosDeLaZona
        VStack(alignment: .leading, spacing: Esp.s) {
            if lista.isEmpty {
                EstadoVacioView(
                    icono: "ph_lock_open", titulo: "Nada bloqueado aquí",
                    detalle: "Esta zona no tiene lugares bloqueados en este evento.", color: piel.bt.text2)
            } else {
                HStack {
                    Text("\(lista.count) \(lista.count == 1 ? "lugar bloqueado" : "lugares bloqueados")")
                        .btRol(BtLetra.bodyStrong)
                        .foregroundStyle(piel.bt.text1)
                    Spacer(minLength: 0)
                    Button(liberables.count == lista.count ? "Ninguno" : "Todos") {
                        liberables = liberables.count == lista.count ? [] : Set(lista.map { (b: BloqueoLugar) -> String in b.id })
                    }
                    .font(BtLetra.bodyStrong.v4Font)
                    .foregroundStyle(piel.bt.goldText)
                    .frame(minHeight: BtTamano.tactilMinimo)
                }
                ForEach(lista.prefix(200)) { (b: BloqueoLugar) in
                    Button {
                        if liberables.contains(b.id) { liberables.remove(b.id) } else { liberables.insert(b.id) }
                    } label: {
                        HStack(spacing: Esp.m) {
                            IconoBT(liberables.contains(b.id) ? "ph_check_square" : "ph_square", tam: 22)
                                .foregroundStyle(liberables.contains(b.id) ? piel.bt.gold : piel.bt.text3)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(b.etiqueta.isEmpty ? "Lugar" : b.etiqueta).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
                                if !b.motivo.isEmpty {
                                    Text(b.motivo).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2).lineLimit(2)
                                }
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(.horizontal, Esp.m)
                        .frame(maxWidth: .infinity, minHeight: BtTamano.fila, alignment: .leading)
                        .background(piel.bt.surface1, in: RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(liberables.contains(b.id) ? .isSelected : [])
                }
                if lista.count > 200 {
                    Text("Se muestran los primeros 200. Libera estos y vuelve a abrir la lista.")
                        .btRol(BtLetra.caption)
                        .foregroundStyle(piel.bt.text2)
                }
                categorias
                CampoBT(
                    titulo: "Por qué se liberan", texto: $motivo, marcador: "Ya no se usan",
                    error: motivoError, ayuda: "Mínimo \(Self.minMotivo) letras.")
            }
        }
    }

    // MARK: Acción

    private var botonAccion: some View {
        let esBloquear = modo == .bloquear
        let cuenta = esBloquear ? seleccionados.count : liberables.count
        let valido = cuenta > 0 && cuenta <= (esBloquear ? Self.maxPorVez : 1000) && motivoLimpio.count >= Self.minMotivo && !cargandoBloqueos
        let titulo = cuenta == 0
            ? (esBloquear ? "Elige filas" : "Elige lugares")
            : (esBloquear ? "Bloquear \(MotorMapa.numero(cuenta))" : "Liberar \(MotorMapa.numero(cuenta))")
        return BotonBT(titulo: titulo, icono: esBloquear ? "ph_lock" : "ph_lock_open", cargando: enviando) {
            Task { await ejecutar() }
        }
        .disabled(!valido || enviando)
    }

    // MARK: Datos

    private func cargarEventos() async {
        eventos = .cargando
        do {
            let lista = try await servicio.eventos(delRecinto: modelo.recinto.id)
            eventos = .listo(lista)
            armarFilas()
            if lista.count == 1 {
                evento = lista[0]
                await cargarBloqueos()
            }
        } catch {
            if esCancelacion(error) { return }
            eventos = EstadoCarga<[EventoDelRecinto]>.desde(error)
        }
    }

    private func armarFilas() {
        var grupos: [String: [String]] = [:]
        for a in zona?.asientos ?? [] { grupos[a.filaOA, default: []].append(a.id) }
        filas = grupos.keys
            .sorted { (a: String, b: String) -> Bool in a.localizedStandardCompare(b) == .orderedAscending }
            .map { (k: String) -> FilaDeLugares in FilaDeLugares(nombre: k, ids: grupos[k] ?? []) }
    }

    private func cargarBloqueos() async {
        guard let evento else { return }
        cargandoBloqueos = true
        defer { cargandoBloqueos = false }
        do {
            bloqueos = try await servicio.bloqueos(deEvento: evento.id)
        } catch {
            if esCancelacion(error) { return }
            bloqueos = []
            mensaje = MensajeHoja.error(mensajeDe(error), titulo: "No se pudieron leer los bloqueos")
        }
    }

    private func ejecutar() async {
        guard let evento, let layoutId else { return }
        enviando = true
        defer { enviando = false }
        do {
            if modo == .bloquear {
                let ids = seleccionados
                try await servicio.bloquear(
                    layoutId: layoutId, eventoId: evento.id, asientos: ids, motivo: motivoLimpio, categoria: categoria, etiqueta: "")
                mensaje = MensajeHoja.exito("Lugares bloqueados", detalle: "\(MotorMapa.numero(ids.count)) lugares ya no se venden en este evento.")
                filasElegidas = []
            } else {
                let aLiberar = Array(liberables)
                try await servicio.liberar(
                    layoutId: layoutId, eventoId: evento.id, bloqueos: aLiberar, motivo: motivoLimpio, categoria: categoria)
                mensaje = MensajeHoja.exito("Lugares liberados", detalle: "\(MotorMapa.numero(aLiberar.count)) lugares vuelven a venderse.")
                liberables = []
            }
            motivo = ""
            await cargarBloqueos()
        } catch {
            if esCancelacion(error) { return }
            mensaje = MensajeHoja.error(mensajeDe(error), titulo: modo == .bloquear ? "No se bloquearon" : "No se liberaron")
        }
    }
}
