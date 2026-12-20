import SwiftUI

/// Un boleto de los que se pueden mandar a otra persona.
struct BoletoParaRepartir: Identifiable, Hashable {
    let id: String
    let ubicacion: String
}

/// «Repartir boletos»: se escribe el correo de cada persona y se mandan todos de una vez (`POST tickets/transfer/bulk`).
/// A cada quien le llega un correo con el código para aceptar su boleto; mientras no lo acepte, el boleto sigue siendo tuyo.
/// Los boletos sin correo se quedan contigo. Si alguno no sale, queda marcado y se puede volver a intentar sin tocar los demás.
@MainActor
struct RepartirHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion

    let evento: String
    let boletos: [BoletoParaRepartir]
    /// Se llama cuando salió al menos un boleto (para que Boletos se ponga al día).
    var alRepartir: () -> Void = {}

    @State private var correos: [String: String] = [:]
    @State private var errores: [String: String] = [:]
    @State private var enviados: Set<String> = []
    @State private var enviando = false
    @State private var fallo: String?
    @State private var resumen: String?

    private var pendientes: [BoletoParaRepartir] {
        boletos.filter { (b: BoletoParaRepartir) -> Bool in !enviados.contains(b.id) }
    }

    private var conCorreo: [BoletoParaRepartir] {
        pendientes.filter { (b: BoletoParaRepartir) -> Bool in
            !(correos[b.id] ?? "").trimmingCharacters(in: .whitespaces).isEmpty
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                encabezado
                if let resumen { BannerAviso(texto: resumen, tipo: enviados.isEmpty ? .error : .exito) }
                if pendientes.isEmpty {
                    BotonBT(titulo: "Listo", estilo: .primario) { cerrar() }
                } else {
                    formulario
                }
            }
            .padding(Esp.margen)
        }
        .scrollIndicators(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationBackground(piel.fondo)
        .interactiveDismissDisabled(enviando)
    }

    private var encabezado: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Repartir boletos")
                .font(Tipo.titulo)
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            Text(evento)
                .font(Tipo.cuerpoSemi)
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(2)
        }
    }

    @ViewBuilder
    private var formulario: some View {
        Text("Escribe el correo de cada persona. A cada quien le mandamos un correo con el código para aceptar su boleto. Los que dejes en blanco se quedan contigo.")
            .font(Tipo.secundario)
            .foregroundStyle(piel.tintaSuave)
            .fixedSize(horizontal: false, vertical: true)
        ForEach(pendientes) { (b: BoletoParaRepartir) in
            CampoBT(
                titulo: b.ubicacion,
                texto: Binding(
                    get: { correos[b.id] ?? "" },
                    set: { (nuevo: String) in
                        correos[b.id] = nuevo
                        errores[b.id] = nil
                        fallo = nil
                    }
                ),
                marcador: "nombre@correo.com",
                teclado: .emailAddress,
                contenido: .emailAddress,
                mayusculas: .never,
                corregir: false,
                error: errores[b.id]
            )
        }
        if let fallo { BannerAviso(texto: fallo, tipo: .error) }
        BotonBT(
            titulo: conCorreo.count == 1 ? "Mandar 1 boleto" : "Mandar \(conCorreo.count) boletos",
            estilo: .primario,
            icono: "paperplane.fill",
            cargando: enviando
        ) {
            Task { await mandar() }
        }
        .disabled(enviando || conCorreo.isEmpty)
        .accessibilityIdentifier("repartir.mandar")
        BotonBT(titulo: "Cancelar", estilo: .texto) { cerrar() }
            .disabled(enviando)
    }

    private func mandar() async {
        guard !enviando else { return }
        let revisar: [String: String] = Dictionary(uniqueKeysWithValues: conCorreo.map { (b: BoletoParaRepartir) in (b.id, correos[b.id] ?? "") })
        let malos: [String: String] = ReglasDeCuenta.erroresDeReparto(revisar)
        if !malos.isEmpty {
            errores = malos
            Haptica.aviso()
            return
        }
        let envios: [EnvioDeBoleto] = conCorreo.map { (b: BoletoParaRepartir) -> EnvioDeBoleto in
            EnvioDeBoleto(ticketId: b.id, correo: correos[b.id] ?? "")
        }
        enviando = true
        fallo = nil
        defer { enviando = false }
        do {
            let r: ResultadoDeReparto = try await sesion.cuenta.repartir(envios)
            var nuevos = errores
            for fila in r.resultados {
                if fila.ok {
                    enviados.insert(fila.ticketId)
                    nuevos[fila.ticketId] = nil
                } else {
                    nuevos[fila.ticketId] = (fila.error?.isEmpty == false) ? fila.error : "No se pudo mandar. Revisa el correo."
                }
            }
            errores = nuevos
            resumen = r.resumen
            if r.enviados > 0 {
                Haptica.exito()
                alRepartir()
            } else {
                Haptica.error()
            }
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            fallo = mensajeDe(error)
        }
    }
}
