import SwiftUI

// Administración v4 · el plano de un recinto (láminas 128, 131, 132 y 138): el mapa en 2D con zoom y toque, las zonas en chips, la
// zona elegida con sus acciones, la propuesta de la IA para aplicar o descartar, y «Editar con IA». Solo es presentación: guarda,
// deshace, propone y publica el mismo `RecintoEditorModelo` de siempre; el nombre, el color y el nivel de una zona se cambian en
// su hoja de siempre (`RecintoZonaHoja`).

struct V4AdminRecintoPlano: View {
    enum Hoja: Identifiable {
        case chat
        case zona(String)
        case flujo

        var id: String {
            switch self {
            case .chat: return "chat"
            case .zona(let z): return "zona-\(z)"
            case .flujo: return "flujo"
            }
        }
    }

    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let recinto: RecintoResumen
    let servicio: RecintosServicio
    @Bindable var modelo: RecintoEditorModelo
    let alCambiar: (RecintoResumen) -> Void
    let alCrear: () -> Void
    let alBloquear: () -> Void

    @State private var hoja: Hoja?
    @State private var menu = false
    @State private var confirmaSalir = false
    @State private var confirmaRecargar = false
    @State private var ver3D = false
    @State private var plegada = false
    @State private var zoomMas = 0
    @State private var zoomMenos = 0
    @State private var verTodo = 0

    private var puedeBloquear: Bool { modelo.puedeUsarIA }

    var body: some View {
        contenido
            .v4Fondo()
            .toolbar(.hidden, for: .navigationBar)
            .task {
                if case .inicial = modelo.carga { await modelo.cargar() }
            }
            .onChange(of: modelo.resumen) { _, nuevo in alCambiar(nuevo) }
            .hojaMensaje(hoja == nil ? $modelo.mensaje : .constant(nil))
            .sheet(item: $hoja) { (h: Hoja) in contenidoHoja(h) }
            .confirmationDialog("Opciones del recinto", isPresented: $menu, titleVisibility: .visible) {
                Button("Estado y versiones") { presentarDespues(.flujo) }
                if modelo.puedeUsarIA {
                    Button("Crear el mapa de nuevo") { alCrear() }
                }
                if puedeBloquear {
                    Button("Bloquear lugares") { alBloquear() }
                }
                Button("Recargar desde el servidor") { recargar() }
                Button("Cancelar", role: .cancel) {}
            }
            .confirmationDialog("¿Salir sin guardar?", isPresented: $confirmaSalir, titleVisibility: .visible) {
                Button("Salir sin guardar", role: .destructive) {
                    modelo.descartarCambios()
                    cerrar()
                }
                Button("Seguir editando", role: .cancel) {}
            } message: {
                Text("Hiciste cambios al mapa que todavía no se guardan. Si sales ahora, se pierden.")
            }
            .confirmationDialog("¿Recargar el mapa?", isPresented: $confirmaRecargar, titleVisibility: .visible) {
                Button("Recargar", role: .destructive) { Task { await modelo.cargar() } }
                Button("Cancelar", role: .cancel) {}
            } message: {
                Text("Los cambios sin guardar se pierden y vuelves a lo último que se guardó.")
            }
            .fullScreenCover(isPresented: $ver3D) {
                if let mapa = modelo.docVisible {
                    Recinto3DHoja(
                        nombre: recinto.nombre, doc: mapa,
                        origen: modelo.propuesta != nil ? .propuesta : (modelo.sucio ? .sinGuardar : .guardado))
                        .pielRecintos()
                }
            }
    }

    // MARK: Estados

    @ViewBuilder private var contenido: some View {
        switch modelo.carga {
        case .inicial, .cargando:
            V4AdminCrearMarco(titulo: recinto.nombre, alAtras: { cerrar() }) { (_: Bool) in
                V4AdminCargando(texto: "Abriendo el mapa…")
            }
        case .fallo(let mensaje, let sinSenal):
            V4AdminCrearMarco(titulo: recinto.nombre, alAtras: { cerrar() }) { (_: Bool) in
                V4AdminMensaje(
                    glifo: sinSenal ? "wifi-slash" : "warning", titulo: sinSenal ? "Sin señal" : "No se pudo abrir el mapa",
                    detalle: mensaje, tono: .aviso, accionTitulo: "Reintentar", accion: { Task { await modelo.cargar() } })
            }
        case .listo(let hayMapa):
            if hayMapa, let doc = modelo.docVisible {
                editor(doc)
            } else {
                V4AdminCrearMarco(titulo: recinto.nombre, alAtras: { cerrar() }) { (_: Bool) in
                    V4AdminMensaje(
                        glifo: "map-trifold", titulo: "Todavía no tiene mapa",
                        detalle: "Elige cómo armarlo: después lo ajustas con la IA.",
                        accionTitulo: "Crear el mapa", accion: { alCrear() })
                }
            }
        }
    }

    // MARK: Editor

    private func editor(_ doc: MapaDoc) -> some View {
        GeometryReader { (geo: GeometryProxy) in
            let lateral: Bool = geo.size.width >= 640 && geo.size.width > geo.size.height * 1.1
            Group {
                if lateral {
                    dosColumnas(doc, geo.size)
                } else {
                    unaColumna(doc)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
    }

    private func unaColumna(_ doc: MapaDoc) -> some View {
        VStack(spacing: V4Espacio.s3) {
            cabecera(compacta: false)
            tarjetaDeMapa(doc)
                .padding(.horizontal, V4Espacio.margen)
            hojaDeAbajo(doc)
        }
        .overlay { if let t = modelo.trabajo { V4RecTrabajoTarjeta(trabajo: t) { modelo.cancelarTrabajo() } } }
        .animation(V4Mov.suave, value: plegada)
    }

    private func dosColumnas(_ doc: MapaDoc, _ tam: CGSize) -> some View {
        let ancho: CGFloat = min(440, tam.width * 0.4)
        return VStack(spacing: V4Espacio.s2) {
            cabecera(compacta: true)
            HStack(alignment: .top, spacing: V4Espacio.s4) {
                VStack(spacing: V4Espacio.s3) {
                    tarjetaDeMapa(doc)
                    leyenda(doc)
                }
                ScrollView {
                    VStack(alignment: .leading, spacing: V4Espacio.s3) {
                        if let p = modelo.propuesta {
                            contenidoPropuesta(p, lista: true)
                        } else {
                            listaDeZonas(doc)
                            if let z = modelo.zonaSeleccionada { fichaDeZona(z) }
                            botonesPrincipales
                        }
                    }
                    .padding(.bottom, V4Espacio.s6)
                }
                .frame(width: ancho)
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.bottom, V4Espacio.s2)
        }
        .overlay { if let t = modelo.trabajo { V4RecTrabajoTarjeta(trabajo: t) { modelo.cancelarTrabajo() } } }
    }

    // MARK: Cabecera

    private var subtitulo: String {
        guard let doc = modelo.docVisible else { return "" }
        var partes: [String] = []
        if modelo.propuesta != nil {
            partes.append(modelo.tieneMapa ? "Reemplaza el mapa actual" : "Sin mapa")
        } else {
            if let f = modelo.flujo { partes.append("v\(f.version)") }
            partes.append(modelo.estado.titulo)
            if V4RecLogica.ventasActivas(modelo.flujo) { partes.append("Ventas activas") }
        }
        partes.append(V4RecLogica.totalTexto(doc))
        return partes.joined(separator: " · ")
    }

    private func cabecera(compacta: Bool) -> some View {
        let c: V4Colores = piel.v4
        let textos: some View = VStack(alignment: .leading, spacing: V4Espacio.s1) {
            Text(recinto.nombre)
                .v4(compacta ? .seccion : .titulo)
                .foregroundStyle(c.tx)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            Text(subtitulo)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx2)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
        }
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            HStack(alignment: .center, spacing: V4Espacio.s3) {
                V4BotonRedondo(glifo: "caret-left", etiqueta: "Atrás", peso: .negrita, lado: 44) { atras() }
                if compacta { textos.frame(maxWidth: .infinity, alignment: .leading) } else { Spacer(minLength: 0) }
                pildoraDeHerramientas
            }
            if !compacta { textos }
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s2)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var pildoraDeHerramientas: some View {
        V4RecPildora {
            V4RecBotonIcono(glifo: "cube", etiqueta: "Ver el recinto en 3D", identificador: "recinto-3d") { abrir3D() }
            if modelo.propuesta == nil {
                V4RecBotonIcono(glifo: "arrow-u-up-left", etiqueta: "Deshacer", activo: modelo.puedeDeshacer) { modelo.deshacer() }
                V4RecBotonIcono(glifo: "arrow-u-up-right", etiqueta: "Rehacer", activo: modelo.puedeRehacer) { modelo.rehacer() }
            }
        }
    }

    // MARK: Mapa

    private func tarjetaDeMapa(_ doc: MapaDoc) -> some View {
        V4RecMarcoDeMapa {
            RecintoLienzoView(
                doc: doc, revision: modelo.revision, claveEncuadre: modelo.encuadre, seleccion: modelo.seleccion,
                enPropuesta: modelo.propuesta != nil, alTocar: { (id: String?) in modelo.seleccion = id },
                estiloV4: true, zoomMas: zoomMas, zoomMenos: zoomMenos, verTodoMarca: verTodo)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .overlay(alignment: .topTrailing) {
            V4RecControlesZoom(
                acercar: { zoomMas += 1 }, alejar: { zoomMenos += 1 }, ajustar: { verTodo += 1 }
            )
            .padding(V4Espacio.s3)
        }
        .overlay(alignment: .topLeading) {
            if modelo.propuesta != nil {
                V4Chip(texto: "Vista previa: aún no se aplica", glifo: "eye", tono: .oro).padding(V4Espacio.s3)
            } else if modelo.sucio {
                V4AdminChipConPunto(texto: "Sin guardar", tono: .aviso).padding(V4Espacio.s3)
            }
        }
    }

    private func leyenda(_ doc: MapaDoc) -> some View {
        let c: V4Colores = piel.v4
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: V4Espacio.s4) {
                ForEach(doc.secciones) { (z: SeccionDoc) in
                    HStack(spacing: V4Espacio.s2) {
                        Circle().fill(ColorZona.de(z.color)).frame(width: 12, height: 12)
                        Text(z.nombre).font(V4Rol.etiqueta.font).foregroundStyle(c.tx2).lineLimit(1)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            .padding(.horizontal, V4Espacio.s2)
        }
        .frame(height: 28)
    }

    // MARK: Hoja de abajo

    private func hojaDeAbajo(_ doc: MapaDoc) -> some View {
        let alTocarAsa: (() -> Void)? = modelo.propuesta == nil ? { plegada.toggle() } : nil
        return V4RecHojaDeAbajo(alTocarAsa: alTocarAsa) {
            if let p = modelo.propuesta {
                contenidoPropuesta(p, lista: false)
            } else {
                carruselDeZonas(doc)
                if !plegada {
                    if let z = modelo.zonaSeleccionada {
                        fichaDeZona(z)
                    } else {
                        Text("Toca una zona del mapa o elígela arriba para cambiarla.")
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(piel.v4.tx2)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                botonesPrincipales
            }
        }
    }

    private func carruselDeZonas(_ doc: MapaDoc) -> some View {
        ScrollViewReader { (proxy: ScrollViewProxy) in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: V4Espacio.s2) {
                    ForEach(doc.secciones) { (z: SeccionDoc) in
                        V4RecChipZona(zona: z, elegido: z.id == modelo.seleccion) {
                            modelo.seleccion = (z.id == modelo.seleccion) ? nil : z.id
                        }
                        .id(z.id)
                    }
                }
                .padding(.vertical, 2)
            }
            .onChange(of: modelo.seleccion) { _, nueva in
                if let nueva { withAnimation(V4Mov.suave) { proxy.scrollTo(nueva, anchor: .center) } }
            }
        }
    }

    private func listaDeZonas(_ doc: MapaDoc) -> some View {
        let c: V4Colores = piel.v4
        return VStack(spacing: V4Espacio.s2) {
            ForEach(doc.secciones) { (z: SeccionDoc) in
                let elegida: Bool = z.id == modelo.seleccion
                Button {
                    Haptica.toque(.light)
                    modelo.seleccion = elegida ? nil : z.id
                } label: {
                    HStack(spacing: V4Espacio.s3) {
                        Circle().fill(ColorZona.de(z.color)).frame(width: 16, height: 16)
                        Text(z.nombre).font(V4Rol.fuerte.font).foregroundStyle(c.tx).lineLimit(1)
                        Spacer(minLength: 0)
                        Text(V4RecLogica.cupoCorto(z)).font(V4Rol.fuerte.font).foregroundStyle(c.tx2).lineLimit(1)
                    }
                    .padding(.horizontal, V4Espacio.s4)
                    .frame(minHeight: 52)
                    .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(elegida ? V4Oro.c50 : c.card))
                    .overlay(
                        RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
                            .stroke(elegida ? V4Oro.c500 : c.line, lineWidth: elegida ? 2 : 1))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(z.nombre), \(V4RecLogica.cupoLargo(z))")
                .accessibilityAddTraits(elegida ? .isSelected : [])
            }
        }
    }

    private func detalleZona(_ z: SeccionDoc) -> String {
        var partes: [String] = z.conButacas ? ["Con butacas", V4RecLogica.lugares(z.lugares)] : [V4RecLogica.cupoLargo(z)]
        if let n = z.nivelPrecio { partes.append("Nivel \(n)") }
        if z.bloqueada { partes.append("Protegida de la IA") }
        return partes.joined(separator: " · ")
    }

    private func fichaDeZona(_ z: SeccionDoc) -> some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                Text(z.nombre).v4(.seccion).foregroundStyle(c.tx).lineLimit(2)
                Text(detalleZona(z)).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2).lineLimit(2)
            }
            HStack(spacing: V4Espacio.s2) {
                V4RecAccionDeZona(glifo: "note-pencil", titulo: "Cambiar nombre") { hoja = .zona(z.id) }
                V4RecAccionDeZona(glifo: "palette", titulo: "Color") { hoja = .zona(z.id) }
                V4RecAccionDeZona(glifo: "lock", titulo: "Nivel y protección") { hoja = .zona(z.id) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private var botonesPrincipales: some View {
        HStack(spacing: V4Espacio.s3) {
            if modelo.sucio {
                V4AdminBotonConGlifo(titulo: "Guardar cambios", glifo: "cloud-arrow-up", peso: .relleno, cargando: modelo.guardando) {
                    Task { await modelo.guardar() }
                }
                if modelo.puedeUsarIA {
                    V4BotonRedondo(glifo: "sparkle", etiqueta: "Editar con IA", peso: .relleno, lado: 56) { hoja = .chat }
                }
            } else if modelo.puedeUsarIA {
                V4AdminBotonConGlifo(titulo: "Editar con IA", glifo: "sparkle", peso: .relleno) { hoja = .chat }
            } else {
                Spacer(minLength: 0)
            }
            V4BotonRedondo(glifo: "dots-three-vertical", etiqueta: "Más opciones del recinto", lado: 56) { menu = true }
        }
    }

    // MARK: Propuesta (lámina 128)

    private func tituloPropuesta(_ origen: PropuestaMapa.Origen) -> String {
        switch origen {
        case .plano: return "Esto leí del plano"
        case .plantilla: return "Mapa de la plantilla"
        case .descripcion: return "Esto entendí de tu descripción"
        case .chat: return "Propuesta de la IA"
        }
    }

    @ViewBuilder private func contenidoPropuesta(_ p: PropuestaMapa, lista: Bool) -> some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            HStack(alignment: .top, spacing: V4Espacio.s3) {
                Text(tituloPropuesta(p.origen))
                    .v4(.seccion)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                VStack(alignment: .trailing, spacing: 2) {
                    Text("Propuesta").font(V4Rol.etiqueta.font).foregroundStyle(c.tx2)
                    Text(V4RecLogica.totalTexto(p.doc))
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.goldText)
                        .multilineTextAlignment(.trailing)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            VStack(spacing: 0) {
                ForEach(Array(p.doc.secciones.enumerated()), id: \.element.id) { (par: (offset: Int, element: SeccionDoc)) in
                    if par.offset > 0 { Rectangle().fill(c.line).frame(height: 1) }
                    HStack(spacing: V4Espacio.s3) {
                        Circle().fill(ColorZona.de(par.element.color)).frame(width: 14, height: 14)
                        Text(par.element.nombre).font(V4Rol.cuerpo.font).foregroundStyle(c.tx).lineLimit(1)
                        Spacer(minLength: 0)
                        Text(V4RecLogica.cupoLargo(par.element)).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2)
                    }
                    .frame(minHeight: 44)
                    .accessibilityElement(children: .combine)
                }
            }
            .frame(maxHeight: lista ? nil : 188)
            if !p.omitidas.isEmpty {
                let n: Int = p.omitidas.count
                Text("\(n) \(n == 1 ? "cambio no se pudo hacer" : "cambios no se pudieron hacer").")
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.warn)
            }
            HStack(spacing: V4Espacio.s3) {
                V4AdminBotonConGlifo(titulo: "Descartar", estilo: .secundario) { modelo.descartarPropuesta() }
                V4AdminBotonConGlifo(titulo: "Usar este mapa", glifo: "check", peso: .negrita, cargando: modelo.guardando) { usar(p) }
            }
        }
    }

    /// «Usar este mapa»: se aplica y, si el recinto no tenía mapa, se guarda de una vez (no hay nada que perder). Si ya tenía uno,
    /// queda como cambio sin guardar para que «Guardar cambios» sea una decisión aparte.
    private func usar(_ p: PropuestaMapa) {
        let teniaMapa: Bool = modelo.tieneMapa
        modelo.aplicarPropuesta()
        if !teniaMapa {
            Task { await modelo.guardar() }
        }
    }

    // MARK: Acciones

    private func atras() {
        if modelo.sucio { confirmaSalir = true } else { cerrar() }
    }

    private func recargar() {
        if modelo.sucio {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) { confirmaRecargar = true }
        } else {
            Task { await modelo.cargar() }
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

    @ViewBuilder private func contenidoHoja(_ h: Hoja) -> some View {
        switch h {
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
