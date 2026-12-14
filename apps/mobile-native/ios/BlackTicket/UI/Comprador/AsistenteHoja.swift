import Observation
import SwiftUI

// «Pregúntale a Black Ticket»: una hoja con una conversación corta sobre UN evento. Se abre desde la ficha del evento y
// solo si el servidor tiene el asistente encendido (`GET smart-search/status`). La respuesta llega por partes
// (`POST smart-search/assistant`, `text/event-stream`) y se va escribiendo en el globo. El asistente responde con los
// datos de la ficha (puertas, zonas, accesibilidad, reembolso, transferencia): no habla de otros eventos ni manda ligas.

// MARK: Modelo

@MainActor
@Observable
final class AsistenteModelo {

    private(set) var mensajes: [MensajeAsistente] = []
    private(set) var respondiendo = false

    @ObservationIgnored private var tarea: Task<Void, Never>?

    var hayConversacion: Bool { !mensajes.isEmpty }

    /// Manda una pregunta. Ignora la vacía y cualquiera que llegue mientras todavía se está respondiendo (doble toque).
    func preguntar(_ texto: String, eventoId: String, api: ApiComprador, sesionId: String) {
        guard !respondiendo, let pregunta = AsistenteLogica.preguntaLimpia(texto) else { return }
        let id: UUID = agregarPregunta(pregunta)
        responder(id: id, eventoId: eventoId, pregunta: pregunta, api: api, sesionId: sesionId)
    }

    /// Pone la pregunta y un globo de respuesta «escribiendo»; devuelve el id de ese globo.
    func agregarPregunta(_ pregunta: String) -> UUID {
        let respuesta = MensajeAsistente(rol: .asistente, texto: "", estado: .escribiendo, pregunta: pregunta)
        mensajes.append(MensajeAsistente(rol: .persona, texto: pregunta))
        mensajes.append(respuesta)
        mensajes = AsistenteLogica.recortar(mensajes)
        return respuesta.id
    }

    /// Vuelve a pedir la respuesta que falló, en el mismo globo.
    func reintentar(_ id: UUID, eventoId: String, api: ApiComprador, sesionId: String) {
        guard !respondiendo,
              let indice = mensajes.firstIndex(where: { (m: MensajeAsistente) -> Bool in m.id == id }),
              let pregunta = mensajes[indice].pregunta else { return }
        mensajes[indice].texto = ""
        mensajes[indice].estado = .escribiendo
        responder(id: id, eventoId: eventoId, pregunta: pregunta, api: api, sesionId: sesionId)
    }

    /// Al cerrar la hoja: se corta la conexión y no queda nada escribiéndose.
    func cancelar() {
        tarea?.cancel()
        tarea = nil
        respondiendo = false
        if let indice = mensajes.lastIndex(where: { (m: MensajeAsistente) -> Bool in m.estado == .escribiendo }) {
            mensajes[indice].estado = AsistenteLogica.estadoAlInterrumpir(mensajes[indice].texto)
        }
    }

    private func responder(id: UUID, eventoId: String, pregunta: String, api: ApiComprador, sesionId: String) {
        respondiendo = true
        tarea?.cancel()
        let lineas = api.lineasDelAsistente(eventoId: eventoId, pregunta: pregunta, sesionId: sesionId)
        tarea = Task { [weak self] in
            await self?.leer(lineas, en: id)
        }
    }

    /// Lee el flujo y escribe en el globo `id`. Es lo que prueban las pruebas, con un flujo armado a mano.
    func leer(_ lineas: AsyncThrowingStream<String, Error>, en id: UUID) async {
        respondiendo = true
        do {
            lectura: for try await linea in lineas {
                for evento in AsistenteLogica.interpretar(linea: linea) {
                    switch evento {
                    case .texto(let trozo):
                        cambiar(id) { (m: inout MensajeAsistente) in m.texto = AsistenteLogica.acumular(m.texto, trozo) }
                    case .fin:
                        break lectura
                    case .error(_, let estado):
                        fallar(id, mensaje: AsistenteLogica.mensajeDeEstado(estado), sinSenal: false)
                        respondiendo = false
                        return
                    }
                }
            }
        } catch {
            if esCancelacion(error) || Task.isCancelled {
                respondiendo = false
                return
            }
            let causa = AsistenteLogica.mensajeParaError(error)
            fallar(id, mensaje: causa.mensaje, sinSenal: causa.sinSenal)
            respondiendo = false
            return
        }
        cambiar(id) { (m: inout MensajeAsistente) in
            m.texto = AsistenteLogica.textoFinal(m.texto)
            m.estado = .listo
        }
        respondiendo = false
        if let respuesta = mensajes.first(where: { (m: MensajeAsistente) -> Bool in m.id == id }) {
            AccessibilityNotification.Announcement("Respuesta del asistente. " + respuesta.texto).post()
        }
    }

    private func fallar(_ id: UUID, mensaje: String, sinSenal: Bool) {
        cambiar(id) { (m: inout MensajeAsistente) in
            // Si ya había llegado un pedazo de la respuesta se conserva; si no, el globo dice qué pasó.
            if m.texto.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { m.texto = mensaje }
            m.estado = .fallo(sinSenal: sinSenal)
        }
    }

    private func cambiar(_ id: UUID, _ cambio: (inout MensajeAsistente) -> Void) {
        guard let indice = mensajes.firstIndex(where: { (m: MensajeAsistente) -> Bool in m.id == id }) else { return }
        var copia: MensajeAsistente = mensajes[indice]
        cambio(&copia)
        mensajes[indice] = copia
    }
}

extension AsistenteLogica {
    /// Un globo que se quedó escribiendo cuando se cerró la hoja: con texto parcial queda «listo»; sin nada, como fallo.
    static func estadoAlInterrumpir(_ texto: String) -> MensajeAsistente.Estado {
        texto.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? .fallo(sinSenal: false) : .listo
    }
}

// MARK: Hoja

/// La hoja de la conversación. Entra por la ficha del evento (`EventoDetalleView`).
@MainActor
struct AsistenteHoja: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    @Environment(\.dismiss) private var cerrar

    let eventoId: String
    let eventoTitulo: String

    @State private var modelo = AsistenteModelo()
    @State private var borrador = ""
    @FocusState private var escribiendo: Bool

    private static let maximoBorrador = AsistenteLogica.maximoPregunta
    private static let anclaFinal = "asistente-final"

    var body: some View {
        VStack(spacing: 0) {
            encabezado
                .padding(.horizontal, Esp.margen)
                .padding(.top, Esp.l)
                .padding(.bottom, Esp.m)
            conversacion
            compositor
        }
        .frame(maxWidth: .infinity)
        .compradorAnchoLegible(Adaptable.anchoForma)
        .frame(maxWidth: .infinity)
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(piel.fondo)
        .onDisappear { modelo.cancelar() }
        .onChange(of: borrador) { (_: String, nuevo: String) in
            if nuevo.count > Self.maximoBorrador { borrador = String(nuevo.prefix(Self.maximoBorrador)) }
        }
    }

    // MARK: Partes

    private var encabezado: some View {
        HStack(alignment: .top, spacing: Esp.m) {
            IconoCuadro(sistema: "sparkles", color: ColorModulo.morado, lado: 44)
            VStack(alignment: .leading, spacing: Esp.mini) {
                Text("Pregúntale a Black Ticket")
                    .font(Tipo.subtitulo)
                    .foregroundStyle(piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text(eventoTitulo)
                    .font(Tipo.secundarioSemi)
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button {
                cerrar()
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(piel.tintaSuave)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityLabel("Cerrar")
        }
    }

    private var conversacion: some View {
        ScrollViewReader { (lector: ScrollViewProxy) in
            ScrollView {
                VStack(alignment: .leading, spacing: Esp.m) {
                    if modelo.hayConversacion {
                        ForEach(modelo.mensajes) { (mensaje: MensajeAsistente) in
                            globo(mensaje)
                                .id(mensaje.id)
                        }
                    } else {
                        inicio
                    }
                    Color.clear.frame(height: 1).id(Self.anclaFinal)
                }
                .padding(.horizontal, Esp.margen)
                .padding(.bottom, Esp.m)
            }
            .scrollIndicators(.hidden)
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: modelo.mensajes) { (_: [MensajeAsistente], _: [MensajeAsistente]) in
                irAlFinal(lector)
            }
        }
    }

    private func irAlFinal(_ lector: ScrollViewProxy) {
        if sinMovimiento {
            lector.scrollTo(Self.anclaFinal, anchor: .bottom)
        } else {
            withAnimation(.easeOut(duration: 0.2)) { lector.scrollTo(Self.anclaFinal, anchor: .bottom) }
        }
    }

    /// Antes de la primera pregunta: qué hace el asistente y preguntas que sí sabe contestar.
    private var inicio: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            BannerAviso(
                texto: "Responde con los datos de este evento: puertas, zonas, accesibilidad, reembolso y transferencia. "
                    + "Es una inteligencia artificial: para dudas de tu compra, revisa Ayuda.",
                tipo: .info
            )
            Text("Prueba preguntando")
                .font(Tipo.secundarioNegrita)
                .foregroundStyle(piel.tintaSuave)
                .accessibilityAddTraits(.isHeader)
            VStack(alignment: .leading, spacing: Esp.s) {
                ForEach(AsistenteLogica.sugerencias, id: \.self) { (pregunta: String) in
                    ChipBT(titulo: pregunta, icono: "questionmark.bubble") {
                        enviar(pregunta)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func globo(_ mensaje: MensajeAsistente) -> some View {
        switch mensaje.rol {
        case .persona:
            HStack(spacing: 0) {
                Spacer(minLength: Esp.xl)
                Text(mensaje.texto)
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.sobreAcento)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, Esp.m)
                    .padding(.vertical, Esp.s)
                    .background(piel.acento, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Tú: " + mensaje.texto)
        case .asistente:
            HStack(spacing: 0) {
                respuesta(mensaje)
                Spacer(minLength: Esp.l)
            }
        }
    }

    @ViewBuilder
    private func respuesta(_ mensaje: MensajeAsistente) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            switch mensaje.estado {
            case .escribiendo where mensaje.texto.isEmpty:
                HStack(spacing: Esp.s) {
                    if !sinMovimiento { ProgressView().tint(piel.acento) }
                    Text("Pensando…")
                        .font(Tipo.cuerpo)
                        .foregroundStyle(piel.tintaSuave)
                }
            case .escribiendo, .listo:
                Text(mensaje.texto)
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)
            case .fallo(let sinSenal):
                HStack(alignment: .top, spacing: Esp.s) {
                    Image(systemName: sinSenal ? "wifi.slash" : "exclamationmark.triangle.fill")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(piel.peligroTexto)
                        .accessibilityHidden(true)
                    Text(mensaje.texto)
                        .font(Tipo.cuerpo)
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if mensaje.pregunta != nil {
                    BotonTexto(titulo: "Reintentar", color: piel.acento, tamano: 15) {
                        modelo.reintentar(
                            mensaje.id, eventoId: eventoId, api: sesion.comprador,
                            sesionId: BuscarInteligenteLogica.sesionId()
                        )
                    }
                    .disabled(modelo.respondiendo)
                }
            }
        }
        .padding(.horizontal, Esp.m)
        .padding(.vertical, Esp.s)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(piel.borde, lineWidth: 1)
        )
        .accessibilityElement(children: .combine)
        .accessibilityLabel(etiquetaAccesible(mensaje))
        .accessibilityAddTraits(mensaje.estado == .escribiendo ? .updatesFrequently : [])
    }

    private func etiquetaAccesible(_ mensaje: MensajeAsistente) -> String {
        switch mensaje.estado {
        case .escribiendo where mensaje.texto.isEmpty: return "Asistente: pensando"
        case .fallo: return "Asistente: " + mensaje.texto + ". Hay un botón para reintentar."
        default: return "Asistente: " + mensaje.texto
        }
    }

    /// Campo y botón de enviar, fijos abajo. Una sola línea: el teclado manda con «Enviar».
    private var compositor: some View {
        HStack(spacing: Esp.s) {
            TextField("Pregunta algo de este evento", text: $borrador)
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tinta)
                .tint(piel.acento)
                .submitLabel(.send)
                .focused($escribiendo)
                .onSubmit { enviar(borrador) }
                .padding(.horizontal, Esp.m)
                .frame(minHeight: 48)
                .background(piel.superficie, in: Capsule())
                .overlay(Capsule().stroke(piel.borde, lineWidth: 1))
                .accessibilityLabel("Tu pregunta")
            Button {
                enviar(borrador)
            } label: {
                Image(systemName: "arrow.up")
                    .font(.system(size: 17, weight: .bold))
                    .foregroundStyle(puedeEnviar ? piel.sobreAcento : piel.tintaSuave)
                    .frame(width: 48, height: 48)
                    .background(puedeEnviar ? piel.acento : piel.superficie, in: Circle())
                    .overlay(Circle().stroke(puedeEnviar ? Color.clear : piel.borde, lineWidth: 1))
                    .contentShape(Circle())
            }
            .buttonStyle(EstiloPresionado())
            .disabled(!puedeEnviar)
            .accessibilityLabel("Enviar pregunta")
        }
        .padding(.horizontal, Esp.margen)
        .padding(.top, Esp.s)
        .padding(.bottom, Esp.m)
        .background(piel.fondo)
    }

    private var puedeEnviar: Bool {
        !modelo.respondiendo && AsistenteLogica.preguntaLimpia(borrador) != nil
    }

    private func enviar(_ texto: String) {
        guard !modelo.respondiendo, AsistenteLogica.preguntaLimpia(texto) != nil else { return }
        Haptica.toque(.light)
        modelo.preguntar(
            texto, eventoId: eventoId, api: sesion.comprador, sesionId: BuscarInteligenteLogica.sesionId()
        )
        borrador = ""
    }
}
