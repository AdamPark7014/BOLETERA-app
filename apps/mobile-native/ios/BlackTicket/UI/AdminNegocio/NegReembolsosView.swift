import SwiftUI

// M-ADMIN-2 (iOS) · Reembolsos (sección de Órdenes): la cola con lo que falta por cerrar arriba. Tocar uno abre su detalle; ahí se
// ve la orden y, cuando el dinero ya salió del portal de pagos, se marca como completado. Solo para quien el API deja (ADMIN,
// SUPER_ADMIN y FINANCE). Gemela de `ReembolsosPantalla.kt` de Android.

enum NegFiltroReembolsos: String, CaseIterable, Identifiable {
    case porCerrar
    case completados
    case todos

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .porCerrar: return "Por cerrar"
        case .completados: return "Completados"
        case .todos: return "Todos"
        }
    }

    /// El `status` que se manda al API (`nil` = todos).
    var estado: String? {
        switch self {
        case .porCerrar: return "PENDING"
        case .completados: return "COMPLETED"
        case .todos: return nil
        }
    }
}

struct NegReembolsosView: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion

    /// Solo la plataforma (SUPER_ADMIN): sin acotar vería los reembolsos de todas las organizaciones mezclados.
    var organizacionId: String? = nil
    /// `false` dentro de Ventas: ahí el título y el selector ya dicen dónde se está.
    var conTitulo = true

    @State private var filtro: NegFiltroReembolsos = .porCerrar
    @State private var estado: EstadoCarga<[NegReembolso]> = .inicial
    @State private var siguiente: String? = nil
    @State private var hayMas = false
    @State private var cargandoMas = false
    @State private var falloMas = false
    @State private var aviso: String? = nil
    @State private var abierto: NegReembolso? = nil
    @State private var mensaje: MensajeHoja? = nil

    private var rol: String? { sesion.usuario?.role }

    var body: some View {
        VStack(spacing: 0) {
            if conTitulo { TopBarBT(titulo: "Reembolsos", subtitulo: subtitulo, margen: V4Espacio.margen) }
            NegChips(opciones: NegFiltroReembolsos.allCases, elegido: filtro, titulo: { (f: NegFiltroReembolsos) -> String in f.titulo }) {
                (f: NegFiltroReembolsos) in filtro = f
            }
            .padding(.bottom, Esp.s)
            ScrollView {
                VStack(spacing: Esp.s) { cuerpo }
                    .padding(.horizontal, V4Espacio.margen)
                    .padding(.bottom, Esp.xl)
                    .frame(maxWidth: 720)
                    .frame(maxWidth: .infinity)
            }
            .refreshable { await cargar(limpiar: false) }
        }
        .v4Fondo()
        .task(id: filtro.rawValue + "|" + (organizacionId ?? "")) { await cargar(limpiar: true) }
        .sheet(item: $abierto) { (r: NegReembolso) in
            NegReembolsoDetalleHoja(reembolso: r, rol: rol) { (texto: String, bien: Bool) in
                mensaje = bien ? MensajeHoja.exito(texto) : MensajeHoja.error(texto)
                Task { await cargar(limpiar: false) }
            }
        }
        .hojaMensaje($mensaje)
    }

    private var subtitulo: String? {
        guard let lista = estado.valor else { return nil }
        if lista.isEmpty { return nil }
        let n: Int = lista.count
        return hayMas ? "\(n)+ reembolsos" : (n == 1 ? "1 reembolso" : "\(n) reembolsos")
    }

    // MARK: Carga

    private func cargar(limpiar: Bool) async {
        let clave: String = "reembolsos-\(filtro)-\(organizacionId ?? "")"
        if limpiar || estado.valor == nil { estado = MemoriaDePantallas.estado(clave) }
        do {
            let pagina = try await NegServicio(api: api).reembolsos(estado: filtro.estado, cursor: nil, organizacionId: organizacionId)
            siguiente = pagina.siguiente
            hayMas = pagina.hayMas
            falloMas = false
            aviso = nil
            estado = .listo(pagina.reembolsos)
            if let nuevo = estado.valor { MemoriaDePantallas.guardar(clave, nuevo) }
        } catch {
            if esCancelacion(error) { return }
            if !limpiar, estado.valor != nil {
                aviso = "No pudimos actualizar la lista. Mostramos lo que ya tenías."
                return
            }
            estado = EstadoCarga<[NegReembolso]>.desde(error)
        }
    }

    private func masResultados() async {
        guard let actual = estado.valor, let cursor = siguiente, !cargandoMas else { return }
        cargandoMas = true
        falloMas = false
        defer { cargandoMas = false }
        do {
            let pagina = try await NegServicio(api: api).reembolsos(estado: filtro.estado, cursor: cursor, organizacionId: organizacionId)
            var ids: Set<String> = []
            for r in actual { ids.insert(r.id) }
            var nuevos: [NegReembolso] = actual
            for r in pagina.reembolsos where !ids.contains(r.id) { nuevos.append(r) }
            siguiente = pagina.siguiente
            hayMas = pagina.hayMas
            estado = .listo(nuevos)
        } catch {
            if esCancelacion(error) { return }
            falloMas = true
        }
    }

    // MARK: Cuerpo

    @ViewBuilder private var cuerpo: some View {
        switch estado {
        case .inicial, .cargando:
            ForEach(0..<4, id: \.self) { (_: Int) in
                RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous)
                    .fill(piel.bt.surface2)
                    .frame(height: 96)
                    .accessibilityHidden(true)
            }
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal) { Task { await cargar(limpiar: true) } }
        case .listo(let filas):
            if let aviso { BannerAviso(texto: aviso, tipo: .aviso) }
            if filas.isEmpty {
                EstadoVacioView(
                    icono: "ph_check_circle",
                    titulo: filtro == .porCerrar ? "Nada por cerrar" : "Sin reembolsos",
                    detalle: filtro == .porCerrar
                        ? "Todos los reembolsos pedidos ya están cerrados." : "Cuando se pida un reembolso aparecerá aquí.",
                    color: piel.exito, modulo: "reembolsos")
            }
            ForEach(filas) { (r: NegReembolso) in
                Button { abierto = r } label: { fila(r) }
                    .buttonStyle(EstiloPresionado())
                    .accessibilityHint("Abre el detalle del reembolso")
            }
            if hayMas {
                BotonBT(
                    titulo: falloMas ? "No se pudo cargar. Reintentar" : "Ver más", estilo: .secundario, cargando: cargandoMas
                ) {
                    Task { await masResultados() }
                }
            }
        }
    }

    private func fila(_ r: NegReembolso) -> some View {
        NegTarjeta {
            HStack(alignment: .top, spacing: Esp.s) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(r.titulo).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1).multilineTextAlignment(.leading)
                    Text(subtituloDeFila(r)).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2).multilineTextAlignment(.leading)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(Formato.pesos(r.importe, decimales: 2)).btRol(BtLetra.figure).foregroundStyle(piel.bt.text1)
            }
            HStack(spacing: Esp.s) {
                NegEtiqueta(texto: NegEstadoReembolso.etiqueta(r.estado), tono: NegReembolsosView.tono(r.estado))
                if r.parcial { NegEtiqueta(texto: "Parcial") }
                if let espera = textoDeEspera(r) {
                    Text(espera).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2).lineLimit(1)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func subtituloDeFila(_ r: NegReembolso) -> String {
        var partes: [String] = []
        if !r.folio.isEmpty { partes.append(r.folio) }
        if !r.evento.isEmpty { partes.append(r.evento) }
        return partes.joined(separator: " · ")
    }

    private func textoDeEspera(_ r: NegReembolso) -> String? {
        if r.abierto { return NegPaginaReembolsos.textoDeEspera(r.horasPendiente) }
        let cuando: String = Formato.fechaHora(r.procesado ?? r.solicitado)
        return cuando.isEmpty ? nil : cuando
    }

    static func tono(_ estado: String) -> NegEtiqueta.Tono {
        switch estado.uppercased() {
        case "COMPLETED": return .bueno
        case "PENDING": return .aviso
        case "FAILED", "DISPUTED": return .malo
        default: return .neutro
        }
    }
}

// MARK: Detalle de un reembolso y cierre

/// El detalle de un reembolso; si está pendiente y el rol puede, también se marca como completado (el dinero ya salió del portal).
struct NegReembolsoDetalleHoja: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel

    let reembolso: NegReembolso
    let rol: String?
    /// Lo que hay que decirle a la persona y si salió bien; quien llama recarga la cola.
    let alTerminar: (String, Bool) -> Void

    @State private var cerrando = false
    @State private var referencia = ""
    @State private var escrito = ""
    @State private var enviando = false
    @State private var cerrado = false
    @State private var error: String? = nil
    @Environment(\.dismiss) private var cerrar

    private var r: NegReembolso { reembolso }
    private var puedeCompletar: Bool { NegEstadoReembolso.puedeCompletar(rol: rol, estado: r.estado) && !cerrado }

    var body: some View {
        NegHojaMarco(
            titulo: Formato.pesos(r.importe, decimales: 2), subtitulo: "Reembolso de la orden \(r.folio)", puedeCerrar: !enviando
        ) {
            contenido
        } pie: {
            if puedeCompletar {
                BotonBT(titulo: "Marcar como completado", cargando: enviando) {
                    escrito = ""
                    cerrando = true
                }
                .disabled(enviando)
            }
        }
        .interactiveDismissDisabled(enviando)
        .hojaConfirmacion(
            $cerrando,
            titulo: "¿Ya devolviste \(Formato.pesos(r.importe, decimales: 2))?",
            mensaje: "Orden \(r.folio) de \(r.titulo). Al marcarlo completado el comprador recibe el aviso y no se puede deshacer. Escribe el importe para confirmar.",
            textoAccion: "Sí, ya se devolvió",
            peligro: true,
            accionHabilitada: NegImporte.confirmaElMonto(escrito, monto: r.importe),
            alConfirmar: { Task { await completar() } },
            contenido: {
                VStack(spacing: Esp.s) {
                    CampoBT(titulo: "Referencia del portal (opcional)", texto: $referencia, marcador: "Folio de la devolución", corregir: false)
                    CampoBT(
                        titulo: "Escribe \(Formato.pesos(r.importe, decimales: 2))", texto: $escrito, marcador: "0.00",
                        teclado: .decimalPad,
                        error: (!escrito.isEmpty && !NegImporte.confirmaElMonto(escrito, monto: r.importe)) ? "No es el importe" : nil)
                }
            })
    }

    @ViewBuilder private var contenido: some View {
        NegTarjeta {
            HStack {
                NegEtiqueta(
                    texto: cerrado ? "Completado" : NegEstadoReembolso.etiqueta(r.estado),
                    tono: NegReembolsosView.tono(cerrado ? "COMPLETED" : r.estado))
            }
            NegFilaDato(titulo: "Comprador", valor: r.titulo)
            if let correo = AdminCorreoRelleno.real(r.correo) { NegFilaDato(titulo: "Correo", valor: correo) }
            if !r.evento.isEmpty { NegFilaDato(titulo: "Evento", valor: r.evento) }
            NegFilaDato(titulo: "Motivo", valor: r.etiquetaDeMotivo)
            NegFilaDato(titulo: "Pedido", valor: r.solicitado.map { (s: String) -> String in Formato.fechaHora(s) } ?? "Sin dato")
            if let p = r.procesado { NegFilaDato(titulo: "Cerrado", valor: Formato.fechaHora(p)) }
            if r.abierto, let espera = NegPaginaReembolsos.textoDeEspera(r.horasPendiente) {
                NegFilaDato(titulo: "Pendiente", valor: espera, color: piel.bt.warn)
            }
        }
        NegTarjeta {
            NegFilaDato(titulo: "Total de la orden", valor: Formato.pesos(r.totalDeOrden, decimales: 2))
            if let c = r.cobrado { NegFilaDato(titulo: "Cobrado", valor: Formato.pesos(c, decimales: 2)) }
            NegFilaDato(titulo: "Este reembolso", valor: Formato.pesos(r.importe, decimales: 2))
            if let p = r.pasarela { NegFilaDato(titulo: "Pasarela", valor: p) }
            if let ref = r.referenciaDePasarela { NegFilaDato(titulo: "Referencia del cobro", valor: ref) }
        }
        if let notas = r.notas {
            NegTarjeta {
                Text("Notas").btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
                Text(notas).btRol(BtLetra.body).foregroundStyle(piel.bt.text1)
            }
        }
        if puedeCompletar {
            Text("Hazlo solo cuando el dinero ya salió del portal de pagos. Si el reembolso es total, los boletos de la orden vuelven a estar disponibles.")
                .btRol(BtLetra.caption)
                .foregroundStyle(piel.bt.text2)
        }
        if let error {
            BannerAviso(texto: error, tipo: .error)
        }
    }

    /// Cierra el reembolso. Un solo intento y sin reintento automático: si la respuesta no llega, se dice con claridad y la persona
    /// mira la cola antes de volver a tocar.
    private func completar() async {
        enviando = true
        error = nil
        defer { enviando = false }
        do {
            let yaEstaba: Bool = try await NegServicio(api: api).completarReembolso(id: r.id, referencia: referencia)
            cerrado = true
            alTerminar(yaEstaba ? "Otra persona ya lo había marcado como completado." : "Reembolso marcado como completado.", true)
            cerrar()
        } catch {
            if esCancelacion(error) { return }
            if let falla = error as? ApiError, (400..<500).contains(falla.codigo) {
                self.error = NegErrores.mensaje(error)
            } else {
                self.error = "No supimos si quedó cerrado. Cierra esta hoja y mira la cola de Reembolsos antes de volver a intentarlo."
            }
        }
    }
}
