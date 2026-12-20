import SwiftUI

// Un recinto: su mapa en 2D con zoom y toque, el panel de la zona elegida y un solo botón grande que cambia con lo que toca hacer
// (guardar si hay cambios; si no, editar con la IA). Todo lo demás vive en hojas: crear el mapa, chat con la IA, zona, estado.

struct RecintoDetalleView: View {
    enum Hoja: Identifiable {
        case crear(MetodoCreacion)
        case chat
        case zona(String)
        case flujo

        var id: String {
            switch self {
            case .crear(let m): return "crear-\(m.rawValue)"
            case .chat: return "chat"
            case .zona(let z): return "zona-\(z)"
            case .flujo: return "flujo"
            }
        }
    }

    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.verticalSizeClass) private var altoClase

    let recinto: RecintoResumen
    let servicio: RecintosServicio
    @Bindable var modelo: RecintoEditorModelo
    let alCambiar: (RecintoResumen) -> Void

    @State private var hoja: Hoja?
    @State private var menu = false
    @State private var confirmaSalir = false
    @State private var confirmaRecargar = false
    @State private var ver3D = false

    private var compacto: Bool { altoClase == .compact }

    var body: some View {
        VStack(spacing: 0) {
            TopBarBT(
                titulo: recinto.nombre,
                subtitulo: recinto.lugar.isEmpty ? nil : recinto.lugar,
                alAtras: { atras() },
                compacto: compacto,
                acciones: [AccionBarra(etiqueta: "Más opciones del recinto", icono: "ph_dots_three", accion: { menu = true })])
            contenido
        }
        .background(piel.fondo.ignoresSafeArea())
        .toolbar(.hidden, for: .navigationBar)
        .task {
            if case .inicial = modelo.carga { await modelo.cargar() }
        }
        .onChange(of: modelo.resumen) { _, nuevo in alCambiar(nuevo) }
        .hojaMensaje(hoja == nil ? $modelo.mensaje : .constant(nil))
        .sheet(item: $hoja) { (h: Hoja) in contenidoHoja(h) }
        .hojaEleccion(
            $menu, titulo: "Opciones del recinto",
            opciones: [
                OpcionHoja(clave: "estado", titulo: "Estado y versiones", detalle: "Enviar a revisión, publicar o volver a una versión"),
                OpcionHoja(clave: "crear", titulo: "Crear el mapa de nuevo", detalle: "Plantilla, descripción o foto de un plano"),
                OpcionHoja(clave: "recargar", titulo: "Recargar desde el servidor", detalle: "Trae lo último que se guardó"),
            ]
        ) { (o: OpcionHoja) in elegirOpcion(o.clave) }
        .hojaConfirmacion(
            $confirmaSalir, titulo: "¿Salir sin guardar?",
            mensaje: "Hiciste cambios al mapa que todavía no se guardan. Si sales ahora, se pierden.",
            textoAccion: "Salir sin guardar", peligro: true
        ) {
            modelo.descartarCambios()
            cerrar()
        }
        .hojaConfirmacion(
            $confirmaRecargar, titulo: "¿Recargar el mapa?",
            mensaje: "Los cambios sin guardar se pierden y vuelves a lo último que se guardó.",
            textoAccion: "Recargar", peligro: true
        ) {
            Task { await modelo.cargar() }
        }
        .fullScreenCover(isPresented: $ver3D) {
            if let mapa = modelo.docVisible {
                Recinto3DHoja(
                    nombre: recinto.nombre, doc: mapa,
                    origen: modelo.propuesta != nil ? .propuesta : (modelo.sucio ? .sinGuardar : .guardado))
            }
        }
    }

    // MARK: Acciones

    private func atras() {
        if modelo.sucio { confirmaSalir = true } else { cerrar() }
    }

    private func elegirOpcion(_ clave: String) {
        // La hoja de opciones se está cerrando: la siguiente espera a que termine para no perderse.
        switch clave {
        case "estado": presentarDespues(.flujo)
        case "crear": presentarDespues(.crear(.plantilla))
        default:
            if modelo.sucio {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) { confirmaRecargar = true }
            } else {
                Task { await modelo.cargar() }
            }
        }
    }

    private func presentarDespues(_ nueva: Hoja) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) { hoja = nueva }
    }

    /// El 3D enseña lo que hay en pantalla (la propuesta de la IA o los cambios sin guardar); no hace falta guardar primero.
    private func abrir3D() {
        guard let mapa = modelo.docVisible, !mapa.secciones.isEmpty else {
            modelo.mensaje = MensajeHoja(
                tipo: .info, titulo: "Todavía no hay mapa",
                detalle: "Crea el mapa del recinto y después podrás recorrerlo en 3D.")
            return
        }
        ver3D = true
    }

    // MARK: Contenido

    @ViewBuilder private var contenido: some View {
        switch modelo.carga {
        case .inicial, .cargando:
            EstadoCargandoView(texto: "Abriendo el mapa…").frame(maxHeight: .infinity)
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal) { Task { await modelo.cargar() } }
                .frame(maxHeight: .infinity)
        case .listo(let hayMapa):
            if hayMapa { editor } else { sinMapa }
        }
    }

    // MARK: Sin mapa

    private var metodos: [MetodoCreacion] {
        modelo.puedeUsarIA ? MetodoCreacion.allCases : [.plantilla]
    }

    private var sinMapa: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                Text("Este recinto todavía no tiene mapa")
                    .btRol(BtLetra.headline)
                    .foregroundStyle(piel.bt.text1)
                Text(modelo.puedeUsarIA
                    ? "Elige cómo armarlo. Después lo puedes cambiar hablándole a la IA."
                    : "Elige una plantilla para empezar. Para usar la IA pide acceso a quien administra la cuenta.")
                    .btRol(BtLetra.callout)
                    .foregroundStyle(piel.bt.text2)
                ForEach(metodos) { (m: MetodoCreacion) in
                    Button { hoja = .crear(m) } label: {
                        HStack(spacing: Esp.m) {
                            IconoBT(m.icono, tam: 28)
                                .foregroundStyle(piel.bt.gold)
                                .frame(width: 48, height: 48)
                                .background(piel.bt.goldWash, in: RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
                            VStack(alignment: .leading, spacing: 2) {
                                Text(m.titulo).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
                                Text(m.detalle).btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
                                    .multilineTextAlignment(.leading)
                            }
                            Spacer(minLength: 0)
                            IconoBT("ph_caret_right", tam: 18).foregroundStyle(piel.bt.text3)
                        }
                        .padding(Esp.m)
                        .frame(maxWidth: .infinity, minHeight: 72, alignment: .leading)
                        .background(piel.bt.surface1, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(piel.bt.hairline, lineWidth: 1))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(EstiloPresionado())
                }
            }
            .padding(Esp.margen)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
    }

    // MARK: Editor

    private var editor: some View {
        VStack(spacing: 0) {
            barraEstado
            if compacto {
                HStack(spacing: 0) {
                    lienzo
                    panel.frame(width: 360)
                }
            } else {
                lienzo
                panel
            }
        }
    }

    private var barraEstado: some View {
        HStack(spacing: Esp.s) {
            Button { hoja = .flujo } label: {
                HStack(spacing: Esp.s) {
                    EtiquetaEstadoMapa(estado: modelo.estado)
                    if let f = modelo.flujo { Text("v\(f.version)").btRol(BtLetra.caption).foregroundStyle(piel.bt.text2) }
                    IconoBT("ph_caret_right", tam: 14).foregroundStyle(piel.bt.text3)
                }
                .frame(minHeight: Alto.toque)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Estado del mapa: \(modelo.estado.titulo)")
            .accessibilityHint("Abre el estado y las versiones")
            if modelo.sucio {
                Text("Sin guardar")
                    .font(BtFuente.captionSemibold)
                    .foregroundStyle(piel.bt.warn)
                    .padding(.horizontal, Esp.s)
                    .frame(minHeight: 24)
                    .background(piel.bt.warnWash, in: Capsule())
            }
            Spacer(minLength: 0)
            if let doc = modelo.docVisible {
                Text("\(doc.secciones.count) zonas · \(MotorMapa.numero(doc.totalLugares)) lugares")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.text2)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
        }
        .padding(.horizontal, Esp.margen)
    }

    private var lienzo: some View {
        ZStack {
            if let doc = modelo.docVisible {
                RecintoLienzoView(
                    doc: doc, revision: modelo.revision, claveEncuadre: modelo.encuadre, seleccion: modelo.seleccion,
                    enPropuesta: modelo.propuesta != nil, alTocar: { (id: String?) in modelo.seleccion = id })
            }
            controlesFlotantes
            if let t = modelo.trabajo { progreso(t) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .clipped()
        .animation(BtMov.standard(BtMov.fast), value: modelo.trabajo != nil)
    }

    private var controlesFlotantes: some View {
        VStack {
            HStack(alignment: .top, spacing: Esp.s) {
                if modelo.propuesta == nil {
                    botonCristal("ph_arrow_u_up_left", "Deshacer", activo: modelo.puedeDeshacer) { modelo.deshacer() }
                    botonCristal("ph_arrow_clockwise", "Rehacer", activo: modelo.puedeRehacer) { modelo.rehacer() }
                }
                Spacer(minLength: 0)
                Button { abrir3D() } label: {
                    HStack(spacing: Esp.s) {
                        IconoBT("ph_eye", tam: 20)
                        Text("Ver en 3D").btRol(BtLetra.bodyStrong)
                    }
                    .foregroundStyle(piel.bt.text1)
                    .padding(.horizontal, Esp.m)
                    .frame(minHeight: BtTamano.tactilMinimo)
                    .btVidrio()
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Ver el recinto en 3D")
            }
            .padding(Esp.s)
            Spacer(minLength: 0)
        }
    }

    private func botonCristal(_ icono: String, _ etiqueta: String, activo: Bool, accion: @escaping () -> Void) -> some View {
        Button(action: accion) {
            IconoBT(icono, tam: 22)
                .foregroundStyle(activo ? piel.bt.text1 : piel.bt.textOff)
                .frame(width: BtTamano.tactilMinimo, height: BtTamano.tactilMinimo)
                .btVidrio()
        }
        .buttonStyle(.plain)
        .disabled(!activo)
        .accessibilityLabel(etiqueta)
    }

    private func progreso(_ t: TrabajoMapa) -> some View {
        ZStack {
            piel.bt.scrim.ignoresSafeArea()
            VStack(spacing: Esp.m) {
                ProgressView().controlSize(.large).tint(piel.bt.gold)
                Text(t.titulo)
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(piel.bt.text1)
                    .multilineTextAlignment(.center)
                Text(t.detalle)
                    .btRol(BtLetra.callout)
                    .foregroundStyle(piel.bt.text2)
                    .multilineTextAlignment(.center)
                TimelineView(.periodic(from: t.inicio, by: 1)) { contexto in
                    Text("\(max(0, Int(contexto.date.timeIntervalSince(t.inicio)))) s")
                        .btRol(BtLetra.callout)
                        .monospacedDigit()
                        .foregroundStyle(piel.bt.text2)
                }
                if t.cancelable {
                    BotonBT(titulo: "Cancelar", estilo: .texto) { modelo.cancelarTrabajo() }
                }
            }
            .padding(Esp.l)
            .frame(maxWidth: 360)
            .background(piel.bt.surface2, in: RoundedRectangle(cornerRadius: BtRadio.lg, style: .continuous))
            .padding(Esp.margen)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(t.titulo)
    }

    // MARK: Panel de abajo

    private var panel: some View {
        VStack(spacing: Esp.s) {
            if let p = modelo.propuesta {
                tarjetaPropuesta(p)
            } else if let doc = modelo.docVisible {
                zonas(doc)
                if let z = modelo.zonaSeleccionada {
                    tarjetaZona(z)
                } else {
                    Text("Toca una zona del mapa o elígela arriba para cambiarla.")
                        .btRol(BtLetra.callout)
                        .foregroundStyle(piel.bt.text2)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                botonesPrincipales
            }
        }
        .padding(.horizontal, Esp.margen)
        .padding(.top, Esp.s)
        .padding(.bottom, Esp.s)
        .frame(maxWidth: .infinity, maxHeight: compacto ? .infinity : nil, alignment: .top)
        .background(piel.bt.surface1)
        .overlay(alignment: .top) { Rectangle().fill(piel.bt.hairline).frame(height: 1) }
    }

    private func zonas(_ doc: MapaDoc) -> some View {
        ScrollViewReader { (proxy: ScrollViewProxy) in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: Esp.s) {
                    ForEach(doc.secciones) { (z: SeccionDoc) in
                        ChipBT(titulo: z.nombre, elegido: z.id == modelo.seleccion) {
                            modelo.seleccion = z.id == modelo.seleccion ? nil : z.id
                        }
                        .id(z.id)
                    }
                }
                .padding(.vertical, 2)
            }
            .onChange(of: modelo.seleccion) { _, nueva in
                if let nueva { withAnimation(BtMov.standard(BtMov.base)) { proxy.scrollTo(nueva, anchor: .center) } }
            }
        }
    }

    private func tarjetaZona(_ z: SeccionDoc) -> some View {
        HStack(spacing: Esp.m) {
            Circle()
                .fill(ColorZona.de(z.color))
                .frame(width: 18, height: 18)
                .overlay(Circle().stroke(piel.bt.text3, lineWidth: 1))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(z.nombre).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1).lineLimit(2)
                Text(detalleZona(z)).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2).lineLimit(2)
            }
            Spacer(minLength: 0)
            Button { hoja = .zona(z.id) } label: {
                Text("Editar zona")
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(piel.bt.goldText)
                    .padding(.horizontal, Esp.m)
                    .frame(minHeight: BtTamano.tactilMinimo)
                    .background(piel.bt.goldWash, in: Capsule())
            }
            .buttonStyle(EstiloPresionado())
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(piel.bt.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .accessibilityElement(children: .contain)
    }

    private func detalleZona(_ z: SeccionDoc) -> String {
        var partes: [String] = ["\(MotorMapa.numero(z.lugares)) lugares"]
        partes.append(z.conButacas ? "con butacas" : "de pie")
        if let n = z.nivelPrecio { partes.append("nivel \(n)") }
        if z.bloqueada { partes.append("protegida de la IA") }
        return partes.joined(separator: " · ")
    }

    @ViewBuilder private var botonesPrincipales: some View {
        if modelo.sucio {
            HStack(spacing: Esp.s) {
                if modelo.puedeUsarIA {
                    Button { hoja = .chat } label: {
                        IconoBT("ph_sparkle", tam: 24)
                            .foregroundStyle(piel.bt.goldText)
                            .frame(width: BtTamano.boton, height: BtTamano.boton)
                            .background(piel.bt.goldWash, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
                    }
                    .buttonStyle(EstiloPresionado())
                    .accessibilityLabel("Editar con IA")
                }
                BotonBT(titulo: "Guardar cambios", icono: "ph_cloud_arrow_up", cargando: modelo.guardando) {
                    Task { await modelo.guardar() }
                }
            }
        } else if modelo.puedeUsarIA {
            BotonBT(titulo: "Editar con IA", icono: "ph_sparkle") { hoja = .chat }
        }
    }

    private func titulo(de origen: PropuestaMapa.Origen) -> String {
        switch origen {
        case .plano: return "Mapa leído del plano"
        case .plantilla: return "Mapa de la plantilla"
        case .descripcion: return "Mapa según tu descripción"
        case .chat: return "Propuesta de la IA"
        }
    }

    private func tarjetaPropuesta(_ p: PropuestaMapa) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            HStack(spacing: Esp.s) {
                IconoBT("ph_sparkle", tam: 20).foregroundStyle(piel.bt.gold)
                Text(titulo(de: p.origen))
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(piel.bt.text1)
                Spacer(minLength: 0)
            }
            Text("Así se vería. Todavía no es tu mapa: aplícalo y luego guarda, o descártalo.")
                .btRol(BtLetra.callout)
                .foregroundStyle(piel.bt.text2)
            ForEach(Array((p.hechas + p.leido).prefix(4).enumerated()), id: \.offset) { item in
                Text("• \(item.element)").btRol(BtLetra.caption).foregroundStyle(piel.bt.text1).lineLimit(2)
            }
            if !p.omitidas.isEmpty {
                Text("\(p.omitidas.count) \(p.omitidas.count == 1 ? "cambio no se pudo hacer" : "cambios no se pudieron hacer").")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.warn)
            }
            BotonBT(titulo: "Aplicar al mapa", icono: "ph_check") { modelo.aplicarPropuesta() }
            BotonBT(titulo: "Descartar", estilo: .texto) { modelo.descartarPropuesta() }
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(piel.bt.goldWash, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
    }

    // MARK: Hojas

    @ViewBuilder private func contenidoHoja(_ h: Hoja) -> some View {
        switch h {
        case .crear(let m):
            RecintoCrearMapaHoja(modelo: modelo, metodoInicial: m)
                .pielRecintos()
        case .chat:
            RecintoChatIAHoja(modelo: modelo)
                .pielRecintos()
                .presentationDetents([.medium, .large])
                .presentationBackgroundInteraction(.enabled(upThrough: .medium))
                .presentationDragIndicator(.visible)
        case .zona(let id):
            RecintoZonaHoja(modelo: modelo, zonaId: id, servicio: servicio)
                .pielRecintos()
                .presentationDetents([.large])
        case .flujo:
            RecintoFlujoHoja(modelo: modelo)
                .pielRecintos()
        }
    }
}
