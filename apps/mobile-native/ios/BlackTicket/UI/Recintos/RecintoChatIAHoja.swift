import SwiftUI

// «Editar con IA»: la persona escribe o dicta lo que quiere cambiar («quita la última fila de VIP», «junta Platea Baja y Alta»),
// la IA contesta con operaciones y el motor las aplica sobre el mapa. El resultado se ve en el mapa de atrás como PROPUESTA: la hoja
// se queda a media altura para poder verlo, y ahí mismo se aplica o se descarta. Nada se guarda sin que la persona lo pida.

struct RecintoChatIAHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    @Bindable var modelo: RecintoEditorModelo

    @State private var texto = ""
    @State private var dictado = DictadoVoz()
    @FocusState private var enfocado: Bool

    private static let maxTexto = 1500

    private static let ejemplos: [String] = [
        "Agrega 3 filas a la zona más cercana al escenario",
        "Cambia el color de la zona más barata a azul",
        "Quita la última fila de cada zona con butacas",
        "Une las dos zonas más pequeñas",
    ]

    var body: some View {
        VStack(spacing: 0) {
            encabezado
            conversacion
            if let p = modelo.propuesta { barraPropuesta(p) }
            entrada
        }
        .background(piel.fondo.ignoresSafeArea())
        .onDisappear { dictado.parar() }
    }

    // MARK: Encabezado

    private var encabezado: some View {
        HStack(spacing: Esp.m) {
            IconoBT("ph_sparkle", tam: 22).foregroundStyle(piel.bt.gold)
            VStack(alignment: .leading, spacing: 0) {
                Text("Editar con IA")
                    .btRol(BtLetra.headline)
                    .foregroundStyle(piel.bt.text1)
                    .accessibilityAddTraits(.isHeader)
                Text("Dime qué cambiar; lo ves en el mapa antes de aplicarlo.")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.text2)
            }
            Spacer(minLength: 0)
            Button { cerrar() } label: {
                IconoBT("ph_x", tam: 22)
                    .foregroundStyle(piel.bt.text1)
                    .frame(width: Alto.toque, height: Alto.toque)
                    .background(piel.bt.surface3, in: Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Cerrar")
        }
        .padding(.horizontal, Esp.margen)
        .padding(.top, Esp.m)
        .padding(.bottom, Esp.s)
    }

    // MARK: Conversación

    private var conversacion: some View {
        ScrollViewReader { (proxy: ScrollViewProxy) in
            ScrollView {
                VStack(alignment: .leading, spacing: Esp.m) {
                    if modelo.mensajes.isEmpty && !modelo.pensando {
                        introduccion
                    }
                    ForEach(modelo.mensajes) { (m: MensajeChat) in
                        burbuja(m).id(m.id)
                    }
                    if modelo.pensando {
                        pensando.id("pensando")
                    }
                    Color.clear.frame(height: 1).id("final")
                }
                .padding(.horizontal, Esp.margen)
                .padding(.vertical, Esp.s)
            }
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: modelo.mensajes.count) { _, _ in
                withAnimation(BtMov.standard(BtMov.base)) { proxy.scrollTo("final", anchor: .bottom) }
            }
            .onChange(of: modelo.pensando) { _, _ in
                withAnimation(BtMov.standard(BtMov.base)) { proxy.scrollTo("final", anchor: .bottom) }
            }
        }
    }

    private var introduccion: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text("Prueba con algo así")
                .btRol(BtLetra.overline)
                .foregroundStyle(piel.bt.text3)
            ForEach(Self.ejemplos, id: \.self) { (e: String) in
                Button { texto = e } label: {
                    HStack(spacing: Esp.s) {
                        IconoBT("ph_magic_wand", tam: 18).foregroundStyle(piel.bt.gold)
                        Text(e)
                            .btRol(BtLetra.callout)
                            .foregroundStyle(piel.bt.text1)
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, Esp.m)
                    .padding(.vertical, Esp.s)
                    .frame(maxWidth: .infinity, minHeight: Alto.toque, alignment: .leading)
                    .background(piel.bt.surface1, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(piel.bt.hairline, lineWidth: 1))
                    .contentShape(Rectangle())
                }
                .buttonStyle(EstiloPresionado())
            }
            Text("La IA no toca las zonas protegidas ni las que tienen boletos vendidos; te dirá qué no pudo hacer.")
                .btRol(BtLetra.caption)
                .foregroundStyle(piel.bt.text2)
                .padding(.top, Esp.s)
        }
    }

    private func burbuja(_ m: MensajeChat) -> some View {
        let esPersona = m.autor == .persona
        return VStack(alignment: .leading, spacing: Esp.s) {
            Text(m.texto)
                .btRol(BtLetra.body)
                .foregroundStyle(m.error ? piel.bt.danger : piel.bt.text1)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
            if !m.hechas.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(Array(m.hechas.enumerated()), id: \.offset) { item in
                        HStack(alignment: .top, spacing: Esp.s) {
                            IconoBT("ph_check_circle", tam: 16, relleno: true).foregroundStyle(piel.bt.success)
                            Text(item.element).btRol(BtLetra.callout).foregroundStyle(piel.bt.text1)
                        }
                    }
                }
                .accessibilityElement(children: .combine)
            }
            if !m.omitidas.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(Array(m.omitidas.enumerated()), id: \.offset) { item in
                        HStack(alignment: .top, spacing: Esp.s) {
                            IconoBT("ph_info", tam: 16).foregroundStyle(piel.bt.warn)
                            Text(item.element).btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
                        }
                    }
                }
                .accessibilityElement(children: .combine)
            }
        }
        .padding(Esp.m)
        .background(
            m.error ? piel.bt.dangerWash : (esPersona ? piel.bt.goldWash : piel.bt.surface1),
            in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .frame(maxWidth: .infinity, alignment: esPersona ? .trailing : .leading)
        .padding(.leading, esPersona ? Esp.xl : 0)
        .padding(.trailing, esPersona ? 0 : Esp.l)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(esPersona ? "Tú: \(m.texto)" : "IA: \(m.texto)")
    }

    private var pensando: some View {
        HStack(spacing: Esp.m) {
            ProgressView().tint(piel.bt.gold)
            VStack(alignment: .leading, spacing: 2) {
                TimelineView(.periodic(from: modelo.inicioPensando ?? Date(), by: 1)) { contexto in
                    let segundos = max(0, Int(contexto.date.timeIntervalSince(modelo.inicioPensando ?? contexto.date)))
                    Text("Pensando… \(segundos) s")
                        .btRol(BtLetra.bodyStrong)
                        .monospacedDigit()
                        .foregroundStyle(piel.bt.text1)
                }
                Text("Suele tardar de 5 a 25 segundos.")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.text2)
            }
            Spacer(minLength: 0)
            Button("Cancelar") { modelo.cancelarChat() }
                .font(BtLetra.bodyStrong.v4Font)
                .foregroundStyle(piel.bt.goldText)
                .frame(minHeight: BtTamano.tactilMinimo)
        }
        .padding(Esp.m)
        .background(piel.bt.surface1, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    // MARK: Propuesta

    private func barraPropuesta(_ p: PropuestaMapa) -> some View {
        HStack(spacing: Esp.s) {
            BotonBT(titulo: "Descartar", estilo: .secundario) { modelo.descartarPropuesta() }
            BotonBT(titulo: "Aplicar al mapa", icono: "ph_check") {
                modelo.aplicarPropuesta()
                cerrar()
            }
        }
        .padding(.horizontal, Esp.margen)
        .padding(.vertical, Esp.s)
        .background(piel.bt.goldWash)
    }

    // MARK: Entrada

    private var puedeEnviar: Bool {
        !modelo.pensando && !texto.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var entrada: some View {
        VStack(spacing: Esp.s) {
            switch dictado.estado {
            case .sinPermiso(let t), .noDisponible(let t):
                BannerAviso(texto: t, tipo: .aviso, tamano: 13)
            case .escuchando:
                HStack(spacing: Esp.s) {
                    Circle().fill(piel.bt.danger).frame(width: 8, height: 8)
                    Text("Escuchando… toca el micrófono para terminar")
                        .btRol(BtLetra.caption)
                        .foregroundStyle(piel.bt.text2)
                    Spacer(minLength: 0)
                }
            case .inactivo:
                EmptyView()
            }
            HStack(alignment: .bottom, spacing: Esp.s) {
                TextField("Qué quieres cambiar", text: $texto, axis: .vertical)
                    .lineLimit(1...4)
                    .font(BtLetra.body.v4Font)
                    .foregroundStyle(piel.bt.text1)
                    .focused($enfocado)
                    .submitLabel(.send)
                    .onSubmit { enviar() }
                    .padding(.horizontal, Esp.m)
                    .padding(.vertical, 14)
                    .frame(minHeight: BtTamano.campo)
                    .background(piel.bt.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
                    .onChange(of: texto) { _, nuevo in
                        if nuevo.count > Self.maxTexto { texto = String(nuevo.prefix(Self.maxTexto)) }
                    }
                    .accessibilityLabel("Qué quieres cambiar en el mapa")
                Button { alternarMicrofono() } label: {
                    IconoBT("ph_microphone", tam: 24, relleno: dictado.escuchando)
                        .foregroundStyle(dictado.escuchando ? piel.bt.onPrimary : piel.bt.goldText)
                        .frame(width: BtTamano.campo, height: BtTamano.campo)
                        .background(dictado.escuchando ? piel.bt.danger : piel.bt.goldWash, in: Circle())
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityLabel(dictado.escuchando ? "Dejar de dictar" : "Dictar con la voz")
                Button { enviar() } label: {
                    IconoBT("ph_paper_plane_tilt", tam: 24, relleno: true)
                        .foregroundStyle(piel.bt.onPrimary)
                        .frame(width: BtTamano.campo, height: BtTamano.campo)
                        .background(puedeEnviar ? AnyShapeStyle(piel.bt.primaryFill) : AnyShapeStyle(piel.bt.surface3), in: Circle())
                }
                .buttonStyle(EstiloPresionado())
                .disabled(!puedeEnviar)
                .accessibilityLabel("Enviar")
            }
        }
        .padding(.horizontal, Esp.margen)
        .padding(.top, Esp.s)
        .padding(.bottom, Esp.s)
        .background(piel.bt.canvas)
    }

    private func enviar() {
        guard puedeEnviar else { return }
        dictado.parar()
        modelo.enviarChat(texto)
        texto = ""
    }

    private func alternarMicrofono() {
        if dictado.escuchando {
            dictado.parar()
            return
        }
        dictado.olvidarAviso()
        let base = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            await dictado.empezar { (dicho: String) in
                texto = base.isEmpty ? dicho : base + " " + dicho
            }
        }
    }
}
