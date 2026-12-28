import SwiftUI

/// «Mensajes»: lo que los organizadores le escriben al equipo y espera respuesta, de todos los eventos. Se abre uno y se contesta como en
/// cualquier chat. La API decide qué ve cada quien (`client-hub/inbox`). Gemela de `V4AdminMensajes.kt`.
@MainActor
struct V4AdminMensajesView: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    let alAtras: () -> Void

    @State private var lista: EstadoCarga<[SalaPendiente]> = .inicial
    @State private var modelo = PromotorSalaModelo()
    @State private var abierto: String? = nil
    @State private var texto = ""
    @State private var noAbrio = false

    var body: some View {
        VStack(spacing: 0) {
            V4AdminBarraEdicion(titulo: titulo, alAtras: atras)
            if abierto != nil { chat } else { bandeja }
        }
        .v4Fondo()
        .hojaMensaje(Binding<MensajeHoja?>(get: { modelo.mensaje }, set: { (nuevo: MensajeHoja?) in modelo.mensaje = nuevo }))
        .task(id: abierto) { await vigilar() }
    }

    private var titulo: String {
        guard abierto != nil else { return "Mensajes" }
        let t: String = modelo.hilo?.hilo.titulo ?? ""
        return t.isEmpty ? "Conversación" : t
    }

    private func atras() {
        guard abierto != nil else { return alAtras() }
        modelo.cerrarHilo()
        texto = ""
        abierto = nil
    }

    /// La lista cada 20 s; la conversación abierta, cada 8 s.
    private func vigilar() async {
        if let id = abierto {
            await abrir(id)
        } else {
            await cargar()
        }
        while !Task.isCancelled {
            try? await Task.sleep(nanoseconds: abierto == nil ? 20_000_000_000 : 8_000_000_000)
            if Task.isCancelled { return }
            if abierto == nil { await cargar() } else { await modelo.refrescarHilo(api: api) }
        }
    }

    private func abrir(_ id: String) async {
        noAbrio = false
        await modelo.abrir(api: api, hiloId: id)
        noAbrio = modelo.hilo == nil && !Task.isCancelled
    }

    private func cargar() async {
        if lista.valor == nil { lista = MemoriaDePantallas.estado("mensajes") }
        do {
            let nueva: [SalaPendiente] = try await PromotorSalaServicio(api: api).pendientes()
            lista = .listo(nueva)
            MemoriaDePantallas.guardar("mensajes", nueva)
        } catch {
            // Una lectura de fondo que falla no tira lo que ya se ve.
            if esCancelacion(error) || lista.valor != nil { return }
            lista = EstadoCarga<[SalaPendiente]>.desde(error)
        }
    }

    // MARK: Lista

    private var bandeja: some View {
        ScrollView {
            LazyVStack(spacing: V4Espacio.s3) {
                switch lista {
                case .inicial, .cargando:
                    ForEach(0..<4, id: \.self) { (_: Int) in V4EsqueletoTarjeta(alto: 96) }
                case .fallo(let mensaje, let sinSenal):
                    V4AdminMensaje(
                        glifo: sinSenal ? "wifi-slash" : "warning",
                        titulo: sinSenal ? "Sin señal" : "No se pudieron abrir los mensajes", detalle: mensaje,
                        tono: sinSenal ? .aviso : .malo, accionTitulo: "Reintentar", accion: { Task { await cargar() } })
                case .listo(let pendientes):
                    if pendientes.isEmpty {
                        V4AdminMensaje(
                            glifo: "check-circle", titulo: "Estás al día",
                            detalle: "Cuando un organizador escriba, su mensaje sale aquí.", modulo: "soporte")
                    }
                    ForEach(pendientes) { (p: SalaPendiente) in tarjeta(p) }
                }
            }
            .frame(maxWidth: Adaptable.anchoPanel)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s3)
            .padding(.bottom, V4Espacio.s6)
        }
        .refreshable { await cargar() }
    }

    private func tarjeta(_ p: SalaPendiente) -> some View {
        let c: V4Colores = piel.v4
        let h: SalaHilo = p.hilo
        let tema: String = SalaLogica.etiquetaDeTema(h.tema)
        return Button {
            Haptica.toque(.light)
            abierto = h.id
        } label: {
            V4Tarjeta {
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    HStack(spacing: V4Espacio.s3) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(h.titulo.isEmpty ? "Conversación" : h.titulo).font(V4Rol.fuerte.font).foregroundStyle(c.tx).lineLimit(2)
                            if !p.evento.isEmpty { Text(p.evento).font(V4Rol.etiqueta.font).foregroundStyle(c.tx2).lineLimit(1) }
                        }
                        .multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        if h.teToca {
                            Circle()
                                .fill(V4Degradado.acento("soporte", oscuro: piel.oscura))
                                .frame(width: 12, height: 12)
                                .accessibilityLabel("Sin contestar")
                        }
                    }
                    HStack(spacing: V4Espacio.s2) {
                        if h.prioridad == "URGENTE" || h.prioridad == "ALTA" {
                            V4Chip(texto: SalaLogica.etiquetaDePrioridad(h.prioridad), tono: h.prioridad == "URGENTE" ? .malo : .aviso)
                        }
                        if !tema.isEmpty { V4Chip(texto: tema) }
                        Spacer(minLength: 0)
                        Text(Formato.fechaHora(h.ultimoMensaje)).font(V4Rol.meta.font).foregroundStyle(c.tx3)
                    }
                }
            }
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }

    // MARK: Conversación

    @ViewBuilder private var chat: some View {
        if let hilo = modelo.hilo {
            ScrollViewReader { (lector: ScrollViewProxy) in
                ScrollView {
                    LazyVStack(spacing: V4Espacio.s2) {
                        ForEach(hilo.mensajes) { (m: SalaMensaje) in globo(m).id(m.id) }
                    }
                    .frame(maxWidth: Adaptable.anchoPanel)
                    .frame(maxWidth: .infinity)
                    .padding(.horizontal, V4Espacio.margen)
                    .padding(.vertical, V4Espacio.s3)
                }
                .defaultScrollAnchor(.bottom)
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: hilo.mensajes.count) { (_: Int, _: Int) in
                    if let ultimo = hilo.mensajes.last { withAnimation(V4Mov.suave) { lector.scrollTo(ultimo.id, anchor: .bottom) } }
                }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) { pie(hilo) }
        } else if !noAbrio {
            V4AdminCargando(texto: "Abriendo la conversación…").frame(maxHeight: .infinity)
        } else {
            V4AdminMensaje(
                glifo: "warning", titulo: "No se pudo abrir la conversación", tono: .malo, accionTitulo: "Reintentar",
                accion: { if let id = abierto { Task { await abrir(id) } } })
                .frame(maxHeight: .infinity)
        }
    }

    /// Lo tuyo a la derecha en el color del módulo; lo demás a la izquierda. Una nota interna lo dice: el organizador no la ve.
    @ViewBuilder private func globo(_ m: SalaMensaje) -> some View {
        let c: V4Colores = piel.v4
        if SalaLogica.esMensajeDePersona(m) {
            let suave: Color = m.mio ? Color.white.opacity(0.86) : c.tx2
            let forma = UnevenRoundedRectangle(
                topLeadingRadius: 20, bottomLeadingRadius: m.mio ? 20 : 6, bottomTrailingRadius: m.mio ? 6 : 20, topTrailingRadius: 20,
                style: .continuous)
            VStack(alignment: .leading, spacing: 2) {
                if !m.mio { Text(SalaLogica.autorDe(m)).font(V4Rol.etiqueta.font).foregroundStyle(suave) }
                if m.interno { Text("Nota interna").font(V4Rol.etiqueta.font).foregroundStyle(suave) }
                Text(m.texto)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(m.mio ? Color.white : c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                Text(Formato.fechaHora(m.creado)).font(V4Rol.meta.font).foregroundStyle(suave)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background {
                if m.mio { forma.fill(V4Degradado.de("soporte")) } else { forma.fill(c.card) }
            }
            .padding(m.mio ? .leading : .trailing, 48)
            .frame(maxWidth: .infinity, alignment: m.mio ? .trailing : .leading)
            .accessibilityElement(children: .combine)
        } else {
            Text(m.texto)
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx3)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
                .padding(.vertical, V4Espacio.s1)
        }
    }

    @ViewBuilder private func pie(_ hilo: SalaHiloAbierto) -> some View {
        VStack(spacing: V4Espacio.s2) {
            if hilo.puedeResponder && !hilo.hilo.resuelto { redactar }
            if hilo.puedeCambiarEstado {
                V4Boton(titulo: hilo.hilo.resuelto ? "Reabrir" : "Marcar resuelta", estilo: .secundario, alto: 48) {
                    Task { await modelo.marcar(api: api, resuelto: !hilo.hilo.resuelto) }
                }
                .disabled(modelo.enviando)
            }
        }
        .frame(maxWidth: Adaptable.anchoPanel)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, V4Espacio.margen)
        .padding(.vertical, V4Espacio.s2)
        .background(piel.v4.bg)
    }

    private var redactar: some View {
        let c: V4Colores = piel.v4
        let listo: Bool = SalaLogica.puedeEnviar(texto) && !modelo.enviando
        return HStack(alignment: .bottom, spacing: V4Espacio.s2) {
            TextField("Escribe tu respuesta", text: $texto, axis: .vertical)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx)
                .lineLimit(1...5)
                .padding(.horizontal, 18)
                .padding(.vertical, 14)
                .frame(minHeight: 52)
                .background(c.card, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
                .accessibilityIdentifier("mensajes-respuesta")
            Button {
                Task { if await modelo.responder(api: api, texto: texto) { texto = "" } }
            } label: {
                ZStack {
                    if listo { Circle().fill(V4Degradado.de("soporte")) } else { Circle().fill(c.bg2) }
                    if modelo.enviando {
                        ProgressView()
                    } else {
                        V4Glifo("paper-plane-tilt", .relleno, tam: 22).foregroundStyle(listo ? Color.white : c.tx3)
                    }
                }
                .frame(width: 52, height: 52)
                .contentShape(Circle())
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.94))
            .disabled(!listo)
            .accessibilityLabel("Enviar")
        }
    }
}
