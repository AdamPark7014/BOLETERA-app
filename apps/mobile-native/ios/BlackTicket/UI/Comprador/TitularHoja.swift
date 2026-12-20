import SwiftUI

/// «¿Quién va a entrar?»: el nombre que lleva el boleto y que ve quien revisa en la puerta (`PATCH tickets/transfer/holder/:ticketId`).
/// Se puede cambiar mientras el boleto sea de la cuenta y el evento no haya pasado. Gemelo de `HojaDeTitular` de Android.
@MainActor
struct TitularHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion

    let boleto: BoletoResumen
    let alGuardar: () -> Void

    @State private var nombre: String
    @State private var errorDelCampo: String?
    @State private var error: String?
    @State private var enviando = false

    init(boleto: BoletoResumen, nombreActual: String, alGuardar: @escaping () -> Void) {
        self.boleto = boleto
        self.alGuardar = alGuardar
        _nombre = State(initialValue: nombreActual)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            Text("¿Quién va a entrar?")
                .font(Tipo.titulo)
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            Text("El nombre sale en el boleto (\(boleto.ubicacion)) y lo ve quien revisa en la puerta. Puedes cambiarlo mientras el boleto sea tuyo.")
                .font(Tipo.secundario)
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
            CampoBT(
                titulo: "Nombre completo",
                texto: Binding(get: { nombre }, set: { nombre = String($0.prefix(120)); errorDelCampo = nil; error = nil }),
                contenido: .name, mayusculas: .words, error: errorDelCampo
            )
            if let error { BannerAviso(texto: error, tipo: .error) }
            Spacer(minLength: Esp.s)
            BotonBT(titulo: "Guardar nombre", estilo: .primario, cargando: enviando) {
                Task { await guardar() }
            }
            .disabled(enviando)
            .accessibilityIdentifier("titular.guardar")
            BotonBT(titulo: "Cancelar", estilo: .texto) { cerrar() }
                .disabled(enviando)
        }
        .padding(Esp.margen)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(piel.fondo)
        .interactiveDismissDisabled(enviando)
    }

    private func guardar() async {
        guard !enviando else { return }
        if let problema = ReglasDeCuenta.validarTitular(nombre) {
            errorDelCampo = problema
            Haptica.aviso()
            return
        }
        enviando = true
        error = nil
        defer { enviando = false }
        do {
            try await sesion.cuenta.ponerTitular(ticketId: boleto.id, nombre: nombre)
            Haptica.exito()
            alGuardar()
            cerrar()
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            self.error = mensajeDe(error)
        }
    }
}
