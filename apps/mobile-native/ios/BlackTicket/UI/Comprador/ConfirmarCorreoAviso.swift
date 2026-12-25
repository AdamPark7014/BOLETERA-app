import SwiftUI

/// Boletos: falta confirmar el correo. Lo comprado con la cuenta se ve igual; lo demás que va a ese correo, al
/// confirmarlo con un código, sin salir de la cuenta.
@MainActor
struct ConfirmarCorreoAviso: View {
    @Environment(SessionStore.self) private var sesion
    /// Ya confirmado: hay que volver a pedir los boletos.
    let alConfirmar: () -> Void

    @State private var pidiendo = false
    @State private var error: String?
    @State private var codigo: CodigoModelo?

    var body: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            V4PagoAviso(
                texto: error ?? "Confirma tu correo con un código para ver tus compras y boletos recibidos. "
                    + "Si habías puesto contraseña, deja de funcionar.",
                tono: error == nil ? .info : .error
            )
            V4Boton(titulo: "Mandarme el código", cargando: pidiendo) {
                Task { await pedir() }
            }
            .accessibilityIdentifier("boletos-confirmar-correo")
        }
        .sheet(isPresented: Binding(get: { codigo != nil }, set: { if !$0 { codigo = nil } })) {
            if let codigo {
                NavigationStack { CodigoView(modelo: codigo) }
            }
        }
    }

    private func pedir() async {
        guard !pidiendo, let correo = sesion.usuario?.email else { return }
        pidiendo = true
        error = nil
        defer { pidiendo = false }
        do {
            let vigencia: Int = try await sesion.pedirCodigo(correo: correo)
            let modelo = CodigoModelo(correo: correo, deAlta: false, vigenciaSegundos: vigencia)
            modelo.confirmando = true
            modelo.alEntrar = {
                codigo = nil
                alConfirmar()
            }
            codigo = modelo
        } catch {
            if esCancelacion(error) { return }
            self.error = ErrorCodigo.desde(error).mensaje
        }
    }
}
