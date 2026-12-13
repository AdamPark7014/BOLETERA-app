import SwiftUI
import UIKit

/// Interfaz del comprador: Inicio, Buscar, Boletos y Perfil. Barra nativa con íconos a color.
@MainActor
struct CompradorRaizView: View {
    @Environment(\.piel) private var piel
    /// Lo inyecta `RootView`: así la hoja de la lista de espera comparte la misma navegación.
    @Environment(CompradorNavegacion.self) private var nav

    private var pestanaElegida: Binding<CompradorPestana> {
        Binding(get: { nav.pestana }, set: { nav.pestana = $0 })
    }

    var body: some View {
        TabView(selection: pestanaElegida) {
            InicioView()
                .tabItem { etiqueta("Inicio", icono: "house.fill", color: ColorModulo.oro) }
                .tag(CompradorPestana.inicio)
            BuscarView()
                .tabItem { etiqueta("Buscar", icono: "magnifyingglass", color: ColorModulo.azul) }
                .tag(CompradorPestana.buscar)
            BoletosView()
                .tabItem { etiqueta("Boletos", icono: "ticket.fill", color: ColorModulo.verde) }
                .tag(CompradorPestana.boletos)
            PerfilCompradorView()
                .tabItem { etiqueta("Perfil", icono: "person.crop.circle.fill", color: ColorModulo.coral) }
                .tag(CompradorPestana.perfil)
        }
        .tint(piel.acento)
    }

    /// Ícono con su color propio (`alwaysOriginal`): la barra de pestañas no lo vuelve gris.
    private func etiqueta(_ titulo: String, icono: String, color: Color) -> some View {
        Label {
            Text(titulo)
        } icon: {
            Image(uiImage: iconoColor(icono, color))
        }
    }

    private func iconoColor(_ nombre: String, _ color: Color) -> UIImage {
        let ajuste = UIImage.SymbolConfiguration(pointSize: 20, weight: .semibold)
        let base = UIImage(systemName: nombre, withConfiguration: ajuste) ?? UIImage()
        return base.withTintColor(UIColor(color), renderingMode: .alwaysOriginal)
    }
}

/// Perfil del comprador: la pantalla común más los avisos legales.
@MainActor
struct PerfilCompradorView: View {
    @Environment(\.piel) private var piel
    @State private var legal: PaginaLegal?

    var body: some View {
        PerfilEquipoView {
            VStack(alignment: .leading, spacing: 10) {
                Text("Legal")
                    .font(Tipografia.texto(18, .semibold))
                    .foregroundStyle(piel.tinta)
                HStack(spacing: 10) {
                    BotonSecundario(titulo: "Términos", icono: "doc.text.fill", color: ColorModulo.oro, alto: 48, tamano: 15) {
                        legal = .terminos
                    }
                    BotonSecundario(titulo: "Privacidad", icono: "lock.shield.fill", color: ColorModulo.turquesa, alto: 48, tamano: 15) {
                        legal = .privacidad
                    }
                }
            }
        }
        .sheet(item: $legal) { pagina in
            VistaSafari(url: pagina.url).ignoresSafeArea()
        }
    }
}
