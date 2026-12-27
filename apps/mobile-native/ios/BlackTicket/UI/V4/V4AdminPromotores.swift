import SwiftUI

// «Promotores»: se elige un evento y se ve quién lo vende. Dar acceso crea la cuenta (o le suma el evento a quien ya tenía) y la contraseña
// se enseña una sola vez. Gemelo de `PromotoresPantalla.kt` de Android.

@MainActor
struct V4AdminPromotoresView: View {
    let servicio: MiOrganizacionServicio
    let alAtras: () -> Void

    @Environment(\.piel) private var piel
    @State private var org: String
    @State private var texto = ""
    @State private var abierto: AdminEvento? = nil

    init(servicio: MiOrganizacionServicio, organizacionId: String?, alAtras: @escaping () -> Void) {
        self.servicio = servicio
        self.alAtras = alAtras
        self._org = State(initialValue: organizacionId ?? "")
    }

    var body: some View {
        OrgPantalla(
            titulo: "Promotores", servicio: servicio, propia: org, org: $org, alAtras: alAtras,
            leer: { (_: String) in try await servicio.eventos() }
        ) { (lista: [AdminEvento], dos: Bool) in
            pagina(lista, dos: dos)
        }
        .sheet(item: $abierto) { (e: AdminEvento) in
            V4AdminPromotoresHoja(eventoId: e.id, eventoTitulo: e.titulo, servicio: servicio).pielV2()
        }
    }

    private func pagina(_ lista: [AdminEvento], dos: Bool) -> some View {
        let partes: (proximos: [AdminEvento], pasados: [AdminEvento]) = OrgPromotores.eventos(lista, texto: texto, ahora: Date())
        return OrgLista(dosColumnas: dos) {
            if lista.isEmpty {
                V4AdminMensaje(glifo: "calendar-blank", titulo: "Todavía no hay eventos", detalle: "Cada promotor se agrega a un evento.")
            } else {
                V4AdminBusqueda(placeholder: "Evento, recinto o ciudad", texto: $texto, identificador: "promotores.buscar")
                if partes.proximos.isEmpty && partes.pasados.isEmpty {
                    Text("Ningún evento coincide.").font(V4Rol.cuerpo.font).foregroundStyle(piel.v4.tx2)
                } else if dos {
                    HStack(alignment: .top, spacing: V4Espacio.s6) {
                        seccion("Próximos", partes.proximos)
                        seccion("Pasados", partes.pasados)
                    }
                } else {
                    seccion("Próximos", partes.proximos)
                    seccion("Pasados", partes.pasados)
                }
            }
        }
    }

    @ViewBuilder private func seccion(_ titulo: String, _ eventos: [AdminEvento]) -> some View {
        if !eventos.isEmpty {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4AdminTituloSeccion(titulo: titulo)
                V4AdminGrupo {
                    LazyVStack(spacing: 0) {
                        ForEach(eventos) { (e: AdminEvento) in
                            if e.id != eventos.first?.id { V4AdminFilete(sangria: V4Espacio.s4) }
                            OrgFila(
                                titulo: e.titulo, detalle: Formato.fechaHora(e.inicia, zona: AdminEvFecha.zona(e.zonaHoraria)),
                                accion: { abierto = e }
                            ) {
                                V4AdminCartel(arte: e.artwork, imagen: e.imagen, ancho: 44, radio: 10, conFecha: false)
                            }
                            .accessibilityIdentifier("promotores.evento")
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

// MARK: Los promotores de un evento

private enum PromotoresVista: Equatable {
    case lista
    /// Con alguien: volver a darle el evento a quien se le quitó.
    case alta(OrgPromotor?)
    case uno(OrgPromotor)
    case clave(OrgAcceso)
}

/// La contraseña nunca se guarda en el teléfono: vive en pantalla mientras la hoja está abierta.
@MainActor
struct V4AdminPromotoresHoja: View {
    let eventoId: String
    let eventoTitulo: String
    let servicio: MiOrganizacionServicio

    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion(decir: AdminErrores.mensaje)
    @State private var vista: PromotoresVista = .lista
    @State private var lista: [OrgPromotor]? = nil
    @State private var errorAlLeer: String? = nil
    @State private var aviso: String? = nil
    @State private var f = OrgPromotorEscrito()
    @State private var intento = false
    @State private var entregada = false
    @State private var copiada = false
    @State private var avisarSalida = false
    @State private var preguntaClave = false
    @State private var preguntaQuitar = false

    private var claveSinEntregar: Bool {
        if case .clave(let a) = vista { return a.clave != nil && !entregada }
        return false
    }

    private var altaConCambios: Bool {
        if case .alta(let p) = vista { return f != OrgPromotorEscrito(p) }
        return false
    }

    private var titulo: String {
        switch vista {
        case .lista: return "Promotores"
        case .alta(let p): return p == nil ? "Nuevo promotor" : "Volver a dar acceso"
        case .uno(let p): return p.nombre
        case .clave: return "Acceso listo"
        }
    }

    var body: some View {
        AdminHojaMarco(titulo: titulo, subtitulo: eventoTitulo) {
            switch vista {
            case .lista: deLista
            case .alta: deAlta
            case .uno(let p): deUno(p)
            case .clave(let a): deClave(a)
            }
        }
        .adminAlCerrar { intentarCerrar() }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) { pie }
        .interactiveDismissDisabled(accion.trabajando || claveSinEntregar || altaConCambios)
        .onChange(of: f) { accion.limpiar() }
        .task { await leer() }
    }

    // MARK: La lista

    @ViewBuilder private var deLista: some View {
        if let aviso { V4AdminNota(texto: aviso, tono: .ok) }
        if let lista {
            if lista.isEmpty {
                V4AdminMensaje(glifo: "megaphone", titulo: "Nadie vende este evento todavía")
            } else {
                V4AdminGrupo {
                    ForEach(lista) { (p: OrgPromotor) in
                        if p.id != lista.first?.id { V4AdminFilete(sangria: V4Espacio.s4) }
                        OrgFila(
                            titulo: p.nombre, detalle: p.quitado ? p.correo : p.resumen, estado: p.quitado ? "Sin acceso" : nil,
                            accion: { ir(.uno(p)) }
                        ) { EmptyView() }
                            .accessibilityIdentifier("promotores.persona")
                    }
                }
            }
        } else if let errorAlLeer {
            V4AdminMensaje(
                glifo: "warning", titulo: "No se pudo abrir la lista", detalle: errorAlLeer, tono: .malo, accionTitulo: "Reintentar",
                accion: { Task { await leer() } })
        } else {
            V4EsqueletoTarjeta(alto: 160)
        }
    }

    // MARK: El alta

    @ViewBuilder private var deAlta: some View {
        let faltas: [String: String] = intento ? OrgPromotores.faltas(f) : [:]
        OrgCampoLiteral(titulo: "Correo", texto: $f.correo, teclado: .emailAddress, error: faltas["correo"])
            .accessibilityIdentifier("promotores.correo")
        CampoBT(titulo: "Nombre", texto: $f.nombre, contenido: .givenName, mayusculas: .words, corregir: false, error: faltas["nombre"])
        CampoBT(titulo: "Apellido (opcional)", texto: $f.apellido, contenido: .familyName, mayusculas: .words, corregir: false)
        CampoBT(
            titulo: "Contraseña (opcional)", texto: $f.clave, contenido: .newPassword, mayusculas: .never, corregir: false,
            error: faltas["clave"], ayuda: "Vacía, se genera una. Si ya tenía cuenta, no cambia.", segura: true)
        if accion.error != nil {
            Text("Mira la lista antes de repetir: si ya aparece, usa «Contraseña nueva».")
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(piel.v4.tx2)
        }
    }

    // MARK: Una persona

    @ViewBuilder private func deUno(_ p: OrgPromotor) -> some View {
        V4Tarjeta {
            VStack(spacing: V4Espacio.s3) {
                OrgDato("Correo", p.correo)
                if let desde = p.desde { OrgDato("Con acceso desde", Formato.fechaHora(desde)) }
                OrgDato("Última entrada", p.ultimoAcceso.map { (s: String) -> String in Formato.fechaHora(s) } ?? "Todavía no")
                if p.quitado { OrgDato("Acceso", "Se le quitó este evento") }
            }
        }
        if let mensaje = accion.error { AdminV2Aviso(texto: mensaje, tipo: .error) }
        if p.quitado {
            V4Boton(titulo: "Volver a dar acceso", glifo: "plus") { ir(.alta(p)) }
        } else {
            V4Boton(titulo: "Contraseña nueva", estilo: .secundario, cargando: accion.trabajando) { preguntaClave = true }
                .disabled(accion.trabajando)
                .confirmationDialog("¿Dar una contraseña nueva?", isPresented: $preguntaClave, titleVisibility: .visible) {
                    Button("Generar contraseña") { nuevaClave(p) }
                    Button("Cancelar", role: .cancel) {}
                } message: {
                    Text("La anterior deja de servir. La nueva se muestra una sola vez.")
                }
            V4Boton(titulo: "Quitarle este evento", estilo: .peligro) { preguntaQuitar = true }
                .disabled(accion.trabajando)
                .confirmationDialog("¿Quitarle este evento a \(p.nombre)?", isPresented: $preguntaQuitar, titleVisibility: .visible) {
                    Button("Quitarle el evento", role: .destructive) { quitar(p) }
                    Button("Cancelar", role: .cancel) {}
                } message: {
                    Text("Ya no verá sus ventas. Si no le queda ningún otro evento, su cuenta se apaga. Lo vendido no cambia.")
                }
        }
        V4Boton(titulo: "Volver a la lista", estilo: .texto) { ir(.lista) }
            .disabled(accion.trabajando)
    }

    // MARK: La contraseña, una vez

    @ViewBuilder private func deClave(_ a: OrgAcceso) -> some View {
        let mensaje: String = OrgPromotores.mensaje(a, evento: eventoTitulo)
        V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                OrgDato("Correo", a.correo)
                if let clave = a.clave {
                    Text("Contraseña").font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.tx2)
                    Text(clave)
                        .font(.system(.title3, design: .monospaced).weight(.semibold))
                        .foregroundStyle(piel.v4.tx)
                        .textSelection(.enabled)
                } else {
                    Text("Ya tenía cuenta: entra con su contraseña de siempre.").font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.tx2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        if a.clave != nil {
            V4AdminNota(
                texto: avisarSalida && !entregada
                    ? "Aún no la copias ni la compartes. Si sales, se pierde y habrá que generar otra."
                    : "Esta contraseña solo se ve ahora.",
                tono: .aviso)
        }
        V4Boton(titulo: copiada ? "Copiado" : "Copiar el acceso", glifo: copiada ? "check" : "copy", estilo: .secundario) {
            UIPasteboard.general.string = mensaje
            copiada = true
            entregada = true
        }
        ShareLink(item: mensaje, subject: Text("Tu acceso de Black Ticket")) {
            AdminV2EtiquetaBoton(texto: "Compartir el acceso", icono: "ph_export")
        }
        .buttonStyle(EstiloPresionado())
        .simultaneousGesture(TapGesture().onEnded { entregada = true })
    }

    // MARK: El pie

    @ViewBuilder private var pie: some View {
        switch vista {
        case .lista:
            if lista != nil {
                AdminEvPieFijo {
                    V4Boton(titulo: "Agregar promotor", glifo: "plus") { ir(.alta(nil)) }
                        .accessibilityIdentifier("promotores.nuevo")
                }
            }
        case .alta:
            AdminEvPieFijo {
                if let mensaje = accion.error { AdminV2Aviso(texto: mensaje, tipo: .error) }
                V4Boton(titulo: "Dar acceso", cargando: accion.trabajando) { darAcceso() }
                    .disabled(accion.trabajando)
                V4Boton(titulo: "Volver a la lista", estilo: .texto, alto: V4Espacio.toque) { ir(.lista) }
                    .disabled(accion.trabajando)
            }
        case .uno:
            EmptyView()
        case .clave:
            AdminEvPieFijo {
                V4Boton(titulo: claveSinEntregar ? "Ya la anoté, continuar" : "Listo") { ir(.lista) }
            }
        }
    }

    // MARK: Acciones

    private func ir(_ nueva: PromotoresVista) {
        accion.limpiar()
        aviso = nil
        intento = false
        entregada = false
        copiada = false
        avisarSalida = false
        if case .alta(let p) = nueva { f = OrgPromotorEscrito(p) } else { f = OrgPromotorEscrito() }
        vista = nueva
    }

    private func intentarCerrar() {
        if accion.trabajando { return }
        if claveSinEntregar { avisarSalida = true } else { cerrar() }
    }

    private func leer() async {
        do {
            lista = try await servicio.promotores(eventoId)
            errorAlLeer = nil
        } catch {
            if !esCancelacion(error) { errorAlLeer = AdminErrores.mensaje(error) }
        }
    }

    private func darAcceso() {
        intento = true
        if !OrgPromotores.faltas(f).isEmpty { return }
        let escrito: OrgPromotorEscrito = f
        Task {
            var acceso: OrgAcceso? = nil
            _ = await accion.correr { acceso = try await servicio.darAcceso(eventoId, escrito) }
            if let acceso { ir(.clave(acceso)) }
            await leer()
        }
    }

    private func nuevaClave(_ p: OrgPromotor) {
        Task {
            var acceso: OrgAcceso? = nil
            _ = await accion.correr { acceso = try await servicio.contrasenaNueva(eventoId, p.id) }
            if let acceso { ir(.clave(acceso)) }
        }
    }

    private func quitar(_ p: OrgPromotor) {
        Task {
            guard await accion.correr({ try await servicio.quitarAcceso(eventoId, p.id) }) else { return }
            ir(.lista)
            aviso = "Acceso quitado."
            await leer()
        }
    }
}
