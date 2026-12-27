import SwiftUI

// «Fechas»: todas las fechas de un mismo evento con lo vendido de cada una, agregar más, mover la hora, reprogramar avisando a quien ya
// compró, separar una o cancelarla. Gemelo de `V4AdminFechas.kt` de Android; las reglas viven en `Data/FechasDeEvento.swift`.

private enum AdminEvFechasHoja: Identifiable {
    case agregar
    case fecha(FechaDeSerie)

    var id: String {
        switch self {
        case .agregar: return "agregar"
        case .fecha(let f): return "fecha-" + f.id
        }
    }
}

@MainActor
struct AdminEvFechasView: View {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let alVolver: () -> Void
    /// Algo cambió en las fechas: quien está atrás vuelve a leer el evento y la lista.
    let alCambiar: () -> Void
    /// Se quitó justo el evento que se estaba editando: ya no hay a dónde regresar.
    let alQuitarEsteEvento: () -> Void
    /// Abre otra fecha en «Editar evento», directo en una hoja si se pide.
    let alEditarFecha: (String, AdminEvEditarHoja?) -> Void

    @Environment(\.piel) private var piel
    @State private var serieId: String?
    @State private var serie: SerieDeFechas? = nil
    @State private var leida = false
    @State private var error: String? = nil
    @State private var sinSenal = false
    @State private var aviso: String? = nil
    @State private var hoja: AdminEvFechasHoja? = nil

    init(
        evento: AdminEvEditable, servicio: AdminEventosServicio, alVolver: @escaping () -> Void, alCambiar: @escaping () -> Void,
        alQuitarEsteEvento: @escaping () -> Void, alEditarFecha: @escaping (String, AdminEvEditarHoja?) -> Void
    ) {
        self.evento = evento
        self.servicio = servicio
        self.alVolver = alVolver
        self.alCambiar = alCambiar
        self.alQuitarEsteEvento = alQuitarEsteEvento
        self.alEditarFecha = alEditarFecha
        self._serieId = State(initialValue: evento.serieId)
    }

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: 0) {
            V4AdminBarraEdicion(titulo: "Fechas", alAtras: alVolver)
            contenido
        }
        .background(c.bg.ignoresSafeArea())
        .task(id: serieId) { await cargar() }
        .sheet(item: $hoja) { (h: AdminEvFechasHoja) in
            hojaDe(h).pielV2()
        }
    }

    // MARK: Cuerpo

    @ViewBuilder private var contenido: some View {
        if leida {
            lista
        } else if let error {
            V4AdminMensaje(
                glifo: sinSenal ? "wifi-slash" : "warning", titulo: sinSenal ? "Sin señal" : "No se pudieron abrir las fechas",
                detalle: error, tono: sinSenal ? .aviso : .malo, accionTitulo: "Reintentar",
                accion: { Task { await cargar() } })
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            ScrollView {
                VStack(spacing: V4Espacio.s4) {
                    V4EsqueletoTarjeta(alto: 132)
                    V4EsqueletoTarjeta(alto: 96)
                    V4EsqueletoTarjeta(alto: 96)
                }
                .frame(maxWidth: Adaptable.anchoPanel)
                .frame(maxWidth: .infinity)
                .padding(.horizontal, V4Espacio.margen)
                .padding(.top, V4Espacio.s2)
            }
            .accessibilityLabel("Abriendo las fechas")
        }
    }

    private var lista: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                if let error {
                    V4AdminAvisoActualizar(texto: error) { Task { await cargar() } }
                }
                if let aviso {
                    V4AdminNota(texto: aviso, tono: .ok)
                }
                if let s = serie, !s.fechas.isEmpty {
                    fechasDe(s)
                } else {
                    unaSolaFecha
                }
            }
            .frame(maxWidth: Adaptable.anchoPanel, alignment: .leading)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s6)
        }
        .scrollBounceBehavior(.basedOnSize)
        .refreshable { await cargar() }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            V4AdminPieDeHoja {
                V4Boton(titulo: "Agregar fechas", glifo: "calendar-plus") {
                    aviso = nil
                    hoja = .agregar
                }
                .accessibilityIdentifier("fechas.agregar")
            }
        }
    }

    private var unaSolaFecha: some View {
        let cuando: String = AdminEvFecha.etiqueta(evento.inicioLocal)
        return V4AdminMensaje(
            glifo: "calendar-plus", titulo: "Una sola fecha",
            detalle: "\(evento.titulo) · \(cuando.isEmpty ? "Sin fecha" : cuando)", modulo: "agregar_calendario")
            .frame(maxWidth: .infinity)
            .padding(.top, V4Espacio.s8)
    }

    @ViewBuilder private func fechasDe(_ s: SerieDeFechas) -> some View {
        let ahora: Date = Date()
        let anteriores: [FechaDeSerie] = s.anteriores(ahora)
        V4AdminResumenDeFechas(serie: s)
        rejilla(s.porVenir(ahora), ahora: ahora)
        if !anteriores.isEmpty {
            V4AdminTituloSeccion(titulo: "Anteriores")
                .padding(.top, V4Espacio.s2)
            rejilla(anteriores, ahora: ahora)
        }
    }

    private func rejilla(_ fechas: [FechaDeSerie], ahora: Date) -> some View {
        LazyVGrid(
            columns: [GridItem(.adaptive(minimum: 320), spacing: V4Espacio.s3, alignment: .top)], alignment: .leading, spacing: V4Espacio.s3
        ) {
            ForEach(fechas) { (f: FechaDeSerie) in
                Button {
                    Haptica.toque(.light)
                    aviso = nil
                    hoja = .fecha(f)
                } label: {
                    V4AdminTarjetaDeFecha(fecha: f, ahora: ahora)
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
                .accessibilityIdentifier("fechas.fecha")
            }
        }
    }

    // MARK: Hojas

    @ViewBuilder private func hojaDe(_ h: AdminEvFechasHoja) -> some View {
        switch h {
        case .agregar:
            AdminEvAgregarFechasHoja(
                evento: evento, servicio: servicio, serieId: serieId, copia: serie?.paraCopiar,
                alCrearSerie: { (id: String) in serieId = id },
                alAgregar: { (n: Int) in
                    hecho(n == 1 ? "Fecha agregada en borrador." : "\(n) fechas agregadas en borrador.")
                })
        case .fecha(let f):
            AdminEvUnaFechaHoja(
                fecha: f, serieId: serieId ?? "", esLaUnica: (serie?.fechas.count ?? 1) <= 1, servicio: servicio,
                alTerminar: { (texto: String) in hecho(texto) },
                alSeparar: {
                    hecho("Fecha separada.")
                    if f.id == evento.id { serieId = nil }
                },
                alQuitar: {
                    if f.id == evento.id { alQuitarEsteEvento() } else { hecho("Borrador quitado.") }
                },
                alEditarTodo: { (destino: AdminEvEditarHoja?) in
                    hoja = nil
                    alEditarFecha(f.id, destino)
                })
        }
    }

    private func hecho(_ texto: String) {
        aviso = texto
        hoja = nil
        alCambiar()
        Task { await cargar() }
    }

    private func cargar() async {
        guard let id = serieId else {
            serie = nil
            error = nil
            leida = true
            return
        }
        do {
            let nueva: SerieDeFechas = try await servicio.serie(id)
            if serieId != id { return }
            serie = nueva
            error = nil
            leida = true
        } catch {
            if esCancelacion(error) || serieId != id { return }
            sinSenal = (error as? ApiError)?.esSinSenal ?? false
            self.error = AdminEvErrores.mensaje(error)
        }
    }
}

// MARK: Tarjetas

/// Lo vendido en todas las fechas vivas. Siempre negra, como las demás tarjetas de cifra del equipo.
private struct V4AdminResumenDeFechas: View {
    let serie: SerieDeFechas

    var body: some View {
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        let titulo: String = serie.cuantas == 1 ? "Boletos vendidos en 1 fecha" : "Boletos vendidos en \(serie.cuantas) fechas"
        VStack(alignment: .leading, spacing: V4Espacio.s1) {
            Text(titulo)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(Color.white.opacity(0.72))
            Text(Formato.entero(serie.vendidos))
                .v4(.cifraXL)
                .foregroundStyle(V4Oro.c300)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            Text("de \(Formato.entero(serie.aforo)) · \(FechasDeEvento.porcentaje(serie.vendidos, de: serie.aforo))")
                .font(V4Rol.cuerpo.font)
                .monospacedDigit()
                .foregroundStyle(Color.white.opacity(0.72))
        }
        .padding(V4Espacio.s5)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(forma.fill(V4Negro.marca))
        .overlay(forma.strokeBorder(Color.white.opacity(0.08), lineWidth: 1))
        .accessibilityElement(children: .combine)
    }
}

private struct V4AdminTarjetaDeFecha: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let fecha: FechaDeSerie
    let ahora: Date

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                if tamanoLetra >= .accessibility1 {
                    textos(c)
                    chips
                } else {
                    HStack(alignment: .center, spacing: V4Espacio.s3) {
                        dia(c)
                        textos(c)
                        Spacer(minLength: 0)
                        chips
                    }
                }
                if fecha.vendidos > 0 && !fecha.cancelada {
                    barra(c)
                }
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    /// «sáb 27 feb» partido: el día de la semana, el número y el mes.
    private var piezas: [String] {
        AdminEvFecha.etiquetaDelDia(fecha.inicioLocal).split(separator: " ").map { (s: Substring) -> String in String(s) }
    }

    private func dia(_ c: V4Colores) -> some View {
        VStack(spacing: 0) {
            Text(piezas.count > 1 ? piezas[1] : "–")
                .v4(.cifraM)
                .foregroundStyle(c.tx)
            Text(piezas.count > 2 ? piezas[2] : "")
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx2)
        }
        .frame(minWidth: 56, minHeight: 56)
        .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(c.bg2))
    }

    private func textos(_ c: V4Colores) -> some View {
        let hora: String = AdminEvFecha.etiquetaDeLaHora(fecha.inicioLocal)
        let semana: String = (piezas.first ?? "").capitalized
        let lugares: String = Formato.entero(fecha.aforo)
        return VStack(alignment: .leading, spacing: V4Espacio.s1) {
            Text(hora.isEmpty ? "Sin fecha" : "\(semana) · \(hora)")
                .font(V4Rol.fuerte.font)
                .monospacedDigit()
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            Text(fecha.vendidos > 0 ? "\(Formato.entero(fecha.vendidos)) de \(lugares)" : "\(lugares) lugares")
                .font(V4Rol.meta.font)
                .monospacedDigit()
                .foregroundStyle(c.tx2)
            if let nota = AdminEvFecha.notaDeZona(fecha.zonaHoraria, en: AdminEvFecha.instante(fecha.inicioIso)) {
                Text(nota)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
            }
        }
    }

    private var chips: some View {
        let estado: EstadoDeFecha = fecha.estadoVisible(ahora)
        return VStack(alignment: .trailing, spacing: V4Espacio.s1) {
            V4AdminChipConPunto(texto: estado.texto, tono: tono(estado.tono))
            if fecha.reprogramada && !fecha.cancelada {
                V4AdminChipConPunto(texto: "Reprogramada", tono: .aviso)
            }
        }
    }

    private func tono(_ t: TonoDeFecha) -> V4TonoChip {
        switch t {
        case .bien: return .ok
        case .aviso: return .aviso
        case .mal: return .malo
        case .neutro: return .neutro
        }
    }

    private func barra(_ c: V4Colores) -> some View {
        let parte: CGFloat = min(max(CGFloat(fecha.vendidos) / CGFloat(max(fecha.aforo, 1)), 0.01), 1)
        return Capsule(style: .continuous)
            .fill(c.bg2)
            .frame(height: 6)
            .overlay(alignment: .leading) {
                GeometryReader { (g: GeometryProxy) in
                    Capsule(style: .continuous).fill(c.ok).frame(width: g.size.width * parte)
                }
            }
            .accessibilityHidden(true)
    }
}

// MARK: Agregar fechas

@MainActor
private struct AdminEvAgregarFechasHoja: View {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let copia: FechaDeSerie?
    let alCrearSerie: (String) -> Void
    let alAgregar: (Int) -> Void

    @State private var serieId: String?
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion()
    @State private var fechas: [String]
    @State private var intento = false

    init(
        evento: AdminEvEditable, servicio: AdminEventosServicio, serieId: String?, copia: FechaDeSerie?,
        alCrearSerie: @escaping (String) -> Void, alAgregar: @escaping (Int) -> Void
    ) {
        self.evento = evento
        self.servicio = servicio
        self.copia = copia
        self.alCrearSerie = alCrearSerie
        self.alAgregar = alAgregar
        self._serieId = State(initialValue: serieId)
        let primera: String = FechasDeEvento.sugerida(
            desde: copia?.inicioLocal ?? evento.inicioLocal, zonaId: copia?.zonaHoraria ?? evento.zonaHoraria, ahora: Date())
        self._fechas = State(initialValue: [primera])
    }

    private var zona: String { copia?.zonaHoraria ?? evento.zonaHoraria }

    private var faltas: [Int: String] {
        intento ? FechasDeEvento.faltasDeNuevas(fechas, zonaId: zona, ahora: Date()) : [:]
    }

    var body: some View {
        let dia: String = AdminEvFecha.etiquetaDelDia(copia?.inicioLocal ?? evento.inicioLocal)
        AdminHojaMarco(titulo: "Agregar fechas", subtitulo: "Con las zonas, precios y artistas del \(dia)") {
            ForEach(Array(fechas.indices), id: \.self) { (i: Int) in
                renglon(i)
            }
            BotonBT(titulo: "Otra fecha", estilo: .secundario) {
                fechas.append(AdminEvFecha.sumarDias(fechas.last, 7) ?? "")
            }
            .disabled(accion.trabajando)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            AdminEvPieFijo {
                if let mensaje = accion.error {
                    AdminV2Aviso(texto: mensaje, tipo: .error)
                }
                BotonBT(titulo: fechas.count == 1 ? "Agregar la fecha" : "Agregar \(fechas.count) fechas", cargando: accion.trabajando) {
                    agregar(deTodosModos: false)
                }
                if FechasDeEvento.esChoqueDeRecinto(accion.error) {
                    BotonBT(titulo: "Agregar de todos modos", estilo: .secundario) { agregar(deTodosModos: true) }
                }
            }
        }
        .interactiveDismissDisabled(accion.trabajando)
    }

    private func renglon(_ i: Int) -> some View {
        HStack(alignment: .bottom, spacing: V4Espacio.s2) {
            AdminEvCampoFecha(
                titulo: fechas.count == 1 ? "Día y hora" : "Fecha \(i + 1)", texto: texto(i), zonaId: zona, error: faltas[i])
            if fechas.count > 1 {
                V4BotonRedondo(glifo: "x", etiqueta: "Quitar la fecha \(i + 1)", peso: .negrita, lado: 48) {
                    if fechas.indices.contains(i) { fechas.remove(at: i) }
                }
            }
        }
    }

    /// Un renglón que se quitó puede pedir su valor una vez más antes de desaparecer: por eso se revisa la posición.
    private func texto(_ i: Int) -> Binding<String> {
        Binding(
            get: { fechas.indices.contains(i) ? fechas[i] : "" },
            set: { (nuevo: String) in
                accion.limpiar()
                if fechas.indices.contains(i) { fechas[i] = nuevo }
            })
    }

    private func agregar(deTodosModos: Bool) {
        intento = true
        if !FechasDeEvento.faltasDeNuevas(fechas, zonaId: zona, ahora: Date()).isEmpty { return }
        let nuevas: [String] = fechas
        let cuerpo: [String: Any] = FechasDeEvento.cuerpoDeNuevas(copiaDe: copia?.id ?? evento.id, nuevas, deTodosModos: deTodosModos)
        Task {
            let bien: Bool = await accion.correr {
                let id: String
                if let existente = serieId {
                    id = existente
                } else {
                    id = try await servicio.serieDesdeEvento(evento.id)
                    serieId = id
                }
                _ = try await servicio.agregarFechas(serieId: id, cuerpo)
            }
            // La serie pudo quedar creada aunque las fechas no hayan entrado: el siguiente intento usa la misma.
            if let id = serieId { alCrearSerie(id) }
            if bien { alAgregar(nuevas.count) }
        }
    }
}

// MARK: Una fecha

@MainActor
private struct AdminEvUnaFechaHoja: View {
    let fecha: FechaDeSerie
    let serieId: String
    let esLaUnica: Bool
    let servicio: AdminEventosServicio
    let alTerminar: (String) -> Void
    let alSeparar: () -> Void
    let alQuitar: () -> Void
    let alEditarTodo: (AdminEvEditarHoja?) -> Void

    private enum Pregunta: Equatable {
        case reprogramar
        case separar
        case quitar
    }

    @Environment(\.dismiss) private var cerrar
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion()
    @State private var g: FechaParaGuardar
    @State private var intento = false
    @State private var pregunta: Pregunta? = nil

    init(
        fecha: FechaDeSerie, serieId: String, esLaUnica: Bool, servicio: AdminEventosServicio, alTerminar: @escaping (String) -> Void,
        alSeparar: @escaping () -> Void, alQuitar: @escaping () -> Void, alEditarTodo: @escaping (AdminEvEditarHoja?) -> Void
    ) {
        self.fecha = fecha
        self.serieId = serieId
        self.esLaUnica = esLaUnica
        self.servicio = servicio
        self.alTerminar = alTerminar
        self.alSeparar = alSeparar
        self.alQuitar = alQuitar
        self.alEditarTodo = alEditarTodo
        self._g = State(initialValue: FechaParaGuardar(fecha))
    }

    private var editable: Bool { fecha.seEdita(Date()) }
    private var reprogramar: Bool { FechasDeEvento.esReprogramar(fecha, g) }
    private var faltas: [String: String] { intento ? FechasDeEvento.faltas(fecha, g, ahora: Date()) : [:] }

    private var titulo: String {
        let dia: String = AdminEvFecha.etiquetaDelDia(fecha.inicioLocal)
        return dia.isEmpty ? "Fecha" : dia.prefix(1).uppercased() + String(dia.dropFirst())
    }

    private var subtitulo: String {
        let vendidos: String = AdminFormato.boletos(fecha.vendidos) + (fecha.vendidos == 1 ? " vendido" : " vendidos")
        return fecha.recintoNombre.isEmpty ? vendidos : "\(vendidos) · \(fecha.recintoNombre)"
    }

    var body: some View {
        AdminHojaMarco(titulo: titulo, subtitulo: subtitulo) {
            if editable { campos }
            acciones
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) { pie }
        .interactiveDismissDisabled(accion.trabajando)
        .confirmationDialog(tituloDePregunta, isPresented: preguntando, titleVisibility: .visible) {
            botonesDePregunta
        } message: {
            Text(mensajeDePregunta)
        }
    }

    @ViewBuilder private var campos: some View {
        AdminEvCampoFecha(titulo: "Día y hora", texto: inicio, zonaId: fecha.zonaHoraria, error: faltas["inicio"])
        AdminEvCampoFecha(
            titulo: "Abren puertas", texto: $g.puertas, zonaId: fecha.zonaHoraria, opcional: true, error: faltas["puertas"])
        if reprogramar {
            AdminEvTextoLargo(
                titulo: "Motivo del cambio", texto: $g.motivo, error: faltas["motivo"],
                ayuda: "Ya hay compras: cada comprador recibe un correo con la nueva fecha y este motivo.",
                lineasMinimas: 2, maximoDeLetras: 300)
        }
        AdminEvFilaConInterruptor(titulo: "Mostrar en la cartelera", valor: visible, habilitado: !accion.trabajando)
    }

    private var acciones: some View {
        V4AdminGrupo {
            V4AdminFila(
                glifo: "note-pencil", color: V4Modulos.azul, titulo: "Editar evento", detalle: "Zonas, precios, artistas y publicación",
                identificador: "fecha.editar", accion: { alEditarTodo(nil) })
            if !esLaUnica {
                V4AdminFilete()
                V4AdminFila(
                    glifo: "copy", color: V4Modulos.pizarra, titulo: "Separar de las demás", identificador: "fecha.separar",
                    accion: { pregunta = .separar })
            }
            if fecha.seQuita {
                V4AdminFilete()
                V4AdminFila(
                    glifo: "trash", color: V4Modulos.coral, titulo: "Quitar borrador", peligro: true, identificador: "fecha.quitar",
                    accion: { pregunta = .quitar })
            } else if editable {
                V4AdminFilete()
                V4AdminFila(
                    glifo: "prohibit", color: V4Modulos.coral, titulo: "Cancelar fecha", detalle: "Devuelve el dinero de sus órdenes",
                    peligro: true, identificador: "fecha.cancelar", accion: { alEditarTodo(.cancelar) })
            }
        }
        .disabled(accion.trabajando)
    }

    @ViewBuilder private var pie: some View {
        if editable || accion.error != nil {
            AdminEvPieFijo {
                if let mensaje = accion.error {
                    AdminV2Aviso(texto: mensaje, tipo: .error)
                }
                if editable {
                    BotonBT(titulo: reprogramar ? "Reprogramar y avisar" : "Guardar cambios", cargando: accion.trabajando) { alGuardar() }
                    if !reprogramar && FechasDeEvento.esChoqueDeRecinto(accion.error) {
                        BotonBT(titulo: "Guardar de todos modos", estilo: .secundario) { guardar(deTodosModos: true) }
                    }
                }
            }
        }
    }

    // MARK: Enlaces de los campos

    private var inicio: Binding<String> {
        Binding(
            get: { g.inicio },
            set: { (nuevo: String) in
                accion.limpiar()
                g = g.conInicio(nuevo)
            })
    }

    private var visible: Binding<Bool> {
        Binding(get: { !g.oculta }, set: { (nuevo: Bool) in g.oculta = !nuevo })
    }

    private var preguntando: Binding<Bool> {
        Binding(get: { pregunta != nil }, set: { (abierta: Bool) in if !abierta { pregunta = nil } })
    }

    // MARK: Preguntas

    private var tituloDePregunta: String {
        switch pregunta {
        case .reprogramar: return "¿Reprogramar esta fecha?"
        case .separar: return "¿Separar esta fecha?"
        case .quitar: return "¿Quitar este borrador?"
        case nil: return ""
        }
    }

    private var mensajeDePregunta: String {
        switch pregunta {
        case .reprogramar:
            return "Pasa a \(AdminEvFecha.etiqueta(g.inicio)). Se manda un correo a cada comprador y no se puede deshacer."
        case .separar: return "Sigue con sus ventas y precios, pero deja de aparecer junto a las demás fechas."
        case .quitar: return "Se borra este borrador. Las demás fechas no cambian."
        case nil: return ""
        }
    }

    @ViewBuilder private var botonesDePregunta: some View {
        switch pregunta {
        case .reprogramar:
            Button("Reprogramar y avisar") { guardar(deTodosModos: false) }
        case .separar:
            Button("Separar") {
                correr({ try await servicio.separarFecha(serieId: serieId, eventoId: fecha.id) }, alTerminarBien: alSeparar)
            }
        case .quitar:
            Button("Quitar borrador", role: .destructive) {
                correr({ try await servicio.quitarFecha(serieId: serieId, eventoId: fecha.id) }, alTerminarBien: alQuitar)
            }
        case nil:
            EmptyView()
        }
        Button("Cancelar", role: .cancel) {}
    }

    // MARK: Guardar

    private func correr(_ trabajo: @escaping () async throws -> Void, alTerminarBien: @escaping () -> Void) {
        Task {
            if await accion.correr(trabajo) { alTerminarBien() }
        }
    }

    private func alGuardar() {
        intento = true
        if !FechasDeEvento.faltas(fecha, g, ahora: Date()).isEmpty { return }
        var sinMotivo: FechaParaGuardar = g
        sinMotivo.motivo = ""
        if sinMotivo == FechaParaGuardar(fecha) {
            cerrar()
        } else if reprogramar {
            pregunta = .reprogramar
        } else {
            guardar(deTodosModos: false)
        }
    }

    private func guardar(deTodosModos: Bool) {
        let mueve: Bool = reprogramar
        var cuerpo: [String: Any] = FechasDeEvento.cuerpo(fecha, g)
        if deTodosModos { cuerpo["force"] = true }
        let cambios: [String: Any] = cuerpo
        let aviso: [String: Any] = FechasDeEvento.cuerpoDeReprogramar(fecha, g)
        Task {
            var avisados: Int = 0
            let bien: Bool = await accion.correr {
                // Primero lo demás: si algo no pasa, todavía no se avisó a nadie.
                if !cambios.isEmpty { try await servicio.guardarFecha(serieId: serieId, eventoId: fecha.id, cambios) }
                if mueve { avisados = try await servicio.reprogramar(eventoId: fecha.id, aviso) }
            }
            if !bien { return }
            if !mueve {
                alTerminar("Fecha guardada.")
            } else {
                alTerminar("Fecha reprogramada. Se avisa a \(avisados == 1 ? "1 comprador" : "\(Formato.entero(avisados)) compradores").")
            }
        }
    }
}
