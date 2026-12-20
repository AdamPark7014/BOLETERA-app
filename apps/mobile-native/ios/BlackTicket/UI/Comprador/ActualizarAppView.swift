import SwiftUI

// Actualizar la app (API `app/config`). Gemelo de `ui/comprador/ActualizarApp.kt` (Android).
// Obligatoria: una sola pantalla, una sola acción, sin salida; lo único que dice además del motivo es que los boletos guardados no
// se pierden. Disponible: una pastilla chica sobre la barra de abajo que se puede cerrar y no vuelve por esa versión.

/// «Actualiza Black Ticket»: la pantalla que cierra el paso a una versión que ya no puede operar.
struct ActualizarAppView: View {
    @Environment(\.piel) private var piel
    @Environment(\.openURL) private var abrirURL
    let mensaje: String
    let urlTienda: String

    var body: some View {
        ScrollView {
            VStack(spacing: Esp.m) {
                LogoMarca(lado: 96)
                    .padding(.bottom, Esp.s)
                Text("Actualiza Black Ticket")
                    .font(Tipo.grande)
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.center)
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("actualizar.titulo")
                Text(mensaje)
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
                BotonBT(titulo: "Actualizar", estilo: .primario, icono: "ph_arrow_circle_up") {
                    if let url = URL(string: urlTienda) { abrirURL(url) }
                }
                .padding(.top, Esp.s)
                .accessibilityIdentifier("actualizar.boton")
                Text("Tus boletos guardados siguen en tu teléfono.")
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
            }
            .padding(.horizontal, Esp.margen)
            .padding(.vertical, Esp.xl)
            .compradorAnchoLegible(Adaptable.anchoForma)
            .frame(maxWidth: .infinity)
        }
        .scrollIndicators(.hidden)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(piel.fondo.ignoresSafeArea())
        .accessibilityElement(children: .contain)
        // Con VoiceOver nada de lo que quedó debajo se lee ni se toca: solo esta pantalla.
        .accessibilityAddTraits(.isModal)
    }
}

/// «Hay una versión nueva · Actualizar ×»: una línea, sin tapar nada importante, y se puede cerrar.
struct AvisoDeVersionView: View {
    @Environment(\.piel) private var piel
    let mensaje: String
    let alActualizar: () -> Void
    let alCerrar: () -> Void

    var body: some View {
        HStack(spacing: Esp.s) {
            IconoBT("ph_arrow_circle_up", tam: 22)
                .foregroundStyle(piel.acento)
            Text(mensaje)
                .font(Tipo.secundario)
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button(action: alActualizar) {
                Text("Actualizar")
                    .font(Tipo.secundarioNegrita)
                    .foregroundStyle(piel.acento)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
                    .padding(.horizontal, Esp.s)
                    .frame(minHeight: Alto.toque)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("version.actualizar")
            Button(action: alCerrar) {
                IconoBT("ph_x", tam: 18)
                    .foregroundStyle(piel.tintaSuave)
                    .frame(width: Alto.toque, height: Alto.toque)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Cerrar aviso")
            .accessibilityIdentifier("version.cerrar")
        }
        .padding(.leading, Esp.m)
        .padding(.trailing, Esp.mini)
        .background(piel.superficie, in: Capsule())
        .overlay(Capsule().stroke(piel.borde, lineWidth: 1))
        .accessibilityElement(children: .contain)
    }
}
