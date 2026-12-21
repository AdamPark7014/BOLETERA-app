import SwiftUI

/// Lo mínimo de un boleto para enseñarlo en una hoja. No lleva la clave de firma del QR.
struct BoletoResumen: Identifiable, Hashable {
    let id: String
    let evento: String
    let ubicacion: String
}

/// Hoja para pasarle un boleto a otra persona (`POST tickets/transfer`).
///
/// El boleto no cambia de dueño al instante: el servidor le manda un correo a la otra persona y el boleto
/// pasa a su cuenta cuando lo acepta. Hasta entonces sigue siendo de quien lo ofreció y puede cancelarlo.
@MainActor
struct TransferirHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let boleto: BoletoResumen
    /// Se llama una sola vez, cuando el servidor aceptó la transferencia.
    var alTransferir: () -> Void = {}

    @State private var correo = ""
    @State private var mensaje = ""
    @State private var cargando = false
    @State private var fallo: String?
    @State private var intentado = false
    @State private var enviadoA: String?

    private static let maximoMensaje = 300

    /// La hoja v4 (teléfono vertical, letra normal); en iPad, iPhone acostado o letra enorme sigue la de siempre.
    private var usaV4: Bool {
        piel.v2 && V4InicioContenido.aplica(ancho: medidas.ancho) && claseVertical != .compact && !Adaptable.esLetraGrande(tamanoLetra)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: usaV4 ? V4Espacio.s4 : 16) {
                if usaV4 {
                    V4HojaTitulo(titulo: "Transferir boleto", subtitulo: "\(boleto.evento) · \(boleto.ubicacion)", alCerrar: { cerrar() })
                } else {
                    encabezado
                }
                if let destino = enviadoA {
                    if usaV4 { exitoV4(destino) } else { exito(destino) }
                } else {
                    if usaV4 { formularioV4 } else { formulario }
                }
            }
            .padding(usaV4 ? V4Espacio.margen : 20)
        }
        .scrollIndicators(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .background((usaV4 ? piel.v4.bg : piel.fondo).ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(usaV4 ? piel.v4.bg : piel.fondo)
        .presentationCornerRadius(usaV4 ? V4Radio.xxl : nil)
        .interactiveDismissDisabled(cargando)
        .onChange(of: mensaje) { _, nuevo in
            if nuevo.count > Self.maximoMensaje {
                mensaje = String(nuevo.prefix(Self.maximoMensaje))
            }
        }
    }

    // MARK: Partes

    private var encabezado: some View {
        HStack(spacing: 12) {
            IconoCuadro(sistema: "paperplane.fill", color: BtAccion.marca, lado: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text("Transferir boleto")
                    .font(Tipografia.texto(20, .bold))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text(boleto.evento)
                    .font(Tipografia.texto(14, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(2)
                Text(boleto.ubicacion)
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // MARK: Sistema v4

    @ViewBuilder
    private var formularioV4: some View {
        V4PagoAviso(
            texto: "Cuando la otra persona lo acepte, este boleto deja de ser tuyo y tu QR actual deja de funcionar. "
                + "Mientras no lo acepte sigue siendo tuyo y puedes cancelar la transferencia.",
            tono: .info
        )
        CampoBT(
            titulo: "Correo de quien lo recibe",
            texto: $correo,
            marcador: "nombre@correo.com",
            teclado: .emailAddress,
            contenido: .emailAddress,
            mayusculas: .never,
            corregir: false,
            error: errorCorreo
        )
        CampoBT(
            titulo: "Mensaje (opcional)",
            texto: $mensaje,
            marcador: "Ej. Nos vemos en la puerta"
        )
        if let fallo {
            V4PagoAviso(texto: fallo, tono: .error)
        }
        V4Boton(titulo: "Transferir boleto", glifo: "paper-plane-tilt", cargando: cargando) {
            tocarTransferir()
        }
        .disabled(cargando)
        V4Boton(titulo: "Cancelar", estilo: .texto, alto: V4Espacio.toque) { cerrar() }
            .disabled(cargando)
    }

    @ViewBuilder
    private func exitoV4(_ destino: String) -> some View {
        V4ReventaResultado(
            glifo: "check-circle", tono: .ok, titulo: "Transferencia enviada",
            detalle: "Le mandamos un correo a \(destino) con la liga para aceptar el boleto. "
                + "Hasta que lo acepte, el boleto sigue siendo tuyo y su QR funciona. "
                + "Si te arrepientes, puedes cancelar la transferencia desde el boleto.")
        V4Boton(titulo: "Listo") { cerrar() }
    }

    @ViewBuilder
    private var formulario: some View {
        BannerAviso(
            texto: "Cuando la otra persona lo acepte, este boleto deja de ser tuyo y tu QR actual deja de funcionar. "
                + "Mientras no lo acepte sigue siendo tuyo y puedes cancelar la transferencia.",
            tipo: .aviso
        )
        CampoBT(
            titulo: "Correo de quien lo recibe",
            texto: $correo,
            marcador: "nombre@correo.com",
            teclado: .emailAddress,
            contenido: .emailAddress,
            mayusculas: .never,
            corregir: false,
            error: errorCorreo
        )
        CampoBT(
            titulo: "Mensaje (opcional)",
            texto: $mensaje,
            marcador: "Ej. Nos vemos en la puerta"
        )
        if let fallo {
            BannerAviso(texto: fallo, tipo: .error)
        }
        BotonPrincipal(titulo: "Transferir boleto", icono: "paperplane.fill", cargando: cargando) {
            tocarTransferir()
        }
        .disabled(cargando)
        BotonTexto(titulo: "Cancelar", color: piel.tintaSuave) { cerrar() }
            .frame(maxWidth: .infinity)
            .disabled(cargando)
    }

    @ViewBuilder
    private func exito(_ destino: String) -> some View {
        VStack(spacing: 12) {
            IconoBT("checkmark.circle.fill", tam: 48)
                .font(.system(size: 44, weight: .semibold))
                .foregroundStyle(piel.exito)
            Text("Transferencia enviada")
                .font(Tipografia.texto(20, .bold))
                .foregroundStyle(piel.tinta)
            Text("Le mandamos un correo a \(destino) con la liga para aceptar el boleto. "
                + "Hasta que lo acepte, el boleto sigue siendo tuyo y su QR funciona. "
                + "Si te arrepientes, puedes cancelar la transferencia desde el boleto.")
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 8)
        .accessibilityElement(children: .combine)
        BotonPrincipal(titulo: "Listo") { cerrar() }
    }

    // MARK: Validación y envío

    private var errorCorreo: String? {
        guard intentado else { return nil }
        let limpio = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty { return "Escribe el correo de quien lo va a recibir." }
        if let problema = CompradorBoletosLogica.mensajeCorreo(limpio) { return problema }
        if let propio = sesion.usuario?.email, propio.caseInsensitiveCompare(limpio) == .orderedSame {
            return "Ese es tu mismo correo. Escribe el de quien lo va a recibir."
        }
        return nil
    }

    private func tocarTransferir() {
        guard !cargando else { return }
        intentado = true
        guard errorCorreo == nil else {
            Haptica.aviso()
            return
        }
        Task { await enviar() }
    }

    private func enviar() async {
        guard !cargando else { return }
        cargando = true
        fallo = nil
        defer { cargando = false }
        let destino = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            try await sesion.comprador.transferir(ticketId: boleto.id, correo: destino, mensaje: mensaje)
            Haptica.exito()
            enviadoA = destino
            alTransferir()
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            fallo = mensajeDe(error)
        }
    }
}
