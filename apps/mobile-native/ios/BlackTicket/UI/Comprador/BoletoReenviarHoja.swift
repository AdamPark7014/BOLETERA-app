import SwiftUI

/// Hoja para confirmar el reenvío de los boletos de una orden al correo de la compra
/// (`POST orders/:publicId/resend`). El servidor limita los reenvíos (1 por minuto y 3 por hora):
/// si rechaza uno, se enseña su mensaje tal cual.
@MainActor
struct BoletoReenviarHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion

    let folio: String
    let evento: String

    private enum Fase {
        case confirmar
        case enviando
        case listo(String?)
        case fallo(String)
    }

    @State private var fase: Fase = .confirmar

    var body: some View {
        VStack(spacing: 16) {
            switch fase {
            case .confirmar, .enviando:
                confirmacion
            case .listo(let destino):
                resultadoListo(destino)
            case .fallo(let mensaje):
                resultadoFallo(mensaje)
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(piel.fondo)
        .interactiveDismissDisabled(estaEnviando)
    }

    private var estaEnviando: Bool {
        if case .enviando = fase { return true }
        return false
    }

    // MARK: Fases

    @ViewBuilder
    private var confirmacion: some View {
        IconoCuadro(sistema: "envelope.fill", color: ColorModulo.azul, lado: 52)
        Text("Reenviar boletos")
            .font(Tipografia.texto(20, .bold))
            .foregroundStyle(piel.tinta)
            .accessibilityAddTraits(.isHeader)
        Text("Mandamos otra vez al correo de la compra los boletos de \(evento). "
            + "Orden \(folio). Si no los ves, revisa tu carpeta de correo no deseado.")
            .font(Tipografia.texto(15))
            .foregroundStyle(piel.tintaSuave)
            .multilineTextAlignment(.center)
        Spacer(minLength: 4)
        BotonPrincipal(titulo: "Reenviar", icono: "paperplane.fill", cargando: estaEnviando) {
            tocarReenviar()
        }
        .disabled(estaEnviando)
        BotonTexto(titulo: "Cancelar", color: piel.tintaSuave) { cerrar() }
            .disabled(estaEnviando)
    }

    @ViewBuilder
    private func resultadoListo(_ destino: String?) -> some View {
        Image(systemName: "checkmark.circle.fill")
            .font(.system(size: 44, weight: .semibold))
            .foregroundStyle(piel.exito)
        Text("Reenviamos los boletos")
            .font(Tipografia.texto(20, .bold))
            .foregroundStyle(piel.tinta)
        Text(textoListo(destino))
            .font(Tipografia.texto(15))
            .foregroundStyle(piel.tintaSuave)
            .multilineTextAlignment(.center)
        Spacer(minLength: 4)
        BotonPrincipal(titulo: "Listo") { cerrar() }
    }

    @ViewBuilder
    private func resultadoFallo(_ mensaje: String) -> some View {
        Image(systemName: "xmark.octagon.fill")
            .font(.system(size: 44, weight: .semibold))
            .foregroundStyle(piel.peligro)
        Text("No se pudieron reenviar")
            .font(Tipografia.texto(20, .bold))
            .foregroundStyle(piel.tinta)
        Text(mensaje)
            .font(Tipografia.texto(15))
            .foregroundStyle(piel.tintaSuave)
            .multilineTextAlignment(.center)
        Spacer(minLength: 4)
        BotonPrincipal(titulo: "Intentar de nuevo") { fase = .confirmar }
        BotonTexto(titulo: "Cerrar", color: piel.tintaSuave) { cerrar() }
    }

    private func textoListo(_ destino: String?) -> String {
        guard let destino else { return "Reenviamos los boletos al correo de la orden." }
        return "Los mandamos a \(destino), el correo de la orden."
    }

    // MARK: Envío

    private func tocarReenviar() {
        guard !estaEnviando else { return }
        Task { await reenviar() }
    }

    private func reenviar() async {
        fase = .enviando
        do {
            let ruta = "orders/\(ApiComprador.segmento(folio))/resend"
            let datos: Data = try await sesion.api.post(ruta, json: [:])
            Haptica.exito()
            fase = .listo(Self.correoEnmascarado(datos))
        } catch {
            if esCancelacion(error) {
                fase = .confirmar
                return
            }
            Haptica.error()
            fase = .fallo(mensajeDe(error))
        }
    }

    /// El servidor responde `{ ok, sentTo }` con el correo ya enmascarado («j***@correo.com»).
    private static func correoEnmascarado(_ datos: Data) -> String? {
        guard let objeto = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else { return nil }
        guard let texto = (objeto["sentTo"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !texto.isEmpty else { return nil }
        return texto
    }
}
