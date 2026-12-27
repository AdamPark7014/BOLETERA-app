import Observation
import SwiftUI

/// Hoja «Avisarme si se libera»: pide el correo y apunta a la persona en la lista de espera del evento.
/// `POST waitlist/join` (público). Un 409 quiere decir que ya estaba apuntada.
@MainActor
@Observable
final class EsperaModelo {
    var correo = ""
    private(set) var enviando = false
    private(set) var error: String?
    private(set) var listo = false

    func preparar(correoInicial: String?) {
        if correo.isEmpty, let correoInicial { correo = correoInicial }
    }

    var correoValido: Bool { CompraFormulario.correoValido(correo) }

    func enviar(api: ApiComprador, evento: EventoCatalogo, oferta: Oferta?, cantidad: Int) async {
        guard !enviando else { return }
        guard correoValido else {
            error = "Revisa tu correo: debe verse como nombre@correo.com."
            return
        }
        enviando = true
        error = nil
        defer { enviando = false }
        do {
            try await api.unirseAListaDeEspera(
                eventId: evento.id,
                correo: correo,
                offerId: oferta?.id,
                cantidad: max(1, cantidad)
            )
            listo = true
            Haptica.exito()
        } catch {
            if esCancelacion(error) { return }
            self.error = mensajeDe(error)
            Haptica.error()
        }
    }
}

@MainActor
struct EventoListaEsperaHoja: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @State private var modelo = EsperaModelo()
    /// Lo que mide de ancho el contenido ahora: en iPad la hoja es ancha y el texto de apoyo sube a 16 pt.
    @State private var anchoMedido: CGFloat = 0

    let evento: EventoCatalogo
    let oferta: Oferta?
    let cantidad: Int
    /// Se llama una vez cuando el API ya apuntó a la persona (la ficha cambia su tarjeta de «Agotado» por «Te apuntamos»).
    var alApuntarse: () -> Void = {}

    private var apoyo: Font { Tipografia.texto(TabletaRonda8.apoyo(ancho: anchoMedido)) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    HStack(alignment: .center, spacing: V4Espacio.s3) {
                        Text("Lista de espera")
                            .v4(.titulo)
                            .foregroundStyle(piel.v4.tx)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityAddTraits(.isHeader)
                        V4BotonRedondo(glifo: "x", etiqueta: "Cerrar", peso: .negrita, lado: 44) { cerrar() }
                    }
                    encabezado
                    if modelo.listo {
                        BannerAviso(
                            texto: "Listo. Te avisamos a \(modelo.correo) si se libera un lugar.",
                            tipo: .exito
                        )
                        BotonPrincipal(titulo: "Cerrar") { cerrar() }
                    } else {
                        formulario
                    }
                }
                .padding(20)
                // En iPad el contenido es una columna centrada de 560 pt, no una tira de lado a lado (COMP-R6-01).
                .compradorAnchoLegible(TabletaRonda8.anchoHoja)
                .midiAncho { (ancho: CGFloat) in anchoMedido = ancho }
            }
            .scrollDismissesKeyboard(.interactively)
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .onAppear { modelo.preparar(correoInicial: sesion.usuario?.email) }
        .onChange(of: modelo.listo) { _, listo in
            if listo { alApuntarse() }
        }
    }

    private var encabezado: some View {
        HStack(alignment: .top, spacing: 12) {
            IconoCuadro(sistema: "bell.badge.fill", color: BtAccion.marca, lado: 44)
            VStack(alignment: .leading, spacing: 4) {
                Text(evento.title)
                    .font(Tipografia.texto(18, .bold))
                    .foregroundStyle(piel.tinta)
                Text(detalleZona)
                    .font(apoyo)
                    .foregroundStyle(piel.tintaSuave)
            }
        }
    }

    private var detalleZona: String {
        if let oferta {
            return "Te avisamos por correo si se libera \(CompraTextos.boletos(max(1, cantidad))) en \(oferta.name)."
        }
        return "Te avisamos por correo si se libera un boleto."
    }

    private var formulario: some View {
        VStack(alignment: .leading, spacing: 14) {
            CampoBT(
                titulo: "Tu correo",
                texto: $modelo.correo,
                marcador: "nombre@correo.com",
                teclado: .emailAddress,
                contenido: .emailAddress,
                mayusculas: .never,
                corregir: false,
                error: modelo.error,
                alAceptar: { enviar() }
            )
            BotonPrincipal(titulo: "Avisarme", icono: "bell.fill", cargando: modelo.enviando) {
                enviar()
            }
            .disabled(!modelo.correoValido)
            Text("Solo usamos tu correo para avisarte de este evento.")
                .font(apoyo)
                .foregroundStyle(piel.tintaSuave)
        }
    }

    private func enviar() {
        Task {
            await modelo.enviar(api: sesion.comprador, evento: evento, oferta: oferta, cantidad: cantidad)
        }
    }
}
