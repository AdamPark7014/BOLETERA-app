import SwiftUI

/// «Transferencias»: aceptar un boleto que te mandaron (con el código del correo o con un toque si ya está aquí) y ver y
/// cancelar las que tú mandaste mientras nadie las acepte (`GET tickets/transfer/mine`, `POST …/accept`, `POST …/:id/cancel`).
/// Gemelo de `ui/comprador/TransferenciasScreen.kt` (Android). Aceptar un boleto lo mete en «Boletos» con su QR propio.
///
/// No lleva su propio `NavigationStack`: la empuja el Perfil.
@MainActor
@Observable
final class TransferenciasModelo {
    var estado: EstadoCarga<Transferencias> = .inicial
    var cargando = false

    func cargar(_ cuenta: ApiCuenta) async {
        guard !cargando else { return }
        cargando = true
        defer { cargando = false }
        let habia: Transferencias? = estado.valor
        if habia == nil { estado = .cargando }
        do {
            estado = .listo(try await cuenta.transferencias())
        } catch {
            if esCancelacion(error) { return }
            if habia == nil { estado = .desde(error) }
        }
    }
}

@MainActor
struct TransferenciasView: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    @Environment(CompradorNavegacion.self) private var nav
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @Environment(\.dismiss) private var cerrar

    /// Lleva a la pestaña de boletos y cierra esta pantalla (lo decide quien la empujó).
    var alVerBoletos: () -> Void = {}

    @State private var modelo = TransferenciasModelo()
    @State private var verCodigo = false
    @State private var aCancelar: Transferencia?
    @State private var confirmandoCancelar = false
    @State private var aceptando: String?
    @State private var cancelando: String?
    @State private var aviso: String?
    @State private var errorDeAccion: String?

    /// Transferencias v4 (teléfono vertical, letra normal); en iPad, iPhone acostado o letra enorme sigue la de siempre.
    private var usaV4: Bool {
        piel.v2 && V4InicioContenido.aplica(ancho: medidas.ancho) && claseVertical != .compact && !Adaptable.esLetraGrande(tamanoLetra)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: usaV4 ? V4Espacio.s4 : Esp.m) {
                if usaV4 {
                    V4PantallaTitulo(titulo: "Transferencias", alVolver: { cerrar() })
                    if let aviso { V4TransferenciaExito(texto: aviso, alVerBoletos: alVerBoletos) }
                    if let errorDeAccion { V4PagoAviso(texto: errorDeAccion, tono: .error) }
                    V4TransferenciaCodigo { verCodigo = true }
                } else {
                    EncabezadoPantalla(titulo: "Transferencias")
                    if let aviso { avisoDeExito(aviso) }
                    if let errorDeAccion { BannerAviso(texto: errorDeAccion, tipo: .error) }
                    tarjetaDeCodigo
                }
                contenido
            }
            .padding(.horizontal, usaV4 ? V4Espacio.margen : Esp.margen)
            .padding(.top, usaV4 ? V4Espacio.s2 : Esp.mini)
            .padding(.bottom, usaV4 ? V4Espacio.s8 : Esp.xl)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
        .scrollIndicators(.hidden)
        .refreshable { await modelo.cargar(sesion.cuenta) }
        .background((usaV4 ? piel.v4.bg : piel.fondo).ignoresSafeArea())
        .ocultaBarraInferior()
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(piel.fondo, for: .navigationBar)
        .toolbarColorScheme(piel.esquema, for: .navigationBar)
        .toolbar(usaV4 ? Visibility.hidden : Visibility.visible, for: .navigationBar)
        .background { if usaV4 { HabilitarGestoDeVolver() } }
        .task { await modelo.cargar(sesion.cuenta) }
        .sheet(isPresented: $verCodigo) {
            CodigoDeTransferenciaHoja { alAceptarUnBoleto() }
        }
        .hojaConfirmacionV4(
            $confirmandoCancelar,
            v4: usaV4,
            titulo: "¿Cancelar esta transferencia?",
            mensaje: "El boleto sigue siendo tuyo y el código que mandaste deja de servir.",
            textoAccion: "Cancelar transferencia",
            textoCancelar: "No, conservarla",
            peligro: true
        ) {
            if let t = aCancelar { Task { await cancelar(t) } }
        }
    }

    // MARK: Partes

    private func avisoDeExito(_ texto: String) -> some View {
        HStack(spacing: Esp.s) {
            IconoBT("ph_check_circle", tam: 24, relleno: true).foregroundStyle(piel.exito)
            Text(texto).font(Tipo.cuerpoSemi).foregroundStyle(piel.tinta)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button("Ver boletos", action: alVerBoletos)
                .font(Tipo.cuerpoSemi).foregroundStyle(piel.acento)
                .frame(minHeight: Alto.toque)
        }
        .padding(Esp.m)
        .background(piel.exito.opacity(0.14), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }

    /// «Tengo un código»: siempre a la mano, aunque no haya nada en la lista. Una sola tarjeta, un solo botón.
    private var tarjetaDeCodigo: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            HStack(spacing: Esp.m) {
                ZStack {
                    Circle().fill(ColorModulo.oro.opacity(0.14))
                    IconoBT("ph_gift", tam: 24).foregroundStyle(piel.acento)
                }
                .frame(width: 44, height: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text("¿Te mandaron un boleto?").font(Tipo.cuerpoSemi).foregroundStyle(piel.tinta)
                    Text("Escribe el código que llegó a tu correo.").font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            BotonBT(titulo: "Tengo un código", estilo: .secundario, icono: "ph_key") { verCodigo = true }
        }
        .tarjeta(piel)
    }

    @ViewBuilder
    private var contenido: some View {
        switch modelo.estado {
        case .inicial, .cargando:
            if usaV4 {
                V4EsqueletoLista(filas: 2, alto: 160)
                    .accessibilityLabel("Cargando tus transferencias")
            } else {
                EsqueletoLista(filas: 2, alto: 76)
                    .accessibilityLabel("Cargando tus transferencias")
            }
        case .fallo(let mensaje, let sinSenal):
            if usaV4 {
                V4EstadoError(mensaje: mensaje, sinSenal: sinSenal) { Task { await modelo.cargar(sesion.cuenta) } }
            } else {
                EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal) { Task { await modelo.cargar(sesion.cuenta) } }
            }
        case .listo(let datos):
            lista(datos)
        }
    }

    @ViewBuilder
    private func lista(_ datos: Transferencias) -> some View {
        let porAceptar: [Transferencia] = datos.pendientesPorAceptar
        let recibidas: [Transferencia] = datos.recibidas.filter { $0.estado != .pendiente }
        if porAceptar.isEmpty && datos.enviadas.isEmpty && recibidas.isEmpty {
            if usaV4 {
                V4EstadoPantalla(
                    clave: "transferencias", glifo: "paper-plane-tilt", color: V4Modulos.azul,
                    titulo: "Aún no hay transferencias",
                    detalle: "Para regalar un boleto, ábrelo y toca Transferir. Aquí verás lo que mandas y lo que recibes.",
                    accionTitulo: "Ver mis boletos", accion: alVerBoletos
                )
            } else {
                EstadoVacioView(
                    icono: "ph_paper_plane_tilt",
                    titulo: "Aún no hay transferencias",
                    detalle: "Para regalar un boleto, ábrelo y toca Transferir. Aquí verás lo que mandas y lo que recibes.",
                    color: ColorModulo.azul,
                    accionTitulo: "Ver mis boletos",
                    accion: alVerBoletos
                )
            }
        } else {
            if !porAceptar.isEmpty {
                seccion("Por aceptar") {
                    ForEach(porAceptar) { (t: Transferencia) in
                        filaDe(t, enviada: false, accion: "Aceptar", trabajando: aceptando == t.id) { Task { await aceptar(t) } }
                    }
                }
            }
            if !datos.enviadas.isEmpty {
                seccion("Las que mandaste") {
                    ForEach(datos.enviadas) { (t: Transferencia) in
                        filaDe(
                            t, enviada: true, accion: t.estado == .pendiente ? "Cancelar" : nil, trabajando: cancelando == t.id
                        ) {
                            aCancelar = t
                            confirmandoCancelar = true
                        }
                    }
                }
            }
            if !recibidas.isEmpty {
                seccion("Las que recibiste") {
                    ForEach(recibidas) { (t: Transferencia) in
                        filaDe(t, enviada: false, accion: nil, trabajando: false) {}
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func filaDe(
        _ t: Transferencia, enviada: Bool, accion: String?, trabajando: Bool, alAccionar: @escaping () -> Void
    ) -> some View {
        if usaV4 {
            V4TransferenciaFila(transferencia: t, enviada: enviada, accion: accion, trabajando: trabajando, alAccionar: alAccionar)
        } else {
            FilaDeTransferencia(transferencia: t, enviada: enviada, accion: accion, trabajando: trabajando, alAccionar: alAccionar)
        }
    }

    @ViewBuilder
    private func seccion<Contenido: View>(_ titulo: String, @ViewBuilder _ contenido: () -> Contenido) -> some View {
        if usaV4 {
            V4TransferenciaSeccion(titulo: titulo) { contenido() }
        } else {
            VStack(alignment: .leading, spacing: Esp.s) {
                Text(titulo.uppercased())
                    .font(Tipo.etiquetaNegrita).foregroundStyle(piel.tintaSuave)
                    .padding(.leading, Esp.mini).padding(.top, Esp.s)
                    .accessibilityAddTraits(.isHeader)
                contenido()
            }
        }
    }

    // MARK: Acciones

    /// Un boleto entró a la cuenta: la cartera se vuelve a pedir y Boletos se entera.
    private func alAceptarUnBoleto() {
        verCodigo = false
        errorDeAccion = nil
        aviso = "Listo: el boleto ya está en tu cuenta."
        nav.boletosCambiaron()
        Task {
            await nav.refrescarCuenta(api: sesion.comprador)
            await modelo.cargar(sesion.cuenta)
        }
    }

    private func aceptar(_ t: Transferencia) async {
        guard aceptando == nil else { return }
        aceptando = t.id
        errorDeAccion = nil
        defer { aceptando = nil }
        do {
            try await sesion.cuenta.aceptarTransferencia(codigo: t.codigo)
            Haptica.exito()
            alAceptarUnBoleto()
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            errorDeAccion = mensajeDe(error)
        }
    }

    private func cancelar(_ t: Transferencia) async {
        guard cancelando == nil else { return }
        cancelando = t.id
        errorDeAccion = nil
        aCancelar = nil
        defer { cancelando = nil }
        do {
            try await sesion.cuenta.cancelarTransferencia(id: t.id)
            Haptica.exito()
            nav.boletosCambiaron()
            await modelo.cargar(sesion.cuenta)
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            errorDeAccion = mensajeDe(error)
        }
    }
}

/// Una transferencia: evento, cuándo y dónde, a quién (el correo va enmascarado), cómo va y, si se puede, su botón.
private struct FilaDeTransferencia: View {
    @Environment(\.piel) private var piel
    let transferencia: Transferencia
    let enviada: Bool
    let accion: String?
    let trabajando: Bool
    let alAccionar: () -> Void

    private var color: Color {
        switch transferencia.estado {
        case .pendiente: return ColorModulo.azul
        case .aceptada: return piel.exito
        case .cancelada: return ColorModulo.morado
        case .vencida: return piel.aviso
        }
    }

    private var detalle: String {
        var partes: [String] = []
        if transferencia.inicio != nil {
            partes.append(Formato.fechaHoraDelEvento(transferencia.inicio, zonaId: transferencia.zonaHorariaId))
        }
        if let zona = transferencia.zona, !zona.isEmpty { partes.append(zona) }
        return partes.joined(separator: " · ")
    }

    var body: some View {
        let nombre: String = (transferencia.evento?.isEmpty == false ? transferencia.evento : nil) ?? "Boleto"
        return VStack(alignment: .leading, spacing: Esp.s) {
            HStack(spacing: Esp.m) {
                ZStack {
                    Circle().fill(color.opacity(0.14))
                    IconoBT(enviada ? "ph_paper_plane_tilt" : "ph_tray", tam: 24).foregroundStyle(color)
                }
                .frame(width: 44, height: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text(nombre).font(Tipo.cuerpoSemi).foregroundStyle(piel.tinta).lineLimit(2)
                    if !detalle.isEmpty {
                        Text(detalle).font(Tipo.secundario).foregroundStyle(piel.tintaSuave).lineLimit(2)
                    }
                    if enviada {
                        Text("Para \(correoEnmascaradoParaMostrar(transferencia.correo))")
                            .font(Tipo.secundario).foregroundStyle(piel.tintaSuave).lineLimit(1)
                    }
                    Text(transferencia.estado.texto(enviada: enviada))
                        .font(Tipo.secundarioSemi).foregroundStyle(piel.tinta)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            if let mensaje = transferencia.mensaje, !mensaje.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                Text("«\(mensaje)»").font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let accion {
                BotonBT(titulo: accion, estilo: enviada ? .secundario : .primario, cargando: trabajando, peligro: enviada, accion: alAccionar)
                    .disabled(trabajando)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .tarjeta(piel)
    }
}

/// «Aceptar un boleto»: el código TRF del correo (`POST tickets/transfer/accept`).
@MainActor
private struct CodigoDeTransferenciaHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let alAceptar: () -> Void

    @State private var codigo = ""
    @State private var errorDeCampo: String?
    @State private var fallo: String?
    @State private var enviando = false

    private var usaV4: Bool {
        piel.v2 && V4InicioContenido.aplica(ancho: medidas.ancho) && claseVertical != .compact && !Adaptable.esLetraGrande(tamanoLetra)
    }

    var body: some View {
        if usaV4 {
            HojaAjustada { cuerpoV4 }
                .presentationBackground(piel.v4.bg)
                .presentationCornerRadius(V4Radio.xxl)
                .interactiveDismissDisabled(enviando)
        } else {
            HojaAjustada {
                VStack(alignment: .leading, spacing: Esp.m) {
                    Text("Aceptar un boleto").font(Tipo.grande).foregroundStyle(piel.tinta)
                        .accessibilityAddTraits(.isHeader)
                    Text("Escribe el código del correo que te mandaron (empieza con TRF). Tu cuenta debe usar ese mismo correo.")
                        .font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                    campoCodigo
                    if let fallo { BannerAviso(texto: fallo, tipo: .error) }
                    BotonBT(titulo: "Aceptar boleto", cargando: enviando) { Task { await aceptar() } }
                        .disabled(enviando)
                    BotonBT(titulo: "Cancelar", estilo: .texto) { cerrar() }.disabled(enviando)
                }
            }
            .interactiveDismissDisabled(enviando)
        }
    }

    private var campoCodigo: some View {
        CampoBT(
            titulo: "Código de transferencia",
            texto: Binding(get: { codigo }, set: { codigo = String($0.prefix(48)); errorDeCampo = nil }),
            marcador: "TRF-XXXXXXXX", teclado: .asciiCapable, mayusculas: .characters, corregir: false,
            error: errorDeCampo, alAceptar: { Task { await aceptar() } }
        )
    }

    private var cuerpoV4: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s4) {
            V4HojaTitulo(
                titulo: "Aceptar un boleto",
                subtitulo: "Escribe el código del correo que te mandaron (empieza con TRF). Tu cuenta debe usar ese mismo correo.",
                alCerrar: { cerrar() }
            )
            campoCodigo
            if let fallo { V4PagoAviso(texto: fallo, tono: .error) }
            V4Boton(titulo: "Aceptar boleto", glifo: "check-circle", cargando: enviando) { Task { await aceptar() } }
                .disabled(enviando)
            V4Boton(titulo: "Cancelar", estilo: .texto, alto: V4Espacio.toque) { cerrar() }.disabled(enviando)
        }
    }

    private func aceptar() async {
        guard !enviando else { return }
        guard let normal = normalizarCodigoDeTransferencia(codigo) else {
            errorDeCampo = "El código tiene la forma TRF-XXXXXXXX. Revisa el correo."
            Haptica.aviso()
            return
        }
        enviando = true
        fallo = nil
        defer { enviando = false }
        do {
            try await sesion.cuenta.aceptarTransferencia(codigo: normal)
            Haptica.exito()
            alAceptar()
        } catch {
            if esCancelacion(error) { return }
            fallo = mensajeDe(error)
        }
    }
}
